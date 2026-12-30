/** Pure UI policy and async-response guards for the A2A network settings form. */
export function canEditA2aNetworkPolicy(loaded: boolean, loading: boolean, saving: boolean): boolean {
  return loaded && !loading && !saving;
}

/** Never allow a save until persisted state is loaded and the write is idle. */
export function canSaveA2aNetworkPolicy(input: {
  loaded: boolean;
  loading: boolean;
  saving: boolean;
  allowExternal: boolean;
  acknowledged: boolean;
}): boolean {
  return canEditA2aNetworkPolicy(input.loaded, input.loading, input.saving)
    && (!input.allowExternal || input.acknowledged);
}

/** Ignore reads that no longer own the form or would overwrite user work. */
export function shouldApplyA2aPolicyLoad(input: {
  mounted: boolean;
  generation: number;
  currentGeneration: number;
  dirty: boolean;
  saving: boolean;
}): boolean {
  return input.mounted
    && input.generation === input.currentGeneration
    && !input.dirty
    && !input.saving;
}

/** Ignore writes that finish after unmount or after a newer operation. */
export function shouldApplyA2aPolicySave(input: {
  mounted: boolean;
  generation: number;
  currentGeneration: number;
}): boolean {
  return input.mounted && input.generation === input.currentGeneration;
}

/** Keep the live region accessible without rendering an empty visual notice. */
export function getA2aNetworkStatusClassName(notice: string): string {
  return notice ? 'notice ok' : 'chat-copy-announcement';
}
