# ADR: OS-enforced egress boundary for Chromium process trees

- Status: PROPOSED — independent security review required
- Date: 2026-12-16
- Related: #134, #136, #137, #147
- Scope: Browser automation on Windows, macOS and Linux
- Security disposition: Browser remains disabled until a native provider passes this ADR and issue #147 acceptance.

## 1. Decision summary

Adopt a dedicated browser-runner identity plus a per-run OS network boundary. The browser-runner is a separate executable/app identity from the Electron main process. It may launch Chromium only after the OS provider installs and reads back a deny-by-default policy for that identity and its complete descendant process tree.

The policy permits one narrowly scoped browser-to-proxy connection and denies all other outbound IPv4/IPv6 TCP/UDP. The proxy remains outside the browser boundary, performs bounded DNS validation and IP pinning, and is the only process allowed to create upstream sockets for browser traffic.

Proposed platform primitives:

| OS | Candidate enforcement | Exact exception | Permission / packaging condition |
|---|---|---|---|
| Windows | Windows Filtering Platform (WFP) dynamic filters at outbound ALE authorization layers | Exact loopback proxy address/port; all other TCP/UDP and IPv4/IPv6 denied for every browser-runner/helper identity | Validate minimum WFP rights. If elevation or a broker is required, disclose it and obtain explicit consent. No machine-wide rule. |
| macOS | Network Extension content-filter provider (NEFilterDataProvider) | Only the active proxy flow for the signed browser-runner and helper identities | Requires the proper entitlement, signed/notarized provider and OS approval. Prove Developer ID distribution before claiming support. |
| Linux | Per-run network namespace with namespace-scoped nftables; cgroup v2 for process lifecycle/accounting | Browser namespace reaches only a private host-side proxy endpoint on a dedicated veth | Requires supported user/network namespaces or a separately reviewed narrow helper. No host-global firewall modification. |

These are candidate implementation paths, not claims that providers exist or work in this repository. Each platform must first pass a native spike proving every Chromium child is classified before it can send traffic. If packaging or permissions prevent that proof, Browser is unsupported and remains disabled on that platform.

An HTTP proxy, Chromium flags, disabled WebRTC APIs, Playwright settings, or a list of known PIDs are not an OS boundary.

## 2. Trust boundary and process inventory

The boundary contains the browser-runner and every process it creates or delegates to:

- Chromium browser/root process;
- renderer processes;
- network-service process;
- GPU, utility, audio and other sandbox/helper processes;
- crash-reporting and crash-handler helpers capable of opening sockets;
- relaunch, restart, recovery or replacement processes for the browser session.

The process manifest records executable path, signing identity/app identifier, parent PID, process type and boundary membership for every observed descendant. The exact list is packaging-specific. Do not assume every child uses the same executable identity.

The Electron main process, core coordinator, local browser proxy and unrelated application services are outside the browser boundary. A broad rule matching the main Electron executable must not accidentally block or authorize the main process. A dedicated browser-runner identity is therefore a prerequisite.

The browser cannot request an alternate launcher, detach a child, use a breakaway path, change namespace, replace the proxy endpoint, or trigger a renderer-controlled bypass. Every process-creation path preserves containment. An unknown child identity or an uncontained descendant causes launch failure.

## 3. Network policy, proxy exception and DNS

### Default deny

For the complete browser tree, deny outbound IPv4 TCP and UDP and IPv6 TCP and UDP except for the exact proxy flow. This includes direct DNS, DNS-over-TLS, direct DNS-over-HTTPS, QUIC, STUN/TURN, WebRTC, arbitrary loopback/LAN, link-local, multicast, metadata and public Internet sockets.

Do not rely on a finite list of private CIDRs. The policy is deny-by-default with one exact proxy exception. It covers both IP families and both transport protocols.

### Proxy exception

Reserve the proxy endpoint before launch and bind the exception to its exact address, port, protocol and direction. Do not allow all loopback, all localhost or all traffic from the desktop app.

On Windows and macOS, use an explicitly selected loopback listener and reserved port. Direct connection attempts to every other loopback port must be denied. If the provider cannot distinguish the proxy port from unrelated local services, the platform has not met acceptance.

On Linux, run Chromium in a dedicated network namespace with no physical interface and no default route. Create a private veth pair; the namespace can reach only a host-side proxy listener bound to that veth endpoint. Namespace routing and nftables deny other traffic. The proxy rejects connections from any source other than the session namespace.

The proxy stays outside the browser identity. It validates HTTP, HTTPS CONNECT and WebSocket destinations; resolves under a deadline; rejects non-public/private answers per policy; and connects to validated IP literals rather than resolving the original hostname again. Proxy egress remains subject to the existing SSRF and application egress policies.

### DNS and bootstrap

Chromium must not resolve destinations itself. Direct DNS packets from the browser tree are blocked by the OS boundary. Browser launch uses the configured proxy without PAC auto-discovery, WPAD, captive-portal discovery or direct-connection fallback.

The trusted proxy process performs destination DNS resolution. Timeout, empty answers, mixed public/private answers, unsupported address families or policy errors block the request. Do not fall back to a browser-side resolver.

Host DNS performed by the proxy or other app services is outside the browser identity and must be recorded separately. It is not proof that Chromium DNS is contained.

## 4. Per-platform design

### Windows — WFP

**Process-identity constraint (normative):**

- The documented WFP condition `FWPM_CONDITION_ALE_APP_ID` represents the full application path; it is an image identity, not a generic descendant-of-session predicate. AppID filters are acceptable only if every network-capable Chromium descendant has a dedicated, pre-enumerated executable identity that is not also used by the Electron main process or unrelated app services.
- Windows Filtering Platform exposes `FWPS_METADATA_FIELD_PROCESS_ID` (and process path metadata) at `FWPS_LAYER_ALE_AUTH_CONNECT_V4/V6`. If packaging cannot guarantee distinct helper image identities, per-run descendant membership requires a native WFP callout that checks endpoint-owner PID against an authenticated, per-session process-membership set. A plain user-mode dynamic filter or a Job Object alone does not enforce network access for arbitrary descendants.
- A Job Object may supervise/terminate the tree and constrain breakaway, but it is lifecycle containment only. It is not itself a network filter. PID reuse, process creation races, child assignment and policy publication must be handled before the child can create a socket.
- The implementation must state which of these two strategies it uses (dedicated image identities or PID-aware callout) and prove the complete child inventory. If neither can be established, Browser launch is denied.

The native spike must also confirm that the chosen ALE authorization layers cover the TCP and UDP paths used by Chromium, and separately test raw/packet-socket paths. Any path not covered by the selected filters must be disabled by the browser sandbox or denied by another verified OS control; do not infer coverage from ordinary TCP connect tests.


1. Package a signed browser-runner executable identity separate from the Electron main process. Enumerate every executable usable by Chromium descendants, including crash helpers.
2. Open a narrowly scoped dynamic WFP session for each browser run. Add outbound filters at IPv4 and IPv6 ALE authorization layers. Permit only the exact proxy socket; deny every other TCP/UDP destination from the browser-runner/helper identities.
3. Bind WFP session lifetime to the supervisor. Use a Windows Job Object with kill-on-close for process-tree lifecycle, but do not treat a Job Object as a network firewall.
4. Before Chromium resumes, read back the active provider, sublayer and filter conditions, action, weight, address family, protocol and proxy port. A successful API return alone is not verification.
5. If Electron packaging cannot create a distinct browser-runner identity, any helper image is unclassified, required WFP rights are unavailable, or child creation has a pre-filter race, refuse launch.

The spike must prove that filters do not block the normal Electron main process or other applications; every network-capable Chromium child is matched before it can send; proxy TCP works; non-proxy IPv4/IPv6 TCP and UDP fail; and the policy is removed after normal close and crash. Document any UAC/broker requirement and explicit consent/rollback. Never install a persistent broad firewall rule or rely on a watcher that filters a child after it starts.

### macOS — Network Extension

**Process-identity constraint (normative):**

- Use `NEFilterFlow.sourceProcessAuditToken` to classify the process that created each flow, and retain `sourceAppAuditToken` / `sourceAppUniqueIdentifier` as additional identity evidence. `sourceAppIdentifier` is the app identifier and must not be treated as a unique process-tree identity by itself.
- The provider must map each observed process audit token to the active browser-runner session and expected parent/child inventory. If the token is absent, cannot be mapped, belongs to the main Electron process, or represents an unrecognized helper, return a drop verdict and fail the browser session closed.
- The spike must test cases where a system process creates a connection on behalf of an app; the source-process token may differ from the source-app token. Do not turn a missing process token into an allow decision.
- Bundle identifier matching alone is acceptable only if the packaged architecture proves that all descendants using that identifier belong exclusively to the browser boundary and that the Electron main process and proxy do not share it.

The provider must publish a ready state only after signing/entitlement validation and the exact process-classification policy are active. Provider loss or an unclassifiable flow denies new flows and terminates the browser session; no cached allow survives provider restart.


1. Package a dedicated signed browser-runner identity and enumerate helper identities in the app bundle.
2. Use a Network Extension content-filter provider to classify flows from those identities. Default browser-runner TCP/UDP verdict is drop; the sole permit is the active proxy flow.
3. Use OS app identity/audit information to distinguish browser descendants from the normal Electron main process. Prove it for renderer, network-service, utility, GPU and crash-helper launches.
4. Install and activate the provider before launch. Require an explicit ready response with the exact session/policy identity before Chromium starts. Provider absence, disconnect, stale state or unclassified flow denies launch.
5. Keep provider installation only as required by the approved distribution model; make active browser policy per-run and ephemeral. Remove its session after close and reconcile stale sessions at startup after a crash.

The spike must confirm entitlements, signing team, provisioning, Developer ID distribution, notarization, supported macOS versions and OS user approval. It must prove that loopback is not implicitly exempted for arbitrary local ports, provider loss fails closed, and cleanup does not alter unrelated system policy. If these requirements are not available to the distributed build, Browser remains unsupported on macOS; there is no proxy-only fallback.

### Linux — network namespace and nftables

**Process-membership constraint (normative):**

- A process forked by a member of a cgroup v2 is born into that cgroup. Read back `cgroup.procs` and the complete descendant inventory during the native spike; do not rely on a one-time PID snapshot.
- cgroup v2 membership is not a network firewall by itself. The selected network namespace plus namespace-scoped nftables rules is the primary enforcement path in this ADR. Any cgroup-BPF alternative must explicitly attach and read back the required hooks before launch.
- Relevant cgroup address hooks include `BPF_CGROUP_INET4_CONNECT`, `BPF_CGROUP_INET6_CONNECT`, `BPF_CGROUP_UDP4_SENDMSG` and `BPF_CGROUP_UDP6_SENDMSG`. A BPF implementation must also prove it covers every socket path accepted by the threat model; these hooks alone are not proof against raw/packet sockets or namespace escape.
- The browser must lack the capabilities and writable cgroup controls needed to migrate itself or descendants to an unconfined cgroup, join a host network namespace, replace routes, or modify the host-side filter. A failed membership/policy readback blocks launch.


1. Create a fresh network namespace before starting the browser-runner. Prefer supported unprivileged user/network namespaces. If a privileged helper is unavoidable, review, sign, scope and audit it separately.
2. Create a private veth pair. The browser namespace has no physical interface, no host-network sharing and no default route. Only the host-side proxy endpoint is reachable.
3. Apply namespace-scoped nftables output rules before launch: allow only the exact proxy address/port/protocol and required established return traffic; drop all other IPv4/IPv6 TCP/UDP. Direct DNS is denied.
4. Bind the host-side proxy only to that veth endpoint and accept traffic only from the session namespace. Do not enable general forwarding or routing from the browser namespace.
5. Track descendants in a per-session cgroup v2 subtree or equally verified supervisor. Remove capabilities that permit setns, route/filter changes or escape to the host namespace. Do not grant the browser CAP_NET_ADMIN or CAP_SYS_ADMIN.
6. Read back namespace, interfaces, routes, nftables policy, cgroup membership and proxy endpoint before launch. Missing user namespace/kernel support, nftables, delegation, or route isolation denies launch.

The spike must prove child namespace inheritance, inability to join a less-restricted namespace, zero IPv4/IPv6 TCP/UDP direct traffic at controlled listeners, positive proxy access, and cleanup of nftables, veth, cgroup and proxy listener after normal exit, force kill, supervisor crash and reboot. A cgroup label or URL scanner alone is not packet enforcement.

## 5. Lifecycle and fail-closed state machine

The host owns one boundary lease with these states:

| State | Required behavior |
|---|---|
| unavailable | Provider absent or OS unsupported; Browser launch denied. |
| installing | Create per-run policy and process scope; no Chromium process exists. |
| verifying | Read back policy, identity mapping and proxy endpoint; launch still denied. |
| ready | OS confirms the exact deny/allow policy; only now may browser-runner start. |
| active | Monitor descendants and provider health; unknown child or policy drift terminates the session. |
| closing | Stop new actions, terminate the process tree, close proxy sockets and remove per-run resources. |
| failed | Keep Browser disabled; expose a generic reason code and redacted diagnostics. |

Ordering is mandatory: reserve proxy endpoint; install policy and supervisor; read back and verify every policy element; launch browser-runner; monitor descendants and provider health; on close terminate descendants, close proxy sockets, remove per-run policy/resources and verify cleanup.

On crash or parent termination, the OS lifetime primitive must kill descendants or preserve their network block until they exit. Startup reconciliation removes stale per-run resources only after proving no process still owns them.

Partial install, timeout, failed readback, provider disconnect, unknown helper, unexpected socket or cleanup uncertainty transitions to failed. Never launch and never downgrade to proxy-only mode. No environment variable, preference, argument or renderer IPC bypasses this state machine.

## 6. Native acceptance matrix

Every result is tied to exact source SHA, packaged helper identity, OS build, architecture, Electron/Chromium version, provider version, privilege/consent state and timestamp. A different-OS CI job, pure unit test or mock-only result is not native acceptance.

| Test | Windows | macOS | Linux |
|---|---|---|---|
| Root, renderer, network-service, utility, GPU and crash helper inventory | Required | Required | Required |
| Direct IPv4 TCP blocked (zero accepts/packets) | Required | Required | Required |
| Direct IPv4 UDP blocked (zero datagrams) | Required | Required | Required |
| Direct IPv6 TCP blocked (zero accepts/packets) | Required | Required | Required |
| Direct IPv6 UDP blocked (zero datagrams) | Required | Required | Required |
| Non-proxy loopback blocked; exact proxy works | Required | Required | Required |
| Private/LAN/link-local/metadata and public direct target blocked | Required | Required | Required |
| HTTP, HTTPS CONNECT and WebSocket through proxy work | Required | Required | Required |
| Proxy DNS timeout/private/mixed-answer tests remain fail-closed | Required | Required | Required |
| Child-spawn race, crash handler, restart and unknown helper | Required | Required | Required |
| Install/readback failure blocks launch | Required | Required | Required |
| Normal close, forced kill, provider crash and reboot cleanup | Required | Required | Required |
| Unrelated desktop main process and other apps unaffected | Required | Required | Required |

For TCP, a controlled listener must observe zero accepted connections and packet capture/provider counters must show no successful SYN reaching it. For UDP, the receiver observes zero datagrams and packet capture/provider counters confirm the drop. A client timeout alone is not evidence: DNS failure, a dead listener or a missing route can produce the same symptom.

Run both loopback and non-loopback controlled tests. Loopback proves the proxy exception is narrow; a host-side or controlled remote listener proves direct egress is not simply failing because the target is unreachable. Exercise every network-capable child image, not just the root PID.

Positive tests verify HTTP, HTTPS CONNECT and WebSocket through the approved proxy, and verify the proxy still blocks localhost/LAN/link-local/metadata, redirects and DNS rebinding. A successful proxy request does not substitute for direct-egress negative tests.

## 7. Permissions, packaging and support policy

- Windows: document exact WFP rights/elevation. A privileged broker accepts only authenticated, narrow per-session requests. No general firewall-management IPC is exposed to the renderer.
- macOS: document entitlement, signing, notarization, provider installation and user approval. Denial/removal disables Browser; it does not enable fallback.
- Linux: document kernel features, user/network namespace settings, nftables, cgroup v2 and delegation/helper requirements. Missing support disables Browser.
- Each release includes the exact signed/helper/provider version and verifies its signature/hash. Stale or mismatched providers fail closed.
- Scope policy to one browser session and its dedicated identity. Do not alter host-wide firewall defaults, unrelated routes, or install persistent machine-wide block rules.
- Explain required OS permissions before asking. Provide rollback/uninstall that removes only open-bot-owned provider state. Enabling a renderer preference is not OS consent.
- General desktop support for Windows/macOS/Linux does not imply Browser support on every platform. Mark Browser unsupported wherever the complete matrix cannot pass.

## 8. Implementation sequence and release gates

1. Independent security review of this ADR; no native implementation is selected before the review.
2. Packaging/identity spike proving a dedicated browser-runner and all helper images on every OS.
3. Native provider spikes proving deny-by-default, exact proxy-only allow, zero direct IPv4/IPv6 TCP/UDP and cleanup.
4. OS-neutral host-only lease API for install, readback, monitor and cleanup. Browser launch remains blocked until all states are exercised.
5. Full native matrix on packaged Chromium for Windows, macOS and Linux, with private raw artifacts and redacted PR summaries.
6. Muse independently verifies the exact implementation on native local checkouts and records commands, platforms, source SHA and observed results. A review comment is not an APPROVE.
7. Enable Browser for an OS only after signed provider packaging, exact-artifact runtime proof, independent APPROVE and green exact-head CI. Other OSes stay disabled.

## 9. Current repository state and non-claims

- PR #137 has the browser-local HTTP/HTTPS CONNECT/WebSocket proxy, DNS validation/pinning and a Chromium boundary CI job. Its current browserProcessEgressBoundary.ts always throws before browser launch.
- docs/egress-policy.md describes application-level checks and explicitly says they are not a firewall for arbitrary child-process sockets.
- docs/CROSS-PLATFORM-SECURITY-BOUNDARY-VERIFICATION.md is an operator runbook, not proof of Chromium process isolation.
- Desktop packaging scripts target Windows, macOS and Linux; this does not prove a native process boundary exists on any of them.
- P0 #147 remains OPEN. No accepted native provider, process-tree containment evidence or IPv4/IPv6 TCP/UDP zero-packet result is attached to this PR.
- Keep the Chromium launch guard unconditional. Do not remove it, add an environment-variable bypass, or describe Browser as production-ready.

This ADR is a reviewable design proposal and prerequisite for implementation. It does not close #147, certify a platform, enable Browser, or make #137 land-ready.


## 10. Transport, identity and evidence gaps that must be closed

The process identity and default-deny model above is not accepted until the implementation proves the transport paths below. These are design constraints and test obligations, not a claim that the relevant OS hooks are installed.

### Windows WFP ALE semantics and raw endpoints

- FWPM_LAYER_ALE_AUTH_CONNECT_V4 and FWPM_LAYER_ALE_AUTH_CONNECT_V6 authorize outbound TCP connect operations and the first outbound UDP packet for a unique remote address/port tuple. ALE is stateful: a flow already authorized is not re-authorized for every packet. Do not describe an ALE connect filter as a per-packet inspection hook.
- FWPM_LAYER_ALE_RESOURCE_ASSIGNMENT_V4/V6 is the bind/resource checkpoint. The native spike must inspect FWP_CONDITION_FLAG_IS_RAW_ENDPOINT for raw socket creation and the ALE promiscuous-mode condition (including SIO_RCVALL). Deny raw endpoints and promiscuous receive unless another separately reviewed OS control proves an equivalent boundary.
- Test IPv4, IPv6 and IPv4-mapped IPv6 separately. Windows documents that a true dual-IP socket can be classified at the IPv6 ALE layer, so an IPv4-only filter/readback is insufficient.
- The test report must record the exact WFP layer, address family, protocol, application/process identity, conditions, action and resulting listener/packet counter. An API success return without reading back active filters and exercising the path is BLOCKED.

### macOS Network Extension identity and deployment

- A content-filter data provider receives flows and returns allow/block verdicts. It must classify by NEFilterFlow.sourceProcessAuditToken and retain source-app identity as additional evidence; a bundle identifier by itself is not a descendant relationship.
- A system process may originate a connection on behalf of an app. Test when source-process identity differs from source-app identity; missing, stale or unmappable process identity must never become an allow decision.
- The chosen provider type, system-extension packaging, Network Extension entitlement value, signing/notarization, Developer ID distribution and user approval must be confirmed for the minimum supported macOS build. Apple documents macOS content-filter providers as system extensions (minimum macOS 10.15); this is not permission to assume the shipping team already has the entitlement.
- Provider loss, restart, user disablement or OS approval revocation must deny new Browser launches and fail active sessions closed. The ordinary Electron main process and provider traffic must remain outside the Browser-only rule.

### Linux namespace, BPF and raw-packet boundary

- The current candidate is a dedicated network namespace with a private veth and namespace-scoped nftables policy. The browser namespace has no physical interface, no default route and no forwarding path; only its session-specific proxy peer is reachable. The host-side proxy accepts only that session's peer/capability.
- Do not grant Chromium CAP_NET_ADMIN, CAP_SYS_ADMIN or CAP_NET_RAW. Test nested user/network namespace creation, setns, route changes, interface changes and attempts to move a process into an unconfined cgroup or namespace.
- Explicitly test AF_PACKET SOCK_RAW and SOCK_DGRAM (including ETH_P_ALL) from the real restricted process tree. If the actual namespace configuration still permits packet creation or an escape path to a physical interface, add a separately reviewed boundary or mark that configuration UNSUPPORTED. An ordinary connect() deny test is not raw-packet evidence.
- If a later implementation chooses cgroup BPF instead of (or in addition to) network namespaces, it must attach and read back the exact hooks before exec: BPF_CGROUP_INET4_CONNECT, BPF_CGROUP_INET6_CONNECT, BPF_CGROUP_UDP4_SENDMSG and BPF_CGROUP_UDP6_SENDMSG. These hooks cover their documented connect/sendmsg operations; they are not, by themselves, proof against AF_PACKET, raw sockets, namespace changes or every packet path. A cgroup label alone is not a firewall.
- Record cgroup v2 mode, kernel version, effective capabilities, user-namespace policy, BPF features, delegation and exact namespace routes/rules for each run. Missing support is UNSUPPORTED, not a reason to silently fall back.

### NAT64 / Pref64 and network changes

The proxy still owns remote DNS and destination validation. It must not guess a universal NAT64 prefix or treat 64:ff9b::/96 as the active network's prefix. Record the trusted, interface-scoped Pref64 source and validity; react to router-advertisement updates/withdrawals, interface and network transitions, prefix expiry, and discovery failure. Use the current relevant standards for source selection and DNS discovery; conflicting or stale state blocks the affected request/session until re-verified. Process containment does not replace correct destination classification by the proxy.

### Local proxy caller authentication

A loopback bind and an exact allowed port do not authenticate the caller. Another local process may attempt to use the same listener. The proxy must validate an OS-verifiable peer identity or an ephemeral session capability that is not available to page content, renderer-controlled headers, or unrelated local processes. The capability must be bound to one browser session and expire/revoke on close, crash and restart. It must not be logged or persisted as reusable configuration. Tests must prove: the owning Chromium session succeeds; an unauthenticated sibling process fails; another Browser session cannot replay it; and private/loopback/link-local/metadata destinations remain blocked even for an authenticated caller.

### Per-platform evidence packet

For each OS/architecture, attach a separate redacted packet tied to the exact source SHA, packaged helper/provider SHA, OS/kernel build, Electron/Chromium version, privilege/entitlement state, browser session and timestamp. Every probe records source process identity, parent, address family, transport, destination tuple, enforcement layer/verdict, client result and listener/capture counter delta.

| Probe | Positive control | Contained Browser expectation |
|---|---|---|
| IPv4 TCP and IPv6 TCP direct | Uncontained process reaches the controlled listener | OS deny verdict and zero listener accepts / zero packets at the capture point |
| IPv4 UDP and IPv6 UDP, connected and unconnected | Uncontained process delivers a datagram | OS deny verdict and zero received datagrams / zero packet counter delta |
| DNS / bootstrap | Control reaches the controlled DNS listener | No direct Browser-originated DNS traffic |
| Raw sockets / alternate interfaces | Control demonstrates that the canary path is observable | Denied or the exact configuration is UNSUPPORTED |
| Exact approved proxy | Control can reach the test proxy | Owning session succeeds; unrelated local ports and sibling callers fail |
| Proxy abuse | Control can attempt private and metadata targets | Proxy denies; no upstream socket is created |

A zero counter is valid only after the same listener, route and capture point are proven reachable from an uncontained control process. Client timeout alone is not evidence. For Linux veth/namespace tests, capture on both the namespace side and the host-side peer/uplink. Include install failure, policy readback failure, child/grandchild creation, browser/provider crash, forced termination, restart, concurrent sessions and final cleanup. One uncontained descendant, unexplained packet, missing positive control or stale authorization is a failed result.

This section extends the evidence required by issue #147; it does not add an implementation. Browser remains disabled until the exact implementation passes the native matrix and independent review.


## 11. Normative API references

The platform-specific constraints above are grounded in the following primary documentation. The implementation review must re-check these references against the minimum supported OS/SDK versions and the exact packaged provider:

- Microsoft: [WFP filtering condition identifiers](https://learn.microsoft.com/en-us/windows-hardware/drivers/network/filtering-condition-identifiers) — `FWPM_CONDITION_ALE_APP_ID` is described as the full application path.
- Microsoft: [Metadata fields at each filtering layer](https://learn.microsoft.com/en-us/windows-hardware/drivers/network/metadata-fields-at-each-filtering-layer) — process ID/path metadata are available at ALE authorization-connect V4/V6 layers.
- Microsoft: [ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers) — ALE authorization behavior for outbound TCP connect and first UDP traffic.
- Apple: [NEFilterFlow.sourceProcessAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken) — identifies the process that created a flow; it can differ from the source app token when a system process creates the connection.
- Apple: [NEFilterFlow.sourceAppIdentifier](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceappidentifier) — identifies the source app, not a process-specific descendant relationship.
- Linux kernel: [cgroup v2 process model](https://docs.kernel.org/admin-guide/cgroup-v2.html) — a forked child is born in the cgroup of its parent.
- Linux kernel: [BPF program types and attach points](https://docs.kernel.org/bpf/libbpf/program_types.html) — enumerates cgroup connect and UDP sendmsg hooks.


- Microsoft: [Application Layer Enforcement (ALE)](https://learn.microsoft.com/en-us/windows/win32/fwp/application-layer-enforcement--ale-) and [ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers) — connection authorization, UDP first-packet semantics, and the separate resource-assignment checkpoint.
- Apple: [Content filter providers](https://developer.apple.com/documentation/networkextension/content-filter-providers), [NEFilterDataProvider](https://developer.apple.com/documentation/networkextension/NEFilterDataProvider), and [TN3134: Network Extension provider deployment](https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment) — flow verdicts and macOS provider packaging requirements.
- Apple: [Network Extensions entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.networkextension) — the explicit content-filter and system-extension entitlement values.
- Linux kernel: [BPF program types and attach points](https://docs.kernel.org/bpf/libbpf/program_types.html) and [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) — documented connect/sendmsg hooks and process/cgroup lifecycle semantics.
- IETF: [RFC 8781](https://www.rfc-editor.org/rfc/rfc8781) and [RFC 9872](https://www.rfc-editor.org/rfc/rfc9872) — IPv6 Pref64 discovery and endpoint selection when DNS64/NAT64 is present.

These references describe API capabilities, not an accepted implementation. Exact process-tree classification, lifecycle, packet denial, local-proxy exception and cleanup still require native packaged evidence on every supported OS. This ADR remains PROPOSED until an independent reviewer approves both the threat model and the selected platform strategy.


## 12. Windows WFP dynamic-session teardown and Job Object crash ordering

This is a **normative fail-closed requirement**, not an assertion that the current ADR has proven the lifecycle.

Microsoft documents that a WFP client session ends when the client calls `FwpmEngineClose0` **or when the client process terminates**. Objects added through a dynamic session are automatically deleted when that session ends. Separately, Windows documents that closing the last handle to a Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` terminates the processes associated with that job. These are separate subsystem lifetimes; the cited APIs do not establish an ordering guarantee that proves the process tree is dead before the dynamic WFP filters are removed.

- [Microsoft — WFP Object Management: Sessions and dynamic object lifetimes](https://learn.microsoft.com/en-us/windows/win32/fwp/object-management)
- [Microsoft — FwpmEngineClose0: session also closes when a client process terminates](https://learn.microsoft.com/en-us/windows/win32/api/fwpmu/nf-fwpmu-fwpmengineclose0)
- [Microsoft — Job Objects: KILL_ON_JOB_CLOSE behavior and child-process association](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)
- [Microsoft — ALE Stateful Filtering](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-stateful-filtering) — a permitted ALE flow remains statefully allowed unless a policy change causes reauthorization.
- [Microsoft — ALE Reauthorization](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-re-authorization) — a policy change triggers reauthorization when the next packet traverses an affected flow; it is not a synchronous socket-close acknowledgement.

The Windows implementation **must not rely on assumed ordering** between WFP dynamic-session rundown and Job Object handle cleanup. It must provide and document a concrete guardian/supervisor design with this invariant:

> While any Chromium descendant can execute or retain a network-capable handle, the deny-by-default WFP policy remains effective. WFP policy teardown is allowed only after the complete browser process tree is confirmed terminated and the proxy/session authorization is revoked.

### Existing ALE flows: authorization change is not socket teardown

WFP ALE is stateful. Once an ALE flow is permitted, traffic belonging to that flow remains permitted automatically unless a policy change causes the flow to be reauthorized. Microsoft documents policy-change reauthorization as occurring when the **next packet** traverses an affected ALE flow. Therefore, a successful filter transaction or a new-connection denial test is not proof that an already-established TCP socket or UDP flow has been closed, nor is it evidence that no further packet reached the target after revocation.

The Windows spike must separately prove all of the following for an already-established direct IPv4 and IPv6 TCP flow and for connected and unconnected UDP:

1. Establish a real flow from the contained Chromium process to a controlled listener/receiver and record accepted connections, bytes and packet counters before changing policy.
2. Revoke the session permission while the flow is active. Keep the deny policy and the process/session identity mapping installed; do not close the WFP dynamic session as the revocation mechanism.
3. Continue attempting bidirectional TCP writes/reads and repeated UDP datagrams immediately after the policy change. Record the exact ALE reauthorization verdict and verify the controlled endpoint receives **zero additional packets/bytes/datagrams** after the documented revocation boundary.
4. Prove the TCP socket/UDP flow is actually unusable and then close/terminate it. If ALE reauthorization cannot guarantee the required drop for an established flow under the selected filter conditions, add a separately reviewed enforcement/termination mechanism or mark Windows Browser UNSUPPORTED.
5. Repeat during WFP policy update, provider/broker loss, dynamic-session teardown and Job Object termination races. The deny-by-default boundary must remain effective until the established flow is proven terminated; a client-side timeout or a newly blocked connection is insufficient.

Do not describe ALE CONNECT filters as per-packet filters. The evidence must distinguish (a) initial authorization for new flows, (b) reauthorization of a previously permitted flow after policy change, and (c) actual socket/flow termination.

The implementation review must answer all of the following:

1. Which process owns the WFP engine session, which process owns the last Job Object handle, and which independent component survives each supervisor/launcher crash? Identify every duplicated or inherited handle and prove that no child can keep a stale authorization alive.
2. On normal close, forced termination, supervisor crash, broker/service stop, RPC rundown, logoff and reboot, what is the exact order for revoking the proxy capability, terminating the Job Object, confirming that every member is gone, and closing the WFP session? State what remains enforcing the deny policy if the manager dies unexpectedly.
3. If the same process owns both handles, provide native evidence for the crash/rundown interleaving; do not infer safety from the fact that both APIs eventually clean up. If a separate guardian or a non-dynamic fail-safe policy is selected, document its privilege, persistence, owner, recovery and rollback boundaries without creating a host-wide firewall policy.
4. Enumerate every process-creation path used by the shipped Chromium/helper tree. Job Object child association is normally inherited for children created with `CreateProcess`, but Microsoft's documentation notes that `Win32_Process.Create`-created children are not automatically associated; breakaway flags also change inheritance. Prove that the actual packaged launch paths cannot create an uncontained network-capable descendant, or fail launch before that descendant can execute.
5. On a native Windows packaged build, inject termination at each setup/teardown boundary and while both established and new canary traffic are attempted. Capture WFP filter/session readback, Job Object membership/accounting, process inventory, proxy positive-control results, and controlled IPv4/IPv6 TCP/UDP listener/packet counters. A client timeout is insufficient; prove zero direct packets while an uncontained positive control reaches the same canary.

Until these lifecycle and process-association requirements are implemented and independently verified on the exact packaged SHA, Windows Browser support remains **UNSUPPORTED / fail-closed**. This section does not approve the ADR, does not close #147, and does not weaken the other native acceptance requirements.


## 13. macOS and Linux provider/namespace teardown ordering

This section makes the existing generic lifecycle and crash-cleanup requirements executable as platform-specific review questions. It is normative design guidance only; it does not claim either platform has been implemented or that an OS provider is already proven fail-closed.

### macOS — separate the installed provider from each session grant

The Network Extension provider/configuration lifecycle is not the browser-session lifecycle. An installed or enabled provider must not imply that any browser process is authorized. The default verdict for an absent, stale, unknown or unmappable browser identity remains deny; only a short-lived grant for the exact active session may reach its approved proxy flow.

The macOS native spike must prove all of the following on the minimum supported OS and the signed/notarized packaged build:

1. Provider activation is verified before browser-runner launch. Provider absence, user disablement, OS approval revocation, restart, disconnect, stale configuration or an unmappable `sourceProcessAuditToken` prevents launch.
2. The provider's behavior when it is stopped, crashed, restarted or loses its control connection is measured for both **new flows and already-established flows**. Do not assume that a new-flow drop also terminates an existing TCP tunnel or UDP flow. If the OS/provider configuration cannot prove deny behavior for both, macOS Browser support is UNSUPPORTED.
3. Normal close and forced termination first revoke the session-scoped proxy authorization and close the session's approved proxy tunnels; the browser process tree is then terminated and independently confirmed gone. Only after that may the provider remove the session-to-process mapping. Unknown or late flows remain drop-by-default.
4. A provider restart must not restore an old session grant from persisted state. Startup reconciliation may remove stale session records only after proving that no process or flow can still use them. Session identifiers and process-audit-token mappings are never reused as authority for a later run.
5. Provider installation/configuration removal is a separate administrative operation. Per-run cleanup must not uninstall the provider, alter unrelated Network Extension configuration, or silently fall back to an unfiltered network path.

If provider loss can leave an established flow alive, the implementation needs a separately reviewed mechanism that closes that flow or keeps the Browser session unsupported. A UI status or a successful provider API call is not lifecycle evidence.

### Linux — preserve namespace policy until the last descendant is gone

The network namespace and its nftables default-deny policy must outlive every process that can still use that namespace. The supervisor must not delete the namespace, veth, nftables rules or proxy exception merely because the root Chromium PID exited.

The Linux native spike and implementation review must document and prove this ordering:

1. Atomically revoke the per-session proxy capability and stop accepting new proxy connections for that session. Close existing proxy tunnels so an already-established proxy path cannot outlive the session grant.
2. Request termination of the complete session cgroup/process tree using the selected supported kernel mechanism. The browser receives no writable cgroup control, namespace handle or capability that allows it to move itself or a descendant to an unconfined scope.
3. Keep namespace-scoped nftables deny rules and the host-side network isolation in place while termination is in progress. Read back the cgroup membership and wait for the kernel's populated state to reach zero; independently reconcile the descendant inventory and namespace references. A root-PID exit or a successful kill request alone is insufficient.
4. Confirm that no browser descendant can execute or retain a network-capable handle, then disable the veth/proxy path and verify that the namespace has no remaining processes or active session routes. Only then remove session-specific nftables rules, veth and namespace resources.
5. If the supervisor crashes, the remaining namespace policy must still be default-deny. A guardian or startup reconciler may remove stale resources only after proving the cgroup is empty and no process retains the namespace. If the design cannot preserve a deny policy across supervisor loss, Linux Browser support is UNSUPPORTED.
6. On reboot or interrupted cleanup, stale resources must never be reinterpreted as a ready session. Reconciliation is deny-first, records what it found, and requires a fresh policy readback and new session capability before any subsequent launch.

The implementation must exercise termination during namespace creation, policy installation, readback, browser launch, active TCP and UDP traffic, proxy teardown, cgroup removal and namespace cleanup. Tests must include both established and new direct-egress attempts during each injected crash point, plus a positive-control process reaching the same canary before containment. Missing cgroup/namespace readback, a non-empty cgroup, an unexpected namespace reference or uncertain teardown blocks the session; it is not a warning.

### Cross-platform session authority and teardown invariant

- A session grant is bound to an unguessable, non-persisted session identifier, the exact packaged browser-runner identity and the verified OS policy instance. A PID, executable path, bundle identifier, loopback port or renderer-supplied header alone is not session authority.
- Proxy authorization is independently revocable and never survives the browser session. Revoke it before resource teardown; close existing tunnels, not only the listening socket.
- Keep the platform's default-deny policy effective until all browser descendants and their established network flows are gone. Remove only the per-session grant/resources; do not remove the system provider or change host-wide firewall defaults during session cleanup.
- Startup reconciliation is deny-first and idempotent. It must distinguish a stale resource that is safe to remove from a live resource still owned by a process. Ambiguity means retain the deny boundary and refuse Browser launch.
- The evidence packet must include injected provider/supervisor crashes at each transition, process and namespace inventories before/after cleanup, proxy capability revocation, established-flow termination, policy readback and listener/capture counter deltas. A timeout is never a substitute for proving that an existing flow ended.

Until these macOS and Linux teardown requirements are implemented and independently verified alongside the Windows crash-ordering requirements in section 12, those platforms remain **UNSUPPORTED / fail-closed**. This ADR remains PROPOSED and #147 remains OPEN / P0 / HOLD.

## 14. Race-free process enrollment before the first network flow

This section answers the process-enrollment question raised during review. It defines candidate synchronization points and a common acceptance contract; it does **not** select an implemented provider or claim that any current platform build meets it.

### Common invariant

The deny policy must be installed and read back before the browser-runner is allowed to execute. Process discovery is not the enforcement mechanism. A child that is not yet enrolled must remain unable to create any network flow; discovering it later must never retroactively authorize traffic that was already possible.

- Create a fresh, unguessable session identity and install the platform's deny-by-default policy before starting the first browser process.
- Establish process membership using an OS-enforced identity or a synchronous execution barrier. Do not authorize from a polling snapshot, a PID-only list, parent PID, executable path, bundle identifier or renderer-supplied value.
- At the network enforcement point, an absent, stale, ambiguous or not-yet-enrolled identity is **DENY**. The exact proxy exception is evaluated only after the process is tied to the active session.
- The enrollment record is bound to a non-reusable process identity (including a kernel/audit start identity where applicable), the exact session and the exact policy instance. PID reuse, reparenting, detach/daemonize, crash/restart and concurrent sessions must not transfer authority.
- The supervisor may publish READY only after policy readback and a native race test demonstrate that a child attempting direct TCP/UDP at its earliest possible instruction is blocked until enrollment completes. If the OS cannot provide this ordering, the platform is UNSUPPORTED and browser launch remains denied.

### Windows — per-session AppContainer identity as the first spike

Complement the WFP ALE policy and crash-ordering requirements in section 12 with an AppContainer descendant-identity spike. Create a unique AppContainer profile/SID for each browser session and start the dedicated browser-runner with that AppContainer token using the supported process-creation security-capabilities mechanism. Install WFP filters scoped to that exact AppContainer SID using `FWPM_CONDITION_ALE_PACKAGE_ID` at the required IPv4 and IPv6 ALE layers. The filter set remains default-deny for TCP/UDP, with only the reserved proxy endpoint permitted.

Microsoft documents that an unpackaged process running in an AppContainer that calls `CreateProcess` typically gives its child the parent's token, including AppContainer information. WFP documents `FWPM_CONDITION_ALE_PACKAGE_ID` as the SID of an AppContainer. These facts make the SID a candidate inherited identity; they do **not** prove that every Chromium helper in the supported Electron package inherits it or that every network path is covered.

The native spike must therefore:

1. Create the per-session AppContainer identity and read back its SID before browser-runner launch; prove the Electron main process and proxy are outside it.
2. Create the runner with the intended token and prove, before any child executes, that its effective token carries the exact session AppContainer SID.
3. Enumerate every Chromium renderer, network-service, GPU, utility, crash-handler, relaunch and helper process. Prove each inherits the same SID before it can create a socket; test alternate process-creation paths, token replacement, breakaway, brokered launch and helper binaries.
4. Read back WFP ALE filters for that SID, both address families and both transports. Verify the exact proxy exception and deny non-proxy loopback, public, private, link-local, metadata and direct DNS paths. Confirm the chosen WFP conditions are available at the selected layers on the minimum supported Windows version.
5. Attempt immediate IPv4/IPv6 TCP/UDP traffic from a newly spawned child before any user-mode observer could register it. The same reachable canary must observe zero direct packets while the approved proxy still works.

If a helper does not inherit the SID, a broker can start a child with a different token, the package-ID condition is unavailable at a required layer, or a network path is unfiltered, deny the session. Do not replace AppContainer with an asynchronous PID watcher. A PID-aware WFP callout remains a separately reviewed alternative only if the callout itself denies every unknown process identity at ALE authorization until an authenticated session membership entry exists; a user-mode watcher alone is never that boundary.

**AppContainer loopback is a separate policy gate (normative):**

- AppContainer loopback is blocked by default. A WFP ALE permit does not override AppContainer's own loopback isolation; do not assume that permitting the reserved proxy port at WFP also makes that loopback connection reachable. Microsoft's documentation treats AppContainer loopback as a separate isolation policy from ordinary network capabilities.
- The native spike must prove that the actual signed/distributed browser-runner can reach only the exact host-side proxy endpoint while all other loopback ports remain blocked. The proof must be on a clean supported Windows installation, not only on a developer workstation with an existing loopback exemption.
- Do not use `CheckNetIsolation.exe LoopbackExempt` or `NetworkIsolationSetAppContainerConfig` as a production installation step. Microsoft's documentation describes these as local debugging/test mechanisms; do not add or mutate a machine-wide AppContainer exemption list to make Browser work.
- If the selected packaging model relies on manifest `LoopbackAccessRules`, record how those rules apply to the per-session browser-runner identity and verify the deployed package manifest. Microsoft documents those rules as TCP-only; they do not authorize UDP and must never weaken the default-deny UDP policy.
- The exact proxy TCP positive control, arbitrary loopback TCP denial, direct IPv4/IPv6 UDP denial, process identity and cleanup tests must all pass together. If the per-session AppContainer identity cannot receive a narrowly scoped production loopback exception without a debugging/global exemption, redesign the proxy transport and prove it separately or mark Windows Browser **UNSUPPORTED / fail-closed**. A WFP allow filter alone is not sufficient evidence.

References: [Microsoft — AppContainer for legacy applications](https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-for-legacy-applications) (child token inheritance is described as typical, not universal); [Microsoft — WFP filtering condition identifiers](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-condition-identifiers) (`FWPM_CONDITION_ALE_PACKAGE_ID`); [Microsoft — IPC and loopback isolation](https://learn.microsoft.com/en-us/windows/apps/develop/communication/interprocess-communication) (AppContainer loopback restrictions are separate; LoopbackAccessRules support TCP); [Microsoft — NetworkIsolationSetAppContainerConfig](https://learn.microsoft.com/en-us/windows/win32/api/networkisolation/nf-networkisolation-networkisolationsetappcontainerconfig) (debugging use).

### macOS — synchronous Endpoint Security exec authorization candidate

Complement the Network Extension data-provider and teardown requirements in section 13 with a synchronous exec-enrollment spike. The first native spike must test an Endpoint Security client subscribing to `ES_EVENT_TYPE_AUTH_EXEC`. For an authorization message, inspect `message.event.exec.target`, validate its executable/signing identity and parent/session relationship, and bind the target process's audit identity to the active browser session before responding. An AUTH event is not a fire-and-forget notification: the client must answer with `es_respond_auth_result` before the message deadline. Only a verified target receives ALLOW; all unknown, malformed, late or unclassifiable targets receive DENY. Per-session grants must not be reused or restored after provider/client restart.

The Network Extension flow provider must independently require a registered `sourceProcessAuditToken` and the exact active session/proxy grant. Apple's documentation distinguishes the process that created a flow from the source application; system processes can create connections on behalf of an app, so missing or mismatched process identity is not an allow condition.

The spike must answer a critical limitation rather than assume it away: `AUTH_EXEC` gates image execution, but a forked child that can execute code and open a socket without a subsequent exec would not be enrolled by that event. Prove that every network-capable Chromium child path crosses the synchronous authorization barrier before it can execute socket-creating code, or prove another OS-enforced deny boundary covers the gap. Exercise posix_spawn, fork/exec, helper relaunch, crash handlers, system-mediated connections, message queue pressure, deadline expiry, ES-client disconnect and cache behavior. Do not use cached authorization to revive a session grant.

If the Endpoint Security entitlement/TCC approval is unavailable, the authorization client misses an event, a response deadline expires, the target audit token cannot be correlated with the Network Extension flow identity, or a fork-only path can reach a socket before a gate, deny launch and mark macOS Browser UNSUPPORTED. A NOTIFY_FORK observer that runs after the fork is not a substitute for a synchronous deny gate.

References: [Apple — ES_EVENT_TYPE_AUTH_EXEC](https://developer.apple.com/documentation/endpointsecurity/es_event_type_auth_exec); [Apple — es_event_exec_t.target](https://developer.apple.com/documentation/endpointsecurity/es_event_exec_t/target); [Apple — es_respond_auth_result](https://developer.apple.com/documentation/endpointsecurity/es_respond_auth_result(_:_:_:_:)); [Apple — Endpoint Security message authorization and deadlines](https://developer.apple.com/documentation/endpointsecurity/message); [Apple — NEFilterFlow.sourceProcessAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken).

### Linux — establish the network namespace before the first process

This section makes the pre-start ordering of section 13's network namespace/nftables strategy explicit. The primary Linux strategy does not need a post-start descendant watcher to establish network isolation: create the dedicated network namespace, private veth and namespace-scoped nftables deny policy before starting the browser-runner. Start the runner inside that namespace. Processes forked/cloned from it remain in that network namespace unless they explicitly create or join another namespace; remove the capabilities and namespace handles that would permit such escape. Keep cgroup v2 for lifecycle accounting and teardown readback, not as a substitute for the network filter.

The native spike must prove that the browser-runner has no `CAP_SYS_ADMIN` / `CAP_NET_ADMIN`, cannot use `setns` or create a less-restricted network namespace, cannot alter routes/rules, and cannot access a host network namespace descriptor. Verify that the namespace has no physical interface/default route and that its only usable endpoint is the session proxy. Test fork, clone, exec, helper relaunch, crash handler and attempted namespace escape while immediate dual-stack TCP/UDP canaries are active.

If the supported kernel/user-namespace configuration cannot create and read back the isolation before the runner starts, or the runner can escape/join an unconfined namespace, Browser is UNSUPPORTED. There is no fallback to cgroup membership alone or to a watcher that enrolls descendants after they have run.

Reference: [Linux man-pages — network_namespaces(7)](https://man7.org/linux/man-pages/man7/network_namespaces.7.html) describes the isolated network devices, IPv4/IPv6 stacks, routes, firewall rules and sockets; [Linux kernel — cgroup v2 process model](https://docs.kernel.org/admin-guide/cgroup-v2.html) remains relevant to the separate lifecycle readback.

### Required race test and disposition

For every supported OS, the evidence packet must include:

- A same-target positive-control process outside the boundary reaches each controlled IPv4/IPv6 TCP/UDP canary immediately before the contained test.
- A newly spawned Chromium child and grandchild attempt direct connections at their earliest possible instruction, before any user-space watcher can observe/enroll them. The canary records zero direct packets/accepts until the per-session identity is verified; after enrollment, only the exact proxy path succeeds.
- Unknown identity, token/SID mismatch, missing audit token, stale session, PID reuse, concurrent session cross-talk, spawn/exec race, policy-readback failure, watcher/provider disconnect and supervisor crash all remain deny.
- Proxy HTTP, HTTPS CONNECT and WebSocket positive controls still pass, and all other destinations remain blocked.
- Test output includes exact package/helper identities, kernel/OS build, source SHA, policy readback, process/audit inventory, listener and packet-capture counters, and crash/cleanup results.

A passing static contract test or CI mock does not satisfy this requirement. Until this native race test and the complete section 6 matrix pass independently on the packaged build, every platform remains **UNSUPPORTED / fail-closed**, the ADR remains PROPOSED, and issue #147 remains OPEN / P0 / HOLD.
