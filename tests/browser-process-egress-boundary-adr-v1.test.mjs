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
  assert.match(adr, /both \*\*new flows and already-established flows\*\*/i);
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

test('ADR defines race-free Windows child enrollment with an inherited AppContainer identity', () => {
  assert.match(adr, /unique AppContainer profile\/SID for each browser session/i);
  assert.match(adr, /FWPM_CONDITION_ALE_PACKAGE_ID/);
  assert.match(adr, /child the parent's token, including AppContainer information/i);
  assert.match(adr, /do not replace AppContainer with an asynchronous PID watcher/i);
  assert.match(adr, /newly spawned child before any user-mode observer could register it/i);
});


test('ADR treats AppContainer loopback isolation as separate from WFP and rejects debug exemptions', () => {
  assert.ok(adr.includes('AppContainer loopback is a separate policy gate'));
  assert.match(adr, /AppContainer loopback is blocked by default/i);
  assert.match(adr, /WFP ALE permit.*does not override AppContainer's own loopback isolation/i);
  assert.match(adr, /Do not use.*CheckNetIsolation\.exe LoopbackExempt.*NetworkIsolationSetAppContainerConfig.*production/i);
  assert.match(adr, /LoopbackAccessRules.*TCP-only/i);
  assert.match(adr, /clean supported Windows installation/i);
  assert.ok(adr.includes('mark Windows Browser **UNSUPPORTED / fail-closed**'));
});

test('ADR defines synchronous macOS exec authorization and rejects fork-only gaps', () => {
  assert.match(adr, /ES_EVENT_TYPE_AUTH_EXEC/);
  assert.match(adr, /message\.event\.exec\.target/);
  assert.match(adr, /es_respond_auth_result/);
  assert.match(adr, /before the message deadline/i);
  assert.match(adr, /forked child that can execute code and open a socket without a subsequent exec/i);
  assert.match(adr, /NOTIFY_FORK observer.*not a substitute for a synchronous deny gate/i);
  assert.match(adr, /sourceProcessAuditToken/);
});

test('ADR requires Linux network namespace isolation before the first browser process', () => {
  assert.match(adr, /create the dedicated network namespace, private veth and namespace-scoped nftables deny policy before starting the browser-runner/i);
  assert.match(adr, /cannot use \x60setns\x60 or create a less-restricted network namespace/i);
  assert.match(adr, /fork, clone, exec, helper relaunch, crash handler and attempted namespace escape/i);
  assert.match(adr, /cgroup v2 for lifecycle accounting and teardown readback, not as a substitute for the network filter/i);
});

test('ADR requires earliest-instruction child race tests and keeps unknown identities denied', () => {
  assert.match(adr, /newly spawned Chromium child and grandchild attempt direct connections at their earliest possible instruction/i);
  assert.match(adr, /before any user-space watcher can observe\/enroll them/i);
  assert.match(adr, /Unknown identity, token\/SID mismatch, missing audit token, stale session, PID reuse/i);
  assert.match(adr, /same-target positive-control process outside the boundary reaches each controlled IPv4\/IPv6 TCP\/UDP canary/i);
  assert.match(adr, /every platform remains \*\*UNSUPPORTED \/ fail-closed\*\*/i);
});
test('ADR distinguishes new ALE authorization from established-flow reauthorization and teardown', () => {
  assert.match(adr, /WFP ALE is stateful/i);
  assert.match(adr, /Once an ALE flow is permitted, traffic belonging to that flow remains permitted automatically/i);
  assert.match(adr, /policy change causes the flow to be reauthorized/i);
  assert.match(adr, /when the \*\*next packet\*\* traverses an affected ALE flow/i);
  assert.match(adr, /a successful filter transaction or a new-connection denial test is not proof/i);
  assert.match(adr, /already-established TCP socket or UDP flow/i);
  assert.match(adr, /zero additional packets\/bytes\/datagrams/i);
  assert.match(adr, /actual socket\/flow termination/i);
  assert.match(adr, /ALE Stateful Filtering/);
  assert.match(adr, /ALE Reauthorization/);
});

