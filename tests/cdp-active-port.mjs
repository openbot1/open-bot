import { readFileSync } from 'node:fs';
import path from 'node:path';

const ACTIVE_PORT_FILE = 'DevToolsActivePort';

/**
 * Read Chromium's OS-assigned DevTools port from an isolated Electron profile.
 * If the ActivePort file is absent, transiently locked or partial, an optional
 * child-owned stderr snapshot may supply Chromium's loopback DevTools endpoint.
 * Permanent IO errors and malformed complete files still fail closed.
 */
function readDevToolsPortFromOutput(output) {
  if (typeof output !== 'string' || output.length === 0) return null;
  const matches = [...output.matchAll(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\/[^\s]+/g)];
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const port = Number(matches[index][1]);
    if (Number.isSafeInteger(port) && port >= 1 && port <= 65535) return port;
  }
  return null;
}

export function readDevToolsPort(userDataDir, readFile = readFileSync, startupOutput = '') {
  let raw;
  try {
    raw = readFile(path.join(userDataDir, ACTIVE_PORT_FILE), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'EBUSY') return readDevToolsPortFromOutput(startupOutput);
    throw error;
  }

  const [portLine, webSocketPath] = raw.split(/\r?\n/);
  if (!portLine || !webSocketPath) return readDevToolsPortFromOutput(startupOutput);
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
