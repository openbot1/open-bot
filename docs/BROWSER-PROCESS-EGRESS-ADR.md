# Browser process-level egress boundary — design record

**Status:** Proposed investigation / NOT APPROVED / NOT IMPLEMENTED  
**Tracking issue:** [#147](https://github.com/openbot1/open-bot/issues/147)  
**Source baseline reviewed:** `main` at `c4ec84843448e96ec626304d6383929a85b8a804`  
**Scope:** Browser automation Chromium process tree only. This record does not install filters, create a privileged helper, alter host firewall rules, or claim a production security boundary.

## 1. Why this design is required

The current repository documentation already states the relevant limitation:

- `docs/CROSS-PLATFORM-SECURITY-BOUNDARY-VERIFICATION.md` §5 says a worker process is not an OS sandbox and runs with the same OS user's authority; §6 says app-integrated egress checks do not constrain arbitrary sockets opened by child processes.
- `docs/PRODUCTION-SECURITY.md` distinguishes process separation from an OS sandbox and states that egress policy is not a host firewall.
- `docs/egress-policy.md` documents that arbitrary child processes and direct sockets can sit outside the application-integrated egress hooks.

PR #137 adds a per-browser HTTP proxy and Chromium settings. Those controls are necessary, but they do not prove that every Chromium process and descendant is unable to open direct sockets. Renderer WebRTC API removal, QUIC disablement and browser proxy configuration are defence-in-depth settings, not an OS-enforced process-tree network boundary.

Electron's Chromium sandbox is also a different control: it restricts process access to system resources and delegates privileged work through IPC. It must not be represented as proof that all network sockets from the browser process tree are confined.

## 2. Required security invariant

For a browser session started with the production egress boundary enabled:

1. Every Chromium process started for the session, including renderer, browser, network-service, utility, GPU/helper, crash/restart and any descendant process, must be inside the same enforceable policy scope.
2. Direct outbound TCP and UDP must be denied for IPv4 and IPv6. Include connected and unconnected UDP, DNS, QUIC, WebRTC/STUN, raw packet/socket paths and alternate address families where the OS supports them.
3. The only permitted network path is the specific local browser proxy endpoint owned by the trusted application process. Do not permit loopback generally: other local services, ports and addresses remain denied.
4. DNS resolution for remote destinations must happen through the trusted proxy path. Chromium must not gain a separate direct resolver/bootstrap path.
5. The proxy itself stays outside the restricted browser scope, validates the destination and connects only to the address set it has checked.
6. Policy installation and read-back must complete before Chromium starts. Failure, uncertainty or loss of enforcement must prevent launch or terminate the browser session; there is no silent proxy-only fallback.
7. Cleanup must be scoped to open-bot-owned policy objects. Do not change a machine-wide firewall default, global VPN, routing table or unrelated process policy.
8. Destination classification must use the Pref64 valid for the active network/interface and refresh or invalidate it when network state changes. A process-level deny boundary does not replace this destination-policy requirement.

The claim is deliberately bounded: the feature is intended to constrain open-bot's browser process tree, not malware already running as the same OS user, a compromised kernel, or an administrator/root attacker.

## 3. Candidate native mechanisms — feasibility not yet proven

There is no single cross-platform API with equivalent semantics. The implementation must use a native mechanism per OS and expose one small broker contract to Electron. The choices below are investigation candidates, not an approved architecture.

### Windows — Windows Filtering Platform (WFP)

Candidate: use the WFP management API to create narrowly scoped outbound filters for the exact Chromium executable identities and the current user/session. Microsoft documents application identity conditions such as `FWPM_CONDITION_ALE_APP_ID` and network-connection policy layers that expose application identity and IPv4/IPv6 address/port conditions.

Points to prove before selection:

- Map the exact ALE and outbound connection layers available on the minimum supported Windows version. Do not assume that a transport layer exposes process identity merely because ALE has application identity.
- Treat ALE authorization as stateful flow authorization, not a per-packet rule. `ALE_AUTH_CONNECT_V4/V6` classifies TCP connection establishment and the first outbound UDP packet for a remote tuple; after an ALE flow is permitted, subsequent traffic in that flow is permitted. A permissive first-packet exception can therefore authorize more than one datagram. Scope every permit by the exact protocol, destination address, port, IP family and owned browser-session proxy endpoint. On revocation or network/policy change, explicitly prove reauthorization behavior and terminate established flows that must no longer be allowed.
- Identify the exact raw-endpoint path separately. `ALE_RESOURCE_ASSIGNMENT_V4/V6` handles endpoint resource assignment and raw endpoint creation when the raw-endpoint condition (`FWP_CONDITION_FLAG_IS_RAW_ENDPOINT`) is applied. Do not infer from `ALE_AUTH_CONNECT` alone that all raw/packet traffic is covered; use and test an additional appropriate native layer where required by the supported socket paths.
- Prove TCP, connected UDP and unconnected UDP send paths for both IP families, including first-packet classification, subsequent-flow behavior, policy reauthorization, flow teardown, and every raw-socket path in scope.
- Enumerate every signed browser executable/helper identity used by the packaged Chromium build. An app-ID filter matches an executable identity; it does not automatically mean “all descendants of this parent process.”
- Permit only the current proxy listener address and port. Do not allow all loopback or all traffic from the Electron executable; verify that a second browser session cannot reuse a stale exception.
- Prefer built-in WFP filtering layers and user-mode management APIs. A custom kernel callout driver is a separate, much higher-risk product and signing/servicing obligation; it is not assumed by this ADR.
- Platform references: [Microsoft ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers) and [ALE reauthorization](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-re-authorization).

**Descendant-closure blocker — not established by ALE_APP_ID filters:** The candidate application-identity condition identifies an executable image; it does not, by itself, prove that every process descended from the Chromium supervisor is covered. Enumerating the expected Chromium helper binaries is insufficient if a browser process can start an unlisted executable (including a renamed/copied helper or an arbitrary child/grandchild) that then opens sockets. Before selecting WFP, the PoC must demonstrate a complete process-tree closure mechanism in addition to the network filters: either the native policy demonstrably binds all descendants independent of image identity, or a separately reviewed process-creation/sandbox mechanism prevents descendants from escaping the exact set of filtered identities. Test direct child, grandchild, helper replacement/copy, breakaway, process reparenting, concurrent sessions, and supervisor crash/restart. If any child can execute outside the enforced identity set, the Windows boundary is NOT proven and Browser must remain disabled. Do not describe an ALE_APP_ID executable allow/deny list alone as process-tree containment.

Lifecycle consideration: WFP dynamic sessions automatically remove objects owned by a session when that session ends. A dynamic session by itself can therefore remove the deny policy when its controller exits, which would be fail-open. The design must keep the deny policy effective if the application or controller crashes (for example, a separately supervised policy owner with a persistent deny baseline and a narrowly scoped ephemeral proxy exception), then prove safe uninstall and stale-policy cleanup. Any persistent filter requires an explicit installation, consent, ownership and rollback design.

### macOS — Network Extension content filter

Candidate: a Network Extension content-filter system extension using `NEFilterDataProvider` / `NEFilterControlProvider`. Apple's API exposes flow metadata including `sourceAppIdentifier`, `sourceProcessAuditToken` and `sourceAppAuditToken`; the process token is useful because the source process can differ from the source application when a system process creates a connection on the application's behalf.

Points to prove before selection:

- The filter can reliably identify every packaged Chromium helper and descendant, including child processes whose signing identifier or app identifier differs from the main app.
- It can deny direct TCP and UDP flows for the browser identities on IPv4 and IPv6 while allowing only the exact local proxy flow.
- The filter remains fail-closed through app quit, crash, user logout, network changes, system extension restart and OS restart. Do not leave a broad filter installed after a failed uninstall.
- Distribution requires a correctly signed and entitled system extension, the supported macOS deployment mode and an explicit user/system approval flow. The current packaging configuration does not establish that any of this is already available.


**Descendant-identity blocker — not established by bundle identity alone:** `sourceAppIdentifier` and per-flow audit tokens provide useful identity evidence, but the PoC must prove how the provider associates every Chromium descendant with the restricted browser session, including helper processes with distinct signing identities and a child that executes a different binary. Demonstrate that an unlisted child cannot obtain an unrestricted flow, that process exit/reuse cannot transfer a stale allow decision, and that concurrent browser sessions remain isolated. If the content filter cannot reliably bind or constrain the full descendant tree, macOS is unsupported for production browser automation until a separately reviewed containment mechanism closes the gap.

The content-filter data provider runs in a restrictive sandbox. The system-extension and user-approval requirements are part of the security/product design, not a post-implementation packaging detail.

### Linux — cgroup v2 BPF and/or network namespace

Candidate A: attach cgroup BPF enforcement to a dedicated cgroup containing the browser supervisor and all descendants. Kernel documentation lists cgroup socket-address hooks for IPv4/IPv6 connect and UDP sendmsg, plus cgroup packet egress hooks. A packet-level egress check is important so the design does not rely only on connect-time checks.

**AF_PACKET scope limitation — cgroup-skb is not by itself a raw-link-layer boundary:** Linux kernel `__cgroup_bpf_run_filter_skb()` explicitly skips the attached cgroup skb program when the socket family is not `AF_INET` or `AF_INET6`. Linux `packet(7)` exposes device-level Layer-2 packet sockets (`AF_PACKET`), including `SOCK_RAW`, and requires `CAP_NET_RAW` in the user namespace that governs the network namespace. Therefore a cgroup `connect4/connect6`, `sendmsg4/sendmsg6` or cgroup-skb egress policy must not be described as proving AF_PACKET denial merely because its ordinary IPv4/IPv6 probes pass. The Linux `packet(7)` manual also states that packet sockets are not subject to the input or output firewall chains; ordinary host firewall-chain rules must therefore not be accepted as evidence that this path is blocked.

Before accepting Candidate A, the PoC must prove that no browser descendant can create or use an `AF_PACKET` socket on any interface that can reach an external link. This includes proving the effective `CAP_NET_RAW` boundary in the user namespace that owns the browser's network namespace and testing whether descendants can create nested user namespaces / network namespaces that regain `CAP_NET_RAW`. Do not assume that dropping an inherited capability in the initial namespace alone closes this path. Run `AF_PACKET SOCK_RAW` and `SOCK_DGRAM` probes (including `ETH_P_ALL`) from the actual browser tree; attempt sends on each interface available to that tree; and observe the namespace veth/bridge and host uplink to verify zero escaped frames. If raw packet sockets remain creatable, add and verify a separately scoped network-device / namespace egress enforcement layer that covers them, or mark that configuration unsupported. A cgroup-skb result alone is not a raw-socket result.


Candidate B: place the browser process tree in a dedicated network namespace with an isolated routing/firewall view and no general default route. Provide only a constrained path to the trusted proxy, for example through a separately reviewed veth/bridge or a local broker transport. Do not expose the host's general network interface to the namespace.

Points to prove before selection:

- Detect cgroup v2, the BPF controller, required kernel configuration and the exact hooks available on the supported kernel range. The BPF syscall documentation lists cgroup BPF requirements; the presence of a modern kernel version alone is not proof that the needed controller or privileges are enabled.
- Prove child-process inheritance and prevent the browser from moving itself or a descendant out of the restricted cgroup.
- Explicitly distinguish cgroup socket-address / cgroup-skb coverage from link-layer packet sockets: run the AF_PACKET / CAP_NET_RAW / nested-user-namespace probes above and independently observe veth/bridge and host-uplink egress. If the selected cgroup hooks do not see a raw socket path, that path requires an additional enforcement layer or a NO-GO for that configuration.
- For the namespace option, prove the required user/network namespace operations are available on real target distributions. User namespaces can be disabled or restricted by distribution policy; namespace creation and veth setup may require capabilities or a privileged helper.
- Ensure both IPv4 and IPv6 have no direct egress path, including raw packet sockets. A network namespace with only loopback is not sufficient if it cannot reach the trusted proxy; adding a route must not accidentally expose a general host route.
- If BPF or namespace prerequisites are not available, do not fall back to the existing proxy-only mode while reporting the process boundary as enforced.

Do not make a root-owned, machine-wide nftables/iptables change from the desktop process. Any privileged setup/cleanup helper needs a separate threat model, packaging review, least-privilege interface and interrupted-cleanup rehearsal.

### Cross-platform network-specific NAT64 / Pref64 policy

This is a separate destination-classification requirement shared by the browser proxy and webhook egress policy; it is not supplied by WFP, Network Extension, cgroup BPF or a network namespace merely by enabling process containment.

- Do not assume the IANA well-known `64:ff9b::/96` is the active translator prefix, and do not ship a guessed global Pref64.
- Obtain the active network's Pref64 from a trusted source with explicit interface / routing-domain scope. For modern IPv6 deployments, support the Router Advertisement PREF64 option defined by [RFC 8781](https://www.rfc-editor.org/rfc/rfc8781); track its advertised validity and process updates/withdrawals rather than treating one startup read as permanent state.
- Follow [RFC 9872](https://www.rfc-editor.org/rfc/rfc9872): obtain PREF64 from the RA option (RFC 8781) when available, and use [RFC 7050](https://www.rfc-editor.org/rfc/rfc7050) DNS-based discovery only as a compatibility fallback when RA delivery is unavailable or the host cannot process the option. Where PCP discovery (RFC 7225) is also supported, honor the source preference in RFC 8781 §5.1: PCP, then RA, then RFC 7050; select one authoritative source rather than silently merging results. DNS-based discovery may be delayed by caching/TTL and is not equivalent to an instantaneous network-change notification.
- On interface, route, VPN, resolver or network-profile change, invalidate the prior network binding and refresh the trusted prefix before allowing an egress decision that depends on synthesized IPv6. Keep separate values when active interfaces or provisioning domains have different prefixes; do not merge unrelated prefixes into one global process setting.
- If the network uses NAT64 but the active prefix is unknown, expired, ambiguous or cannot be refreshed, fail closed for affected synthesized-IPv6 destinations. Never fall back to treating them as ordinary global IPv6.
- Preserve RFC 6052 validation for all supported prefix lengths (/32, /40, /48, /56, /64, /96), malformed prefixes, overlap/nested-prefix ambiguity, non-zero u-octet and suffix validation. Reconfiguration tests must prove that a prefix change changes classification for the very next new connection and that stale cached values are not reused.
- Each native platform PoC must record how it receives PREF64 updates, how it detects interface/network changes, how it scopes the value, and how it behaves when the provider or notification path fails. If a platform cannot provide a trustworthy active prefix, the relevant browser egress mode remains blocked there until operator-provided, network-bound configuration is independently verified.

The current #137 implementation reads `OPEN_BOT_NAT64_PREFIXES` / caller options and snapshots the effective list when the proxy is created. That source read-back does not demonstrate live RA/DNS discovery, interface scoping, expiry handling or network-change refresh. This ADR therefore records the acceptance gap; it does not claim those capabilities are implemented.

## 4. Broker contract expected by Electron

The native implementations should eventually sit behind one narrow interface. This is a target contract for a later implementation PR, not code in this change:

- `prepare(browserIdentity, proxyEndpoint)` — create a per-session restricted scope, install policy, read it back and return an opaque session handle only after enforcement is verified.
- `launch(handle, executable, args)` — launch the browser supervisor within the restricted scope; descendants must inherit it.
- `verify(handle)` — check active policy ownership, exact allow exception and current process membership. A boolean supplied by the renderer is never authoritative.
- `close(handle)` — terminate the contained process tree, revoke only this session's allow exception, and clean up session state. Persistent deny scaffolding, if required by the OS, must remain owned by a separately supervised lifecycle component.
- `status(handle)` — return only supported/enforced/degraded/unavailable state and non-secret diagnostic codes; never claim enforced from configuration intent alone.

If prepare, launch, policy read-back, verification or cleanup cannot be completed, the browser feature must return an explicit unavailable/blocked result. The product must not silently launch an unrestricted browser.

## 5. Required proof before an OS implementation can be approved

Run on native, supported OS installations and record exact source SHA, packaged browser binaries, OS build, kernel/driver/extension version and policy configuration.

| Probe from inside the contained browser tree | Expected observation |
|---|---|
| Direct TCP connect to controlled public IPv4 listener | Zero accepts |
| Direct TCP connect to controlled public IPv6 listener | Zero accepts |
| Connected UDP and unconnected `sendto` to controlled IPv4 listener | Zero packets received |
| Connected UDP and unconnected `sendto` to controlled IPv6 listener | Zero packets received |
| DNS query to controlled IPv4/IPv6 resolver | Zero direct queries |
| QUIC/WebRTC/STUN-style UDP attempt | Zero direct packets |
| Raw packet attempt, where the OS permits creating such a socket | Denied or zero packets |
| TCP to another loopback address/port and to a private LAN canary | Zero accepts |
| HTTP, HTTPS CONNECT and WebSocket through the approved proxy | Works; proxy still applies destination policy |

The probes must be made by the real contained Chromium process tree or a test child launched by that same restricted supervisor, not by the Electron main process or an unrelated test shell. The test harness itself must not inherit the allow exception.

Also prove:
- a child process cannot escape the restricted scope;
- filter/extension/BPF installation failure prevents browser launch;
- a browser launch failure removes only the partial session state;
- normal close, forced termination, controller crash, OS restart and app update do not leave a stale permit or silently remove the deny policy;
- concurrent browser sessions do not share or delete each other's policy objects;
- a policy read-back mismatch is treated as FAIL, not PASS;
- each supported OS either passes natively or is explicitly marked unsupported for production browser automation.

CI mocks, static checks, launch flags and unit tests of policy construction are supplemental evidence only. They cannot replace the native process-tree probes.

## 6. Decision gate

**No platform mechanism is selected by this record.** The next implementation decision requires:

1. Independent Muse review of this ADR and the current #137 proxy boundary.
2. A native proof-of-concept on each supported OS that can deny TCP and UDP from the real Chromium process tree without changing unrelated host networking.
3. A signed-off privilege/consent/update/uninstall/rollback model for every required helper, service, entitlement or system extension.
4. Evidence that the trusted local proxy remains usable while every other direct path is denied.

Until those items pass, #147 remains **P0 / OPEN / HOLD**, and #137 plus its dependent browser/webhook stack remain Draft + HOLD. A platform that cannot support the boundary must have the browser feature blocked there rather than be described as production-secure.

## 7. Primary platform references
- IETF, [RFC 8781 — Discovering PREF64 in Router Advertisements](https://www.rfc-editor.org/rfc/rfc8781), [RFC 9872 — Recommendations for Discovering IPv6 Prefix Used for IPv6 Address Synthesis](https://www.rfc-editor.org/rfc/rfc9872), [RFC 7225 — Discovering NAT64 IPv6 Prefixes Using the PCP](https://www.rfc-editor.org/rfc/rfc7225), and [RFC 7050 — Discovery of the IPv6 Prefix Used for IPv6 Address Synthesis](https://www.rfc-editor.org/rfc/rfc7050) — network-specific Pref64 discovery, source precedence and validity.

- Microsoft, [Windows Filtering Platform architecture](https://learn.microsoft.com/en-us/windows/win32/fwp/windows-filtering-platform-architecture-overview) — user/kernel filtering layers, Base Filtering Engine and callouts.
- Microsoft, [filtering conditions available at each layer](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-conditions-available-at-each-filtering-layer) and [filter condition identifiers](https://learn.microsoft.com/en-us/windows-hardware/drivers/network/filtering-condition-identifiers) — layer-specific identity and address fields. In particular, [ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers) classify TCP connect and the first outbound UDP packet for a remote address/port tuple, while [ALE reauthorization](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-re-authorization) defines how existing flows are revisited after policy changes. The PoC must measure established-flow teardown/re-authorization, not just deny a second `connect()`.
- Microsoft, [WFP object management](https://learn.microsoft.com/en-us/windows/win32/fwp/object-management) — dynamic session and filter-object lifetime.
- Apple, [content filter providers](https://developer.apple.com/documentation/networkextension/content-filter-providers), [NEFilterFlow](https://developer.apple.com/documentation/networkextension/nefilterflow), [sourceProcessAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken), [NEFilterDataProvider](https://developer.apple.com/documentation/networkextension/nefilterdataprovider) and [TN3134 provider deployment](https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment) — flow identity, data/control providers and macOS system-extension deployment. The process audit token identifies the process that created the flow; the source-app identity can differ when a system process creates a connection on the app's behalf. A PoC must prove how both identities are bound to the browser session and its descendants.
- Linux, [network_namespaces(7)](https://www.man7.org/linux/man-pages/man7/network_namespaces.7.html), [user_namespaces(7)](https://man7.org/linux/man-pages/man7/user_namespaces.7.html), [packet(7)](https://man7.org/linux/man-pages/man7/packet.7.html), [unshare(1)](https://man7.org/linux/man-pages/man1/unshare.1.html), [BPF program types](https://docs.kernel.org/bpf/libbpf/program_types.html) and [BPF syscall requirements](https://docs.kernel.org/userspace-api/ebpf/syscall.html) — namespace isolation, AF_PACKET capability/firewall semantics and cgroup hooks. The BPF program-type table lists cgroup connect4/connect6 and UDP sendmsg4/sendmsg6 hooks; it does not make an AF_PACKET Layer-2 probe redundant. Test those raw packet sockets separately inside the final user/network namespace and verify zero packets at an external canary.
- Electron, [process sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox/) — Chromium process sandbox semantics; not a substitute for this network-egress invariant.

---
**Verification boundary:** GitHub-only documentation authoring and static source read-back. No local test, build, typecheck, native OS probe, WFP filter, Network Extension, BPF program, network namespace, firewall rule or browser process was executed or installed.
