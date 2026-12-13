/**
 * CI-only progress reporter for Node.js v24's process-isolated test runner.
 *
 * With the default process isolation, the parent test runner reports each
 * test file as a child-process test. Emit those dequeue/complete events
 * immediately so a timeout log identifies the last file that started but
 * did not complete. Emit bounded, redacted failure details from the
 * execution-ordered test:complete event so assertion failures remain
 * diagnosable even when a test file never exits.
 */

function redactDiagnosticText(value, maxLength = 1200) {
  let text = String(value);
  text = text.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gi,
    '[PRIVATE_KEY_REDACTED]',
  );
  text = text.replace(/(https?:\/\/)[^/\s:@]+:[^@/\s]+@/gi, '$1[URL_CREDENTIALS_REDACTED]@');
  text = text.replace(/\bBearer\s+[^\s"'\x60,;]+/gi, 'Bearer [REDACTED]');
  text = text.replace(
    /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b/g,
    '[TOKEN_REDACTED]',
  );
  const secretKey = '(?:api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|security[_-]?token|authorization|password|passwd|pwd|secret|cookie|signature|credential)';
  text = text.replace(
    new RegExp('\\b(' + secretKey + '\\s*[:=]\\s*)(["\\x27])([^"\\x27]*)\\2', 'gi'),
    '$1[REDACTED]',
  );
  text = text.replace(
    new RegExp('\\b(' + secretKey + '\\s*[:=]\\s*)[^\\s,;&]+', 'gi'),
    '$1[REDACTED]',
  );
  if (text.length > maxLength) text = text.slice(0, maxLength) + '…';
  return text;
}

function summarizeTestError(error, depth = 0) {
  if (!error || typeof error !== 'object') {
    return { message: redactDiagnosticText(error ?? 'Test failed') };
  }
  const summary = {
    name: redactDiagnosticText(typeof error.name === 'string' ? error.name : 'Error', 160),
    message: redactDiagnosticText(typeof error.message === 'string' ? error.message : 'Test failed'),
  };
  if (typeof error.stack === 'string') {
    summary.stack = redactDiagnosticText(error.stack.split('\n').slice(0, 12).join('\n'), 4000);
  }
  if (depth < 2 && error.cause !== undefined) {
    summary.cause = summarizeTestError(error.cause, depth + 1);
  }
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
      if (passed === false) {
        yield `[test-failure] ${JSON.stringify({
          at: new Date().toISOString(),
          file: data.file ?? data.entryFile ?? null,
          name: data.name,
          line: data.line ?? null,
          testId: data.testId ?? null,
          duration_ms: data.details?.duration_ms ?? null,
          error: summarizeTestError(data.details?.error),
        })}\n`;
      }
      yield `[test-file-complete] ${JSON.stringify({
        at: new Date().toISOString(),
        file: data.file ?? data.entryFile ?? null,
        name: data.name,
        line: data.line ?? null,
        testId: data.testId ?? null,
        passed,
        duration_ms: data.details?.duration_ms ?? null,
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
