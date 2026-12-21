import { readFileSync } from 'node:fs';
import path from 'node:path';

const ACTIVE_PORT_FILE = 'DevToolsActivePort';

/**
 * Read Chromium's OS-assigned DevTools port from an isolated Electron profile.
 * Returns null until the complete file appears. EBUSY is retryable on Windows
 * while Chromium atomically replaces the file; all other IO errors fail closed.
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
  if (!portLine || !webSocketPath) return null;
  if (!/^\d+$/.test(portLine)) {
    throw new Error('Chromium DevToolsActivePort contains a non-numeric port.');
  }
  const port = Number(portLine);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('Chromium DevToolsActivePort contains an invalid TCP port: ' + portLine);
  }
  if (!webSocketPath.startsWith('/devtools/browser/')) {
    throw new Error('Chromium DevToolsActivePort contains an invalid browser WebSocket path.');
  }
  return port;
}
