import { readFile } from 'node:fs/promises';
import nodePath from 'node:path';

const ACTIVE_PORT_FILE = 'DevToolsActivePort';

/**
 * Read Chromium's OS-assigned DevTools port from a dedicated user-data directory.
 *
 * Electron must be launched with --remote-debugging-port=0 and that same
 * --user-data-dir. Chromium writes the selected port and browser WebSocket path
 * to DevToolsActivePort only after it has bound the debugging server.
 *
 * Returns null while Chromium has not published a complete file. It never
 * reserves/closes a socket or guesses a port, so there is no close-before-bind
 * handoff race.
 */
export async function readDevToolsPort(userDataDir) {
  let contents;
  try {
    contents = await readFile(nodePath.join(userDataDir, ACTIVE_PORT_FILE), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }

  const [portLine, webSocketPath] = contents.split(/\r?\n/);
  if (!portLine || !webSocketPath) return null;
  if (!/^\d+$/.test(portLine)) {
    throw new Error('Chromium DevToolsActivePort contains a non-numeric port.');
  }

  const port = Number(portLine);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Chromium DevToolsActivePort contains an invalid TCP port: ${portLine}`);
  }
  if (!webSocketPath.startsWith('/devtools/browser/')) {
    throw new Error('Chromium DevToolsActivePort contains an invalid browser WebSocket path.');
  }

  return port;
}
