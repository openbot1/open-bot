import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/voicePanelV11Validation.ts', import.meta.url),
  'utf8',
);
const viewSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoicePanelV11.tsx', import.meta.url),
  'utf8',
);
const compiled = ts.transpileModule(helperSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
const { parseVoicePanelV11Threshold } = await import(helperUrl);

test('voice barge-in threshold accepts only complete decimal values in the 0–1 range', () => {
  for (const [raw, expected] of [
    ['0', 0],
    ['0.5', 0.5],
    ['.5', 0.5],
    ['1', 1],
    ['1.0', 1],
    ['1.000', 1],
    [' 0.25 ', 0.25],
  ]) {
    assert.equal(parseVoicePanelV11Threshold(raw), expected, raw);
  }
});

test('voice barge-in threshold rejects numeric prefixes, malformed values and out-of-range input', () => {
  for (const raw of [
    '',
    ' ',
    '0.5junk',
    '1.001',
    '-0.1',
    '+0.5',
    '1e-1',
    'NaN',
    'Infinity',
    '2',
    '00.5',
    '0.',
  ]) {
    assert.equal(parseVoicePanelV11Threshold(raw), null, raw);
  }
});

test('VoicePanelV11 gates Save on strict threshold parsing', () => {
  assert.ok(viewSource.includes("import { parseVoicePanelV11Threshold } from './voicePanelV11Validation';"));
  assert.ok(viewSource.includes('const thresholdNum = parseVoicePanelV11Threshold(bargeInThreshold);'));
  assert.ok(viewSource.includes('const thresholdValid = thresholdNum !== null;'));
  assert.ok(!viewSource.includes('Number.parseFloat(bargeInThreshold)'));
  assert.match(viewSource, /disabled=\{wakeErrors\.length > 0 \|\| !thresholdValid\}/);
});
