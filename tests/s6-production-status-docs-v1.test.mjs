import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const readme = fs.readFileSync(path.join(here, '..', 'README.md'), 'utf8');
const testing = fs.readFileSync(path.join(here, '..', 'docs', 'TESTING.md'), 'utf8');
const s6 = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'S6-PRODUCTION-STATUS-DOCUMENTATION-RECONCILIATION.md'),
  'utf8',
);
const activeTesting = testing.split('## Lịch sử kiểm thử cũ')[0];

test('1. README production status is dated for the current snapshot', () => {
  assert.ok(readme.includes('Cập nhật tài liệu: 29/11/2026, 10:08 +07.'));
  assert.ok(readme.includes('29 Nov 2026 10:08 +07'));
});

test('2. README keeps remote and local identities separate', () => {
  assert.ok(readme.includes('05f38baeab3af91d6db30f14f2026d93dfa6e9ab'));
  assert.ok(readme.includes('5ee33a1c'));
  assert.ok(readme.includes('maintainer-reported'));
  assert.ok(readme.includes('does not establish that the local commit is present on the remote'));
});

test('3. README records the exact local suite accounting', () => {
  assert.ok(readme.includes('13,153 total / 13,150 pass / 0 fail / 3 skipped'));
  assert.ok(readme.includes('13,153 total / 13,150 passed / 0 failed / 3 skipped'));
  assert.ok(readme.includes('xvfb-run -a npm test'));
  assert.ok(readme.includes('SUITE_EXIT=0'));
});

test('4. README no longer presents the superseded active snapshot', () => {
  assert.ok(!readme.includes('e38671d9'));
  assert.ok(!readme.includes('f17b8675'));
  assert.ok(!readme.includes('12,824'));
  assert.ok(!readme.includes('PR #34/#35'));
});

test('5. README preserves the manual updater boundary', () => {
  assert.ok(readme.includes('does not download, verify and install updates in-app'));
  assert.ok(readme.includes('chưa tự tải, xác minh rồi cài bản cập nhật trong app'));
});

test('6. README preserves platform signing boundaries', () => {
  assert.ok(readme.includes('Developer ID code signing + Apple notarization'));
  assert.ok(readme.includes('Authenticode'));
  assert.ok(readme.includes('Linux AppImage không được GPG-sign'));
});

test('7. TESTING active snapshot uses the current remote SHA and local SHA', () => {
  assert.ok(activeTesting.includes('05f38baeab3af91d6db30f14f2026d93dfa6e9ab'));
  assert.ok(activeTesting.includes('5ee33a1c'));
  assert.ok(activeTesting.includes('Local main (maintainer-reported'));
  assert.ok(activeTesting.includes('GitHub remote (live read-back'));
});

test('8. TESTING active snapshot preserves full-suite pass/fail/skip accounting', () => {
  assert.ok(activeTesting.includes('13,153 total / 13,150 passed / 0 failed / 3 skipped'));
  assert.ok(activeTesting.includes('SUITE_EXIT=0'));
  assert.ok(activeTesting.includes('xvfb-run -a npm test'));
  assert.ok(activeTesting.includes('Ba skipped phải tiếp tục được báo cáo riêng'));
});

test('9. TESTING removes superseded active queue claims', () => {
  assert.ok(!activeTesting.includes('e38671d9'));
  assert.ok(!activeTesting.includes('f17b8675'));
  assert.ok(!activeTesting.includes('PR #34'));
  assert.ok(!activeTesting.includes('PR #35'));
  assert.ok(!activeTesting.includes('PR #36'));
});

test('10. TESTING retains an explicit historical-only boundary', () => {
  assert.ok(testing.includes('## Lịch sử kiểm thử cũ (chỉ tham khảo, không phải bằng chứng release hiện tại)'));
  assert.ok(testing.includes('không được dùng để khẳng định trạng thái của HEAD hiện tại hoặc CI hiện tại'));
});

test('11. Release-gate order and S5 independence are explicit', () => {
  assert.ok(activeTesting.includes('#67 → #68 → #69 → #70 → #71 → #72 → #62'));
  assert.ok(activeTesting.includes('#73 là S5 Hash-Only Production Snapshot Manifest độc lập'));
});

test('12. CI and native acceptance are not inferred from local suite output', () => {
  assert.ok(activeTesting.includes('Tài liệu này không khẳng định CI PASS'));
  assert.ok(activeTesting.includes('không thay thế CI matrix, native platform tests'));
});

test('13. S6 contract records the scope and source-of-truth split', () => {
  assert.ok(s6.includes('S6 — Production Status Documentation Reconciliation'));
  assert.ok(s6.includes('GitHub remote (live read-back)'));
  assert.ok(s6.includes('Local maintainer state'));
  assert.ok(s6.includes('HOLD — documentation reconciliation only'));
});

test('14. S6 contract defines acceptance and non-goals', () => {
  assert.ok(s6.includes('## 6. Acceptance criteria'));
  assert.ok(s6.includes('stale 24 November snapshot values'));
  assert.ok(s6.includes('does not push or land local main'));
  assert.ok(s6.includes('Keep this PR Open/Draft/HOLD'));
});
