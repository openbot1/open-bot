/**
 * Harness for tests/update-banner-policy-required-renderer.test.mjs.
 *
 * Mounts the real UpdateBanner in a bare Electron renderer with no preload
 * or main-process dependencies. The test first dismisses an optional update,
 * then changes the same mounted component to a mandatory policy update.
 */
import { createRoot, type Root } from 'react-dom/client';
import UpdateBanner from '../../apps/desktop/src/renderer/components/UpdateBanner';
import type { UpdateStatusView } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;
let status: UpdateStatusView;

function freshOptionalStatus(): UpdateStatusView {
  return {
    track: 'stable',
    currentVersion: '0.1.0',
    available: true,
    latestVersion: '0.2.0',
    latestTag: 'v0.2.0',
    htmlUrl: 'https://example.invalid/releases/v0.2.0',
    checkFailed: false,
    feedStatus: 'github-stable',
    updateRequired: false,
    minClientVersion: null,
    updateRequiredByPolicy: false,
    lastCheckedAt: null,
    lastError: null,
  };
}

function render(): void {
  if (!root) return;
  root.render(
    <UpdateBanner
      status={status}
      onCheckAgain={() => undefined}
      onOpenDownload={() => undefined}
    />,
  );
}

function mountUpdateBanner(): boolean {
  status = freshOptionalStatus();
  const element = document.getElementById('root');
  if (!element) return false;
  if (root) root.unmount();
  root = createRoot(element);
  render();
  return true;
}

function requireUpdateByPolicy(): boolean {
  if (!root) return false;
  status = {
    ...status,
    available: false,
    latestVersion: null,
    htmlUrl: null,
    updateRequired: true,
    updateRequiredByPolicy: true,
  };
  render();
  return true;
}

(window as unknown as { __mountUpdateBanner: () => boolean }).__mountUpdateBanner =
  mountUpdateBanner;
(window as unknown as { __requireUpdateByPolicy: () => boolean }).__requireUpdateByPolicy =
  requireUpdateByPolicy;
