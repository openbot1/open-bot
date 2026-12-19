import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const adr = readFileSync(new URL('../docs/BROWSER-NATIVE-EGRESS-ADR.md', import.meta.url), 'utf8');

test('Browser native egress ADR remains explicitly proposed and fail-closed', () => {
  assert.match(adr, /Status:\*\* Proposed/);
  assert.match(adr, /not an implementation, platform-compatibility claim/);
  assert.match(adr, /Browser must remain disabled\/fail-closed/);
  assert.match(adr, /No silent fallback/);
  assert.match(adr, /P0 #147 remains OPEN \/ HOLD/);
});

test('Browser native egress ADR covers each OS candidate and dual-stack denial', () => {
  for (const term of [
    'Windows Filtering Platform (WFP)',
    'parent-process lineage',
    'unrestricted executable',
    'macOS — Network Extension content filter',
    'Linux — cgroup v2 + eBPF',
    'connect4',
    'connect6',
    'sendmsg4',
    'sendmsg6',
    'IPv4-mapped IPv6',
    'sourceProcessAuditToken',
    'filterSockets',
    'cgroup_skb/egress',
    'IPv4 and IPv6 TCP and UDP',
    'zero packets',
  ]) {
    assert.ok(adr.includes(term), 'ADR is missing: ' + term);
  }
});

test('Browser native egress ADR defines proxy exception, process tree and lifecycle gates', () => {
  for (const term of [
    'exact ephemeral port',
    'entire Chromium process tree',
    'provider/helper crash',
    'forced termination',
    'upgrade/uninstall/rollback',
    'DNS rebinding',
    'HTTP, HTTPS CONNECT and WebSocket',
    'Muse or another independent security reviewer',
    'real contained Chromium child process',
  ]) {
    assert.ok(adr.includes(term), 'ADR is missing: ' + term);
  }
});
