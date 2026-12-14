# ADR: Chromium process-tree network egress boundary

- **Status:** Proposed — requires independent security review before implementation
- **Issue:** [#147](https://github.com/openbot1/open-bot/issues/147)
- **Related implementation gate:** [PR #137](https://github.com/openbot1/open-bot/pull/137)
- **Date:** 2026-12-14
- **Scope:** Browser V1 and Browser V2 Playwright/Chromium processes on the desktop platforms currently packaged by open-bot

> This document is a design proposal, not implementation evidence. It does not enable Browser automation, install a firewall, change host networking, or close P0 #147. The unconditional fail-closed guard must remain until each supported platform passes the acceptance matrix below on an exact reviewed commit.

## 1. Context and problem

The current Browser proxy validates HTTP, HTTPS CONNECT and WebSocket destinations. Chromium flags (including disabling QUIC and non-proxied WebRTC UDP) are defense in depth, not an operating-system boundary. A renderer, network-service, utility, crash handler, or other Chromium descendant that opens a socket outside the configured proxy could bypass application-level URL checks.

The current #137 branch contains `packages/tools/src/browserProcessEgressBoundary.ts`, whose `assertBrowserProcessEgressBoundaryReady()` intentionally throws. This is the correct production behavior while no OS-enforced process-tree TCP/UDP boundary is verified. Do not replace it with a feature flag, environment variable, renderer setting, or proxy-only claim.

The repository's packaging targets are:

| Platform | Current package target | Architecture |
|---|---|---|
| macOS | DMG | arm64 + x64 |
| Windows | NSIS | x64 |
| Linux | AppImage | x64 |

The CI workflow currently exercises Ubuntu, Windows and macOS. A green platform smoke test is not proof that the OS security extension/filter is installed, that a real Chromium process tree is contained, or that a packaged artifact has the required privilege/entitlement configuration.

## 2. Security objective and invariants

For one explicitly started Browser session, the OS must prevent the complete Chromium process tree from sending any network traffic except to the exact loopback endpoint of the trusted local validation proxy.

The design is acceptable only when all of these invariants hold:

1. **Contain before exec.** The native boundary is installed and verified before the Chromium executable starts. Do not spawn Chromium and migrate it into a restricted group afterward; a child could connect during the race.
2. **Complete process tree.** Renderer, browser, network-service, utility, GPU, crash reporter and all descendants must inherit or be identified by the same enforcement domain. An unknown child executable is denied until explicitly accounted for.
3. **IPv4 and IPv6.** Direct outbound TCP and UDP are blocked for both families. Include connected and unconnected UDP, DNS over UDP/TCP, QUIC, WebRTC/STUN, and IPv4-mapped / IPv6 destinations.
4. **Raw sockets.** Raw IP, ICMP, packet sockets and equivalent lower-level paths are either blocked or included in packet-level enforcement. Disabling WebRTC/QUIC is not proof that raw sockets are covered.
5. **Single narrow proxy exception.** Chromium may connect only to the trusted proxy's already-bound loopback address and ephemeral port for that Browser session. Do not allow all of localhost, arbitrary loopback ports, RFC1918, link-local, multicast, or host services.
6. **Proxy outside the restricted tree.** The trusted proxy runs outside Chromium's enforcement domain. It resolves and validates upstream destinations itself, pins the validated address, and never becomes an unrestricted tunnel for Chromium.
7. **No external DNS bypass.** Chromium must not issue direct DNS requests. DNS resolution for proxied requests belongs to the trusted proxy's validated request path. A system resolver flow attributed to a broker/service is not automatically trusted.
8. **Session scoped; no host-wide policy.** Install only rules for the identified Browser executable/process domain and its one proxy endpoint. Do not flush or rewrite the user's firewall, routes, DNS configuration, or unrelated filters.
9. **Fail closed.** If install, enumeration, health check, process attribution, cleanup, or crash recovery cannot be proven, Browser launch fails and the feature remains unavailable on that platform.
10. **No implicit consent.** Explain the OS permissions and scope to the user before enabling a privileged helper or Network Extension. No persistent host-wide firewall rule or system-wide VPN is introduced by this feature.

## 3. Proposed session lifecycle (common contract)

The platform backend may differ, but it must implement this lifecycle contract:

1. The desktop main process creates a session ID and reserves a random ephemeral loopback listener. It binds and keeps the listener open before any Browser process starts. The proxy's process identity and listener tuple are recorded.
2. The native guardian creates the OS enforcement domain for the exact Chromium binaries and installs a default-deny outbound policy. It adds one narrow allow rule for the exact loopback address/port tuple of the already-bound proxy. IPv4 and IPv6 rules are explicit; an absent family is not interpreted as protected.
3. The guardian enumerates the active policy and independently checks: (a) the proxy exception exists, (b) direct egress is denied, (c) the Browser process is attached, and (d) no other process or destination was added to the allow-list.
4. Only after step 3 succeeds does the guardian spawn Chromium inside the enforcement domain and return an opaque session handle to Browser V1/V2. Both launchers must use the same boundary API; a caller cannot inject its own “ready” result.
5. All Browser requests pass through the local proxy. The proxy performs its own destination validation before opening an upstream socket. It never accepts an arbitrary upstream address supplied by the browser as a trusted numeric destination.
6. The guardian monitors policy health and the Chromium process tree. If the backend disappears, policy is detached, the proxy listener changes, or a new unapproved executable appears, it terminates the Browser tree and marks the session failed.
7. Normal shutdown closes Chromium first, then removes only the session's own policy objects and cgroup/system extension state, verifies their removal, and finally closes the proxy listener.
8. Crash recovery is designed per OS so a crashed main process cannot leave a live unrestricted Chromium tree. A stale session record may be cleaned only after verifying the exact process identity and policy owner; never delete unrelated firewall rules or cgroups.
9. Concurrent Browser sessions use separate IDs, listener ports, policy handles and process domains. One session cannot remove or widen another session's policy.

The guardian must have a narrow IPC/API: start session, query health, stop session. It must not accept arbitrary program paths, arbitrary allow-lists, arbitrary firewall expressions, or renderer-supplied policy. All privileged inputs are constructed and validated by trusted main-process code.

## 4. Platform implementation candidates (not yet selected)

These are candidate primitives for a focused native spike. The cited API documentation establishes that the primitives exist; it does not establish that the proposed combination covers every Chromium descendant or raw-network path.

### 4.1 Windows x64 — Windows Filtering Platform (WFP)

**Candidate:** use WFP Application Layer Enforcement (ALE) filters for the exact Chromium image identity, with explicit resource-assignment restrictions and a session-owned dynamic filter set.

- At `FWPM_LAYER_ALE_AUTH_CONNECT_V4` and `FWPM_LAYER_ALE_AUTH_CONNECT_V6`, match `FWPM_CONDITION_ALE_APP_ID` for each verified Chromium executable image. Permit only the session proxy loopback address + port; block all other outbound destinations and protocols.
- Microsoft documents that ALE authorization covers TCP `connect()`, first UDP packets sent to a unique remote address/port tuple, and outbound non-error ICMP messages. A permitted ALE flow carries subsequent traffic; any policy change must account for ALE reauthorization.
- At `FWPM_LAYER_ALE_RESOURCE_ASSIGNMENT_V4/V6`, deny raw socket/resource creation and any listening socket the Browser does not require. The proxy listener is in a different process and is not subject to the Chromium image filters.
- Enumerate every Chromium child image path used by the packaged Playwright browser. ALE's application identity is a normalized executable path, not a magical process-tree label. If a helper uses another executable, it needs a separately verified identity and matching rules; do not assume all descendants are covered by one path.
- Use a dedicated WFP sublayer/provider identity and filter ownership metadata. Remove only those filters on normal shutdown. The guardian must hold a Windows Job Object with kill-on-close semantics for the Chromium tree so loss of the guardian cannot leave an unfiltered browser alive after dynamic filters disappear.
- Test IPv4, IPv6, TCP, connected/unconnected UDP, ICMP, raw socket creation, DNS and all Chromium helper processes. Verify the precise behavior of ALE flow reuse and policy reauthorization. If a required path cannot be attributed to the Chromium image or blocked without a broad host rule, Windows Browser stays disabled.

**Risks / unresolved spike items:** WFP rules require appropriate elevation and service/driver lifecycle decisions. Confirm least-privilege installation, BFE availability, dynamic-session crash behavior, app identity for every packaged helper, UDP first-packet semantics, ICMP/raw-socket denial, and safe cleanup on upgrade/uninstall. Do not install a global block rule or alter Windows Defender Firewall policy outside the session-owned WFP sublayer.

### 4.2 macOS arm64 + x64 — Network Extension content filter

**Candidate:** a signed Network Extension content-filter system extension using `NEFilterDataProvider`, scoped in policy to the Chromium application/process identities.

- Use `NEFilterFlow` / `NEFilterSocketFlow` source identity metadata, including `sourceProcessAuditToken` and `sourceAppUniqueIdentifier`, to identify the process that originated a flow. Apple's documentation distinguishes the source app token from the source process token when a system process creates a connection on behalf of an app; neither value may be ignored.
- For each new Chromium TCP/UDP flow, default to drop unless the source executable identity belongs to the active Browser session and the remote endpoint is exactly the session proxy's loopback address and port. The filter must not trust only the app bundle ID if helper processes can have separate identities.
- Prove UDP behavior with actual datagrams, including unconnected UDP send operations. If a flow is attributed to a system resolver or another broker rather than the source Browser process, do not grant it a general DNS exception; force Chromium's DNS through the trusted proxy or deny it.
- Evaluate `NEFilterPacketProvider` only if the data-flow filter cannot deny a required raw/packet path with reliable process attribution. Packet filtering without reliable source-process identity is not sufficient for this per-process requirement.
- The extension must be embedded, signed, provisioned and notarized as required for Developer ID distribution. Installation/activation and removal must use supported System Extensions / Network Extension flows and explicit user approval. No silent system-wide content filter or tunnel is acceptable.
- On extension interruption, configuration removal or loss of policy health, fail the Browser session and terminate the Chromium tree. The app must verify that only its own filter configuration is disabled/removed at shutdown.

**Risks / unresolved spike items:** Apple requires the Network Extensions entitlement and a signed provisioning profile for applicable macOS Developer ID system-extension distribution. Verify the user's approval experience, app + extension Team ID/signing, notarization, audit-token behavior for Chromium subprocesses, TCP/UDP/raw protocol coverage, and crash/restart/upgrade cleanup on both architectures. A packet filter that cannot reliably identify Chromium must not be widened to all host traffic.

### 4.3 Linux x64 — cgroup v2 + eBPF (with raw-socket proof gate)

**Candidate:** put Chromium into a dedicated cgroup-v2 subtree before `exec` and attach session-specific cgroup BPF programs. Do not use process groups or PID polling as the enforcement boundary.

- Create a session cgroup under a manager-owned subtree. Start the Chromium executable from inside it; Linux cgroup v2 places a forked child in the forking process's cgroup. Keep the cgroup migration controls outside Chromium's writable permissions so the Browser cannot move itself out of the policy domain.
- Use `BPF_PROG_TYPE_CGROUP_SOCK_ADDR` hooks for `connect4`, `connect6`, `sendmsg4` and `sendmsg6` to reject direct TCP/UDP destination selection except the exact proxy tuple. Attach `BPF_PROG_TYPE_CGROUP_SKB` egress filtering as the packet-level enforcement layer, and test both IPv4 and IPv6. Socket hooks provide early rejection; packet-layer filtering is required as a separate proof point for paths that do not use normal connect/sendmsg calls.
- Allow only the exact proxy loopback endpoint. Do not exempt the entire loopback interface or local subnet. Proxy traffic must reach the host listener without giving Chromium an unrestricted route from its namespace/cgroup.
- Explicitly test raw IPv4/IPv6 sockets, ICMP, AF_PACKET, packet sockets, unconnected UDP, ancillary send paths, multicast, and any kernel capability available to Chromium. If the chosen cgroup hooks do not cover a path, add a separately reviewed network-namespace or packet-layer control. Do not mark Linux enforced merely because `connect()` tests pass.
- Use cgroup-v2 delegation only within a session subtree owned by the trusted guardian. The Kernel cgroup-v2 delegation model restricts moving a process across the delegation boundary when the required ancestor permissions are absent; the Browser must not be granted write access to a parent `cgroup.procs`, BPF maps, pinned objects or the guardian's control socket.
- Query kernel features and privileges at runtime. If cgroup v2, required BPF program/attach types, verifier support, required capabilities or the chosen proxy route are unavailable, fail closed. Do not silently invoke `sudo`, change a host-wide nftables/iptables chain, or create a persistent host-wide policy.
- The guardian must retain or pin the enforcement objects as designed and pair loss of enforcement with process-tree termination. Verify exactly what survives guardian crash and reboot; stale pinned objects/cgroups must be recoverable by an ownership-tagged cleanup path without touching unrelated objects.

**Risks / unresolved spike items:** kernel/BPF availability and permissions vary by distribution and kernel version. Prove raw/AF_PACKET behavior and cgroup egress coverage with actual listeners and packet capture. If a network namespace is needed for raw-socket containment, document how it is created without silently requiring unrestricted root or changing host routes; if this cannot be delivered safely for AppImage users, Linux Browser remains disabled.

## 5. Policy details and trust boundaries

- The proxy listener must be bound before the policy exception is installed, with the socket held open to prevent port reuse. The allowed port is not selected by Chromium or the renderer.
- Policy is a tuple of session ID, Chromium executable identity set, proxy address family/address, port, owner identity and expiry/health state. Every field is validated by the guardian.
- The Browser process tree cannot write the policy store, detach filters, edit BPF maps, access the guardian's privileged IPC, or control policy lifetime.
- The trusted proxy and guardian run outside the Browser process domain. Only the proxy performs upstream DNS and destination checks. The Browser process domain cannot contact the proxy's other management ports or unrelated local services.
- The proxy's local destination opt-in (if any) is an application-level user-consent policy and is not an exception to the OS boundary. The OS exception is only Chromium-to-proxy loopback traffic.
- Chromium flags such as `--disable-quic`, disabling non-proxied WebRTC UDP, proxy configuration and DNS policy remain useful defense in depth. They are not acceptance evidence for OS-level egress denial.
- Browser V1 and V2 must call the same native boundary interface. There is no V1-only or V2-only enforcement path and no test-only launcher in production exports.
- The Browser gate remains unconditional and unoverrideable until the selected backend returns a verified session handle. Environment variables, config files and renderer state cannot turn it on.

## 6. Required verification matrix

All evidence must identify the exact PR head SHA, OS version, architecture, kernel / system-extension / WFP version, test binary identity, and raw output or machine-readable listener counters.

| Test | Windows x64 | macOS arm64 + x64 | Linux x64 |
|---|---:|---:|---:|
| Full Browser process tree is attached before first instruction/network attempt | required | required | required |
| Direct IPv4 TCP listener receives zero connects | required | required | required |
| Direct IPv6 TCP listener receives zero connects | required | required | required |
| Direct IPv4 UDP listener receives zero datagrams | required | required | required |
| Direct IPv6 UDP listener receives zero datagrams | required | required | required |
| Unconnected UDP, DNS TCP/UDP, QUIC and WebRTC/STUN direct paths are blocked | required | required | required |
| Raw IP / ICMP / packet socket paths are blocked or proven unavailable | required | required | required |
| Chromium-to-exact-proxy loopback tuple works | required | required | required |
| Chromium cannot reach a second loopback port or private/LAN/link-local destination | required | required | required |
| HTTP, CONNECT and WebSocket through proxy still pass validation | required | required | required |
| Renderer/network-service/utility/crashpad descendants remain contained | required | required | required |
| Install failure / partial install / missing privilege fails before launch | required | required | required |
| Kill guardian / crash main / kill browser / restart / app upgrade cleans or preserves safe deny state | required | required | required |
| Two simultaneous sessions remain isolated; stopping one does not remove the other | required | required | required |
| Uninstall removes only open-bot-owned policy and leaves unrelated host policy unchanged | required | required | required |

For negative tests, count both listener accepts and received UDP packets on controlled IPv4 and IPv6 endpoints. A timeout alone is insufficient: record packet capture or equivalent kernel/filter telemetry to distinguish a blocked attempt from a test that never executed. Run controlled direct-socket probes from the actual Chromium process tree, not just from a separate Node test process.

Also run the existing Browser proxy SSRF tests and real Chromium redirect-to-loopback test. The proxy allow path must continue to work while a direct browser-to-loopback request to any other port is blocked. Test public-to-private redirect, mixed DNS answers and rebinding at the proxy boundary independently from OS-level direct egress.

## 7. Rollout and unsupported-platform behavior

1. Keep Browser V1 and V2 disabled on every platform until that platform's native implementation and full verification matrix are complete.
2. A platform that cannot safely install/verify the boundary is explicitly reported as **Browser unavailable on this OS/configuration**. Do not downgrade to proxy-only mode.
3. Implement and ship one OS backend at a time. A passing Linux implementation does not enable Browser on Windows or macOS, and vice versa.
4. Require signed and notarized macOS artifacts when the system extension requires it. Require an appropriately signed/installed Windows helper if the implementation needs a privileged service/driver. Document Linux capabilities and unsupported kernels before packaging.
5. Keep user-visible consent narrow, explain why the system permission is required, show whether the session is protected, and provide a supported way to disable Browser. Do not imply the filter protects other open-bot tools or the whole application.
6. Keep the fail-closed gate in release builds until independent review and exact-head runtime evidence are attached to the PR.

## 8. Decision requested from independent reviewers

This ADR intentionally does **not** select a final implementation. Reviewers should answer, with citations or reproducible evidence:

1. Does the Windows WFP ALE + resource-assignment proposal cover every TCP/UDP/raw/ICMP path when Chromium's child processes share an image identity? What extra layer is required?
2. Does macOS Network Extension expose a reliable source-process identity for every Chromium socket flow and UDP datagram, including brokered DNS and helper processes? Is packet-provider coverage necessary?
3. Does Linux cgroup-v2/eBPF cover raw sockets, AF_PACKET and all IPv4/IPv6 egress paths for descendants without a host-wide firewall change? What minimum kernel, BPF feature and privilege profile is acceptable for AppImage users?
4. Does the guardian lifetime design guarantee no live unfiltered Chromium process when the app or helper crashes?
5. Is the one-port loopback exception narrow enough, and can the Browser process be prevented from reaching any other local listener?

After these questions are resolved, amend the ADR with the chosen design and its explicit platform minimums. Only then start native implementation PRs. No reviewer approval of this document by itself authorizes enabling Browser.

## 9. References

### Repository
- [Issue #147 — process-level TCP/UDP egress boundary](https://github.com/openbot1/open-bot/issues/147)
- [PR #137 — Browser fail-closed proxy / SSRF stack](https://github.com/openbot1/open-bot/pull/137)
- [Current packaging matrix](https://github.com/openbot1/open-bot/blob/ad2ed4348f5f9315276b102a40da378fbe4460f5/docs/packaging.md)
- [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model)

### Windows
- [Windows Filtering Platform overview](https://learn.microsoft.com/en-us/windows/win32/fwp/)
- [Application Layer Enforcement (ALE)](https://learn.microsoft.com/en-us/windows/win32/fwp/application-layer-enforcement--ale-)
- [ALE layers, including AUTH_CONNECT UDP and raw-socket notes](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers)
- [WFP filtering conditions](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-conditions-available-at-each-filtering-layer)

### macOS
- [NEFilterDataProvider](https://developer.apple.com/documentation/networkextension/nefilterdataprovider)
- [NEFilterFlow source process and app identity](https://developer.apple.com/documentation/networkextension/nefilterflow)
- [NEFilterFlow sourceProcessAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken)
- [Handling TCP and UDP flow copying](https://developer.apple.com/documentation/networkextension/handling-flow-copying)
- [Network Extensions entitlement](https://developer.apple.com/documentation/BundleResources/Entitlements/com.apple.developer.networking.networkextension)
- [System Extensions](https://developer.apple.com/documentation/SystemExtensions)
- [Notarizing macOS software](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

### Linux
- [Linux cgroup v2 process inheritance and delegation](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [libbpf program types: cgroup connect/sendmsg and cgroup_skb ingress/egress](https://docs.kernel.org/7.0/bpf/libbpf/program_types.html)
- [systemd cgroup delegation](https://systemd.io/CONTROL_GROUP_INTERFACE/)

## 10. Current disposition

**P0 #147 remains OPEN / HOLD. Browser automation remains disabled.** This ADR is a proposal for independent review; it is not a native enforcement implementation, not an installation guide, and not evidence of zero egress. The only acceptable readiness transition follows platform-specific implementation, exact-head CI, real Chromium process-tree tests, independent Muse review and successful cleanup/crash verification.
