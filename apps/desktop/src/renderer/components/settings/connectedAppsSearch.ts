import type { ConnectedAppView } from '../../types';
import { normalizeSearchText } from './settingsTabs.ts';

/**
 * Filter the connected-app catalogue by user-visible metadata.
 * Secrets, Vault namespace/key identifiers, and credentials are
 * deliberately excluded from the searchable fields.
 *
 * All query terms must match somewhere in the same app. Matching is
 * case-insensitive and diacritic-insensitive (for example, "ghi chu"
 * matches "Ghi chú").
 */
export function filterConnectedApps(
  apps: readonly ConnectedAppView[],
  query: string,
  statusLabel: (status: ConnectedAppView['authStatus']) => string,
  approvalLabel = 'needs approval',
): ConnectedAppView[] {
  const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...apps];

  return apps.filter((entry) => {
    const searchableText = [
      entry.app.id,
      entry.app.label,
      entry.app.description,
      entry.app.source,
      entry.app.toolkit,
      entry.authStatus,
      statusLabel(entry.authStatus),
      entry.accountLabel,
      ...entry.app.tools.flatMap((tool) => [
        tool.name,
        tool.description,
        tool.needsApproval ? approvalLabel : '',
      ]),
    ].filter(Boolean).join(' ');
    const normalized = normalizeSearchText(searchableText);
    return tokens.every((token) => normalized.includes(token));
  });
}
