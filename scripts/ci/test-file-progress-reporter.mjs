/**
 * CI-only progress reporter for Node.js v24's process-isolated test runner.
 *
 * With the default process isolation, the parent test runner reports each
 * test file as a child-process test. Emit dequeue/complete events immediately
 * so a timeout log identifies the last file that started but did not complete.
 *
 * Failed file events also include a bounded, redacted error summary. Do not
 * emit stack traces, assertion objects, or arbitrary nested values: test
 * failures can contain tokens, private fixture data, or environment values.
 */
function redactDiagnosticText(value) {
  return String(value)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi, '$1 [REDACTED]')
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
      })}\n`;
      continue;
    }

    if (event.type === 'test:complete') {
      const passed = data.details?.passed ?? null;
      yield `[test-file-complete] ${JSON.stringify({
        at: new Date().toISOString(),
        file: data.file ?? data.entryFile ?? null,
        name: data.name,
        line: data.line ?? null,
        testId: data.testId ?? null,
        passed,
        duration_ms: data.details?.duration_ms ?? null,
        ...(passed === false ? { failure: summarizeFailure(data) } : {}),
      })}\n`;
      continue;
    }

    if (event.type === 'test:interrupted') {
      for (const child of data.tests ?? []) {
        yield `[test-file-interrupted] ${JSON.stringify({
          at: new Date().toISOString(),
          file: child.file ?? null,
          name: child.name,
          line: child.line ?? null,
        })}\n`;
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
      })}\n`;
    }
  }
}
