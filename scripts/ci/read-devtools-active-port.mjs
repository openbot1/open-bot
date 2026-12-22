import { readFileSync } from 'node:fs';
import path from 'node:path';

const ACTIVE_PORT_FILE = 'DevToolsActivePort';

/**
 * Read Chromium's OS-assigned DevTools port from an isolated user-data dir.
 *
 * Windows can briefly deny synchronous reads while Chromium replaces the
 * active-port file. Treat that sharing violation like a not-yet-published file;
 * the caller's bounded startup loop retries. Invalid file contents and other
 * filesystem failures still fail closed.
 */
export function readDevToolsPort(userDataDir, readFile = readFileSync) {
  let raw;
  try {
    raw = readFile(path.join(userDataDir, ACTIVE_PORT_FILE), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'EBUSY') return null;
    throw error;
  }

  const [portLine, webSocketPath] = raw.split(/\r?\n/);
  if (!/^\d+$/.test(portLine ?? '') || !webSocketPath?.startsWith('/devtools/browser/')) {
    throw new Error('Packaged Electron wrote an invalid DevToolsActivePort file.');
  }

  const port = Number(portLine);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('Packaged Electron wrote an invalid DevTools port.');
  }
  return port;
}
