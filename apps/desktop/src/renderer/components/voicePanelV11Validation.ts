/**
 * Parse a voice barge-in threshold without accepting numeric prefixes.
 *
 * Number.parseFloat('0.5garbage') returns 0.5; the settings field must
 * reject the entire input instead of silently accepting a valid prefix.
 */
export function parseVoicePanelV11Threshold(raw: string): number | null {
  const value = raw.trim();
  if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/.test(value)) return null;

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : null;
}
