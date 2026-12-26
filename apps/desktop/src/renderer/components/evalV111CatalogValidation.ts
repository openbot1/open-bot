export interface CatalogTask {
  id: string;
  name: string;
  kind: string;
  description: string;
  tests: { name: string; weight: number }[];
  timeoutMs: number;
}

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

export function validateTaskCatalog(value: unknown): value is CatalogTask[] {
  if (!Array.isArray(value) || value.length > 100) return false;
  const ids = new Set<string>();
  return value.every((entry) => {
    if (!isRecord(entry)
      || !isBoundedText(entry.id, 128)
      || !isBoundedText(entry.name, 160)
      || !isBoundedText(entry.kind, 64)
      || !isBoundedText(entry.description, 2000)
      || !isBoundedInteger(entry.timeoutMs, 1000, 3_600_000)
      || !Array.isArray(entry.tests)
      || entry.tests.length > 100
      || ids.has(entry.id)) return false;

    const testNames = new Set<string>();
    const testsAreValid = entry.tests.every((check) => {
      if (!isRecord(check)
        || !isBoundedText(check.name, 128)
        || !isBoundedInteger(check.weight, 1, 10_000)
        || testNames.has(check.name)) return false;
      testNames.add(check.name);
      return true;
    });
    if (!testsAreValid) return false;
    ids.add(entry.id);
    return true;
  });
}

export function validateProfileCatalog(value: unknown): value is CatalogProfile[] {
  if (!Array.isArray(value) || value.length > 100) return false;
  const ids = new Set<string>();
  return value.every((entry) => {
    if (!isRecord(entry)
      || !isBoundedText(entry.id, 128)
      || !isBoundedText(entry.label, 160)
      || !isBoundedText(entry.kind, 64)
      || !isBoundedText(entry.description, 2000)
      || !isBoundedText(entry.provider, 128)
      || !isBoundedText(entry.model, 256, true)
      || !Array.isArray(entry.tools)
      || entry.tools.length > 100
      || !isBoundedInteger(entry.turnBudget, 1, 10_000)
      || typeof entry.enabled !== 'boolean'
      || ids.has(entry.id)) return false;

    const tools = new Set<string>();
    for (const tool of entry.tools) {
      if (!isBoundedText(tool, 128) || tools.has(tool)) return false;
      tools.add(tool);
    }
    ids.add(entry.id);
    return true;
  });
}

export interface CatalogProfile {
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
