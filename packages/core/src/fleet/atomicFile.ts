import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Durable same-directory replacement for small Fleet JSON snapshots.
 * The temp file is fsynced before rename; the containing directory is then
 * fsynced where the platform supports directory handles.
 */
export function writeFleetFileAtomically(filePath: string, contents: string, mode = 0o600): void {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${randomUUID()}`;
  let fd: number | undefined;

  try {
    fd = fs.openSync(tmp, 'wx', mode);
    fs.writeFileSync(fd, contents, 'utf8');
    try {
      fs.fchmodSync(fd, mode);
    } catch (error) {
      // Windows does not implement POSIX file modes; other failures are real.
      if (process.platform !== 'win32') throw error;
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    fs.renameSync(tmp, filePath);

    if (process.platform !== 'win32') {
      const directoryFd = fs.openSync(directory, fs.constants.O_RDONLY);
      try {
        fs.fsyncSync(directoryFd);
      } finally {
        fs.closeSync(directoryFd);
      }
    }
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* preserve the original write error */ }
    }
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // A leftover unique temp file is harmless; the destination was never
      // partially overwritten. Startup cleanup can remove abandoned temps.
    }
  }
}
