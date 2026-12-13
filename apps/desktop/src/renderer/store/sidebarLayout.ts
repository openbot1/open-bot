import type { UiLayoutValue } from './persistedStore';

/**
 * Resolve the initial sidebar state without overwriting an explicit user
 * choice. A narrow first-run window starts collapsed; once saved, the
 * persisted choice wins across future launches and window sizes.
 */
export function resolveSidebarCollapsed(layout: UiLayoutValue, viewportWidth: number): boolean {
  if (typeof layout.sidebarCollapsed === 'boolean') return layout.sidebarCollapsed;
  return Number.isFinite(viewportWidth) && viewportWidth < 760;
}
