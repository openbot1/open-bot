/**
 * Harness entry for tests/memory-ui-v095d4.test.mjs.
 *
 * Bundled with esbuild and mounted in a bare Electron window — no
 * main process, no preload. `__mountMemory()` mounts the real
 * `MemoryView` and `__mountProfile()` the real `ProfileSection`, both
 * with a mocked `window.openBot` that keeps memories/profile in
 * memory and records every call in `window.__memoryCalls`, so the
 * test can assert the UI drove the right calls without any real
 * Vault, Ollama or filesystem.
 *
 * The mock data holds no secret and no real account. The views read
 * the real vi.json through useT (default locale is vi), so
 * assertions check the real Vietnamese strings.
 */
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import MemoryView from '../../apps/desktop/src/renderer/components/MemoryView';
import ProfileSection from '../../apps/desktop/src/renderer/components/ProfileSection';
import type { BotConfigLike, MemoryEntryView, UserProfileView } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

const BOTS: BotConfigLike[] = [
  { id: 'bot-a', name: 'Bot A', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
  { id: 'bot-b', name: 'Bot B', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
];

const MEM1: MemoryEntryView = {
  id: 'mem-1', key: 'sở thích ăn uống', value: 'thích phở bò', tags: ['ăn uống'],
  confidence: 0.9, botId: '', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
};
const MEM2: MemoryEntryView = {
  id: 'mem-2', key: 'dự án', value: 'đang làm open-bot', tags: [],
  confidence: 0.8, botId: 'bot-a', createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z',
};
const MEM3: MemoryEntryView = {
  id: 'mem-3', key: 'ghi chú bot B', value: 'nội dung riêng bot B', tags: [],
  confidence: 0.85, botId: 'bot-b', createdAt: '2026-11-03T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z',
};

let memories: MemoryEntryView[] = [];
let profile: UserProfileView = {
  userId: 'user-1', displayName: 'Huy', addressForm: 'bạn',
  interests: ['phở bò'], habits: ['chạy bộ sáng'], facts: [], createdAt: 1000,
};

const calls = {
  profileUpdates: [] as Array<Record<string, unknown>>,
  memoryUpdates: [] as Array<Record<string, unknown>>,
  memoryDeletes: [] as string[],
  exports: [] as string[],
  blobUrls: [] as string[],
  pendingUpdateResolutions: 0,
  pendingDeleteResolutions: 0,
  pendingExportResolutions: 0,
};
let deferNextMemoryUpdate = false;
let deferNextMemoryDelete = false;
let deferNextMemoryExport = false;
let failNextMemoryListBotId: string | null = null;
let resolvePendingMemoryUpdate: (() => void) | null = null;
let resolvePendingMemoryDelete: (() => void) | null = null;
let resolvePendingMemoryExport: (() => void) | null = null;
let selectMemoryBot: ((id: string) => boolean) | null = null;

function installMock(): void {
  memories = [{ ...MEM1 }, { ...MEM2 }];
  profile = {
    userId: 'user-1', displayName: 'Huy', addressForm: 'bạn',
    interests: ['phở bò'], habits: ['chạy bộ sáng'], facts: [], createdAt: 1000,
  };
  calls.profileUpdates = [];
  calls.memoryUpdates = [];
  calls.memoryDeletes = [];
  calls.exports = [];
  calls.blobUrls = [];
  calls.pendingUpdateResolutions = 0;
  calls.pendingDeleteResolutions = 0;
  calls.pendingExportResolutions = 0;
  deferNextMemoryUpdate = false;
  deferNextMemoryDelete = false;
  deferNextMemoryExport = false;
  failNextMemoryListBotId = null;
  resolvePendingMemoryUpdate = null;
  resolvePendingMemoryDelete = null;
  resolvePendingMemoryExport = null;
  selectMemoryBot = null;
  // Export downloads a Blob — in the harness, capture the URL instead
  // of letting Electron open a download dialog.
  const urlApi = window.URL as unknown as { createObjectURL: (b: Blob) => string; revokeObjectURL: (u: string) => void };
  urlApi.createObjectURL = (blob: Blob) => {
    calls.blobUrls.push('blob:mock');
    void blob;
    return 'blob:mock';
  };
  urlApi.revokeObjectURL = () => undefined;
  const anchorProto = window.HTMLAnchorElement.prototype as unknown as { click: () => void };
  anchorProto.click = () => undefined;
  const api: Record<string, unknown> = {
    listBots: () => Promise.resolve(BOTS.map((b) => ({ ...b }))),
    getUserProfile: () => Promise.resolve({ ...profile }),
    updateUserProfile: (patch: Record<string, unknown>) => {
      calls.profileUpdates.push({ ...patch });
      profile = { ...profile, ...patch };
      return Promise.resolve({ ...profile });
    },
    listMemories: (payload: { botId: string; query?: string }) => {
      if (failNextMemoryListBotId === payload.botId) {
        failNextMemoryListBotId = null;
        return Promise.reject(new Error('Bot B memory load failed.'));
      }
      const q = (payload.query ?? '').toLowerCase();
      const rows = memories.filter(
        (m) => (m.botId === '' || m.botId === payload.botId) &&
          (q === '' || `${m.key} ${m.value} ${m.tags.join(' ')}`.toLowerCase().includes(q)),
      );
      return Promise.resolve(rows.map((m) => ({ ...m })));
    },
    updateMemory: (payload: { botId: string; id: string; value?: string; tags?: string[] }) => {
      calls.memoryUpdates.push({ ...payload });
      const applyUpdate = (): MemoryEntryView => {
        const target = memories.find((m) => m.id === payload.id);
        if (!target) throw new Error('Không tìm thấy memory.');
        if (payload.value !== undefined) target.value = payload.value;
        if (payload.tags !== undefined) target.tags = payload.tags;
        target.updatedAt = new Date().toISOString();
        return { ...target };
      };
      if (deferNextMemoryUpdate) {
        deferNextMemoryUpdate = false;
        return new Promise<MemoryEntryView>((resolve, reject) => {
          resolvePendingMemoryUpdate = () => {
            try {
              resolve(applyUpdate());
              calls.pendingUpdateResolutions += 1;
            } catch (error) {
              reject(error);
            }
          };
        });
      }
      try {
        return Promise.resolve(applyUpdate());
      } catch (error) {
        return Promise.reject(error);
      }
    },
    deleteMemory: (payload: { botId: string; id: string }) => {
      calls.memoryDeletes.push(payload.id);
      const applyDelete = () => {
        const before = memories.length;
        memories = memories.filter((m) => m.id !== payload.id);
        return { deleted: memories.length < before };
      };
      if (deferNextMemoryDelete) {
        deferNextMemoryDelete = false;
        return new Promise<{ deleted: boolean }>((resolve) => {
          resolvePendingMemoryDelete = () => {
            resolve(applyDelete());
            calls.pendingDeleteResolutions += 1;
          };
        });
      }
      return Promise.resolve(applyDelete());
    },
    exportMemories: (payload: { botId: string }) => {
      calls.exports.push(payload.botId);
      const json = JSON.stringify({ version: 1, entries: memories }, null, 2);
      if (deferNextMemoryExport) {
        deferNextMemoryExport = false;
        return new Promise<string>((resolve) => {
          resolvePendingMemoryExport = () => {
            calls.pendingExportResolutions += 1;
            resolve(json);
          };
        });
      }
      return Promise.resolve(json);
    },
    getMemoryStatus: () => Promise.resolve({
      total: memories.length, embedded: 1, ollamaAvailable: true, embeddingModel: 'nomic-embed-text',
    }),
  };
  (window as unknown as { openBot: unknown }).openBot = api;
  (window as unknown as { __memoryCalls: unknown }).__memoryCalls = calls;
}

function MemoryHarness() {
  const [selectedBotId, setSelectedBotId] = useState('bot-a');
  selectMemoryBot = (id: string) => {
    if (id === 'bot-b' && !memories.some((entry) => entry.id === MEM3.id)) {
      memories = [...memories, { ...MEM3 }];
    }
    flushSync(() => setSelectedBotId(id));
    // The parent has committed the new bot prop and its layout effects have
    // run, but the new bot's async list has not resolved yet.
    return document.querySelector('[data-testid="memory-row-mem-2"]') === null
      && document.querySelector('[data-testid="memory-status"]') === null;
  };
  return (
    <MemoryView
      bots={BOTS}
      botId={selectedBotId}
      onBack={() => undefined}
      onSelectBot={(id) => selectMemoryBot?.(id)}
    />
  );
}

function mountMemory(): boolean {
  installMock();
  const el = document.getElementById('root');
  if (!el) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(el);
  root.render(<MemoryHarness />);
  return true;
}

function unmountMemory(): boolean {
  if (!root) return false;
  root.unmount();
  root = null;
  return true;
}

function mountProfile(): boolean {
  installMock();
  const el = document.getElementById('root');
  if (!el) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(el);
  root.render(<ProfileSection />);
  return true;
}

(window as unknown as { __mountMemory: () => boolean }).__mountMemory = mountMemory;
(window as unknown as { __mountProfile: () => boolean }).__mountProfile = mountProfile;
(window as unknown as { __unmountMemory: () => boolean }).__unmountMemory = unmountMemory;
(window as unknown as { __deferNextMemoryExport: () => void }).__deferNextMemoryExport = () => {
  deferNextMemoryExport = true;
};
(window as unknown as { __resolvePendingMemoryExport: () => boolean }).__resolvePendingMemoryExport = () => {
  const resolve = resolvePendingMemoryExport;
  resolvePendingMemoryExport = null;
  if (!resolve) return false;
  resolve();
  return true;
};
(window as unknown as {
  __deferNextMemoryUpdate: () => void;
  __resolvePendingMemoryUpdate: () => boolean;
  __selectMemoryBot: (id: string) => boolean;
}).__deferNextMemoryUpdate = () => { deferNextMemoryUpdate = true; };
(window as unknown as {
  __deferNextMemoryUpdate: () => void;
  __resolvePendingMemoryUpdate: () => boolean;
  __selectMemoryBot: (id: string) => boolean;
}).__resolvePendingMemoryUpdate = () => {
  const resolve = resolvePendingMemoryUpdate;
  resolvePendingMemoryUpdate = null;
  if (!resolve) return false;
  resolve();
  return true;
};
(window as unknown as {
  __deferNextMemoryUpdate: () => void;
  __resolvePendingMemoryUpdate: () => boolean;
  __selectMemoryBot: (id: string) => boolean;
}).__selectMemoryBot = (id: string) => {
  if (!selectMemoryBot) return false;
  selectMemoryBot(id);
  return true;
};
(window as unknown as { __deferNextMemoryDelete: () => void }).__deferNextMemoryDelete = () => {
  deferNextMemoryDelete = true;
};
(window as unknown as { __resolvePendingMemoryDelete: () => boolean }).__resolvePendingMemoryDelete = () => {
  const resolve = resolvePendingMemoryDelete;
  resolvePendingMemoryDelete = null;
  if (!resolve) return false;
  resolve();
  return true;
};
(window as unknown as { __failNextMemoryList: () => void }).__failNextMemoryList = () => {
  failNextMemoryListBotId = 'bot-b';
};
