# P0-C — Memory navigation consolidation (14 existing tabs)

**Document type:** implementation slice specification only. This PR does not change the renderer, runtime, memory model, or existing tests.  
**Status:** Draft / HOLD.  
**Remote baseline inspected:** `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` on 2026-12-05, 21:15 +07.  
**Local UI branch boundary:** `ui/polish-p0` is currently local-only and its file list is not available from public GitHub. The implementation PR must re-check its changed-file list before coding to avoid overlapping the unpushed P0-A work.

## Goal

Keep the existing Memory destination as one screen and replace the current flat strip of 14 Memory tabs with a compact, searchable navigation grouped by purpose. This is an information-architecture change only: selecting a tab must continue to render the same existing component and use the same data/IPC path.

The live `MemoryView.tsx` source currently defines these 14 tab values:
`memories`, `blocks`, `blocks-editor`, `v2`, `graph`, `verbatim`, `notes`, `v3`, `v5`, `timeline`, `letta`, `v10`, `v11`, and `v11-panel`.

## Required grouping

| Group | Count | Existing tab values |
|---|---:|---|
| **Core** | 4 | `memories`, `blocks`, `blocks-editor`, `v2` |
| **Knowledge** | 3 | `graph`, `verbatim`, `notes` |
| **Evolution & History** | 3 | `v3`, `v5`, `timeline` |
| **Advanced Engines** | 4 | `letta`, `v10`, `v11`, `v11-panel` |

The groups are navigation labels only; they must not imply a migration or a change in ownership/semantics of the underlying memory engines. All 14 destinations remain available. No tab may be silently removed, renamed at the state-key level, or redirected to another component.

## Interaction and visual requirements

1. Render four clearly named group sections inside the existing `memory-tabs` navigation area. Each section shows only its own existing tab buttons and a visible count (4, 3, 3, 4).
2. Add a dedicated navigation-filter input. It filters the available tab buttons by the localized tab label and group label, case-insensitively. It must not reuse or change the existing memory-record search input (`memory-search`).
3. Empty filter results show a localized empty state. Filtering is navigation-only: it must not clear, reload, or otherwise mutate memory data. It must not silently change the currently selected tab. The active content remains visible while the user edits or clears the filter.
4. Preserve the existing selected-tab state values, tab labels, all 14 current `data-testid` hooks, and each existing component mapping. Add stable test IDs for the filter and group containers.
5. Expose the active selection accessibly (semantic button state such as `aria-pressed`, useful accessible names, and keyboard-operable controls). Keep the layout readable at desktop and narrow renderer widths; group sections should wrap/stack without horizontal overflow.
6. Do not change any panel's internal contents, operations, permissions, data contract, IPC channel, preload API, persistence, or export semantics.

## Exact implementation file boundary

The follow-up implementation PR is limited to:

- `apps/desktop/src/renderer/components/MemoryView.tsx` — grouped navigation, filter state and rendering; preserve the existing 14 tab branches.
- `apps/desktop/src/renderer/styles.css` — group layout, responsive wrapping, active/empty/filter states only.
- `apps/desktop/src/renderer/i18n/locales/vi.json`
- `apps/desktop/src/renderer/i18n/locales/en.json`
- `apps/desktop/src/renderer/i18n/locales/zh.json`
- `apps/desktop/src/renderer/i18n/locales/ja.json`
- `apps/desktop/src/renderer/i18n/locales/es.json`
- `apps/desktop/src/renderer/i18n/locales/fr.json`  
  Add the four group labels, filter label/placeholder, and no-match text with exact key parity and non-empty values in all six locales. Existing per-tab translations remain the source for the 14 tab labels.
- `tests/memory-navigation-p0c.test.mjs` — new focused tests for complete tab coverage, exactly-once group membership/counts, preserved test IDs/component mappings, filter behavior, and six-locale parity. Reuse the repository's existing Electron/CDP test conventions where practical.

No other implementation files are in scope without a separately reviewed follow-up. In particular, `App.tsx`, `Sidebar.tsx`, all 14 Memory panel components, core memory modules, main-process IPC, preload, and the pending starter-prompts slice are out of scope.

## Acceptance gates — code review alone is insufficient

### Automated checks on the exact implementation head

- Focused test: `node --test tests/memory-navigation-p0c.test.mjs`.
- Desktop build and typecheck: `npm run build` and `npm run typecheck`.
- Full suite: `xvfb-run -a npm test`; the run must complete with **zero failures** on the exact candidate head. Report passed / failed / skipped counts and the run URL; do not substitute a focused retest for the full-suite result.
- Verify all existing Memory UI tests still pass, including `tests/memory-ui-v095d4.test.mjs`, `tests/memory-v2-ui-v097.test.mjs`, and the existing graph/notes/Letta/v10/v11 UI coverage.

### Mandatory real-app visual evidence

Attach before/after PNGs to the implementation PR (or a retained CI artifact linked from it). These are a release acceptance requirement, not optional design references:

- **Before:** capture the current flat 14-tab navigation from the unmodified base commit.
- **After:** capture the grouped 4-section navigation from the exact implementation head.
- **Filter state:** include a third capture showing a non-empty filter result and its active tab, or provide an equivalent short CDP interaction recording plus screenshot.

All captures must come from the **actual built Electron desktop application**, launched under Xvfb — not a static mock, Storybook, source-rendered preview, or isolated component-only harness. Use the same disposable user-data profile/fixture bot, locale, screen size (recommended `1440x900x24`), and launch procedure for before and after. Navigate to the real Memory destination and capture the visible BrowserWindow using CDP `Page.captureScreenshot` or an equivalent window capture.

The evidence note accompanying the images must record:
- base SHA and implementation head SHA;
- exact build, launch, and capture commands;
- Xvfb screen size, locale, fixture/profile identity (non-sensitive), and capture timestamp;
- build/typecheck/full-test exit statuses and full-suite tally;
- screenshot filenames and their SHA-256 values.

A green static test or source review without the real before/after app screenshots is **not accepted** as P0-C visual verification. If the Xvfb app fails to start or a capture cannot be produced, report the blocker; do not replace the screenshots with fabricated or manually composed images.

## Explicit non-goals and sequencing

- No memory engine consolidation, deletion, renaming, migration, new backend, or new feature.
- No starter-prompts change for empty chat; that separate slice remains blocked until PR #113's Windows failure is resolved.
- No edits to the local-only P0-A branch from this specification PR.
- Implementation must first compare the P0-A changed-file list once Huy supplies/makes it reviewable. Keep this document PR isolated from the UI code branch.
- The implementation PR stays Draft/HOLD until Muse independently verifies the real app behavior, the required screenshots, and exact-head build/typecheck/full-suite results.

## Authoring and verification provenance

GitHub-only specification authoring. No build, test, typecheck, Electron launch, or screenshot capture was performed for this documentation PR. This PR is Draft / HOLD and is not implementation-complete or LAND-READY.
