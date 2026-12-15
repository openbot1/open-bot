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
import { toRelPath } from './paths';

export const SNAPSHOTS_REL_DIR = 'snapshots';
/** Số snapshot giữ lại tối đa mỗi workspace (prune tự động khi tạo mới). */
export const DEFAULT_MAX_SNAPSHOTS_PER_WORKSPACE = 10;

const SNAPSHOT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function assertSafeSnapshotId(snapshotId: string): void {
  if (
    typeof snapshotId !== 'string'
    || snapshotId === '.'
    || snapshotId === '..'
    || !SNAPSHOT_ID_RE.test(snapshotId)
  ) {
    throw new Error('invalid workspace snapshot id');
  }
}

function snapshotDir(workspaceDir: string, snapshotId: string): string {
  assertSafeSnapshotId(snapshotId);
  return path.join(workspaceDir, SNAPSHOTS_REL_DIR, snapshotId);
}

/** Resolve a portable manifest path and reject traversal or symlink components. */
function snapshotEntryPath(root: string, relPath: string): string {
  if (
    typeof relPath !== 'string'
    || relPath.length === 0
    || relPath.includes('\\')
    || relPath.includes('\0')
    || path.posix.isAbsolute(relPath)
    || path.win32.isAbsolute(relPath)
  ) {
    throw new Error('snapshot manifest contains an invalid relative path');
  }

  const segments = relPath.split('/');
  if (segments.some((segment) => (
    segment.length === 0
    || segment === '.'
    || segment === '..'
    || segment.includes(':')
  ))) {
    throw new Error('snapshot manifest path contains an unsafe segment');
  }

  const rootPath = path.resolve(root);
  const target = path.resolve(rootPath, ...segments);
  const relative = path.relative(rootPath, target);
  if (
    relative === '..'
    || relative.startsWith(`..${path.sep}`)
    || path.isAbsolute(relative)
  ) {
    throw new Error('snapshot manifest path escapes its root');
  }

  try {
    const rootStat = fs.lstatSync(rootPath);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw new Error('snapshot root must be a regular directory');
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return target;
    throw err;
  }

  let current = rootPath;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    try {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink()) {
        throw new Error('snapshot manifest path traverses a symbolic link');
      }
      if (index < segments.length - 1 && !stat.isDirectory()) {
        throw new Error('snapshot manifest parent is not a directory');
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') break;
      throw err;
    }
  }
  return target;
}

function computeManifestSha256(manifest: WorkspaceSnapshotManifestEntry[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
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
    const id = `snap-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const dir = snapshotDir(meta.dir, id);
    const snapFilesDir = path.join(dir, 'files');
    fs.mkdirSync(snapFilesDir, { recursive: true });
    const files = walkFiles(filesDir);
    const manifest: WorkspaceSnapshotManifestEntry[] = [];
    let totalBytes = 0;
    for (const file of files) {
      const relPath = toRelPath(filesDir, file);
      const source = snapshotEntryPath(filesDir, relPath);
      const dest = snapshotEntryPath(snapFilesDir, relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(source, dest);
      const sizeBytes = fs.lstatSync(source).size;
      totalBytes += sizeBytes;
      manifest.push({ relPath, sizeBytes, sha256: sha256File(file) });
    }
    const manifestSha256 = computeManifestSha256(manifest);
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
    const root = path.join(meta.dir, SNAPSHOTS_REL_DIR);
    if (!fs.existsSync(root)) return [];
    const out: WorkspaceSnapshotMeta[] = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      try {
        const dir = snapshotDir(meta.dir, entry.name);
        const snapMeta: WorkspaceSnapshotMeta = JSON.parse(
          fs.readFileSync(path.join(dir, 'snapshot.json'), 'utf8'),
        );
        if (snapMeta.workspaceId === meta.id && snapMeta.id === entry.name) out.push(snapMeta);
      } catch {
        // snapshot hỏng (thiếu file/không parse được) — bỏ qua.
      }
    }
    out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return out;
  }

  /** Đọc một snapshot (meta + manifest). Ném lỗi khi không có. */
  get(meta: WorkspaceMeta, snapshotId: string): { snapMeta: WorkspaceSnapshotMeta; manifest: WorkspaceSnapshotManifestEntry[] } {
    const dir = snapshotDir(meta.dir, snapshotId);
    let snapMeta: WorkspaceSnapshotMeta;
    let manifest: WorkspaceSnapshotManifestEntry[];
    try {
      snapMeta = JSON.parse(fs.readFileSync(path.join(dir, 'snapshot.json'), 'utf8'));
      manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    } catch {
      throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
    }
    if (snapMeta.workspaceId !== meta.id) {
      throw new Error(`snapshot "${snapshotId}" belongs to workspace "${snapMeta.workspaceId}", not "${meta.id}"`);
    }
    if (snapMeta.id !== snapshotId || !Array.isArray(manifest)) {
      throw new Error(`snapshot "${snapshotId}" is corrupt: invalid metadata or manifest`);
    }
    return { snapMeta, manifest };
  }

  /** Kiểm tra toàn vẹn snapshot: mọi file trong manifest còn đủ + hash khớp. */
  verify(meta: WorkspaceMeta, snapshotId: string): { ok: boolean; problems: string[] } {
    const { snapMeta, manifest } = this.get(meta, snapshotId);
    const dir = snapshotDir(meta.dir, snapshotId);
    const problems: string[] = [];
    if (snapMeta.manifestSha256 !== computeManifestSha256(manifest)) {
      problems.push('manifest hash mismatch in snapshot');
    }
    if (snapMeta.fileCount !== manifest.length) {
      problems.push('manifest file count mismatch in snapshot');
    }

    const seenPaths = new Set<string>();
    let manifestBytes = 0;
    for (const entry of manifest) {
      if (
        entry === null
        || typeof entry !== 'object'
        || !Number.isSafeInteger(entry.sizeBytes)
        || entry.sizeBytes < 0
        || typeof entry.sha256 !== 'string'
        || !/^[a-f0-9]{64}$/.test(entry.sha256)
      ) {
        problems.push('snapshot manifest contains an invalid file entry');
        continue;
      }

      let file: string;
      try {
        file = snapshotEntryPath(path.join(dir, 'files'), entry.relPath);
      } catch (err) {
        problems.push(`invalid snapshot path "${String(entry.relPath)}": ${(err as Error).message}`);
        continue;
      }
      if (seenPaths.has(entry.relPath)) {
        problems.push(`duplicate path in snapshot manifest: ${entry.relPath}`);
        continue;
      }
      seenPaths.add(entry.relPath);
      manifestBytes += entry.sizeBytes;

      try {
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink() || !stat.isFile()) {
          problems.push(`snapshot entry is not a regular file: ${entry.relPath}`);
          continue;
        }
        if (stat.size !== entry.sizeBytes) {
          problems.push(`size mismatch in snapshot: ${entry.relPath}`);
          continue;
        }
        if (sha256File(file) !== entry.sha256) {
          problems.push(`hash mismatch in snapshot: ${entry.relPath}`);
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          problems.push(`missing file in snapshot: ${entry.relPath}`);
        } else {
          problems.push(`cannot verify snapshot file "${entry.relPath}": ${(err as Error).message}`);
        }
      }
    }
    if (snapMeta.totalBytes !== manifestBytes) {
      problems.push('manifest total byte count mismatch in snapshot');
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
    const snapFilesDir = path.join(snapshotDir(meta.dir, snapshotId), 'files');
    const backupDir = path.join(meta.dir, `.restore-backup-${Date.now().toString(36)}`);
    fs.mkdirSync(filesDir, { recursive: true });
    // Giữ nội dung cũ để rollback.
    fs.mkdirSync(backupDir, { recursive: true });
    try {
      for (const entry of fs.readdirSync(filesDir)) {
        fs.renameSync(path.join(filesDir, entry), path.join(backupDir, entry));
      }
      try {
        for (const entry of manifest) {
          const src = snapshotEntryPath(snapFilesDir, entry.relPath);
          const dest = snapshotEntryPath(filesDir, entry.relPath);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(src, dest);
        }
      } catch (err) {
        // Copy lỗi giữa chừng — rollback về nội dung cũ.
        clearDirContents(filesDir);
        for (const entry of fs.readdirSync(backupDir)) {
          fs.renameSync(path.join(backupDir, entry), path.join(filesDir, entry));
        }
        throw new Error(`restore failed, workspace rolled back: ${(err as Error).message}`);
      }
      // Kiểm tra lại hash sau khi copy.
      for (const entry of manifest) {
        const file = snapshotEntryPath(filesDir, entry.relPath);
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink() || !stat.isFile() || sha256File(file) !== entry.sha256) {
          clearDirContents(filesDir);
          for (const backupEntry of fs.readdirSync(backupDir)) {
            fs.renameSync(path.join(backupDir, backupEntry), path.join(filesDir, backupEntry));
          }
          throw new Error(`restore verification failed for ${entry.relPath}, workspace rolled back`);
        }
      }
    } finally {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    return snapMeta;
  }

  /** Xoá một snapshot (trả false khi không có). */
  delete(meta: WorkspaceMeta, snapshotId: string): boolean {
    const dir = snapshotDir(meta.dir, snapshotId);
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
