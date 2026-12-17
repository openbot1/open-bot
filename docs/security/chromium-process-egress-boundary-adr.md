# ADR: Process-level egress boundary for the Chromium runtime

- Date: 2026-12-16
- Status: PROPOSED — requires independent security review; no backend selected or implemented
- Tracking: https://github.com/openbot1/open-bot/issues/147 and https://github.com/openbot1/open-bot/pull/137
- Scope: Electron desktop browser runtime only; not a host-wide firewall

## 1. Decision summary

Do not treat the browser proxy, Chromium command-line switches, renderer API removal, or a per-application firewall rule as proof of process-tree containment.

The required invariant is:

> Every socket-producing process in the Chromium runtime tree is denied direct network egress over IPv4 and IPv6 (TCP and UDP), except for the exact local proxy endpoint. The trusted proxy performs DNS resolution and all remote connections after destination validation. Electron's unrelated agent/provider networking remains outside this restricted boundary.

No cross-platform backend is approved by this ADR. Before implementation, each OS needs a feasibility spike proving that the product can identify and contain the complete Chromium process tree before its first socket attempt, without accidentally restricting Electron main/agent networking. A platform that cannot meet that proof is unsupported for browser execution; it must not fall back to proxy-only mode while reporting this boundary as enforced.

## 2. Context and threat model

The existing browser proxy validates HTTP, HTTPS CONNECT, and WebSocket destinations. That is necessary but does not mediate every socket a Chromium process can open. Renderer API removal and Chromium flags such as disabling QUIC are defense-in-depth, not an OS-enforced egress boundary.

Electron's process model matters: the main process is the privileged Node.js host, while renderer and utility processes (including the network service) are separate Chromium processes. Sandboxing limits access to system resources, but it does not by itself establish the destination-level network policy required here. See the Electron sandbox documentation in §9.

Threats in scope:
- A compromised renderer, network service, utility process, or other Chromium descendant opens a direct TCP socket.
- A Chromium descendant sends UDP directly (including QUIC, WebRTC/STUN, DNS, or arbitrary datagrams).
- IPv6, link-local, loopback aliases, mapped addresses, or alternate interfaces bypass an IPv4-only rule.
- A child races policy registration and sends a packet before it is classified as contained.
- A restart, crash, stale PID, PID reuse, or partial cleanup leaves an unfiltered browser process or stale permissive policy.
- A broad app-level rule accidentally restricts or permits network activity belonging to Electron main or other app components.

Out of scope: constraining unrelated host processes, changing the host-wide firewall, or silently installing a persistent machine-wide policy. Any privileged component must be scoped to open-bot-owned policy objects and have a reviewed rollback and consent model.

## 3. Required policy semantics

### 3.1 Default deny and exact proxy exception

For every contained process:
1. Deny outbound direct TCP and UDP to every non-proxy destination on IPv4 and IPv6.
2. Permit only the exact approved proxy endpoint on loopback. Match address family, loopback address, protocol, and port; do not permit all loopback traffic or an arbitrary local subnet.
3. Authenticate the exception at the proxy protocol layer and bind it to the expected local endpoint. A random per-session capability or equivalent must prevent unrelated local processes from using the proxy as an open relay.
4. Deny direct DNS and DoH/DoT from the browser process tree. The proxy owns hostname resolution and revalidates the resolved address/connection target using the existing SSRF policy. Browser DNS bootstrap must not create a second path.
5. Deny raw/packet socket egress and any transport not explicitly covered by the supported platform hooks. If a platform cannot account for a transport, the capability is not enforced.
6. Existing approved proxy requests must still work, including HTTP, HTTPS CONNECT, and WebSocket. The proxy's outbound sockets are not members of the restricted browser process group.

The allow rule must be narrow enough that a browser cannot reach another loopback service, a LAN device, a link-local endpoint, or an alternate proxy. An ephemeral port alone is not an identity check: bind it to the current session, verify the listening owner, and authenticate requests.

### 3.2 Process membership and launch race

Policy must be effective before a contained process can successfully create or use a socket. A post-launch PID scan, periodic process-tree walk, or notification received after a child has already run is not sufficient evidence.

The process model must distinguish at least:
- Electron main/browser host;
- Chromium renderer, network-service, GPU, and utility descendants;
- AgentRunner/coordinator and other app-owned processes that legitimately contact model providers;
- the local browser proxy.

The current Electron architecture puts privileged host behavior and Chromium's browser process in the same Electron main process. A solution that simply blocks every socket from the Electron executable or bundle may also block agent/provider traffic; a solution that permits the main app identity broadly may also permit browser descendants. The implementation must resolve this split explicitly, not widen the allow rule.

A child is contained only after an enforceable OS object/identity covers it. Unknown process identity, incomplete descendant tracking, PID reuse, policy installation failure, driver/provider loss, unsupported kernel/API, or inability to verify the exception must fail closed before a browser session becomes available.

### 3.3 Lifecycle

- Create a unique policy scope for each browser session (or a rigorously isolated app-owned scope).
- Install deny rules and the exact proxy exception atomically where the OS permits; verify effective policy before starting Chromium.
- Record only minimal opaque identifiers needed to prove ownership and cleanup; do not log browsing content or credentials.
- On normal close, stop the browser tree, verify it exited, then remove only policy objects owned by that session.
- On crash/forced termination, recover and clean stale session state on next startup; never remove another product's filters or disable unrelated firewall rules.
- On partial installation or uncertain cleanup, keep browser execution disabled and surface a precise, actionable error.
- Do not change global DNS, routes, firewall defaults, VPN settings, or unrelated process policies.

## 4. Platform feasibility candidates — not approved implementations

### 4.1 Windows: Windows Filtering Platform (WFP)

Candidate enforcement point: WFP Application Layer Enforcement (ALE) outbound authorization for both IPv4 and IPv6. Microsoft documents ALE as the stateful connection-creation boundary and documents application/user identity classification; a kernel callout also receives incoming metadata including the endpoint-owning process ID and process path.

Feasibility work must establish:
- The final implementation classifies TCP connect and first UDP traffic for both address families, not just HTTP requests.
- A signed, supportable WFP callout (or another reviewed WFP mechanism) can maintain a race-safe allowlist of Chromium descendants. If relying on process ID metadata, test PID reuse, parent/child tracking, service restarts, and unknown-PID deny behavior.
- Electron main/agent is not accidentally granted the browser proxy exception or blocked by the browser rule. Application-ID-only matching is insufficient unless a distinct, verified identity separates the browser process group from the main host.
- The exact local proxy tuple is the only permitted destination, while all other loopback, LAN, link-local, public IPv4, and public IPv6 destinations are denied.
- Driver signing, elevation/UAC, Windows service installation, secure update/rollback, Memory Integrity/HVCI compatibility, and removal are documented and tested.

A user-mode WFP application rule matching only the Electron executable path is not accepted as proof of child-only containment. The Windows ALE API and callout metadata sources are listed in §9.

### 4.2 macOS: Network Extension content filter

Candidate enforcement point: a Network Extension content-filter data provider that evaluates each outbound socket flow and blocks flows not matching the exact proxy exception. Apple exposes source-app and source-process audit-token metadata on filter flows; the process token can differ from the app token when a system process creates a connection on behalf of an app.

Feasibility work must establish:
- The provider sees every relevant TCP and UDP flow from Chromium descendants and can fail closed when source-process metadata is absent or ambiguous.
- The exact descendant set can be identified reliably. An app bundle identifier alone may include Electron host and Chromium helpers; if ancestry tracking or helper identity is required, prove how it is established before first network use.
- The content-filter provider's sandbox, shared policy storage, control/data provider split, and lifecycle cannot create an outbound bypass.
- Network Extension entitlement, Developer ID signing, system-extension installation/approval, user consent, notarization, upgrade, deactivation, and uninstall behavior are part of the product design.
- Both IPv4 and IPv6 TCP/UDP are tested, including proxy loopback and cleanup after provider/browser crashes.

NEAppProxyProvider/per-app VPN is an alternative candidate for flow redirection, not an automatic substitute: its app rules and scope must be tested against this product's distribution model and the requirement to exclude unrelated Electron main-process traffic. Do not assume MDM-only per-app VPN configuration is suitable for a self-managed desktop install.

### 4.3 Linux: cgroup v2 with eBPF

Candidate enforcement point: a dedicated cgroup v2 for the browser runtime, with eBPF cgroup socket-address hooks for IPv4/IPv6 connect and UDP sendmsg plus a cgroup egress packet hook as defense in depth. The cgroup-v2 process model documents that a forked child is born into the forking process's cgroup; libbpf documents the relevant connect4/connect6/sendmsg4/sendmsg6 and cgroup egress program sections.

Feasibility work must establish:
- The cgroup is populated before a process can issue a network syscall. Merely moving a running PID after spawn is not acceptable.
- Chromium descendants reliably inherit the restricted cgroup, while AgentRunner/provider networking remains in a separate, unrestricted app-owned process group. Electron's main/browser host currently owns both Electron/Chromium lifecycle and privileged app functions, so this may require an architectural process split or a proven launch mechanism.
- The policy handles connected and unconnected UDP, TCP, IPv4, IPv6, and packet/raw-socket paths. If cgroup socket hooks are incomplete for a path, the egress packet hook must close it or the platform is unsupported.
- Required kernel/BPF features, cgroup v2 delegation, BPF privileges/capabilities, distribution compatibility, and safe unprivileged-install behavior are established.
- Cgroup/BPF detach, process death, crash recovery, stale cgroup cleanup, and restart are tested without touching unrelated cgroups or host firewall state.

Cgroup inheritance is a useful primitive, but it does not solve the Electron main-process split by itself. Do not place the current combined Electron main/agent host in a deny-only cgroup and then call the rest of the application production-ready.

## 5. Alternatives rejected as sufficient proof

| Approach | Why it is insufficient alone |
|---|---|
| HTTP(S)/WebSocket proxy validation | Does not prove all sockets or non-HTTP transports traverse the proxy. |
| Disable WebRTC APIs or QUIC flags | Chromium flags/API surface are not an OS network boundary; they do not prove all descendants are unable to send packets. |
| Renderer sandbox alone | Limits renderer privileges but does not enforce destination-level network policy for all utility/network-service processes. |
| Match only Electron app path/bundle ID | May cover Electron host and Chromium helpers together; it does not establish required process-role separation. |
| Scan child PIDs after launch | Has a first-packet race and PID reuse problem. |
| Host-wide firewall/VPN/DNS change | Exceeds this feature's scope and can disrupt unrelated user traffic; requires a separate consent/rollback decision. |
| Proxy-only fallback when native setup fails | Violates fail-closed requirement and must never be reported as enforcement. |

## 6. Feasibility spike and go/no-go sequence

Do not start cross-platform implementation until this sequence is independently reviewed:
1. **Process inventory:** on each supported OS/package, capture the actual Electron/Chromium process tree and identify which PID/binary/bundle/cgroup creates browser sockets versus agent/provider sockets.
2. **Identity experiment:** prove a stable, non-spoofable way to select browser descendants before their first network attempt. Document how new descendants, restart, and PID reuse are handled.
3. **Proxy exception experiment:** install a temporary, product-owned policy that allows the test proxy and blocks direct egress. Do not modify host-wide defaults or leave persistent rules behind.
4. **Packet-level negative proof:** use controlled IPv4 and IPv6 TCP and UDP listeners. From real Chromium descendants, attempt direct public-address and local/LAN destinations; observe zero accepted connections and zero received packets. A browser error page or proxy log alone is not packet-level proof.
5. **Positive proxy proof:** demonstrate successful HTTP, HTTPS CONNECT, and WebSocket through the approved proxy, with proxy-side destination validation still active.
6. **Lifecycle/failure proof:** test policy-install failure, missing privileges/entitlements, browser launch failure, child creation, normal close, forced kill, parent crash, extension/driver/service loss, app upgrade, reboot, and stale-policy recovery.
7. **Product acceptance:** document consent, privilege prompts, signing/notarization, installer/uninstaller, update/rollback, supported OS versions, and unsupported-platform messaging.
8. **Independent verification:** Muse verifies the exact implementation on each claimed supported platform and records commands, OS/build, exact commit, observed process identities, policy state, and packet counters.

Only after steps 1–2 and independent ADR approval may a platform backend be selected. A platform may ship only after steps 3–8 pass for that exact reviewed commit. Keep browser execution disabled on unverified platforms.

## 7. Test matrix required for implementation

| Dimension | Required cases |
|---|---|
| Address families | IPv4, IPv6, IPv4-mapped IPv6, loopback v4/v6, link-local, LAN, public test addresses |
| Transport | TCP connect, connected UDP, unconnected UDP/sendmsg, QUIC attempt, WebRTC/STUN attempt, DNS, raw/packet path where available |
| Process roles | Main/browser, renderer, network service, GPU, utility, crash handler, newly spawned descendants, agent/coordinator, proxy |
| Policy | No policy, fully installed, partial install, provider/driver stopped, unknown process, stale session, PID reuse |
| Lifecycle | Start, navigation, child restart, normal close, forced process kill, main crash, app restart, OS reboot, update/uninstall |
| Outcomes | Zero direct listener connections/packets; proxy requests succeed; unrelated application networking remains unaffected; no stale owned filters/cgroups remain |

For each negative test, capture listener-side packet/connection counters and the OS policy/process identity evidence. "Request failed", "proxy not used", or a browser console message alone does not satisfy the zero-packet criterion.

## 8. Current status and non-goals

This document is a proposed design/feasibility plan, not implementation evidence. It does not close #147, enable browser runtime, alter firewall state, install drivers/extensions/BPF programs, or claim any platform is contained. #137 and dependent browser PRs remain Draft/HOLD until the P0 acceptance criteria are met.

This ADR does not authorize host-wide firewall, DNS, VPN, routing, or packet-filter changes; silent system-extension/driver installation; widening proxy access to arbitrary localhost services; merging #137 or any child PR; or declaring a platform supported based on CI alone.

## 9. Primary platform references

- Electron, [Process Sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox) — process roles and sandbox scope.
- Microsoft, [Application Layer Enforcement (ALE)](https://learn.microsoft.com/en-us/windows/win32/fwp/application-layer-enforcement--ale-) — stateful outbound connection enforcement and application identity.
- Microsoft, [ALE Layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers) — outbound connect and initial UDP classification.
- Microsoft, [FWPS_INCOMING_METADATA_VALUES0](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/fwpsk/ns-fwpsk-fwps_incoming_metadata_values0_) — kernel callout process ID/path metadata.
- Apple, [Content Filter Providers](https://developer.apple.com/documentation/networkextension/content-filter-providers) and [NEFilterDataProvider](https://developer.apple.com/documentation/NetworkExtension/NEFilterDataProvider) — flow-level allow/block decisions.
- Apple, [NEFilterFlow.sourceProcessAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceprocessaudittoken) — process that created a flow.
- Apple, [Network Extensions entitlement](https://developer.apple.com/documentation/BundleResources/Entitlements/com.apple.developer.networking.networkextension) and [System Extensions](https://developer.apple.com/documentation/SystemExtensions) — capability/signing/installation constraints.
- Linux kernel, [Control Group v2](https://www.kernel.org/doc/html/latest/admin-guide/cgroup-v2.html) — process membership and fork inheritance.
- Linux kernel, [BPF program types and sections](https://docs.kernel.org/6.16/bpf/libbpf/program_types.html) — cgroup connect/sendmsg and egress hooks.
