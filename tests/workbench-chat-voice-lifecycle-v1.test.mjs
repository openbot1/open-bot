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
  const resourceCleanup = section('// Resource cleanup is independent from optional voice IPC subscriptions.', '// The v0.4 voice IPC may not be exposed yet');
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
  assert.ok(speak.includes('await window.openBot.getTtsStatus()'));
  assert.ok(speak.includes('seq !== speakSeqRef.current || !isBotOperationCurrent(operation)'));
  assert.ok(speak.includes('isBotOperationCurrent(operation)) {'));
});
