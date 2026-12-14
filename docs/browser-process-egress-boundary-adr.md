# ADR: Chromium process-tree network egress boundary

- **Status:** Proposed — requires independent security review before implementation
- **Issue:** [#147](https://github.com/openbot1/open-bot/issues/147)
- **Related implementation gate:** [PR #137](https://github.com/openbot1/open-bot/pull/137)
- **Date:** 2026-12-14
- **Scope:** Browser V1 and Browser V2 Playwright/Chromium processes on macOS arm64/x64, Windows x64, and Linux x64

> This is a design proposal, not implementation evidence. It does not enable Browser automation, install a firewall, change host-wide networking, or close P0 #147. Keep the unconditional fail-closed Browser guard until each supported platform passes the native acceptance matrix on an exact reviewed commit.

## 1. Context and observed launch path

The Browser proxy validates HTTP, HTTPS CONNECT, and WebSocket destinations. Chromium flags (including disabling QUIC and non-proxied WebRTC UDP) are defense in depth, not an operating-system boundary. A renderer, network-service, utility, crash handler, or other Chromium descendant that opens a socket outside the configured proxy could bypass application-level URL checks.

On the current #137 branch:

- Browser V1 and V2 use Playwright's `chromium.launch()`.
- The Playwright Chromium executable is separate from the Electron main executable.
- `launchPlaywrightBrowser()` calls `assertBrowserProcessEgressBoundaryReady()` before starting the local proxy or Chromium.
- The current boundary implementation intentionally throws because no native process-tree egress boundary is installed.
- The trusted HTTP/CONNECT/WebSocket proxy runs in the application process, outside the Chromium process tree. That separation should be retained.

The current #137 branch contains `packages/tools/src/browserProcessEgressBoundary.ts`, whose `assertBrowserProcessEgressBoundaryReady()` intentionally throws. This is the correct production behavior while no OS-enforced process-tree TCP/UDP boundary is verified. Do not replace it with a feature flag, environment variable, renderer setting, or proxy-only claim.

The committed packaging guide lists DMG (macOS arm64 + x64), NSIS (Windows x64), and AppImage (Linux x64). The Actions OS matrix is useful compile/test coverage, but a green platform smoke test does not prove that a native filter is installed, every Chromium descendant is contained, or a packaged artifact carries the required entitlement/service configuration.

## 2. Security objective and invariants

For one explicitly started Browser session, the OS must prevent the complete Chromium process tree from sending network traffic except to the exact session endpoint of the trusted local validation proxy. On Windows and macOS, that endpoint may be an exact loopback address and ephemeral port. On Linux, prefer a dedicated per-session veth endpoint because Chromium's `127.0.0.1` refers to its own network namespace, not the host-side proxy.

The design is acceptable only when all of these invariants hold:

1. **Contain before exec.** Install and verify the native boundary before Chromium executes its first instruction. Do not launch Chromium and move it into a restricted cgroup/job afterward; a child could connect during the race.
2. **Complete process tree.** Browser, renderer, network-service, utility, GPU, crash reporter, and every descendant must inherit or be explicitly identified by the enforcement domain. A helper executable not covered by policy is a bypass, not an acceptable exception.
3. **IPv4 and IPv6.** Block direct outbound TCP and UDP for both families. Include connected and unconnected UDP, DNS over UDP/TCP, QUIC, WebRTC/STUN, IPv4-mapped IPv6, multicast, and link-local paths.
4. **Raw and packet sockets.** Block raw IP, ICMP, AF_PACKET/packet sockets, promiscuous mode, and equivalent lower-level paths, or prove the OS capability model makes them unavailable to the Browser token. Do not infer coverage from TCP `connect()` tests.
5. **Single narrow proxy exception.** Chromium can reach only the exact trusted proxy endpoint for this session. Do not allow all of localhost, arbitrary loopback ports, RFC1918, link-local, multicast, host services, or a general default route.
6. **Proxy outside the restricted Browser domain.** The trusted proxy runs outside Chromium's enforcement domain. It resolves and validates upstream destinations itself, checks every redirect/CONNECT/WebSocket target, pins the validated IP, and is not an unrestricted tunnel.
7. **No external DNS bypass.** Chromium does not send direct DNS requests. DNS for proxied requests is performed by the trusted proxy's validated request path. A resolver or broker process attributed by the OS is not automatically trusted.
8. **Session scoped; no host-wide policy.** Install only rules for the dedicated Chromium identity/process domain and its proxy endpoint. Do not flush or rewrite the user's firewall, global routes, DNS configuration, or unrelated filters.
9. **Safe after guardian crash.** Loss of the Electron main process or native guardian must not remove a deny policy while Chromium descendants remain alive. Prefer a stale deny policy over a stale allow policy. If this cannot be guaranteed, the platform remains unsupported.
10. **Fail closed.** If install, read-back, identity attribution, policy health, cleanup, or crash recovery cannot be proved, Browser launch fails and the feature remains unavailable on that platform.
11. **No implicit consent.** Explain OS permissions and exact scope before installing a privileged helper or Network Extension. Do not introduce a persistent machine-wide firewall rule or system-wide VPN.

## 3. Common session contract

The native implementation may differ by OS, but it must implement this lifecycle:

1. Create an unguessable session ID and a proxy listener endpoint. Bind and retain the listener socket before installing an allow rule so the port cannot be taken between validation and listen. Windows/macOS may use an exact loopback tuple; Linux should use a dedicated host-side veth address/port.
2. Create the OS enforcement domain for the exact Playwright Chromium binary identity and all helper identities. Install default-deny rules and exactly one exception for the session proxy endpoint. Address families are explicit; absence of IPv6 protection is not treated as IPv6 disabled.
3. Read the policy back from the OS and verify the deny rules, proxy exception, owner/provider identity, process domain, and health status. An application-side boolean is not sufficient evidence.
4. Spawn Chromium inside the enforcement domain before it can execute or create children. Return an opaque session handle to Browser V1/V2 only after the OS confirms containment.
5. Verify the live process tree and each network-capable executable identity. Unknown or uncontained children cause the session to stop; they do not receive a broad allow rule.
6. Route every Browser HTTP, HTTPS CONNECT, and WebSocket request through the trusted proxy. The OS rule protects against direct sockets; the proxy independently enforces destination policy.
7. On normal stop, terminate Chromium first. Remove the proxy allow exception while keeping the deny policy active, wait until every contained process is gone, then remove only the session's deny objects and verify removal. Close the proxy listener last.
8. On app/guardian crash, keep the deny policy in force and recover using an ownership-tagged session record. Do not remove the deny policy merely because the controlling process exited. A stale deny may temporarily block a dedicated Browser binary; that is preferable to allowing a surviving process to egress.
9. Concurrent Browser sessions use separate IDs, proxy endpoints, policy handles, and process domains. Stopping one must not remove or widen another session's policy.
10. The guardian exposes only `startSession`, `queryHealth`, and `stopSession`. It does not accept renderer-supplied executable paths, arbitrary allow-lists, arbitrary firewall expressions, or policy lifetime choices.

## 4. Platform implementation candidates (not yet selected)

These candidates are grounded in documented OS primitives. Their existence does not prove that a particular Chromium build, helper process, or raw-network path is covered. Each needs a focused native prototype and independent review.

### 4.1 Windows x64 — Windows Filtering Platform (WFP)

**Candidate:** WFP Application Layer Enforcement (ALE) filters plus an explicit process-domain strategy for every Chromium descendant.

- At `FWPM_LAYER_ALE_AUTH_CONNECT_V4/V6`, match `FWPM_CONDITION_ALE_APP_ID` and the intended user identity. Permit only the session proxy address and port; block all other outbound connections. WFP documents that ALE authorization matches TCP `connect()`, the first UDP packet to a unique remote address/port tuple, and outbound non-error ICMP messages.
- At `FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V4/V6`, block inbound accepts and first inbound UDP/ICMP traffic for the Browser identity. At `FWPM_LAYER_ALE_AUTH_LISTEN_V4/V6`, block Browser listeners unless a separately reviewed use case exists.
- At `FWPM_LAYER_ALE_RESOURCE_ASSIGNMENT_V4/V6`, deny raw socket/resource creation and promiscuous-mode receive. Microsoft documents that raw TCP packets are treated similarly to UDP at ALE and that only the first raw-socket send/receive is filtered; therefore raw socket creation must be denied or backed by a lower-level packet filter.
- **Do not treat `ALE_APP_ID` as a process-tree identity.** It is a normalized executable path. The current Playwright Chromium binary is separate from Electron, but helper executables may have other paths. A path filter covers only paths actually matched. Before launch, enumerate the packaged Browser image set and prove every network-capable descendant is covered. If a helper can execute outside that set, use a separately reviewed AppContainer/package identity or a kernel process-domain callout; otherwise Windows Browser remains disabled.
- Split policy lifetime deliberately rather than putting both deny and allow rules in one dynamic session:
  1. Install a **persistent, provider-owned default-deny policy** for the dedicated Chromium image identity, managed by an open-bot guardian Windows service configured to auto-start. Microsoft documents that persistent WFP objects live until explicitly deleted and are re-added when BFE starts; if a persistent provider is associated with a service name, BFE only restores the provider's objects when that service is auto-start. The deny policy must remain active when the desktop UI or one guardian worker crashes.
  2. Add the exact per-session proxy exception as a **dynamic WFP object** owned by a separate guardian session. Microsoft documents that dynamic objects are automatically deleted when their owning WFP session ends. A guardian crash must therefore remove the temporary allow while leaving the persistent deny in force.
  3. Before starting a new Browser session, read back the persistent deny and verify no stale dynamic proxy exception remains. If a persistent deny is absent, if the guardian service is not healthy/auto-start, or if a dynamic allow can outlive its owner, Browser remains disabled.
- Explicitly test WFP filter arbitration/weight and sublayer precedence so the per-session allow permits only the exact proxy tuple and cannot override unrelated policy. Use stable provider/sublayer/filter ownership GUIDs; cleanup may delete only open-bot-owned objects. Read policy back from BFE before spawn and after cleanup.
- WFP's documented best practice is to use dynamic sessions for transient session objects because they are deleted on session teardown. The split above retains that cleanup property for the proxy allow without making the deny policy disappear with the desktop process.
- A Job Object with breakaway disabled and kill-on-close is useful for process lifecycle, but it does **not** replace network identity coverage. Assign the browser process to the job before resume and test child-process inheritance. If persistent deny cannot be retained independently of the desktop/guardian worker, Windows Browser remains disabled.

**Unresolved Windows spike items:** least-privilege installation/service model; BFE availability; persistent filter ownership/upgrade cleanup; complete Chromium child image inventory; whether AppContainer/package identity can be used without breaking Playwright; ALE flow reuse/reauthorization; UDP, ICMP, raw-socket and inbound listener coverage; and exact behavior after guardian/service crash. Do not alter unrelated Windows Defender Firewall policy or install a broad host-wide block.

### 4.2 macOS arm64 + x64 — Network Extension content filter

**Candidate:** a signed Network Extension content-filter system extension using `NEFilterDataProvider`, with policy scoped to Chromium flow identities.

- For each new `NEFilterFlow` / `NEFilterSocketFlow`, inspect `sourceAppIdentifier`, `sourceAppUniqueIdentifier`, `sourceAppAuditToken`, and `sourceProcessAuditToken`. Apple documents that the source-process audit token identifies the process that created the flow and may differ from the source-app audit token when a system process creates a connection on behalf of the app. Do not discard that distinction.
- Default to deny for identified Chromium app/process flows unless the remote endpoint is exactly the session proxy endpoint. If any relevant source identity is nil, ambiguous, or attributed to a broker, do not grant it a general DNS/network exception. Prove the identity for every Browser helper executable on both architectures.
- Exercise TCP and UDP flow decisions with real Chromium, including unconnected UDP sends, DNS, QUIC/WebRTC, IPv4/IPv6 and raw/packet paths. If `NEFilterDataProvider` cannot attribute or deny a required path, that path is not covered; a packet filter without reliable Chromium attribution is not automatically an acceptable substitute.
- Use the content-filter provider, not `NETransparentProxyProvider` as the deny boundary: Apple's documentation says returning false from `NETransparentProxyProvider.handleNewFlow` can let a flow proceed directly to its ultimate destination.
- Package and sign the extension with the Network Extensions / Content Filter capability. Use the supported Network Extension and System Extensions activation/removal flow and explicit user approval. Choose app-extension vs system-extension lifecycle deliberately; the provider must remain available for the full Browser session and its failure behavior must be tested.
- Keep the content-filter policy targeted to the dedicated Playwright Chromium identity. Other applications' traffic must remain unchanged. If the OS does not keep a blocking policy active when the provider exits, the provider must be supervised so that loss of health stops Chromium before filtering is lost; if that cannot be guaranteed, macOS Browser remains disabled.
- The control provider supplies policy to the data provider using the supported configuration path. Do not assume the data provider can use network, disk, or arbitrary IPC; Apple documents a restrictive sandbox for the data provider.

**Unresolved macOS spike items:** entitlement/provisioning and Developer ID distribution; user approval; source app/process audit-token behavior for Chromium helpers and brokered flows; TCP/UDP/raw protocol coverage; provider interruption/default verdict behavior; app logout, OS sleep, crash/restart, upgrade and uninstall behavior; and proof that unrelated host apps are not blocked. A filter that fails open on provider loss is not acceptable.

### 4.3 Linux x64 — cgroup v2 + eBPF + per-session network namespace

**Candidate:** create a dedicated network namespace and a manager-owned cgroup-v2 subtree before exec. Use eBPF for process-scoped socket and packet policy; use a per-session veth path to expose only the host-side proxy listener.

- Create a network namespace per Browser session with loopback and one dedicated veth pair. Do not configure a default route to the Internet. The only permitted route is to the host-side proxy address and port. Bind the existing trusted proxy to that per-session host-side address for the duration of the session; do not expose it on all host interfaces.
- Add a per-session, ownership-tagged policy on the dedicated veth interface that allows only TCP to the proxy listener and drops other packets arriving from that interface. The policy must be narrowly tied to the veth/interface identity and removed on cleanup; do not enable IP forwarding, add a system-wide NAT rule, flush nftables/iptables, or modify global routes/resolvers. If the required veth-specific rule cannot be installed and verified without broad host changes, Linux Browser remains disabled.
- Put Chromium in a dedicated cgroup-v2 subtree **before exec**. Linux cgroup v2 places newly created processes in the cgroup of their parent at fork; the manager-owned parent and permissions must prevent the Browser from migrating itself or descendants outside the enforcement subtree.
- Use `BPF_PROG_TYPE_CGROUP_SOCK_ADDR` hooks for `connect4`, `connect6`, `sendmsg4`, and `sendmsg6` to reject non-proxy TCP/UDP destinations. Attach `BPF_PROG_TYPE_CGROUP_SKB` egress filtering as a packet-level backstop. Test each hook on the minimum supported kernels and on the actual Playwright Chromium tree.
- Deny creation of raw/packet sockets by dropping `CAP_NET_RAW` and `CAP_NET_ADMIN` from the Browser execution credentials, and use the network namespace/veth boundary as defense in depth. Explicitly test `AF_INET`/`AF_INET6` raw sockets, ICMP, `AF_PACKET`, packet sockets, multicast, unconnected UDP and IPv4/IPv6 egress. If the Chromium sandbox or runtime requires a capability, do not grant it silently; document the minimum and re-evaluate the boundary.
- Pin BPF links/objects under an open-bot-owned bpffs path or retain them in a supervisor whose lifetime outlasts Chromium. Verify that guardian crash cannot detach egress denial while descendants remain. Use `cgroup.kill` where supported to terminate the entire cgroup tree; cleanup only after the cgroup is empty. Stale pinned policy is safer than removing filters while a browser process survives.
- Query kernel, cgroup-v2, BPF attach-type, verifier, capability and namespace support at runtime. Do not silently invoke `sudo`, switch to proxy-only mode, or run Browser as root with Chromium `--no-sandbox`.

**Unresolved Linux spike items:** minimum kernel/BPF feature set; cgroup-v2 availability and delegation under systemd/user sessions; pinned-link crash/reboot cleanup; raw/AF_PACKET behavior under the chosen capability set; veth-only filtering without host-wide firewall changes; Chromium sandbox compatibility; and exact behavior on the supported AppImage distributions. If any required control is missing, Browser remains disabled on that host.

## 5. Policy details and trust boundaries

- The proxy listener must be bound before the allow exception is installed, with its socket held open to prevent port reuse. The allowed endpoint is generated by the guardian; it is not selected by Chromium or the renderer.
- The policy tuple is session ID, Chromium executable/process identity set, proxy address family/address/port, OS owner identity, provider GUID, and health state. Every field is validated by trusted main-process/guardian code.
- The Browser process tree cannot edit the policy store, detach filters, edit BPF maps, access privileged IPC, alter namespace/cgroup membership, or control policy lifetime.
- The trusted proxy and guardian run outside the Chromium enforcement domain. Only the proxy performs upstream DNS and destination checks. The Browser domain cannot reach the proxy's management endpoints or unrelated local services.
- The proxy's local destination opt-in, if any, remains an explicit application-level user-consent policy. It is not an exception to the OS boundary: the OS allows only Browser-to-proxy traffic; the proxy still decides whether an upstream target is permitted.
- Chromium flags such as `--disable-quic`, disabling non-proxied WebRTC UDP, proxy configuration and DNS policy remain useful defense in depth, not OS-level evidence.
- Browser V1 and V2 must call the same native boundary interface. No test-only launcher or environment override may enter production exports.
- If open-bot runs as root or cannot keep Chromium's own sandbox enabled, Browser must remain disabled. A process-egress filter is not a substitute for Chromium's sandbox.

## 6. Required verification matrix

Evidence must identify the exact source/artifact SHA, OS version, architecture, kernel / Network Extension / WFP version, Chromium version and executable identities, policy owner/session ID, and raw listener counters or OS filter telemetry.

| Test | Windows x64 | macOS arm64 + x64 | Linux x64 |
|---|---:|---:|---:|
| Policy installed and read back before first Chromium instruction/network attempt | required | required | required |
| Every Browser/renderer/network-service/utility/GPU/crashpad child is contained | required | required | required |
| Direct IPv4 TCP listener receives zero connections | required | required | required |
| Direct IPv6 TCP listener receives zero connections | required | required | required |
| Direct IPv4 UDP listener receives zero datagrams | required | required | required |
| Direct IPv6 UDP listener receives zero datagrams | required | required | required |
| Unconnected UDP, DNS TCP/UDP, QUIC and WebRTC/STUN direct paths are blocked | required | required | required |
| Raw IP / ICMP / AF_PACKET / packet-socket paths are denied or proved unavailable | required | required | required |
| Only the exact session proxy endpoint is reachable | required | required | required |
| A second loopback port, LAN/private/link-local/metadata destination is unreachable | required | required | required |
| HTTP, HTTPS CONNECT and WebSocket through the proxy still pass destination validation | required | required | required |
| Install failure / partial install / missing privilege fails before Chromium launch | required | required | required |
| Main-process crash, guardian crash, Browser crash and forced termination preserve safe deny state | required | required | required |
| Restart, upgrade, uninstall and stale-policy recovery remove only open-bot-owned state | required | required | required |
| Two concurrent sessions stay isolated; stopping one does not affect the other | required | required | required |
| Unrelated applications' traffic and host firewall/routing configuration remain unchanged | required | required | required |

For negative tests, count both listener accepts and UDP packets at controlled IPv4 and IPv6 endpoints. A timeout alone is insufficient: record packet capture or equivalent OS filter telemetry to distinguish a blocked attempt from a test that never executed. Run controlled direct-socket probes from the actual Chromium process tree, not from a separate Node process. Record process identities and parent/child relationships without collecting secret-bearing command lines or environment blocks.

Also run the existing Browser proxy SSRF tests and real Chromium redirect-to-loopback test. The proxy allow path must still work while direct Browser-to-loopback on every other port is blocked. Test public-to-private redirect, mixed DNS answers and rebinding at the proxy boundary independently from OS-level direct egress.

## 7. Rollout and unsupported-platform behavior

1. Keep Browser V1 and V2 disabled on every platform until that platform's native implementation and full verification matrix are complete.
2. A host that cannot install or verify the boundary is explicitly reported as **Browser unavailable on this OS/configuration**. Do not downgrade to proxy-only mode.
3. Implement and ship one OS backend at a time. A passing Linux implementation does not enable Browser on Windows or macOS, and vice versa.
4. Include native helper/extension entitlement, signing, notarization, installer, service upgrade and uninstaller cleanup in artifact acceptance. CI source tests are not substitutes for packaged native execution.
5. Obtain explicit user approval for the exact OS permissions and describe the scope. Show whether the Browser session is protected and provide a supported disable path; do not imply the filter protects other tools or the whole application.
6. Keep the fail-closed guard in release builds until independent review and exact-head native runtime evidence are attached to the PR.

## 8. Decision requested from independent reviewers

This ADR intentionally does **not** select a final implementation. Reviewers should answer with citations or reproducible native evidence:

1. Does Windows WFP ALE + resource-assignment cover every TCP/UDP/raw/ICMP path for the packaged Chromium process tree? Is AppContainer/package identity or a process-domain callout required for helper executables, and can persistent deny rules be maintained safely?
2. Does macOS Network Extension expose reliable source-process/app identity for every Chromium socket flow and UDP datagram, including system-brokered DNS? What happens to policy when the data provider crashes, logs out or is upgraded?
3. Does Linux cgroup-v2/eBPF plus the per-session network namespace/veth cover raw sockets, AF_PACKET and every IPv4/IPv6 egress path without host-wide firewall changes? What kernel, BPF, cgroup and privilege minimum is acceptable for AppImage users?
4. Does the guardian lifetime design guarantee that no live unfiltered Chromium process exists after main-process or guardian crash?
5. Is the proxy exception limited to one session endpoint, and can Browser processes reach any other local listener?
6. Can all three platforms preserve Chromium's own sandbox and operate without running open-bot as Administrator/root?

After these questions are resolved, amend the ADR with the selected design and explicit platform minimums. Only then start native implementation PRs. Approval of this document alone does not authorize enabling Browser.

## 9. References

### Repository
- [Issue #147 — process-level TCP/UDP egress boundary](https://github.com/openbot1/open-bot/issues/147)
- [PR #137 — Browser fail-closed proxy / SSRF stack](https://github.com/openbot1/open-bot/pull/137)
- [Packaging targets and native build requirements](packaging.md)
- [Cross-platform security boundary runbook](CROSS-PLATFORM-SECURITY-BOUNDARY-VERIFICATION.md)
- [Production security model](PRODUCTION-SECURITY.md)

### Windows
- [Windows Filtering Platform overview](https://learn.microsoft.com/en-us/windows/win32/fwp/)
- [Application Layer Enforcement (ALE)](https://learn.microsoft.com/en-us/windows/win32/fwp/application-layer-enforcement--ale-)
- [ALE layers, including UDP and raw-socket semantics](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers)
- [WFP filtering conditions](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-conditions-available-at-each-filtering-layer)
- [WFP object lifetime: static, dynamic and persistent objects](https://learn.microsoft.com/en-us/windows/win32/fwp/object-management)
- [WFP best practices for dynamic sessions and crash cleanup](https://learn.microsoft.com/en-us/windows/win32/fwp/best-practices)

### macOS
- [NEFilterDataProvider](https://developer.apple.com/documentation/networkextension/nefilterdataprovider)
- [NEFilterFlow source app and process identity](https://developer.apple.com/documentation/networkextension/nefilterflow)
- [NEFilterFlow sourceProcessAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken)
- [NEFilterFlow sourceAppUniqueIdentifier](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceappuniqueidentifier)
- [NETransparentProxyProvider direct-flow behavior](https://developer.apple.com/documentation/networkextension/netransparentproxyprovider)
- [Network Extension provider deployment](https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment)

### Linux
- [Linux cgroup v2 process inheritance, delegation and cgroup.kill](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [libbpf cgroup connect/sendmsg and cgroup_skb ingress/egress program types](https://docs.kernel.org/7.0/bpf/libbpf/program_types.html)
- [eBPF cgroup socket-address hooks](https://docs.ebpf.io/linux/program-type/BPF_PROG_TYPE_CGROUP_SOCK_ADDR/)

## 10. Current disposition

**P0 #147 remains OPEN / HOLD. Browser automation remains disabled.** This ADR is a proposal for independent security review; it is not a native enforcement implementation, installation guide, or proof of zero egress. Readiness requires a selected and independently reviewed platform design, exact-head CI, real Chromium process-tree tests, crash/cleanup verification, and independent Muse acceptance on every supported OS.
