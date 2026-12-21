import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const adr = readFileSync(new URL('../docs/adr/browser-process-egress-boundary.md', import.meta.url), 'utf8');
const guard = readFileSync(new URL('../packages/tools/src/browserProcessEgressBoundary.ts', import.meta.url), 'utf8');

test('browser process egress ADR covers desktop OS enforcement paths', () => {
  for (const term of ['Windows', 'macOS', 'Linux', 'Windows Filtering Platform', 'Network Extension', 'network namespace', 'nftables']) {
    assert.ok(adr.includes(term), 'ADR must include ' + term);
  }
  assert.ok(adr.includes('IPv4 TCP and UDP'));
  assert.ok(adr.includes('IPv6 TCP and UDP'));
  assert.ok(adr.includes('DNS and bootstrap'));
  assert.ok(adr.includes('Normal close, forced kill, provider crash and reboot cleanup') || adr.includes('normal close, forced kill, provider crash and reboot cleanup'));
});

test('browser process egress ADR requires a dedicated process identity and exact proxy exception', () => {
  assert.match(adr, /dedicated browser-runner identity/i);
  assert.match(adr, /exact loopback proxy address\/port/i);
  assert.match(adr, /every other loopback port must be denied/i);
  assert.match(adr, /unknown child identity.*launch failure/i);
  assert.match(adr, /Do not alter host-wide firewall defaults/i);
});

test('the design proposal preserves the unconditional production launch guard', () => {
  assert.match(adr, /Browser remains disabled until a native provider passes/i);
  assert.match(guard, /throw new Error\(/);
  assert.match(guard, /no verified OS-level process-tree TCP\/UDP egress boundary is installed/);
  assert.doesNotMatch(guard, /process\.env|process\.argv/);
});
