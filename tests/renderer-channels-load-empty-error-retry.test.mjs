import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const renderer = path.join(here, '../apps/desktop/src/renderer');
const source = readFileSync(path.join(renderer, 'components/ChannelsView.tsx'), 'utf8');
const en = JSON.parse(readFileSync(path.join(renderer, 'i18n/locales/en.json'), 'utf8'));
const vi = JSON.parse(readFileSync(path.join(renderer, 'i18n/locales/vi.json'), 'utf8'));

test('ChannelsView does not render an empty result before a successful channel-list read', () => {
  assert.match(source, /const \[loading, setLoading\] = useState\(true\)/);
  assert.match(source, /const \[channelsLoaded, setChannelsLoaded\] = useState\(false\)/);
  assert.match(source, /const loadedOnce = useRef\(false\)/);
  assert.match(source, /setChannelsLoaded\(true\);/);
  assert.match(
    source,
    /channelsLoaded && channels\.length === 0 && !loading && channelLoadError === ''/,
    'empty state must require a successful empty snapshot and no active/error state',
  );
});

test('ChannelsView separates list-load failures from channel mutation errors and provides retry', () => {
  assert.match(source, /const \[channelLoadError, setChannelLoadError\] = useState\(''\)/);
  assert.match(source, /setChannelLoadError\(t\('channels\.loadError'\)\)/);
  assert.match(source, /data-testid="channels-load-error"/);
  assert.match(source, /data-testid="channels-retry"/);
  assert.match(source, /onClick=\{\(\) => void loadChannels\(true\)\}/);
  assert.match(source, /const showLoading = !loadedOnce\.current \|\| forceLoading/);
});

test('Channels list loading and retry labels exist in both supported locales', () => {
  assert.equal(en['channels.loading'], 'Loading channels…');
  assert.equal(vi['channels.loading'], 'Đang tải channel…');
  assert.equal(en['channels.retry'], 'Retry');
  assert.equal(vi['channels.retry'], 'Thử lại');
});
