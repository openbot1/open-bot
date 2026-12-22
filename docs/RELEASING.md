# Desktop release procedure

Updated: 2026-11-20. Applies to the electron-builder v26 configuration in this repository.

## What this pipeline publishes

The desktop package targets already declared in `apps/desktop/electron-builder.yml` are:

| Target | Artifact | Signing status |
|---|---|---|
| Linux x64 | AppImage | Not GPG-signed by this configuration |
| macOS arm64/x64 | DMG | Developer ID code signing + Apple notarization required |
| Windows x64 | NSIS installer | Authenticode code signing required |

The configured publisher is the repository's existing GitHub Releases provider (`openbot1/open-bot`). Build commands create/update a **draft** release so a maintainer can review artifacts and publish it. No separate update server is introduced. `publishAutoUpdate: false` deliberately suppresses electron-updater `latest*.yml` manifests because this app does not yet use electron-updater for installation; the current client continues to query the GitHub Releases API directly.

The update checker already reads the stable GitHub Releases endpoint and filters prerelease tags for `dogfood`, `nightly`, and `lab`. Once a release is published, the existing checker can discover it and the desktop app can open its release page.

**This does not implement in-app auto-install.** `UpdateService.quitAndInstallUpdate()` intentionally returns `installed: false`; the app does not download, verify and replace itself. A safe installer still needs signed artifact verification and end-to-end testing against a real release. Until that exists, users download and install manually from the official GitHub release page.

## Single version source

The root `package.json` is the canonical release version. Workspace package manifests and the corresponding `package-lock.json` entries are derived npm metadata.

```bash
npm run version:sync
npm run version:check
```

The sync runs before root build/typecheck/dev/dist entry points and before desktop workspace build/dist. The CLI reads the root manifest at runtime (falling back to npm's synchronized workspace version when relocated). Electron's `app.getVersion()` reads the desktop package version, which is synchronized before packaging.

When intentionally changing the product version:
1. Change only `package.json` at the repository root.
2. Run `npm run version:sync`.
3. Commit all changed workspace manifests and `package-lock.json`.
4. Require `npm run version:check` to pass before tagging.

Do not hand-edit workspace version numbers independently.

## Release prerequisites

All release commands require:

- A clean Git working tree.
- An exact tag matching the root package version: `v<version>`; prerelease tags may append `-dogfood...`, `-nightly...`, or `-lab...`.
- Workspace metadata passing `npm run version:check`.
- `GH_TOKEN` with permission to create/update releases in `openbot1/open-bot`.

The preflight script checks the host platform, tag, clean tree, synchronized versions, and required credentials. It never reads or prints certificate contents.

### macOS

Run on a macOS host. Configure these CI secrets/environment variables:

- `CSC_LINK`: base64 or path to a Developer ID Application `.p12` certificate.
- `CSC_KEY_PASSWORD`: certificate password.
- `APPLE_API_KEY`: App Store Connect `.p8` file path or base64 content.
- `APPLE_API_KEY_ID`: App Store Connect key ID.
- `APPLE_API_ISSUER`: App Store Connect issuer ID.
- `GH_TOKEN`: GitHub Releases publishing token.

The configuration sets `mac.forceCodeSigning: true`, `mac.hardenedRuntime: true`, and `mac.notarize: true`. Missing signing or notarization credentials must fail the release build rather than silently producing an unsigned/unnotarized DMG.

```bash
npm run release:mac
```

### Windows

Run on a Windows host. Configure:

- `WIN_CSC_LINK`: base64 or path to the Authenticode `.pfx`/`.p12` certificate (or `CSC_LINK`).
- `WIN_CSC_KEY_PASSWORD`: certificate password (or `CSC_KEY_PASSWORD`).
- `GH_TOKEN`: GitHub Releases publishing token.

The configuration sets `win.forceCodeSigning: true`.

```bash
npm run release:win
```

### Linux

Run on a Linux host with `GH_TOKEN`. The current configuration creates an AppImage, then publishes it to a draft GitHub Release:

```bash
npm run release:linux
```

The Linux AppImage is **not GPG-signed** by electron-builder. The protected-main native draft workflow generates a GitHub SLSA build-provenance attestation for the exact AppImage emitted under `apps/desktop/release`. The separate Sigstore signing workflow downloads the exact uploaded asset and refuses to Cosign-sign it until `gh attestation verify` succeeds for:

- repository `openbot1/open-bot`;
- signer workflow `openbot1/open-bot/.github/workflows/native-draft-release.yml`;
- source ref `refs/heads/main`;
- source digest equal to the protected-main dispatch commit SHA.

The resulting detached Sigstore bundle signs the verified AppImage bytes and is uploaded to the same draft Release. The two proofs serve different purposes: the build attestation binds bytes to the build workflow/source; the Cosign bundle records the signing workflow identity. A checksum or a Cosign signature without the build attestation is not accepted by this signing workflow. This procedure does not publish the Release.

## Verify the exact release artifacts before publishing

The preflight above checks the source tag, working tree, synchronized versions, host and credential presence. It does **not** prove that the generated DMG or NSIS installer is correctly signed, that Apple's notary service accepted the app, or that the final artifact contains the expected ticket. Perform the checks below on the native host against the exact files intended for the draft release.

### macOS DMG (native macOS host)

1. Verify the DMG container before mounting it:

```bash
hdiutil verify "<path-to-open-bot.dmg>"
```

2. Mount the DMG read-only, locate the bundled `open-bot.app`, then verify the nested code and Gatekeeper assessment:

```bash
hdiutil attach -readonly -nobrowse "<path-to-open-bot.dmg>"
codesign --verify --deep --strict --verbose=2 "<mounted-path>/open-bot.app"
spctl --assess --type execute --verbose=4 "<mounted-path>/open-bot.app"
```

3. Validate the notarization ticket on the exact distribution item to which it was stapled. The app bundle and disk image are separate possible stapling targets; validate the one the release process actually stapled:

```bash
xcrun stapler validate "<mounted-path>/open-bot.app"
# Or, when the DMG itself is the stapled item:
xcrun stapler validate "<path-to-open-bot.dmg>"
```

4. Record the notary submission as **Accepted**, inspect its log for errors/warnings, and verify that the Team ID / signing identity matches the release identity configured by the maintainer. Do not treat a successful `codesign` check alone as proof of notarization or Gatekeeper acceptance.

### Windows NSIS installer (native Windows host)

Run PowerShell against the final installer file:

```powershell
$signature = Get-AuthenticodeSignature -LiteralPath "<path-to-open-bot-setup.exe>"
if ($signature.Status -ne 'Valid') {
  throw "Installer Authenticode verification failed: $($signature.Status) — $($signature.StatusMessage)"
}
$signature | Format-List Status, StatusMessage, SignerCertificate
```

Also compare the signer certificate subject and thumbprint with the release identity approved by the maintainer. A `Valid` status proves that Windows validated the Authenticode signature chain for that file; it does not by itself prove that the signer is the intended open-bot publisher.

### Linux AppImage

The current AppImage target is **not GPG-signed**. Do not claim signature authenticity or treat a checksum as a digital signature. Record the digest of the exact file reviewed:

```bash
sha256sum "<path-to-open-bot.AppImage>"
```

Use the digest only to compare copies of that exact artifact (for example, the file reviewed locally and the file attached to the draft release).

### Final release approval

- Verify the exact final DMG / NSIS / AppImage files after packaging; do not substitute a source build, a different architecture, or a rebuilt file after verification.
- Keep the release in draft if any required native signature, notarization, ticket or publisher-identity check fails or cannot be performed.
- Record the artifact filename, SHA-256 digest, target architecture, native verification result and signer/notary identity in the release approval record.
- After uploading assets, compare the uploaded asset names and digests with the verified files. Do not publish if an asset changed after verification.
- These are maintainer-operated release checks, not checks executed by the source PR gate. The new checklist regression test only prevents this procedure from silently disappearing; it does not verify any real signature, notarization or artifact.

References: [Apple code-signature verification and Gatekeeper assessment](https://developer.apple.com/library/archive/documentation/Security/Conceptual/CodeSigningGuide/Procedures/Procedures.html), [Apple notarization and stapling workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow), and [Microsoft Get-AuthenticodeSignature](https://learn.microsoft.com/powershell/module/microsoft.powershell.security/get-authenticodesignature).

### Release approval record

For each candidate version, copy [`docs/RELEASE-APPROVAL-RECORD.md`](RELEASE-APPROVAL-RECORD.md) into the release evidence bundle or approval issue and fill it using the exact source commit and final uploaded files. The record captures the build/test gate, per-artifact hashes, native signing/notarization evidence, GitHub asset state and independent uploaded-file comparison. Do not put certificate files, passwords, API keys or other secrets in the record. Keep the GitHub Release in draft until every required row is complete and approved.


### Reconcile the exact uploaded bytes

After all platform artifacts have been built and uploaded to the **draft** GitHub Release, compare three independent values for every installer: the local final-file SHA-256, the SHA-256 of the independently downloaded release asset, and the digest returned by the GitHub Releases API. The helper below performs that byte comparison without publishing the release or changing any files.

Stage only the exact final installer files in `artifacts/local`. Download the uploaded assets separately into `artifacts/uploaded`, and save the authenticated API response for the same tag:

```bash
TAG=v1.2.3  # replace with the exact tag being verified
mkdir -p artifacts/local artifacts/uploaded
gh api "repos/openbot1/open-bot/releases/tags/$TAG" > artifacts/release.json
gh release download "$TAG" --repo openbot1/open-bot --dir artifacts/uploaded
node scripts/verify-release-assets.mjs artifacts/release.json artifacts/local artifacts/uploaded
```

The helper requires the Release to remain a draft, requires uploaded assets for Linux AppImage, macOS DMG and Windows NSIS (including any additional architecture-specific installers), and checks each matching filename, API size, canonical download URL and SHA-256 digest. A success means the local and independently downloaded bytes match the GitHub API digest for every configured installer. It does **not** establish publisher identity or replace native macOS code-signature/Gatekeeper/notarization checks or Windows Authenticode verification. It also does not make the GitHub API digest an independent trust anchor: the downloaded-file hash comparison is essential.

Run the regression test with:

```bash
node --test tests/release-asset-bytes-v1.test.mjs
```

Keep the Release in draft if the helper fails, any platform asset is missing, or any local file has changed since the native verification step. The helper is a local maintainer gate; it does not run signing, notarization, upload or publication.



## Native draft release workflow (manual, one platform per run)

After the release tag has been created on the approved `main` commit, the maintainer can use the **Native draft release** GitHub Actions workflow to build and upload one platform at a time. The workflow is manual-only and must be dispatched from the protected `main` branch; the tag is supplied as an input, not as the workflow ref. The validation job requires `GITHUB_REF_TYPE=branch`, `GITHUB_REF=refs/heads/main`, and `GITHUB_REF_PROTECTED=true` before checking out the immutable `github.sha` for that protected main dispatch. It verifies that the requested tag exists, resolves to the exact same commit SHA, and matches the root `package.json` version before passing that immutable source SHA to the native build jobs. The release preflight re-resolves the remote ref immediately before electron-builder starts; each target rechecks it after upload. The Linux Sigstore job checks out protected main and repeats the same version/tag/source binding before download, signing, bundle upload and after upload. A retag fails the run while the Release remains draft. This uses the approved `protect-main` branch ruleset and does not require or add a separate release-tag ruleset.

Before enabling it, create a GitHub Environment named `release` and configure real deployment protection in **Repository Settings → Environments → release**. The workflow's `environment: release` declaration only attaches the job to that Environment; it does not create approval rules automatically. Configure all of the following in GitHub settings:

- Add at least one named human **required reviewer** who is independent of the person dispatching the workflow. Enable **Prevent self-review** when the repository's Environment UI offers it; the dispatcher must not approve their own release.
- Restrict deployment branches/tags to the protected `main` branch. The workflow independently checks `GITHUB_REF_PROTECTED=true` and verifies the requested tag resolves to the exact dispatch SHA, but the Environment restriction is a separate defense-in-depth control.
- Do not configure bypass users/teams for this Environment unless the repository owner explicitly approves that exception. Confirm the required reviewer and branch restriction are visible in Settings before the first dispatch.
- Keep all release credentials as Environment-scoped secrets; do not copy them into repository-wide secrets or files.

The CI and native-release workflows pin Node.js `24.24.0` and npm `11.21.3`; the root `package.json` declares `packageManager: npm@11.21.3`. These are public toolchain-version pins verified by CI, **not secrets**. Keep version declarations in the workflow and package manifest; store only the credentials below as GitHub Environment-scoped secrets:

- All targets: `GH_TOKEN` with permission to create/update draft releases in `openbot1/open-bot`.
- macOS: `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`.
- Windows: `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`.

Run the workflow sequentially for `mac`, `win`, and `linux` using the same exact `release_tag`. A per-tag concurrency lock prevents overlapping upload jobs. Each job reruns version-check, build, typecheck, the full suite and platform tests on the tag's immutable commit SHA. It then confirms that the GitHub Release remains a draft and the target's installer assets are uploaded with positive sizes and SHA-256 metadata.

The workflow never publishes the Release automatically. Dispatch each platform against the same protected tag (for example, `gh workflow run native-draft-release.yml --ref main -f release_tag="$TAG" -f target=mac`); do not dispatch from a branch or pull request. It does not replace the native artifact verification steps above and does not make Linux AppImage signed. After all targets finish, complete the macOS Gatekeeper/notarization/stapler checks, Windows Authenticode publisher-identity check, Linux unsigned acknowledgement, and the local-vs-downloaded byte reconciliation step. Keep the Release in draft until the approval record is complete.


## Release order

1. Merge the release-gate and other approved hardening work only after the independent checks described in `docs/TESTING.md` are green on the intended source snapshot.
2. Confirm that `npm run version:check`, build, typecheck and the full test suite pass on the exact commit being released.
3. Create and push the exact version tag from the approved commit.
4. Run the platform release command on each native host with its secrets configured.
5. Review the draft GitHub Release, verify each artifact and signature/notarization on the target OS, then publish the draft manually.
6. Confirm the published release appears in the existing GitHub Releases API and the desktop app shows the official download link.

Do not run release commands from a pull-request build or while the working tree contains generated changes.

## Known release limitations

- No release artifacts were published in the GitHub repository when this document was authored.
- No code-signing or notarization was executed as part of this pull request.
- Release credentials are external prerequisites and must be stored as CI secrets; never commit certificates, private keys, passwords or API key files.
- Linux AppImage signing/GPG verification is not configured here.
- The current updater is check-and-manual-download only; self-install, automatic signature verification during update and end-to-end update migration remain unimplemented.
