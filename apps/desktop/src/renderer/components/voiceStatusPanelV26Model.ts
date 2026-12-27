import type { VoiceV26StatusSnapshot, VoiceV26UiResource } from '@open-bot/core';

/** Resolve the current host-owned snapshot on every render. */
export function resolveVoiceStatusPanelData(
  snapshotProp: VoiceV26StatusSnapshot | null | undefined,
  uiResourceProp: VoiceV26UiResource | null | undefined,
  demoSnapshot: VoiceV26StatusSnapshot,
): {
  snapshot: VoiceV26StatusSnapshot;
  resource: VoiceV26UiResource | null;
  isDemo: boolean;
} {
  return {
    snapshot: snapshotProp ?? uiResourceProp?.snapshot ?? demoSnapshot,
    resource: uiResourceProp ?? null,
    isDemo: !snapshotProp && !uiResourceProp,
  };
}
