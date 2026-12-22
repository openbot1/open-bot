/**
 * Display form for raw ids (Nolane pass): a UUID in the UI reads as
 * debug output. Show a short prefix; the full id stays available
 * via title/copy where the caller wires it.
 */
export function shortId(id: string): string {
  if (!id) return id;
  return id.length > 13 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}
