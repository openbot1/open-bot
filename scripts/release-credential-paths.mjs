import fs from 'node:fs';

/**
 * Check credential-file metadata without opening or logging secret contents.
 *
 * Apple notarization expects APPLE_API_KEY to name a local .p8 key file.
 */
export function isRegularFile(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false;
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}
