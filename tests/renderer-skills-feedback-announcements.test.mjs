import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SkillsView.tsx'),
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

test('SkillsView exposes list, reload, toggle, and detail failures as an assertive alert', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" data-testid="skills-error">\{error\}<\/p>\}/,
    'the shared error state used by list/reload/toggle/detail failures is announced',
  );
});

test('SkillsView exposes install failure as an alert and confirmed installation as a polite status', () => {
  assert.match(
    VIEW,
    /\{installError && <p className="error" role="alert" data-testid="skills-install-error">\{installError\}<\/p>\}/,
    'installation failure is announced assertively',
  );
  assert.match(
    VIEW,
    /\{installSuccess && <p role="status" aria-live="polite" aria-atomic="true" data-testid="skills-install-success">\{installSuccess\}<\/p>\}/,
    'confirmed installation is announced politely and atomically',
  );
});

test('all SkillsView exception messages are sanitized before entering renderer display state', () => {
  assert.ok(VIEW.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(
    (VIEW.match(/setError\(String\(redactToolEventValue\(e instanceof Error \? e\.message : t\('skills\.(?:loadError|toggleError|readError)'\)\)\)\);/g) ?? []).length,
    4,
    'list, reload, toggle and detail errors all use display-only redaction',
  );
  assert.equal(
    (VIEW.match(/setInstallError\(String\(redactToolEventValue\(e instanceof Error \? e\.message : t\('skills\.installError'\)\)\)\);/g) ?? []).length,
    1,
    'install errors use display-only redaction',
  );
  assert.doesNotMatch(VIEW, /setError\(e instanceof Error \? e\.message/);
  assert.doesNotMatch(VIEW, /setInstallError\(e instanceof Error \? e\.message/);
});

test('credential-bearing skill errors are hidden while ordinary diagnostics remain readable', () => {
  const messages = [
    'Skills load failed: Bearer INLINE_SKILL_TOKEN',
    'Install failed with api_key=INLINE_SKILL_KEY',
    'https://user:INLINE_SKILL_PASSWORD@skills.example/install',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_SKILL_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The skill could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
