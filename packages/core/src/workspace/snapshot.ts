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

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

const SNAPSHOT_ID_RE = /^snap-[a-z0-9]+-[a-f0-9]{8}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;
const MAX_SNAPSHOT_FILES = 10_000;
const MAX_SNAPSHOT_ENTRIES = 12_000;

function validateSnapshotId(snapshotId: string): void {
  if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_RE.test(snapshotId)) {
    throw new Error('Invalid workspace snapshot id.');
  }
}

function manifestSha256(manifest: readonly WorkspaceSnapshotManifestEntry[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
}

/** Validate persisted manifest data before using any of its paths. */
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

function resolveSnapshotPath(root: string, relPath: string, mustExist: boolean): string {
  const resolved = resolveWithinRoot(root, relPath, mustExist);
  let current = path.resolve(root);

  try {
    if (fs.lstatSync(current).isSymbolicLink()) {
      throw new Error('snapshot root cannot be a symbolic link');
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err;
  }

  for (const segment of relPath.split('/')) {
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
  let scannedEntries = 0;
  const walk = (dir: string): void => {
    // A partial walk must never produce a successful, incomplete snapshot.
    // Enumerate incrementally so a single enormous directory cannot allocate
    // an unbounded Dirent array before the file/entry budgets are applied.
    const directoryStat = fs.lstatSync(dir);
    const isOriginalDirectory = (stat: fs.Stats): boolean =>
      stat.isDirectory() &&
      !stat.isSymbolicLink() &&
      stat.dev === directoryStat.dev &&
      stat.ino === directoryStat.ino;
    if (!isOriginalDirectory(directoryStat)) {
      throw new Error('workspace snapshot directory changed to a non-directory or symbolic link');
    }

    // Open before enumerating, then verify the pathname still names the
    // directory whose identity was checked. A symlink swap after opendir()
    // must fail before the opened handle reads even one entry.
    const directory = fs.opendirSync(dir);
    const entries: fs.Dirent[] = [];
    try {
      if (!isOriginalDirectory(fs.lstatSync(dir))) {
        throw new Error('workspace snapshot directory changed while opening scan');
      }
      while (true) {
        const entry = directory.readSync();
        if (entry === null) break;
        scannedEntries += 1;
        if (scannedEntries > MAX_SNAPSHOT_ENTRIES) {
          throw new Error(`workspace snapshot exceeds the ${MAX_SNAPSHOT_ENTRIES} scanned-entry limit`);
        }
        entries.push(entry);
      }
      if (!isOriginalDirectory(fs.lstatSync(dir))) {
        throw new Error('workspace snapshot directory changed while enumerating scan');
      }
    } finally {
      directory.closeSync();
    }

    // Sort before recursion so the scan limit is deterministic across filesystems.
    entries.sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );
    for (const entry of entries) {
      if (!isOriginalDirectory(fs.lstatSync(dir))) {
        throw new Error('workspace snapshot directory changed before reading an entry');
      }
      const full = path.join(dir, entry.name);
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) {
        throw new Error(`workspace snapshot does not support symbolic links: ${full}`);
      }
      if (entry.isDirectory() && stat.isDirectory()) walk(full);
      else if (entry.isFile() && stat.isFile()) {
        // Creation and verification must enforce the same manifest limit;
        // otherwise a snapshot could be created that verify/restore rejects.
        if (out.length >= MAX_SNAPSHOT_FILES) {
          throw new Error(`workspace snapshot exceeds the ${MAX_SNAPSHOT_FILES} file limit`);
        }
        out.push(full);
      } else {
        throw new Error(`workspace snapshot does not support non-regular entries: ${full}`);
      }
    }
  };
  walk(root);
  out.sort();
  return out;
}

/** Treat dangling symlinks as existing entries when rolling back user data. */
function pathEntryExistsIncludingSymlink(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw err;
  }
}

/** Reject symlinked or redirected manager-owned path components. */
function assertNoSymlinkComponents(root: string, target: string, label: string): void {
  const rootPath = path.resolve(root);
  const rootStat = fs.lstatSync(rootPath);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`${label} root is not a regular directory`);
  }
  const targetPath = path.resolve(target);
  const relative = path.relative(rootPath, targetPath);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes its manager root`);
  }

  let current = rootPath;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) {
        throw new Error(`${label} contains a symbolic link`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') break;
      throw err;
    }
  }
}

/** A stale Workspace handle must not reuse a redirected metadata directory. */
function assertWorkspaceDirectory(meta: WorkspaceMeta): void {
  assertNoSymlinkComponents(path.dirname(meta.dir), meta.dir, 'workspace snapshot directory');
  const workspaceStat = fs.lstatSync(meta.dir);
  if (!workspaceStat.isDirectory() || workspaceStat.isSymbolicLink()) {
    throw new Error('workspace snapshot root is no longer a regular directory');
  }
}

/** Validate the complete manager-owned path to filesDir, not only its final component. */
function assertWorkspaceFilesRoot(meta: WorkspaceMeta): void {
  assertWorkspaceDirectory(meta);
  assertNoSymlinkComponents(path.dirname(meta.dir), meta.filesDir, 'workspace files directory');
  const filesStat = fs.lstatSync(meta.filesDir);
  if (!filesStat.isDirectory() || filesStat.isSymbolicLink()) {
    throw new Error('workspace restore root is no longer a regular directory');
  }
}

/** Read the authoritative on-disk quota so stale Workspace handles cannot bypass updateQuota(). */
function readCurrentWorkspaceDiskQuota(meta: WorkspaceMeta): number {
  assertWorkspaceDirectory(meta);
  const metaPath = resolveSnapshotPath(meta.dir, 'workspace.json', true);
  const persisted: unknown = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  if (!persisted || typeof persisted !== 'object' || Array.isArray(persisted)) {
    throw new Error('current workspace metadata is invalid; reopen the workspace before restoring');
  }
  const record = persisted as Record<string, unknown>;
  const quota = record.quota;
  if (
    record.id !== meta.id ||
    typeof record.dir !== 'string' ||
    path.resolve(record.dir) !== path.resolve(meta.dir) ||
    typeof record.filesDir !== 'string' ||
    path.resolve(record.filesDir) !== path.resolve(meta.filesDir) ||
    !quota || typeof quota !== 'object' || Array.isArray(quota)
  ) {
    throw new Error('current workspace metadata identity or paths changed; reopen before restoring');
  }
  const diskBytes = (quota as Record<string, unknown>).diskBytes;
  if (typeof diskBytes !== 'number' || !Number.isSafeInteger(diskBytes) || diskBytes <= 0) {
    throw new Error('current workspace disk quota is invalid; refusing snapshot restore');
  }
  return diskBytes;
}

function clearDirContents(dir: string): void {
  let initialStat: fs.Stats;
  try {
    initialStat = fs.lstatSync(dir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return;
    throw err;
  }

  const isOriginalDirectory = (stat: fs.Stats): boolean =>
    stat.isDirectory() &&
    !stat.isSymbolicLink() &&
    stat.dev === initialStat.dev &&
    stat.ino === initialStat.ino;

  if (!isOriginalDirectory(initialStat)) {
    throw new Error('workspace restore rollback root is no longer a regular directory');
  }

  // Open the directory before enumerating it. A path replacement after this
  // open cannot redirect reads through the already-open directory handle.
  // Re-check the path identity after open and after enumeration; if it was
  // swapped to a symlink, stop before reading or deleting any external entry.
  const directory = fs.opendirSync(dir);
  try {
    if (!isOriginalDirectory(fs.lstatSync(dir))) {
      throw new Error('workspace restore rollback root changed while opening directory');
    }

    const entries: string[] = [];
    while (true) {
      const entry = directory.readSync();
      if (entry === null) break;
      entries.push(entry.name);
    }

    if (!isOriginalDirectory(fs.lstatSync(dir))) {
      throw new Error('workspace restore rollback root changed while enumerating directory');
    }

    for (const entry of entries) {
      // Node has no portable descriptor-relative unlink API. Re-check the
      // directory identity immediately before every path-based removal.
      if (!isOriginalDirectory(fs.lstatSync(dir))) {
        throw new Error('workspace restore rollback root changed before removing an entry');
      }
      fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
    }
  } finally {
    directory.closeSync();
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
    assertWorkspaceFilesRoot(meta);
    const filesDir = meta.filesDir;
    if (!fs.existsSync(filesDir)) {
      throw new Error(`workspace files dir does not exist: ${filesDir}`);
    }
    // The Workspace handle may outlive a path replacement. Validate the
    // files root itself before readdir/copy so a root symlink cannot redirect
    // snapshot creation outside the workspace.
    const filesRootStat = fs.lstatSync(filesDir);
    if (!filesRootStat.isDirectory() || filesRootStat.isSymbolicLink()) {
      throw new Error('workspace files root must be a regular directory, not a symbolic link');
    }
    resolveSnapshotPath(filesDir, '.', true);
    const id = `snap-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const snapshotsRoot = resolveSnapshotPath(meta.dir, SNAPSHOTS_REL_DIR, false);
    fs.mkdirSync(snapshotsRoot, { recursive: true });
    const verifiedSnapshotsRoot = resolveSnapshotPath(meta.dir, SNAPSHOTS_REL_DIR, true);
    const snapshotsStat = fs.lstatSync(verifiedSnapshotsRoot);
    if (!snapshotsStat.isDirectory() || snapshotsStat.isSymbolicLink()) {
      throw new Error('workspace snapshots root is not a regular directory');
    }
    const dir = resolveSnapshotPath(verifiedSnapshotsRoot, id, false);
    // Create a fresh snapshot directory without recursive reuse: a random-id
    // collision must fail rather than overwrite an existing snapshot.
    fs.mkdirSync(dir);
    const verifiedSnapshotDir = resolveSnapshotPath(verifiedSnapshotsRoot, id, true);
    const snapshotStat = fs.lstatSync(verifiedSnapshotDir);
    if (!snapshotStat.isDirectory() || snapshotStat.isSymbolicLink()) {
      throw new Error('workspace snapshot directory is not a regular directory');
    }
    const snapFilesDir = path.join(verifiedSnapshotDir, 'files');
    let snapMeta: WorkspaceSnapshotMeta;
    try {
      fs.mkdirSync(snapFilesDir);
      const files = walkFiles(filesDir);
      for (const file of files) validateManifestPath(toRelPath(filesDir, file));
      const manifest: WorkspaceSnapshotManifestEntry[] = [];
      let totalBytes = 0;
      for (const file of files) {
        assertWorkspaceFilesRoot(meta);
        const relPath = toRelPath(filesDir, file);
        const dest = path.join(snapFilesDir, relPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(file, dest);
        // Measure the immutable snapshot payload, not the live source which
        // may change between copy completion and manifest generation.
        const sizeBytes = fs.statSync(dest).size;
        totalBytes += sizeBytes;
        manifest.push({ relPath, sizeBytes, sha256: sha256File(dest) });
      }
      const manifestDigest = manifestSha256(manifest);
      snapMeta = {
        id,
        workspaceId: meta.id,
        name: name?.trim() ? name.trim() : id,
        backend: meta.backend,
        quota: { ...meta.quota },
        fileCount: manifest.length,
        totalBytes,
        manifestSha256: manifestDigest,
        createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      fs.writeFileSync(path.join(dir, 'snapshot.json'), `${JSON.stringify(snapMeta, null, 2)}\n`, 'utf8');
    } catch (err) {
      // Remove partial metadata only while the manager-owned workspace path
      // still validates; if a parent was redirected, preserve it for recovery.
      try {
        assertWorkspaceDirectory(meta);
        const partialDir = resolveSnapshotPath(meta.dir, `${SNAPSHOTS_REL_DIR}/${id}`, true);
        fs.rmSync(partialDir, { recursive: true, force: true });
      } catch {
        // A redirected or replaced root must never be followed during cleanup.
      }
      throw err;
    }
    this.prune(meta, this.maxSnapshots);
    return snapMeta;
  }

  /** Liệt kê snapshot của workspace (mới nhất trước). */
  list(meta: WorkspaceMeta): WorkspaceSnapshotMeta[] {
    assertWorkspaceDirectory(meta);
    const rootPath = path.join(meta.dir, SNAPSHOTS_REL_DIR);
    try {
      const rootStat = fs.lstatSync(rootPath);
      if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
        throw new Error('workspace snapshots root is not a regular directory');
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    const root = resolveSnapshotPath(meta.dir, SNAPSHOTS_REL_DIR, true);
    const out: WorkspaceSnapshotMeta[] = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      try {
        out.push(this.get(meta, entry.name).snapMeta);
      } catch {
        // Snapshot metadata, digest or path validation failed — do not surface it to callers.
      }
    }
    out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return out;
  }

  /** Đọc một snapshot (meta + manifest). Ném lỗi khi không có hoặc sai integrity. */
  get(meta: WorkspaceMeta, snapshotId: string): { snapMeta: WorkspaceSnapshotMeta; manifest: WorkspaceSnapshotManifestEntry[] } {
    assertWorkspaceDirectory(meta);
    if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_RE.test(snapshotId)) {
      throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
    }
    let dir: string;
    try {
      dir = resolveSnapshotPath(meta.dir, `${SNAPSHOTS_REL_DIR}/${snapshotId}`, true);
    } catch (err) {
      // Keep the public not-found contract stable without hiding traversal or symlink errors.
      if (err instanceof Error && err.message.startsWith('file does not exist in workspace:')) {
        throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
      }
      throw err;
    }
    let snapMeta: WorkspaceSnapshotMeta;
    let manifest: unknown;
    try {
      const snapshotMetaPath = resolveSnapshotPath(dir, 'snapshot.json', true);
      const manifestPath = resolveSnapshotPath(dir, 'manifest.json', true);
      snapMeta = JSON.parse(fs.readFileSync(snapshotMetaPath, 'utf8'));
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      throw new Error(`unknown snapshot "${snapshotId}" for workspace "${meta.id}"`);
    }
    if (!snapMeta || typeof snapMeta !== 'object' || Array.isArray(snapMeta)) {
      throw new Error(`snapshot "${snapshotId}" has invalid metadata`);
    }
    if (snapMeta.id !== snapshotId) {
      throw new Error(`snapshot metadata id does not match "${snapshotId}"`);
    }
    if (
      typeof snapMeta.name !== 'string' ||
      (snapMeta.backend !== 'local' && snapMeta.backend !== 'container') ||
      typeof snapMeta.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(snapMeta.createdAt)) ||
      !snapMeta.quota ||
      typeof snapMeta.quota !== 'object' ||
      Array.isArray(snapMeta.quota)
    ) {
      throw new Error(`snapshot "${snapshotId}" has invalid metadata fields`);
    }
    const quota = snapMeta.quota as unknown as Record<string, unknown>;
    const quotaFields = [
      'cpuCores', 'ramBytes', 'diskBytes', 'maxProcesses',
      'maxWriteBytes', 'maxWallMs', 'timeoutMs', 'maxOutputChars',
    ];
    if (quotaFields.some((field) => {
      const value = quota[field];
      return typeof value !== 'number' || !Number.isFinite(value) || value < 0;
    })) {
      throw new Error(`snapshot "${snapshotId}" has invalid quota metadata`);
    }
    if (snapMeta.workspaceId !== meta.id) {
      throw new Error(`snapshot "${snapshotId}" belongs to workspace "${snapMeta.workspaceId}", not "${meta.id}"`);
    }
    validateManifest(manifest, snapMeta);
    if (
      typeof snapMeta.manifestSha256 !== 'string' ||
      !SHA256_RE.test(snapMeta.manifestSha256) ||
      manifestSha256(manifest) !== snapMeta.manifestSha256
    ) {
      throw new Error(`snapshot "${snapshotId}" manifest integrity check failed`);
    }
    return { snapMeta, manifest };
  }

  /** Kiểm tra toàn vẹn snapshot: manifest, path containment, size và hash từng file. */
  verify(meta: WorkspaceMeta, snapshotId: string): { ok: boolean; problems: string[] } {
    let manifest: WorkspaceSnapshotManifestEntry[];
    let snapMeta: WorkspaceSnapshotMeta;
    try {
      const snapshot = this.get(meta, snapshotId);
      manifest = snapshot.manifest;
      snapMeta = snapshot.snapMeta;
    } catch (err) {
      return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
    }

    const problems: string[] = [];
    try {
      const currentDiskQuotaBytes = readCurrentWorkspaceDiskQuota(meta);
      if (snapMeta.totalBytes > currentDiskQuotaBytes) {
        problems.push(
          `snapshot exceeds current workspace disk quota (${snapMeta.totalBytes} > ${currentDiskQuotaBytes} bytes)`,
        );
      }
    } catch (err) {
      problems.push(
        `current workspace disk quota could not be verified: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    for (const entry of manifest) {
      try {
        assertWorkspaceDirectory(meta);
        const source = resolveSnapshotPath(
          meta.dir,
          `${SNAPSHOTS_REL_DIR}/${snapshotId}/files/${entry.relPath}`,
          true,
        );
        // Validate the destination too, before restore moves or writes anything.
        resolveSnapshotPath(meta.filesDir, entry.relPath, false);
        const stat = fs.statSync(source);
        if (!stat.isFile()) {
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
    assertWorkspaceFilesRoot(meta);
    const { snapMeta, manifest } = this.get(meta, snapshotId);
    // Read the persisted quota, not only this handle's cached metadata:
    // WorkspaceManager.updateQuota() may have changed it after this handle opened.
    const currentDiskQuotaBytes = readCurrentWorkspaceDiskQuota(meta);
    // Reject before verification/copy/backup so live files remain untouched.
    if (snapMeta.totalBytes > currentDiskQuotaBytes) {
      throw new Error(
        `snapshot "${snapshotId}" exceeds current workspace disk quota (${snapMeta.totalBytes} > ${currentDiskQuotaBytes} bytes)`,
      );
    }
    const verified = this.verify(meta, snapshotId);
    if (!verified.ok) {
      throw new Error(`snapshot "${snapshotId}" is corrupt: ${verified.problems.join('; ')}`);
    }

    const filesDir = meta.filesDir;
    // Even an empty manifest must not bypass validation of either filesystem root.
    resolveSnapshotPath(filesDir, '.', true);
    resolveSnapshotPath(
      meta.dir,
      `${SNAPSHOTS_REL_DIR}/${snapshotId}/files`,
      true,
    );
    // Validate every source and destination before moving existing workspace data.
    for (const entry of manifest) {
      assertWorkspaceFilesRoot(meta);
      resolveSnapshotPath(
        meta.dir,
        `${SNAPSHOTS_REL_DIR}/${snapshotId}/files/${entry.relPath}`,
        true,
      );
      resolveSnapshotPath(filesDir, entry.relPath, false);
    }
    fs.mkdirSync(filesDir, { recursive: true });
    assertWorkspaceFilesRoot(meta);
    // mkdtemp creates the backup directory exclusively with an unpredictable
    // suffix; never follow or reuse a pre-planted .restore-backup-* symlink.
    const backupDir = fs.mkdtempSync(path.join(meta.dir, '.restore-backup-'));
    try {
      resolveSnapshotPath(meta.dir, path.basename(backupDir), true);
    } catch (err) {
      fs.rmSync(backupDir, { recursive: true, force: true });
      throw err;
    }

    assertWorkspaceFilesRoot(meta);
    const originalEntries = fs.readdirSync(filesDir);
    const backedUpEntries: string[] = [];
    let backupComplete = false;
    let preserveBackup = false;

    try {
      try {
        for (const entry of originalEntries) {
          // A partial backup is still a destructive operation: revalidate the
          // live root before every move so a replaced parent/root cannot redirect
          // the next source path outside this workspace.
          assertWorkspaceFilesRoot(meta);
          fs.renameSync(path.join(filesDir, entry), path.join(backupDir, entry));
          backedUpEntries.push(entry);
        }
        backupComplete = true;

        for (const entry of manifest) {
          assertWorkspaceFilesRoot(meta);
          // Re-check containment immediately before each copy; never trust
          // a path merely because it was present in a previously read manifest.
          const src = resolveSnapshotPath(
            meta.dir,
            `${SNAPSHOTS_REL_DIR}/${snapshotId}/files/${entry.relPath}`,
            true,
          );
          const dest = resolveSnapshotPath(filesDir, entry.relPath, false);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          // Exclusive creation prevents a final-component symlink planted after path validation from being followed.
          fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
          assertWorkspaceFilesRoot(meta);
          if (!fs.lstatSync(dest).isFile() || sha256File(dest) !== entry.sha256) {
            throw new Error(`restored file failed verification: ${entry.relPath}`);
          }
        }
      } catch (err) {
        try {
          // During a partial backup move, leave files that were not moved in place.
          // After the full backup, remove partial snapshot files before restoring all originals.
          if (backupComplete) {
            assertWorkspaceFilesRoot(meta);
            clearDirContents(filesDir);
          }
          for (const backupEntry of backedUpEntries) {
            const backupPath = path.join(backupDir, backupEntry);
            if (pathEntryExistsIncludingSymlink(backupPath)) {
              // The partial-backup branch does not call clearDirContents();
              // it still must reject a workspace root swapped to a symlink.
              assertWorkspaceFilesRoot(meta);
              fs.renameSync(backupPath, path.join(filesDir, backupEntry));
            }
          }
        } catch (rollbackErr) {
          preserveBackup = true;
          throw new Error(
            `restore failed and rollback was incomplete; backup preserved at ${backupDir}: ${(rollbackErr as Error).message}`,
          );
        }
        throw new Error(`restore failed, workspace rolled back: ${(err as Error).message}`);
      }
    } finally {
      if (!preserveBackup) {
        assertWorkspaceFilesRoot(meta);
        const safeBackupDir = resolveSnapshotPath(meta.dir, path.basename(backupDir), true);
        const backupStat = fs.lstatSync(safeBackupDir);
        if (!backupStat.isDirectory() || backupStat.isSymbolicLink()) {
          throw new Error('workspace restore backup is no longer a regular directory');
        }
        fs.rmSync(safeBackupDir, { recursive: true, force: true });
      }
    }
    return snapMeta;
  }

  /** Xoá một snapshot (trả false khi không có). */
  delete(meta: WorkspaceMeta, snapshotId: string): boolean {
    assertWorkspaceDirectory(meta);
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
