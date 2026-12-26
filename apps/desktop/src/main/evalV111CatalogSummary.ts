export interface EvalV111ProfileSummary {
  id: string;
  label: string;
  kind: string;
  description: string;
  provider: string;
  model: string;
  tools: string[];
  turnBudget: number;
  enabled: boolean;
}

export const MAX_EVAL_V111_PROFILE_COUNT = 100;
const MAX_PROFILE_ID_LENGTH = 128;
const MAX_PROFILE_LABEL_LENGTH = 160;
const MAX_PROFILE_KIND_LENGTH = 64;
const MAX_PROFILE_DESCRIPTION_LENGTH = 2_000;
const MAX_PROFILE_PROVIDER_LENGTH = 128;
const MAX_PROFILE_MODEL_LENGTH = 256;
const MAX_PROFILE_TOOL_COUNT = 100;
const MAX_PROFILE_TOOL_NAME_LENGTH = 128;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBoundedText(value: unknown, maxLength: number, allowEmpty = false): value is string {
  return typeof value === 'string'
    && value.length <= maxLength
    && (allowEmpty || value.trim().length > 0);
}

function isBoundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= min
    && value <= max;
}

/**
 * Project local Agent Profiles into the renderer's bounded, read-only IPC
 * contract. Reject the whole catalog rather than silently truncating or
 * displaying a partial custom-profile list as complete. No prompt, deny-list,
 * internal flags or other private profile fields cross the IPC boundary.
 */
export function summarizeEvalV111ProfileCatalog(
  value: unknown,
  sanitizeDisplayText: (value: string, limit: number) => string,
): EvalV111ProfileSummary[] {
  if (!Array.isArray(value)) {
    throw new TypeError('Harbor profile catalog must be an array.');
  }
  if (value.length > MAX_EVAL_V111_PROFILE_COUNT) {
    throw new RangeError('profile count exceeds the renderer contract.');
  }

  const profileIds = new Set<string>();
  return value.map((entry, index) => {
    if (!isRecord(entry)
      || !isBoundedText(entry.id, MAX_PROFILE_ID_LENGTH)
      || !isBoundedText(entry.label, MAX_PROFILE_LABEL_LENGTH)
      || !isBoundedText(entry.kind, MAX_PROFILE_KIND_LENGTH)
      || !isBoundedText(entry.description, MAX_PROFILE_DESCRIPTION_LENGTH)
      || !isBoundedText(entry.provider, MAX_PROFILE_PROVIDER_LENGTH)
      || !isBoundedText(entry.model, MAX_PROFILE_MODEL_LENGTH, true)
      || !Array.isArray(entry.tools)
      || entry.tools.length > MAX_PROFILE_TOOL_COUNT
      || !isBoundedInteger(entry.turnBudget, 1, 10_000)
      || typeof entry.enabled !== 'boolean') {
      throw new TypeError('Harbor profile catalog contains an invalid or oversized profile at index ' + index + '.');
    }

    if (profileIds.has(entry.id)) {
      throw new TypeError('Harbor profile catalog contains a duplicate profile ID.');
    }
    profileIds.add(entry.id);

    const toolNames = new Set<string>();
    const tools: string[] = [];
    for (const tool of entry.tools) {
      if (!isBoundedText(tool, MAX_PROFILE_TOOL_NAME_LENGTH) || toolNames.has(tool)) {
        throw new TypeError('Harbor profile catalog contains an invalid, oversized or duplicate tool name.');
      }
      toolNames.add(tool);
      tools.push(tool);
    }

    return {
      id: entry.id,
      // Profile display fields are user-authored and may accidentally contain
      // credentials. Redact before crossing the main/preload IPC boundary.
      label: sanitizeDisplayText(entry.label, MAX_PROFILE_LABEL_LENGTH),
      kind: entry.kind,
      description: sanitizeDisplayText(entry.description, MAX_PROFILE_DESCRIPTION_LENGTH),
      provider: sanitizeDisplayText(entry.provider, MAX_PROFILE_PROVIDER_LENGTH),
      model: sanitizeDisplayText(entry.model, MAX_PROFILE_MODEL_LENGTH),
      tools: tools.map((tool) => sanitizeDisplayText(tool, MAX_PROFILE_TOOL_NAME_LENGTH)),
      turnBudget: entry.turnBudget,
      enabled: entry.enabled,
    };
  });
}
