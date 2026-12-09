import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runbook = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'WINDOWS-CI-FAST-FAILURE-INVESTIGATION.md'),
  'utf8',
);

test('the runbook preserves the investigation-only HOLD boundary', () => {
  assert.ok(runbook.includes('INVESTIGATION ONLY'));
  assert.ok(runbook.includes('root cause unknown'));
  assert.ok(runbook.includes('release gate remains **HOLD**'));
  assert.ok(runbook.includes('does not diagnose the current failures'));
});

test('the observed Windows failure boundary is not misrepresented as a cause', () => {
  assert.ok(runbook.includes('29–64 seconds'));
  assert.ok(runbook.includes('Verify synchronized versions before build'));
  assert.ok(runbook.includes('does **not** establish why the command failed'));
  assert.ok(runbook.includes('A step title is not a root-cause diagnosis.'));
});

test('the packet binds every observation to an exact run and candidate', () => {
  assert.ok(runbook.includes('Workflow run ID, attempt'));
  assert.ok(runbook.includes('exact full `head_sha`'));
  assert.ok(runbook.includes('workflow file revision'));
  assert.ok(runbook.includes('latest-attempt jobs'));
});

test('raw command evidence is required', () => {
  assert.ok(runbook.includes('complete raw log'));
  assert.ok(runbook.includes('exact command, stdout, stderr and process exit code'));
  assert.ok(runbook.includes('first causal error'));
});

test('runner, checkout and toolchain context are captured', () => {
  assert.ok(runbook.includes('runner image/version'));
  assert.ok(runbook.includes('Git version'));
  assert.ok(runbook.includes('line-ending settings'));
  assert.ok(runbook.includes('Node, npm and package-manager configuration'));
});

test('byte evidence is preserved without mutation', () => {
  assert.ok(runbook.includes('preserve raw bytes'));
  assert.ok(runbook.includes('byte-level newline/encoding observations'));
  assert.ok(runbook.includes('Do not normalize, sync, rewrite'));
});

test('cross-platform comparisons require equivalent inputs', () => {
  assert.ok(runbook.includes('same-SHA Ubuntu/macOS run'));
  assert.ok(runbook.includes('workflow revision, candidate SHA, relevant inputs and step are equivalent'));
  assert.ok(runbook.includes('do not infer causation from OS correlation alone'));
});

test('reruns and controlled reproductions preserve the baseline', () => {
  assert.ok(runbook.includes('a rerun is a distinct attempt'));
  assert.ok(runbook.includes('original evidence packet is preserved'));
  assert.ok(runbook.includes('Change one variable at a time'));
});

test('root-cause dispositions remain evidence graded', () => {
  assert.ok(runbook.includes('ROOT CAUSE CONFIRMED'));
  assert.ok(runbook.includes('ROOT CAUSE PROBABLE'));
  assert.ok(runbook.includes('ROOT CAUSE UNKNOWN'));
  assert.ok(runbook.includes('INSUFFICIENT EVIDENCE'));
});

test('no speculative version or line-ending remediation is authorized', () => {
  assert.ok(runbook.includes('change product/workspace version values'));
  assert.ok(runbook.includes('change line endings, Git attributes'));
  assert.ok(runbook.includes('Do not convert a probable or unknown cause into a code change by guesswork.'));
});

test('the gate cannot be weakened to hide the failure', () => {
  assert.ok(runbook.includes('continue-on-error'));
  assert.ok(runbook.includes('claim that skipped build/tests passed'));
  assert.ok(runbook.includes('cancelled run'));
});

test('the final acceptance criteria require the exact candidate matrix', () => {
  assert.ok(runbook.includes('exact candidate SHA'));
  assert.ok(runbook.includes('complete required matrix'));
  assert.ok(runbook.includes('unexplained test skips remain **HOLD**'));
});

test('the authoring boundary does not claim execution or a fix', () => {
  assert.ok(runbook.includes('separately reviewed remediation'));
  assert.ok(runbook.includes('ROOT CAUSE UNKNOWN — INVESTIGATION ONLY — RELEASE HOLD'));
});
