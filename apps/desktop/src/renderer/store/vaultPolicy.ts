export interface VaultNoStorageStatus {
  enabled: boolean;
}

/**
 * IPC types disappear at runtime. Treat malformed or missing Vault state as
 * unknown so renderer persistence remains disabled until the policy is known.
 */
export function isVaultNoStorageStatus(value: unknown): value is VaultNoStorageStatus {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { enabled?: unknown }).enabled === 'boolean';
}
