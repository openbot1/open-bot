import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../tests/crash-report-renderer-ipc-v086.test.mjs', import.meta.url),
  'utf8',
);

test('renderer crash IPC Electron harness uses Chromium-assigned CDP port and isolated profile', () => {
  assert.match(source, /function readDevToolsPort\(\)/);
  assert.match(source, /DevToolsActivePort/);
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /--user-data-dir=' \+ USER_DATA_DIR/);
  assert.match(source, /fs\.rmSync\(path\.join\(USER_DATA_DIR, 'DevToolsActivePort'\)/);
  assert.match(source, /127\.0\.0\.1:' \+ port \+ '\/json\/list'/);
  assert.doesNotMatch(source, /CDP_PORT|process\.pid\s*%\s*90/);
  const planningSource = readFileSync(
    new URL('../tests/ui-planning-v096-renderer.test.mjs', import.meta.url),
    'utf8',
  );
  assert.match(planningSource, /readDevToolsPort\(CDP_USER_DATA_DIR\)/);
  assert.match(planningSource, /--remote-debugging-port=0/);
  assert.match(planningSource, /--user-data-dir=\$\{CDP_USER_DATA_DIR\}/);
  assert.doesNotMatch(planningSource, /CDP_PORT|process\.pid\s*%\s*150/);
  assert.ok(
    planningSource.indexOf("const tmpDir =") < planningSource.indexOf("const CDP_USER_DATA_DIR ="),
    "planning harness creates tmpDir before deriving its isolated profile path",
  );
});
