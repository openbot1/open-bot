#!/usr/bin/env node
/** Verify that a release tag still names the exact source commit being built or signed. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertReleaseTagPinned } from './release-tag-guard.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const releaseTag = process.env.RELEASE_TAG;
const sourceSha = process.env.SOURCE_SHA ?? process.env.GITHUB_SHA;
const repository = process.env.GITHUB_REPOSITORY ?? 'openbot1/open-bot';
const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;

try {
  const result = await assertReleaseTagPinned({
    repository,
    tag: releaseTag,
    sourceSha,
    token,
    version: manifest.version,
  });
  console.log('Verified release tag ' + result.tag + ' remains pinned to ' + result.sourceSha + '.');
} catch (error) {
  console.error('Release-tag verification failed: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
