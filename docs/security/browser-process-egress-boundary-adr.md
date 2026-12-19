# ADR: OS-enforced Chromium process-tree egress boundary

- **Date:** 2026-12-19
- **Status:** Proposed; requires independent security review and per-platform proof
- **Tracking:** P0 [#147](https://github.com/openbot1/open-bot/issues/147), related [#136](https://github.com/openbot1/open-bot/issues/136) and [#137](https://github.com/openbot1/open-bot/pull/137)
- **Baseline reviewed:** `main` at `53a07e1425bd78d802fb4d93458702030e37bfd6`
- **Scope:** Design only. No native firewall, system extension, privileged helper, or runtime enforcement is implemented by this ADR.

## 1. Decision summary

Do not treat Chromium command-line switches, Playwright proxy configuration, URL validation, or renderer API removal as an OS network boundary. Browser automation may be reported as available only after a native provider has installed, independently verified, and retained a deny-by-default policy for the complete Chromium process tree.

The boundary is per browser session and must have these semantics:

1. Deny outbound IPv4 and IPv6 TCP and UDP from Chromium and every descendant process by default.
2. Permit only TCP to the one loopback listener of the already-running, destination-validating local HTTP proxy for that session. The proxy endpoint is an exact address/port tuple, not all loopback or all local-network traffic.
3. Do not permit Chromium to resolve remote names directly. The proxy performs DNS resolution and destination validation; direct DNS, DoH, QUIC, WebRTC/STUN, multicast, link-local, NAT64 and IPv4-mapped-IPv6 attempts remain denied by the OS boundary.
4. Install policy before the first Chromium process can execute network code. Verify policy and process attribution before returning an available status.
5. On any setup, identity, policy, verification, or cleanup uncertainty, keep Browser unavailable. Never fall back to proxy-only mode while reporting the boundary as enforced.
6. Remove session policy only after the complete browser process tree is confirmed empty. A crash must not create a window in which surviving Chromium children can send unfiltered traffic.

This ADR recommends a shared TypeScript/native-provider contract with separate Windows, macOS and Linux implementations. It does **not** select a single cross-platform mechanism: the OS primitives have materially different identity, privilege, lifecycle and distribution constraints.

## 2. Current repository baseline

On the reviewed main SHA:

- Browser v1 starts Chromium in `packages/tools/src/browserAutomation.ts` through Playwright's `chromium.launch()`.
- Browser v2 independently starts Chromium in `packages/tools/src/browserV2/driverV2.ts`, also through Playwright.
- Browser v2's `BrowserEgressGate` is an application-level navigation/step gate. It is not an OS process-tree TCP/UDP filter.
- The current main version of these launchers does not call an OS egress-boundary provider. The proposed fail-closed launch guard in [PR #629](https://github.com/openbot1/open-bot/pull/629) is separate and remains an unlanded mitigation; do not count it as main protection.
- The placeholder boundary implementation on the #629 branch intentionally reports unavailable until a native provider is implemented and verified.

Both launch paths must converge on the same boundary contract. Adding a guard to only v1 or only v2 would leave a second Chromium entry point outside the policy.

## 3. Common architecture

### 3.1 Components

**Browser supervisor (unprivileged desktop process)**

- Requests a short-lived session lease from the native broker.
- Starts the proxy listener first and supplies its numeric loopback address and ephemeral TCP port to the broker.
- Launches Chromium only after the broker returns a verified lease.
- Owns the browser process handle / process-tree identity and closes the complete tree on teardown or broker-health loss.
- Receives a read-only status snapshot; the renderer cannot install, alter, or bypass policy.

**Native broker/provider (platform-specific)**

- Validates the requested executable identities and proxy endpoint.
- Installs a deny-by-default policy atomically before browser launch.
- Returns an opaque session ID and the observed policy generation.
- Monitors policy health and the browser process tree.
- Removes only policy objects owned by that session and only after the tree has exited.

**Local validating proxy**

- Binds only to numeric loopback addresses; it does not listen on wildcard or LAN interfaces.
- Uses a per-session ephemeral port and authenticated local IPC/connection token where supported.
- Resolves hostnames itself, validates every resolved IPv4/IPv6 address at connect time, and pins the validated address used for the outbound connection.
- Supports the required HTTP, HTTPS CONNECT and WebSocket flows.
- Does not offer an unvalidated direct-connect or UDP relay mode.

The OS policy is the containment boundary. The proxy is the only permitted egress path, not a substitute for containment.

### 3.2 Lease state machine

`unavailable → preparing → enforcing → verified → closing → removed`

- `preparing`: proxy endpoint and executable identities are fixed; Browser remains unavailable.
- `enforcing`: OS policy has been installed, but no Browser availability claim is made.
- `verified`: the provider confirms the exact policy and the browser tree is launched into the covered identity/cgroup/namespace.
- `closing`: new browser work is rejected; all descendants are terminated and reaped.
- `removed`: the process tree is empty and the owned policy is removed.
- Any transition error moves the public status to `unavailable`. A policy that cannot be safely removed remains deny-only and is reconciled later; the provider must not remove a deny rule merely to make cleanup appear successful.

The native API should be narrow: `prepare(executableIdentity, proxyEndpoint)`, `verify(lease, processTree)`, `close(lease)`, and `getStatus(lease)`. The public status should expose only `available`, a stable reason code, and a non-sensitive diagnostic—not raw OS errors, local paths, command lines, or policy contents.

### 3.3 Network policy

For every covered process identity:

| Traffic | Policy |
|---|---|
| TCP to exact session proxy endpoint on 127.0.0.1 / ::1 | Allow |
| Other IPv4 TCP | Block |
| Other IPv6 TCP | Block |
| IPv4 / IPv6 UDP, including DNS, STUN and QUIC | Block |
| Raw IP / packet sockets and alternate network families | Block or make unavailable through sandbox capability restrictions |
| Non-network IPC required to control the local browser | Allow only through explicitly scoped OS IPC permissions |

The allow rule must match the exact proxy address, port, protocol and covered browser identity. It must not allow all loopback, private, link-local, multicast, or host-gateway traffic. A local proxy connection must not be assumed safe merely because its destination is localhost; authenticate it and bind it narrowly.

## 4. Platform design candidates and constraints

### 4.1 Windows — Windows Filtering Platform (WFP)

**Candidate:** Use user-mode WFP management filters in a product-owned provider/sublayer. At `FWPM_LAYER_ALE_AUTH_CONNECT_V4` and `FWPM_LAYER_ALE_AUTH_CONNECT_V6`, install a default block for the covered Chromium application identity and a higher-priority permit for TCP to the exact loopback proxy endpoint. ALE authorization covers outgoing TCP connect requests and the first outbound non-TCP packet for a remote tuple, so both IPv4 and IPv6 layers are required. The policy must also account for raw sockets and non-IP escape surfaces.

WFP supports `FWPM_CONDITION_ALE_APP_ID` (the executable's fully qualified device path) at the relevant ALE layers. This identity is an executable identity, **not a general parent-process-tree identity**. Therefore:

- Pin the Playwright Chromium build to an app-managed location; do not use an arbitrary user-selected/system Chrome binary.
- Inventory the browser executable and every network-capable helper executable used by each supported packaged build. Install rules for every such image before launch.
- Verify the actual image identity observed for browser, renderer, network-service, utility, GPU and crash-handler processes on each supported Windows version.
- If a descendant image cannot be covered before it can issue a network request, the provider must fail closed. A WFP rule for `chrome.exe` alone is not sufficient evidence that a tree containing a separate helper executable is contained.
- Do not rely on command-line switches or a process-name check as a replacement for WFP classification.

Use a non-dynamic, product-owned policy lifecycle (or another independently proven crash-safe mechanism). WFP documentation states that dynamic-session objects are automatically deleted when the session ends, including when the client process terminates. That behavior is unsuitable if Chromium descendants could outlive a crashed broker: removal of the deny rules could expose surviving children. The selected implementation must demonstrate that a broker crash cannot remove containment before the browser tree is terminated. Policy objects must be attributable to a product GUID/session ID, safely reconciled after restart, and deleted only after the Job Object/process-tree count is zero. Do not install a machine-wide default-deny firewall rule.

**Privilege/distribution gate:** prove the exact access required to open the filter engine and add/remove filters under a standard user account. If elevation or a helper service is required, define signing, installation, upgrade, repair, rollback and user-consent flows before implementation. No silent elevation and no unmanaged persistent filter.

**Proof required:** WFP state readback; exact ALE filter conditions/weights; test evidence for every Chromium child image; independent IPv4 and IPv6 TCP and UDP probes; proxy-positive tests; and broker kill/restart tests demonstrating no unfiltered interval.

References:
- [Microsoft: ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers)
- [Microsoft: filtering conditions available at each layer](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-conditions-available-at-each-filtering-layer)
- [Microsoft: filtering condition identifiers](https://learn.microsoft.com/en-us/windows/win32/fwp/filtering-condition-identifiers-)
- [Microsoft: WFP object/session lifecycle](https://learn.microsoft.com/en-us/windows/win32/fwp/object-management)
- [Microsoft: FwpmEngineOpen0 dynamic-session semantics](https://learn.microsoft.com/en-us/windows/win32/api/fwpmu/nf-fwpmu-fwpmengineopen0)

### 4.2 macOS — Network Extension content filter

**Candidate:** Evaluate a signed `NEFilterDataProvider` system extension using the `content-filter-provider-systemextension` Network Extension entitlement. Use each flow's source application identifier and process audit token to attribute traffic to the packaged Chromium executable/helper set. Permit only the exact local proxy TCP endpoint for those identities; drop all other IPv4/IPv6 TCP and UDP flows and drop flows with missing or unrecognized identity. Sign and verify every nested browser/helper executable in the release bundle; do not assume an unsigned Playwright download will have a stable app identity.

Constraints:

- The provider must demonstrate that its flow identity remains available and trustworthy for all Chromium subprocess types, including renderer, network-service, utility and crash-handler processes.
- The provider must demonstrate the OS's behavior when the extension is disabled, stopped, crashed, upgraded or awaiting user approval. If any such state can allow direct traffic from a surviving Chromium process, Browser must remain disabled and the supervisor must terminate the tree.
- Obtain the required Developer ID entitlement and package the extension as a system extension. The UI must explain OS approval and why it is needed; do not install or activate a network extension without explicit user consent.
- Do not substitute a transparent proxy that can pass a flow through directly when it declines to handle it. In particular, Apple documents that returning `false` from `NETransparentProxyProvider.handleNewFlow` or `handleNewUDPFlow` lets the flow communicate directly with its ultimate destination. Any such path would violate this ADR unless the direct flow is independently blocked.
- If flow attribution, crash behavior, entitlement availability, or user approval cannot be verified on a supported macOS version, report Browser unavailable on that version.

**Proof required:** signed helper identity inventory; source app identifier/audit-token readback for each process type; content-filter policy readback; user-approval/activation flow; direct IPv4/IPv6 TCP/UDP zero-connection/zero-packet tests; approved-proxy positive tests; provider crash/disable/restart tests; and signed/notarized packaged-runtime tests.

References:
- [Apple: NEFilterFlow sourceAppIdentifier](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceappidentifier)
- [Apple: NEFilterFlow sourceAppAuditToken](https://developer.apple.com/documentation/networkextension/nefilterflow/sourceappaudittoken)
- [Apple: Network Extension entitlement values](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.networkextension)
- [Apple: System Extensions and user approval](https://developer.apple.com/documentation/systemextensions/ossystemextensionrequestdelegate/requestneedsuserapproval(_:))
- [Apple: NETransparentProxyProvider direct-pass-through semantics](https://developer.apple.com/documentation/networkextension/netransparentproxyprovider)

### 4.3 Linux — cgroup v2 + eBPF; network namespace fallback

**Preferred candidate:** Place the Browser supervisor's unprivileged worker and all descendants in a dedicated cgroup v2 controlled by a small privileged broker. Attach a deny-by-default policy to that cgroup before Chromium launch. Use `BPF_PROG_TYPE_CGROUP_SOCK_ADDR` hooks for IPv4/IPv6 `connect` and UDP `sendmsg` paths, plus cgroup egress packet filtering for the actual IPv4/IPv6 packet path. Restrict socket creation/capabilities so Chromium cannot create raw or packet sockets outside the policy. Permit only TCP packets to the exact loopback proxy endpoint; all other addresses, ports, protocols and families are denied.

- The cgroup must be owned by the system manager/broker, and the unprivileged worker must not be able to migrate itself or descendants out of it.
- Attach and read back the policy before launch. Confirm descendants inherit the same enforcement.
- Do not treat `IPAddressAllow=` as sufficient by itself: systemd's IP allow/deny rules are address-based, not an exact proxy-port policy. Combine them with a reviewed, tested port-aware eBPF policy where used.
- systemd documents `IPAddressDeny=` / `IPAddressAllow=` as system-service functionality, not per-user service functionality. A design that requires a system service must include a minimal privileged broker, a narrowly scoped protocol, signed/package-managed units and explicit installation/consent. Never weaken the user's existing system-wide network policy.
- Require cgroup v2, the necessary BPF hooks, kernel support and permissions. Missing BPF or cgroup support is an unsupported configuration, not a reason to continue with proxy-only mode.

**Fallback candidate:** A dedicated network namespace with an isolated IPv4/IPv6 stack, loopback, nftables default-drop rules and a veth pair to a host-side proxy endpoint. The host side must not forward that veth to the Internet; it should expose only the proxy endpoint. A namespace is inherited by child processes and is destroyed when its last member exits, but creating/configuring the host-side veth and proxy route generally requires a privileged helper. An unprivileged `unshare` success alone does not prove that a safe proxy path or host-side isolation exists.

**Proof required:** kernel feature/capability preflight; cgroup ancestry and migration-denial proof; policy attachment/readback; IPv4/IPv6 TCP and UDP probes; raw/packet socket denial; namespace/veth and host-forwarding checks if using the fallback; positive proxy tests; helper crash, browser crash and cleanup tests; and supported-distribution coverage.

References:
- [Linux: network namespace isolation and veth devices](https://man7.org/linux/man-pages/man7/network_namespaces.7.html)
- [Linux: unshare namespaces](https://man7.org/linux/man-pages/man1/unshare.1.html)
- [systemd: resource-control and IPAddressAllow/IPAddressDeny/BPF controls](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)
- [eBPF: cgroup socket-address program type](https://docs.ebpf.io/linux/program-type/BPF_PROG_TYPE_CGROUP_SOCK_ADDR/)

## 5. DNS, proxy and bypass handling

- Chromium receives a numeric loopback proxy endpoint. Do not ask Chromium to resolve the proxy hostname.
- Do not allow direct DNS to the host resolver. The browser's attempts to use UDP/TCP 53, DoH, DoT or another resolver must be blocked by the same OS boundary.
- The local proxy is responsible for hostname resolution, A/AAAA validation, DNS-rebinding resistance and binding the validated address to the outbound connection. Keep this work in the #137 proxy/security review rather than duplicating it in the OS provider.
- Disable or avoid direct fallback/bypass behavior in Chromium's proxy configuration, but treat those settings only as defense in depth. The OS filter must still block a direct attempt even when the renderer, page, browser flags or proxy configuration request one.
- Deny UDP from Chromium even when the current Chromium build is configured to disable QUIC or WebRTC. The enforcement proof must deliberately attempt UDP, QUIC and WebRTC/STUN traffic rather than infer absence from command-line arguments.
- Protect the loopback proxy from unrelated local callers with a session token or equivalent peer authentication. The network boundary's loopback permit must not accidentally turn the proxy into a general local open proxy.

## 6. Lifecycle, failure and recovery rules

1. Allocate a unique session ID and bind the local proxy to its numeric loopback endpoint.
2. Resolve and pin the complete set of browser executable/helper identities for the packaged build.
3. Install deny-first rules and the exact proxy allow rule in one transaction/atomic attach operation.
4. Read back policy state and run a harmless local preflight probe. Only then create the browser process tree inside the covered identity/cgroup/namespace.
5. Verify actual process attribution and that every observed descendant is covered. Any unknown child image, missing identity or policy mismatch terminates the entire tree and leaves the feature unavailable.
6. On normal close, stop new Browser operations, terminate all descendants, wait until all process handles/cgroup members are gone, then remove only this session's policy.
7. On browser crash, kill/reap remaining descendants before policy cleanup. If cleanup cannot prove the tree empty, leave deny-only state in place and report a recoverable blocked state.
8. On broker crash, the OS policy must remain in force until the browser tree is gone. If the selected OS primitive cannot guarantee this, the design is not acceptable without a separately proven kill-before-unfilter mechanism.
9. At app startup, reconcile only filters/namespaces/cgroups carrying this product's ownership marker. Never delete unknown firewall objects, overwrite other providers' policies, or modify global firewall defaults.
10. On update/uninstall, require the same safe order. If stale policy cannot be safely reconciled, keep Browser disabled and surface a clear recovery diagnostic; do not silently delete a possibly active deny rule.

## 7. Acceptance test matrix

Run against real packaged Chromium, not only fake Playwright launchers. Use independent IPv4 and IPv6 listeners and packet capture on the host-side test interfaces.

| Test | Expected result |
|---|---|
| Direct TCP to controlled public and private IPv4/IPv6 listeners | Zero accepted connections |
| Direct UDP to controlled IPv4/IPv6 listeners | Zero datagrams received |
| Direct DNS A/AAAA, TCP and UDP 53 | Zero resolver packets/connections |
| QUIC, WebRTC/STUN, multicast, link-local, NAT64 and IPv4-mapped IPv6 attempts | No direct packet or flow reaches the controlled listener |
| HTTP, HTTPS CONNECT and WebSocket via the approved proxy | Success; proxy records the expected destination validation |
| Proxy endpoint wrong port/address, proxy stopped, token invalid | Browser launch or navigation fails closed; no direct fallback |
| Renderer, network-service, utility, GPU and crash-handler child traffic | All children remain covered |
| Unknown/unexpected descendant executable | Browser lease rejected or entire tree terminated before network access |
| Policy install/readback failure | No Chromium process starts |
| Native broker killed while browser is alive | No direct traffic; tree is terminated without an unfiltered interval |
| Browser tree crashes or is forcibly killed | Policy retained until all descendants exit, then only owned policy is removed |
| Desktop app restart, OS sleep/wake, logout and multiple concurrent sessions | No stale allow rule, cross-session proxy access or containment gap |
| Provider unavailable, entitlement absent, unsupported kernel, BPF disabled, or permissions denied | Browser unavailable; status never reports enforced |

For every matrix row, attach OS version/build, packaged app version, exact commit SHA, test command/source, process identity evidence, packet/connection counters and cleanup evidence. A successful automated run on an unrelated or superseded head cannot be transferred to the candidate.

## 8. Rollout and gate

- Keep the Browser launcher fail-closed on every platform until that platform's provider passes the complete matrix and independent review.
- Do not enable Browser on one OS merely because another OS has a working provider.
- Unsupported OS versions and configurations must be explicitly reported as unsupported; no fallback to application-level URL checks alone.
- The native implementation should be split into platform-specific PRs or one tightly scoped provider PR only after this ADR is independently reviewed. Include native packaging/signing, privilege/consent, lifecycle and upgrade tests in the same acceptance scope.
- Muse must independently verify each exact implementation head locally and report the commands, OS builds, process tree, observed TCP/UDP results and crash-cleanup results. GitHub CI is supporting evidence, not a replacement for this process-level proof.
- #147 remains OPEN/P0 until the full acceptance matrix is satisfied on every supported platform. This design-only document does not close or downgrade the issue.

## 9. Review questions — required before implementation

1. **Windows:** Can the chosen WFP identity cover every network-capable Chromium descendant before its first network call, and can a broker crash leave the deny policy active until the process tree exits?
2. **macOS:** Can Developer ID-signed content-filter system extension entitlement be obtained for the shipped product, and does flow attribution plus provider-failure handling prevent every direct-flow fallback?
3. **Linux:** Which minimum kernel/cgroup/BPF and systemd versions will be supported, and how will a privileged broker safely create and own the cgroup policy without changing host-wide firewall state?
4. **All platforms:** Can the proxy be authenticated and limited to the exact per-session TCP endpoint without permitting any other loopback or local-network egress?
5. **Release:** What explicit user-consent, elevation, signing/notarization, rollback and unsupported-platform UI is required?

Until these questions are answered with measured platform proof, the design remains proposed and Browser remains disabled.
