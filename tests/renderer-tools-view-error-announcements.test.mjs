import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ToolsView.tsx'),
  'utf8',
);

const HELPER = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/toolEventRedaction.ts'),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('Tools and Skills errors are exposed as atomic alerts', () => {
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="tools-error">\{error\}<\/p>/,
  );
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="tools-skills-error">\{skillsError\}<\/p>/,
  );
});

test('error announcements preserve existing list retries and toggle handlers', () => {
  assert.match(VIEW, /data-testid="tools-retry" onClick=\{\(\) => botId && void load\(botId\)\}/);
  assert.match(VIEW, /data-testid="tools-skills-retry" onClick=\{\(\) => botId && void load\(botId\)\}/);
  assert.match(VIEW, /await window\.openBot\.setBotToolEnabled\(botId, tool\.name, nextEnabled\)/);
  assert.match(VIEW, /await window\.openBot\.setBotSkillEnabled\(botId, skill\.name, nextEnabled\)/);
});

test('all Tools and Skills load/toggle exception messages are sanitized before display', () => {
  assert.ok(VIEW.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const fallback of ['tools.loadError', 'tools.toggleError']) {
    assert.equal(
      (VIEW.match(new RegExp(`setError\\(String\\(redactToolEventValue\\(e instanceof Error \\? e\\.message : t\\('${fallback}'\\)\\)\\)\\);\\`, 'g')) ?? []).length,
      1,
      `tool ${fallback} uses display-only redaction`,
    );
  }
  for (const fallback of ['tools.skillsLoadError', 'tools.skillsToggleError']) {
    assert.equal(
      (VIEW.match(new RegExp(`setSkillsError\\(String\\(redactToolEventValue\\(e instanceof Error \\? e\\.message : t\\('${fallback}'\\)\\)\\)\\);\\`, 'g')) ?? []).length,
      1,
      `skills ${fallback} uses display-only redaction`,
    );
  }
  assert.doesNotMatch(VIEW, /setError\(e instanceof Error \? e\.message/);
  assert.doesNotMatch(VIEW, /setSkillsError\(e instanceof Error \? e\.message/);
  const messages = [
    'Tools load failed: Bearer INLINE_TOOL_TOKEN',
    'Skills toggle denied with api_key=INLINE_TOOL_KEY',
    'https://user:INLINE_TOOL_PASSWORD@tools.example/settings',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_TOOL_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The tools could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
