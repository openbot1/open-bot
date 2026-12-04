## Cycle 23:08 +07 — run diagnosis, PR #111 gate and UI slice hand-off (2026-12-04)

**GitHub provenance:** read directly from `openbot1/open-bot` GitHub REST/Actions at approximately **23:13–23:17 +07, 2026-12-04**. The run range below was paginated from Actions pages 1 and 2. Local checkout/UI values are explicitly marked as user-provided because the UI branch has not been pushed.

### Repo / PR / branch snapshot

- GitHub remote `main` remains `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`; GET `branches/main` returned this SHA.
- Open pull requests: **53**, highest PR **#111**; all 53 returned as Draft. #105–#111 remain Open / Draft / HOLD.
- Huy-provided local snapshot (not independently visible on GitHub): local main `5ee33a1c`, 3,992 tracked files / 1,532,490 lines; UI branch `ui/polish-p0` at `bd1e0036`, 46 files changed vs main (+3,972 / −1,328). The UI branch is not pushed and was not inspected or modified by this author.
- PR #89 was not modified.

### Corrected documentation items

1. **PR #111 branch label correction requested by Huy:** intended/canonical name provided is `fix/ci-bound-imessage-opener-and-isolate-connectors-v07-tests`, replacing the previous dossier text `fix/connectors-v07-imessage-process-timeout-20261204`. **Live GitHub discrepancy:** at approximately 23:13 +07, GET `pulls/111` returned `head.ref=fix/connectors-v07-imessage-process-timeout-20261204` and head SHA `4e3ea3e2a90041d139045874f8e2ac95fe304fdf`; branch search found the old ref and did not find `fix/ci-bound-imessage-opener-and-isolate-connectors-v07-tests`. This cycle records Huy's corrected label but does not claim GitHub has renamed the branch. Reconcile the actual remote PR head ref before a land decision; do not infer it from this body text.
2. **Cycle placement:** this Cycle 23 section is now at byte 0 / the very top of PR #110's body. The older 22:47/22:49 read-backs and Cycle 22:08 history remain below it; no read-back section is placed above a new Cycle heading.

### Run results read at 23:13–23:17 +07

- **#972** — completed / Failure; run ID `47362495920`, head `94418b5893030fc8d6da2d2940c013e3f4d446f8`, diagnostic job `145143479399`. The ninth test `draftImessage core: darwin open fallback writes a file when open fails (Linux host)` STARTed at `2026-12-04T15:16:09.522Z` with no END. The 45-minute external job command ended at `16:01:08Z`; GitHub log says **Process completed with exit code 124** and Node reported `Promise resolution is still pending but the event loop has already resolved`.
- **#973** — completed / Failure; run ID `47362513646`, same head, diagnostic job `145143534900`. Test 9 STARTed at `15:15:50.503Z` with no END. The 45-minute wrapper ended at `16:00:50Z`, exit **124**, same pending-promise message. These two runs independently confirm the unbounded synchronous `open` path as the repeated hang site.
- **#949, #950, #951** — all completed / Cancelled. #949 ID `47310601135`; #950 ID `47310607199`; #951 ID `47310614664`. #951 started `09:52:38Z` and was updated terminal at `15:49:58Z`: **5h57m20s**, with Ubuntu shard 1/4 Cancelled. None is a successful full-suite acceptance.
- **#952** — still In progress (run ID `47324224095`, head `716e18a51ed575c58ae10c3953c379e8cc7f108a`, PR #108). Six other jobs succeeded; Ubuntu shard 1/4 job `145011138161` is still In progress; diagnostic force-exit job is skipped. User-reported cap remains about **00:14:52 +07 on 2026-12-05**, so it had not reached that cap at this read.
- **#963** — still In progress (run ID `47352033052`, head `6199cf3ba60b76b78efe4cbec516e5adb7b5b608`, PR #109). Six other jobs succeeded; Ubuntu shard 1/4 job `145106678754` is still In progress; two diagnostic jobs are skipped.
- **#974** — In progress, ID `47363348630`, head `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`: Windows build/test and Windows platform jobs failed; Ubuntu and macOS platform jobs succeeded; Ubuntu and macOS build/test jobs are still In progress.
- **#975** — In progress, ID `47363354018`, head `de7d3d6c4c711f32ee4fa72b5ec62eb6497ae1d0`: Windows build/test and platform jobs failed; Ubuntu and macOS build/test jobs remain In progress; Ubuntu and macOS platform jobs succeeded.
- **#976** — In progress, ID `47363367679`, same head: Windows build/test and platform jobs failed; Ubuntu and macOS build/test jobs remain In progress; Ubuntu and macOS platform jobs succeeded.
- **#977** — In progress, ID `47363651464`, head `d0bd0614c2a4894059d81bcce334d08fc244d6f1` (dossier branch update at that point): Windows build/test and platform jobs failed; macOS build/test was Cancelled; Ubuntu build/test remains In progress; Ubuntu and macOS platform jobs succeeded.
- **#978** — In progress, ID `47363667951`, same head: Windows build/test failed; macOS build/test was Cancelled; Ubuntu build/test remains In progress; Ubuntu and macOS platform jobs succeeded.
- **#993** — Queued, ID `47369068516`, PR #110 pull_request event, head `caa5cc3a16624496e89564ea120adf5a692c2c08`. All six build/test and platform matrix jobs were Queued at read-back.

### Tally #888–#993

Actions pages 1 and 2 returned **106/106** sequential run numbers in the inclusive range; no gaps.

| Run-level status/conclusion | Count |
|---|---:|
| Failure | **61** |
| In progress | **7** |
| Cancelled | **14** |
| Success | **4** |
| Skipped | **7** |
| Queued | **13** |
| **Total** | **106** |

The seven in-progress runs at read-back were #952, #963 and #974–#978. The 13 queued runs were #979–#983 and #986–#993. Count is once per workflow run, not per job.

### PR #111 — explicit land decision

- #985 remains a valuable exact-head targeted result: the isolated Ubuntu diagnostic + build succeeded, **16/16** connector tests passed, and former test 9 completed in 137 ms. This is targeted proof for the regression path.
- **It is not sufficient for landing.** PR #111 changes core iMessage behavior and CI; its branch explicitly skips the full-suite and platform jobs. Missing gate: full exact-head acceptance (typecheck/build, all authoritative Linux shards/full tests, and platform CI on Ubuntu/Windows/macOS), plus independent review of the real macOS opener success/failure/3-second timeout branch. #985 does not exercise the real macOS opener branch.
- PR #107 is **not land-ready**: its #950 push and #951 PR runs both ended Cancelled in shard 1/4, not 7/7 green. Required predecessor chain #105 → #106 → #107 → #108 → #109 therefore remains blocked; #972/#973 specifically failed exit 124 on the known hang.
- Recommended order, conditional on each predecessor's own acceptance and Muse's independent verification: **#105 → #106 → #107 → #108 → #109 → #111**. #111 is based on main rather than stacked on #109, but keep it after that diagnostic chain so the diagnosis is recorded before remediation lands. At this read, **no PR in that chain is authorized to land**; do not merge or mark Ready.

### UI hand-off — P0-B then P0-C; no mockup approval or UI PR

Current source inspection at remote main `75ccf14b` confirms:
- `Sidebar.tsx` has **38 explicit `navItems`** in the public main snapshot; together with the primary Chat destination this explains a 39-destination target. The unpushed local `bd1e0036` may have changed this; coordinator must recount on that exact local head before freezing the data map.
- `MemoryView.tsx` has 14 tab IDs: `memories`, `blocks`, `blocks-editor`, `v2`, `graph`, `verbatim`, `notes`, `v3`, `v5`, `timeline`, `letta`, `v10`, `v11`, `v11-panel`.

**P0-B — group navigation + search**
- Proposed group map: Workspace (Chat, Dashboard, Plans); Marketplace & Integrations (Marketplace, Bot Marketplace, Plugin Marketplace, MCP Marketplace, MCP Apps, MCP Tasks, MCP Tasks Monitor, Connected Apps, Skills, Automations); Team & Collaboration (A2A, Team, Agent Teams v1/v2/v3, Group Chat, Channels); Runtime (Computers, Fleet, ACP Control, Fleet Console, Harness 2); Data (Memory, Canvas, Internet Data); Developer & Observability (Tools, Event Log, Voice Sessions, Run Log, Event Stream, Eval Harness, Eval v1.11, Eval Fleet, Activity Feed, Doctor Team); Settings.
- Expected files: extract pure route data to new `sidebarNavigation.ts`; render/search/group in new `SidebarNavigation.tsx` with its own `SidebarNavigation.css`; make only a narrow integration in `Sidebar.tsx`; add localized group/search/empty labels to all six locale JSON files only if missing; add a focused navigation test. Do not edit `App.tsx` or global `styles.css` for this slice. Preserve every existing `onOpen*` callback and route key.
- P0-A has already touched `Sidebar.tsx`, `App.tsx`, and `styles.css` per Huy. Thus P0-B is **not safe to develop concurrently in the same files**: wait for P0-A to freeze, apply/review on top of local `bd1e0036`, and keep the Sidebar integration to one contained hunk. New navigation component/data/CSS/tests can be prepared separately; do not rebase or cherry-pick over P0-A without coordinator review.
- Measurable gate: 39 destinations accounted for exactly once (reconcile the 38+Chat count against local bd1e0036); 7 groups and stable counts; search returns correct results including Vietnamese diacritic-insensitive queries; zero-result and clear-filter states; keyboard arrows/Tab/Enter/Escape; active route preserved; selecting each entry invokes its original handler. Capture real app screenshots at **1440×900 and 1280×800**, **light and dark**, with sidebar expanded/collapsed, menu open, search hit and no-result. No clipping/overflow; all names/labels visible; screenshots must report commit and viewport.

**P0-C — group the 14 Memory views without changing their behavior**
- Proposed groups: Core (memories, blocks, blocks-editor, v2) = 4; Knowledge (graph, verbatim, notes) = 3; Evolution & History (v3, v5, timeline) = 3; Advanced Engines (letta, v10, v11, v11-panel) = 4. Total 14.
- Expected files: new pure `memoryTabs.ts` map; new `MemoryNavigation.tsx` and its own CSS; one narrow integration in `MemoryView.tsx`; locale labels for four groups in all six locales if missing; a test asserting all 14 existing IDs appear once and still select the existing renderer.
- Keep the current tab ID union, current `setTab` values, existing `data-testid="memory-tab-*"`, existing component render branches and IPC untouched. This slice must only reorganize navigation; do not consolidate or delete underlying Memory engines.
- P0-C has low direct overlap with the three P0-A files reported by Huy, but it should start after P0-A's layout settles so the new local Memory navigation doesn't inherit unstable sidebar/global dimensions.
- Measurable gate: all 14 IDs visible through four groups, current selected ID persists during group changes, search/keyboard navigation reaches every tab, no content/IPC reset beyond current component-mount semantics, selected tab announced accessibly. Capture real app screenshots at **1440×900 and 1280×800**, **light and dark**, one per group plus a populated and empty/error state. No horizontal overflow, clipped Vietnamese text or inaccessible hidden tab.
- No screenshot/mockup is approval. Coordinator must deliver the complete real running screen suite only after P0-A stabilizes. This author did not touch `ui/polish-p0`, did not open a UI PR, and does not consider mockups approved.

### Release boundary

Release gate remains **HOLD, zero land-ready**. #49–#66 remain locked pending Huy's separate authorization. No merge, main commit/push, PR Ready transition or UI branch modification occurred.

---

## Cycle 22:08 +07 — isolate imessage opener hang, hard-kill test runner, new #111 (2026-12-04)

### Snapshot and scope

- Cycle time: **22:08 +07, Friday 2026-12-04**; live GitHub read-back for this update: approximately **22:41–22:43 +07**.
- Local values below were supplied as the latest Muse-verified local checkout snapshot, not measured by this GitHub-only author: local `main` `5ee33a1c`, 3,992 tracked files / 1,532,490 lines.
- GitHub remote `main`: `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`, unchanged.
- At cycle entry: 52 open PRs through #110, all Draft, zero land-ready, gate HOLD. After opening #111, latest public PR inventory read: **53 open PRs, all 53 Draft**.
- User-reported local UI branch `ui/polish-p0`: HEAD `83fe448e`, 46 changed files vs main. It remains local/unpushed. This cycle did not inspect, check out, edit, push or create a UI PR.
- PRs #49–#66 remain blocked pending Huy's separate authorization and were not touched.

### Root cause — test 9 calls the real Linux opener

The direct job log read reported by Huy at 22:24–22:28 +07 identified test 9 as the first test with a START and no END in both #972 and #973:

`draftImessage core: darwin open fallback writes a file when open fails (Linux host)`.

- #973 job START: `2026-12-04T15:15:50.503Z`; no END after more than 12 minutes at the user's log read.
- #972 job START: `2026-12-04T15:16:09.522Z`; no END after about 10 minutes at that read.
- The source test passes `platform: 'darwin'` while running on a Linux CI host.
- `packages/core/src/connectors/imessage.ts` treated that override as permission to run the real host command `open` synchronously via `spawnSync('open', [url], { encoding: 'utf8' })`, with no timeout. If the Linux compatibility opener/desktop integration waits indefinitely, the synchronous call blocks the Node test worker event loop. A node:test timeout cannot reliably interrupt a synchronous native child-process call. The hypothesis is strongly supported by the test and implementation; the precise internal wait inside the host `open` process was not traced.
- This explains why a 120-second Node test timeout did not produce an END in the instrumented in-process harness. It is consistent with (but does not by itself prove every detail of) the earlier #962 5/16 run: `connectors-v07.test.mjs` pending 2,392,086 ms and exit 124 after a 40-minute watchdog.

### New fix PR #111

- PR: https://github.com/openbot1/open-bot/pull/111 — `[DRAFT][HOLD] fix(ci): bound iMessage opener and hard-isolate connectors-v07 tests`.
- Branch: `fix/ci-bound-imessage-opener-and-isolate-connectors-v07-tests`.
- Base: `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`. This fix is based directly on main rather than #109's diagnostic-only branch so production source, test and CI harness can be reviewed independently of a temporary diagnostic branch.
- Head SHA: `4e3ea3e2a90041d139045874f8e2ac95fe304fdf`.
- Diff: 4 files, +187 / −15: `.github/scripts/run-connectors-v07-tests-isolated.mjs` (new), `.github/workflows/ci.yml`, `packages/core/src/connectors/imessage.ts`, `tests/connectors-v07.test.mjs`.
- Source fix: simulated `platform: 'darwin'` on a non-Darwin host no longer runs the host opener; it writes the file draft. On a real macOS host, `open` is bounded to 3 seconds, unused stdio is ignored, and timeout sends `SIGKILL` before falling back to the file.
- Runner fix: enumerate the expected 16 top-level test names and run each test serially in a separate Node child process. Emit UTC START/END, elapsed milliseconds, exit/signal and watchdog markers. A 120-second external watchdog kills the POSIX process group with `SIGKILL`; Windows uses `taskkill /T /F`. The next test can then run and the final summary counts pass/fail/timeouts.
- CI: exact-branch diagnostic job on Ubuntu; normal full-suite and platform jobs are skipped only on this PR's own branch. This diagnostic job is not a substitute for acceptance CI.
- PR remains Open / Draft / HOLD. No main commit/push, merge, Ready transition or release GO.

### #111 exact-PR CI evidence — run #985

- Run #985: https://github.com/openbot1/open-bot/actions/runs/47367294709; ID `47367294709`; event `pull_request`; head SHA `4e3ea3e2a90041d139045874f8e2ac95fe304fdf`.
- Job `diagnostic only — connectors-v07 (one killable process per test)`, ID `145160450717`: **Success**. Checkout, Node 24 setup, dependency installation, full repository build and isolated runner all succeeded. The regular full-suite and platform matrices were skipped by the exact-branch guards.
- Test log window: `2026-12-04T15:42:26.417Z` to `15:42:28.562Z` (about 2.15 seconds for all 16 child invocations).
- All 16 named tests: **16 pass / 0 fail / 0 timeouts**:
  1. INTEGRATION_TOOLS exports 29 tools; sends need approval, reads do not.
  2. unbound INTEGRATION_TOOLS: external tools fail with a clear not-connected error, no token.
  3. slack tools via mock fetch: list channels, read, send; token only in header, never in output.
  4. slack API error surfaces as a clear Error string (no token leak).
  5. email tools via mock fetch: list, read full message, send (raw RFC822 decodes).
  6. email_read without a token: clear connect guidance, no fetch attempted.
  7. teams tools via mock fetch: list teams+channels, send.
  8. imessage_draft on Linux writes a draft file and never claims it sent.
  9. draftImessage core: darwin open fallback writes a file when open fails (Linux host).
  10. parseTranscript: txt, vtt and json formats.
  11. summarizeTranscript is rule-based: decisions and action items split out, no model call.
  12. meeting tools: import txt transcript + summarize stored transcript (real files).
  13. meeting_transcript: missing file -> clear Error, not a throw.
  14. session box core: create/snapshot/restore round-trip, list, destroy.
  15. session box tools: create, snapshot, list, restore, destroy end to end.
  16. connector OAuth framework: auth URL, code exchange, refresh, registry, vault store.
- Test 9 in #985: START `15:42:27.488Z`; END `15:42:27.625Z`; elapsed 137 ms, exit 0, not timed out. It was the formerly hanging case.
- Final log line: `total=16 passed=16 failed=0 timed_out=0`.
- This is exact-PR Ubuntu diagnostic/build evidence, not a full-suite acceptance gate. Muse must independently inspect the change and decide whether the runner implementation meets production standards.

### #972 / #973 — previous diagnostic runs still not terminal

At the latest run-level and job-level re-read around 22:41 +07:

- #972 (push, ID `47362495920`, head `94418b5893030fc8d6da2d2940c013e3f4d446f8`) remains `in_progress`; diagnostic job `145143479399` remains `in_progress`.
- #973 (pull_request, ID `47362513646`, same head) remains `in_progress`; diagnostic job `145143534900` remains `in_progress`.
- Huy's live browser-log read identified the ninth test as the unmatched START, but a subsequent GitHub Actions job-log API read by this author continued to return `404 BlobNotFound` while those jobs were active; opening the direct job pages through this web session also failed. No terminal TAP summary or final run conclusion was independently retrievable in this read window. Do not claim #972/#973 have completed or use them as acceptance evidence.
- The 60-minute job caps had not yet expired at the 22:41 read-back. Keep their run-level state as In progress.

### #949–#952 and #963 — current job-level snapshot

All five runs remain In progress in the latest read-back; each acceptance run still has its Ubuntu shard 1/4 running. The other six jobs have succeeded; diagnostic-only jobs are skipped by design.

| Run | Run ID | Current state |
|---|---:|---|
| #949 | `47310601135` | 6 successful jobs; Ubuntu shard 1/4 running |
| #950 | `47310607199` | 6 successful jobs; Ubuntu shard 1/4 running |
| #951 | `47310614664` | 6 successful jobs; Ubuntu shard 1/4 running |
| #952 | `47324224095` | 6 successful jobs; Ubuntu shard 1/4 running |
| #963 | `47352033052` | 6 successful jobs; Ubuntu shard 1/4 running |

- #949 reported cap: approximately **22:47:34 +07**; it had not reached a terminal conclusion at the 22:41 read.
- #950 and #951 are exact-head runs for PR #107, SHA `00050f0696b5696fd3092c8f74aa3db087465f39`, but each is still only **6/7** jobs because shard 1/4 is running. **PR #107 is not land-ready.** Required predecessor order #105 → #106 → #107 remains; do not land from these incomplete runs.
- #952's reported cap remains approximately 00:14:52 +07 on 2026-12-05. #963 also has no terminal shard-1 result.

### Runs #974–#978 (PR #110)

Latest run-level states:

| Run | Run ID | Event / head | Run-level status |
|---|---:|---|---|
| #974 | `47363348630` | push / `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` | In progress |
| #975 | `47363354018` | push / `de7d3d6c4c711f32ee4fa72b5ec62eb6497ae1d0` | In progress |
| #976 | `47363367679` | pull_request / `de7d3d6c4c711f32ee4fa72b5ec62eb6497ae1d0` | In progress |
| #977 | `47363651464` | push / `d0bd0614c2a4894059d81bcce334d08fc244d6f1` | Queued |
| #978 | `47363667951` | pull_request / `d0bd0614c2a4894059d81bcce334d08fc244d6f1` | Queued |

Job-level read-back shows completed Windows build/test and Windows platform jobs are failing on these PR #110 runs. The corresponding Ubuntu platform jobs and (where completed) macOS platform jobs succeed, while some Ubuntu/macOS build-test jobs remain running or queued. No aggregate result is terminal yet; these are not PASS.

### CI tally — #888 through #978

GitHub Actions API inventory for `.github/workflows/ci.yml`:

- **91/91** run numbers present in inclusive range #888–#978; zero missing.
- Count each workflow run once by run-level conclusion/status, not by jobs.

| Run-level state | Count |
|---|---:|
| Failure | 59 |
| In progress | 10 |
| Cancelled | 11 |
| Success | 2 |
| Skipped | 7 |
| Queued | 2 |
| **Total** | **91** |

The ten in-progress runs are #949–#952, #963, #972–#976. The two queued runs are #977 and #978.

New PR #111 branch pushes also created runs #979–#984, and the PR event created #985. Those later runs are outside the requested #888–#978 tally. At read-back, #985 is In progress as a whole run even though its isolated diagnostic job has already concluded Success; do not mix this later PR run into the bounded tally.

### UI research hand-off — no UI PR, no local branch change

The local coordinator branch is reported as `ui/polish-p0` HEAD `83fe448e`, with 46 changed files vs main. It remains local/unpublished. No changes or PR were made by this cycle. The complete screen-by-screen hand-off specification follows.

### Complete UI research and screen specification — coordinator hand-off

#### Official product research read on 2026-12-04

- **Codex app:** OpenAI's official launch article (2026-02-02; Windows availability update 2026-03-04) describes project-organized threads, parallel agents, isolated worktrees, diff review/commenting and opening files in an editor. Skills extend tasks; Automations run on schedules and deliver results into a review queue. Its security model asks before elevated operations such as network access. https://openai.com/index/introducing-the-codex-app/
- **Claude Code Desktop:** Anthropic's official desktop redesign (2026-04-14) and current desktop docs describe a session sidebar filtered/grouped by status, project and environment; side-chat context branches; integrated terminal, file editor, diff and preview; draggable panes; Verbose/Normal/Summary modes; and usage/context visibility. Current docs: https://code.claude.com/docs/en/desktop. Settings scopes/precedence: https://code.claude.com/docs/en/settings. Redesign: https://claude.com/resources/articles/claude-code-desktop-redesign
- **Cursor Agents Window:** official Cursor 3.0/3.1 changelogs (2026-04-02 / 2026-04-13), 3.2 (2026-04-24) and official release notes document parallel agents across local/worktree/cloud/SSH, tiled persistent panes, pre-launch branch choice, diff-to-file navigation, multi-root workspaces, async subagents and Projects task List/Board with filters/tags. https://cursor.com/changelog/3-0 · https://cursor.com/changelog/3-1 · https://prod.cursor.com/docs/release-notes

The common lesson is not merely aesthetics: the product must expose project/session identity, branch isolation, agent state, live tool activity, approval decisions, evidence, changed files and review in one coherent workspace. The hand-off below adapts these workflows to open-bot; it does not copy another product's exact visual design.

#### Global shell and design tokens

**Desktop layout (validate 1440×900 and 1280×800):**
- App rail 56–64 px for Home, Chat/Agents, Projects, Tools, Marketplace and Settings.
- Project/session sidebar 240–264 px, resizable/collapsible. Group sessions by project and expose quick filter plus status filters.
- Main workspace flexible with minimum 520 px. Optional inspector 280–320 px, collapsible. Terminal, Editor, Diff, Preview and Logs are dockable tabs/split panes; persist user layout with Reset layout.
- Top bar 48–52 px showing project/repository, session title, branch/worktree, Local/Remote environment, status, model and permission mode. Never hide a dirty-branch/dirty-worktree warning.
- At narrow widths, convert inspector and secondary navigation to drawers; do not squeeze into three permanent columns.

**Spacing, typography and surfaces:**
- 4 px base grid: 4/8/12/16/20/24/32/40/48 px. Standard card padding 16 px; sections separated by 24–32 px; related controls 8–12 px apart.
- Navigation rows 36–40 px; buttons 36–40 px; aim for 40 px hit targets. Card radius 10–12 px; larger workspace panels 12–16 px.
- Inter UI font with tested Vietnamese precomposed and combining diacritics; fallback to system sans. Suggested hierarchy: 12 px metadata, 13 px dense nav, 14 px UI, 15–16 px body/chat, 20 px section, 24–28 px page title. Code/logs use separate monospace and independent zoom.
- One Lucide family; use 16 px for dense rows and 18–20 px for prominent controls. Provider logos may use official brand marks. Icon-only controls require accessible names and tooltips.
- Semantic dark surfaces: canvas, rail, panel, raised/hover, divider, primary/muted text, accent, focus, success, warning, danger. Three surface levels are a good base but must be distinguishable without hue alone. Verify WCAG AA: 4.5:1 normal text, 3:1 large text and clear focus/UI indicators.

#### Dashboard / Home

Goal: answer “what needs my attention?” not show decorative analytics.
- Header with project scope, project switcher and New task.
- Clickable counters: Running, Waiting for approval, Ready to review, Failed/Needs attention.
- Primary **Attention queue** ordered by urgency: approval request, failed execution, completed work awaiting review, stale/background task. Each item shows project, task/session, branch/worktree, environment, status, last activity/age and next action.
- Recent projects/sessions with last activity and outstanding work. Activity timeline includes agent started, approval requested, tool failed/passed, diff produced, commit/PR opened; every event links to the exact session/log location.
- First-run empty state: Add project / Open folder / Connect provider and 3–4 contextual starter tasks; no fake metrics.
- Filtered-zero state offers Clear filters. Loading uses content-shaped skeletons. Offline must distinguish local work from disconnected remote providers. Errors show retry and diagnostic details.

#### Settings

Settings is a grouped, searchable navigation, not a horizontal 14-tab strip.
- Header: Settings, “Find a setting…” search, breadcrumb and scope (This device / This project / Managed where supported).
- Left grouped nav 216–232 px; content max width 720–800 px; sticky header and conditional sticky Save/Revert row.
- Preserve every current tab, route ID, deep link and control. Map them into intent groups such as General; Appearance & Accessibility; Models; Providers & API; Tools & MCP; Permissions & Trust; Runtime & Environment; Memory; Integrations; Keyboard & Shortcuts; Notifications; Storage & Privacy; Updates; About/Diagnostics. If the current 14 tabs differ, map all existing destinations rather than replacing them.
- Sections have clear title, one-line description, labelled control, helper/validation text, effective value and source. Advanced options may collapse; security/permission controls must remain discoverable.
- For user/project/managed precedence, show the source and explain why a value is locked. Use immediate save only for simple reversible preferences; use explicit Save/Revert for multi-field and security-sensitive changes. Dirty state prompts before navigation.
- Destructive actions (clear memory, revoke credentials, reset) require confirmation describing scope, deletion and reversibility.
- States: skeleton; defaults/no settings file; managed/locked; invalid value; save pending/success/failure; provider connection test running/success/failure; offline.

#### Marketplace

Marketplace discovers/install capabilities; **Tools** manages the installed runtime catalogue.
- Search, categories, sort, installed/available, trusted/publisher filters.
- Cards show icon, name, purpose, publisher, type (integration/tool/MCP/skill/agent pack), version, compatibility and explicit state (Installed / Update available / Requires connection). Do not invent ratings.
- Detail view: description/screenshots, publisher identity, version history, OS/runtime compatibility, required provider, credential scopes, filesystem/shell/network permissions and external hosts, update/uninstall.
- Separate Install, Connect account and Enable. Explain local data vs external calls. Show exact permission scopes before consent and default to least privilege.
- Zero results explain active filters; network failure is not “no results”.

#### Chat with a real conversation

Build a populated active conversation using the actual running app/runtime states. Do not submit a mock transcript as proof of functionality.
- Session sidebar grouped by Project; filters: Running, Waiting for input, Needs approval, Ready to review, Failed, Completed, Archived. Each row shows title, repo/project, branch/worktree, Local/Remote environment, status, last activity and unread/attention marker.
- Chat header: task title, repository/project, branch/worktree selector and dirty indicator, environment, agent status, model, permission mode, context usage; pause/resume/stop/archive actions.
- Timeline distinguishes user messages, agent progress/result, plans, tool calls, approvals, failures and change summaries. Include timestamps and actor/source. Stream without forced auto-scroll when user browses history; offer Jump to latest.
- Tool activity card: tool name, Running/Success/Failed/Cancelled, start/elapsed time, purpose, collapsible input/arguments, stdout/stderr/output, affected files and Open log. Large outputs need search/copy/download; redact secrets.
- Approval card: exact operation/command/path/host/network access, impact and risk. Actions Allow once, Allow and remember this exact rule (only when policy supports it), Deny, Details. Do not make blanket allow the primary action. Show current permission mode.
- Plan card: steps, statuses, current step, verification evidence and plan revisions. Subagents show parent/child relationship and separate status.
- Changes card: file count/additions/deletions, file list, staged/unstaged distinction, Review diff. Comments attach to file/line and can be sent back to the agent.
- Right inspector tabs: Summary, Changes, Tasks/Subagents, Environment, Context. Show worktree path, branch, base SHA, process/terminal state and resource usage when available.
- Dockable Terminal, Editor, Diff, Preview and Logs. Layout persists. Terminal is bound to an explicit session/project and has explicit Stop/Restart; never silently reuse another project terminal.
- Side chat/follow-up must state it is a separate context branch and show whether its messages flow back to the main task.
- Composer: one primary control that switches Send → Stop during execution. Multiline input, attachments, @file/context picker, model and permission-mode selectors, context usage and queue state. Queue/send-now exists only while a turn is active. Do not create duplicate submit buttons.
- New session flow asks project/repo, base branch, Local/Worktree/Remote, worktree name and permission mode before launch. Show selected branch explicitly.
- Suggestions (3–4 specific examples) appear only in a genuinely empty session; remove them once a transcript exists.
- States: preparing/queued, planning, tool running, awaiting approval, awaiting user, paused, reconnecting, failed/retry, completed/review, cancelled, context near limit. Each has text and available actions, not just a color.

#### Tools

Operational catalogue, separate from Marketplace.
- Searchable list with filters for built-in/provider/MCP/agent tools, enabled/disabled, permission, connection health and category.
- Virtualize the roughly 1,905 tools discussed in current project context; stable row heights/keys, stable selection, keyboard up/down/Home/End/Enter, no blank rows/jump after filtering.
- Row: tool name, purpose, category/provider, enabled state, connection health, approval requirement and last-used only if telemetry exists. Do not use raw UUID as the primary label.
- Detail panel: description, parameter schema, examples, capabilities, destructive/network effects, required credential scopes, approval policy, provider health, recent invocation history/errors.
- Actions: enable/disable, configure, safe test with clear sample input, docs, connect provider. Write/destructive tools show approval behavior before enabling/invoking.
- Separate tool-enabled from provider-connected states; a tool may be enabled but unavailable because its provider is disconnected.
- Empty state reflects filters; error state distinguishes registry load from provider failure.

#### Core workflows

1. Project → Session: add/open repo, show trust boundary, choose base branch and Local/Worktree/Remote, create task, show in grouped sidebar.
2. Parallel agents: independent session/worktree rows, explicit branches/environments, stop/queue/focus, switch one worktree to foreground. Never conflate agent branch with user's main checkout.
3. Approval: Dashboard + session surface Waiting for approval; open exact command/scope; allow once or deny; record decision in timeline and log.
4. Running tool: live activity, elapsed time, output, cancel; failure shows exit code and log.
5. Review: completion yields change summary; diff jumps to exact file/line; comments and accept/reject chunk actions; display base/head SHAs.
6. Background: completed work enters review queue; failed work remains until acknowledged; archived work remains searchable.

#### Earlier Claude/Gemini style proposal — agree with constraints

- **Indigo #4f46e5 / #818cf8:** agree for brand and primary interaction only. Keep success/warning/failure in separate semantic colors with labels.
- **Inter:** agree for UI after testing all Vietnamese combining/precomposed glyphs at every weight and size; system fallback required. Use a distinct monospace for code.
- **Lucide:** agree on one icon family, but not one fixed size; retain provider-specific marks and accessible names.
- **One composer primary action:** agree with Send → Stop. Model, permission, attachment and context are secondary controls; approvals remain explicit action cards.
- **Centered empty state + suggestions:** agree only for first-run Dashboard and genuinely empty Chat. Suggestions must be product-specific and disappear for an active transcript.
- **Three dark surface levels:** agree as a foundation, not decoration. Semantic tokens, borders, focus and measured contrast matter more than gradients or glass.

#### Delivery gate before showing a “complete UI”

- Build the five connected screens above in the real running application, preserving every route, tab, tool and action.
- Provide screenshots from a real build (not Figma/generated composites) at 1440×900 and 1280×800 for Dashboard, Settings, Marketplace, an active Chat showing a real conversation/tool/approval/diff, and Tools.
- Add edge screenshots: first-run empty, loading, filtered zero-result, running tool, approval pending, failure/retry, long transcript, open inspector and narrow window. Check no horizontal overflow, clipped Vietnamese glyphs or unreachable destination.
- Label each screenshot with branch/commit, viewport, theme and state. For P0-B show all 39 nav entries preserved, grouped, searchable and keyboard accessible.
- Verify interactions separately: navigation/deep links, session status, worktree isolation, approval, tool invocation/cancel, diff review and keyboard/focus. Screenshots alone do not prove functionality.
- Coordinator owns implementation on local `ui/polish-p0`. This specification does not authorize this assistant to touch that branch, publish it, open a UI PR or claim mockup approval.

## Late read-back — 22:47:36 +07 (2026-12-04)

- The predicted #949 cap was approximately **22:47:34 +07**. At 22:47:36, GitHub still reported run #949 (`47310601135`) and its shard 1/4 job (`144964657347`) as `in_progress`, with no conclusion. The cap time having passed is not itself a GitHub terminal result; no timeout/failure is inferred.
- #950 (`47310607199`) and #951 (`47310614664`) still each have 6 successful jobs and Ubuntu shard 1/4 `in_progress`; both remain incomplete and PR #107 is not land-ready.
- #952 (`47324224095`), #963 (`47352033052`), #972 (`47362495920`) and #973 (`47362513646`) are also still `in_progress`.
- Active log retrieval for #972/#973 still returns `404 BlobNotFound`. Huy's earlier browser log read is the evidence for their unmatched test-9 START; no terminal log can yet be independently read in this session.
- Tally #888–#978 is unchanged at this read: **91 total; 59 failure / 10 in_progress / 11 cancelled / 2 success / 7 skipped / 2 queued**.

## Follow-up read-back — 22:49 +07 (2026-12-04): #949/#950 cancelled at cap

- Run #949 (`47310601135`) and run #950 (`47310607199`) have now become **completed / cancelled**. Their Ubuntu shard 1/4 jobs (`144964657347` and `144964679828`) are `cancelled`; each run's six other jobs succeeded and its diagnostic-only job was skipped. The expected #949 cap was about 22:47:34 +07; GitHub still showed it running at 22:47:36, then the later read-back recorded the cancellation. No TAP suite summary or successful shard-1 result is available, so these are not green full-suite runs.
- #951 (`47310614664`) and #952 (`47324224095`) remain In progress with shard 1/4 still running and 6 successful jobs each. #107 remains not land-ready; do not land.
- #963 (`47352033052`), #972 (`47362495920`) and #973 (`47362513646`) remain In progress. #972/#973 diagnostic test steps have no terminal status; job-log API reads still return `404 BlobNotFound`.
- Runs #974–#977 are In progress and #978 remains Queued at this read-back.
- Recounted by pagination across GitHub Actions pages 1 and 2: **91/91** run numbers present in #888–#978, no gaps. Updated run-level tally: **59 failure / 9 in_progress / 13 cancelled / 2 success / 7 skipped / 1 queued** (total 91). In-progress runs: #951, #952, #963, #972–#977. Queued: #978. The cancellations include #937–#946, #948–#950.

### Production boundary

- Release gate remains **HOLD**, zero land-ready.
- #49–#66 remain locked pending Huy's separate authorization and untouched.
- #105 → #106 → #107 ordering remains in force. #950/#951 are incomplete at 6/7, not green 7/7.
- PR #109 remains Open / Draft / HOLD and records the old diagnostic lane.
- PR #111 remains Open / Draft / HOLD, despite #985's 16/16 diagnostic success.
- No merge, main-branch commit, main push, Ready transition, candidate freeze, signing, notarization or release GO.
- PR #89 was not modified. Its body remains about 261,141 UTF-8 bytes of 262,144 bytes (1,003 bytes remaining, as previously read); this companion PR remains the continuation record.
- Authoring was GitHub-only. The CI job performed its own checkout, dependency installation, build and isolated test execution; this author did not run local build/test/typecheck or a local YAML parser.

**Disposition:** the test-9 root cause is strongly supported and the targeted fix + hard-kill harness passed all 16 connector tests on exact PR CI. Keep #111 Draft + HOLD pending independent review and complete acceptance/full-suite evidence. #972/#973 and #949–#978 retain the incomplete/live states above.


---

# Production readiness and CI run log — part 2

This append-only companion continues the production-readiness and CI evidence work tracked in PR #89. It deliberately keeps the cycle journal out of PR #89's nearly full body.

## Cycle identity

- Cycle requested: **21:38 +07, Friday 2026-12-04**.
- GitHub evidence read-back: approximately **22:14–22:17 +07, 2026-12-04**.
- Repository: `openbot1/open-bot`.
- Remote `main` read from GitHub: `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` (`snapshot: local main 5ee33a1c (PRs #45, #46, #47)`).
- Local checkout values supplied as Muse's direct local measurements at cycle entry, not independently measured by this GitHub-only author: local `main` `5ee33a1c6e87a25bbb12a45b144bc3fc3acd85ef`; 3,992 tracked files / 1,532,490 lines.
- Local UI branch reported at cycle entry: `ui/polish-p0` HEAD `4fa0fa0b`. This branch was not inspected, checked out, edited or pushed.
- Cycle-entry PR inventory reported by Muse: 51 open PRs through #109; 0 land-ready; release gate HOLD. The new continuation PR created from this cycle's documentation work is #110; re-read the open-PR count after creation.

## PR #109 — workflow syntax blocker corrected; diagnostic now scheduled

### Root cause

At PR #109 head `01ae124e793ee9a80ed62c5e8e3202c1c74be1af`, `.github/workflows/ci.yml` ended at the incomplete final platform step:

```yaml
      - name: Install dependencies
```

The `platform` job had no `run:` / `uses:` for that step and the remaining job body was absent. GitHub rejected the entire workflow before creating jobs. This explains the zero-job/check-run failures on runs #967–#971. The helper's earlier SyntaxError was already corrected separately; the helper itself was not the cause of this workflow-parser error.

### Change made on the PR branch only

- PR: #109, `[DRAFT][HOLD] ci: isolate connectors-v07 test-file hang`.
- Branch: `diagnostic/connectors-v07-file-20261204`.
- Base: `diagnostic/shard1-halves-20261204`, base SHA `6199cf3ba60b76b78efe4cbec516e5adb7b5b608`.
- Previous head: `01ae124e793ee9a80ed62c5e8e3202c1c74be1af`.
- Repair commit: `94418b5893030fc8d6da2d2940c013e3f4d446f8` — `fix(ci): restore complete platform job in connectors diagnostic workflow`.
- New head read-back: `94418b5893030fc8d6da2d2940c013e3f4d446f8`.
- Only `.github/workflows/ci.yml` was changed in this repair commit. The omitted platform tail was restored: `npm ci`, synchronized-version check, build, and `tests/platform.test.mjs`. Existing branch guards and the dedicated file-diagnostic job were retained.
- PR remains Open / Draft / HOLD. No commit was made to `main`.

### New CI executions

Both the branch-push event and pull-request event created workflow runs for the repair commit:

| Run | Event | Run ID | Status at read-back |
|---|---|---:|---|
| #972 | push | 47362495920 | In progress |
| #973 | pull_request | 47362513646 | In progress |

Both runs created the job named **`diagnostic only — connectors-v07 file (per-test timeout + timestamps)`**. On run #973, job ID `145143534900` had completed setup, checkout, Node 24 setup and dependency installation; the Build step was still in progress. The Linux test tools, Python setup, fixture generation, prepare-helper step and 16-test run step had not started at that read-back. Run #972 had the same diagnostic job in progress (job ID `145143479399`).

Therefore the workflow-parser blocker is cleared enough for GitHub to create the intended job, but **the 16 tests have not yet run**. No per-test START/END timestamps, TAP results, or identified hanging test are available at this snapshot. Do not claim diagnostic completion or a test-level diagnosis. Re-read both runs after the build and preparation steps complete.

### Previous #109 attempts

- #964 and #965: completed / skipped.
- #966: failed on the earlier head `319d57fa84149891bc382b91a6a2746ad9c7c217`; the prepare step hit the nested-template-literal SyntaxError. The target test step did not run.
- #967–#971: completed / failure with no jobs/check-runs because GitHub could not parse the workflow. The affected heads were `4d46d8b20dfa72edffd8ae94fcd81de767461362`, `c06d1711afa4188970092eac92ea1a8f8af9fa17`, `98636eb8b9129c49240bc2765118e2a8321bcd14`, `d1da17169ad907de2ba8db6d9245599195ee9177`, and `01ae124e793ee9a80ed62c5e8e3202c1c74be1af`.
- These runs provide no result for the 16 connectors-v07 tests.

## Existing long-running CI executions

Latest job-level read-back showed:

- Runs **#949, #950, #951 and #952** all remain In progress. Each has 6 successful jobs, Linux shard 1/4 still running, and one diagnostic-only job skipped.
- Run IDs: #949 `47310601135`; #950 `47310607199`; #951 `47310614664`; #952 `47324224095`.
- Reported job caps (+07): #949 22:47:34; #950 22:47:37; #951 22:49:43; #952 00:14:52 on 2026-12-05. Their shard-1 jobs had not concluded at the read-back.
- Run **#963** (push; run ID `47352033052`; head `6199cf3ba60b76b78efe4cbec516e5adb7b5b608`) also remains In progress: 6 successful jobs, Linux shard 1/4 active, and the diagnostic jobs skipped.
- Run #962 (PR event; run ID `47340275760`) is terminal failure. Half 5/16 hit its 40-minute process cap (exit 124); `tests/connectors-v07.test.mjs` remained pending for 2,392,086 ms. TAP: 829 tests / 827 pass / 1 fail / 1 cancelled / 0 skipped. Half 13/16 succeeded: 805 tests / 804 pass / 0 fail / 0 cancelled / 1 skipped. Separate assertion failure: `tests/eval-harness-v3-runner.test.mjs:377`, expected Docker args to contain `node:22-slim:latest`.

## CI run tally — #888 through #973

Live GitHub Actions API inventory for workflow `.github/workflows/ci.yml`:

- **86 / 86** run numbers present in the inclusive range #888–#973; no missing run number.
- Count each workflow run once by run-level conclusion/status, not by number of jobs.

| Run-level state | Count |
|---|---:|
| Failure | 59 |
| In progress | 7 |
| Cancelled | 11 |
| Success | 2 |
| Skipped | 7 |
| Queued | 0 |
| **Total** | **86** |

The seven in-progress runs at this snapshot are #949–#952, #963, #972 and #973. The seven skipped runs are #953, #955, #957, #959, #961, #964 and #965. Run #966 is counted as failure; #967–#971 are also counted as failure despite having no jobs because the workflow file was rejected before job creation.

## UI assessment — P0-B only

P0-A is being implemented by the local coordinator on `ui/polish-p0`; this branch was not touched. P0-B groups 39 navigation entries. The concept is separable, but it is **not yet safe to implement concurrently on main** without first comparing P0-A's changed-file list: both slices may touch the same sidebar/navigation shell, active-route state, shared styles or component hierarchy.

Safe boundary for a later P0-B slice: modify only the navigation grouping/filter component and its data/labels, preserve every destination and keyboard/active-state behavior, and avoid shell layout/sidebar files changed by P0-A. Until the P0-A file list is available for a disjointness check, keep P0-B at specification/review stage. No UI PR was opened in this cycle.

## Production boundary and verification limits

- Release gate remains **HOLD**; no PR is declared land-ready.
- PRs #49–#66 remain execution-restricted and were not checked out, applied, built, tested, imported or otherwise touched.
- `ui/polish-p0` was not touched.
- No merge, main-branch commit, main push, Ready transition, or production release action occurred.
- Authoring and source inspection were GitHub-only. No local build, test, typecheck or local YAML validation was run by this author. GitHub Actions execution is the only runtime evidence described above.
- PR #89 was not edited. Its body was read back at **261,141 UTF-8 bytes / 262,144 bytes**, leaving **1,003 bytes**; this companion file is the continuation record.

**Disposition:** #109 remains Draft + HOLD until run #972/#973 execute all 16 tests and their START/END markers and TAP output are independently reviewed. This documentation PR is also Draft + HOLD and is not a release approval.


## Follow-up read-back — diagnostic test process has started

A subsequent GitHub job-step read-back (after the initial 22:14–22:17 +07 snapshot above) confirms that both run #972 and run #973 advanced beyond the state captured earlier:

- Run #972 job `145143479399`: Build, Linux dependencies, Python 3.12, fixture generation and **Prepare instrumented single-file test copy** are all completed successfully. Step **Run only connectors-v07 with 120-second per-test timeout** is now `in_progress`.
- Run #973 job `145143534900`: the same setup/build/prepare steps completed successfully; the exact 16-test runner step is also `in_progress`.
- A live attempt to retrieve each active job's log through the GitHub Actions job-log endpoint returned `404 BlobNotFound` while those jobs were still running. No START/END lines or TAP output were exposed through that endpoint at this read-back.
- This changes the state from “test step not yet started” in the earlier snapshot to **“test step running”** now. It does not yet establish a per-test result, the number completed, a timeout, or which test hangs. Do not infer any of those outcomes until a completed/readable log is available.

The workflow syntax blocker is resolved at the job-scheduling level: GitHub parsed the corrected workflow and created the dedicated job on both push and pull_request events. PR #109 remains Open / Draft / HOLD.
