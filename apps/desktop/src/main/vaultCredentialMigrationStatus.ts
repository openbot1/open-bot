export type CredentialMigrationStatus = 'complete' | 'deferred' | 'attention';

export interface CredentialMigrationStatusSnapshot {
  status: CredentialMigrationStatus;
  pendingCount: number;
}

export function readCredentialMigrationStatusSnapshot(
  currentStatus: CredentialMigrationStatus,
  readPendingCount: () => number,
): CredentialMigrationStatusSnapshot {
  const pendingCount = readPendingCount();
  if (!Number.isSafeInteger(pendingCount) || pendingCount < 0) {
    throw new RangeError('pending credential migration count must be a non-negative safe integer.');
  }
  const status: CredentialMigrationStatus =
    currentStatus === 'attention' && pendingCount > 0
      ? 'attention'
      : pendingCount > 0
        ? 'deferred'
        : 'complete';
  return {status, pendingCount};
}
