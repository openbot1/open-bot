/**
 * CI-only progress reporter for Node.js v24's process-isolated test runner.
 *
 * With the default process isolation, the parent test runner reports each
 * test file as a child-process test. Emit those dequeue/complete events
 * immediately so a timeout log identifies the last file that started but
 * did not complete. This intentionally does not claim per-test-function
 * visibility; that would require changing test isolation semantics.
 */
export default async function* testFileProgressReporter(source) {
  for await (const event of source) {
    const data = event.data ?? {};

    if (event.type === 'test:dequeue') {
      yield `[test-file-start] ${JSON.stringify({
        at: new Date().toISOString(),
        file: data.file ?? data.entryFile ?? null,
        name: data.name,
        line: data.line ?? null,
        testId: data.testId ?? null,
      })}\\n`;
      continue;
    }

    if (event.type === 'test:complete') {
      yield `[test-file-complete] ${JSON.stringify({
        at: new Date().toISOString(),
        file: data.file ?? data.entryFile ?? null,
        name: data.name,
        line: data.line ?? null,
        testId: data.testId ?? null,
        passed: data.details?.passed ?? null,
        duration_ms: data.details?.duration_ms ?? null,
      })}\\n`;
      continue;
    }

    if (event.type === 'test:interrupted') {
      for (const child of data.tests ?? []) {
        yield `[test-file-interrupted] ${JSON.stringify({
          at: new Date().toISOString(),
          file: child.file ?? null,
          name: child.name,
          line: child.line ?? null,
        })}\\n`;
      }
      continue;
    }

    if (event.type === 'test:summary') {
      yield `[test-file-summary] ${JSON.stringify({
        at: new Date().toISOString(),
        file: data.file ?? null,
        duration_ms: data.duration_ms ?? null,
        counts: data.counts ?? null,
        success: data.success ?? null,
      })}\\n`;
    }
  }
}
