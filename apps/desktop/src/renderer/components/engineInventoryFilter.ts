export type EngineInventoryStatusFilter = 'all' | 'available' | 'attention';

export interface EngineInventorySearchable {
  label: string;
  status: string;
  binary?: string | null;
  binaryPath?: string | null;
  version?: string | null;
  reasonDetail?: string | null;
  account?: { label?: string | null } | null;
}

/**
 * Search only human-visible engine metadata. Never include raw credentials,
 * environment variables, or internal engine identifiers in the index.
 */
export function filterEngineInventory<T extends EngineInventorySearchable>(
  engines: readonly T[],
  query: string,
  statusFilter: EngineInventoryStatusFilter,
): T[] {
  const normalizedQuery = query
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');

  return engines.filter((engine) => {
    if (statusFilter === 'available' && engine.status !== 'available') return false;
    if (statusFilter === 'attention' && engine.status === 'available') return false;
    if (!normalizedQuery) return true;

    const searchableText = [
      engine.label,
      engine.binary,
      engine.binaryPath,
      engine.version,
      engine.account?.label,
      engine.reasonDetail,
    ]
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .join(' ')
      .normalize('NFKC')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '');

    return searchableText.includes(normalizedQuery);
  });
}
