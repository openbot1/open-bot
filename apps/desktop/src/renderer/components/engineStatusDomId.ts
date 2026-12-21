/**
 * Encode an engine kind as a DOM-safe, collision-free identifier segment.
 *
 * Replacing punctuation with a shared placeholder can map distinct
 * custom engine IDs (for example "a:b" and "a/b") to the same DOM id.
 * Encoding Unicode code points preserves identity while using only
 * lowercase hexadecimal digits and separators.
 */
export function engineStatusDomId(kind: string): string {
  const encoded = Array.from(kind, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint.toString(16);
  }).join('-');
  return 'engine-' + (encoded || 'empty');
}
