import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const SCRIPT = new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url);
const PROFILE_SOURCE_CANDIDATES = [
  '/usr/share/apparmor/extra-profiles/bwrap-userns-restrict',
  '/etc/apparmor.d/bwrap-userns-restrict',
];
const SUPPORTED = process.platform === 'linux'
  && existsSync('/usr/bin/timeout')
  && PROFILE_SOURCE_CANDIDATES.some((candidate) => existsSync(candidate));

const SUDO = "#!/usr/bin/env bash\nset -euo pipefail\nif [[ \"$#\" -ge 3 && \"$1\" == \"mv\" && \"$3\" == \"$SOURCE_TO_BREAK\" ]]; then\n  echo \"mocked apt source restoration failure\" >&2\n  exit 77\nfi\nif [[ \"$1\" == \"install\" ]]; then\n  args=(\"$@\")\n  last_index=$((${#args[@]} - 1))\n  args[$last_index]=\"$APPARMOR_TEST_PROFILE_TARGET\"\n  exec /usr/bin/install \"${args[@]:1}\"\nfi\nif [[ \"$1\" == \"apparmor_parser\" ]]; then\n  args=(\"$@\")\n  last_index=$((${#args[@]} - 1))\n  args[$last_index]=\"$APPARMOR_TEST_PROFILE_TARGET\"\n  exec \"${args[0]}\" \"${args[@]:1}\"\nfi\nexec \"$@\"";
const APT_GET = "#!/usr/bin/env bash\nset -euo pipefail\ncount=0\nif [[ -f \"$APT_CALL_COUNT_FILE\" ]]; then read -r count < \"$APT_CALL_COUNT_FILE\"; fi\ncount=$((count + 1))\nprintf \"%s\\n\" \"$count\" > \"$APT_CALL_COUNT_FILE\"\nprintf \"%s\\n\" \"$*\" >> \"$APT_CALL_LOG_FILE\"\nif [[ \"$APT_FAIL_MODE\" == \"always\" ]]; then exit 42; fi\nif [[ \"$APT_FAIL_MODE\" == \"first\" && \"$count\" -eq 1 ]]; then exit 42; fi\nif [[ \"$APT_FAIL_MODE\" == \"first-install\" && \" $* \" == *\" install --yes \"* ]]; then\n  install_count=0\n  if [[ -f \"$APT_INSTALL_COUNT_FILE\" ]]; then read -r install_count < \"$APT_INSTALL_COUNT_FILE\"; fi\n  install_count=$((install_count + 1))\n  printf \"%s\\n\" \"$install_count\" > \"$APT_INSTALL_COUNT_FILE\"\n  if [[ \"$install_count\" -eq 1 ]]; then exit 42; fi\nfi\nexit 0\n";
const APPARMOR_PARSER = "#!/usr/bin/env bash\nset -euo pipefail\n[[ \"$1\" == \"-r\" && -s \"$2\" ]] || { echo \"invalid mocked apparmor_parser invocation\" >&2; exit 91; }\nprintf \"%s\\\\n\" \"$2\" >> \"$APPARMOR_PARSER_CALLS\"\n";
const BWRAP = "#!/usr/bin/env bash\nset -euo pipefail\nseen_pid=0\nworkspace=\"\"\nwhile (($#)); do\n  case \"$1\" in\n    --unshare-pid) seen_pid=1; shift ;;\n    --chdir) workspace=\"$2\"; shift 2 ;;\n    *) shift ;;\n  esac\ndone\nif [[ \"$seen_pid\" -ne 1 || -z \"$workspace\" || ! -d \"$workspace\" ]]; then\n  echo \"invalid mocked bwrap namespace invocation\" >&2\n  exit 92\nfi\nprintf \"bwrap-userns-ok\\\\n%s\\\\n\" \"$workspace\"\n";
const NOOP = '#!/usr/bin/env bash\nexit 0\n';

function createHarness(failureMode = 'none', profileAlreadyInstalled = false) {
  const root = mkdtempSync(join(tmpdir(), 'openbot-apt-restore-test-'));
  const bin = join(root, 'bin');
  const sourceDir = join(root, 'sources.list.d');
  mkdirSync(bin, { recursive: true });
  mkdirSync(sourceDir, { recursive: true });
  const apparmorDir = join(root, 'apparmor.d');
  mkdirSync(apparmorDir, { recursive: true });
  const profileTarget = join(apparmorDir, 'bwrap-userns-restrict');
  const profileSource = profileAlreadyInstalled ? profileTarget : join(root, 'bwrap-userns-restrict-source');
  writeFileSync(profileSource, '# isolated package-provided bwrap profile\\n');

  const sources = [
    ['microsoft-azure.list', 'deb https://packages.microsoft.com/ubuntu/24.04/prod noble main\n'],
    ['microsoft-prod.list', 'deb [arch=amd64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n'],
    ['ubuntu-extra.list', 'deb http://archive.ubuntu.com/ubuntu noble main\n'],
  ];
  for (const [name, contents] of sources) {
    writeFileSync(join(sourceDir, name), contents);
  }

  const writeExecutable = (name, contents) => {
    const file = join(bin, name);
    writeFileSync(file, contents);
    execFileSync('/bin/chmod', ['755', file]);
  };
  writeExecutable('sudo', SUDO);
  writeExecutable('apt-get', APT_GET);
  writeExecutable('apparmor_parser', APPARMOR_PARSER);
  writeExecutable('bwrap', BWRAP);
  writeExecutable('sleep', NOOP);
  for (const command of ['xdotool', 'import', 'ffmpeg']) {
    writeExecutable(command, NOOP);
  }

  const env = {
    ...process.env,
    PATH: bin + ':/usr/bin:/bin',
    OPENBOT_APT_SOURCE_LIST_DIR: sourceDir,
    APT_CALL_COUNT_FILE: join(root, 'apt-count'),
    APT_CALL_LOG_FILE: join(root, 'apt-calls.log'),
    APT_INSTALL_COUNT_FILE: join(root, 'apt-install-count'),
    APT_FAIL_MODE: failureMode,
    SOURCE_TO_BREAK: '',
    APPARMOR_TEST_PROFILE_TARGET: profileTarget,
    APPARMOR_PARSER_CALLS: join(root, 'apparmor-parser-calls'),
    OPENBOT_APPARMOR_BWRAP_PROFILE_SOURCE: profileSource,
    OPENBOT_APPARMOR_BWRAP_PROFILE_TARGET: profileTarget,
  };

  return { root, sourceDir, sources, env };
}

function runInstall(env) {
  try {
    const stdout = execFileSync('/bin/bash', [SCRIPT.pathname], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: error.status ?? null,
      stdout: String(error.stdout ?? ''),
      stderr: String(error.stderr ?? ''),
      signal: error.signal ?? null,
    };
  }
}


function assertAppArmorPreflight(harness) {
  assert.equal(
    readFileSync(harness.env.APPARMOR_TEST_PROFILE_TARGET, 'utf8'),
    readFileSync(harness.env.OPENBOT_APPARMOR_BWRAP_PROFILE_SOURCE, 'utf8'),
    'the package-provided scoped profile must be available at the isolated parser target',
  );
  assert.equal(
    readFileSync(harness.env.APPARMOR_PARSER_CALLS, 'utf8').trim(),
    harness.env.APPARMOR_TEST_PROFILE_TARGET,
    'apparmor_parser must load the exact scoped profile',
  );
}

function aptCalls(env) {
  const file = env.APT_CALL_LOG_FILE;
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : [];
}

function cleanup(root) {
  rmSync(root, { recursive: true, force: true });
}

test('Linux apt installer retries a transient failure and restores only Microsoft sources', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('first');
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 0, result.stderr);
    assertAppArmorPreflight(harness);
    assert.deepEqual(
      aptCalls(harness.env),
      [
        '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 update',
        '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 update',
        '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 install --yes --no-install-recommends apparmor-profiles apparmor-utils bubblewrap xdotool imagemagick ffmpeg',
      ],
    );
    for (const [name, contents] of harness.sources) {
      assert.equal(readFileSync(join(harness.sourceDir, name), 'utf8'), contents);
    }
    assert.equal(result.stderr.includes('failed after'), false);
  } finally {
    cleanup(harness.root);
  }
});

test('Linux apt installer loads a profile already installed at the AppArmor target without self-copying', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('none', true);
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 0, result.stderr);
    assertAppArmorPreflight(harness);
    assert.equal(
      readFileSync(harness.env.APPARMOR_PARSER_CALLS, 'utf8').trim(),
      harness.env.APPARMOR_TEST_PROFILE_TARGET,
      'the in-place package profile must be loaded directly',
    );
  } finally {
    cleanup(harness.root);
  }
});

test('Linux apt installer retries a transient install failure after update succeeds', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('first-install');
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 0, result.stderr);
    assertAppArmorPreflight(harness);
    const aptOptions = '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120';
    const installCommand = 'install --yes --no-install-recommends apparmor-profiles apparmor-utils bubblewrap xdotool imagemagick ffmpeg';
    assert.deepEqual(
      aptCalls(harness.env),
      [
        aptOptions + ' update',
        aptOptions + ' ' + installCommand,
        aptOptions + ' ' + installCommand,
      ],
    );
    assert.equal(readFileSync(harness.env.APT_INSTALL_COUNT_FILE, 'utf8'), '2\n');
    for (const [name, contents] of harness.sources) {
      assert.equal(readFileSync(join(harness.sourceDir, name), 'utf8'), contents);
    }
    assert.doesNotMatch(result.stderr, /failed after/);
  } finally {
    cleanup(harness.root);
  }
});

test('Linux apt installer preserves the final apt exit status and restores sources after both attempts fail', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('always');
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 42, result.stderr);
    assert.equal(aptCalls(harness.env).length, 2, 'update must be attempted exactly twice');
    assert.match(result.stderr, /failed after 2 bounded attempt\(s\) \(exit 42\)/);
    for (const [name, contents] of harness.sources) {
      assert.equal(readFileSync(join(harness.sourceDir, name), 'utf8'), contents);
    }
    assert.doesNotMatch(result.stderr, /backup retained/);
  } finally {
    cleanup(harness.root);
  }
});

test('Linux apt installer fails closed and retains the backup when source restoration fails', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('none');
  harness.env.SOURCE_TO_BREAK = join(harness.sourceDir, 'microsoft-prod.list');
  let retainedBackup = null;
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /could not restore apt source/);
    const match = result.stderr.match(/apt source backup retained at (.+); restore it manually\./);
    assert.ok(match, result.stderr);
    retainedBackup = match[1];
    assert.ok(existsSync(retainedBackup), 'failed restore backup must remain available');
    assert.ok(readdirSync(retainedBackup).some(name => name.endsWith('microsoft-prod.list')));
    assert.ok(existsSync(join(harness.sourceDir, 'microsoft-azure.list')), 'the other source must still be restored');
    assert.equal(existsSync(join(harness.sourceDir, 'microsoft-prod.list')), false);
  } finally {
    if (retainedBackup) cleanup(retainedBackup);
    cleanup(harness.root);
  }
});
