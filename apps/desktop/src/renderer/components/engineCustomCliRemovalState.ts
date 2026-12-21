/** Single-flight guard for removing one custom ACP CLI. */
export function reserveCustomCliRemoval(pending: Set<string>, kind: string): boolean {
  if (pending.has(kind)) return false;
  pending.add(kind);
  return true;
}

/** Release only the completed custom CLI removal; other IDs remain locked. */
export function releaseCustomCliRemoval(pending: Set<string>, kind: string): void {
  pending.delete(kind);
}
