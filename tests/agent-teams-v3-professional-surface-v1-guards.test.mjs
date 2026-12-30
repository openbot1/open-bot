import test from 'node:test';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.css', import.meta.url), 'utf8');
const themeCss = readFileSync(new URL('../apps/desktop/src/renderer/styles.css', import.meta.url), 'utf8');

const mainSource = readFileSync(new URL('../apps/desktop/src/main/main.ts', import.meta.url), 'utf8');
const preloadSource = readFileSync(new URL('../apps/desktop/src/main/preload.ts', import.meta.url), 'utf8');
const globalDtsSource = readFileSync(new URL('../apps/desktop/src/renderer/global.d.ts', import.meta.url), 'utf8');
const redactionHelperSource = readFileSync(new URL('../apps/desktop/src/renderer/components/runReplayRedaction.ts', import.meta.url), 'utf8');
const redactionHelperBundle = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/runReplayRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const redactionHelperUrl = 'data:text/javascript;base64,' + Buffer.from(redactionHelperBundle.outputFiles[0].contents).toString('base64');
const { redactRunReplayValue, REDACTED_RUN_REPLAY_VALUE } = await import(redactionHelperUrl);

test('Agent Teams v3 dashboard is wired through sender-guarded main IPC and typed preload', () => {
  assert.match(mainSource, /import \{ TeamServiceV3 \} from '@open-bot\/core';/);
  assert.match(mainSource, /function registerMainWindowIpcHandler\([\s\S]*?assertTrustedMainWindowIpcSender\(event, mainWindow, expectedMainRendererUrl\(\), channel\)/);
  assert.match(mainSource, /import \{ TeamService, TeamsV109Store, validateStoredTeam \} from '@open-bot\/core';/);
  assert.match(mainSource, /const loadAgentTeamsOrThrow = \(baseDir: string\) => \{\s*const loaded = new TeamsV109Store\(baseDir\)\.load\(\);\s*if \(loaded\.loadError\) \{\s*throw new Error\('Agent Teams could not load the team store: ' \+ loaded\.loadError\);\s*\}\s*return loaded\.teams;\s*\};/);
  assert.match(mainSource, /registerMainWindowIpcHandler\('agent-teams-v3:dashboard', \(\) => \{\s*const baseDir = app\.getPath\('userData'\);\s*const teams = loadAgentTeamsOrThrow\(baseDir\);[\s\S]*?validateStoredTeam\(team\)[\s\S]*?const loaded = TeamServiceV3\.load\(baseDir, team\.id\)[\s\S]*?if \(loaded\.loadError\)[\s\S]*?loaded\.service \? \[loaded\.service\.dashboard\(\)\] : \[\]/);
  assert.doesNotMatch(mainSource, /ipcMain\.handle\('agent-teams-v3:dashboard'/);
  assert.match(preloadSource, /TeamV3Dashboard \} from '@open-bot\/core'/);
  assert.match(preloadSource, /'agent-teams-v3:dashboard'\(\): Promise<TeamV3Dashboard\[]>/);
  assert.match(preloadSource, /agentTeamsV3Dashboard: \(\) => Promise<TeamV3Dashboard\[]>/);
  assert.match(preloadSource, /'agent-teams-v3:dashboard': \(\) => ipcRenderer\.invoke\('agent-teams-v3:dashboard'\)/);
  assert.match(preloadSource, /agentTeamsV3Dashboard: \(\) => ipcRenderer\.invoke\('agent-teams-v3:dashboard'\)/);
  assert.match(globalDtsSource, /import type \{ TeamV3Dashboard \} from '@open-bot\/core'/);
  assert.match(globalDtsSource, /'agent-teams-v3:dashboard'\(\): Promise<TeamV3Dashboard\[]>/);
  assert.match(globalDtsSource, /agentTeamsV3Dashboard\(\): Promise<TeamV3Dashboard\[]>/);
});


test('Agent Teams v3 remains a read-only view over the existing dashboard IPC', () => {
  assert.match(source, /'agent-teams-v3:dashboard'/);
  assert.match(source, /'agentTeamsV3Dashboard'/);
  assert.match(source, /onBack: \(\) => void/);
  assert.doesNotMatch(source, /teams_v3_(?:create|claim|start|close|send)/);
  assert.doesNotMatch(source, /×/, 'renderer display text must not use symbols treated as hard-coded localized strings');
});

test('Agent Teams v3 display-redacts background session identifiers', () => {
  assert.match(source, /import \{ REDACTED_RUN_REPLAY_VALUE, redactRunReplayValue \} from '\.\/runReplayRedaction';/);
  assert.match(source, /const displaySessionId = redactRunReplayValue\(session\.sessionId, 'sessionId'\)/);
  assert.match(source, /displaySessionId === REDACTED_RUN_REPLAY_VALUE \? t\('teamsV3\.sessionIdRedacted'\)/);
  assert.doesNotMatch(source, /<code>\{session\.sessionId\}<\/code>/);
  assert.equal(
    redactRunReplayValue('agent-session-private-123456', 'sessionId'),
    REDACTED_RUN_REPLAY_VALUE,
    'sessionId keys are redacted by the shared display-only helper',
  );
});

test('Agent Teams v3 uses contextual eyebrows and distinct empty-state copy', () => {
  assert.ok(source.includes("t('teamsV3.workspaceEyebrow')"));
  assert.ok(source.includes("t('teamsV3.rosterEyebrow')"));
  for (const key of ['emptyDashboardHint', 'emptyPaneLog', 'emptyChallenges', 'emptyActivity', 'emptySessions']) {
    assert.ok(source.includes("t('teamsV3." + key + "')"), 'missing dedicated empty state: ' + key);
  }
  assert.equal((source.match(/t\('teamsV3\.emptyHint'\)/g) ?? []).length, 0);
});

test('dashboard refreshes and unmounts invalidate stale asynchronous responses', () => {
  assert.match(source, /requestGeneration = useRef\(0\)/);
  assert.match(source, /mountedRef = useRef\(false\)/);
  assert.match(source, /const requestId = \+\+requestGeneration\.current/);
  assert.match(source, /requestGeneration\.current === requestId/);
  assert.match(source, /mountedRef\.current && requestGeneration\.current === requestId/);
  assert.match(source, /requestGeneration\.current \+= 1/);
  assert.match(source, /return \(\) => \{[\s\S]*?mountedRef\.current = false/);
  assert.match(source, /const selectedIdRef = useRef/);
  assert.match(source, /selectedIdRef\.current = teamId/);
});

test('team selector implements accessible tabs and full keyboard navigation', () => {
  assert.match(source, /role="tablist"/);
  assert.match(source, /role="tab"/);
  assert.match(source, /aria-selected=\{dashboard\.teamId === selectedId\}/);
  assert.match(source, /aria-controls=\{teamPanelDomId\}/);
  assert.match(source, /role="tabpanel"/);
  assert.match(source, /aria-labelledby=\{teamTabDomId\(selectedIndex\)\}/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(source.includes("'" + key + "'"), 'missing keyboard key ' + key);
  }
});

test('team tabs use per-instance DOM ids independent of untrusted team identifiers', () => {
  assert.ok(source.includes('const tabsId = useId();'));
  assert.ok(source.includes('const teamTabDomId = (index: number) =>'));
  assert.ok(source.includes('id={teamTabDomId(index)}'));
  assert.ok(source.includes('aria-controls={teamPanelDomId}'));
  assert.ok(source.includes('aria-labelledby={teamTabDomId(selectedIndex)}'));
  assert.ok(source.includes('document.getElementById(teamTabDomId(nextIndex))'));
  assert.ok(!source.includes("'teams-v3-tab-' + dashboard.teamId"));
});

test('activity timestamps expose machine-readable dates and avoid repeated status labels', () => {
  assert.ok(source.includes('function machineTimestamp(value: number | string): string | undefined'));
  assert.ok(source.includes('<time dateTime={machineTimestamp(entry.at)}>'));
  assert.ok(source.includes('date.toISOString()'));
  assert.ok(!source.includes('<small>{statusLabel(challenge.status, challengeStatusLabels)}</small>'));
  assert.equal((source.match(/teamsV2.activityLog/g) ?? []).length, 1);
});

test('loading, refresh, and errors are announced without hiding stale dashboard content', () => {
  assert.match(source, /data-testid="teams-v3-workspace" aria-labelledby="teams-v3-title" aria-busy=\{loading\}/);
  assert.match(source, /<main className="panel teams-v3-workspace"/);
  assert.match(source, /<h2 id="teams-v3-title" className="teams-v3-title">/);
  assert.match(source, /role="status" aria-live="polite"/);
  assert.match(source, /role="alert" data-testid="teams-v3-error"/);
  assert.match(source, /data-testid="teams-v3-refresh"/);
  assert.match(source, /disabled=\{loading\}/);
  assert.match(source, /\{dashboards\.length > 0 && \(/);
});

test('operations panels cover roster, wave progress, panes, challenges, activity and sessions', () => {
  for (const marker of [
    'teams-v3-roster',
    'teams-v3-waves',
    'teams-v3-panes',
    'teams-v3-challenges',
    'teams-v3-activity',
    'teams-v3-sessions',
  ]) {
    assert.ok(source.includes(marker), 'missing operations section ' + marker);
  }
  assert.match(source, /role="progressbar"/);
  assert.match(source, /aria-valuemin=\{0\}/);
  assert.match(source, /aria-valuemax=\{maximum\}/);
  assert.match(source, /aria-valuenow=\{closed\}/);
  assert.match(source, /pre tabIndex=\{0\}/);
});

test('route styling uses shared theme tokens and responsive production layout', () => {
  assert.match(css, /\.teams-v3-workspace\s*\{/);
  assert.match(css, /var\(--bg-chat\)/);
  assert.match(css, /var\(--signal\)/);
  assert.match(css, /var\(--border\)/);
  assert.match(css, /min-width:\s*0/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /@media \(max-width:\s*980px\)/);
  assert.match(css, /@media \(max-width:\s*680px\)/);
  assert.ok(css.includes('.teams-v3-team-tabs { display:grid; grid-template-columns:minmax(0,1fr); gap:7px; overflow:visible; }'), 'mobile team tabs become fully visible stacked controls');
  assert.ok(css.includes('.teams-v3-team-tab { box-sizing:border-box; width:100%; min-width:0; justify-content:space-between; white-space:normal; text-align:left; }'), 'mobile team tab content can wrap without clipping');
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /@media \(forced-colors:\s*active\)/);
  assert.match(css, /:focus-visible/);
  assert.ok(css.includes('outline:2px solid var(--text)'));
  assert.ok(css.includes('box-shadow:0 0 0 1px var(--signal)'));
  assert.ok(!css.includes('outline:2px solid var(--signal)'));
});

test('Agent Teams v3 readable text and focus ink meet contrast in Light, Dark and Paper', () => {
  const readTokens = (selector) => {
    const marker = selector + ' {';
    const tokens = {};
    let cursor = 0;
    let blocks = 0;
    while (true) {
      const start = themeCss.indexOf(marker, cursor);
      if (start < 0) break;
      const bodyStart = start + marker.length;
      const end = themeCss.indexOf('}', bodyStart);
      assert.ok(end > bodyStart, 'theme selector block closes: ' + selector);
      for (const declaration of themeCss.slice(bodyStart, end).split(';')) {
        const colon = declaration.indexOf(':');
        if (colon < 0) continue;
        const key = declaration.slice(0, colon).trim();
        if (key.startsWith('--')) tokens[key] = declaration.slice(colon + 1).trim();
      }
      blocks += 1;
      cursor = end + 1;
    }
    assert.ok(blocks > 0, 'theme selector exists: ' + selector);
    return tokens;
  };
  const root = readTokens(':root');
  const themes = [
    ['Light', { ...root, ...readTokens(':root[data-theme="light"]') }],
    ['Dark', { ...root, ...readTokens(':root[data-theme="dark"]') }],
    // Paper is declared in multiple blocks; merge every override in source order.
    ['Paper', { ...root, ...readTokens(':root[data-theme="paper"]') }],
  ];
  const luminance = (hex) => {
    const value = hex.trim().replace(/^#/, '');
    assert.match(value, /^[0-9a-fA-F]{6}$/, 'expected a six-digit theme color: ' + hex);
    const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (foreground, background) => {
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const textSurfaces = ['--bg-chat', '--bg-panel', '--surface-muted', '--surface-hover'];
  for (const [name, tokens] of themes) {
    for (const surface of textSurfaces) {
      assert.ok(tokens[surface], name + ' defines ' + surface);
      const primary = contrast(tokens['--text'], tokens[surface]);
      const secondary = contrast(tokens['--text-dim'], tokens[surface]);
      assert.ok(primary >= 4.5, name + ' primary text on ' + surface + ' must meet AA (got ' + primary.toFixed(2) + ':1)');
      assert.ok(secondary >= 4.5, name + ' small secondary text on ' + surface + ' must meet AA (got ' + secondary.toFixed(2) + ':1)');
    }
  }
  assert.ok(css.includes('outline:2px solid var(--text)'), 'keyboard focus uses the primary ink outline');
  assert.ok(css.includes('box-shadow:0 0 0 1px var(--signal)'), 'Signal remains a restrained focus accent');
});

test('Agent Teams dashboard IPC validates nested structures before the renderer receives a snapshot', () => {
  assert.match(source, /function isTeamDashboard\(value: unknown\): value is TeamV3Dashboard/);
  for (const validator of [
    'function isLeadBoardEntry(value: unknown)',
    'function isTeamWave(value: unknown)',
    'function isTeammatePane(value: unknown)',
    'function isTeamChallenge(value: unknown, teamId: string)',
    'function isConversationEntry(value: unknown)',
    'function isBackgroundSession(value: unknown)',
    'function isFileHold(value: unknown)',
    'function isCostEstimate(value: unknown)',
  ]) assert.ok(source.includes(validator), 'missing nested validator: ' + validator);
  for (const invariant of [
    'value.leadBoard.length > 33',
    'value.waves.length > 500',
    'value.panes.length > 32',
    'value.paneGrid.rows > 32',
    'value.paneGrid.cols > 32',
    'value.backgroundSessions.length > 1_000',
    'value.challenges.length > 200',
    'value.conversation.length > 500',
    'value.fileHolds.length > 500',
    'value.logLines.length <= 200',
    '(value.currentWaveIndex as number) > (value.waves as unknown[]).length',
    'paneCoordinates.has(coordinate)',
    'paneRows !== 0 || paneCols !== 0',
  ]) assert.ok(source.includes(invariant), 'missing IPC invariant: ' + invariant);
  assert.ok(source.includes("TEAM_STATUSES = new Set(['active', 'paused', 'completed', 'dissolved'])"));
  assert.ok(source.includes("LEAD_MODES = new Set(['delegate', 'implement'])"));
  assert.ok(source.includes("CHALLENGE_STATUSES = new Set(['open', 'answered', 'resolved'])"));
  assert.ok(source.includes('isTeamDashboard(entry)'));
});

test('missing or malformed dashboard IPC fails visibly instead of masquerading as an empty workspace', () => {
  assert.ok(source.includes('const api = (window.openBot ?? {})'));
  assert.ok(source.includes("if (typeof fn !== 'function') {"));
  assert.ok(source.includes("throw new Error('Agent Teams v3 dashboard IPC is unavailable')"));
  assert.ok(source.includes('function isValidTeamDashboardList(value: unknown)'));
  assert.ok(source.includes('seen.has(entry.teamId)'));
  assert.ok(source.includes('if (!isValidTeamDashboardList(list)) {'));
  assert.ok(source.includes("throw new Error('Agent Teams v3 dashboard IPC returned an invalid snapshot')"));
  assert.ok(source.includes("setError(t('teamsV3.loadError'))"));
  assert.ok(!source.includes('const next = list ?? []'));
});

const TEAM_V3_LOCALES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
const TEAM_V3_LABEL_KEYS = [
  'teamsV3.activityChallenge', 'teamsV3.activityChallengeAnswer',
  'teamsV3.activityChallengeResolved', 'teamsV3.activityFileOverride',
  'teamsV3.activityLifecycle', 'teamsV3.activityMessage',
  'teamsV3.activityModeSwitch', 'teamsV3.activityTeamCreated',
  'teamsV3.activityTeammateSpawned', 'teamsV3.activityWaveAdvance',
  'teamsV3.activityWaveBlocked', 'teamsV3.challengeAnswered',
  'teamsV3.closed', 'teamsV3.emptyActivity', 'teamsV3.emptyChallenges',
  'teamsV3.emptyDashboardHint', 'teamsV3.emptyPaneLog', 'teamsV3.emptySessions',
  'teamsV3.roleLead', 'teamsV3.roleTeammate', 'teamsV3.rosterEyebrow',
  'teamsV3.tasks', 'teamsV3.teamActive', 'teamsV3.teamCompleted',
  'teamsV3.sessionIdRedacted', 'teamsV3.teamDissolved', 'teamsV3.teamPaused', 'teamsV3.teammateBlocked',
  'teamsV3.teammateDone', 'teamsV3.teammateFailed', 'teamsV3.teammateIdle',
  'teamsV3.teammateWaiting', 'teamsV3.teammateWorking', 'teamsV3.tokenUnit',
  'teamsV3.waveActive', 'teamsV3.wavePending', 'teamsV3.noWaves', 'teamsV3.workspaceEyebrow',
];

test('Agent Teams cost metric localizes its token unit in every bundled locale', () => {
  assert.ok(source.includes("{t('teamsV3.costEstimate')} · {t('teamsV3.tokenUnit')}"));
  assert.doesNotMatch(source, /· tokens/);
});

test('Agent Teams error and ready states retain AA text contrast with semantic color rails', () => {
  const rule = (selector) => {
    const start = css.indexOf(selector + ' {');
    assert.ok(start >= 0, 'missing style rule ' + selector);
    const bodyStart = start + selector.length + 2;
    const end = css.indexOf('}', bodyStart);
    assert.ok(end > bodyStart, 'malformed style rule ' + selector);
    return css.slice(bodyStart, end);
  };
  const errorRule = rule('.teams-v3-feedback--error');
  assert.ok(errorRule.includes('color:var(--text)'), 'error copy uses primary ink');
  assert.ok(errorRule.includes('border-left:3px solid var(--danger)'), 'error remains indicated by a danger rail');
  const readyRule = rule('.teams-v3-wave-ready');
  assert.ok(readyRule.includes('color:var(--text)'), 'ready copy uses primary ink');
  assert.ok(readyRule.includes('border-left:2px solid var(--ok)'), 'ready remains indicated by an ok rail');

  const readBlocks = (selector, includeAll = false) => {
    const marker = selector + ' {';
    const tokens = {};
    let offset = 0;
    let count = 0;
    while (offset < themeCss.length) {
      const start = themeCss.indexOf(marker, offset);
      if (start < 0) break;
      const bodyStart = start + marker.length;
      const end = themeCss.indexOf('}', bodyStart);
      if (end < 0) break;
      for (const declaration of themeCss.slice(bodyStart, end).split(';')) {
        const colon = declaration.indexOf(':');
        if (colon < 0) continue;
        const key = declaration.slice(0, colon).trim();
        if (key.startsWith('--')) tokens[key] = declaration.slice(colon + 1).trim();
      }
      count += 1;
      offset = end + 1;
      if (!includeAll) break;
    }
    assert.ok(count > 0, 'missing theme tokens for ' + selector);
    return tokens;
  };
  const base = readBlocks(':root');
  const themes = [
    ['Light', ':root[data-theme="light"]', false],
    ['Dark', ':root[data-theme="dark"]', false],
    ['Paper', ':root[data-theme="paper"]', true],
  ];
  const luminance = (hex) => {
    const value = hex.trim().replace('#', '');
    assert.equal(value.length, 6, 'expected a six-digit theme color: ' + hex);
    const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (foreground, background) => {
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  for (const [name, selector, includeAll] of themes) {
    const tokens = { ...base, ...readBlocks(selector, includeAll) };
    const textRatio = contrast(tokens['--text'], tokens['--bg-panel']);
    const dangerRailRatio = contrast(tokens['--danger'], tokens['--bg-panel']);
    const readyRailRatio = contrast(tokens['--ok'], tokens['--bg-panel']);
    assert.ok(textRatio >= 4.5, name + ' status text must meet WCAG AA (got ' + textRatio.toFixed(2) + ':1)');
    assert.ok(dangerRailRatio >= 3, name + ' danger rail must be distinguishable (got ' + dangerRailRatio.toFixed(2) + ':1)');
    assert.ok(readyRailRatio >= 3, name + ' ready rail must be distinguishable (got ' + readyRailRatio.toFixed(2) + ':1)');
  }
test('Agent Teams keyboard focus outline exceeds 3:1 against Light, Dark and Paper surfaces', () => {
  const light = readBlocks(':root[data-theme="light"]');
  const themes = [
    ['Light', light],
    ['Dark', { ...light, ...readBlocks(':root[data-theme="dark"]') }],
    ['Paper', { ...light, ...readBlocks(':root[data-theme="paper"]', true) }],
  ];
  assert.ok(css.includes('outline:2px solid var(--text)'));
  const surfaces = ['--bg', '--bg-panel', '--bg-chat', '--surface-muted', '--surface-hover', '--surface-active'];
  for (const [name, tokens] of themes) {
    for (const surface of surfaces) {
      assert.ok(tokens[surface], name + ' has ' + surface);
      const ratio = contrast(tokens['--text'], tokens[surface]);
      assert.ok(ratio >= 3, name + ' focus outline against ' + surface + ' must be >= 3:1 (got ' + ratio.toFixed(2) + ':1)');
    }
  }
});

});

test('Agent Teams v3 localizes persisted status and activity enums in every bundled locale', () => {
  for (const locale of TEAM_V3_LOCALES) {
    const messages = JSON.parse(readFileSync(
      new URL('../apps/desktop/src/renderer/i18n/locales/' + locale + '.json', import.meta.url),
      'utf8',
    ));
    for (const key of TEAM_V3_LABEL_KEYS) {
      assert.equal(typeof messages[key], 'string', locale + ' is missing ' + key);
      assert.ok(messages[key].trim().length > 0, locale + ' has an empty ' + key);
    }
  }
});


test('Agent Teams empty wave collections render a localized empty state instead of a synthetic 1/0 index', () => {
  assert.ok(source.includes('selected.waves.length > 0 ?'));
  assert.ok(source.includes("selected.waves.length > 0 && member.currentWave !== undefined"));
  assert.ok(source.includes('session.totalWaves > 0 ?'));
  assert.ok(source.includes("t('teamsV3.noWaves')"));
});

test('Agent Teams v3 renders translated enum labels instead of raw storage values', () => {
  assert.match(source, /data-status=\{dashboard\.status\}>\{statusLabel\(dashboard\.status, teamStatusLabels\)\}/);
  assert.match(source, /statusLabel\(member\.status, teammateStatusLabels\)/);
  assert.match(source, /\{member\.role === 'lead' \? t\('teamsV3\.roleLead'\) : statusLabel\(member\.status, teammateStatusLabels\)\}/);
  assert.match(source, /data-status=\{member\.role === 'lead' \? 'lead' : member\.status\}/);
  assert.match(source, /statusLabel\(wave\.status, waveStatusLabels\)/);
  assert.match(source, /statusLabel\(challenge\.status, challengeStatusLabels\)/);
  assert.match(source, /statusLabel\(entry\.kind, activityKindLabels\)/);
  assert.match(source, /statusLabel\(session\.status, teamStatusLabels\)/);
  assert.match(source, /value\.trim\(\)\.toLowerCase\(\)/, 'persisted enum labels are case-normalized');
  assert.match(source, /running: t\('teamsV3\.teamActive'\)/, 'RUNNING teams use the localized active label');
  assert.match(source, /running: t\('teamsV3\.teammateWorking'\)/, 'RUNNING teammates use the localized working label');
  assert.doesNotMatch(source, />\s*\{entry\.kind\}\s*</, 'activity metadata must not be confused with the rendered label');
  assert.doesNotMatch(source, /\{entry\.kind\}/);
  assert.match(source, /t\('teamsV3\.roleLead'\)/);
  assert.match(source, /t\('teamsV3\.roleTeammate'\)/);
});

test('Agent Teams preserves raw status semantics for CSS while translating visible labels', () => {
  assert.ok(source.includes("data-status={member.role === 'lead' ? 'lead' : member.status}"));
  assert.ok(source.includes('statusLabel(member.status, teammateStatusLabels)'));
  assert.ok(source.includes('data-status={wave.status}'));
  assert.ok(source.includes('data-status={challenge.status}'));
});

test('Agent Teams activity timestamps handle invalid IPC dates without crashing render', () => {
  assert.ok(source.includes('function formatActivityTimestamp(locale: string, value: number | string)'));
  assert.ok(source.includes('if (!Number.isFinite(date.getTime())) return String(value);'));
  assert.ok(source.includes('formatActivityTimestamp(locale, entry.at)'));
});

test('Agent Teams metrics and activity timestamps follow the selected application locale', () => {
  assert.ok(source.includes("import { useLocale, useT } from '../i18n/useT';"));
  assert.ok(source.includes('const locale = useLocale();'));
  assert.ok(source.includes('selected.cost.estimatedTokens.toLocaleString(locale)'));
  assert.ok(source.includes('selected.cost.multiplier.toLocaleString(locale)'));
  assert.ok(source.includes('formatActivityTimestamp(locale, entry.at)'));
  assert.doesNotMatch(source, /toLocaleString\('en-US'\)|new Date\(entry\.at\)\.toLocaleString\(\)/);
});

test('Agent Teams v3 keeps distinct domain states and activity labels in every locale', () => {
  const groups = {
    'team status': ['teamsV3.teamActive', 'teamsV3.teamPaused', 'teamsV3.teamCompleted', 'teamsV3.teamDissolved'],
    'teammate status': ['teamsV3.teammateIdle', 'teamsV3.teammateWorking', 'teamsV3.teammateWaiting', 'teamsV3.teammateBlocked', 'teamsV3.teammateDone', 'teamsV3.teammateFailed'],
    'wave status': ['teamsV3.wavePending', 'teamsV3.waveActive', 'teamsV3.waveDone'],
    'challenge status': ['teamsV3.challengeOpen', 'teamsV3.challengeAnswered', 'teamsV3.challengeResolved'],
    'activity kind': [
      'teamsV3.activityMessage', 'teamsV3.activityChallenge',
      'teamsV3.activityChallengeAnswer', 'teamsV3.activityChallengeResolved',
      'teamsV3.activityModeSwitch', 'teamsV3.activityWaveAdvance',
      'teamsV3.activityWaveBlocked', 'teamsV3.activityFileOverride',
      'teamsV3.activityLifecycle', 'teamsV3.activityTeamCreated',
      'teamsV3.activityTeammateSpawned',
    ],
    'team roles': ['teamsV3.roleLead', 'teamsV3.roleTeammate'],
  };
  for (const locale of TEAM_V3_LOCALES) {
    const messages = JSON.parse(readFileSync(
      new URL('../apps/desktop/src/renderer/i18n/locales/' + locale + '.json', import.meta.url),
      'utf8',
    ));
    for (const [group, keys] of Object.entries(groups)) {
      const labels = keys.map((key) => messages[key]);
      assert.ok(labels.every((label) => typeof label === 'string' && label.trim()), locale + ' has missing ' + group + ' labels');
      assert.equal(new Set(labels).size, labels.length, locale + ' must keep ' + group + ' labels distinguishable');
    }
  }
});