/**
 * Temporary fail-closed guard for Chromium-based browser automation.
 * No Browser V1/V2 process may start until an OS-enforced descendant-tree
 * egress boundary and zero-direct-egress proof are available.
 *
 * No environment-variable or renderer-controlled override is provided.
 */
export const BROWSER_PROCESS_EGRESS_BOUNDARY_REQUIRED =
  'Browser automation is disabled until a native OS-enforced process-tree egress boundary is installed and verified.';

export function assertBrowserProcessEgressBoundaryReady(): never {
  throw new Error(BROWSER_PROCESS_EGRESS_BOUNDARY_REQUIRED);
}
