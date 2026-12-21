import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const helperPath = join(repo, 'apps/desktop/src/renderer/components/customCliEditConfiguration.ts');
const require = createRequire(import.meta.url);
const ts = require('typescript');

function loadHelper() {
  const source = readFileSync(helperPath, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: helperPath,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const errors = (result.diagnostics ?? []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')).join('\n'));
  const outDir = mkdtempSync(join(tmpdir(), 'custom-cli-edit-config-'));
  const compiledPath = join(outDir, 'customCliEditConfiguration.js');
  writeFileSync(compiledPath, result.outputText, 'utf8');
  return require(compiledPath);
}

const { readCustomCliEditConfiguration, beginCustomCliEditRequest, isCurrentCustomCliEditRequest, applyLatestCustomCliEditRequest, parseCustomCliArgs, formatCustomCliArgs } = loadHelper();

test('Custom CLI argument formatting round-trips values with spaces, quotes, backslashes and control characters', () => {
  const expected = [
    'acp',
    '--config',
    'C:/Program Files/Open Bot/agent.json',
    '--label',
    'say "hello"',
    'C:\\Program Files\\Agent',
    'line\nbreak',
    'tab\tvalue',
  ];
  assert.deepEqual(parseCustomCliArgs(formatCustomCliArgs(expected)), expected);
});

test('Custom CLI argument parser keeps legacy tokens and rejects malformed quoted values', () => {
  assert.deepEqual(parseCustomCliArgs('acp --transport stdio'), ['acp', '--transport', 'stdio']);
  assert.deepEqual(parseCustomCliArgs('   '), []);
  assert.equal(parseCustomCliArgs('"unterminated value'), null);
  assert.equal(parseCustomCliArgs('""'), null);
  assert.equal(parseCustomCliArgs('prefix"two words"'), null);
  assert.equal(parseCustomCliArgs('"bad\\qescape"'), null);
});



test('custom CLI edit loads and preserves the exact saved ACP and status arguments', () => {
  const result = readCustomCliEditConfiguration([
    { id: 'other', acpArgs: ['wrong'], statusArgs: ['wrong'] },
    { id: 'agent-a', acpArgs: ['--transport', 'stdio', 'acp'], statusArgs: ['auth', 'status'] },
  ], 'agent-a');
  assert.deepEqual(result, {
    acpArgs: ['--transport', 'stdio', 'acp'],
    statusArgs: ['auth', 'status'],
  });
});

test('custom CLI edit treats an omitted optional status command as empty without inventing ACP arguments', () => {
  assert.deepEqual(
    readCustomCliEditConfiguration([{ id: 'agent-a', acpArgs: ['acp'] }], 'agent-a'),
    { acpArgs: ['acp'], statusArgs: [] },
  );
});

test('unavailable, missing or malformed custom CLI settings fail closed instead of returning defaults', () => {
  assert.equal(readCustomCliEditConfiguration(null, 'agent-a'), null);
  assert.equal(readCustomCliEditConfiguration(undefined, 'agent-a'), null);
  assert.equal(readCustomCliEditConfiguration([], 'agent-a'), null);
  assert.equal(readCustomCliEditConfiguration([{ id: 'agent-a' }], 'agent-a'), null);
  assert.equal(readCustomCliEditConfiguration([{ id: 'agent-a', acpArgs: 'acp' }], 'agent-a'), null);
  assert.equal(readCustomCliEditConfiguration([{ id: 'agent-a', acpArgs: ['acp'], statusArgs: 'status' }], 'agent-a'), null);
});

test('custom CLI edit configuration is copied before it enters renderer form state', () => {
  const source = { id: 'agent-a', acpArgs: ['--mode', 'acp'], statusArgs: ['auth'] };
  const result = readCustomCliEditConfiguration([source], 'agent-a');
  assert.ok(result);
  result.acpArgs.push('--mutated');
  result.statusArgs.push('mutated');
  assert.deepEqual(source.acpArgs, ['--mode', 'acp']);
  assert.deepEqual(source.statusArgs, ['auth']);
});

test('Settings only enters edit mode after the saved configuration has been loaded and validated', () => {
  const settings = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsView.tsx'), 'utf8');
  const start = settings.indexOf('const editCustomCli = async');
  const end = settings.indexOf('\n  };', start) + '\n  };'.length;
  assert.ok(start >= 0 && end > start, 'editCustomCli handler must exist');
  const handler = settings.slice(start, end);
  const validate = handler.indexOf('readCustomCliEditConfiguration(list, slug)');
  const edit = handler.indexOf('setCustomEditingId(slug)');
  assert.ok(validate >= 0 && edit > validate, 'saved config must be validated before entering edit mode');
  assert.match(handler, /if \(!config\)[\s\S]*?setEnginesError\(t\('settings\.customCliLoadError'\)\)[\s\S]*?return;/);
  assert.match(handler, /setCustomAcpArgs\(formatCustomCliArgs\(config\.acpArgs\)\)/);
  assert.match(handler, /setCustomStatusArgs\(formatCustomCliArgs\(config\.statusArgs\)\)/);
  assert.doesNotMatch(handler, /let acpArgs = ['"]acp['"]/);
  assert.doesNotMatch(handler, /Fall back to the defaults/);
});


test('stale custom CLI edit requests cannot overwrite a newer selection', () => {
  const sequence = { current: 0 };
  const first = beginCustomCliEditRequest(sequence);
  const second = beginCustomCliEditRequest(sequence);
  assert.equal(isCurrentCustomCliEditRequest(sequence, first), false);
  assert.equal(isCurrentCustomCliEditRequest(sequence, second), true);

  // Save or confirmed removal starts another sequence and invalidates pending reads.
  beginCustomCliEditRequest(sequence);
  assert.equal(isCurrentCustomCliEditRequest(sequence, second), false);
});

test('Settings routes Custom CLI reads through the latest-request apply guard', () => {
  const settings = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsView.tsx'), 'utf8');
  const start = settings.indexOf('const editCustomCli = async');
  const end = settings.indexOf('const removeCustomCli = async', start);
  const handler = settings.slice(start, end);
  const request = handler.indexOf('const requestId = beginCustomCliEditRequest(customCliEditRequestRef);');
  const apply = handler.indexOf('await applyLatestCustomCliEditRequest(');
  const loader = handler.indexOf("() => callOpenBot<unknown>('engines:custom-list', 'listCustomClis')");
  const validate = handler.indexOf('readCustomCliEditConfiguration(list, slug)');
  assert.ok(request >= 0 && request < apply, 'each edit must start a new request sequence before loading');
  assert.ok(apply < loader && loader < validate, 'loaded configuration must pass through the latest-request guard before validation and application');

  const saveStart = settings.indexOf('const saveCustomCli = async');
  const saveEnd = settings.indexOf('const editCustomCli = async', saveStart);
  assert.ok(settings.slice(saveStart, saveEnd).includes('beginCustomCliEditRequest(customCliEditRequestRef)'), 'saving must invalidate pending edit loads');
  const saveHandler = settings.slice(saveStart, saveEnd);
  assert.ok(saveHandler.includes('parseCustomCliArgs(customAcpArgs)'), 'ACP args use the quoted argv parser');
  assert.ok(saveHandler.includes('parseCustomCliArgs(customStatusArgs)'), 'status args use the same quoted argv parser');
  assert.ok(saveHandler.includes("setEnginesError(t('settings.customCliArgsSyntaxError'))"), 'malformed quoting fails without saving');
  const removeStart = settings.indexOf('const doRemoveCustomCli = async');
  const removeEnd = settings.indexOf('const toggleHook = async', removeStart);
  assert.ok(settings.slice(removeStart, removeEnd).includes('beginCustomCliEditRequest(customCliEditRequestRef)'), 'removing must invalidate pending edit loads');

  const sharedStart = settings.indexOf('const shared: SettingsShared = {');
  const sharedEnd = settings.indexOf('\n  };', sharedStart);
  const shared = settings.slice(sharedStart, sharedEnd);
  assert.match(
    shared,
    /setCustomEditingId:\s*\(value\)\s*=>\s*\{\s*if \(value === null\) beginCustomCliEditRequest\(customCliEditRequestRef\);/,
    'the child Cancel action must invalidate pending configuration reads',
  );
  const botModelTab = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsBotModelTab.tsx'), 'utf8');
  assert.match(botModelTab, /onClick=\{\(\) => \{\s*setCustomEditingId\(null\);/, 'the Cancel button must use the invalidating shared setter');
});


function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('deferred Custom CLI loads apply the newest response when IPC promises resolve out of order', async () => {
  const sequence = { current: 0 };
  const first = deferred();
  const second = deferred();
  const applied = [];
  const errors = [];

  const firstRequestId = beginCustomCliEditRequest(sequence);
  const firstRequest = applyLatestCustomCliEditRequest(
    sequence, firstRequestId, () => first.promise, value => applied.push(value), error => errors.push(error),
  );
  const secondRequestId = beginCustomCliEditRequest(sequence);
  const secondRequest = applyLatestCustomCliEditRequest(
    sequence, secondRequestId, () => second.promise, value => applied.push(value), error => errors.push(error),
  );

  second.resolve('newer selection');
  await secondRequest;
  first.resolve('older selection');
  await firstRequest;

  assert.deepEqual(applied, ['newer selection']);
  assert.deepEqual(errors, []);
});

test('a late rejection from an old Custom CLI load cannot replace a newer successful edit', async () => {
  const sequence = { current: 0 };
  const oldLoad = deferred();
  const newLoad = deferred();
  const applied = [];
  const errors = [];

  const oldId = beginCustomCliEditRequest(sequence);
  const oldRequest = applyLatestCustomCliEditRequest(
    sequence, oldId, () => oldLoad.promise, value => applied.push(value), error => errors.push(error),
  );
  const newId = beginCustomCliEditRequest(sequence);
  const newRequest = applyLatestCustomCliEditRequest(
    sequence, newId, () => newLoad.promise, value => applied.push(value), error => errors.push(error),
  );

  newLoad.resolve('newer selection');
  await newRequest;
  oldLoad.reject(new Error('late failure from old selection'));
  await oldRequest;

  assert.deepEqual(applied, ['newer selection']);
  assert.deepEqual(errors, []);
});

test('Save, confirmed Remove or Cancel invalidation prevents a pending Custom CLI load from applying', async () => {
  for (const invalidatingAction of ['save', 'remove', 'cancel']) {
    const sequence = { current: 0 };
    const load = deferred();
    const applied = [];
    const errors = [];
    const requestId = beginCustomCliEditRequest(sequence);
    const request = applyLatestCustomCliEditRequest(
      sequence, requestId, () => load.promise, value => applied.push(value), error => errors.push(error),
    );

    // Save, confirmed Remove and Cancel invalidate the current sequence.
    beginCustomCliEditRequest(sequence);
    load.resolve(invalidatingAction + ' raced with edit');
    await request;

    assert.deepEqual(applied, [], invalidatingAction + ' must invalidate the pending edit response');
    assert.deepEqual(errors, []);
  }
});

test('Custom CLI load and argument-syntax errors are translated in all six desktop locales', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const translations = JSON.parse(readFileSync(
      join(repo, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'),
      'utf8',
    ));
    assert.equal(typeof translations['settings.customCliLoadError'], 'string', locale + ' translation is missing');
    assert.ok(translations['settings.customCliLoadError'].length > 0, locale + ' translation is empty');
    assert.equal(typeof translations['settings.customCliArgsSyntaxError'], 'string', locale + ' argv syntax translation is missing');
    assert.ok(translations['settings.customCliArgsSyntaxError'].length > 0, locale + ' argv syntax translation is empty');
  }
});
