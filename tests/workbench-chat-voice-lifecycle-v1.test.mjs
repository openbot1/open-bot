import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAT = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/ChatView.tsx'), 'utf8');

function section(startMarker, endMarker) {
  const start = CHAT.indexOf(startMarker);
  const end = CHAT.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `section exists: ${startMarker}`);
  return CHAT.slice(start, end);
}

test('Chat async voice work is scoped to the mounted selected bot generation', () => {
  for (const marker of [
    'type ChatBotOperation = { botId: string; generation: number };',
    'const activeBotIdRef = useRef<string | null>(bot?.id ?? null);',
    'const botOperationGenerationRef = useRef(0);',
    'botOperationGenerationRef.current += 1;',
    'const beginBotOperation = (): ChatBotOperation | null =>',
    'const isBotOperationCurrent = (operation: ChatBotOperation): boolean =>',
    'chatViewMountedRef.current = false;',
  ]) assert.ok(CHAT.includes(marker), 'missing bot lifecycle guard: ' + marker);
});

test('bot identity refs advance only after the selected bot render commits', () => {
  const start = CHAT.indexOf('const renderedBotId = bot?.id ?? null;');
  const end = CHAT.indexOf('const beginBotOperation = (): ChatBotOperation | null =>', start);
  assert.ok(start >= 0 && end > start, 'bot ownership lifecycle section exists');
  const ownership = CHAT.slice(start, end);
  const layoutEffect = ownership.indexOf('useLayoutEffect(() => {');
  assert.ok(layoutEffect > 0, 'bot ownership uses a layout effect');
  assert.doesNotMatch(
    ownership.slice(0, layoutEffect),
    /(?:previousBotIdRef|activeBotIdRef|botOperationGenerationRef)\.current\s*(?:=|\+=)/,
    'an abandoned render must not mutate bot ownership refs',
  );
  assert.match(
    ownership.slice(layoutEffect),
    /if \(previousBotIdRef\.current !== renderedBotId\) \{[\s\S]*botOperationGenerationRef\.current \+= 1;[\s\S]*activeBotIdRef\.current = renderedBotId;[\s\S]*\}, \[renderedBotId\]\);/,
    'committed bot changes advance generation and owner together',
  );
});

test('image preview closes before paint when ChatView switches to another bot', () => {
  assert.ok(CHAT.includes('const imagePreviewOwnerBotIdRef = useRef<string | null>(null);'));
  assert.ok(CHAT.includes('imagePreviewOwnerBotIdRef.current = bot.id;'));
  assert.ok(CHAT.includes('useLayoutEffect(() => {'));
  assert.ok(CHAT.includes('imagePreviewOwnerBotIdRef.current !== (bot?.id ?? null)'));
  assert.ok(CHAT.includes('imagePreviewTriggerRef.current = null;'));
  assert.ok(CHAT.includes('const previewOwnerBotId = imagePreviewOwnerBotIdRef.current;'));
  assert.ok(CHAT.includes('activeBotIdRef.current === previewOwnerBotId'));
  assert.ok(CHAT.includes('if (previousFocus?.isConnected && activeBotIdRef.current === previewOwnerBotId) previousFocus.focus();'));
  assert.ok(CHAT.includes('setPreviewImage(null);'));
  assert.ok(CHAT.includes('const closeImagePreview = () => {'));
  assert.ok(CHAT.includes('imagePreviewOwnerBotIdRef.current = null;'));
});

test('voice and realtime connection continuations disconnect stale bot sessions without changing the new bot UI', () => {
  const toggleVoice = section('const toggleVoice = async () => {', '/** Start a real-time voice session');
  assert.ok(toggleVoice.includes('const operation = beginBotOperation();'));
  assert.ok(toggleVoice.includes('voiceConnect(operation.botId)'));
  assert.ok(toggleVoice.includes('if (!isBotOperationCurrent(operation)) {'));
  assert.ok(toggleVoice.includes('voiceDisconnect(operation.botId)'));
  assert.ok(section('if (typeof api.voiceAvailable', 'const probeWorklet = async').includes('api.voiceAvailable(operation.botId)'));
  assert.ok(section('if (typeof api.voiceAvailable', 'const probeWorklet = async').includes('isBotOperationCurrent(operation)'));
  const startRealtime = section('const startRealtime = async () => {', 'const stopRealtime = async');
  assert.ok(startRealtime.includes('voiceRealtimeConnect(operation.botId'));
  assert.ok(startRealtime.includes('if (!isBotOperationCurrent(operation)) {'));
  assert.ok(startRealtime.includes('voiceRealtimeDisconnect(operation.botId)'));
  assert.ok(startRealtime.includes('startMicCapture(\'realtime\', operation)'));
});

test('microphone permission and AudioWorklet completions are discarded and local resources released when stale', () => {
  const startMic = section('const startMicCapture = async (route:', 'const stopMicCapture = async');
  assert.ok(startMic.includes('await navigator.mediaDevices.getUserMedia({ audio: true })'));
  assert.ok(startMic.includes('if (!isBotOperationCurrent(operation)) {'));
  assert.ok(startMic.includes('await ctx.audioWorklet.addModule(workletUrl)'));
  assert.ok(startMic.includes('stream.getTracks().forEach((track) => track.stop())'));
  assert.ok(startMic.includes('await ctx.close().catch(() => undefined)'));
  assert.ok(startMic.includes('voiceStreamOwnerGenerationRef.current = operation.generation;'));
  assert.ok(startMic.includes('if (!isBotOperationCurrent(operation)) return;'));
  assert.ok(startMic.includes('const node = new AudioWorkletNode(ctx, \'pcm-capture\');'));
  assert.ok(startMic.includes('ctx.createMediaStreamSource(stream).connect(node);'));
  assert.ok(startMic.includes('catch {\n      stream.getTracks().forEach((track) => track.stop());\n      await ctx.close().catch(() => undefined);\n      if (isBotOperationCurrent(operation)) setWorkletReady(false);'));
  assert.ok(startMic.indexOf('voiceStreamRef.current = stream;') > startMic.indexOf('ctx.createMediaStreamSource(stream).connect(node);'));
});

test('realtime turn mode, talk-hold and interrupt only target the owning bot session', () => {
  const start = section('const startRealtime = async () => {', 'const stopRealtime = async');
  assert.ok(start.includes('rtSessionOwnerGenerationRef.current = operation.generation;'));
  const stop = section('const stopRealtime = async', 'const handleRealtimeTurnMode');
  assert.ok(stop.includes('rtSessionOwnerGenerationRef.current === operation.generation'));
  assert.ok(stop.includes('rtSessionOwnerGenerationRef.current = null;'));
  const mode = section('const handleRealtimeTurnMode = async', 'const handleRealtimeTalkHold');
  assert.ok(mode.includes('const operation = beginBotOperation();'));
  assert.ok(mode.includes('rtSessionOwnerGenerationRef.current === operation.generation'));
  assert.ok(mode.includes('voiceRealtimeMode(operation.botId, mode)'));
  const hold = section('const handleRealtimeTalkHold = async', 'const handleRealtimeInterrupt = async');
  assert.ok(hold.includes('rtSessionOwnerGenerationRef.current !== operation.generation'));
  assert.ok(hold.includes('voiceRealtimeTalk(operation.botId, held)'));
  const interrupt = section('const handleRealtimeInterrupt = async () => {', 'const stopDictation = async');
  assert.ok(interrupt.includes('rtSessionOwnerGenerationRef.current !== operation.generation'));
  assert.ok(interrupt.includes('voiceRealtimeInterrupt?.(operation.botId)'));
});

test('dictation results cannot be inserted into a different bot composer after an asynchronous transcription', () => {
  const stopDictation = section('const stopDictation = async', 'const toggleDictation = async');
  assert.ok(stopDictation.includes('voiceDictation(operation.botId, audioBase64)'));
  assert.ok(stopDictation.includes('if (!isBotOperationCurrent(operation)) return;'));
  assert.ok(stopDictation.includes('onInputChange(insertDictationText(inputRef.current, result.text))'));
  const toggleDictation = section('const toggleDictation = async', '// Voice memo capture is bot-scoped');
  assert.ok(toggleDictation.includes('await navigator.mediaDevices.getUserMedia({ audio: true })'));
  assert.ok(toggleDictation.includes('await ctx.audioWorklet.addModule(workletUrl)'));
  assert.ok(toggleDictation.includes('if (!isBotOperationCurrent(operation)) {'));
  assert.ok(toggleDictation.includes('dictationOwnerGenerationRef.current = operation.generation;'));
  assert.ok(toggleDictation.includes('const node = new AudioWorkletNode(ctx, \'pcm-capture\');'));
  assert.ok(toggleDictation.includes('ctx.createMediaStreamSource(stream).connect(node);'));
  assert.ok(toggleDictation.includes('catch {\n      stream.getTracks().forEach((track) => track.stop());\n      await ctx.close().catch(() => undefined);\n      if (isBotOperationCurrent(operation)) {'));
  assert.ok(toggleDictation.indexOf('dictationStreamRef.current = stream;') > toggleDictation.indexOf('ctx.createMediaStreamSource(stream).connect(node);'));
  assert.ok(section('const stopDictation = async', 'const toggleDictation = async').includes('dictationOwnerGenerationRef.current !== operation.generation'));
});

test('voice memo recorder is stopped on bot switch and late transcription cannot contaminate the next composer', () => {
  const resourceCleanupStart = CHAT.indexOf('// Resource cleanup is independent from optional voice IPC subscriptions.');
  const resourceCleanupEnd = CHAT.indexOf('// The v0.4 voice IPC may not be exposed yet', resourceCleanupStart);
  const resourceCleanup = CHAT.slice(resourceCleanupStart, resourceCleanupEnd);
  assert.ok(resourceCleanup.includes('useLayoutEffect(() => {'), 'old-bot media resources are retired in the layout phase before paint');
  assert.ok(resourceCleanup.includes('if (rtSessionOwnerGenerationRef.current === operation.generation)'));
  assert.ok(resourceCleanup.includes('rtSessionOwnerGenerationRef.current = null;'));
  assert.ok(resourceCleanup.includes('if (voiceStreamOwnerGenerationRef.current === operation.generation)'));
  assert.ok(resourceCleanup.includes('if (audioContextOwnerGenerationRef.current === operation.generation)'));
  assert.ok(resourceCleanup.includes('if (dictationOwnerGenerationRef.current === operation.generation)'));
  assert.ok(resourceCleanup.includes('if (memoOwnerGenerationRef.current === operation.generation)'));
  assert.ok(resourceCleanup.includes('if (ttsOwnerGenerationRef.current === operation.generation)'));
  assert.ok(resourceCleanup.includes('window.speechSynthesis?.cancel()'));
  assert.ok(resourceCleanup.includes('const recorder = mediaRecorderRef.current;'));
  assert.ok(resourceCleanup.includes('recorder.stop()'));
  assert.ok(resourceCleanup.includes('memoStreamRef.current?.getTracks().forEach((track) => track.stop())'));
  const memo = section('const toggleMemo = async () => {', '  return (');
  assert.ok(memo.includes('memoOwnerGenerationRef.current = operation.generation;'));
  assert.ok(memo.includes('transcribeMemo(operation.botId'));
  assert.ok(memo.includes('if (!isBotOperationCurrent(operation)) return;'));
  assert.ok(memo.includes('if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;'));
  assert.ok(memo.includes('currentMemoOwner !== operation.generation'));
  assert.ok(memo.includes('currentRecorder.onstop = null;'));
  assert.ok(memo.includes('new MediaRecorder(stream, mimeType ? { mimeType } : undefined)'));
  assert.ok(memo.includes('catch {\n      stream.getTracks().forEach((track) => track.stop());\n      if (isBotOperationCurrent(operation)) onVoiceError?.(t(\'voice.memoError\'));'));
  assert.ok(memo.includes('recorder.start();'));
  assert.ok(memo.includes('if (isBotOperationCurrent(operation)) onVoiceError?.(t(\'voice.memoError\'));'));
});

test('TTS completions are invalidated when the ChatView bot or mount generation changes', () => {
  const speak = section('const speakMessage = async (id: string, text: string) => {', 'const stopSpeaking');
  assert.ok(speak.includes('const operation = beginBotOperation();'));
  assert.ok(speak.includes('ttsOwnerGenerationRef.current = operation.generation;'));
  assert.ok(speak.includes('ttsOwnerGenerationRef.current = null;'));
  const stop = section('const stopSpeaking = async () => {', 'useEffect(() => {');
  assert.ok(stop.includes('const operation = beginBotOperation();'));
  assert.ok(stop.includes('ttsOwnerGenerationRef.current !== operation.generation'));
  assert.ok(speak.includes('await window.openBot.getTtsStatus()'));
  assert.ok(speak.includes('seq !== speakSeqRef.current || !isBotOperationCurrent(operation)'));
  assert.ok(speak.includes('isBotOperationCurrent(operation)) {'));
});

test('realtime health request ownership changes only after the selected bot commits', () => {
  assert.equal(
    CHAT.includes('rtHealthBotIdRef.current = bot?.id ?? null;'),
    false,
    'abandoned renders must not change the owner of an in-flight health request',
  );
  const refDeclaration = CHAT.indexOf('const rtHealthBotIdRef = useRef(bot?.id ?? null);');
  const layoutAssignment = CHAT.indexOf('useLayoutEffect(() => {\n    // Health-response ownership changes only after React commits the selected bot.\n    rtHealthBotIdRef.current = renderedBotId;');
  assert.ok(refDeclaration >= 0 && layoutAssignment > refDeclaration, 'the committed bot id is published in a later layout effect');
  const effectEnd = CHAT.indexOf('}, [renderedBotId]);', layoutAssignment);
  assert.ok(effectEnd > layoutAssignment, 'the health owner layout effect is keyed by rendered bot identity');
});

test('voice IPC teardown is best-effort when disconnect rejects or throws during cleanup', () => {
  assert.ok(CHAT.includes('function runVoiceCleanup(action: () => unknown): void {'));
  assert.ok(CHAT.includes('void Promise.resolve(action()).catch(() => undefined);'));
  const subscription = section('offRealtimeState();', '}, [bot?.id]);');
  assert.ok(subscription.includes('runVoiceCleanup(() => api.voiceDisconnect(operation.botId));'));
  assert.ok(subscription.includes("if (typeof api.voiceRealtimeDisconnect === 'function')"));
  assert.ok(subscription.includes('runVoiceCleanup(() => api.voiceRealtimeDisconnect(operation.botId));'));
});

test('late voice-surface registration is unregistered after bot switch or unmount cleanup', () => {
  const surface = section('const voiceSurfaceIdRef = useRef<string | null>(null);', '// v0.62 (UI-13): apply a command-palette insert exactly once');
  assert.match(surface, /if \(!r\.ok \|\| !r\.surfaceId\) return;/);
  assert.match(surface, /if \(alive\) \{\s*voiceSurfaceIdRef\.current = r\.surfaceId;\s*return;\s*\}/);
  assert.match(surface, /if \(typeof api\.voiceSurfaceUnregister === 'function'\) \{\s*void Promise\.resolve\(api\.voiceSurfaceUnregister\(r\.surfaceId\)\)\.catch\(\(\) => undefined\);/);
  assert.match(surface, /const id = voiceSurfaceIdRef\.current;\s*voiceSurfaceIdRef\.current = null;/);
  assert.match(surface, /Promise\.resolve\(api\.voiceSurfaceUnregister\(id\)\)\.catch\(\(\) => undefined\)/);
  assert.match(surface, /\}\)\.catch\(\(\) => undefined\);/);
});

test('committed bot switch clears stale TTS UI after invalidating the retired bot promise', () => {
  const start = CHAT.indexOf('const renderedBotId = bot?.id ?? null;');
  const end = CHAT.indexOf('const beginBotOperation = (): ChatBotOperation | null =>', start);
  assert.ok(start >= 0 && end > start, 'bot ownership lifecycle section exists');
  const ownership = CHAT.slice(start, end);
  assert.match(
    ownership,
    /if \(previousBotIdRef\.current !== renderedBotId\) \{[\s\S]*setSpeakingId\(null\);[\s\S]*setTtsNotice\(null\);[\s\S]*\}/,
    'a newly committed bot must not inherit the retired bot speaking indicator or TTS error notice',
  );
});
