import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { redactAcpControlError, safeAcpControlError, REDACTED_ACP_CONTROL_ERROR } from '../apps/desktop/src/renderer/components/acpControlErrorRedaction.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const source = read('apps/desktop/src/renderer/components/AcpControlCenterView.tsx');
const css = read('apps/desktop/src/renderer/components/AcpControlCenterView.css');
const redaction = read('apps/desktop/src/renderer/components/acpControlErrorRedaction.ts');

test('ACP snapshot and discovery reads publish only the newest mounted response', () => {
  assert.match(source, /const snapshotLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== snapshotLoadGeneration\.current/);
  assert.match(source, /const discoveryGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== discoveryGeneration\.current/);
  assert.match(source, /mountedRef\.current && requestId === snapshotLoadGeneration\.current/);
});

test('ACP embedded snapshots follow explicit prop updates and invalidate older IPC reads', () => {
  assert.match(source, /const \[loading, setLoading\] = useState\(snapshotProp === undefined\)/);
  assert.match(source, /if \\(snapshotProp !== undefined\\) \\{[\\s\\S]*?snapshotLoadGeneration\\.current \\+= 1;[\\s\\S]*?setSnapshot\\(snapshotProp\\);[\\s\\S]*?setLoading\\(false\\);[\\s\\S]*?setError\\(null\\);[\\s\\S]*?return;\\s*\\}\\s*void load\\(\\);/);
});

test('ACP per-agent history and reports ignore stale responses and unmounted views', () => {
  assert.match(source, /historyGeneration\.current\[agentId\]/);
  assert.match(source, /reportGeneration\.current\[agentId\]/);
  assert.match(source, /mountedRef\.current = false/);
  assert.match(source, /snapshotLoadGeneration\.current \+= 1/);
});

test('ACP agent mutations and budget saves share one synchronous in-flight guard', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return false/);
  assert.match(source, /if \(!beginAction\(agentId\)\) return/);
  assert.match(source, /\[beginAction, finishAction, load, t\]/);
  assert.match(source, /disabled=\{busy !== null\}/);
});

test('ACP redaction feedback uses the active app locale in every error surface', () => {
  assert.match(redaction, /redactedMessage = REDACTED_ACP_CONTROL_ERROR/);
  assert.match(redaction, /return redactedMessage/);
  assert.equal((source.match(/safeAcpControlError\(err,/g) ?? []).length, 4);
  assert.match(source, /redactAcpControlError\(agent\.lastError, t\('acpControl\.redactedError'\)\)/);
  assert.match(source, /redactAcpControlError\(found\.error, t\('acpControl\.redactedError'\)\)/);
  assert.doesNotMatch(source, /\(err as Error\)\.message/);
  assert.equal((source.match(/t\('acpControl\.redactedError'\)/g) ?? []).length, 6, 'every visible redaction uses locale copy');

});

test('ACP errors are redacted and exposed with alert semantics', () => {
  assert.match(source, /safeAcpControlError\(err, t\('acpControl\.loadError'\), t\('acpControl\.redactedError'\)\)/);
  assert.match(source, /redactAcpControlError\(agent\.lastError, t\('acpControl\.redactedError'\)\)/);
  assert.match(source, /redactAcpControlError\(found\.error, t\('acpControl\.redactedError'\)\)/);
  assert.match(source, /role="alert" aria-live="assertive" aria-atomic="true" data-testid="acp-control-error"/);
  assert.match(redaction, /TOKEN_RE/);
  assert.match(redaction, /PRIVATE_KEY_RE/);
});

test('ACP mutations fail closed when a host action method is unavailable', () => {
  assert.ok(source.includes("const actionResult = await callOpenBot(channel, camel, ...args);"));
  assert.ok(source.includes("if (actionResult === null) throw new Error(t('acpControl.actionError'));"));
  assert.ok(source.includes("const budgetResult = await callOpenBot('acp-control:set-budget'"));
  assert.ok(source.includes("if (budgetResult === null) throw new Error(t('acpControl.actionError'));"));
});

test('ACP controls expose names, live statuses, meters and scrollable report semantics', () => {
  assert.match(source, /aria-label=\{t\('acpControl\.back'\)\}/);
  assert.match(source, /data-testid="acp-control-discover"/);
  assert.match(source, /role="status" aria-live="polite"/);
  assert.match(source, /role=\{hasMeterValue \? 'meter' : undefined\}/);
  assert.match(source, /aria-label=\{hasMeterValue \?[^\n]+: undefined\}/);
  assert.match(source, /aria-valuemin=\{hasMeterValue \? 0 : undefined\}/);
  assert.match(source, /aria-valuemax=\{hasMeterValue \? 100 : undefined\}/);
  assert.match(source, /aria-valuenow=\{hasMeterValue \?[^\n]+: undefined\}/);
  assert.match(source, /className="acp-control-table-scroll" role="region"/);
  assert.ok(source.includes('data-testid={`acp-control-report-${agent.id}`}'));
  assert.match(source, /aria-labelledby=\{/);
});


test('ACP static agent metadata does not create one live region or alert per agent', () => {
  assert.doesNotMatch(source, /status-badge[^>]*role="status"/);
  assert.doesNotMatch(source, /className="acp-control-error" role="alert"/);
  assert.match(source, /className="acp-control-discovery-summary" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /role="alert" aria-live="assertive" aria-atomic="true" data-testid="acp-control-error"/);
});

test('ACP history statuses, stop reasons and budget dimensions are localized', () => {
  assert.match(source, /turnStatusLabel\(t, turn\.status\)/);
  assert.match(source, /stopReasonLabel\(t, turn\.stopReason\)/);
  assert.match(source, /dimensionLabel\(t, d\.dimension\)/);
  assert.match(source, /budgetCapText\(t, agent\.budget\)/);
  assert.match(source, /budgetReasonLabel\(t, reason\)/);
  assert.match(source, /function formatWallMs\(t:/);
  assert.match(source, /localizeWallTimeReason\(t,/);
  for (const use of ['budget.maxWallMsPerDay', 'agent.today.wallMs', 'day.summary.wallMs', 'turn.durationMs']) {
    assert.ok(source.includes(`formatWallMs(t, ${use})`), `wall-time display receives locale translator: ${use}`);
  }
  assert.doesNotMatch(source, /reasons\.join\(['\"];/);
  assert.doesNotMatch(source, /\[turn\.status\]/);
  assert.doesNotMatch(source, /\{turn\.stopReason\}/);
  assert.doesNotMatch(source, />\s*\{d\.dimension\}/, 'dimension IDs are not rendered as visible text');

  const keys = [
    'acpControl.redactedError', 'acpControl.statusCompleted', 'acpControl.statusUnknown', 'acpControl.meterLabel',
    'acpControl.stopReasonBlocked', 'acpControl.stopReasonCancelled',
    'acpControl.stopReasonError', 'acpControl.stopReasonLabel',
    'acpControl.stopReasonNormal', 'acpControl.stopReasonOther',
    'acpControl.stopReasonTimeout', 'acpControl.dimensionCalls',
    'acpControl.dimensionCost', 'acpControl.dimensionTokens',
    'acpControl.dimensionWallTime', 'acpControl.discoveryCount',
    'acpControl.tokensPerDayShort', 'acpControl.costPerDayShort',
    'acpControl.duration.hours', 'acpControl.duration.milliseconds',
    'acpControl.duration.minutes', 'acpControl.duration.seconds',
    'acpControl.callsPerDayShort', 'acpControl.wallPerDayShort',
  ];
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of keys) assert.equal(typeof messages[key], 'string', `${locale} missing ${key}`);
  }
});

test('ACP budget meter accessible names use localized dimensions and usage text', () => {
  assert.ok(source.includes("aria-label={hasMeterValue ? t('acpControl.meterLabel', { dimension: dimensionLabel(t, d.dimension) }) : undefined}"));
  assert.doesNotMatch(source, /aria-label=\{hasMeterValue \? \x60\$\{d\.dimension\} usage\x60/);
});

test('ACP styles consume Obsidian & Signal tokens and remain usable on narrow viewports', () => {
  assert.match(css, /var\(--bg-panel\)/);
  assert.match(css, /var\(--font-display\)/);
  assert.match(css, /var\(--signal\)/);
  assert.match(css, /overflow-x:\s*auto/);
  assert.match(css, /@media \(max-width: 560px\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
});


test('ACP nested usage and report surfaces are dividers, not stacked cards', () => {
  assert.match(css, /\.acp-control-usage > span\s*\{[\s\S]*?border:\s*0/);
  assert.match(css, /\.acp-control-report,[\s\S]*?\.acp-control-discovered\s*\{[\s\S]*?border:\s*0;[\s\S]*?border-top:\s*1px solid var\(--border\)/);
  assert.match(css, /\.acp-control-table-scroll\s*\{[\s\S]*?border:\s*0/);
  assert.match(css, /outline:\s*2px solid var\(--accent\)/);
});


test('ACP budget-meter labels preserve readable contrast in Obsidian and Signal themes', () => {
  assert.match(css, /\.budget-meter-row\s*\{[\s\S]*?color:\s*var\(--text\);[\s\S]*?font-size:\s*var\(--font-sm\)/);
  assert.match(css, /\.acp-control-agent \.status-badge\s*\{[\s\S]*?color:\s*var\(--text\)/);
});

test('ACP Control Center exposes a named primary main landmark', () => {
  assert.match(source, /<main className="acp-control-view" data-testid="acp-control-view" aria-labelledby="acp-control-title"/);
  assert.match(source, /<h2 id="acp-control-title">/);
});


test('ACP currency, report dates and timestamps follow the selected app locale', () => {
  assert.match(source, /import \{ useLocale, useT \} from '\.\.\/i18n\/useT'/);
  assert.match(source, /const locale = useLocale\(\)/);
  assert.match(source, /new Intl\.NumberFormat\(locale, \{[\s\S]*?style: 'currency',[\s\S]*?currency: 'USD'/);
  assert.match(source, /minimumFractionDigits: 2/);
  assert.match(source, /maximumFractionDigits: 4/);
  assert.match(source, /costUsd\.toFixed\(4\)\.replace\(/);
  const compactUsd = (amount) => amount.toFixed(4).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
  assert.equal(compactUsd(1.48), '1.48');
  assert.equal(compactUsd(4.12), '4.12');
  assert.equal(compactUsd(0.0012), '0.0012');
  assert.match(source, /new Intl\.DateTimeFormat\(locale, \{ dateStyle: 'medium', timeStyle: 'short' \}\)/);
  assert.match(source, /formatReportDate\(locale, day\.day\)/);
  assert.doesNotMatch(source, /new Date\((?:alert|turn)\.at\)\.toLocaleString\(\)/);
});

test('ACP disabled actions keep readable theme text instead of blanket opacity', () => {
  assert.match(css, /\.acp-control-view button:disabled\s*\{[\s\S]*?opacity:\s*1/);
  assert.doesNotMatch(css, /opacity:\s*0\.52/);
  assert.match(css, /\.acp-control-view \.acp-control-actions button:disabled,[\s\S]*?color:\s*var\(--text-dim\)/);
  assert.match(css, /background:\s*var\(--surface-muted\)/);
});


function parseThemeTokens(css) {
  const blocks = [...css.matchAll(/(:root(?:[^{]*)?)\s*\{([^{}]*)\}/g)];
  const base = blocks.find((match) => match[1].trim() === ':root');
  assert.ok(base, 'base theme tokens exist');
  const read = (body) => Object.fromEntries(
    [...body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)]
      .map((match) => [match[1], match[2]]),
  );
  const baseTokens = read(base[2]);
  return blocks.map((match) => ({
    selector: match[1].trim(),
    tokens: { ...baseTokens, ...read(match[2]) },
  }));
}

function relativeLuminance(hex) {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('Trace secondary text meets WCAG AA contrast against each bundled theme surface', () => {
  const themeCss = read('apps/desktop/src/renderer/styles.css');
  const themes = parseThemeTokens(themeCss);
  assert.ok(themes.length >= 4, 'default, system-dark, manual-dark and Paper themes are inspected');
  for (const { selector, tokens } of themes) {
    const foreground = tokens['--text-dim'];
    for (const token of ['--surface-muted', '--bg-panel']) {
      const background = tokens[token];
      if (!foreground || !background) continue;
      const ratio = contrastRatio(foreground, background);
      assert.ok(ratio >= 4.5, selector + ' ' + token + ': ' + ratio.toFixed(2) + ':1 is below 4.5:1');
    }
  }
});


test('ACP redaction helper removes credential-shaped values at runtime', () => {
  const privateKey = [
    '-----BEGIN PRIVATE KEY-----',
    'fake-private-key-material',
    '-----END PRIVATE KEY-----',
  ].join('\n');
  const jwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlZmFrZQ';
  const examples = [
    'Authorization: Bearer fakeBearerToken_123456',
    'OPENAI_API_KEY=sk-fake_123456789012345',
    'GitHub token ghp_abcdefghijklmnopqrstuvwxyz123456',
    'GitHub fine-grained token github_pat_abcdefghijklmnopqrstuvwxyz123456',
    'Slack token xoxb-1234567890-abcdefghij',
    'AWS access key AKIA1234567890ABCDEF',
    'Authorization: ' + jwt,
    privateKey,
    'https://agent-user:fake-password@agent.example/private',
    'provider_secret: "fake-secret-value"',
  ];
  for (const example of examples) {
    assert.equal(redactAcpControlError(example), REDACTED_ACP_CONTROL_ERROR, example.slice(0, 80));
  }
});

test('ACP redaction also hides a truncated PEM private-key block without an END marker', () => {
  const truncatedPrivateKey = [
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    'partial-private-key-material-that-may-be-cut-off-by-a-cli-log',
  ].join('\n');
  assert.equal(redactAcpControlError(truncatedPrivateKey), REDACTED_ACP_CONTROL_ERROR);
});

test('ACP redaction retains safe diagnostics and supports localized replacement text', () => {
  const safe = 'Agent executable was not found on PATH (exit 127).';
  assert.equal(redactAcpControlError(safe), safe);
  assert.equal(redactAcpControlError('token=not-a-secret', 'Detalles sensibles ocultos.'), 'Detalles sensibles ocultos.');
  assert.equal(redactAcpControlError(null), '');
});

test('ACP unknown IPC rejection shapes use localized fallback before credential redaction', () => {
  const fallback = 'The ACP operation could not be completed.';
  const redacted = 'Sensitive details were hidden.';
  assert.equal(safeAcpControlError(new Error('ordinary CLI failure'), fallback, redacted), 'ordinary CLI failure');
  assert.equal(safeAcpControlError('ordinary string rejection', fallback, redacted), 'ordinary string rejection');
  assert.equal(safeAcpControlError(new Error('Bearer INLINE_ACP_TOKEN'), fallback, redacted), redacted);
  assert.equal(safeAcpControlError('api_key=INLINE_ACP_KEY', fallback, redacted), redacted);
  for (const value of [null, undefined, {}, { message: 'token=INLINE_UNKNOWN' }, new Error('')]) {
    assert.equal(safeAcpControlError(value, fallback, redacted), fallback);
  }
});
