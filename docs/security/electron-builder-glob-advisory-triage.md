# Residual Electron Builder `glob` advisory triage

**Disposition:** one disclosed Moderate advisory remains in the build-tool dependency graph. It is **not fixed, not suppressed, and not described as a clean audit**.

## Exact evidence

This assessment is tied to PR #613 head `edcf9fa23a88b8f7bad94eaca6d09f5753e9df08` and its exact-lockfile audit in [run 50181930040](https://github.com/openbot1/open-bot/actions/runs/50181930040), artifact [17175516321](https://github.com/openbot1/open-bot/actions/runs/50181930040/artifacts/17175516321).

The report contains **10 Moderate / 0 Low / 0 High / 0 Critical** vulnerability package entries. Those ten entries are the npm-audit aggregate effects of one underlying advisory, [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g), rather than ten independent root causes. The report records the advisory against `glob` and its Electron packaging dependency chain.

The advisory concerns an absolute `ignore` pattern being silently bypassed when the `root`/`cwd` path contains braces. The affected range is `<=14.0.5`; the advisory lists `14.0.6` as the patched release. This is an ignore/exclusion correctness failure, not a claim of arbitrary code execution.

## Reachability classification

The exact PR #613 lockfile resolves only one `glob` node, `node_modules/glob@7.2.3`, and npm marks it `dev: true`. The following related packaging packages are also marked `dev: true` in that lockfile:

- `@electron/asar@3.4.1` and `@electron/universal@2.0.3`;
- `app-builder-lib@26.18.0`, `dmg-builder@26.18.0`, and `electron-builder@26.18.0`;
- `electron-builder-squirrel-windows@26.18.0` and `electron-winstaller@5.4.0`;
- `rimraf@2.6.3` and `temp@0.9.4`.

The workspace manifest declares `electron-builder` under `apps/desktop/package.json` `devDependencies`, not `dependencies`. The exact dependency edges include:

- `app-builder-lib@26.18.0 → @electron/asar@3.4.1 → glob ^7.1.6`;
- `electron-winstaller@5.4.0 → temp@0.9.4 → rimraf@2.6.3 → glob ^7.1.3`.

This establishes a **build/packaging-tool-only** classification for the current audited lockfile; it does not establish that the packager is risk-free. A crafted or unexpected absolute exclusion pattern combined with a brace-containing root/cwd can still cause a file that was meant to be ignored to be returned during packaging or cleanup operations. The advisory therefore remains visible and must be reconsidered whenever the packager dependency graph changes.

A regression guard in `tests/electron-builder-semver-override.test.mjs` now asserts that every locked `glob` node and the enumerated Electron Builder/asar/rimraf chain remain dev-only. It is a dependency-graph boundary guard, **not** a mitigation for the underlying glob behavior.

## Why this branch does not force an upgrade

- `@electron/asar@3.4.1` declares `glob ^7.1.6`; `rimraf@2.6.3` declares `glob ^7.1.3`. Those consumers are on the legacy glob 7 API. A broad `glob@14` override is not an API-compatible substitution and is not accepted without a separately reviewed packaging migration and regression coverage.
- npm's suggested aggregate fix is `electron-builder@25.1.8`, a major-version downgrade from the current `26.18.0` packaging line. That is not a safe targeted remediation for this Electron 45 stack.
- The current Electron Builder 26 lockfile still routes through asar 3 / glob 7. A move to a newer builder/asar major requires a separate compatibility assessment, including Windows Squirrel packaging, native rebuilds, signing and all three packaged-runtime targets.

No audit entry is suppressed, no lock metadata is fabricated, and no `npm audit fix --force` is used. The focused audit guard for the semver GHSA continues to report the full whole-tree counts and unrelated findings.

## Release / follow-up decision

This record satisfies **triage and reachability classification only**. It does not close P1 #592 or authorize a release. Keep the one Moderate build-tool advisory disclosed. Revisit it when a compatible stable Electron Builder/asar/Squirrel dependency chain is available, or when a separately reviewed API-preserving glob 7 backport can be validated against the exact packager behavior. If the production threat model requires zero outstanding Moderate findings, the release remains blocked until that remediation is complete.

The dependency boundary test must stay in the full PR CI and the dedicated Electron Builder compatibility workflow. Any future change that makes a glob node production-reachable must fail that test and trigger a fresh security review.
