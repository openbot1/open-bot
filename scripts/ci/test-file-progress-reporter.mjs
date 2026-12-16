/**
 * CI progress reporter for Node.js v24's process-isolated test runner.
 *
 * test:dequeue and test:complete are test-scoped execution events, not
 * file-scoped events. Preserve both the definition file and (on Node v24.20+)
 * the child-process entryFile so nested/imported tests are not mislabeled.
 * test:summary is file-scoped when data.file is set and run-scoped otherwise.
 * test:interrupted is emitted by node:test for SIGINT, not for every timeout.
 */
function redactDiagnosticText(value) {
  return String(value)
    .replace(/\b(Authorization\s*:\s*)(?:Bearer|Basic)\s+[^\s,;&]+/gi, '$1[REDACTED]')
    .replace(/\b(Bearer|Basic)\s+([^\s,;&]+)/gi, '$1 [REDACTED]')
    // AWS environment variables contain underscores, so their suffixes do not
    // meet the word-boundary checks used by the generic token assignment rule.
    .replace(/\b(AWS_(?:SECRET_ACCESS_KEY|ACCESS_KEY_ID|SESSION_TOKEN|SECURITY_TOKEN)\b[\"']?\s*[:=]\s*)(?:\"[^\"]*\"|'[^']*'|[^\s,;&]+)/gi, '$1[REDACTED]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:ant-)?[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[A-Z0-9]{16}|npm_[A-Za-z0-9_-]{20,}|glpat-[A-Za-z0-9_-]{20,}|dop_v1_[A-Za-z0-9_-]{20,})\b/g, '[REDACTED TOKEN]')
    // JWTs are sometimes logged without an Authorization/Bearer prefix.
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED JWT]')
    .replace(/\b((?:api[_-]?key|api[_-]?token|access[_-]?token|refresh[_-]?token|session[_-]?token|token|password|passwd|secret|authorization|credential|client[_-]?secret|cookie|signature)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi, '$1[REDACTED]')
    .replace(/https?:\/\/[^/\s:@]+:[^/@\s]+@/gi, 'https://[REDACTED]@')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]')
    .slice(0, 2000);
}

function summarizeFailure(data) {
  const error = data?.details?.error ?? data?.error;
  if (!error || typeof error !== 'object') {
    if (typeof error === 'string') {
      return { message: redactDiagnosticText(error) };
    }
    return { diagnosticUnavailable: true };
  }

  let actualError = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (!actualError.cause || typeof actualError.cause !== 'object') break;
    actualError = actualError.cause;
  }

  const summary = {};
  if (typeof actualError.name === 'string') summary.name = redactDiagnosticText(actualError.name).slice(0, 120);
  if (typeof actualError.code === 'string') summary.code = redactDiagnosticText(actualError.code).slice(0, 120);
  if (typeof error.failureType === 'string') summary.failureType = redactDiagnosticText(error.failureType).slice(0, 120);
  if (typeof actualError.message === 'string') summary.message = redactDiagnosticText(actualError.message);
  else if (typeof error.message === 'string') summary.message = redactDiagnosticText(error.message);
  if (Object.keys(summary).length === 0) summary.diagnosticUnavailable = true;
  return summary;
}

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
      const passed = data.details?.passed ?? null;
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
        passed,
        duration_ms: data.details?.duration_ms ?? null,
        ...(passed === false ? { failure: summarizeFailure(data) } : {}),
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
