export interface PluginSource {
  kind: 'git' | 'url' | 'local';
  url?: string;
  path?: string;
}

/**
 * Classifies a user-entered plugin source using the schemes supported by
 * the main-process installer. Match git+https before generic HTTPS so this
 * explicit Git scheme cannot fall through to URL-bundle handling.
 */
export function pluginSourceOf(input: string): PluginSource {
  const trimmed = input.trim();
  if (/^git\+https:\/\//i.test(trimmed)) {
    return { kind: 'git', url: trimmed };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    let pathname = '';
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return { kind: 'url', url: trimmed };
    }
    return /\.git\/?$/i.test(pathname)
      ? { kind: 'git', url: trimmed }
      : { kind: 'url', url: trimmed };
  }
  return { kind: 'local', path: trimmed };
}
