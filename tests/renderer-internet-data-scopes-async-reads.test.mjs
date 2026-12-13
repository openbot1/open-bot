import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/InternetDataView.tsx'),
  'utf8',
);

const HELPER = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/toolEventRedaction.ts'),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('Internet Data list reloads publish only the latest mounted snapshot', () => {
  assert.match(VIEW, /const mountedRef = useRef\(false\)/);
  assert.match(VIEW, /const loadGenerationRef = useRef\(0\)/);
  assert.match(VIEW, /const generation = \+\+loadGenerationRef\.current/);
  assert.match(
    VIEW,
    /const nextData = await window\.openBot\.getInternetData\(\);\s*if \(!mountedRef\.current \|\| generation !== loadGenerationRef\.current\) return;\s*setData\(nextData\);/,
  );
  assert.match(
    VIEW,
    /catch \(e\) \{\s*if \(!mountedRef\.current \|\| generation !== loadGenerationRef\.current\) return;/,
  );
  assert.match(
    VIEW,
    /finally \{\s*if \(mountedRef\.current && generation === loadGenerationRef\.current\) \{\s*setLoading\(false\);/,
  );
});

test('Internet Data feed detail reads ignore stale, closed, switched, and unmounted results', () => {
  assert.match(VIEW, /const feedReadGenerationRef = useRef\(0\)/);
  assert.match(
    VIEW,
    /if \(openFeedId === feed\) \{\s*feedReadGenerationRef\.current \+= 1;\s*setReadingFeedId\(null\);\s*setOpenFeedId\(null\);/,
  );
  assert.match(
    VIEW,
    /const isCurrentRead = \(\) =>\s*mountedRef\.current && generation === feedReadGenerationRef\.current;/,
  );
  assert.match(
    VIEW,
    /const result = await window\.openBot\.readInternetFeed\(feed, 10\);\s*if \(!isCurrentRead\(\)\) return;\s*setFeedItems\(/,
  );
  assert.match(VIEW, /await load\(\);/);
  assert.match(
    VIEW,
    /catch \(e\) \{\s*if \(isCurrentRead\(\)\) \{\s*setError\(/,
  );
  assert.match(VIEW, /finally \{\s*if \(isCurrentRead\(\)\) setReadingFeedId\(null\);/);
});

test('Internet Data invalidates outstanding reads at unmount and guards late watch events', () => {
  assert.match(
    VIEW,
    /mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*feedReadGenerationRef\.current \+= 1;/,
  );
  assert.match(
    VIEW,
    /onInternetWatchChanged\(\(payload\) => \{\s*if \(!mountedRef\.current\) return;\s*setLastChange\(payload\);\s*void load\(\);/,
  );
});

test('Internet Data error messages are redacted without weakening mounted/generation/feed guards', () => {
  assert.ok(VIEW.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal((VIEW.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 7);
  assert.doesNotMatch(VIEW, /setError\(e instanceof Error \? e\.message/);
  assert.match(VIEW, /catch \(e\) \{\s*if \(!mountedRef\.current \|\| generation !== loadGenerationRef\.current\) return;\s*setError\(String\(redactToolEventValue/);
  assert.match(VIEW, /catch \(e\) \{\s*if \(isCurrentRead\(\)\) \{\s*setError\(String\(redactToolEventValue/);
  const messages = [
    'Internet Data fetch failed: Bearer INLINE_INTERNET_TOKEN',
    'Feed read rejected api_key=INLINE_INTERNET_KEY',
    'https://user:INLINE_INTERNET_PASSWORD@feeds.example/read',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_INTERNET_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The Internet Data feed could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
