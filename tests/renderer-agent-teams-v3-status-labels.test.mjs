import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../apps/desktop/src/renderer/', import.meta.url);
const source = readFileSync(new URL('components/AgentTeamsV3View.tsx', root), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

const statusKeys = [
  'teamsV3.closed',
  'teamsV3.teamStatus.active',
  'teamsV3.teamStatus.paused',
  'teamsV3.teamStatus.completed',
  'teamsV3.teamStatus.dissolved',
  'teamsV3.teammateRole.lead',
  'teamsV3.teammateRole.teammate',
  'teamsV3.teammateState.idle',
  'teamsV3.teammateState.working',
  'teamsV3.teammateState.waiting',
  'teamsV3.teammateState.blocked',
  'teamsV3.teammateState.done',
  'teamsV3.teammateState.failed',
  'teamsV3.waveState.pending',
  'teamsV3.waveState.active',
  'teamsV3.waveState.done',
  'teamsV3.challengeState.open',
  'teamsV3.challengeState.answered',
  'teamsV3.challengeState.resolved',
  'teamsV3.conversationKind.message',
  'teamsV3.conversationKind.challenge',
  'teamsV3.conversationKind.challengeAnswer',
  'teamsV3.conversationKind.challengeResolved',
  'teamsV3.conversationKind.modeSwitch',
  'teamsV3.conversationKind.waveAdvance',
  'teamsV3.conversationKind.waveBlocked',
  'teamsV3.conversationKind.fileOverride',
  'teamsV3.conversationKind.lifecycle',
  'teamsV3.conversationKind.teamCreated',
  'teamsV3.conversationKind.teammateSpawned',
];

test('Agent Teams v3 displays localized domain states and conversation events', () => {
  for (const marker of [
    'teamStatusLabels[d.status]',
    'teammateRoleLabels.lead',
    'teammateStateLabels[b.status]',
    'teammateStateLabels[pane.status]',
    'waveStateLabels[w.status]',
    'challengeStateLabels[c.status]',
    'conversationKindLabels[entry.kind]',
    'teamStatusLabels[s.status]',
  ]) {
    assert.ok(source.includes(marker), `missing localized UI binding: ${marker}`);
  }
  assert.doesNotMatch(
    source,
    /\{d\.status\}|\{b\.status\}|\{pane\.status\}|\{w\.status\}|\{c\.status\}|\{entry\.kind\}|\{s\.status\}/,
    'raw backend enum values must not leak into the rendered labels',
  );
  assert.ok(source.includes("challengeStateLabels[c.status]"), 'answered challenges receive their own label');
});

test('Agent Teams v3 status and activity labels exist in all six locales', () => {
  for (const locale of locales) {
    const dictionary = JSON.parse(
      readFileSync(new URL(`i18n/locales/${locale}.json`, root), 'utf8'),
    );
    for (const key of statusKeys) {
      assert.equal(typeof dictionary[key], 'string', `${locale}: missing ${key}`);
      assert.ok(dictionary[key].trim().length > 0, `${locale}: empty ${key}`);
    }
    for (const prefix of [
      'teamsV3.teamStatus.',
      'teamsV3.teammateRole.',
      'teamsV3.teammateState.',
      'teamsV3.waveState.',
      'teamsV3.challengeState.',
      'teamsV3.conversationKind.',
    ]) {
      const group = statusKeys.filter((key) => key.startsWith(prefix));
      const labels = new Set(group.map((key) => dictionary[key]));
      assert.equal(labels.size, group.length, `${locale}: labels in ${prefix} must remain distinguishable`);
    }
  }
});
