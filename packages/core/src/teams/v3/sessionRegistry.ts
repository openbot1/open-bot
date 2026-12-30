/**
 * Agent Teams v3 — session registry: 1 team/session (v1.11, Đội T3).
 *
 * Giới hạn đã biết của Claude Code Agent Teams (survey v1.11 §3):
 * 1 session chỉ có 1 team; teammate không tạo team con. Registry
 * này thi hành 2 luật đó trên disk:
 *
 * - `sessions.json` trong teams-v3/ map sessionId → teamId. Tạo
 *   team cho session đã có team → lỗi (phải dissolve team cũ trước).
 * - Teammate tạo team (team con) → lỗi ở service v3 — registry chỉ
 *   lưu session của lead; hàm `assertCanCreateTeam` kiểm tra cả 2.
 *
 * Ghi file nguyên tử (temp + rename, mode 0600). Mutations lấy
 * exclusive lock bằng sidecar file để serialize create/dissolve từ
 * desktop/CLI process khác nhau; registry lỗi hoặc lock bận fail closed.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  TEAMS_V3_DIR,
  TEAM_V3_SESSIONS_FILE,
  type TeamSessionEntry,
  type TeamV3Result,
} from './types';

/** Thư mục v3: `<baseDir>/teams-v3/`. */
export function teamV3Dir(baseDir: string): string {
  return path.join(baseDir, TEAMS_V3_DIR);
}

/** Đường dẫn file registry session. */
export function teamV3SessionsPath(baseDir: string): string {
  return path.join(teamV3Dir(baseDir), TEAM_V3_SESSIONS_FILE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateSessionEntries(value: unknown): string[] {
  if (!Array.isArray(value)) return ['entries phải là array.'];
  const errors: string[] = [];
  const sessionIds = new Set<string>();
  const teamIds = new Set<string>();
  for (const [index, entry] of value.entries()) {
    if (!isRecord(entry)
      || typeof entry.sessionId !== 'string' || !entry.sessionId.trim()
      || typeof entry.teamId !== 'string' || !entry.teamId.trim()
      || typeof entry.teamName !== 'string' || !entry.teamName.trim()
      || typeof entry.createdAt !== 'number' || !Number.isFinite(entry.createdAt) || entry.createdAt < 0) {
      errors.push(`entry ${index + 1} không hợp lệ.`);
      continue;
    }
    if (sessionIds.has(entry.sessionId)) errors.push(`sessionId bị trùng: ${entry.sessionId}.`);
    if (teamIds.has(entry.teamId)) errors.push(`teamId bị trùng: ${entry.teamId}.`);
    sessionIds.add(entry.sessionId);
    teamIds.add(entry.teamId);
  }
  return errors;
}

function writeSessionRegistryUnlocked(baseDir: string, entries: TeamSessionEntry[]): TeamV3Result<void> {
  const errors = validateSessionEntries(entries);
  if (errors.length > 0) return { ok: false, error: 'Registry session không hợp lệ: ' + errors.join(' ') };
  try {
    fs.mkdirSync(teamV3Dir(baseDir), { recursive: true });
    const filePath = teamV3SessionsPath(baseDir);
    const tmpPath = `${filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify({ version: 3, entries }, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    return { ok: true, value: undefined };
  } catch (err) {
    return { ok: false, error: `Không ghi được registry session v3: ${(err as Error).message}` };
  }
}

function isStaleRegistryLock(lockPath: string): boolean {
  try {
    const stat = fs.statSync(lockPath);
    const raw = fs.readFileSync(lockPath, 'utf8');
    let lock: unknown;
    try {
      lock = JSON.parse(raw);
    } catch {
      return Date.now() - stat.mtimeMs > 120_000;
    }
    if (!isRecord(lock) || !Number.isSafeInteger(lock.pid) || (lock.pid as number) <= 0) {
      return Date.now() - stat.mtimeMs > 120_000;
    }
    try {
      process.kill(lock.pid as number, 0);
      return false;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'ESRCH';
    }
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

function withSessionRegistryLock<T>(
  baseDir: string,
  operation: () => TeamV3Result<T>,
): TeamV3Result<T> {
  const lockPath = `${teamV3SessionsPath(baseDir)}.lock`;
  let fd: number | null = null;
  try {
    fs.mkdirSync(teamV3Dir(baseDir), { recursive: true });
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || !isStaleRegistryLock(lockPath)) {
        return { ok: false, error: 'Registry session đang được cập nhật bởi process khác; hãy thử lại.' };
      }

      // Stale-owner checks and unlink must be serialized. Without this second
      // exclusive lease, two contenders can both observe the old PID, then
      // the slower contender can unlink the fresh lock created by the first.
      const recoveryLockPath = `${lockPath}.recovery`;
      let recoveryFd: number;
      try {
        recoveryFd = fs.openSync(recoveryLockPath, 'wx', 0o600);
      } catch {
        return {
          ok: false,
          error: 'Registry session đang được phục hồi bởi process khác (hoặc còn recovery lock cũ); hãy thử lại sau khi xác minh owner.',
        };
      }

      try {
        fs.writeFileSync(recoveryFd, JSON.stringify({ pid: process.pid, acquiredAt: Date.now() }));
        fs.fsyncSync(recoveryFd);

        // The registry lock may have been replaced while this process waited
        // to acquire the recovery lease. Re-check its owner under the lease
        // before unlinking anything.
        if (!isStaleRegistryLock(lockPath)) {
          return { ok: false, error: 'Registry session vừa được process khác khóa; hãy thử lại.' };
        }
        try {
          fs.unlinkSync(lockPath);
        } catch (unlinkError) {
          if ((unlinkError as NodeJS.ErrnoException).code !== 'ENOENT') {
            return { ok: false, error: `Không thể thu hồi lock registry cũ: ${(unlinkError as Error).message}` };
          }
        }
        try {
          fd = fs.openSync(lockPath, 'wx', 0o600);
        } catch {
          return { ok: false, error: 'Registry session vừa được process khác khóa; hãy thử lại.' };
        }
      } finally {
        try { fs.closeSync(recoveryFd); } catch { /* already closed */ }
        try { fs.unlinkSync(recoveryLockPath); } catch { /* stale recovery lease fails closed */ }
      }
    }
    if (fd === null) throw new Error('Không lấy được file descriptor cho registry lock.');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, acquiredAt: Date.now() }));
    fs.fsyncSync(fd);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* no-op */ }
      try { fs.unlinkSync(lockPath); } catch { /* no-op */ }
    }
    return { ok: false, error: `Không thể khóa registry session: ${(err as Error).message}` };
  }

  if (fd === null) return { ok: false, error: 'Không thể lấy lock registry session.' };
  try {
    return operation();
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
    try { fs.unlinkSync(lockPath); } catch { /* stale recovery handles a crash */ }
  }
}

/** Đọc registry session; file chưa có → registry rỗng, file lỗi → loadError. */
export function readSessionRegistry(
  baseDir: string,
): { entries: TeamSessionEntry[]; loadError?: string } {
  let raw: string;
  try {
    raw = fs.readFileSync(teamV3SessionsPath(baseDir), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { entries: [] };
    return { entries: [], loadError: `Không đọc được registry session v3: ${(err as Error).message}` };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 3 || !Array.isArray(parsed.entries)) {
      return { entries: [], loadError: 'File registry session v3 không đúng version/định dạng.' };
    }
    const errors = validateSessionEntries(parsed.entries);
    if (errors.length > 0) {
      return { entries: [], loadError: 'File registry session v3 có dữ liệu không hợp lệ: ' + errors.join(' ') };
    }
    return { entries: parsed.entries as TeamSessionEntry[] };
  } catch (err) {
    return { entries: [], loadError: `File registry session v3 lỗi JSON: ${(err as Error).message}` };
  }
}

/** Ghi registry session đã validate (nguyên tử temp + rename, mode 0600). */
export function writeSessionRegistry(baseDir: string, entries: TeamSessionEntry[]): TeamV3Result<void> {
  return withSessionRegistryLock(baseDir, () => writeSessionRegistryUnlocked(baseDir, entries));
}

/** Team của một session (undefined khi session chưa có team); lỗi registry được ném ra. */
export function teamOfSession(baseDir: string, sessionId: string): TeamSessionEntry | undefined {
  const loaded = readSessionRegistry(baseDir);
  if (loaded.loadError) throw new Error('Agent Teams session registry could not load: ' + loaded.loadError);
  return loaded.entries.find((entry) => entry.sessionId === sessionId);
}

/** Session có team chưa (để chặn tạo team thứ 2). */
export function sessionHasTeam(baseDir: string, sessionId: string): boolean {
  return teamOfSession(baseDir, sessionId) !== undefined;
}

/**
 * Kiểm tra có được tạo team mới không:
 * - sessionId rỗng → lỗi (team phải gắn với một session).
 * - session đã có team → lỗi, nêu team đang có (1 team/session).
 * - actor là teammate của team khác (team con) → lỗi.
 * - registry lỗi/đang không đọc được → fail closed.
 */
export function assertCanCreateTeam(
  baseDir: string,
  sessionId: string,
  actor: { isTeammateOfTeamId?: string } = {},
): TeamV3Result<void> {
  if (!sessionId.trim()) {
    return { ok: false, error: 'Tạo team cần sessionId (mỗi team gắn với một session).' };
  }
  if (actor.isTeammateOfTeamId) {
    return {
      ok: false,
      error: `Teammate không được tạo team con (bạn đang là teammate của team ${actor.isTeammateOfTeamId}). Chỉ lead/session chính mới tạo team.`,
    };
  }
  const loaded = readSessionRegistry(baseDir);
  if (loaded.loadError) {
    return { ok: false, error: 'Không thể tạo team vì registry session không đọc được: ' + loaded.loadError };
  }
  const existing = loaded.entries.find((entry) => entry.sessionId === sessionId);
  if (existing) {
    return {
      ok: false,
      error: `Session "${sessionId}" đã có team "${existing.teamName}" (${existing.teamId}) — 1 session chỉ có 1 team. Dissolve team cũ trước khi tạo team mới.`,
    };
  }
  return { ok: true, value: undefined };
}

/** Đăng ký team mới; transaction lock kiểm tra lại uniqueness trước khi ghi. */
export function registerTeamSession(
  baseDir: string,
  entry: TeamSessionEntry,
): TeamV3Result<TeamSessionEntry> {
  return withSessionRegistryLock(baseDir, () => {
    const loaded = readSessionRegistry(baseDir);
    if (loaded.loadError) {
      return { ok: false, error: 'Không thể đăng ký team vì registry session không đọc được: ' + loaded.loadError };
    }
    const existingSession = loaded.entries.find((item) => item.sessionId === entry.sessionId);
    if (existingSession) {
      return { ok: false, error: `Session "${entry.sessionId}" đã được đăng ký cho team "${existingSession.teamName}" (${existingSession.teamId}).` };
    }
    const existingTeam = loaded.entries.find((item) => item.teamId === entry.teamId);
    if (existingTeam) {
      return { ok: false, error: `Team "${entry.teamId}" đã được đăng ký cho session "${existingTeam.sessionId}".` };
    }
    const written = writeSessionRegistryUnlocked(baseDir, [...loaded.entries, entry]);
    if (!written.ok) return { ok: false, error: written.error };
    return { ok: true, value: entry };
  });
}

/**
 * Dissolve a team while holding the session-registry transaction lock.
 * The registry remains intact if the team transition is rejected; another
 * process cannot reserve the same session between the state change and unlink.
 */
export function dissolveTeamSession<T>(
  baseDir: string,
  teamId: string,
  dissolve: () => TeamV3Result<T>,
): TeamV3Result<T> {
  return withSessionRegistryLock(baseDir, () => {
    const loaded = readSessionRegistry(baseDir);
    if (loaded.loadError) {
      return { ok: false, error: 'Không thể giải tán team vì registry session không đọc được: ' + loaded.loadError };
    }
    const result = dissolve();
    if (!result.ok) return result;
    const next = loaded.entries.filter((entry) => entry.teamId !== teamId);
    if (next.length !== loaded.entries.length) {
      const written = writeSessionRegistryUnlocked(baseDir, next);
      if (!written.ok) {
        return { ok: false, error: 'Team đã được giải tán nhưng chưa thể cập nhật session registry: ' + written.error };
      }
    }
    return result;
  });
}

/** Gỡ team khỏi session; registry lỗi/lock bận không bị ghi đè. */
export function unregisterTeamSession(baseDir: string, teamId: string): TeamV3Result<void> {
  return withSessionRegistryLock(baseDir, () => {
    const loaded = readSessionRegistry(baseDir);
    if (loaded.loadError) {
      return { ok: false, error: 'Không thể gỡ team vì registry session không đọc được: ' + loaded.loadError };
    }
    const next = loaded.entries.filter((entry) => entry.teamId !== teamId);
    if (next.length === loaded.entries.length) return { ok: true, value: undefined };
    return writeSessionRegistryUnlocked(baseDir, next);
  });
}

/** Liệt kê mọi session đang có team; không trình bày registry hỏng như danh sách rỗng. */
export function listTeamSessions(baseDir: string): TeamSessionEntry[] {
  const loaded = readSessionRegistry(baseDir);
  if (loaded.loadError) throw new Error('Agent Teams session registry could not load: ' + loaded.loadError);
  return loaded.entries;
}
