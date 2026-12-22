import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('packaged Electron smoke is PR-only, read-only and covers all desktop platforms', () => {
  const workflow = read('.github/workflows/packaged-electron-runtime-smoke.yml');
  assert.ok(workflow.includes('pull_request:'));
  assert.ok(workflow.includes('permissions:') && workflow.includes('contents: read'));
  assert.ok(workflow.includes('persist-credentials: false'));
  assert.ok(workflow.includes('cancel-in-progress: true'));
  for (const platform of ['Linux', 'Windows', 'macOS']) {
    assert.ok(workflow.includes('label: ' + platform), 'missing ' + platform + ' matrix entry');
  }
  for (const command of ['npm run dist:linux', 'npm run dist:win', 'npm run dist:mac']) {
    assert.ok(workflow.includes(command), 'missing platform build: ' + command);
  }
  assert.ok(workflow.includes('--publish never'));
  assert.ok(workflow.includes('verify-packaged-electron.mjs'));
  assert.ok(workflow.includes('install-linux-test-deps.sh'));
  assert.ok(!workflow.includes('workflow_dispatch'));
  assert.ok(workflow.includes('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'));
  assert.ok(workflow.includes('name: packaged-engine-ui-${{ matrix.platform }}'));
  assert.ok(workflow.includes('artifacts/packaged-ui/engine-status-${{ matrix.platform }}.png'));
  assert.ok(workflow.includes('if-no-files-found: warn'));
  assert.ok(workflow.includes('retention-days: 14'));
  assert.ok(!workflow.includes('secrets.'));
  assert.ok(!workflow.includes('GH_TOKEN'));
});

test('packaged Electron verifier checks app.asar, renderer mount, preload and cleans the process tree', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    "path.join(packaged.resourcesDir, 'app.asar')",
    "window.openBot",
    'rootMounted',
    'preloadBridge',
    '--remote-debugging-port=0',
    'signalPackagedApp',
    "execFileSync('taskkill'",
    "'/T'",
    "'/F'",
    "process.kill(-proc.pid",
    "rmSync(userDataDir, { recursive: true, force: true",
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged smoke contract: ' + fragment);
  }
});

test('packaged Electron smoke exercises Settings → Engines and checks accessible detector cards', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  assert.ok(verifier.includes("ariaLabelledBy.trim().split(' ')"), 'the aria-labelledby smoke must parse the two generated IDs without template-literal regex escapes');
  for (const fragment of [
    '[data-tab="bot-model"]',
    '[data-section="engines"]',
    '[data-testid="engine-status-list"]',
    '.engine-status-card',
    'input[type="checkbox"][aria-labelledby]',
    "card.querySelector('[role=\"status\"]')",
    'engineSurface.accessibleCards',
    'engineSurface.statusAnnouncement.present',
    'aggregate status announcement region',
    "engineSurface.statusAnnouncement.live, 'polite'",
    "engineSurface.statusAnnouncement.atomic, 'true'",
    'Accessibility.getFullAXTree',
    'engineAxCheckboxNames',
    'engineAxStatusCount',
    'every Engine checkbox must expose its computed aria-labelledby name in Chromium AX tree',
    'every Engine status badge must remain exposed as a status role in Chromium AX tree',
    'Settings → Bot & Model → Engines',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged Engines acceptance: ' + fragment);
  }
  for (const fragment of [
    'const cardDiagnostics = [];',
    'cardDiagnostics.push({',
    'cardDiagnostics,',
    'engineSurface.cardDiagnostics.length, engineSurface.cards',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing complete per-card AX diagnostics: ' + fragment);
  }
  assert.ok(
    verifier.includes('engineSurface.accessibleCards,'),
    'every detected engine card must be covered by the accessibility assertions',
  );
});

test('packaged Electron smoke measures computed engine reason contrast in light, dark and paper themes', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    'const engineReasonContrastExpression = [',
    'requestAnimationFrame(() => requestAnimationFrame(resolve))',
    "for (const theme of ['light', 'dark', 'paper'])",
    'const style = getComputedStyle(reason);',
    'const cardStyle = getComputedStyle(card);',
    'foreground: style.color',
    'background: cardStyle.backgroundColor',
    'warnToken:',
    'computed sample=',
    'engineReasonContrast[theme].minimum >= 4.5',
    "root.removeAttribute('data-theme')",
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged computed contrast acceptance: ' + fragment);
  }
});

test('packaged Electron smoke measures computed contrast for Engine muted metadata', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    '.engine-status-card__kind',
    '.engine-status-card__details p:not(.engine-status-card__reason):not(.engine-status-card__opt-in)',
    '.hint',
    'mutedMinimum',
    'mutedCount',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged Engine muted contrast acceptance: ' + fragment);
  }
});
test('packaged Electron smoke verifies keyboard focus and forced-colors focus ring on Engine checkbox', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    "dispatchKey('Tab', 'Tab', 9)",
    'String.fromCharCode(9)',
    'focusTrace',
    "active === first",
    "tabSteps: (focusables.indexOf(first)",
    "const maxTabPresses = Math.min(Math.max(1, focusPlan.focusableCount + 2), 512)",
    'checkedAfterFocus',
    'focusPlan.checkedBefore',
    "active.matches(':focus-visible')",
    'focusRing.outlineWidth >= 2',
    "name: 'forced-colors', value: 'active'",
    'forcedFocusRing.outlineWidth >= 2',
    "Emulation.setEmulatedMedia",
    'keyboard navigation must not toggle the Engine setting',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged keyboard/forced-colors acceptance: ' + fragment);
  }
});

test('packaged Engine visual evidence redacts every diagnostics node through CDP before capture', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  const enableAt = verifier.indexOf("dispatchCdpCommand('DOM.enable'");
  const documentAt = verifier.indexOf("dispatchCdpCommand('DOM.getDocument'");
  const queryAt = verifier.indexOf("dispatchCdpCommand('DOM.querySelectorAll'");
  const replaceAt = verifier.indexOf("dispatchCdpCommand('DOM.setOuterHTML'");
  const captureAt = verifier.indexOf("dispatchCdpCommand('Page.captureScreenshot'");
  assert.ok(enableAt >= 0 && documentAt > enableAt && queryAt > documentAt && replaceAt > queryAt && captureAt > replaceAt,
    'DOM must be enabled, queried, and redacted before screenshot capture');
  const captureBlock = verifier.slice(enableAt, captureAt);
  const lastRendererEvaluation = verifier.lastIndexOf('await evaluate(');
  assert.ok(lastRendererEvaluation >= 0 && lastRendererEvaluation < enableAt,
    'all renderer layout/evaluation must finish before the CDP redaction phase begins');
  for (const forbidden of ['Runtime.evaluate', 'scrollIntoView', 'getBoundingClientRect', 'requestAnimationFrame']) {
    assert.equal(captureBlock.includes(forbidden), false, 'screenshot redaction must not invoke renderer evaluation/layout: ' + forbidden);
  }
  for (const fragment of [
    "selector: '.engine-status-card__details'",
    "nodeId: documentSnapshot.root.nodeId",
    `outerHTML: '<div class="engine-status-card__details"><p class="engine-status-card__kind">Diagnostics redacted</p></div>'`,
    'diagnosticNodes.nodeIds.length, engineSurface.cards',
    'visualEvidenceCards = engineSurface.cards',
    "path.join(repo, 'artifacts', 'packaged-ui')",
    "'engine-status-' + platform + '.png'",
    "visualEvidenceCards + ' cards; diagnostic rows redacted).'",
    "Buffer.from(screenshot.data, 'base64')",
  ]) {
    assert.ok(verifier.includes(fragment), 'missing safe packaged visual evidence contract: ' + fragment);
  }
});

test('packaged Engine smoke captures and uploads a real 390px inventory with no horizontal overflow', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  const workflow = read('.github/workflows/packaged-electron-runtime-smoke.yml');
  const styles = read('apps/desktop/src/renderer/styles.css');
  for (const fragment of [
    "width: 390,",
    "height: 844,",
    "mobile: false,",
    "sidebarWidth: sidebar.clientWidth",
    "sidebarScrollWidth: sidebar.scrollWidth",
    "sidebarEmptyStates.length > 0",
    "sidebarEmptyStatesHidden",
    "sidebar-collapse-toggle",
    "narrowSidebarCollapseTriggered, true",
    "narrowSidebarCollapsed, true",
    "await sleep(150);",
    "behavior: 'instant'",
    "documentWidth: document.documentElement.scrollWidth",
    "bodyWidth: document.body.scrollWidth",
    "sectionScrollWidth: section.scrollWidth",
    "listScrollWidth: list.scrollWidth",
    "section.scrollIntoView",
    "      columns,",
    "actionButtonCount: actionButtons.length",
    "buttons.length > 0 && buttons.every",
    "mobileLayout.sidebarWidth <= 64",
    "mobileLayout.sidebarScrollWidth <= mobileLayout.sidebarWidth",
    "mobileLayout.sidebarEmptyStatesHidden, true",
    "mobileLayout.documentWidth <= 390",
    "mobileLayout.bodyWidth <= 390",
    "mobileLayout.sectionScrollWidth <= mobileLayout.sectionWidth",
    "mobileLayout.listScrollWidth <= mobileLayout.listWidth",
    "mobileLayout.columns, 1",
    "mobileLayout.actionButtonCount >= mobileLayout.cards",
    "mobileLayout.cardsFit, true",
    "mobileLayout.buttonsInsideCards, true",
    "'engine-status-mobile-' + platform + '.png'",
  ]) {
    assert.ok(verifier.includes(fragment), 'missing 390px packaged Engine acceptance: ' + fragment);
  }
  assert.ok(
    styles.includes('.sidebar.collapsed .empty { display: none; }'),
    'collapsed sidebar must hide empty-state text that cannot fit the 64px rail',
  );
  const mobileCapture = verifier.indexOf('// Capture the actual Settings → Engines surface at a narrow desktop viewport');
  const desktopCapture = verifier.indexOf('// Capture the full desktop reference last');
  const finalRendererEvaluation = verifier.lastIndexOf('await evaluate(');
  assert.ok(mobileCapture >= 0 && desktopCapture > mobileCapture,
    'the 390px renderer evaluations must run before the final full-surface desktop screenshot');
  assert.ok(finalRendererEvaluation >= mobileCapture && finalRendererEvaluation < desktopCapture,
    'no packaged renderer evaluation may run after the final desktop screenshot starts');
  assert.ok(verifier.includes("} finally {\n  if (ws)"),
    'the packaged verifier must retain its outer WebSocket/process cleanup block');
  assert.ok(verifier.includes("signalPackagedApp(child, 'SIGTERM')"),
    'the packaged verifier must terminate the Electron process tree during cleanup');
  assert.ok(
    workflow.includes('artifacts/packaged-ui/engine-status-mobile-${{ matrix.platform }}.png'),
    'the packaged workflow must upload the sanitised 390px screenshot for every OS',
  );
});


test('packaged Engine smoke detects PATH CLIs and never renders environment API-key values', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    "const packagedCliProbeDirectory = path.join(userDataDir, 'engine-cli-probe-bin')",
    "installNodeProbeAlias('devin')",
    "installNodeProbeAlias('aider')",
    "copyFileSync(process.execPath, aliasPath)",
    "symlinkSync(process.execPath, aliasPath)",
    "packagedChildEnv.PATH = [packagedCliProbeDirectory, inheritedPath]",
    "packagedChildEnv.OPENAI_API_KEY = packagedEngineProbeSecret",
    'env: packagedChildEnv',
    'engineStatusCardTestId(\'windsurf\')',
    'engineStatusCardTestId(\'aider\')',
    'packagedDevinProbePath',
    'packagedAiderProbePath',
    "builtInEngineProbeState.windsurf.badgeClass.includes('approval')",
    "builtInEngineProbeState.aider.badgeClass.includes('done')",
    "builtInEngineProbeState.secretInRenderer,\n    false,",
    'default opt-out',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged built-in Engine acceptance: ' + fragment);
  }
});

test('packaged Engine smoke exercises the real custom-CLI main/preload lifecycle without launching a provider', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  const cardStateStart = verifier.indexOf('const customCliCardState');
  const cardStateEnd = verifier.indexOf('const customCliDeadline', cardStateStart);
  assert.ok(cardStateStart >= 0 && cardStateEnd > cardStateStart);
  assert.ok(
    verifier.slice(cardStateStart, cardStateEnd).includes("ariaLabelledBy.trim().split(' ')"),
    'CDP template-literal expression must split ARIA IDREF tokens on literal spaces, not a JS-escaped regex',
  );
  assert.ok(
    verifier.includes('rmSync(userDataDir, { recursive: true, force: true'),
    'the disposable profile containing the smoke custom CLI must be removed on both pass and failure',
  );
  for (const fragment of [
    "const packagedCustomCliId = 'packaged-smoke'",
    'const packagedCustomBinaryPath = process.execPath',
    "['custom-cli-binary', ${JSON.stringify(packagedCustomBinaryPath)}]",
    "['custom-cli-status-args', '']",
    'window.openBot.redetectEngine({',
    'Packaged smoke ACP',
    'Packaged custom Engine IPC acceptance passed',
    'custom CLI card must expose Redetect, Edit and Remove actions',
    'packaged checkbox must persist the opt-out through main IPC',
    'packaged checkbox must persist the opt-in through main IPC',
    'omitting statusArgs must never claim the custom CLI is signed in',
    'custom CLI removal must require the in-app confirmation modal',
    'confirmed removal must delete the custom engine card',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged custom Engine lifecycle acceptance: ' + fragment);
  }
});
