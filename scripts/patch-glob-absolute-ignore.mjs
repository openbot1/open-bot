/**
 * Apply the API-preserving GHSA-c6wh-w8c3-cv3g backport to the exact
 * Electron Builder glob version in the lockfile.
 *
 * npm audit continues to report the upstream version number; this script
 * changes the installed dev-tool implementation without changing glob's
 * version or CommonJS export surface. Fail closed if the locked package
 * changes so a future upgrade cannot silently skip this mitigation.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let packagePath;
try {
  packagePath = require.resolve('glob/package.json');
} catch (error) {
  if (error && error.code === 'MODULE_NOT_FOUND') {
    // Production installs that omit devDependencies do not contain glob.
    process.stdout.write('glob 7 backport skipped: dev-only glob package is not installed.\n');
    process.exit(0);
  }
  throw error;
}

const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
if (packageJson.version !== '7.2.3') {
  throw new Error(
    'glob absolute-ignore backport expected glob@7.2.3, found ' +
      String(packageJson.version) +
      '; re-review the upstream fix before changing this install contract.',
  );
}

const commonPath = join(dirname(packagePath), 'common.js');
let source = readFileSync(commonPath, 'utf8');
const marker = 'function ignoreMap (self, pattern) {';
if (source.includes(marker)) {
  const requiredMarkers = [
    'absoluteIgnoreMatcher',
    'absoluteGlobstarMatcher',
    'absoluteIgnoreRoot',
    'makeAbs(self, candidatePath)',
    'path.relative(item.absoluteIgnoreRoot, absoluteCandidate)',
  ];
  for (const required of requiredMarkers) {
    if (!source.includes(required)) {
      throw new Error('glob 7 absolute-ignore backport is incomplete: missing ' + required);
    }
  }
  const existingLines = source.split(/\r?\n/);
  const setupStart = source.indexOf('function setupIgnores (self, options) {');
  const setupEnd = setupStart < 0 ? -1 : source.indexOf('\n}', setupStart) + 2;
  const ignoreMapStart = source.indexOf('function ignoreMap (self, pattern) {');
  if (!existingLines.includes('function ignoreMap (self, pattern) {') ||
      setupStart < 0 || setupEnd <= 1 || ignoreMapStart < setupEnd) {
    throw new Error('glob 7 absolute-ignore backport marker exists but module-scope ignoreMap is incomplete.');
  }
  process.stdout.write('glob@7.2.3 absolute-ignore backport already applied.\n');
  process.exit(0);
}

function replaceExactlyOnce(input, before, after, label) {
  const first = input.indexOf(before);
  if (first < 0 || input.indexOf(before, first + before.length) >= 0) {
    throw new Error('Cannot safely patch glob@7.2.3 common.js: expected one ' + label + ' block.');
  }
  return input.slice(0, first) + after + input.slice(first + before.length);
}

source = replaceExactlyOnce(
  source,
  [
    '  if (self.ignore.length) {',
    '    self.ignore = self.ignore.map(ignoreMap)',
    '  }',
  ].join('\n'),
  [
    '  if (self.ignore.length) {',
    '    self.ignore = self.ignore.map(function (pattern) {',
    '      return ignoreMap(self, pattern)',
    '    })',
    '  }',
  ].join('\n'),
  'ignore-map registration',
);

source = replaceExactlyOnce(
  source,
  [
    '  setupIgnores(self, options)',
    '',
    '  self.changedCwd = false',
  ].join('\n'),
  [
    '  self.changedCwd = false',
  ].join('\n'),
  'early ignore initialization',
);

const rootNormalization = [
  '  if (process.platform === "win32")',
  '    self.root = self.root.replace(/\\\\/g, "/")',
].join('\n');
source = replaceExactlyOnce(
  source,
  rootNormalization,
  [
    rootNormalization,
    '',
    '  // Build absolute ignore matchers only after self.root and self.cwd exist.',
    '  setupIgnores(self, options)',
  ].join('\n'),
  'root initialization boundary',
);

const oldIgnoreMap = [
  '// ignore patterns are always in dot:true mode.',
  'function ignoreMap (pattern) {',
  '  var gmatcher = null',
  "  if (pattern.slice(-3) === '/**') {",
  "    var gpattern = pattern.replace(/(\\/\\*\\*)+$/, '')",
  '    gmatcher = new Minimatch(gpattern, { dot: true })',
  '  }',
  '',
  '  return {',
  '    matcher: new Minimatch(pattern, { dot: true }),',
  '    gmatcher: gmatcher',
  '  }',
  '}',
].join('\n');

const newIgnoreMap = [
  '// ignore patterns are always in dot:true mode.',
  'function ignoreMap (self, pattern) {',
  '  var gmatcher = null',
  '  var absoluteIgnoreMatcher = null',
  '  var absoluteGlobstarMatcher = null',
  '  var absoluteIgnoreRoot = null',
  '  var normalizedPattern = pattern',
  '  var absolutePattern = normalizedPattern',
  "  if (process.platform === 'win32')",
  "    normalizedPattern = normalizedPattern.split('\\\\').join('/')",
  '',
  '  if (isAbsolute(pattern)) {',
  '    // Anchor fully qualified paths to the actual glob root before Minimatch',
  '    // sees them. This keeps brace/bracket characters in real root names literal',
  '    // for both POSIX and Windows drive-qualified absolute paths.',
  "    absoluteIgnoreRoot = makeAbs(self, '/')",
  '    var relativeAbsolutePattern = path.relative(absoluteIgnoreRoot, normalizedPattern)',
  '    if (process.platform === "win32")',
  '      relativeAbsolutePattern = relativeAbsolutePattern.replace(/\\\\/g, "/")',
  "    var absolutePatternIsInsideRoot = relativeAbsolutePattern !== '..' &&",
  "      relativeAbsolutePattern.slice(0, 3) !== '../' && !isAbsolute(relativeAbsolutePattern)",
  '    if (absolutePatternIsInsideRoot) {',
  '      absolutePattern = relativeAbsolutePattern',
  "    } else if (normalizedPattern.charAt(0) === '/') {",
  '      // Glob root-relative absolute form, for example /skip.log.',
  "      absolutePattern = normalizedPattern.replace(/^\\/+/, '')",
  '    } else {',
  '      // A drive-qualified path outside the configured root cannot match a',
  '      // root-relative candidate; retain its .. / other-drive prefix.',
  '      absolutePattern = relativeAbsolutePattern',
  '    }',
  '    absoluteIgnoreMatcher = new Minimatch(absolutePattern, { dot: true })',
  "    if (absolutePattern.slice(-3) === '/**') {",
  "      var absoluteGlobstarPattern = absolutePattern.replace(/(\\/\\*\\*)+$/, '')",
  '      absoluteGlobstarMatcher = new Minimatch(absoluteGlobstarPattern, { dot: true })',
  '    }',
  "  } else if (normalizedPattern.slice(-3) === '/**') {",
  "    var gpattern = normalizedPattern.replace(/(\\/\\*\\*)+$/, '')",
  '    gmatcher = new Minimatch(gpattern, { dot: true })',
  '  }',
  '',
  '  return {',
  '    matcher: new Minimatch(pattern, { dot: true }),',
  '    gmatcher: gmatcher,',
  '    absoluteIgnoreMatcher: absoluteIgnoreMatcher,',
  '    absoluteGlobstarMatcher: absoluteGlobstarMatcher,',
  '    absoluteIgnoreRoot: absoluteIgnoreRoot',
  '  }',
  '}',
].join('\n');

if (!source.includes(oldIgnoreMap)) {
  throw new Error('Cannot safely patch glob@7.2.3 common.js: ignoreMap source changed.');
}
source = source.replace(oldIgnoreMap, newIgnoreMap);

const oldIsIgnored = [
  'function isIgnored (self, path) {',
  '  if (!self.ignore.length)',
  '    return false',
  '',
  '  return self.ignore.some(function(item) {',
  '    return item.matcher.match(path) || !!(item.gmatcher && item.gmatcher.match(path))',
  '  })',
  '}',
].join('\n');
const newIsIgnored = [
  'function isIgnored (self, candidatePath) {',
  '  if (!self.ignore.length)',
  '    return false',
  '',
  '  var absoluteCandidate = isAbsolute(candidatePath) ? candidatePath : makeAbs(self, candidatePath)',
  '  if (process.platform === "win32")',
  '    absoluteCandidate = absoluteCandidate.replace(/\\\\/g, "/")',
  '  return self.ignore.some(function (item) {',
  '    if (item.matcher.match(candidatePath) || !!(item.gmatcher && item.gmatcher.match(candidatePath)))',
  '      return true',
  '    if (!item.absoluteIgnoreMatcher || !item.absoluteIgnoreRoot)',
  '      return false',
  '    var relativeCandidate = path.relative(item.absoluteIgnoreRoot, absoluteCandidate)',
  '    if (process.platform === "win32")',
  '      relativeCandidate = relativeCandidate.replace(/\\\\/g, "/")',
  '    if (relativeCandidate === ".." || relativeCandidate.slice(0, 3) === "../" || isAbsolute(relativeCandidate))',
  '      return false',
  '    return item.absoluteIgnoreMatcher.match(relativeCandidate) ||',
  '      !!(item.absoluteGlobstarMatcher && item.absoluteGlobstarMatcher.match(relativeCandidate))',
  '  })',
  '}',
].join('\n');
source = replaceExactlyOnce(source, oldIsIgnored, newIsIgnored, 'isIgnored implementation');

const oldChildrenIgnored = [
  'function childrenIgnored (self, path) {',
  '  if (!self.ignore.length)',
  '    return false',
  '',
  '  return self.ignore.some(function(item) {',
  '    return !!(item.gmatcher && item.gmatcher.match(path))',
  '  })',
  '}',
].join('\n');
const newChildrenIgnored = [
  'function childrenIgnored (self, candidatePath) {',
  '  if (!self.ignore.length)',
  '    return false',
  '',
  '  var absoluteCandidate = makeAbs(self, candidatePath)',
  '  if (process.platform === "win32")',
  '    absoluteCandidate = absoluteCandidate.replace(/\\\\/g, "/")',
  '  return self.ignore.some(function (item) {',
  '    if (item.gmatcher && item.gmatcher.match(candidatePath))',
  '      return true',
  '    if (!item.absoluteIgnoreRoot || !item.absoluteGlobstarMatcher)',
  '      return false',
  '    var relativeCandidate = path.relative(item.absoluteIgnoreRoot, absoluteCandidate)',
  '    if (process.platform === "win32")',
  '      relativeCandidate = relativeCandidate.replace(/\\\\/g, "/")',
  '    if (relativeCandidate === ".." || relativeCandidate.slice(0, 3) === "../" || isAbsolute(relativeCandidate))',
  '      return false',
  '    return item.absoluteGlobstarMatcher.match(relativeCandidate) ||',
  '      !!item.absoluteIgnoreMatcher.match(relativeCandidate)',
  '  })',
  '}',
].join('\n');
source = replaceExactlyOnce(source, oldChildrenIgnored, newChildrenIgnored, 'childrenIgnored implementation');

writeFileSync(commonPath, source);
const verified = readFileSync(commonPath, 'utf8');
for (const required of [
  marker,
  'function ignoreMap (self, pattern) {',
  'absoluteIgnoreMatcher',
  'absoluteGlobstarMatcher',
  'makeAbs(self, candidatePath)',
]) {
  if (!verified.includes(required)) throw new Error('glob 7 backport verification failed: ' + required);
}
const setupStart = verified.indexOf('function setupIgnores (self, options) {');
const setupEnd = setupStart < 0 ? -1 : verified.indexOf('\n}', setupStart) + 2;
const ignoreMapStart = verified.indexOf('function ignoreMap (self, pattern) {');
if (setupStart < 0 || setupEnd <= 1 || ignoreMapStart < setupEnd) {
  throw new Error('glob 7 backport verification failed: ignoreMap must be a module-scope declaration after setupIgnores.');
}
process.stdout.write('Applied API-preserving GHSA-c6wh-w8c3-cv3g backport to glob@7.2.3.\n');
