import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const packagedWorkflow = readFileSync(new URL('../.github/workflows/packaged-electron-runtime-smoke.yml', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url), 'utf8');
const generate = readFileSync(new URL('../.github/scripts/generate-office-test-fixtures.sh', import.meta.url), 'utf8');
const fixtureGenerator = readFileSync(new URL('../tests/fixtures/gen-office-v087.py', import.meta.url), 'utf8');
const fullSuite = workflow.split('\n  platform:')[0];
const platform = workflow.split('\n  platform:')[1] ?? '';
const normalizedFullSuite = fullSuite.replace(/\s+/g, ' ');
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const aptSetupScript = fileURLToPath(new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url));

function createAptRestoreHarness(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'open-bot-apt-restore-test-'));
  const sourceDir = join(root, 'sources.list.d');
  const binDir = join(root, 'bin');
  const moveLog = join(root, 'sudo-mv.log');
  const apparmorDir = join(root, 'apparmor.d');
  mkdirSync(sourceDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  mkdirSync(apparmorDir, { recursive: true });
  const apparmorProfileSource = join(root, 'bwrap-userns-restrict-source');
  writeFileSync(apparmorProfileSource, '# isolated package-provided bwrap profile\\n');

  const sourceOne = join(sourceDir, 'microsoft-one.list');
  const sourceTwo = join(sourceDir, 'microsoft-two.list');
  const unrelated = join(sourceDir, 'ubuntu.list');
  writeFileSync(sourceOne, 'deb https://packages.microsoft.com/ubuntu stable main\n');
  writeFileSync(sourceTwo, 'deb https://packages.microsoft.com/ubuntu preview main\n');
  writeFileSync(unrelated, 'deb http://archive.ubuntu.com/ubuntu noble main\n');

  const sudoPath = join(binDir, 'sudo');
  const sudoScript = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'if [[ "$1" == "mv" ]]; then',
    '  printf "%s\\t%s\\n" "$2" "$3" >> "$SUDO_MV_LOG"',
    '  if [[ -n "$FAIL_RESTORE_PATH" && "$3" == "$FAIL_RESTORE_PATH" ]]; then',
    '    echo "simulated restore failure" >&2',
    '    exit 41',
    '  fi',
    '  exec /bin/mv "$2" "$3"',
    'fi',
    'if [[ "$1" == "install" ]]; then',
    '  args=("$@")',
    '  last_index=$((${#args[@]} - 1))',
    '  args[$last_index]="$APPARMOR_TEST_PROFILE_TARGET"',
    '  exec /usr/bin/install "${args[@]:1}"',
    'fi',
    'if [[ "$1" == "apparmor_parser" ]]; then',
    '  args=("$@")',
    '  last_index=$((${#args[@]} - 1))',
    '  args[$last_index]="$APPARMOR_TEST_PROFILE_TARGET"',
    '  exec "${args[0]}" "${args[@]:1}"',
    'fi',
    'if [[ "$1" == "apt-get" ]]; then exit "$APT_GET_EXIT_CODE"; fi',
    'echo "unexpected sudo command: $*" >&2',
    'exit 99',
  ].join('\n');
  writeFileSync(sudoPath, sudoScript);
  chmodSync(sudoPath, 0o755);

  const parserShim = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '[[ "$1" == "-r" && -s "$2" ]] || exit 91',
    'printf "%s\\n" "$2" >> "$APPARMOR_PARSER_CALLS"',
  ].join('\n');
  const bwrapShim = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'workspace=""',
    'while (($#)); do',
    '  case "$1" in',
    '    --chdir) workspace="$2"; shift 2 ;;',
    '    *) shift ;;',
    '  esac',
    'done',
    '[[ -n "$workspace" && -d "$workspace" ]] || exit 92',
    'printf "bwrap-userns-ok\\n%s\\n" "$workspace"',
  ].join('\n');
  for (const [command, contents] of [
    ['apparmor_parser', parserShim],
    ['bwrap', bwrapShim],
    ...['xdotool', 'import', 'ffmpeg'].map(command => [command, '#!/bin/sh\nexit 0\n']),
  ]) {
    const shim = join(binDir, command);
    writeFileSync(shim, contents + '\n');
    chmodSync(shim, 0o755);
  }

  return {
    root,
    sourceOne,
    sourceTwo,
    unrelated,
    moveLog,
    env: {
      APPARMOR_TEST_PROFILE_TARGET: join(apparmorDir, 'bwrap-userns-restrict'),
      APPARMOR_PARSER_CALLS: join(root, 'apparmor-parser-calls'),
      OPENBOT_APPARMOR_BWRAP_PROFILE_SOURCE: apparmorProfileSource,
      OPENBOT_APPARMOR_BWRAP_PROFILE_TARGET: join(apparmorDir, 'bwrap-userns-restrict'),
    },
    run() {
      return spawnSync('bash', [aptSetupScript], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: binDir + ':' + (process.env.PATH || ''),
          TMPDIR: root,
          OPENBOT_APT_SOURCE_LIST_DIR: sourceDir,
          SUDO_MV_LOG: moveLog,
          FAIL_RESTORE_PATH: options.failRestore ? sourceTwo : '',
          APT_GET_EXIT_CODE: String(options.aptExitCode ?? 0),
          APPARMOR_TEST_PROFILE_TARGET: join(apparmorDir, 'bwrap-userns-restrict'),
          APPARMOR_PARSER_CALLS: join(root, 'apparmor-parser-calls'),
          OPENBOT_APPARMOR_BWRAP_PROFILE_SOURCE: apparmorProfileSource,
          OPENBOT_APPARMOR_BWRAP_PROFILE_TARGET: join(apparmorDir, 'bwrap-userns-restrict'),
        },
      });
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('authoritative full suite uses eight Linux-only file shards with a 330-minute cap', () => {
  assert.match(fullSuite, /runs-on: ubuntu-24\.04/);
  assert.match(fullSuite, /name: build \+ typecheck \+ test \(ubuntu-24\.04, shard \$\{\{ matrix\.shard \}\}\/8\)/);
  assert.match(fullSuite, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(fullSuite, /timeout-minutes: 330/);
  assert.match(fullSuite, /fail-fast: false/);
  assert.doesNotMatch(fullSuite, /windows-latest|macos-latest/);
  assert.match(normalizedFullSuite, /xvfb-run -a npm test -- --test-timeout=300000 --test-shard=\$\{\{ matrix\.shard \}\}\/8/);
  assert.ok(normalizedFullSuite.includes('--test-timeout=300000'), 'slow real-CLI E2E tests receive a bounded five-minute test timeout');
});

test('Linux full-suite command keeps spec output and adds file-level progress diagnostics', () => {
  assert.ok(normalizedFullSuite.includes('--test-reporter=spec'));
  assert.ok(normalizedFullSuite.includes('--test-reporter=./scripts/ci/test-file-progress-reporter.mjs'));
  assert.ok(normalizedFullSuite.includes('--test-reporter-destination=stdout'));
  assert.ok(normalizedFullSuite.includes('--test-reporter-destination=stderr'));
  assert.match(fullSuite, /install-linux-test-deps\.sh/);
  assert.match(fullSuite, /generate-office-test-fixtures\.sh/);
  assert.doesNotMatch(setup, /libreoffice|soffice/, 'office PDF fixtures do not require a system office suite');
  assert.ok(generate.includes('reportlab==5.2.0'));
  assert.ok(fixtureGenerator.includes('from reportlab.pdfgen import canvas'));
  assert.match(fixtureGenerator, /pdf_canvas\.showPage\(\)/);
  assert.doesNotMatch(fixtureGenerator, /soffice|subprocess\.run/);
  assert.ok(generate.includes('Pillow==13.0.0'));
  assert.ok(generate.includes('reportlab==5.2.0'));
  assert.ok(setup.includes('bubblewrap'));
  assert.ok(setup.includes('apparmor-profiles apparmor-utils'));
  assert.ok(setup.includes('/usr/share/apparmor/extra-profiles/bwrap-userns-restrict'), 'Ubuntu 24.04 extra-profile location remains supported');
  assert.ok(setup.includes('/etc/apparmor.d/bwrap-userns-restrict'), 'newer Ubuntu package-installed profile location is supported');
  assert.match(setup, /if \[\[ "\$bwrap_profile_source" != "\$BWRAP_PROFILE_TARGET" \]\]/, 'an in-place package profile must not be copied onto itself');
  assert.match(setup, /sudo apparmor_parser -r/);
  assert.ok(setup.includes('--unshare-pid'));
  assert.ok(setup.includes('bwrap-userns-ok'));
  assert.match(setup, /AppArmor unprivileged user namespace restriction/);
  assert.doesNotMatch(setup, /kernel\.apparmor_restrict_unprivileged_userns=0/);
  assert.match(setup, /command -v bwrap/);
  assert.ok(setup.includes('packages.microsoft.com'));
  assert.ok(setup.includes("-print | sort"), 'selected Microsoft source order is deterministic');
  assert.match(setup, /trap restore_apt_sources EXIT/);
  assert.ok(setup.includes('restore_apt_sources()'));
  assert.ok(setup.includes('sudo mv "${backup_source_paths[$index]}" "${disabled_source_paths[$index]}"'));
  assert.ok(generate.includes('tests/fixtures/gen-office-v087.py'));
});

test('APT source restore paths are registered before the source is moved', () => {
  const sourcePathRegistration = setup.indexOf('disabled_source_paths+=("$source_file")');
  const backupPathRegistration = setup.indexOf('backup_source_paths+=("$backup_file")');
  const sourceMove = setup.indexOf('sudo mv "$source_file" "$backup_file"');

  assert.ok(sourcePathRegistration >= 0, 'original apt source path must be registered');
  assert.ok(backupPathRegistration >= 0, 'temporary backup path must be registered');
  assert.ok(sourceMove >= 0, 'the selected apt source must be moved to its backup');
  assert.ok(sourcePathRegistration < sourceMove, 'EXIT cleanup must know the original path before the move');
  assert.ok(backupPathRegistration < sourceMove, 'EXIT cleanup must know the backup path before the move');
});

test('APT cleanup attempts every restore and preserves backups after a failed restore', () => {
  const restore = setup.slice(
    setup.indexOf('restore_apt_sources()'),
    setup.indexOf('trap restore_apt_sources EXIT'),
  );
  assert.match(restore, /local exit_status=\$\?/);
  assert.match(restore, /trap - EXIT/);
  assert.match(restore, /set \+e/);
  assert.match(restore, /if ! sudo mv "\$\{backup_source_paths\[\$index\]\}" "\$\{disabled_source_paths\[\$index\]\}"; then/);
  assert.match(restore, /restore_failed=1/);
  assert.match(restore, /apt source backup retained at \$backup_dir/);
  assert.match(restore, /if \[\[ "\$exit_status" -eq 0 \]\]; then exit_status=1; fi/);
  assert.match(setup, /trap 'exit 130' INT/);
  assert.match(setup, /trap 'exit 143' TERM/);
});


test('APT cleanup restores every source after one restore fails and keeps the backup', { skip: process.platform !== 'linux' }, () => {
  const harness = createAptRestoreHarness({ failRestore: true });
  try {
    const result = harness.run();
    const output = (result.stdout || '') + '\n' + (result.stderr || '');
    assert.equal(result.status, 1, output);
    assert.equal(existsSync(harness.env.APPARMOR_TEST_PROFILE_TARGET), true, 'profile install stays in isolated test dir');
    assert.equal(readFileSync(harness.env.APPARMOR_PARSER_CALLS, 'utf8').trim(), harness.env.APPARMOR_TEST_PROFILE_TARGET);
    assert.equal(existsSync(harness.sourceOne), true, 'the later restore must still run');
    assert.equal(existsSync(harness.sourceTwo), false, 'the failed source must remain in its backup');
    assert.equal(existsSync(harness.unrelated), true, 'unrelated sources must remain untouched');

    const backupMatch = /apt source backup retained at (.+); restore it manually\./.exec(output);
    assert.ok(backupMatch, output);
    const backupDir = backupMatch[1];
    const backups = readdirSync(backupDir);
    const failedBackup = backups.find((name) => name.endsWith('-microsoft-two.list'));
    assert.ok(failedBackup, backups.join(', '));
    assert.equal(backups.some((name) => name.endsWith('-microsoft-one.list')), false, 'the restored source must no longer be in the backup directory');
    const moves = readFileSync(harness.moveLog, 'utf8');
    const failedRestore = moves.indexOf(join(backupDir, failedBackup) + '\t' + harness.sourceTwo);
    const restoredFirstSource = moves.indexOf(join(backupDir, '0-microsoft-one.list') + '\t' + harness.sourceOne);
    assert.ok(failedRestore >= 0, 'the selected restore must be attempted');
    assert.ok(restoredFirstSource > failedRestore, 'the remaining source is restored after the failed source');
  } finally {
    harness.cleanup();
  }
});

test('APT cleanup restores sources but preserves the apt-get exit status', { skip: process.platform !== 'linux' }, () => {
  const harness = createAptRestoreHarness({ aptExitCode: 17 });
  try {
    const result = harness.run();
    const output = (result.stdout || '') + '\n' + (result.stderr || '');
    assert.equal(result.status, 17, output);
    assert.equal(existsSync(harness.sourceOne), true);
    assert.equal(existsSync(harness.sourceTwo), true);
    assert.equal(existsSync(harness.unrelated), true);
    assert.equal(output.includes('apt source backup retained at'), false, output);
  } finally {
    harness.cleanup();
  }
});

test('packaged Electron smoke reruns when Linux dependency setup changes', () => {
  const triggerPaths = packagedWorkflow.slice(0, packagedWorkflow.indexOf('jobs:'));
  assert.ok(
    triggerPaths.includes('      - ".github/scripts/install-linux-test-deps.sh"'),
    'the packaged-runtime matrix must rerun when its Linux dependency installer changes',
  );
});

test('platform smoke tests remain enabled on Ubuntu, Windows and macOS', () => {
  assert.match(platform, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
  assert.match(platform, /node --test tests\/platform\.test\.mjs/);
});
