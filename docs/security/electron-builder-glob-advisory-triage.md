# Electron Builder glob advisory remediation

**Advisory:** [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)  
**Affected lock entry:** `node_modules/glob@7.2.3` (`dev: true`)  
**Status on this branch:** API-preserving install-time backport implemented; exact-head CI and independent review pending. npm audit will continue to report the upstream version because the installed package version is intentionally unchanged.

## Impact and reachability

The advisory describes an absolute `ignore` pattern being silently bypassed when the `root`/ `cwd` path contains brace or bracket glob syntax. An intended exclusion can therefore fail and return a file that the caller meant to ignore.

The current Electron 45.8.1 lockfile contains one `glob@7.2.3` node, marked dev-only through the Electron Builder / asar / rimraf packaging chain. It is a build/packaging dependency rather than an application runtime dependency. This classification lowers runtime reachability but does not make the packaging behavior safe to ignore.

A cross-major override to glob 14 is not accepted: legacy glob 7 consumers rely on the callable CommonJS export and `.sync` surface. The patched behavior must preserve that API and the exact lockfile version.

## Backport design

The branch adds `scripts/patch-glob-absolute-ignore.mjs` and wires it to the root `postinstall` lifecycle:

- The installer resolves the actual installed `glob/package.json` and applies only to exactly `7.2.3`. A production install that omits devDependencies has no glob package and safely skips the patch.
- A future glob version change fails closed so maintainers must re-review the dependency and remove or update the backport deliberately.
- `common.js` now initializes ignore matchers after `root` and `cwd` are known. Absolute ignore paths keep their filesystem root as a literal path value; each candidate is converted to a root-relative path with `path.relative()` before `Minimatch` evaluates only the suffix. This avoids treating real directory names containing braces, brackets, extglob or other magic characters as pattern syntax.
- Absolute globstar ignores also compile a root-anchored parent matcher, and both `isIgnored` and `childrenIgnored` test absolute candidates.
- No package version, dependency range, lockfile entry or glob CommonJS export is changed. No advisory is suppressed.

The implementation is adapted to glob 7's actual `common.js`/ `makeAbs` semantics; it does not copy the glob 14 internals or override a legacy consumer to a new major.

## Regression coverage

`tests/electron-builder-glob-absolute-ignore.test.mjs`:
- asserts the installed locked version remains `7.2.3`, the CJS callable/`.sync` API is present, and the install hook applied the backport;
- reproduces the advisory with both brace and bracket characters in the temporary root, `cwd` and `root`, plus an absolute ignore `/skip.log`;
- verifies root-relative absolute `/ignored-dir/**` pruning and preserves relative-ignore behavior;
- verifies fully qualified filesystem absolute file and globstar ignores via `path.join(root, ...)`, so Windows drive-root handling is exercised on the native Windows test runner.

This test is included in the existing full Node test matrix, which runs on Linux, Windows and macOS. The current branch must complete that matrix before this mitigation is considered validated.

## Audit and release disposition

The npm audit report still lists the upstream `glob@7.2.3` version by number (one underlying Moderate advisory may appear as multiple aggregate package entries). This is expected for a source patch that does not change the semver version; it is **not** an audit-clean claim.

Current disposition is **behavioral mitigation implemented, validation pending**. Keep P1 #592 open until:
1. the exact #613 head completes full CI, including this regression on all supported CI platforms;
2. an independent reviewer inspects the install hook and the absolute/relative ignore semantics;
3. the exact-lock audit is rerun and the remaining version-based advisory count is reconciled without suppressing it.

If the release policy requires zero outstanding Moderate findings rather than an accepted, independently verified backport, release remains blocked until a separately reviewed dependency migration is available.
