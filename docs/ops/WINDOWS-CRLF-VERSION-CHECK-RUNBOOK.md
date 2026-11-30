# Windows CRLF version-check failure: root cause and verification

## Confirmed root cause

The Windows fast failure was a line-ending mismatch, not a version mismatch. The root package version and generated runtime version were both `0.2.0`; the generated `appVersion.ts` files could be checked out with CRLF on Windows, while `scripts/sync-version.mjs` constructed its expected source with LF. The strict whole-file comparison therefore treated equivalent generated source as different.

## Fix location

The normalization is in `scripts/sync-version.mjs`, in the read path for each generated runtime module:

```js
currentSource = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
```

It converts CRLF to LF in memory before comparing with the generated LF source. It does not change the version value or rewrite a file solely because its line endings differ. This implementation is in PR #79 (head `90e4cddf80fcf8785126994647d044bb7f8addc2`); verify that PR is present before relying on the fix in a release branch.

## Reproduce and regression-check

Run the focused regression test:

```sh
node --test tests/release-version-sync-cli-v1.test.mjs
```

The test named `version:check and version:sync accept CRLF generated runtime modules` creates both generated runtime-module fixtures with CRLF, verifies `--check` succeeds without rewriting them, exercises `version:sync` against separate manifest drift, and verifies a subsequent `--check` still succeeds while the generated files retain CRLF. The test is in PR #79's 233-line test file (`wc -l` count).

To reproduce the historical failure, use the pre-fix `scripts/sync-version.mjs` with a generated `appVersion.ts` written using CRLF, then run `npm run version:check`: the strict comparison reports the runtime module as out of sync even when its version value matches. Do not use a version-number mismatch as the reproduction; that is a different failure mode.

## CI acceptance signal

On a Windows PR run, confirm both jobs reach success:

- `build + typecheck + test (windows-latest)`: in particular, `Verify synchronized versions before build` succeeds, followed by Build, Typecheck, and `Test (Windows/macOS)`.
- `platform tests (windows-latest)`: `Verify synchronized versions before build`, Build, and Platform tests all succeed.

A successful platform-tests job alone proves that its Windows build and platform-test path passed; it does not prove the separate Windows build/typecheck/test job has completed. Record the run URL, job conclusion, and completion time when collecting release evidence.

## Related hardening

PR #80 adds `.gitattributes` with `* text=auto eol=lf` and a `git check-attr` regression guard. This is a repository checkout policy defense-in-depth; it complements rather than replaces the CRLF-safe comparison in PR #79.
