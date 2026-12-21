/**
 * Workspace snapshot/restore (v1.03, Đội T4).
 *
 * Chụp trạng thái workspace: copy toàn bộ cây file + manifest
 * (relPath/size/sha256 từng file) + metadata (quota, backend, thời
 * gian). Khôi phục: kiểm tra hash manifest của bản snapshot, thay
 * nội dung workspace hiện tại bằng bản snapshot, kiểm tra lại hash
 * sau khi copy — sai hash thì rollback về nội dung cũ (giữ trong
 * thư mục tạm cho tới khi restore xong hẳn).
 *
 * Layout trên đĩa (dưới `<workspaceDir>/snapshots/<snapshotId>/`):
 *   snapshot.json  — WorkspaceSnapshotMeta (+ manifestSha256)
 *   manifest.json  — WorkspaceSnapshotManifestEntry[]
 *   files/         — bản copy cây file lúc chụp
 *
 * Không dùng tar/gzip (không phụ thuộc binary ngoài — chạy được trên
 * máy không có tar); file lớn vẫn copy bằng fs.cpSync (Node ≥24).
 * Snapshot KHÔNG chứa secret ngoài file user đã để trong workspace —
 * đó là dữ liệu của user, giống chính workspace.
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type {
  WorkspaceMeta,
  WorkspaceSnapshotManifestEntry,
  WorkspaceSnapshotMeta,
} from './types';
import { resolveWithinRoot, toRelPath } from './paths';

export const SNAPSHOTS_REL_DIR = 'snapshots';
/** Số snapshot giữ lại tối đa mỗi workspace (prune tự động khi tạo mới). */
export const DEFAULT_MAX_SNAPSHOTS_PER_WORKSPACE = 10;

function snapshotDir(workspaceDir: string, snapshotId: string): string {
  return path.join(workspaceDir, SNAPSHOTS_REL_DIR, snapshotId);
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

const SNAPSHOT_ID_RE = /^snap-[a-z0-9]+-[a-f0-9]{8}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const MAX_SNAPSHOT_FILES = 10_000;

function validateSnapshotId(snapshotId: string): void {
  if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_RE.test(snapshotId)) {
    throw new Error('Invalid workspace snapshot id.');
  }
}

function manifestDigest(manifest: readonly WorkspaceSnapshotManifestEntry[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
}

function validateManifestPath(relPath: unknown): asserts relPath is string {
  if (
    typeof relPath !== 'string' ||
    relPath.length === 0 ||
    relPath.length > 4096 ||
    relPath.includes('\\') ||
    relPath.includes('\0') ||
    path.isAbsolute(relPath) ||
    path.win32.isAbsolute(relPath) ||
    /^[A-Za-z]:/.test(relPath)
  ) {
    throw new Error('Snapshot manifest contains an unsafe relative path.');
  }
  const segments = relPath.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    throw new Error('Snapshot manifest path escapes its root.');
  }
  if (
    process.platform === 'win32' &&
    segments.some((segment) =>
      /[<>:"|?*\u0000-\u001f]/.test(segment) ||
      /[. ]$/.test(segment) ||
      /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\..*)?$/i.test(segment)
    )
  ) {
    throw new Error('Snapshot manifest contains an unsafe Windows path segment.');
  }
}

/** Validate persisted manifest entries before using any manifest-provided path. */
function validateManifest(
  manifest: unknown,
  snapMeta: WorkspaceSnapshotMeta,
): asserts manifest is WorkspaceSnapshotManifestEntry[] {
  if (!Array.isArray(manifest) || manifest.length > MAX_SNAPSHOT_FILES) {
    throw new Error('Snapshot manifest is invalid or exceeds the file limit.');
  }

  const seen = new Set<string>();
  const parentPaths = new Set<string>();
  let totalBytes = 0;
  for (let index = 0; index < manifest.length; index += 1) {
    const candidate: unknown = manifest[index];
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error(`Snapshot manifest entry ${index} is invalid.`);
    }
    const entry = candidate as Record<string, unknown>;
    const keys = Object.keys(entry);
    if (
      keys.length !== 3 ||
      keys.some((key) => key !== 'relPath' && key !== 'sizeBytes' && key !== 'sha256')
    ) {
      throw new Error(`Snapshot manifest entry ${index} has an unexpected schema.`);
    }
    validateManifestPath(entry.relPath);
    const relPath = entry.relPath as string;
    const key = process.platform === 'darwin'
      ? relPath.normalize('NFD').toLowerCase()
      : process.platform === 'win32'
        ? relPath.toLowerCase()
        : relPath;
    if (seen.has(key) || parentPaths.has(key)) {
      throw new Error(`Snapshot manifest contains a duplicate or conflicting path: ${relPath}`);
    }
    const segments = key.split('/');
    for (let i = 1; i < segments.length; i += 1) {
      const parent = segments.slice(0, i).join('/');
      if (seen.has(parent)) {
        throw new Error(`Snapshot manifest path conflicts with a file parent: ${relPath}`);
      }
      parentPaths.add(parent);
    }
    seen.add(key);

    if (
      typeof entry.sizeBytes !== 'number' ||
      !Number.isSafeInteger(entry.sizeBytes) ||
      entry.sizeBytes < 0
    ) {
      throw new Error(`Snapshot manifest entry ${index} has an invalid file size.`);
    }
    if (typeof entry.sha256 !== 'string' || !SHA256_RE.test(entry.sha256)) {
      throw new Error(`Snapshot manifest entry ${index} has an invalid SHA-256 digest.`);
    }
    totalBytes += entry.sizeBytes;
    if (!Number.isSafeInteger(totalBytes)) {
      throw new Error('Snapshot manifest total size exceeds the supported range.');
    }
  }

  if (
    !Number.isSafeInteger(snapMeta.fileCount) ||
    snapMeta.fileCount !== manifest.length ||
    !Number.isSafeInteger(snapMeta.totalBytes) ||
    snapMeta.totalBytes !== totalBytes
  ) {
    throw new Error('Snapshot metadata does not match its manifest.');
  }
}

/**
 * Resolve a manifest path beneath its intended root. Reject symlink components
 * as well as lexical traversal: snapshots are regular-file trees and restore
 * must not read or write through attacker-controlled links.
 */
function resolveSnapshotPath(root: string, relPath: string, mustExist: boolean): string {
  // The root itself is allowed for the empty-manifest/root checks; persisted
  // manifest entries always pass validateManifestPath() before reaching here.
  if (relPath !== '.') validateManifestPath(relPath);
  const resolved = resolveWithinRoot(root, relPath, mustExist);
  const rootPath = path.resolve(root);
  const relative = path.relative(rootPath, resolved);
  let current = rootPath;

  try {
    if (fs.lstatSync(current).isSymbolicLink()) {
      throw new Error('snapshot path root cannot be a symbolic link');
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err;
  }

  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) {
        throw new Error(`snapshot path contains a symbolic link: ${relPath}`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') break;
      throw err;
    }
  }
  return resolved;
}

function walkFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(root);
  out.sort();
  return out;
}

function clearDirContents(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  }
}

export class WorkspaceSnapshotStore {
  /** Số snapshot giữ lại tối đa mỗi workspace. */
  readonly maxSnapshots: number;

  constructor(maxSnapshots: number = DEFAULT_MAX_SNAPSHOTS_PER_WORKSPACE) {
    this.maxSnapshots = Math.max(1, maxSnapshots);
  }

  /** Chụp snapshot workspace hiện tại (trả metadata). */
  create(meta: WorkspaceMeta, name?: string): WorkspaceSnapshotMeta {
    const filesDir = meta.filesDir;
    if (!fs.existsSync(filesDir)) {
      throw new Error(`workspace files dir does not exist: ${filesDir}`);
    }
    resolveSnapshotPath(filesDir, '.', true);
    const files = walkFiles(filesDir);
    if (files.length > MAX_SNAPSHOT_FILES) {
      throw new Error(`workspace snapshot exceeds the ${MAX_SNAPSHOT_FILES} file limit`);
    }
    // Reject non-portable or malformed path names before creating a partial snapshot.
    for (const file of files) validateManifestPath(toRelPath(filesDir, file));
    // Do not let a planted snapshots/ symlink redirect new snapshot writes
    // outside the workspace. Validate before creating anything, then re-check
    // the created directory and use exclusive mkdirs for the snapshot identity.
    const snapshotsRoot = resolveSnapshotPath(meta.dir, SNAPSHOTS_REL_DIR, false);
    fs.mkdirSync(snapshotsRoot, { recursive: true });
    resolveSnapshotPath(meta.dir, SNAPSHOTS_REL_DIR, true);

    const id = `snap-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const dir = resolveSnapshotPath(snapshotsRoot, id, false);
    fs.mkdirSync(dir);
    const snapFilesDir = resolveSnapshotPath(dir, 'files', false);
    fs.mkdirSync(snapFilesDir);
    resolveSnapshotPath(dir, 'files', true);
    const manifest: WorkspaceSnapshotManifestEntry[] = [];
    let totalBytes = 0;
    for (const file of files) {
      const relPath = toRelPath(filesDir, file);
      const dest = path.join(snapFilesDir, relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(file, dest);
      const sizeBytes = fs.statSync(file).size;
      totalBytes += sizeBytes;
      manifest.push({ relPath, sizeBytes, sha256: sha256File(file) });
    }
    const manifestSha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify(manifest))
      .digest('hex');
    const snapMeta: WorkspaceSnapshotMeta = {
      id,
      workspaceId: meta.id,
      name: name?.trim() ? name.trim() : id,
      backend: meta.backend,
      quota: { ...meta.quota },
      fileCount: manifest.length,
      totalBytes,
      manifestSha256,
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.writeFileSync(path.join(dir, 'snapshot.json'), `${JSON.stringify(snapMeta, null, 2)}\n`, 'utf8');
    this.prune(meta, this.maxSnapshots);
    return snapMeta;
  }

  /** Liệt kê snapshot của workspace (mới nhất trước). */
  list(meta: WorkspaceMeta): WorkspaceSnapshotMeta[] {
    let root: string;
    try {
      root = resolveSnapshotPath(meta.dir, SNAPSHOTS_REL_DIR, false);
    } catch {
      return [];
    }
    if (!fs.existsSync(root)) return [];
    const out: WorkspaceSnapshotMeta[] = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      try {
        // Reuse the same identity, manifest schema, digest and path checks as get().
        out.push(this.get(meta, entry.name).snapMeta);
      } catch {
        // Snapshot hỏng, symlink hoặc tên không hợp lệ — không đưa vào danh sách.
      }
    }
    out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return out;
  }

  /** Đọc một snapshot (meta + manifest). Ném lỗi khi không có. */
  get(meta: WorkspaceMeta, snapshotId: string): { snapMeta: WorkspaceSnapshotMeta; manifest: WorkspaceSnapshotManifestEntry[] } {
    if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_RE.test(snapshotId)) {
      throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
    }
    let dir: string;
    try {
      dir = resolveSnapshotPath(meta.dir, `${SNAPSHOTS_REL_DIR}/${snapshotId}`, true);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('file does not exist in workspace:')) {
        throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
      }
      throw err;
    }

    let snapMeta: WorkspaceSnapshotMeta;
    let manifest: unknown;
    try {
      const metaPath = resolveSnapshotPath(dir, 'snapshot.json', true);
      const manifestPath = resolveSnapshotPath(dir, 'manifest.json', true);
      snapMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
    }

    if (!snapMeta || typeof snapMeta !== 'object' || Array.isArray(snapMeta) || snapMeta.id !== snapshotId) {
      throw new Error(`snapshot "${snapshotId}" has invalid metadata`);
    }
    if (snapMeta.workspaceId !== meta.id) {
      throw new Error(`snapshot "${snapshotId}" belongs to workspace "${snapMeta.workspaceId}", not "${meta.id}"`);
    }
    validateManifest(manifest, snapMeta);
    if (
      typeof snapMeta.manifestSha256 !== 'string' ||
      !SHA256_RE.test(snapMeta.manifestSha256) ||
      manifestDigest(manifest) !== snapMeta.manifestSha256
    ) {
      throw new Error(`snapshot "${snapshotId}" manifest integrity check failed`);
    }
    return { snapMeta, manifest };
  }

  /** Kiểm tra toàn vẹn snapshot: mọi file trong manifest còn đủ + hash khớp. */
  verify(meta: WorkspaceMeta, snapshotId: string): { ok: boolean; problems: string[] } {
    let manifest: WorkspaceSnapshotManifestEntry[];
    try {
      manifest = this.get(meta, snapshotId).manifest;
    } catch (err) {
      return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
    }

    const problems: string[] = [];
    const snapshotFilesRoot = path.join(snapshotDir(meta.dir, snapshotId), 'files');
    try {
      // Check roots even for an empty manifest; otherwise a symlinked tree could
      // be reported as a valid empty snapshot.
      resolveSnapshotPath(snapshotFilesRoot, '.', true);
      resolveSnapshotPath(meta.filesDir, '.', true);
    } catch (err) {
      return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
    }
    for (const entry of manifest) {
      try {
        const source = resolveSnapshotPath(snapshotFilesRoot, entry.relPath, true);
        // Validate destinations as well as sources before restore starts moving data.
        resolveSnapshotPath(meta.filesDir, entry.relPath, false);
        const stat = fs.lstatSync(source);
        if (!stat.isFile() || stat.isSymbolicLink()) {
          problems.push(`snapshot entry is not a regular file: ${entry.relPath}`);
          continue;
        }
        if (stat.size !== entry.sizeBytes) {
          problems.push(`size mismatch in snapshot: ${entry.relPath}`);
          continue;
        }
        if (sha256File(source) !== entry.sha256) {
          problems.push(`hash mismatch in snapshot: ${entry.relPath}`);
        }
      } catch (err) {
        problems.push(`unsafe or missing snapshot file ${entry.relPath}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { ok: problems.length === 0, problems };
  }

  /**
   * Khôi phục workspace về snapshot. Kiểm tra hash trước, giữ nội
   * dung cũ trong thư mục tạm và rollback khi copy lỗi — workspace
   * không bao giờ rơi vào trạng thái nửa-vời.
   */
  restore(meta: WorkspaceMeta, snapshotId: string): WorkspaceSnapshotMeta {
    const { snapMeta, manifest } = this.get(meta, snapshotId);
    const verified = this.verify(meta, snapshotId);
    if (!verified.ok) {
      throw new Error(`snapshot "${snapshotId}" is corrupt: ${verified.problems.join('; ')}`);
    }

    const filesDir = meta.filesDir;
    const snapshotFilesRoot = path.join(snapshotDir(meta.dir, snapshotId), 'files');
    // Resolve every manifest path before moving any existing workspace data.
    resolveSnapshotPath(filesDir, '.', true);
    resolveSnapshotPath(snapshotFilesRoot, '.', true);
    const resolvedEntries = manifest.map((entry) => ({
      entry,
      source: resolveSnapshotPath(snapshotFilesRoot, entry.relPath, true),
      destination: resolveSnapshotPath(filesDir, entry.relPath, false),
    }));

    fs.mkdirSync(filesDir, { recursive: true });
    // Use an unpredictable exclusive backup directory; never reuse a planted path.
    const backupDir = fs.mkdtempSync(path.join(meta.dir, '.restore-backup-'));
    try {
      for (const entry of fs.readdirSync(filesDir)) {
        fs.renameSync(path.join(filesDir, entry), path.join(backupDir, entry));
      }
      try {
        for (const resolved of resolvedEntries) {
          // Revalidate both paths immediately before copying and refuse a final-component link.
          const src = resolveSnapshotPath(snapshotFilesRoot, resolved.entry.relPath, true);
          const dest = resolveSnapshotPath(filesDir, resolved.entry.relPath, false);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
        }
      } catch (err) {
        // Copy error: roll back the original workspace contents.
        clearDirContents(filesDir);
        for (const entry of fs.readdirSync(backupDir)) {
          fs.renameSync(path.join(backupDir, entry), path.join(filesDir, entry));
        }
        throw new Error(`restore failed, workspace rolled back: ${(err as Error).message}`);
      }
      // Verify copied files; any mismatch rolls back the original workspace.
      for (const resolved of resolvedEntries) {
        const file = resolveSnapshotPath(filesDir, resolved.entry.relPath, true);
        if (!fs.lstatSync(file).isFile() || sha256File(file) !== resolved.entry.sha256) {
          clearDirContents(filesDir);
          for (const backupEntry of fs.readdirSync(backupDir)) {
            fs.renameSync(path.join(backupDir, backupEntry), path.join(filesDir, backupEntry));
          }
          throw new Error(`restore verification failed for ${resolved.entry.relPath}, workspace rolled back`);
        }
      }
    } finally {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    return snapMeta;
  }

  /** Xoá một snapshot (trả false khi không có). */
  delete(meta: WorkspaceMeta, snapshotId: string): boolean {
    // Preserve the public API contract: malformed or missing IDs are a no-op,
    // not an exception. Validation still happens before any filesystem access.
    if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_RE.test(snapshotId)) return false;
    const dir = resolveSnapshotPath(meta.dir, `${SNAPSHOTS_REL_DIR}/${snapshotId}`, false);
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }

  /** Giữ lại `keep` snapshot mới nhất, xoá phần còn lại. */
  prune(meta: WorkspaceMeta, keep: number = this.maxSnapshots): number {
    const all = this.list(meta);
    let removed = 0;
    for (const snap of all.slice(Math.max(1, keep))) {
      if (this.delete(meta, snap.id)) removed += 1;
    }
    return removed;
  }
}
