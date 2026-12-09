import fs from 'node:fs';
import path from 'node:path';

const BASE64_CONTENT = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Check credential-file metadata without opening or logging secret contents.
 */
export function isRegularFile(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false;
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Accept the two APPLE_API_KEY forms supported by electron-builder:
 * an existing regular .p8 path, or one-line standard Base64 file contents.
 * The Base64 value is shape-checked only; its secret contents are not decoded,
 * opened, logged, or written by this preflight helper.
 */
export function isAppleApiKeyCredential(value) {
  if (typeof value !== 'string' || value.length === 0) return false;

  if (path.extname(value).toLowerCase() === '.p8') {
    return isRegularFile(value);
  }

  // Do not mistake an existing non-.p8 path for a Base64 credential.
  if (fs.existsSync(value)) return false;

  return value.length >= 4 && value.length % 4 === 0 && BASE64_CONTENT.test(value);
}
