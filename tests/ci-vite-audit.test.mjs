import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { summarizeNpmAuditReport } from '../.github/scripts/check-vite-audit.mjs';

const workflow = readFileSync(
  new URL('../.github/workflows/ci.yml', import.meta.url),
  'utf8',
);

test('focused audit guard reports other dependency advisories without claiming they are fixed', () => {
  const report = {
    metadata: {
      vulnerabilities: {
        info: 0,
        low: 0,
        moderate: 12,
        high: 3,
        critical: 2,
        total: 17,
      },
    },
    vulnerabilities: {
      'other-package': { severity: 'critical' },
    },
  };

  assert.deepEqual(summarizeNpmAuditReport(report), {
    counts: {
      info: 0,
      low: 0,
      moderate: 12,
      high: 3,
      critical: 2,
      total: 17,
    },
    vite: null,
  });
});

test('focused audit guard fails when npm audit reports vite', () => {
  const report = {
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 1, critical: 0, total: 1 } },
    vulnerabilities: {
      vite: { severity: 'high', range: '>=4.0.0 <6.4.6', via: ['test advisory'] },
    },
  };

  assert.throws(
    () => summarizeNpmAuditReport(report),
    /npm audit reports an advisory for vite/,
  );
});

test('focused audit guard fails closed on incomplete or malformed audit reports', () => {
  assert.throws(() => summarizeNpmAuditReport({}), /complete JSON vulnerability report/);
  assert.throws(
    () => summarizeNpmAuditReport({
      metadata: { vulnerabilities: { total: 0 } },
      vulnerabilities: null,
    }),
    /complete JSON vulnerability report/,
  );
});

test('platform CI runs the focused npm audit guard only on Linux and keeps it non-silent', () => {
  const stepStart = workflow.indexOf('      - name: Verify Vite dev server has no npm audit advisory');
  const stepEnd = workflow.indexOf('\n      - name: Platform tests', stepStart);
  assert.ok(stepStart >= 0 && stepEnd > stepStart, 'SheetJS audit step must precede platform tests');
  const step = workflow.slice(stepStart, stepEnd);

  assert.match(step, /if: runner\.os == 'Linux'/);
  assert.match(step, /npm audit --json/);
  assert.match(step, /check-vite-audit\.mjs/);
  assert.match(step, /RUNNER_TEMP\/npm-audit\.json/);
  assert.match(step, /audit_status/);
});
