/**
 * CI progress reporter for Node.js v24's process-isolated test runner.
 *
 * test:dequeue and test:complete are test-scoped execution events, not
 * file-scoped events. Preserve both the definition file and (on Node v24.20+)
 * the child-process entryFile so nested/imported tests are not mislabeled.
 * test:summary is file-scoped when data.file is set and run-scoped otherwise.
 * test:interrupted is emitted by node:test for SIGINT, not for every timeout.
 */
export default async function* testRunProgressReporter(source) {
  for await (const event of source) {
    const data = event.data ?? {};

    if (event.type === 'test:dequeue') {
      yield `[test-start] ${JSON.stringify({
        at: new Date().toISOString(),
        entryFile: data.entryFile ?? null,
        file: data.file ?? null,
        name: data.name ?? null,
        type: data.type ?? null,
        line: data.line ?? null,
        nesting: data.nesting ?? null,
        testId: data.testId ?? null,
        parentId: data.parentId ?? null,
      })}\n`;
      continue;
    }

    if (event.type === 'test:complete') {
      yield `[test-complete] ${JSON.stringify({
        at: new Date().toISOString(),
        entryFile: data.entryFile ?? null,
        file: data.file ?? null,
        name: data.name ?? null,
        type: data.type ?? null,
        line: data.line ?? null,
        nesting: data.nesting ?? null,
        testId: data.testId ?? null,
        parentId: data.parentId ?? null,
        passed: data.details?.passed ?? null,
        duration_ms: data.details?.duration_ms ?? null,
      })}\n`;
      continue;
    }

    if (event.type === 'test:interrupted') {
      yield `[test-interrupted] ${JSON.stringify({
        at: new Date().toISOString(),
        tests: (data.tests ?? []).map((item) => ({
          entryFile: item.entryFile ?? null,
          file: item.file ?? null,
          name: item.name ?? null,
          line: item.line ?? null,
          nesting: item.nesting ?? null,
        })),
      })}\n`;
      continue;
    }

    if (event.type === 'test:summary') {
      const fileScoped = typeof data.file === 'string' && data.file.length > 0;
      const label = fileScoped ? 'test-file-summary' : 'test-run-summary';
      yield `[${label}] ${JSON.stringify({
        at: new Date().toISOString(),
        file: data.file ?? null,
        duration_ms: data.duration_ms ?? null,
        counts: data.counts ?? null,
        success: data.success ?? null,
      })}\n`;
    }
  }
}
