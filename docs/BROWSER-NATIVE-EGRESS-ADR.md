# Browser Process-Tree Egress Containment — Architecture Decision Record

- **Status:** Proposed; independent security review required before implementation.
- **Date:** 2026-12-19
- **Tracking:** P0 issue #147; related Browser SSRF work #136, #137 and #493; fail-closed candidate #629.
- **Scope:** Chromium launched by Browser v1 and Browser v2 in the local Electron desktop application.

> This document is a design proposal, not an implementation, platform-compatibility claim, security certification, or runtime test result. No OS-native process-tree boundary is accepted by this ADR. Browser must remain disabled/fail-closed until each supported platform passes the acceptance plan below.

## 1. Decision statement

Do not treat a local HTTP proxy, Chromium command-line flags, application-level URL validation, or renderer API restrictions as an OS-enforced network boundary. The required boundary must be installed and verified by the operating system before Chromium starts, cover the entire Chromium process tree, and deny direct IPv4 and IPv6 TCP and UDP egress.

The proposed architecture is a dedicated Browser supervisor, a separately identifiable Chromium executable, an application-owned loopback proxy, and a platform-native default-deny policy:

1. A supervisor starts the approved local proxy and obtains its exact loopback endpoint.
2. The OS policy allows the dedicated Chromium identity to connect only to that exact proxy endpoint over TCP. It denies every other network path, including direct TCP, UDP, DNS, DoH, QUIC, ICMP and raw sockets.
3. The supervisor launches Chromium only after it has installed and positively verified the policy and process containment.
4. The proxy remains outside the restricted Chromium boundary. It validates every destination, DNS answer and redirect hop before making an upstream connection.
5. The supervisor keeps the boundary active through child-process creation, browser shutdown, crashes and restart. Loss of the policy or its verifier is a fail-closed event.

The permitted proxy path is not a general loopback exception. It is restricted to a single literal loopback address, TCP, and the exact ephemeral port owned by the currently running proxy. No other localhost service is reachable.

## 2. Threat model and invariants

### In scope

- Chromium browser, renderer, network-service, utility, GPU, crash-handler and other child processes, including subprocesses created after startup.
- Direct IPv4 and IPv6 TCP and UDP sockets, DNS/bootstrap traffic, WebRTC/STUN, QUIC, ICMP and raw packet sockets.
- Process restart, child-process inheritance, policy installation/removal races, helper/provider crashes and forced termination.
- A malicious or compromised web page attempting to use any available browser network primitive to reach a local, private, link-local, metadata or public destination outside the approved proxy.

### Assumptions and limits

- The logged-in OS account and device are controlled by the user. This design does not protect against a compromised kernel, administrator/root, hostile software with equivalent privileges, or a malicious operating-system network extension.
- The native enforcement component and its installation/permission model must be reviewed per OS. A normal user-space process wrapper is not itself a security boundary.
- Chromium must run under a dedicated, least-privileged executable identity that the OS can distinguish from Electron main and the proxy. If packaging merges those identities or the selected OS API cannot reliably classify the full process tree, the platform is not accepted.
- The proxy's own destination validation remains necessary. This ADR does not claim that a native socket filter replaces SSRF checks or that the current proxy implementation has passed this ADR's tests.

### Required invariants

- **Default deny:** no Browser launch until enforcement is installed, verified and bound to the intended Chromium executable/process identity.
- **Single exception:** only TCP to the exact 127.0.0.1 ephemeral proxy port is permitted. No wildcard loopback range, IPv6 loopback alternative, port range, DNS exception or generic localhost permission is allowed without a separately reviewed design.
- **No direct datagrams:** UDP and raw sockets are denied for every process in the Chromium tree. QUIC, WebRTC/STUN and direct DNS therefore cannot bypass the proxy.
- **No identity ambiguity:** if the OS cannot identify a flow or process as belonging to the restricted Chromium tree, deny it. Do not infer that a browser child is trusted solely from its executable name.
- **Proxy validates upstream:** the proxy checks all address families and every redirect/connection hop before creating an upstream socket; it rejects loopback, private, link-local, multicast, reserved and metadata targets by default.
- **No silent fallback:** inability to install, verify, monitor or safely clean up the boundary leaves Browser unavailable. Proxy-only mode is not an accepted degraded state.
- **No host-wide side effects:** do not install a persistent machine-wide firewall rule or global VPN route for this feature.

## 3. Platform enforcement candidates

These are candidates for a native feasibility prototype, not pre-approved implementation choices. Independent review must confirm API behavior, OS support, entitlements/permissions, packaging and lifecycle before code is selected.

### 3.1 Windows — Windows Filtering Platform (WFP)

**Candidate:** a narrowly scoped WFP provider/callout or filter set, installed by a signed helper/service with explicit privilege and lifecycle ownership.

- Use Application Layer Enforcement (ALE) authorization layers to associate outbound flows with normalized application identity and user identity. The Windows design must distinguish the dedicated Chromium executable from Electron main and the proxy; a shared executable identity is not sufficient.
- Apply default-deny filters to outbound TCP connect and the first UDP send, and deny raw-socket/resource-assignment paths. Add explicit IPv4 and IPv6 filters. Test dual-stack and IPv4-mapped IPv6 behavior rather than assuming one family covers the other.
- Permit only the exact Chromium-identity to literal IPv4 loopback proxy TCP endpoint. Keep the proxy process outside the restricted identity so it can perform validated upstream connections.
- The helper/service must retain ownership of filter IDs and verify that effective filters are present at the expected layers with expected conditions. A successful helper return code alone is insufficient.
- Provider crash, service stop, stale filters, app update, uninstall and rollback require explicit cleanup/recovery. Never temporarily remove default deny while Chromium remains alive.

**Feasibility questions:** can selected ALE/callout layers deny every relevant TCP, UDP, ICMP and raw-socket path for all Chromium descendants without breaking the exact loopback exception? Can the helper authenticate the packaged binary identity across update/rollback? What happens when provider registration, driver signing, service startup or policy verification fails? The prototype must answer with native evidence.

**Identity limitation that must be resolved:** an ALE application-ID condition identifies a normalized executable path; it does not, by itself, prove parent-process lineage. Matching only the main Chromium image cannot be treated as proof that a child launched through a different helper executable is contained. The prototype must either demonstrate a native app/container/token identity inherited by every descendant, or explicitly mediate and enumerate every permitted child image while proving a compromised Chromium process cannot start an unrestricted executable. If neither can be enforced and verified, Windows is unsupported for Browser.

### 3.2 macOS — Network Extension content filter

**Candidate:** a signed and properly provisioned Network Extension content-filter provider using flow-level source identity. A separate app-proxy/VPN design is not assumed to be generally deployable for a standalone desktop app.

- Evaluate NEFilterDataProvider / NEFilterProvider with socket filtering enabled through filterSockets. Classify flows using documented source application and process identity metadata, including sourceAppIdentifier, sourceAppAuditToken and sourceProcessAuditToken.
- Explicitly account for system processes that create connections on behalf of an app: the source process audit token may differ from the source app audit token. Unknown, missing or conflicting source identity must be denied.
- Permit only the exact TCP flow from the approved Chromium identity to the current literal loopback proxy endpoint; deny other TCP, all UDP and other socket flows for the restricted Browser identity.
- Obtain and verify the appropriate Apple-granted Network Extension entitlement, provisioning, signing and user approval for each distribution channel. A successful local development build or entitlement string in source is not proof that the shipped app can install or activate the provider.
- Package, upgrade, disable and remove the extension using the supported macOS deployment model. The supervisor must distinguish “extension installed” from “filter active and enforcing.”

**Feasibility questions:** which macOS versions and distribution channels can install and activate the selected content filter with the required entitlement? Does the provider see every Chromium child/helper flow with stable source identity? Can it enforce TCP-only loopback proxy access while denying UDP, DNS, IPv6 and unidentified/system-mediated flows? What is the user-visible approval and recovery path if the extension is disabled or crashes?

### 3.3 Linux — cgroup v2 + eBPF

**Candidate:** a dedicated cgroup v2 subtree with attached eBPF cgroup and cgroup-skb programs, with Chromium and descendants confined to that subtree.

- Use cgroup socket hooks for IPv4/IPv6 connect and send-message operations, including connect4, connect6, sendmsg4 and sendmsg6, and egress packet enforcement through cgroup_skb/egress. Include socket-creation/raw-socket controls where required by the tested kernel and threat model.
- Place Chromium into the restricted cgroup before it can create network-capable children. Forked children inherit cgroup membership, but the implementation must also prevent Chromium from migrating itself or descendants out of the controlled subtree.
- Run Chromium unprivileged, without CAP_NET_RAW or equivalent capabilities. Only the trusted supervisor/helper may create and configure the cgroup and attach programs.
- Allow only the exact TCP loopback proxy tuple. Deny all other egress, including both address families and datagrams. Confirm packet-level egress filtering cannot be bypassed by alternate socket types or kernel paths.
- Feature-probe kernel, cgroup v2 delegation, BPF availability, required privileges and attachment points. Unsupported kernels or unavailable capabilities leave Browser disabled.

**Feasibility questions:** what is the minimum supported kernel and configuration? Can the package obtain a delegated cgroup and attach required programs without broad root privileges? Can Chromium and every helper be prevented from migrating to another cgroup? Which raw-socket and non-IP paths are covered? What cleanup behavior remains after supervisor crash or forced termination?

## 4. Common supervisor and lifecycle protocol

1. **Preflight:** verify OS version, architecture, supported native enforcement API, installed helper/provider version, signatures/entitlements, permissions and the dedicated Chromium executable identity. Any missing prerequisite returns available=false.
2. **Proxy start:** bind an ephemeral port on literal 127.0.0.1 using exclusive ownership. Do not bind 0.0.0.0, ::, a hostname or a wildcard interface. Publish only the endpoint and readiness state needed by the supervisor.
3. **Policy installation:** install a default-deny rule for the restricted Chromium identity, then the single exact TCP loopback exception. Verify effective OS policy through the native API; a successful helper return code alone is insufficient.
4. **Containment and launch:** create the process boundary first, launch Chromium inside it, verify the initial PID/process identity and confirm children inherit containment. Chromium must not receive privileges or handles that let it alter or escape the boundary.
5. **Monitoring:** continuously monitor the enforcement provider/helper, process identity, proxy liveness and policy. If any required state is lost or becomes unverifiable, terminate the entire Chromium process tree and report Browser unavailable.
6. **Normal shutdown:** stop new browser work, terminate and reap every Chromium descendant, verify the restricted process tree is empty, then remove the temporary allow exception and policy objects. Never remove policy while a restricted process can still issue traffic.
7. **Crash and forced termination:** policy ownership must not depend on the Electron renderer staying alive. The native helper/provider or OS-owned mechanism must preserve default deny while Chromium descendants exist, and safely clean up stale policy after all descendants are gone. Restart always repeats preflight, policy installation and verification.
8. **Upgrade/uninstall/rollback:** bind policy and helper identity to a versioned, signed installation. Update and rollback may not create a gap in which the old process runs without enforcement. Uninstall must not leave a broad, persistent firewall or filter behind.

If the platform cannot guarantee safe cleanup after the supervisor or provider crashes, that platform remains unsupported for Browser until a reviewed design resolves it.

## 5. Proxy and DNS interaction

- The Chromium process tree may communicate only with the exact local proxy endpoint. DNS resolution for remote destinations occurs outside the Chromium boundary, inside the trusted proxy or a separately reviewed resolver used by the proxy.
- Do not allow direct UDP/TCP DNS, DoH, DoT, QUIC or other resolver/bootstrap traffic from Chromium.
- The proxy validates every request and redirect hop before creating an upstream socket. Validate hostnames, literal IP addresses, mixed IPv4/IPv6 answers, IPv4-mapped IPv6, DNS rebinding, CNAME chains and redirect targets. Pin the selected validated address to the actual upstream connection so a second resolution cannot change the destination.
- Deny loopback, private, link-local, multicast, unspecified, reserved and metadata-service destinations by default. Any explicit local URL exception remains a separate user-visible policy and must not bypass process containment.
- Verify positive operation through the proxy for HTTP, HTTPS CONNECT and WebSocket, while controlled direct TCP/UDP attempts from the Chromium tree receive zero packets at external test listeners.
- Chromium command-line flags such as disabling QUIC or WebRTC may be defense in depth, but are not credited as enforcement evidence.

## 6. Verification and acceptance matrix

Every result must identify exact source SHA, packaged artifact SHA-256, OS version/build, architecture, Electron and Chromium versions, helper/provider version, policy state, test command, timestamps and raw output location. Test the actual packaged app on each supported OS; mocks, static tests and CI matrix declarations are supporting evidence only.

| Area | Required negative proof | Required positive proof |
|---|---|---|
| IPv4 TCP | Direct connection to controlled public and private listeners receives zero accepted connections | HTTP and HTTPS CONNECT through exact proxy succeed |
| IPv6 TCP | Direct connection to controlled IPv6 listeners receives zero accepted connections | IPv6 destination succeeds only when explicitly allowed by proxy policy |
| IPv4/IPv6 UDP | Direct datagrams to controlled listeners receive zero packets; include DNS, STUN and QUIC attempts | No UDP path is required for Browser; proxy TCP path remains functional |
| Raw sockets / ICMP | Raw socket creation/send and ICMP probes are denied | Not applicable |
| Loopback | Only the exact current proxy tuple succeeds; other loopback ports/services receive zero requests | Proxy health and approved request flow succeed |
| Process tree | Browser, renderer, network service, utility, crash/restart and spawned descendants remain contained | Normal browser workflow continues through proxy |
| Proxy validation | Private/metadata/loopback target, mixed DNS and redirect chain rejected before protected endpoint receives a request | Public HTTP, HTTPS CONNECT and WebSocket work |
| Lifecycle | Install failure, permission loss, provider/helper crash, browser launch failure, forced termination and restart never create an unfiltered window | Normal close removes temporary policy only after the process tree exits |
| Packaging/update | Install, upgrade, rollback and uninstall preserve or safely remove enforcement without leaving stale broad rules | Supported signed package installs and starts Browser only after successful preflight |

For every platform, capture OS-level enforcement state and controlled listener telemetry. A browser-side error message alone is not proof of zero egress. At least one test must attempt IPv4 and IPv6 TCP/UDP from a real contained Chromium child process, not merely from the supervisor process.

## 7. Unsupported platforms and fail-closed UX

- A platform is supported for Browser only after its native boundary and lifecycle tests pass on the minimum supported OS version and shipped package.
- A platform that cannot install, verify or recover the boundary reports Browser as unavailable with a stable, localized reason. Do not show a normal “closed browser session” state that implies the feature could be enabled by retrying.
- Do not allow command-line flags, caller-supplied launchers, MCP entrypoints, alternate Browser factories or renderer payloads to bypass the supervisor.
- Do not downgrade to proxy-only operation, even as a temporary compatibility mode.
- The app may continue to use unrelated local-first features while Browser is disabled.

## 8. Explicit non-goals

- No host-wide firewall policy, default-route/VPN change, packet-capture daemon or machine-wide DNS modification.
- No claim that a local proxy, Chromium flags, Electron sandbox, no_new_privs, a process group or a normal user-space wrapper alone blocks direct network traffic.
- No acceptance based only on unit tests, source grep, a green build, packaged startup, or tests that execute only from the supervisor process.
- No automatic enablement on an OS until its native implementation has been independently reviewed and tested.

## 9. Decision gates and required deliverables

Before platform implementation:
1. Muse or another independent security reviewer approves this ADR and the threat-model/platform assumptions.
2. A small native feasibility prototype for each proposed OS proves process identity, child inheritance, the exact loopback exception, IPv4/IPv6 TCP/UDP denial and failure/cleanup behavior.
3. Packaging, signing, entitlements, privilege acquisition, end-user consent and rollback procedures are documented and independently reviewed.
4. The implementation plan defines the minimum supported OS versions and explicitly lists unsupported configurations.

Before production acceptance:
1. The native implementation and tests are in dedicated branches/PRs, with exact-head CI and packaged runtime results.
2. Each supported OS passes the negative/positive matrix against the real packaged Chromium process tree.
3. Muse independently records the exact commit, OS versions, commands, listener evidence, policy observations and cleanup results.
4. Browser remains disabled until all required platform gates pass. A failure on one OS must not be masked by a pass on another.

**Current disposition:** P0 #147 remains OPEN / HOLD. This ADR intentionally does not close the issue, select a final implementation, or claim native egress containment exists.

## 10. Primary platform references

- Microsoft, [Application Layer Enforcement (ALE)](https://learn.microsoft.com/en-us/windows/win32/fwp/application-layer-enforcement--ale).
- Microsoft, [ALE layers](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-layers) and [ALE stateful filtering](https://learn.microsoft.com/en-us/windows/win32/fwp/ale-stateful-filtering).
- Apple, [NEFilterFlow](https://developer.apple.com/documentation/networkextension/nefilterflow), [filterSockets](https://developer.apple.com/documentation/networkextension/nefilterproviderconfiguration/filtersockets), [Content Filter Providers](https://developer.apple.com/documentation/networkextension/content-filter-providers), and [Network Extension provider deployment](https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment).
- Linux kernel, [libbpf program types](https://www.kernel.org/doc/html/latest/bpf/libbpf/program_types.html) and [cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html).

These references describe platform mechanisms; they do not establish that this repository has the required entitlements, privileges, package identity, OS coverage or tested implementation.
