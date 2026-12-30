import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/EvalV111View.tsx'),
  'utf8',
);
const STYLES = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/EvalV111View.css'),
  'utf8',
);
const VALIDATION = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/evalV111CatalogValidation.ts'),
  'utf8',
);
const MAIN = readFileSync(path.join(REPO, 'apps/desktop/src/main/main.ts'), 'utf8');
const PRELOAD = readFileSync(path.join(REPO, 'apps/desktop/src/main/preload.ts'), 'utf8');
const RENDERER_TYPES = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/global.d.ts'), 'utf8');
const PROFILE_SUMMARY = readFileSync(path.join(REPO, 'apps/desktop/src/main/evalV111CatalogSummary.ts'), 'utf8');
const THEME_CSS = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');

function readThemeBlock(css, selector) {
  const marker = selector + ' {';
  const tokens = {};
  let cursor = 0;
  let blocks = 0;
  while (true) {
    const start = css.indexOf(marker, cursor);
    if (start < 0) break;
    const bodyStart = start + marker.length;
    const end = css.indexOf('}', bodyStart);
    assert.ok(end > bodyStart, 'theme selector block closes: ' + selector);
    for (const declaration of css.slice(bodyStart, end).split(';')) {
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
}

function srgbLuminance(hex) {
  const value = hex.trim().replace(/^#/, '');
  assert.match(value, /^[0-9a-fA-F]{6}$/, 'expected a six-digit theme color: ' + hex);
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const a = srgbLuminance(foreground);
  const b = srgbLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}


test('Harbor catalog exposes separate task and Agent Profile workspaces with selectable details', () => {
  assert.match(COMPONENT, /aria-labelledby="eval-v111-tasks-title"/);
  assert.match(COMPONENT, /aria-labelledby="eval-v111-profiles-title"/);
  assert.match(COMPONENT, /data-testid="eval-v111-task"/);
  assert.match(COMPONENT, /data-testid="eval-v111-profile"/);
  assert.match(COMPONENT, /role="radiogroup"/);
  assert.match(COMPONENT, /role="radio"\s+aria-checked=\{task\.id === selectedTaskId\}/);
  assert.match(COMPONENT, /role="radio"\s+aria-checked=\{profile\.id === selectedProfileId\}/);
  assert.match(COMPONENT, /tabIndex=\{task\.id === selectedTaskId \? 0 : -1\}/);
  assert.match(COMPONENT, /onKeyDown=\{\(event\) => moveCatalogRadioSelection/);
  assert.doesNotMatch(COMPONENT, /aria-pressed=/);
  assert.match(COMPONENT, /aria-live="polite"\s+aria-atomic="true"/);
  assert.match(COMPONENT, /data-testid="eval-v111-task-announcement"/);
  assert.match(COMPONENT, /data-testid="eval-v111-profile-announcement"/);
  assert.doesNotMatch(COMPONENT, /className="eval-v111-detail"[^>]*aria-live=/);
  assert.match(COMPONENT, /formatKindLabel\(task\.kind\)/);
  assert.match(COMPONENT, /formatKindLabel\(selectedProfile\.kind\)/);
  assert.doesNotMatch(COMPONENT, /\{task\.kind\}|\{selectedProfile\.kind\}/);
});

test('Harbor view delegates IPC catalog validation to the executable shared validator module', () => {
  assert.match(COMPONENT, /import \{ validateProfileCatalog, validateTaskCatalog, type CatalogProfile, type CatalogTask \} from '\.\/evalV111CatalogValidation';/);
  assert.match(COMPONENT, /taskResult\.status === 'fulfilled' && validateTaskCatalog\(taskResult\.value\)/);
  assert.match(COMPONENT, /profileResult\.status === 'fulfilled' && validateProfileCatalog\(profileResult\.value\)/);
  assert.match(COMPONENT, /taskList \?\? FALLBACK_TASKS/);
  assert.match(COMPONENT, /profileList \?\? FALLBACK_PROFILES/);
  assert.match(COMPONENT, /t\('evalV111\.noIpc'\)/);
  assert.match(COMPONENT, /t\('evalV111\.partialIpc'\)/);
  assert.match(VALIDATION, /export function validateTaskCatalog\(/);
  assert.match(VALIDATION, /export function validateProfileCatalog\(/);
  assert.match(COMPONENT, /eval_v111_run_task/);
  assert.match(COMPONENT, /eval_v111_report/);
  assert.doesNotMatch(COMPONENT, /function validate(?:Task|Profile)Catalog\(/, 'validation stays in the tested pure module');
  assert.doesNotMatch(COMPONENT, /onClick=\{[^}]*eval_v111_run_/);
});




test('Harbor samples stay hidden until both catalog requests settle', () => {
  assert.match(COMPONENT, /aria-busy=\{catalogSource === 'loading'\}/);
  assert.match(COMPONENT, /catalogSource === 'loading' \? \([\s\S]*?data-testid="eval-v111-loading"[\s\S]*?\) : \([\s\S]*?<div className="eval-v111-grid">/);
  assert.match(COMPONENT, /t\('evalV111\.loading'\)/);
  assert.match(STYLES, /\.eval-v111-loading\s*\{[\s\S]*?color:\s*var\(--text\)/);
  assert.equal((COMPONENT.match(/t\('evalV111\.rolloutNote'\)/g) ?? []).length, 1, 'rollout note is shown exactly once');
});

test('Harbor catalog ignores late IPC responses after unmount', () => {
  assert.ok(COMPONENT.includes('const mountedRef = useRef(false);'));
  assert.ok(COMPONENT.includes('const requestGeneration = useRef(0);'));
  assert.ok(COMPONENT.includes('const requestId = ++requestGeneration.current;'));
  assert.ok(COMPONENT.includes('const isCurrent = () => mountedRef.current && requestGeneration.current === requestId;'));
  assert.ok(COMPONENT.includes('if (!isCurrent()) return;'));
  assert.ok(COMPONENT.includes('mountedRef.current = false;'));
  assert.ok(COMPONENT.includes('requestGeneration.current += 1;'));
});

test('Harbor catalog styles collapse to a single-column phone layout and honor reduced motion', () => {
  assert.match(STYLES, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(STYLES, /@media \(max-width:\s*1120px\)/);
  assert.match(STYLES, /@media \(max-width:\s*760px\)/);
  assert.match(STYLES, /\.eval-v111-browser\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(STYLES, /@media \(max-width:\s*420px\)/);
  assert.match(STYLES, /\.eval-v111-profile-meta\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/, 'provider/model metadata remains readable in the narrow detail pane');
  assert.match(STYLES, /@media \(prefers-reduced-motion:\s*reduce\)/);
  assert.match(STYLES, /:focus-visible\s*\{\s*outline:/);
  assert.doesNotMatch(STYLES, /#(?:2563eb|3b82f6|4f8cff|60a5fa|1d4ed8)\b/i);
});

test('Harbor catalog keeps its visible strings translated across all bundled locales', () => {
  const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
  const keys = [
    'evalV111.title',
    'evalV111.intro',
    'evalV111.kind.coding',
    'evalV111.kind.data',
    'evalV111.kind.general',
    'evalV111.kind.research',
    'evalV111.kind.review',
    'evalV111.kind.writing',
    'evalV111.kindOther',
    'evalV111.selectedProfile',
    'evalV111.selectedTask',
    'evalV111.noIpc',
    'evalV111.partialIpc',
    'evalV111.loading',
    'evalV111.sandboxNote',
    'evalV111.tasks',
    'evalV111.profiles',
    'evalV111.taskTests',
    'evalV111.taskTimeout',
    'evalV111.profileModel',
    'evalV111.profileTools',
    'evalV111.howToRun',
    'evalV111.howToRunBody',
    'evalV111.rolloutNote',
  ];
  for (const locale of locales) {
    const messages = JSON.parse(readFileSync(
      path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'),
      'utf8',
    ));
    for (const key of keys) {
      assert.equal(typeof messages[key], 'string', locale + ' is missing ' + key);
    }
    const obsoleteNoIpcClaims = {
      en: /no dedicated IPC/i,
      es: /no tiene IPC propio/i,
      fr: /n’a pas encore d’IPC dédié/i,
      ja: /専用 IPC がまだありません/,
      vi: /chưa có IPC riêng/i,
      zh: /暂无专用 IPC/,
    };
    assert.doesNotMatch(
      messages['evalV111.noIpc'],
      obsoleteNoIpcClaims[locale],
      locale + ' must describe catalog fallback, not claim the dedicated IPC is absent',
    );
  }
});

test('Harbor Eval evidence workflow fails closed unless checkout is the exact PR head', async () => {
  const workflow = readFileSync(
    path.join(REPO, '.github/workflows/ui-eval-v111-professional-evidence.yml'),
    'utf8',
  );
  assert.match(workflow, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(workflow, /EXPECTED_HEAD: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(workflow, /actual="\$\(git rev-parse HEAD\)"/);
  assert.match(workflow, /test "\$actual" = "\$EXPECTED_HEAD"/);
  const triggerPaths = workflow.slice(workflow.indexOf('  pull_request:'), workflow.indexOf('\npermissions:'));
  for (const file of [
    'EvalV111View.tsx',
    'EvalV111View.css',
    'apps/desktop/src/main/main.ts',
    'apps/desktop/src/main/preload.ts',
    'apps/desktop/src/main/evalV111CatalogSummary.ts',
    'apps/desktop/src/renderer/components/evalV111CatalogValidation.ts',
    'apps/desktop/src/renderer/global.d.ts',
    'eval-v111-professional-workspace.electron.test.mjs',
    'eval-v111-professional-workspace-v1.test.mjs',
    'ui-eval-v111-professional-evidence.yml',
  ]) assert.ok(triggerPaths.includes(file), 'Harbor evidence path filter includes ' + file);

});

test('Harbor keyboard focus outline exceeds 3:1 against Light, Dark and Paper surfaces', () => {
  const light = readThemeBlock(THEME_CSS, ':root[data-theme="light"]');
  const themes = [
    ['Light', light],
    ['Dark', { ...light, ...readThemeBlock(THEME_CSS, ':root[data-theme="dark"]') }],
    ['Paper', { ...light, ...readThemeBlock(THEME_CSS, ':root[data-theme="paper"]') }],
  ];
  assert.ok(STYLES.includes('outline: 3px solid var(--text);'));
  const surfaces = ['--bg', '--bg-panel', '--bg-chat', '--surface-muted', '--surface-hover', '--surface-active'];
  for (const [name, tokens] of themes) {
    for (const surface of surfaces) {
      assert.ok(tokens[surface], name + ' has ' + surface);
      const ratio = contrastRatio(tokens['--text'], tokens[surface]);
      assert.ok(ratio >= 3, name + ' focus outline against ' + surface + ' must be >= 3:1 (got ' + ratio.toFixed(2) + ':1)');
    }
  }
});

test('Harbor back action uses Obsidian and Signal theme surfaces with visible keyboard focus', () => {
  assert.match(COMPONENT, /className="btn-ghost eval-v111-back"/);
  assert.match(STYLES, /\.eval-v111-view \.eval-v111-back\s*\{[\s\S]*?background:\s*var\(--bg-panel\)/);
  assert.match(STYLES, /\.eval-v111-view \.eval-v111-back\s*\{[\s\S]*?color:\s*var\(--text\)/);
  assert.match(STYLES, /\.eval-v111-view \.eval-v111-back:hover\s*\{[\s\S]*?background:\s*var\(--surface-muted\)/);
  assert.match(STYLES, /\.eval-v111-view \.eval-v111-back:focus-visible\s*\{[\s\S]*?outline:\s*3px solid var\(--text\)/);
  assert.ok(STYLES.includes('box-shadow: 0 0 0 1px var(--signal);'));
  assert.match(STYLES, /\.eval-v111-view \.eval-v111-back\s*\{[\s\S]*?min-height:\s*36px/);
});

test('Harbor item keyboard focus keeps a high-contrast ink outline with a Signal accent', () => {
  assert.ok(STYLES.includes('.eval-v111-view .eval-v111-item:focus-visible {'));
  assert.ok(STYLES.includes('outline: 3px solid var(--text);'));
  assert.ok(STYLES.includes('box-shadow: 0 0 0 1px var(--signal);'));
  assert.equal(STYLES.includes('outline: 3px solid var(--signal);'), false);
});

test('Harbor Eval exposes a named primary main landmark', () => {
  assert.match(COMPONENT, /<main className="view eval-v111-view" aria-labelledby="eval-v111-title" aria-busy=\{catalogSource === 'loading'\}>/);
  assert.match(COMPONENT, /<h2 id="eval-v111-title">/);
});

test('Harbor task and profile catalogs are wired through sender-guarded main IPC and typed preload', () => {
  assert.match(MAIN, /import \{ AgentProfileStore, builtinHarborTasks, sanitizeRunLogString \} from '@open-bot\/core';/);
  assert.match(MAIN, /function registerMainWindowIpcHandler\([\s\S]*?assertTrustedMainWindowIpcSender\(event, mainWindow, expectedMainRendererUrl\(\), channel\)/);
  assert.match(MAIN, /registerMainWindowIpcHandler\('evalV111:listTasks',[\s\S]*?builtinHarborTasks\(\)\.map\(\(task\) => \(\{/);
  assert.match(MAIN, /tests: Object\.entries\(task\.meta\.testWeights\)\.map\(\(\[name, weight\]\) => \(\{ name, weight \}\)\)/);
  assert.ok(MAIN.includes("import { summarizeEvalV111ProfileCatalog } from './evalV111CatalogSummary';"));
  assert.match(MAIN, /registerMainWindowIpcHandler\('evalV111:listProfiles', \(\) =>\s*summarizeEvalV111ProfileCatalog\(\s*new AgentProfileStore\(app\.getPath\('userData'\)\)\.list\(\),\s*sanitizeRunLogString,\s*\),\s*\);/);
  assert.match(PROFILE_SUMMARY, /MAX_EVAL_V111_PROFILE_COUNT = 100/);
  assert.match(PROFILE_SUMMARY, /MAX_PROFILE_DESCRIPTION_LENGTH = 2_000/);
  assert.match(PROFILE_SUMMARY, /profile count exceeds the renderer contract/);
  assert.match(PROFILE_SUMMARY, /private profile fields cross the IPC boundary/);
  assert.match(PRELOAD, /listEvalV111Tasks: \(\) => ipcRenderer\.invoke\('evalV111:listTasks'\)/);
  assert.match(PRELOAD, /listEvalV111Profiles: \(\) => ipcRenderer\.invoke\('evalV111:listProfiles'\)/);
  assert.match(RENDERER_TYPES, /listEvalV111Tasks\(\): Promise<Array</);
  assert.match(RENDERER_TYPES, /listEvalV111Profiles\(\): Promise<Array</);
});

test('shared Canvas Electron harness uses isolated dynamic CDP and process-tree cleanup', () => {
  const canvasHarness = readFileSync(
    path.join(REPO, 'tests/canvas-view-v086c-renderer.test.mjs'),
    'utf8',
  );
  for (const marker of [
    "readDevToolsPort(cdpUserDataDir)",
    "'--remote-debugging-port=0'",
    "'--user-data-dir=' + cdpUserDataDir",
    'signalAppProcessTree',
    'childStderr',
  ]) assert.ok(canvasHarness.includes(marker), 'shared Electron harness includes ' + marker);
  assert.match(canvasHarness, /import \{ signalAppProcessTree, waitForExit, waitForProcessGroupExit \} from '\.\/process-tree\.mjs';/);
  assert.ok(canvasHarness.includes("waitForProcessGroupExit(pid, 5_000)"),
    'the Canvas harness waits for the shared process-tree helper');
  assert.ok(canvasHarness.includes("signalAppProcessTree(proc, 'SIGTERM')"));
  assert.ok(canvasHarness.includes("signalAppProcessTree(proc, 'SIGKILL')"));
  assert.equal(canvasHarness.split('async function waitForProcessGroupExit(').length - 1, 0,
    'the Canvas harness imports the shared helper instead of defining a duplicate');
});

test('ACP real-Electron workflow only runs for ACP-specific UI and acceptance paths', () => {
  const workflow = readFileSync(
    path.join(REPO, '.github/workflows/ui-acp-control-center-v1-evidence.yml'),
    'utf8',
  );
  const pullRequestPaths = workflow.slice(
    workflow.indexOf('  pull_request:'),
    workflow.indexOf('\npermissions:'),
  );
  assert.match(pullRequestPaths, /AcpControlCenterView\.tsx/);
  assert.ok(pullRequestPaths.includes('apps/desktop/src/main/main.ts'),
    'shared main-process IPC changes run the ACP integration smoke');
  assert.ok(pullRequestPaths.includes('apps/desktop/src/main/preload.ts'),
    'shared typed preload changes run the ACP integration smoke');
  assert.ok(pullRequestPaths.includes('apps/desktop/src/renderer/global.d.ts'),
    'shared renderer IPC types run the ACP integration smoke');
  assert.match(pullRequestPaths, /AcpControlCenterView\.css/);
  assert.match(pullRequestPaths, /tests\/acp-control-center-v1\.electron\.test\.mjs/);
  assert.ok(pullRequestPaths.includes('apps/desktop/src/renderer/i18n/locales/*.json'),
    'locale edits rerun ACP acceptance');
  assert.ok(pullRequestPaths.includes('.github/workflows/ui-acp-control-center-v1-evidence.yml'),
    'workflow self-path changes rerun ACP acceptance');
});

test('Harbor Eval preserves selected and focused states in forced-colors mode', () => {
  assert.match(STYLES, /@media \(forced-colors:\s*active\)/);
  assert.match(STYLES, /\.eval-v111-view \.eval-v111-item\.selected\s*\{[\s\S]*?outline:\s*2px solid Highlight/);
  assert.match(STYLES, /\.eval-v111-view button:focus-visible\s*\{[\s\S]*?outline-color:\s*Highlight/);
  assert.match(STYLES, /background:\s*Canvas/);
});

test('Harbor secondary text meets WCAG AA on Light, Dark and Paper content surfaces', () => {
  const root = readThemeBlock(THEME_CSS, ':root');
  const themes = [
    ['Light', { ...root, ...readThemeBlock(THEME_CSS, ':root[data-theme="light"]') }],
    ['Dark', { ...root, ...readThemeBlock(THEME_CSS, ':root[data-theme="dark"]') }],
    ['Paper', { ...root, ...readThemeBlock(THEME_CSS, ':root[data-theme="paper"]') }],
  ];
  const surfaces = ['--bg', '--bg-chat', '--bg-panel', '--surface-muted', '--surface-hover'];
  for (const [name, tokens] of themes) {
    const foreground = tokens['--text-dim'];
    assert.ok(foreground, name + ' defines the secondary text token');
    for (const surface of surfaces) {
      const background = tokens[surface];
      assert.ok(background, name + ' defines ' + surface);
      const ratio = contrastRatio(foreground, background);
      assert.ok(ratio >= 4.5, name + ' secondary text on ' + surface + ' must meet WCAG AA (got ' + ratio.toFixed(2) + ':1)');
    }
  }
});
