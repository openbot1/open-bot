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

 
test('ADR distinguishes image/app identity from per-process tree membership on Windows and macOS', () => {
  assert.match(adr, /FWPM_CONDITION_ALE_APP_ID.{0,180}full application path/i);
  assert.match(adr, /FWPS_METADATA_FIELD_PROCESS_ID/);
  assert.match(adr, /plain user-mode dynamic filter or a Job Object alone does not enforce network access/i);
  assert.match(adr, /NEFilterFlow\.sourceProcessAuditToken/);
  assert.match(adr, /sourceAppIdentifier.{0,160}must not be treated as a unique process-tree identity/i);
  assert.match(adr, /unrecognized helper, return a drop verdict/i);
});

test('ADR requires inherited cgroup membership and explicit cgroup BPF attach-point readback', () => {
  assert.match(adr, /process forked by a member of a cgroup v2 is born into that cgroup/i);
  assert.match(adr, /cgroup v2 membership is not a network firewall by itself/i);
  for (const hook of [
    'BPF_CGROUP_INET4_CONNECT',
    'BPF_CGROUP_INET6_CONNECT',
    'BPF_CGROUP_UDP4_SENDMSG',
    'BPF_CGROUP_UDP6_SENDMSG',
  ]) {
    assert.ok(adr.includes(hook), 'ADR must identify ' + hook);
  }
  assert.match(adr, /must explicitly attach and read back the required hooks before launch/i);
});


test('ADR specifies transport-hook semantics and alternate socket-path evidence', () => {
  assert.match(adr, /ALE_AUTH_CONNECT_V4/);
  assert.match(adr, /ALE_RESOURCE_ASSIGNMENT_V4\/V6/);
  assert.match(adr, /FWP_CONDITION_FLAG_IS_RAW_ENDPOINT/);
  assert.match(adr, /IPv4-mapped IPv6/);
  assert.match(adr, /AF_PACKET/);
  assert.match(adr, /CAP_NET_RAW/);
  assert.match(adr, /BPF_CGROUP_UDP4_SENDMSG/);
  assert.match(adr, /do not describe an ALE connect filter as a per-packet inspection hook/i);
});

test('ADR requires local proxy caller authentication and per-session revocation', () => {
  assert.match(adr, /loopback bind and an exact allowed port do not authenticate the caller/i);
  assert.match(adr, /ephemeral session capability/i);
  assert.match(adr, /unauthenticated sibling process fails/i);
  assert.match(adr, /expire\/revoke on close, crash and restart/i);
});

test('ADR requires positive controls and packet-level evidence per OS', () => {
  assert.match(adr, /uncontained process reaches the controlled listener/i);
  assert.match(adr, /zero listener accepts \/ zero packets/i);
  assert.match(adr, /client timeout alone is not evidence/i);
  assert.match(adr, /namespace side and the host-side peer\/uplink/i);
  assert.match(adr, /NAT64 \/ Pref64 and network changes/i);
});


test('ADR requires a Windows WFP/Job Object crash-ordering proof', () => {
  assert.match(adr, /WFP client session ends when the client calls.*FwpmEngineClose0.*or when the client process terminates/i);
  assert.match(adr, /objects added through a dynamic session are automatically deleted/i);
  assert.match(adr, /JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE/);
  assert.match(adr, /must not rely on assumed ordering/i);
  assert.match(adr, /WFP policy teardown is allowed only after the complete browser process tree is confirmed terminated/i);
  assert.match(adr, /Win32_Process\.Create/);
  assert.match(adr, /breakaway flags also change inheritance/i);
  assert.match(adr, /while both established and new canary traffic are attempted/i);
  assert.match(adr, /UNSUPPORTED \/ fail-closed/);
});


test('ADR requires macOS provider-loss and established-flow teardown proof', () => {
  assert.match(adr, /separate the installed provider from each session grant/i);
  assert.match(adr, /both \\*\\*new flows and already-established flows\\*\\*/i);
  assert.match(adr, /Provider restart must not restore an old session grant/i);
  assert.match(adr, /Unknown or late flows remain drop-by-default/i);
  assert.match(adr, /macOS Browser support is UNSUPPORTED/i);
});

test('ADR requires Linux deny-policy retention until the cgroup and namespace are empty', () => {
  assert.match(adr, /network namespace and its nftables default-deny policy must outlive every process/i);
  assert.match(adr, /wait for the kernel's populated state to reach zero/i);
  assert.match(adr, /keep namespace-scoped nftables deny rules/i);
  assert.match(adr, /If the supervisor crashes, the remaining namespace policy must still be default-deny/i);
  assert.match(adr, /Reconciliation is deny-first/i);
  assert.match(adr, /Linux Browser support is UNSUPPORTED/i);
});

test('ADR binds proxy capability revocation to complete cross-platform teardown', () => {
  assert.match(adr, /unguessable, non-persisted session identifier/i);
  assert.match(adr, /close existing tunnels, not only the listening socket/i);
  assert.match(adr, /Keep the platform's default-deny policy effective until all browser descendants and their established network flows are gone/i);
  assert.match(adr, /Ambiguity means retain the deny boundary and refuse Browser launch/i);
});
