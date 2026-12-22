/**
 * Three credential kinds, three Vault namespaces (v0.7, ROADMAP §2d:
 * "Tách 3 loại credential: token phiên, OAuth refresh token, API key
 * — không trộn lẫn").
 *
 *   'session'       — session tokens (key = account id)
 *   'oauth-refresh' — OAuth refresh tokens (key = provider/service id)
 *   'provider'      — provider API keys (key = provider id)
 *
 * Other namespaces exist for other secrets ('api' = Local API token,
 * 'service-account' = service-account tokens, 'mcp', 'plugin',
 * 'identity' = display-only provider identities — see identity.ts),
 * but the three kinds above must never be read from, or written to,
 * each other's namespace. New code uses the constants + helpers here;
 * `migrateCredentials` moves secrets that older versions stored in
 * the wrong place.
 */
import type { Vault } from '../vault/vault';

/** The three credential namespaces. */
export const CREDENTIAL_NAMESPACES = {
  session: 'session',
  oauthRefresh: 'oauth-refresh',
  apiKey: 'provider',
} as const;

export type CredentialKind = keyof typeof CREDENTIAL_NAMESPACES;

/** Namespace for a credential kind. */
export function namespaceFor(kind: CredentialKind): string {
  return CREDENTIAL_NAMESPACES[kind];
}

export interface CredentialMigrationMove {
  fromNamespace: string;
  toNamespace: string;
  key: string;
}

export interface CredentialMigrationReport {
  moved: CredentialMigrationMove[];
  /** Keys that were already in the right place (or had a conflict). */
  skipped: string[];
}

/**
 * Move credentials that live in a wrong namespace to the right one.
 *
 * Rules (all idempotent — running twice moves nothing the second time):
 *  - 'oauth' (v0.4 name) -> 'oauth-refresh' for every key. v0.4
 *    stored OAuth refresh tokens under 'oauth'; v0.7 uses
 *    'oauth-refresh', so the old entries are moved, not copied.
 *  - 'provider' keys starting with 'session-' -> 'session' namespace
 *    (prefix stripped). A session token must never sit next to API keys.
 *  - 'session' keys starting with 'api-key-' -> 'provider' namespace
 *    (prefix stripped). An API key must never sit next to sessions.
 *
 * A conflicting or unverifiable destination leaves the source intact
 * for operator review. Even a matching active/session-only value is not
 * enough: the destination must be confirmed durable before source deletion.
 */
export function migrateCredentials(vault: Vault): CredentialMigrationReport {
  // This helper is safe to call defensively, even outside desktop bootstrap:
  // NO_STORAGE is process-lifetime memory only, so moving credentials here
  // would create a destination that disappears on restart. Leave every source
  // untouched and report the outstanding namespace findings instead.
  if (vault.isNoStorage()) {
    return {
      moved: [],
      skipped: auditCredentialNamespaces(vault).map((finding) => `${finding} (NO_STORAGE enabled; deferred)`),
    };
  }

  const moved: CredentialMigrationMove[] = [];
  const skipped: string[] = [];

  const move = (fromNs: string, toNs: string, fromKey: string, toKey: string): void => {
    const value = vault.getSecret(fromNs, fromKey);
    if (value === null) return;

    // Namespace relocation must not silently turn a session-only credential
    // into a durable one. Only move a source that is itself persisted and
    // whose active value still agrees with that persisted value.
    const durableSource = vault.getDurableSecret(fromNs, fromKey);
    if (durableSource === null) {
      skipped.push(`${fromNs}:${fromKey} (nguồn chỉ tồn tại trong phiên; không ghi bền vững)`);
      return;
    }
    if (durableSource !== value) {
      skipped.push(`${fromNs}:${fromKey} (nguồn phiên khác với giá trị bền vững)`);
      return;
    }

    // A session-only or NO_STORAGE shadow is not a durable destination.
    // Never delete the source merely because hasSecret()/getSecret() sees
    // an in-memory value. Keep conflicts untouched for operator review.
    const existing = vault.getSecret(toNs, toKey);
    if (existing !== null && existing !== value) {
      skipped.push(`${fromNs}:${fromKey} (đích ${toNs}:${toKey} đã có giá trị khác)`);
      return;
    }

    const durableExisting = vault.getDurableSecret(toNs, toKey);
    if (durableExisting !== null && durableExisting !== value) {
      skipped.push(`${fromNs}:${fromKey} (đích ${toNs}:${toKey} có giá trị bền vững khác)`);
      return;
    }

    // Promote a matching session-only value, or create the destination.
    // setSecret throws on refusal/write failure; source deletion is only
    // allowed after a disk reload confirms the exact same plaintext.
    if (durableExisting === null) {
      vault.setSecret(toNs, toKey, value);
    }
    if (vault.getDurableSecret(toNs, toKey) !== value) {
      skipped.push(`${fromNs}:${fromKey} (đích ${toNs}:${toKey} chưa xác minh được dữ liệu bền vững)`);
      return;
    }

    vault.deleteSecret(fromNs, fromKey);
    moved.push({ fromNamespace: fromNs, toNamespace: toNs, key: fromKey });
  };

  for (const key of vault.listSecrets('oauth')) {
    move('oauth', CREDENTIAL_NAMESPACES.oauthRefresh, key, key);
  }
  for (const key of vault.listSecrets(CREDENTIAL_NAMESPACES.apiKey)) {
    if (key.startsWith('session-')) {
      move(CREDENTIAL_NAMESPACES.apiKey, CREDENTIAL_NAMESPACES.session, key, key.slice('session-'.length));
    }
  }
  for (const key of vault.listSecrets(CREDENTIAL_NAMESPACES.session)) {
    if (key.startsWith('api-key-')) {
      move(CREDENTIAL_NAMESPACES.session, CREDENTIAL_NAMESPACES.apiKey, key, key.slice('api-key-'.length));
    }
  }
  return { moved, skipped };
}

/**
 * Audit helper: list every secret whose namespace is one of the three
 * credential namespaces but whose key looks like it belongs to
 * another kind. Returns human-readable findings (empty = clean).
 * Used by tests + the startup log; it never returns secret values.
 */
export function auditCredentialNamespaces(vault: Vault): string[] {
  const findings: string[] = [];
  for (const key of vault.listSecrets('oauth')) {
    findings.push(`oauth:${key} nên nằm ở oauth-refresh`);
  }
  for (const key of vault.listSecrets(CREDENTIAL_NAMESPACES.apiKey)) {
    if (key.startsWith('session-')) findings.push(`provider:${key} nên nằm ở session`);
  }
  for (const key of vault.listSecrets(CREDENTIAL_NAMESPACES.session)) {
    if (key.startsWith('api-key-')) findings.push(`session:${key} nên nằm ở provider`);
  }
  return findings;
}
