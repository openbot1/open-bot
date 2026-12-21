/**
 * Resolve the persisted custom CLI arguments before opening the edit form.
 * Missing or malformed IPC data must never be replaced with guessed defaults,
 * because saving those defaults would silently overwrite the user's config.
 */
export interface CustomCliEditConfiguration {
  acpArgs: string[];
  statusArgs: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function readCustomCliEditConfiguration(
  value: unknown,
  id: string,
): CustomCliEditConfiguration | null {
  if (!Array.isArray(value) || !id) return null;

  const config = value.find((entry) => isRecord(entry) && entry.id === id);
  if (!isRecord(config) || !isStringArray(config.acpArgs)) return null;

  const statusArgs = config.statusArgs;
  if (statusArgs !== undefined && !isStringArray(statusArgs)) return null;

  return {
    acpArgs: [...config.acpArgs],
    statusArgs: statusArgs === undefined ? [] : [...statusArgs],
  };
}

/**
 * Parse a space-separated argv field without invoking a shell. Double-quoted
 * JSON strings preserve one argument containing spaces, quotes or backslashes;
 * legacy unquoted tokens keep their existing behavior.
 */
export function parseCustomCliArgs(input: string): string[] | null {
  if (typeof input !== 'string') return null;
  const args: string[] = [];
  let index = 0;

  while (index < input.length) {
    while (index < input.length && /\s/u.test(input[index])) index += 1;
    if (index >= input.length) break;

    let value = '';
    if (input[index] === '"') {
      const start = index;
      index += 1;
      let escaped = false;
      let closed = false;
      while (index < input.length) {
        const character = input[index];
        if (escaped) {
          escaped = false;
        } else if (character === '\\') {
          escaped = true;
        } else if (character === '"') {
          closed = true;
          break;
        }
        index += 1;
      }
      if (!closed || escaped) return null;
      try {
        value = JSON.parse(input.slice(start, index + 1)) as string;
      } catch {
        return null;
      }
      index += 1;
      if (index < input.length && !/\s/u.test(input[index])) return null;
    } else {
      const start = index;
      while (index < input.length && !/\s/u.test(input[index])) {
        if (input[index] === '"') return null;
        index += 1;
      }
      value = input.slice(start, index);
    }

    if (value.length === 0 || value.trim().length === 0 || value.includes('\0')) return null;
    args.push(value);
  }

  return args;
}

/** Format argv for the editor so opening and saving a config is lossless. */
export function formatCustomCliArgs(args: readonly string[]): string {
  return args.map((arg) => (
    /^[^\s"\\\u0000-\u001f\u007f]+$/u.test(arg) ? arg : JSON.stringify(arg)
  )).join(' ');
}

/** Mutable request sequence used to ignore stale asynchronous edit loads. */
export interface CustomCliEditRequestSequence {
  current: number;
}

/** Start a new request or invalidate any request currently in flight. */
export function beginCustomCliEditRequest(sequence: CustomCliEditRequestSequence): number {
  sequence.current += 1;
  return sequence.current;
}

/** Only the most recently started edit request may update the form. */
export function isCurrentCustomCliEditRequest(
  sequence: CustomCliEditRequestSequence,
  requestId: number,
): boolean {
  return sequence.current === requestId;
}

/**
 * Run a saved-configuration load and apply it only while its request remains
 * current. Late successes and failures are ignored so an older IPC response
 * cannot replace the user's newer selection or its error state.
 */
export async function applyLatestCustomCliEditRequest<T>(
  sequence: CustomCliEditRequestSequence,
  requestId: number,
  load: () => Promise<T>,
  apply: (value: T) => void,
  onError: (error: unknown) => void,
): Promise<void> {
  try {
    const value = await load();
    if (isCurrentCustomCliEditRequest(sequence, requestId)) apply(value);
  } catch (error) {
    if (isCurrentCustomCliEditRequest(sequence, requestId)) onError(error);
  }
}
