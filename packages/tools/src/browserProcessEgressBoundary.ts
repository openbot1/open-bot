/**
 * Fail-closed launch gate for Chromium until an OS-enforced, process-tree
 * TCP/UDP egress boundary is installed and verified on the current host.
 *
 * This intentionally has no environment-variable or renderer-controlled
 * override. The native provider must replace this unconditional refusal only
 * after platform-specific enforcement and cleanup acceptance is complete.
 */
export interface BrowserProcessEgressBoundaryStatus {
  available: false;
  reason: string;
}

const BROWSER_EGRESS_UNAVAILABLE_REASON =
  'Browser automation is disabled: no verified OS-level process-tree TCP/UDP egress boundary is installed.';

/** Read-only readiness snapshot; it never attempts to install or bypass policy. */
export function getBrowserProcessEgressBoundaryStatus(): BrowserProcessEgressBoundaryStatus {
  return { available: false, reason: BROWSER_EGRESS_UNAVAILABLE_REASON };
}

export function assertBrowserProcessEgressBoundaryReady(): void {
  throw new Error(getBrowserProcessEgressBoundaryStatus().reason);
}
