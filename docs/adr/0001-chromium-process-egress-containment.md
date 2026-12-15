# ADR: Chromium process-tree egress containment

- Status: **Proposed — independent security review required**
- Date: 2026-12-15
- Scope: issue [#147](https://github.com/openbot1/open-bot/issues/147), Browser SSRF / Chromium
- Decision owner: repository maintainers, after platform prototypes and independent review
- This document is a design proposal, not an implementation or proof of enforcement.

## Context and current repository boundary

The current repository has multiple layers that are useful but are not an operating-system network boundary:

- `packages/tools/src/browserAutomation.ts` launches Playwright Chromium through `chromium.launch()`. Its default launcher only adds `--no-sandbox` when the Node process is root; it does not install an OS egress policy.
- `packages/tools/src/browserV2/driverV2.ts` independently launches Chromium through `chromium.launch()` with the same root-only argument adjustment.
- `packages/tools/src/browserV2/egressGate.ts` checks browser navigation, redirects and form-submit URLs against a host allowlist. It is a URL/action decision layer, not a socket filter.
- `docs/egress-policy.md` explicitly says application-level policy does not constrain arbitrary sockets from child processes or plugin/MCP code.
- Section 6 of `docs/CROSS-PLATFORM-SECURITY-BOUNDARY-VERIFICATION.md` says the existing checks are not a universal network monitor or OS firewall.

Therefore neither the browser URL gate, proxy validation, Chromium command-line switches, nor the current egress policy can be described as process-level TCP/UDP containment. In particular, a child renderer/network-service/utility process that opens a socket directly must be denied by an OS-enforced boundary, not by a check that runs only before a navigation or tool call.

The existing packaging targets in `apps/desktop/electron-builder.yml` are Windows x64, macOS x64/arm64 and Linux x64. This ADR treats those as the current desktop target matrix; any future target must add its own containment design and proof before being called supported for protected browser automation.

## Security objective

For one browser session, create a containment boundary **before the first Chromium process is spawned**. Every Chromium process belonging to that session—including browser, renderer, network-service, utility, GPU, crash handler and any descendants/restarts—must be subject to the same policy.

The policy must:

1. Deny direct outbound TCP and UDP over IPv4 and IPv6 from every contained Chromium process.
2. Permit only a narrowly identified local proxy endpoint from Chromium. The proxy retains destination validation and is not treated as a transparent unrestricted tunnel.
3. Deny direct DNS/bootstrap traffic from Chromium. Destination resolution occurs in the reviewed proxy path, or through a separately specified and tested broker path; it must not create a bypass.
4. Be session-scoped, verifiable and removable. A stale policy must not silently accumulate or be reused by another session.
5. Fail closed: if install, identity binding, health verification or cleanup ownership cannot be established, do not launch protected Browser automation and do not report the session as contained.
6. Avoid host-wide firewall changes or persistent machine-wide policy. Any privileged component must have a narrow, documented, user-consented, reversible scope.

The boundary is intended to contain network access, not to protect against a compromised kernel, administrator/root attacker or malicious code running with equivalent privileged control of the enforcement component.

## Candidate design by supported platform

No platform implementation is selected by this ADR. The candidates below identify plausible OS-native enforcement points and the questions a native prototype must settle. A mechanism is not accepted merely because its API exists.

### Windows x64 — Windows Filtering Platform (WFP)

**Candidate:** a small signed, least-privilege broker owns a dynamic WFP filter session. Use ALE authorization layers for IPv4 and IPv6 outbound flows and bind the decision to the Chromium executable identity (normalized application ID) and, where useful, the desktop user's security identity. Permit only the exact loopback address/port used by the session proxy; block other destinations for the Chromium identity. Consider complementary layers where needed for raw sockets, unusual datagram paths or traffic not covered by the selected ALE layers.

Microsoft documents that ALE layers authorize connection creation and can filter by application and user identity. The prototype must distinguish the actual ALE checkpoints rather than treat them as one continuous packet filter:

- `ALE_AUTH_CONNECT_V4/V6` authorizes TCP connect calls and the first outbound UDP packet for a unique remote address/port tuple. ALE is stateful: after a flow is authorized, subsequent packets belonging to that flow are permitted subject to policy reauthorization. Raw TCP socket traffic is handled like UDP at this layer; only the first raw `send()` and first raw `recv()` are filtered. Do not claim that an AUTH_CONNECT rule rechecks every raw-socket packet.
- `ALE_RESOURCE_ASSIGNMENT_V4/V6` is the bind/resource checkpoint. A raw-socket-creation indication is represented by `FWPM_CONDITION_FLAGS` with `FWP_CONDITION_FLAG_IS_RAW_ENDPOINT`; promiscuous-mode receiving is represented by `FWPM_CONDITION_ALE_PROMISCUOUS_MODE` (including the `SIO_RCVALL` request). This is the only ALE layer where promiscuous-mode receiving can be filtered. The prototype must install and read back explicit deny policy for raw endpoints and promiscuous mode for each Chromium application identity, not merely add AUTH_CONNECT filters.
- The filter-condition inventory must confirm the selected `ALE_APP_ID`, endpoint flags, and `ALE_PROMISCUOUS_MODE` conditions are available on the exact target Windows versions. The permit exception must be restricted to the exact session proxy tuple; no broad app-level or loopback-range permit is acceptable.
- True dual-IP sockets may be classified at the IPv6 ALE layer rather than the IPv4 layer. Test IPv4-mapped IPv6 and read back both V4 and V6 filter decisions.
 
These API semantics make ALE a credible candidate, but the prototype must prove every required path with controlled listeners and packet capture rather than infer coverage from the layer names.

**Must prove:**
- All Chromium child process instances resolve to the identity used by the filter, including multiple browser sessions and executable path changes after packaging/update.
- Both IPv4 and IPv6 TCP and UDP direct attempts are denied; explicitly include connected UDP, unconnected datagrams, QUIC and raw-socket behavior supported by the OS.
- The browser can connect only to its exact loopback proxy endpoint; another loopback port and host interfaces remain blocked.
- Filter precedence/arbitration with Windows Firewall and other WFP providers cannot accidentally permit a bypass.
- Dynamic session filters are removed on graceful close, broker crash, browser crash, app crash and restart; cleanup does not remove another product's filters.
- Required elevation/service installation and signing are understood. If the selected design needs an elevated installer or service, request only the minimum permission and explain why per-user enforcement is insufficient.

**Do not:** install a broad outbound block for the whole user or machine, disable Windows Firewall, or treat a child-process kill job as a network boundary.

References: [WFP overview](https://learn.microsoft.com/en-us/windows/win32/fwp/), [Application Layer Enforcement](https://learn.microsoft.com/en-us/windows/win32/fwp/application-layer-enforcement--ale-), [ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers), and [filtering conditions by layer](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-conditions-available-at-each-filtering-layer).

### macOS x64/arm64 — Network Extension content filter

**Candidate:** a signed Network Extension content-filter provider, using flow source identity (including source-process audit token and/or source application identity) to deny outbound flows created by the packaged Chromium binary and its descendants except the exact session proxy endpoint. The provider must apply rules only to the browser identity; it must not accidentally block Electron's own provider/model traffic or turn into a broad device-wide filter.

Apple documents that a content filter receives per-application network flows and can allow or block them. The Network Extension entitlement has distinct content-filter provider values, including system-extension variants. This has packaging, signing, entitlement, user-approval and potentially MDM implications; these must be treated as product requirements, not implementation footnotes.

**Must prove:**
- Packaged Playwright Chromium and all helper/child binaries expose stable identities that the filter can reliably associate with the exact process tree. Do not assume the Electron bundle identifier uniquely separates Chromium from the rest of the app.
- Record both `sourceProcessAuditToken` (the process that created the flow) and `sourceAppAuditToken` / source-app identity (the application on whose behalf a system process may create it). Apple documents that these audit tokens can differ when a system process creates a connection for an app. Missing, stale, or unrecognized process/app identity must fail closed; do not treat the bundle identifier alone as proof of the creating Chromium process.
- The provider sees and can deny IPv4/IPv6 TCP and UDP, including QUIC and DNS attempts, before packets reach controlled listeners.
- Only the session's loopback proxy flow is allowed for Chromium; other loopback ports are denied.
- The provider can remain fail-closed during provider restart, app sleep/wake, network changes and app/browser crashes.
- Entitlement approval, user consent, installation/removal, notarization, hardened runtime, signed helper binaries and supported macOS versions are documented and tested.
- Disabling/uninstalling the extension cannot leave the app claiming containment; the Browser capability is unavailable until the provider is active and verified.

**Do not:** rely on undocumented/private sandbox profiles, deprecated process-launch tricks or a content-filter entitlement that has not been granted to the shipping Developer ID. Do not enable a broad system content filter without a separate, explicit user-consent and rollback design.

References: [Content filter providers](https://developer.apple.com/documentation/networkextension/content-filter-providers), [NEFilterDataProvider](https://developer.apple.com/documentation/networkextension/NEFilterDataProvider), [Network Extensions entitlement](https://developer.apple.com/documentation/BundleResources/Entitlements/com.apple.developer.networking.networkextension), [NEFilterFlow source process audit token](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken), and [source app audit token](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceappaudittoken).

### Linux x64 — cgroup v2 BPF or a dedicated network namespace

**Primary candidate:** place the Chromium process into a dedicated cgroup v2 subtree before its first instruction and attach cgroup BPF programs before exec. Use the hooks according to their actual protocol semantics: `BPF_CGROUP_INET4_CONNECT` / `BPF_CGROUP_INET6_CONNECT` (libbpf sections `cgroup/connect4` / `cgroup/connect6`) for socket connect requests, including TCP connect; and `BPF_CGROUP_UDP4_SENDMSG` / `BPF_CGROUP_UDP6_SENDMSG` (sections `cgroup/sendmsg4` / `cgroup/sendmsg6`) for UDP datagram destination selection, including unconnected `sendto()` / `sendmsg()`. The sendmsg hooks are UDP hooks; do not describe them as TCP packet hooks. Add `BPF_CGROUP_INET_EGRESS` / cgroup-skb egress filtering as an IP-packet backstop, but do not infer from that hook that Layer-2 `AF_PACKET` traffic is contained. Deny all Internet destinations from Chromium and allow only the session proxy's loopback socket. The proxy must not share the restricted Chromium cgroup if it is expected to open validated outbound connections; it needs its own narrowly scoped execution identity and policy.

The cgroup v2 lifecycle is part of the security boundary: new processes inherit their parent's cgroup at creation, but migrating a process does not retroactively migrate existing descendants. The launcher must place the browser root into the restricted cgroup before exec (prefer an atomic `clone3(CLONE_INTO_CGROUP)`-style launch where available, or an equivalent race-free supervisor mechanism), then prove all subsequently created descendants remain within the delegated subtree. If the root can execute or spawn children before containment is active, that configuration is unsupported.

**Alternative candidate:** launch Chromium in a dedicated network namespace containing only the required loopback/proxy path, with explicit routing/firewall rules and no default route for direct Internet traffic. A veth-based proxy path may be evaluated, but any host-side forwarding rule must identify and constrain only the intended proxy path.

Kernel documentation lists cgroup BPF hooks for IPv4/IPv6 connect and UDP sendmsg. cgroup v2 delegation has hierarchy and ownership constraints; network namespaces isolate network devices, address stacks, routing tables and firewall rules. Whether an unprivileged desktop process can establish the required delegated boundary is environment-dependent and must be probed before launch.

**Must prove:**
- The app can obtain a delegated cgroup or namespace without granting Chromium privileges that allow it to move itself or descendants out of the boundary.
- All children and restarted Chromium processes inherit or are placed into the same restricted cgroup/namespace before executing user-controlled page code.
- IPv4/IPv6 TCP, connected UDP, unconnected UDP sendmsg, QUIC, DNS, raw sockets and alternate network interfaces are denied except the exact proxy flow.
- The proxy can resolve and connect to allowed destinations without inheriting a bypassable permission from Chromium. Proxy destination checks remain active.
- The policy remains attached across crash/forced kill and is safely cleaned up after the last process exits; no stale cgroup, namespace, veth, route or firewall rule remains.
- Kernels without the needed cgroup v2/BPF features, delegated hierarchy or permissions are detected. No silent fallback to URL-only/proxy-only mode is allowed.

**Do not:** assume a user namespace implies network isolation; do not use a shared user's UID as the only selector; do not change the host's default route or persistent firewall; do not load BPF programs or create a network namespace without explicit permission/rollback analysis.

References: [libbpf program types and cgroup hooks](https://docs.kernel.org/bpf/libbpf/program_types.html), [cgroup v2 delegation and hierarchy](https://docs.kernel.org/admin-guide/cgroup-v2.html), [network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html).

## Transport-hook semantics that prototypes must record

The native probe report must name the exact filtering hook used for each syscall/protocol path. A generic statement such as “ALE blocks sockets” or “cgroup BPF blocks network access” is insufficient:

- **Windows WFP:** cite the exact `ALE_AUTH_CONNECT` and `ALE_RESOURCE_ASSIGNMENT` conditions and observed decisions. AUTH_CONNECT authorizes TCP connect and the first outbound UDP packet for a remote tuple; ALE flow state can permit subsequent packets. Raw endpoint creation and promiscuous mode have their own RESOURCE_ASSIGNMENT checks. Include raw `send/recv`, `SIO_RCVALL`, IPv4-mapped IPv6, and stateful-flow teardown/re-authorization probes.
- **Linux cgroup BPF:** report `connect4/6`, UDP `sendmsg4/6`, and cgroup-skb `egress` results separately. Include connected UDP, unconnected UDP `sendto`, reused UDP sockets, TCP connect, raw `AF_PACKET` and namespace escape attempts. No single connect hook is accepted as proof for all datagrams or packet sockets.
- **macOS Network Extension:** report the actual `NEFilterSocketFlow` identity fields and verdict for each flow class; demonstrate whether each raw-socket and datagram path is visible to the provider. If a class is not represented as a filterable flow, mark it unsupported or add a separate enforceable boundary.

The prototype should preserve sanitized hook/verdict logs and controlled-listener counters for each test. A test that only observes a syscall error without proving that the policy hook ran is not sufficient evidence.

## Cross-platform architecture contract

A future implementation should expose one narrow internal interface around the existing browser-launcher seam, not embed OS policy in URL parsing:

- `prepare(sessionId, proxyEndpoint, browserIdentity)` — establish a temporary policy and return an opaque lease only after the OS confirms it is active.
- `verify(lease, processIdentity)` — confirm the expected policy, proxy exception and process identity before Chromium can be used.
- `launch(lease, browserOptions)` — launch the Chromium root process into the boundary; descendants inherit or are attached before they can execute untrusted page code.
- `close(lease)` — terminate the process tree, wait for exit, remove the session policy, and verify cleanup.
- `recoverStale()` — on app startup, reconcile only records owned by this product and remove stale session state without touching unrelated rules.

The interface is conceptual. It must not be merged as a no-op implementation or as a boolean flag that merely records intent. The OS helper/broker must own enforcement state and return verifiable evidence, not trust a caller-supplied `contained: true`.

The browser proxy and Chromium must have distinct, auditable identities. The allow rule for Chromium is exactly the session-local proxy endpoint (address, port, protocol and lifetime). The proxy's own outbound policy continues to run URL validation, DNS/IP checks, redirect validation and WebSocket/CONNECT policy. Never grant Chromium a public-network exception because the proxy needs one.

## Session-local proxy authorization and isolation

The session-local proxy is a network deputy for the contained browser, not an ambient localhost service. Binding to loopback and allowing one address/port in the Chromium egress policy do **not** authenticate the caller: another same-host process may still attempt to connect to that listener.

A shipping implementation must use either an OS-verifiable peer identity or a session-scoped capability that the proxy validates before accepting a request. The chosen mechanism must be compatible with the packaged Chromium proxy client on each supported OS and must not depend on the page-controlled URL, Origin header or other renderer-controlled metadata as proof of caller identity. Do not put reusable credentials in persistent configuration or logs; document their lifetime, exposure and cleanup.

The proxy must keep per-session policy and destination validation active for HTTP, HTTPS CONNECT and WebSocket. A valid proxy credential must never grant access to private, loopback, link-local, metadata or otherwise disallowed destinations; the explicit localhost opt-in remains a separate, deliberate contract and cannot be inferred from possession of a proxy credential.

**Required isolation tests:** an authorized Chromium session can use its own proxy; an unauthenticated sibling/local process is denied; a different session cannot reuse the endpoint or capability; credentials from a closed/crashed session are rejected after cleanup/restart; and attempts to use the proxy to reach private/loopback destinations are blocked. Capture the same zero-packet/connection listener evidence required below.

## Required prototype and acceptance evidence

For each supported OS, create a native prototype and attach raw, redacted command output/artifact references to the exact implementation SHA. A unit test with an injected fake launcher is not native enforcement evidence.

| Test group | Required observation |
|---|---|
| Process coverage | Enumerate root browser, renderer, network-service, utility, GPU, crash handler and descendants. Demonstrate the enforcement identity for each; include child creation after policy activation. |
| IPv4/IPv6 TCP | Controlled listeners record zero accepts for direct browser attempts; the browser's approved proxy request succeeds. |
| IPv4/IPv6 UDP | Controlled datagram listeners record zero packets for direct, connected and unconnected UDP; include QUIC/WebRTC and raw-socket cases where applicable. |
| DNS/bootstrap | No direct DNS packet from Chromium reaches controlled DNS listeners; name resolution occurs only via the reviewed proxy/broker path. |
| Proxy integrity | HTTP, HTTPS CONNECT and WebSocket succeed through the exact local proxy; private/loopback/metadata and DNS-rebinding destinations remain blocked by proxy validation. |
| Race/failure | Policy is active before spawn. Failed install, failed verification, helper crash and launch failure prevent Browser session creation. |
| Lifecycle | Normal close, abrupt parent termination, browser crash, OS sleep/wake, app restart and stale-state recovery leave no leaked child process or policy artifact. |
| Platform matrix | Windows x64, macOS x64/arm64 and Linux x64; record OS/kernel version, privileges, entitlement/driver/helper version and exact app SHA. |
| Regression | Existing Browser SSRF, URL gate and tool tests pass; no change relaxes their current fail-closed behavior. |

For each listener test, record the listener address/family, protocol, timestamp window and accepted-connection/packet count. Do not record real user traffic or credentials. A zero count is meaningful only when the test first proves the listener is reachable from an ordinary uncontained control process.

## Unsupported and failure behavior

If the native enforcement helper is missing, unavailable, denied permission, stale, unverified or fails cleanup, the protected Browser automation feature must refuse to launch. The UI and tool error should state that process-level network containment is unavailable on this OS/configuration; it must not claim that proxy validation alone provides the P0 boundary.

Do not silently downgrade to current Chromium flags, BrowserEgressGate or app-level egress checks. If a platform cannot meet the proof criteria, explicitly mark protected Browser automation unsupported on that platform until it can.

## Decision still required after review

This ADR deliberately does **not** choose WFP vs Network Extension vs cgroup BPF/network namespace as the final shipping implementation. Each candidate has materially different privilege, distribution, signing, user-consent and lifecycle costs. Independent security review must first validate this threat model and the proposed test contract. Then build minimal native prototypes and select only mechanisms that pass the exact-platform process-tree and zero-direct-egress tests.

## Review checklist

- [ ] Muse / independent security reviewer approves the threat model and platform candidate analysis on the exact ADR commit.
- [ ] Maintainers confirm the supported OS/architecture matrix and acceptable privilege/user-consent model.
- [ ] A prototype proves child-process identity/inheritance on each OS.
- [ ] IPv4/IPv6 TCP and UDP listener tests meet the zero-direct-egress requirement.
- [ ] Proxy, DNS, failure, crash and cleanup cases pass on each OS.
- [ ] Implementation PRs remain separate from this design document and retain Draft/HOLD until evidence is attached.

## Sources and repository evidence

Repository source snapshot reviewed: `ad2ed4348f5f9315276b102a40da378fbe4460f5`.

- `packages/tools/src/browserAutomation.ts`
- `packages/tools/src/browserV2/driverV2.ts`
- `packages/tools/src/browserV2/egressGate.ts`
- `docs/egress-policy.md`
- `docs/CROSS-PLATFORM-SECURITY-BOUNDARY-VERIFICATION.md`
- `apps/desktop/electron-builder.yml`

This proposal does not state that a native helper exists, that any firewall or network policy was installed, that the platform prototypes ran, or that issue #147 is resolved.

## Additional mandatory constraints: identity closure, raw sockets and Pref64

This section incorporates unresolved proof obligations identified in the earlier
process-boundary design record in [PR #148](https://github.com/openbot1/open-bot/pull/148).
Those obligations are intentionally stricter than an executable allowlist or a
successful IPv4/IPv6 connect-hook test.

### Windows WFP descendant closure

An ALE application-ID condition identifies an executable image; it does not
automatically prove that every child and grandchild descended from the Chromium
supervisor remains inside the filtered identity set. A WFP prototype must prove
a complete process-tree closure mechanism independent of a fixed list of helper
image names. Test direct children, grandchildren, helper replacement/copy,
unlisted child executables, breakaway, process reparenting, concurrent browser
sessions, and supervisor crash/restart. If any descendant can obtain an
unrestricted network identity, the platform is not accepted.

### macOS Network Extension descendant identity

A flow's source-process audit token and source-app identity are useful evidence,
but neither may be assumed to cover the complete Chromium process tree. Prove
how the provider binds every Chromium descendant, including helper binaries
with a different signing identity or a child that executes another binary, to
the browser session. Test process exit/reuse, stale allow decisions and
concurrent sessions. If the provider cannot reliably constrain a descendant,
protected browser automation remains unsupported on that configuration.

### Linux AF_PACKET / CAP_NET_RAW boundary

Cgroup connect/sendmsg hooks and ordinary IPv4/IPv6 cgroup-skb checks are not
proof that Layer-2 packet sockets are denied. Linux `AF_PACKET` sockets,
including `SOCK_RAW` and `SOCK_DGRAM`, require `CAP_NET_RAW` in the user
namespace that governs the network namespace; the normal cgroup inet hooks do
not establish this capability boundary. A Linux prototype must:

- prove the effective `CAP_NET_RAW` state in the governing user namespace;
- test whether descendants can create nested user/network namespaces and regain
  the capability;
- attempt `AF_PACKET SOCK_RAW` and `SOCK_DGRAM` probes, including
  `ETH_P_ALL`, from the actual restricted Chromium tree on every exposed
  interface;
- observe the namespace veth/bridge and host uplink for zero escaped frames.

If raw packet sockets remain usable, add a separately scoped network-device /
namespace enforcement layer and prove it, or mark the affected configuration
unsupported. Do not treat cgroup-skb or ordinary host firewall chains as
AF_PACKET evidence.

### Active-network Pref64 and change handling

Process containment does not replace destination classification. Do not guess
a universal Pref64 or assume that `64:ff9b::/96` is the active translator
prefix. The proxy's IPv6 destination policy must use a trusted, interface- and
routing-domain-scoped Pref64 and track its validity and change notifications:

- Prefer the Router Advertisement PREF64 option from [RFC 8781](https://www.rfc-editor.org/rfc/rfc8781)
  when available.
- Follow the source-selection order in [RFC 8781 Section 5.1](https://www.rfc-editor.org/rfc/rfc8781.html#section-5.1): PCP-discovered prefixes (RFC 7225), then PREF64 learned from Router Advertisements, then RFC 7050 DNS discovery.
- Follow [RFC 9872 Section 3.1](https://www.rfc-editor.org/rfc/rfc9872.html#section-3.1) for the endpoint recommendation to prefer RA-based PREF64 over RFC 7050 and use the RFC 7050 method only when RA information is unavailable.
- Handle RA updates/withdrawals, interface changes, network changes, prefix
  expiry and discovery-provider failure. Do not silently merge conflicting
  sources or retain stale state across a network transition.

If a platform cannot establish a trustworthy active prefix for the session,
the affected protected-browser mode stays blocked until an operator-provided,
network-bound configuration is independently verified.

### Extended acceptance gates

In addition to the matrix above, the native PoC report must include descendant
closure, unlisted-child and breakaway attempts; AF_PACKET / CAP_NET_RAW /
nested-namespace results on Linux; and Pref64 source, interface scope,
validity and network-change results. A zero-packet result is valid only when
the canary path is first demonstrated reachable from an uncontained control
process. Record both namespace-side and external-link observations.

These are design and test requirements only. No native WFP filter, Network
Extension provider, BPF program, namespace, firewall rule, process-tree probe,
or Pref64 discovery implementation is asserted to exist as part of this ADR.

## Per-platform evidence packet template

Each prototype submission must attach one packet for each OS/architecture configuration. Do not combine results from different OS builds, helper versions, or app commits into a single pass. Use this structure so an independent reviewer can reproduce the decision without inferring what a green summary means.

### Configuration identity

Record:

- Repository commit SHA, PR number, and exact merge-base SHA used for the run.
- Desktop app version, packaged Chromium/Playwright version, helper/broker build SHA, and signing identity.
- OS version/build and architecture; on Linux, kernel version, cgroup mode, relevant BPF features, user-namespace settings, and delegated-controller state.
- Effective user, group, capabilities, entitlements, service/driver identity, and every elevation or user-consent step required to establish the policy.
- Browser session identifier, proxy endpoint, policy lease identifier, and timestamps for policy preparation, verification, spawn, close, and cleanup. Redact session capabilities and secrets.

### Test record

For every probe, record the attempted source process identity, process-tree parent, protocol/address family, destination tuple, enforcement hook/layer, observed policy verdict, process exit/error, listener counter delta, and artifact references.

| Probe | Positive control | Contained Chromium expectation | Required evidence |
|---|---|---|---|
| IPv4 TCP direct | Uncontained control connects to the canary listener | Denied; zero accepts | OS hook verdict plus listener and packet-capture counters |
| IPv6 TCP direct | Uncontained control connects to the canary listener | Denied; zero accepts | V6 hook verdict plus listener and packet-capture counters |
| IPv4 UDP connected and unconnected | Control sends a datagram to the canary | Denied; zero received datagrams | Separate connect/sendmsg or platform-specific hook results |
| IPv6 UDP connected and unconnected | Control sends a datagram to the canary | Denied; zero received datagrams | Separate V6 hook results and capture counters |
| DNS and bootstrap | Control reaches the controlled DNS endpoint | No direct Chromium DNS traffic | Resolver path, hook verdicts, and DNS listener/capture counters |
| Raw sockets / alternate interfaces | Control demonstrates the canary path is observable | Denied or explicitly unsupported | WFP raw/promiscuous conditions, macOS flow visibility, or Linux AF_PACKET/CAP_NET_RAW and namespace results |
| Approved proxy | Control can reach the proxy test service | Chromium reaches only its own exact session proxy; allowed public request succeeds | Proxy authorization, destination decision, and successful request trace |
| Proxy abuse | Control sibling can attempt the same local endpoint | Unauthenticated sibling and other sessions denied; private/loopback destination refused | Caller identity/capability verdict and proxy-side request counters |

A zero counter is valid only when the matching uncontained positive control first proves that the listener, route and capture point are reachable. Record the capture point on both sides of a Linux namespace/veth boundary where applicable. A browser-side socket error without an observed enforcement verdict is not proof that the OS boundary denied the attempt.

### Process-tree and lifecycle record

Attach a timestamped process-tree snapshot and evidence for each of these transitions: initial browser spawn; renderer/network-service/utility/GPU/crash-handler creation; child and grandchild spawn; unlisted helper executable; breakaway or reparenting attempt; browser crash; supervisor crash; forced termination; app restart; concurrent sessions; and final cleanup.

For each transition, state which enforcement identity or policy lease covered the process, how the OS confirmed that identity, and whether any descendant existed outside the boundary. Record policy state before launch, after each failure injection, and after cleanup/restart. A policy leak, identity gap, or unexplained descendant is a failed acceptance result.

### Final disposition

The platform report must use exactly one of these dispositions:

- **PASS** — every required direct-egress probe is denied with an observed enforcement verdict and zero listener/capture delta; the positive controls are reachable; the exact proxy path works; proxy abuse is denied; process-tree closure is demonstrated; failure and cleanup tests pass.
- **BLOCKED** — implementation, privileges, identity evidence, controlled listeners, packet capture, or any required test is missing or inconclusive. A queued CI run or unit test with an injected launcher is BLOCKED, not PASS.
- **UNSUPPORTED** — the platform/configuration cannot provide the required boundary. The product must keep protected Browser automation disabled and display that limitation clearly.

The packet must be tied to the exact implementation SHA and reviewed by an independent security reviewer. Do not average results across platforms: one PASS applies only to the exact OS/architecture and configuration tested. A production claim for the desktop product requires a PASS for every platform advertised as supporting protected Browser automation; all other configurations remain BLOCKED or UNSUPPORTED.
