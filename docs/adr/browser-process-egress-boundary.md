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

1. Package a signed browser-runner executable identity separate from the Electron main process. Enumerate every executable usable by Chromium descendants, including crash helpers.
2. Open a narrowly scoped dynamic WFP session for each browser run. Add outbound filters at IPv4 and IPv6 ALE authorization layers. Permit only the exact proxy socket; deny every other TCP/UDP destination from the browser-runner/helper identities.
3. Bind WFP session lifetime to the supervisor. Use a Windows Job Object with kill-on-close for process-tree lifecycle, but do not treat a Job Object as a network firewall.
4. Before Chromium resumes, read back the active provider, sublayer and filter conditions, action, weight, address family, protocol and proxy port. A successful API return alone is not verification.
5. If Electron packaging cannot create a distinct browser-runner identity, any helper image is unclassified, required WFP rights are unavailable, or child creation has a pre-filter race, refuse launch.

The spike must prove that filters do not block the normal Electron main process or other applications; every network-capable Chromium child is matched before it can send; proxy TCP works; non-proxy IPv4/IPv6 TCP and UDP fail; and the policy is removed after normal close and crash. Document any UAC/broker requirement and explicit consent/rollback. Never install a persistent broad firewall rule or rely on a watcher that filters a child after it starts.

### macOS — Network Extension

1. Package a dedicated signed browser-runner identity and enumerate helper identities in the app bundle.
2. Use a Network Extension content-filter provider to classify flows from those identities. Default browser-runner TCP/UDP verdict is drop; the sole permit is the active proxy flow.
3. Use OS app identity/audit information to distinguish browser descendants from the normal Electron main process. Prove it for renderer, network-service, utility, GPU and crash-helper launches.
4. Install and activate the provider before launch. Require an explicit ready response with the exact session/policy identity before Chromium starts. Provider absence, disconnect, stale state or unclassified flow denies launch.
5. Keep provider installation only as required by the approved distribution model; make active browser policy per-run and ephemeral. Remove its session after close and reconcile stale sessions at startup after a crash.

The spike must confirm entitlements, signing team, provisioning, Developer ID distribution, notarization, supported macOS versions and OS user approval. It must prove that loopback is not implicitly exempted for arbitrary local ports, provider loss fails closed, and cleanup does not alter unrelated system policy. If these requirements are not available to the distributed build, Browser remains unsupported on macOS; there is no proxy-only fallback.

### Linux — network namespace and nftables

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
