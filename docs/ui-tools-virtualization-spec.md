# Next UI slice — Tools list virtualization (~1,905-row stress case)

**Document type:** implementation specification only.  
**Status:** Draft / HOLD. This document does not change renderer code, styles, locale data, dependencies, tool behavior, or tests.  
**Remote base inspected:** `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`.  
**Sequencing:** This is the next UI candidate after P0-C. It does not supersede P0-C, waive its acceptance, or authorize work that conflicts with local-only P0-A.

## 1. Problem and goal

The Tools screen currently filters the in-memory result and renders every matching tool row. The `ToolsView.tsx` implementation uses `filtered.map(...)`; a large registry makes the renderer create a DOM subtree for every matching tool, including the name/group/source badges, toggle, description and expandable parameter schema.

The target stress case is approximately **1,905 tool rows** (operator-reported current scale). The implementation must use the dynamic `data.totalTools` / `data.tools` values returned by the existing `listBotTools` IPC path; it must not hardcode 1,905 as a production limit or truncate the registry.

Deliver a bounded, accessible virtualized tool list so initial rendering and scrolling do not mount all rows at once, without changing which tools exist, their order, filtering semantics, descriptions, controls, permissions or IPC behavior.

## 2. Existing behavior to preserve

The implementation must preserve the existing Tools screen contract:

- Existing bot selection and bot-change reload behavior.
- Existing `listBotTools` and `setBotToolEnabled` IPC calls and payload semantics.
- Existing search behavior across tool name, description and group.
- Existing group filter and enabled-only filter, including their combinations.
- Existing total/enabled/token summary and showing/total counts.
- Existing optimistic per-tool enable/disable behavior, rollback on IPC error, busy state and essential-tool warning.
- Existing source/read-only/cap/approval badges and expandable parameter schema.
- Existing loading, empty, no-match, error and retry states.
- Existing skills list, skills loading/error/retry and per-bot skill toggles. The skills section is not part of this virtualization slice and must remain behaviorally unchanged.
- Existing row identity based on `tool.name` and existing `data-testid` hooks, including `tool-row-<name>` and `tool-toggle-<name>`.

Virtualization is a rendering optimization only. It must not introduce a second tool registry, change core filtering/cap policy, alter enablement state, or move tool operations into the renderer.

## 3. Required virtualization contract

1. Render only the viewport's visible rows plus a bounded overscan window. The DOM row count must remain bounded as the total result count grows; rendering 1,905 matching rows must not create 1,905 mounted tool cards.
2. Preserve the filtered order exactly. The first and final result must be reachable by scrolling, and no result may disappear from search/group/enabled-only filtering because it is outside the current virtual window.
3. Use stable tool identity (`tool.name`) as the row key. Scrolling, filtering, toggling and remeasurement must not transfer a checkbox/busy state to another tool.
4. Support variable row heights. Tool descriptions and expanded parameter schemas can change a row's height; measurement/resize must update offsets without overlap, clipped content, blank gaps or scroll jumps that make the user's position unusable.
5. Keep schema disclosure operable when a row is virtualized. Expanding/collapsing a schema must remeasure the row; scrolling away and back must not leave stale height calculations.
6. Search/group/enabled-only changes must recompute the complete result set, update the showing count and produce a valid scroll range. They may reset the list scroll position to the beginning, but must not silently change tool enablement.
7. Keep enablement state authoritative outside the mounted row. A row toggled, virtualized out of view, then revisited must display the server-confirmed/optimistically retained state correctly; IPC failures must still roll back to the previous state.
8. Preserve keyboard operation and visible focus. Scrolling/recycling a row must not silently send focus to a different tool. Expose useful list semantics and item position/total to assistive technology where supported; do not claim that unmounted rows are visible to a screen reader.
9. Keep loading, error, no-bot and no-match states outside the virtual row window so they cannot be clipped by the virtual scroll region.
10. The implementation should use the existing React/runtime dependencies in the first slice. Do not add a virtualization package, change workspace manifests or lockfiles, or add a new runtime dependency without a separately reviewed justification.

## 4. Visual and design-system boundary

- Keep the existing Tools information hierarchy and controls; this slice does not redesign the screen.
- Use existing semantic CSS variables/design tokens for text, surfaces, borders, focus and spacing. Do not add hardcoded theme colors or redefine global tokens.
- Match the current light/dark/system/paper theme behavior.
- Keep the virtual scroll container usable at desktop and narrow renderer widths, without horizontal overflow or a nested-scroll trap.
- Reconcile with P0-A's final token/style changes before implementation. This spec does not assume that the local-only P0-A tokens or CSS have been pushed to public `main`.

## 5. Exact future implementation file boundary

The implementation PR must be restricted to:

- `apps/desktop/src/renderer/components/ToolsView.tsx` — bounded windowing, row measurement, scroll/focus handling; preserve existing IPC and filter behavior.
- `apps/desktop/src/renderer/styles.css` — virtual viewport, spacer/window layout, focus and narrow-width behavior only; use reconciled design tokens.
- `tests/tools-virtualization-v1.test.mjs` — focused regression coverage for bounded DOM rendering, complete navigation through the list, filters, row expansion/remeasurement, keyboard access and toggle persistence.

No locale change is expected in the initial slice: reuse existing Tools labels, counts, loading, error and empty-state copy. If implementation review proves that new user-visible copy is required, add matching keys to all six locales in a separately enumerated scope and update the P0-A overlap audit before coding.

No change to `App.tsx`, IPC, preload, coordinator/core tool filtering, tool definitions, policy/cap behavior, skill loading, package manifests, lockfiles or individual tool implementations.

## 6. P0-A overlap audit — implementation is BLOCKED

Muse's local `git diff main...ui/polish-p0` inventory (47 changed paths, measured locally and relayed for this specification) was compared against the future implementation file boundary above:

| Future implementation file | In the 47-file P0-A inventory? |
|---|---|
| `apps/desktop/src/renderer/components/ToolsView.tsx` | **YES** |
| `apps/desktop/src/renderer/styles.css` | **YES** |
| `tests/tools-virtualization-v1.test.mjs` | **NO** — new test path |

Result: **2 of 3 planned implementation paths overlap P0-A**. The documentation file added by this PR is not in the P0-A list.

Therefore this PR is deliberately **spec-only**. Do not open or implement the code slice, do not edit either overlapping file, and do not infer permission from this spec. Implementation remains blocked until Huy's P0-A decision and an explicit file-level reconciliation identify the authoritative final versions of `ToolsView.tsx` and `styles.css`. If the P0-A result changes the intended UI or design-token contract, update this spec before implementation.

This dependency is consistent with the current P0-C boundary: P0-C's `MemoryView.tsx`, `styles.css` and six locales are also in the P0-A inventory. Do not bypass that earlier UI slice.

## 7. Acceptance evidence required on the eventual implementation head

Muse must independently verify the exact implementation head; this author did not run local tests, build, typecheck, Electron or performance profiling.

Required checks:

- Focused test: `node --test tests/tools-virtualization-v1.test.mjs`.
- Existing Tools UI and tool-list tests remain green.
- `npm run build` and `npm run typecheck`.
- Full suite: `xvfb-run -a npm test`, with zero failures and exact pass/fail/skip counts recorded.
- Use a deterministic fixture containing at least 1,905 tools. Record total rows, mounted row count at initial viewport, after scrolling near the middle and at the final row, and after search/group/enabled-only filtering. Demonstrate that mounted rows remain viewport-bounded.
- Verify that the first and last tools remain reachable; toggle a tool, scroll it out of the window and back, and verify the state; exercise a long description and expanded parameter schema; verify keyboard focus and item-position semantics.
- Capture before/after screenshots or a short real-Electron interaction recording at the same screen size and theme. Include a filtered state and an expanded schema state. Record exact SHA, commands, locale, display size, timestamps and evidence hashes.

Static source assertions alone are not acceptance of virtualization performance or keyboard behavior.

## 8. Explicit non-goals and HOLD boundary

- No new tool, tool discovery, tool registry or backend feature.
- No change to filtering, caps, approvals, permission semantics, provider execution or IPC.
- No Skills virtualization or general-purpose virtualization framework.
- No P0-A branch edits and no direct write to `main`.
- No implementation PR until P0-A is reconciled and the implementation paths are cleared.

**Status: Draft / HOLD — specification only; not implementation-ready for coding until the P0-A overlap gate is resolved.**
