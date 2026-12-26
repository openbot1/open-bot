import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/McpMarketplaceView.tsx'),
  'utf8',
);
const SOURCE_HELPER = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/pluginSource.ts'),
  'utf8',
);
const compiledSourceHelper = ts.transpileModule(SOURCE_HELPER, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sourceHelperUrl = `data:text/javascript;base64,${Buffer.from(compiledSourceHelper).toString('base64')}`;
const { pluginSourceOf } = await import(sourceHelperUrl);
const STYLES = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/McpMarketplaceView.css'),
  'utf8',
);
const APP = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const MAIN = readFileSync(path.join(REPO, 'apps/desktop/src/main/main.ts'), 'utf8');
const PRELOAD = readFileSync(path.join(REPO, 'apps/desktop/src/main/preload.ts'), 'utf8');
const GLOBAL_TYPES = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/global.d.ts'), 'utf8');
const CI_WORKFLOW = readFileSync(path.join(REPO, '.github/workflows/ci.yml'), 'utf8');
const PACKAGED_WORKFLOW = readFileSync(path.join(REPO, '.github/workflows/packaged-electron-runtime-smoke.yml'), 'utf8');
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


test('MCP Marketplace owns a scoped presentation layer without changing existing route selectors', () => {
  assert.match(VIEW, /import '\.\/McpMarketplaceView\.css'/);
  assert.equal(
    (VIEW.match(/<main className="panel mcp-marketplace-view" data-testid="mcp-marketplace-view" aria-labelledby="mcp-marketplace-title"/g) ?? []).length,
    2,
    'both loading and loaded states expose the same named main landmark',
  );
  assert.match(STYLES, /\.mcp-marketplace-view\s*\{/);
  assert.doesNotMatch(STYLES, /(^|[\n}])\s*\.panel\s*\{/);
});

test('Marketplace identifies the selected bot by its display name instead of its internal id', () => {
  assert.match(VIEW, /botName\?: string \| null/);
  assert.match(VIEW, /botId && botName\?\.trim\(\) && <p className="hint">/);
  assert.match(VIEW, /name: botName\.trim\(\)/);
  assert.doesNotMatch(VIEW, /name: botName\?\.trim\(\) \|\| botId/,
    'the renderer never exposes an internal bot id as a display name');
  assert.match(APP, /<McpMarketplaceView botId=\{selectedBotId\} botName=\{selectedBot\?\.name \?\? null\}/);
});

test('MCP servers and plugins render in dedicated responsive catalogue grids', () => {
  assert.match(VIEW, /className="mcp-marketplace-grid" data-testid="mcp-marketplace-catalog"/);
  assert.match(VIEW, /className="mcp-marketplace-grid mcp-marketplace-plugin-grid" data-testid="mcp-marketplace-plugins"/);
  assert.match(VIEW, /className="card mcp-marketplace-card" data-testid="mcp-marketplace-card"/);
  assert.match(VIEW, /className="card mcp-marketplace-card"/);
  assert.match(STYLES, /\.mcp-marketplace-grid\s*,\s*\.mcp-marketplace-keys-grid/);
  assert.match(STYLES, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(STYLES, /@media\s*\(max-width:\s*960px\)/);
  assert.match(STYLES, /@media\s*\(max-width:\s*600px\)/);
  assert.match(STYLES, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test('plugin source parser executes git+https, HTTPS bundle and local-path classifications', () => {
  assert.match(VIEW, /import \{ pluginSourceOf \} from '\.\/pluginSource';/);
  const cases = [
    ['  git+https://github.com/openbot1/example.git  ', { kind: 'git', url: 'git+https://github.com/openbot1/example.git' }],
    ['GIT+HTTPS://github.com/openbot1/example.git', { kind: 'git', url: 'GIT+HTTPS://github.com/openbot1/example.git' }],
    ['https://github.com/openbot1/example.git', { kind: 'git', url: 'https://github.com/openbot1/example.git' }],
    ['https://github.com/openbot1/example.git/', { kind: 'git', url: 'https://github.com/openbot1/example.git/' }],
    ['https://github.com/openbot1/example.git?access=sample', { kind: 'git', url: 'https://github.com/openbot1/example.git?access=sample' }],
    ['https://github.com/openbot1/example.git#readme', { kind: 'git', url: 'https://github.com/openbot1/example.git#readme' }],
    ['https://github.com/openbot1/example.git/?access=sample#readme', { kind: 'git', url: 'https://github.com/openbot1/example.git/?access=sample#readme' }],
    ['https://example.com/plugin.zip?download=.git', { kind: 'url', url: 'https://example.com/plugin.zip?download=.git' }],
    ['https://example.com/plugin.zip', { kind: 'url', url: 'https://example.com/plugin.zip' }],
    ['http://example.com/plugin.zip', { kind: 'url', url: 'http://example.com/plugin.zip' }],
    ['  ./plugins/local-extension  ', { kind: 'local', path: './plugins/local-extension' }],
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(pluginSourceOf(input), expected, 'source classification for ' + input);
  }
});

test('Marketplace installed reads are generation-guarded across bot switches and unmount', () => {
  assert.ok(VIEW.includes('const botLoadGeneration = useRef(0);'));
  assert.ok(VIEW.includes('const mountedRef = useRef(false);'));
  assert.ok(VIEW.includes('const activeBotIdRef = useRef(botId);'));
  const ownershipStart = VIEW.indexOf('const activeBotIdRef = useRef(botId);');
  const ownershipEnd = VIEW.indexOf('/** Text shown in the args editor:', ownershipStart);
  assert.ok(ownershipStart >= 0 && ownershipEnd > ownershipStart, 'bot ownership ref declaration exists');
  assert.doesNotMatch(VIEW.slice(ownershipStart, ownershipEnd), /activeBotIdRef\.current = botId;/, 'speculative render cannot mutate the committed bot owner');
  const switchEffectStart = VIEW.indexOf('useLayoutEffect(() => {', ownershipEnd);
  const switchEffectEnd = VIEW.indexOf('}, [botId]);', switchEffectStart);
  assert.ok(switchEffectStart >= 0 && switchEffectEnd > switchEffectStart, 'bot switch layout effect exists');
  assert.match(VIEW.slice(switchEffectStart, switchEffectEnd), /activeBotIdRef\.current = botId;/, 'committed bot owner updates in layout phase before paint');
  assert.ok(VIEW.includes('const requestId = ++botLoadGeneration.current;'));
  assert.ok(VIEW.includes('mountedRef.current &&'));
  assert.ok(VIEW.includes('activeBotIdRef.current === id'));
  assert.ok(VIEW.includes('botLoadGeneration.current === requestId'));
  assert.ok(VIEW.includes('if (!isCurrent()) return;'));
  assert.ok(VIEW.includes('setServers(available);'));
  assert.ok(VIEW.includes('setInstalled(installedList);'));
  assert.ok(VIEW.includes('if (isCurrent()) setUpdates('));
  assert.ok(VIEW.includes('if (isCurrent()) setError('));
  assert.ok(VIEW.includes('if (isCurrent()) setLoading(false)'));
  assert.ok(VIEW.includes('mountedRef.current = false;'));
  assert.ok(VIEW.includes('useLayoutEffect(() => {'));
  assert.ok(VIEW.includes('setInstalled([]);'));
  assert.ok(VIEW.includes('setUpdates({});'));
  assert.ok(VIEW.includes('setLoading(Boolean(botId));'), 'new bot loading state is visible before paint');
});

test('Marketplace plugin catalogue and trusted-key reads ignore stale responses and unmount', () => {
  assert.ok(VIEW.includes('const pluginLoadGeneration = useRef(0);'));
  assert.ok(VIEW.includes('const trustedKeysLoadGeneration = useRef(0);'));
  assert.ok(VIEW.includes('pluginLoadGeneration.current += 1;'));
  assert.ok(VIEW.includes('trustedKeysLoadGeneration.current += 1;'));

  const pluginStart = VIEW.indexOf('const loadPlugins = async () => {');
  const pluginEnd = VIEW.indexOf('\n  };', pluginStart);
  assert.ok(pluginStart >= 0 && pluginEnd > pluginStart, 'plugin loader exists');
  const pluginLoader = VIEW.slice(pluginStart, pluginEnd);
  assert.match(pluginLoader, /const requestId = \+\+pluginLoadGeneration\.current;/);
  assert.match(pluginLoader, /mountedRef\.current && pluginLoadGeneration\.current === requestId/);
  assert.match(pluginLoader, /if \(!isCurrent\(\)\) return;/);
  assert.match(pluginLoader, /setPlugins\(list\)/);
  assert.match(pluginLoader, /loadDowngradeInfos\(list, isCurrent\)/);
  assert.match(pluginLoader, /if \(isCurrent\(\)\) setError\(/);

  const keyStart = VIEW.indexOf('const loadTrustedKeys = async () => {');
  const keyEnd = VIEW.indexOf('\n  };', keyStart);
  assert.ok(keyStart >= 0 && keyEnd > keyStart, 'trusted-key loader exists');
  const keyLoader = VIEW.slice(keyStart, keyEnd);
  assert.match(keyLoader, /const requestId = \+\+trustedKeysLoadGeneration\.current;/);
  assert.match(keyLoader, /mountedRef\.current && trustedKeysLoadGeneration\.current === requestId/);
  assert.match(keyLoader, /if \(isCurrent\(\)\) setTrustedKeys\(keys\)/);
  assert.match(keyLoader, /if \(isCurrent\(\)\) setTrustedKeysLoading\(false\)/);

  const downgradeStart = VIEW.indexOf('const loadDowngradeInfos = async (');
  const downgradeEnd = VIEW.indexOf('\n  };', downgradeStart);
  assert.ok(downgradeStart >= 0 && downgradeEnd > downgradeStart, 'downgrade loader exists');
  const downgradeLoader = VIEW.slice(downgradeStart, downgradeEnd);
  assert.match(downgradeLoader, /if \(!isCurrent\(\)\) return;/);
});

test('Marketplace remote catalog and per-server tool probes ignore stale responses and unmount', () => {
  assert.ok(VIEW.includes('const remoteCatalogGeneration = useRef(0);'));
  assert.ok(VIEW.includes('const toolsRequestGeneration = useRef<Record<string, number>>({});'));
  assert.ok(VIEW.includes('remoteCatalogGeneration.current += 1;'));
  assert.ok(VIEW.includes('toolsRequestGeneration.current[serverId] += 1;'));
  const toolsStart = VIEW.indexOf('const toggleTools = async (server: McpMarketplaceServerLike) => {');
  const toolsEnd = VIEW.indexOf('\n  };', toolsStart);
  assert.ok(toolsStart >= 0 && toolsEnd > toolsStart, 'per-server tool probe exists');
  const toolsLoader = VIEW.slice(toolsStart, toolsEnd);
  assert.match(toolsLoader, /toolsRequestGeneration\.current\[server\.id\] = requestId/);
  assert.match(toolsLoader, /mountedRef\.current && toolsRequestGeneration\.current\[server\.id\] === requestId/);
  assert.match(toolsLoader, /if \(isCurrent\(\)\) setToolsById/);
  assert.match(toolsLoader, /setToolsLoadingId\(\(current\) => \(current === server\.id \? null : current\)\)/);
  const remoteStart = VIEW.indexOf('const loadRemoteCatalog = async () => {');
  const remoteEnd = VIEW.indexOf('\n  };', remoteStart);
  assert.ok(remoteStart >= 0 && remoteEnd > remoteStart, 'remote catalog loader exists');
  const remoteLoader = VIEW.slice(remoteStart, remoteEnd);
  assert.match(remoteLoader, /const requestId = \+\+remoteCatalogGeneration\.current/);
  assert.match(remoteLoader, /mountedRef\.current && remoteCatalogGeneration\.current === requestId/);
  assert.match(remoteLoader, /if \(!isCurrent\(\)\) return/);
  assert.match(remoteLoader, /if \(isCurrent\(\)\) setError/);
  assert.match(remoteLoader, /if \(isCurrent\(\)\) setRemoteLoading\(false\)/);
});

test('Marketplace MCP mutations remain scoped to the bot that initiated them', () => {
  for (const handler of ['doInstall', 'doUpdate', 'doUninstall']) {
    const start = VIEW.indexOf('const ' + handler + ' = async');
    assert.ok(start >= 0, handler + ' handler exists');
    const end = VIEW.indexOf('  };', start);
    const body = VIEW.slice(start, end);
    assert.ok(body.includes('const targetBotId = botId;'), handler + ' snapshots the target bot');
    assert.ok(body.includes('activeBotIdRef.current === targetBotId'), handler + ' rejects a stale confirmation');
    assert.ok(body.includes('const isCurrentBot = () =>'), handler + ' guards late UI updates');
    assert.ok(body.includes('if (isCurrentBot()) setError('), handler + ' guards late error updates');
    assert.ok(body.includes('releaseBusyAction();'), handler + ' releases only its own server lock');
  }
});

test('plugin and trusted-key mutations suppress renderer state writes after unmount', () => {
  const handlers = [
    ['const preparePlugin = async () => {', 'preparePlugin'],
    ['const doInstallPlugin = async (prepared: PreparedPluginLike) => {', 'doInstallPlugin'],
    ['const doUpdatePlugin = async (plugin: PluginMarketplaceViewLike) => {', 'doUpdatePlugin'],
    ['const doUninstallPlugin = async (plugin: PluginMarketplaceViewLike) => {', 'doUninstallPlugin'],
    ['const doDowngrade = async (plugin: PluginMarketplaceViewLike) => {', 'doDowngrade'],
    ['const doAddTrustedKey = async () => {', 'doAddTrustedKey'],
    ['const doRemoveTrustedKey = async (key: TrustedMarketplaceKeyLike) => {', 'doRemoveTrustedKey'],
  ];

  for (const [signature, label] of handlers) {
    const start = VIEW.indexOf(signature);
    const end = VIEW.indexOf('\n  };', start);
    assert.ok(start >= 0 && end > start, label + ' handler exists');
    const body = VIEW.slice(start, end);
    assert.match(body, /await window\.openBot\./, label + ' calls the main-process operation');
    if (label === 'preparePlugin') {
      assert.match(
        body,
        /if \(!mountedRef\.current \|\| pluginPrepareGeneration\.current !== requestId\) \{[\s\S]*discardStagedPlugin\(prepared\.stagingId\);\s*return;/,
        'late or stale prepare results discard their staging directory before returning',
      );
    } else {
      assert.match(body, /if \(!mountedRef\.current\) return;/, label + ' ignores late success after unmount');
    }
    assert.match(body, /catch \(e\) \{[\s\S]*if \(mountedRef\.current\)/, label + ' suppresses late error UI writes');
    const finallyBody = body.slice(body.indexOf('finally {'));
    if (['doInstallPlugin', 'doUpdatePlugin', 'doUninstallPlugin', 'doDowngrade', 'doRemoveTrustedKey'].includes(label)) {
      assert.ok(finallyBody.includes('releaseBusyAction();'), label + ' releases only its own resource lock');
    } else {
      assert.match(finallyBody, /finally \{\s*if \(mountedRef\.current\)/, label + ' suppresses late busy-state cleanup');
    }
  }
});

test('Marketplace mutation locks are independent per bot, server, plugin and trusted key', () => {
  assert.ok(VIEW.includes('const busyActionKeysRef = useRef<Set<string>>(new Set());'));
  assert.ok(VIEW.includes('if (busyActionKeysRef.current.has(key)) return null;'));
  assert.ok(VIEW.includes('busyActionKeysRef.current.add(key);'));
  assert.ok(VIEW.includes('busyActionKeysRef.current.delete(key)'));
  assert.ok(VIEW.includes('const isBusyAction = (key: string) => busyActions.has(key);'));
  assert.ok(VIEW.includes('mcp-server:${targetBotId}:${serverId}'));
  assert.ok(VIEW.includes('const pluginMutationKey = (pluginId: string) => `plugin-mutation:${pluginId}`;'));
  for (const signature of [
    'const doInstallPlugin = async (prepared: PreparedPluginLike) => {',
    'const doUpdatePlugin = async (plugin: PluginMarketplaceViewLike) => {',
    'const doUninstallPlugin = async (plugin: PluginMarketplaceViewLike) => {',
    'const doDowngrade = async (plugin: PluginMarketplaceViewLike) => {',
  ]) {
    const start = VIEW.indexOf(signature);
    const end = VIEW.indexOf(String.fromCharCode(10) + '  };', start);
    assert.ok(start >= 0 && end > start, signature + ' handler boundary is valid');
    const handler = VIEW.slice(start, end);
    const id = signature.includes('prepared') ? 'prepared.id' : 'plugin.id';
    assert.ok(handler.includes('beginBusyAction(pluginMutationKey(' + id + '))'),
      signature + ' shares the same per-plugin mutation lock');
    assert.ok(handler.includes('releaseBusyAction();'), signature + ' releases its per-plugin lock');
  }
  const rowMutationDisabled = 'disabled={pluginBusy || isBusyAction(pluginMutationKey(plugin.id))}';
  assert.equal(VIEW.split(rowMutationDisabled).length - 1, 3,
    'plugin update, downgrade and uninstall controls all use the same per-plugin lock');
  assert.ok(VIEW.includes('disabled={pluginBusy || isBusyAction(pluginMutationKey(preparedPlugin.id))}'),
    'staged plugin install shares the plugin id lock too');
  assert.ok(VIEW.includes('trusted-key-remove:${key.keyId}'));
  assert.doesNotMatch(VIEW, /setBusyId\(|setDowngradeBusyId\(|setRemoveKeyBusyId\(|\bbusyId\b|\bdowngradeBusyId\b|\bremoveKeyBusyId\b/);
});

test('discarding a prepared plugin releases its exact main-process staging entry', () => {
  const start = MAIN.indexOf("'plugin-marketplace:discard-prepared'");
  const end = MAIN.indexOf("registerMainWindowIpcHandler(\n    'plugin-marketplace:install'", start);
  assert.ok(start >= 0 && end > start, 'discard IPC handler is registered before install');
  const handlerStart = MAIN.lastIndexOf('registerMainWindowIpcHandler(', start);
  const handler = MAIN.slice(handlerStart, end);
  assert.match(handler, /requireString\(payload\?\.stagingId, 'stagingId'\)/);
  assert.match(handler, /const prepared = pluginInstallStaging\.get\(stagingId\)/);
  assert.match(handler, /if \(!prepared\) return false/);
  assert.ok(
    handler.indexOf('pluginInstallStaging.delete(stagingId)') < handler.indexOf('discardPreparedPlugin(prepared)'),
    'the staging token is consumed before its temp directory is discarded',
  );
  assert.match(PRELOAD, /discardPreparedPluginInstall: \(stagingId\)\s*=>\s*ipcRenderer\.invoke\('plugin-marketplace:discard-prepared', \{ stagingId \}\)/);
  assert.match(GLOBAL_TYPES, /discardPreparedPluginInstall\(stagingId: string\): Promise<boolean>/);
});

test('plugin candidate source changes, cancellation and stale prepare responses release staged artifacts', () => {
  assert.match(VIEW, /const pluginPrepareGeneration = useRef\(0\)/);
  assert.match(VIEW, /const preparedPluginRef = useRef<PreparedPluginLike \| null>\(null\)/);
  assert.match(VIEW, /window\.openBot\.discardPreparedPluginInstall\(stagingId\)/);
  assert.match(VIEW, /const clearPreparedPluginCandidate = \(\) => \{[\s\S]*?pluginPrepareGeneration\.current \+= 1;[\s\S]*?if \(previous\) discardStagedPlugin\(previous\.stagingId\)/);

  const prepareStart = VIEW.indexOf('const preparePlugin = async () => {');
  const prepareEnd = VIEW.indexOf('\n  };', prepareStart);
  assert.ok(prepareStart >= 0 && prepareEnd > prepareStart, 'prepare handler exists');
  const prepareHandler = VIEW.slice(prepareStart, prepareEnd);
  assert.match(prepareHandler, /const requestId = \+\+pluginPrepareGeneration\.current/);
  assert.match(prepareHandler, /pluginPrepareGeneration\.current !== requestId/);
  assert.match(prepareHandler, /discardStagedPlugin\(prepared\.stagingId\)/);
  assert.match(prepareHandler, /setPreparedPluginCandidate\(prepared\)/);

  const inputStart = VIEW.indexOf('data-testid="plugin-marketplace-source"');
  const inputEnd = VIEW.indexOf('/>', inputStart);
  const sourceInput = VIEW.slice(inputStart, inputEnd);
  assert.match(sourceInput, /clearPreparedPluginCandidate\(\)/);
  assert.match(sourceInput, /disabled=\{pluginBusy\}/);

  const cancelStart = VIEW.indexOf('t(\'plugin.cancel\')');
  const cancelButtonStart = VIEW.lastIndexOf('<button', cancelStart);
  const cancelButton = VIEW.slice(cancelButtonStart, cancelStart);
  assert.match(cancelButton, /disabled=\{pluginBusy\}/);
  assert.match(cancelButton, /onClick=\{clearPreparedPluginCandidate\}/);

  const unmountStart = VIEW.indexOf('mountedRef.current = false;');
  const unmountEnd = VIEW.indexOf('botLoadGeneration.current += 1;', unmountStart);
  assert.ok(unmountStart >= 0 && unmountEnd > unmountStart);
  assert.match(VIEW.slice(unmountStart, unmountEnd), /pluginPrepareGeneration\.current \+= 1/);
  assert.match(VIEW.slice(unmountStart, unmountEnd), /discardStagedPlugin\(stagedPlugin\.stagingId\)/);

  const installStart = VIEW.indexOf('const doInstallPlugin = async (prepared: PreparedPluginLike) => {');
  const installEnd = VIEW.indexOf('\n  };', installStart);
  const installHandler = VIEW.slice(installStart, installEnd);
  assert.match(installHandler, /finally \{[\s\S]*?discardStagedPlugin\(prepared\.stagingId\)/);
});

test('plugin update releases prepared staging when approval fails before update IPC', () => {
  const start = VIEW.indexOf('const doUpdatePlugin = async (plugin: PluginMarketplaceViewLike) => {');
  const end = VIEW.indexOf('\n  };', start);
  assert.ok(start >= 0 && end > start, 'update handler boundary is valid');
  const handler = VIEW.slice(start, end);
  assert.match(handler, /let prepared: PreparedPluginLike \| null = null/);
  assert.match(handler, /prepared = await window\.openBot\.preparePluginInstall\(plugin\.source\)/);
  assert.match(handler, /finally \{[\s\S]*?if \(prepared\) discardStagedPlugin\(prepared\.stagingId\)/);
});

test('Marketplace route title follows actual renderer viewport rather than CSS vw alone', () => {
  assert.match(VIEW, /const \[compactViewport, setCompactViewport\] = useState\(\(\) => window\.innerWidth <= 600\)/);
  assert.match(VIEW, /window\.addEventListener\('resize', updateViewport\)/);
  assert.match(VIEW, /window\.visualViewport\?\.addEventListener\('resize', updateViewport\)/);
  assert.equal((VIEW.match(/fontSize: compactViewport \? '17px'/g) ?? []).length, 2);
  assert.match(STYLES, /font-size: clamp\(20px, 2vw, 28px\)/);
});

test('catalog cards contain long commands, URLs and controls without widening the route', () => {
  assert.match(STYLES, /\.mcp-marketplace-card\s*\{[\s\S]*?min-width:\s*0/);
  assert.match(STYLES, /overflow-wrap:\s*anywhere/);
  assert.match(STYLES, /word-break:\s*break-word/);
  assert.match(STYLES, /\.mcp-marketplace-card__args textarea\s*\{[\s\S]*?max-width:\s*100%/);
  assert.match(STYLES, /\.mcp-marketplace-card__actions\s*\{[\s\S]*?flex-wrap:\s*wrap/);
  assert.match(STYLES, /\.mcp-marketplace-view input,[\s\S]*?min-width:\s*0/);
  assert.match(STYLES, /\.mcp-marketplace-view > \.row\s*\{[\s\S]*?flex-wrap:\s*wrap[\s\S]*?max-width:\s*100%/);
  assert.match(STYLES, /\.mcp-marketplace-view h2,[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(STYLES, /\.mcp-marketplace-view button\s*\{[\s\S]*?white-space:\s*normal/);
  assert.match(STYLES, /\.mcp-marketplace-view > \.mcp-marketplace-title\s*\{[\s\S]*?overflow-wrap:\s*normal[\s\S]*?word-break:\s*normal/);
  assert.ok(STYLES.includes('.mcp-marketplace-tabs [role="tab"] {\n  white-space: nowrap;'), "tab labels stay unbroken");
  assert.match(STYLES, /\.mcp-marketplace-tabs\s*\{[\s\S]*?overflow-x:\s*auto/);
});

test('Marketplace keyboard focus outline exceeds 3:1 against Light, Dark and Paper surfaces', () => {
  const light = readThemeBlock(THEME_CSS, ':root[data-theme="light"]');
  const themes = [
    ['Light', light],
    ['Dark', { ...light, ...readThemeBlock(THEME_CSS, ':root[data-theme="dark"]') }],
    ['Paper', { ...light, ...readThemeBlock(THEME_CSS, ':root[data-theme="paper"]') }],
  ];
  assert.match(STYLES, /outline:\s*2px solid var\(--text\)/);
  const surfaces = ['--bg', '--bg-panel', '--bg-chat', '--surface-muted', '--surface-hover', '--surface-active'];
  for (const [name, tokens] of themes) {
    for (const surface of surfaces) {
      assert.ok(tokens[surface], name + ' has ' + surface);
      const ratio = contrastRatio(tokens['--text'], tokens[surface]);
      assert.ok(ratio >= 3, name + ' focus outline against ' + surface + ' must be >= 3:1 (got ' + ratio.toFixed(2) + ':1)');
    }
  }
});

test('Marketplace tabs implement roving focus, APG keyboard navigation and linked tabpanels', () => {
  assert.match(VIEW, /role="tablist"/);
  for (const tab of ['mcp', 'plugins']) {
    assert.ok(VIEW.includes(`id="mcp-marketplace-tab-${tab}"`));
    assert.ok(VIEW.includes(`aria-controls="mcp-marketplace-panel-${tab}"`));
    assert.ok(VIEW.includes(`aria-labelledby="mcp-marketplace-tab-${tab}"`));
  }
  assert.match(VIEW, /aria-selected=\{tab === 'mcp'\}/);
  assert.match(VIEW, /aria-selected=\{tab === 'plugins'\}/);
  assert.match(VIEW, /tabIndex=\{tab === 'mcp' \? 0 : -1\}/);
  assert.match(VIEW, /tabIndex=\{tab === 'plugins' \? 0 : -1\}/);
  assert.match(VIEW, /onKeyDown=\{handleMarketplaceTabKeyDown\}/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(VIEW.includes(`case '${key}':`), `${key} key is handled by the tablist`);
  }
  assert.equal((VIEW.match(/role="tabpanel"/g) ?? []).length, 2);
  assert.match(VIEW, /hidden=\{tab !== 'mcp'\}/);
  assert.match(VIEW, /hidden=\{tab !== 'plugins'\}/);
  assert.match(STYLES, /\.mcp-marketplace-tabpanel\[hidden\]\s*\{\s*display:\s*none !important/);
  assert.match(STYLES, /\.mcp-marketplace-tabpanel:focus-visible/);
  assert.match(VIEW, /aria-pressed=\{selectedTag === tag\}/);
  assert.match(STYLES, /\[role="tab"\]:focus-visible/);
  assert.match(STYLES, /\.mcp-marketplace-filter-row button:focus-visible/);
  assert.match(STYLES, /button\[aria-pressed="true"\]/);
  assert.match(STYLES, /outline:\s*2px solid var\(--text\)/);
  assert.match(STYLES, /box-shadow:\s*0 0 0 1px var\(--signal\)/);
  assert.doesNotMatch(STYLES, /outline:\s*2px solid var\(--focus-ring\)/,
    'focus uses readable ink over a Signal accent rather than the low-contrast token');
});

test('CI cancellation groups isolate exact PR head from late retries of older SHAs', () => {
  assert.ok(CI_WORKFLOW.includes('github.event.pull_request.head.sha || github.sha'));
  assert.match(CI_WORKFLOW, /group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}-\$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/);
  assert.ok(PACKAGED_WORKFLOW.includes('github.event.pull_request.head.sha'));
  assert.match(PACKAGED_WORKFLOW, /group: packaged-electron-runtime-smoke-\$\{\{ github\.ref \}\}-\$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
});

test('real-Electron Marketplace smoke uses an isolated Chromium-assigned CDP endpoint', () => {
  const smoke = readFileSync(
    path.join(REPO, 'tests/mcp-marketplace-view-v067a-smoke.test.mjs'),
    'utf8',
  );
  assert.ok(smoke.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(smoke.includes("'--remote-debugging-port=0'"));
  assert.ok(smoke.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(smoke.includes("const cdpUserDataDir = path.join(xdgDir, 'electron-cdp-profile')"));
  assert.ok(smoke.includes("'@open-bot/desktop'"), 'the XDG app-data registry path is still seeded');
  assert.ok(smoke.includes("for (const appDir of ['', '@open-bot/desktop', 'open-bot'])"), 'the isolated Chromium profile is seeded for both packaged and dev app-data layouts');
  assert.ok(smoke.includes("path.join(cdpUserDataDir, appDir, 'marketplace')"));
  assert.ok(smoke.includes("fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true })"), 'stale dynamic CDP port files are removed before launch');
  assert.ok(smoke.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(smoke.includes('childStderr'));
  assert.ok(smoke.includes('signalAppProcessTree'));
  assert.ok(smoke.includes('async function waitFor(expression, timeoutMs, label)'));
  assert.equal(smoke.includes('CDP_PORT'), false);
  assert.equal(smoke.includes('process.pid % 300'), false);
});

test('catalog surfaces respect reduced motion and high-contrast system colors', () => {
  assert.match(STYLES, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(STYLES, /border:\s*1px solid CanvasText/);
  assert.match(STYLES, /outline:\s*2px solid Highlight/);
  assert.doesNotMatch(STYLES, /#[0-9a-fA-F]{3,8}\b/);
});

test('phone viewport collapses the Workbench sidebar without overriding a manual choice', () => {
  assert.match(APP, /const sidebarCollapsePreferenceRef = useRef<boolean \| null>\(null\)/);
  assert.match(APP, /window\.addEventListener\('resize', syncResponsiveSidebar\)/);
  assert.match(APP, /window\.visualViewport\?\.addEventListener\('resize', syncResponsiveSidebar\)/);
  assert.match(APP, /if \(sidebarCollapsePreferenceRef\.current !== null\) return/);
  assert.match(APP, /setSidebarCollapsed\(window\.innerWidth < 760\)/);
  assert.match(APP, /sidebarCollapsePreferenceRef\.current = next/);
});

test('Marketplace tab controls cannot flex-shrink below their accessible hit-target height', () => {
  assert.match(STYLES, /\.mcp-marketplace-tabs\s*\{[\s\S]*?flex:\s*0 0 auto/);
  assert.match(STYLES, /\.mcp-marketplace-tabs\s*\{[\s\S]*?min-height:\s*46px/);
  assert.match(STYLES, /\.mcp-marketplace-tabs \[role="tab"\]\s*\{[\s\S]*?min-height:\s*36px/);
});


test('Marketplace visual evidence filters out local probe fixtures and records only official reference cards', () => {
  const smoke = readFileSync(
    path.join(REPO, 'tests/mcp-marketplace-view-v067a-smoke.test.mjs'),
    'utf8',
  );
  assert.match(smoke, /tags: \['web', 'search', 'official'\]/);
  assert.match(smoke, /clickButtonByText\('official'\)/);
  assert.match(smoke, /serverCardCount, 2/);
  assert.match(smoke, /serverCardNames, \['Memory', 'Brave Search'\]/);
  assert.match(smoke, /fixtureExcludedFromEvidence/);
  assert.match(smoke, /Fake Tools/);
});
