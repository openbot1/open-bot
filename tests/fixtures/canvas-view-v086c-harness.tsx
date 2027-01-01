/**
 * Harness entry for tests/canvas-view-v086c-renderer.test.mjs.
 *
 * Bundled with esbuild and mounted in a bare Electron window — no
 * main process, no preload. `__mountCanvas(scenario)` mounts the
 * real `CanvasView` with a mocked `window.openBot`, so the test can
 * check the list, opening a canvas, the delete flow, and the empty
 * state without any bot or disk state.
 *
 * Scenarios:
 *   loaded     2 canvases (markdown+code, html); delete works.
 *   empty      the bot has no canvases.
 *   load-fails listCanvases rejects (load error, no crash).
 *
 * The mock data holds no secret and no real account. The view reads
 * the real vi.json through useT (default locale is vi), so
 * assertions check the real Vietnamese strings. The html canvas
 * contains a <script> on purpose: it must render inside the
 * sandboxed iframe and never execute (pageExceptions stays empty).
 */
import { createRoot, type Root } from 'react-dom/client';
import CanvasView from '../../apps/desktop/src/renderer/components/CanvasView';
import type { BotConfigLike } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

const BOTS: BotConfigLike[] = [
  { id: 'bot-a', name: 'Bot A', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
  { id: 'bot-b', name: 'Bot B', providerId: 'ollama', model: 'llama3', systemPrompt: '', workspaceDir: '/tmp', autoApprove: false },
];
const pendingLists = new Map<string, Array<(value: unknown[]) => void>>();
const pendingDocuments: Array<(value: unknown) => void> = [];

const DOCS: Record<string, unknown> = {
  c1: {
    id: 'c1',
    title: 'Ghi chú tuần',
    blocks: [
      { type: 'markdown', text: '# Kế hoạch\n\n- Làm X' },
      { type: 'code', language: 'js', code: 'console.log(1);' },
    ],
    version: 2,
    updatedAt: '2026-11-11T00:00:00.000Z',
    botId: 'bot-a',
  },
  c2: {
    id: 'c2',
    title: 'Trang HTML',
    blocks: [
      { type: 'html', html: '<h1>Xin chào</h1><script>window.parent.__canvasPwned = true</script>' },
    ],
    version: 1,
    updatedAt: '2026-11-10T00:00:00.000Z',
    botId: 'bot-a',
  },
};

function summaries() {
  return Object.values(DOCS).map((d) => {
    const doc = d as { id: string; title: string; version: number; updatedAt: string; blocks: unknown[] };
    return { id: doc.id, title: doc.title, version: doc.version, updatedAt: doc.updatedAt, blockCount: doc.blocks.length };
  });
}

function installMock(scenario: string): void {
  const api: Record<string, unknown> = {
    listCanvases: (botId: string) => {
      if (scenario === 'race') {
        return new Promise((resolve) => {
          const queue = pendingLists.get(botId) ?? [];
          queue.push(resolve);
          pendingLists.set(botId, queue);
        });
      }
      return scenario === 'load-fails'
        ? Promise.reject(new Error('list failed'))
        : Promise.resolve(scenario === 'empty' ? [] : summaries());
    },
    getCanvas: (botId: string, id: string) => {
      if (scenario === 'race') {
        return new Promise((resolve) => pendingDocuments.push(resolve));
      }
      const doc = DOCS[id];
      if (!doc) return Promise.reject(new Error('not found'));
      return Promise.resolve(JSON.parse(JSON.stringify(doc)));
    },
    deleteCanvas: (_botId: string, id: string) => {
      delete DOCS[id];
      return Promise.resolve({ deleted: true });
    },
    openCanvasInEditor: () => Promise.resolve({ opened: true }),
  };
  (window as unknown as { openBot: unknown }).openBot = api;
}

function mountCanvas(scenario: string): boolean {
  // Fresh docs per mount — the delete test mutates DOCS.
  DOCS.c1 = {
    id: 'c1',
    title: 'Ghi chú tuần',
    blocks: [
      { type: 'markdown', text: '# Kế hoạch\n\n- Làm X' },
      { type: 'code', language: 'js', code: 'console.log(1);' },
    ],
    version: 2,
    updatedAt: '2026-11-11T00:00:00.000Z',
    botId: 'bot-a',
  };
  DOCS.c2 = {
    id: 'c2',
    title: 'Trang HTML',
    blocks: [
      { type: 'html', html: '<h1>Xin chào</h1><script>window.parent.__canvasPwned = true</script>' },
    ],
    version: 1,
    updatedAt: '2026-11-10T00:00:00.000Z',
    botId: 'bot-a',
  };
  installMock(scenario);
  pendingLists.clear();
  pendingDocuments.length = 0;
  const el = document.getElementById('root');
  if (!el) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(el);
  root.render(<CanvasView bots={BOTS} botId="bot-a" onBack={() => undefined} onSelectBot={switchBot} />);
  return true;
}

function unmountCanvas(): void {
  root?.unmount();
  root = null;
}

function switchBot(id: string): void {
  root?.render(<CanvasView bots={BOTS} botId={id} onBack={() => undefined} onSelectBot={switchBot} />);
}

(window as unknown as {
  __mountCanvas: (s: string) => boolean;
  __switchCanvasBot: (id: string) => void;
  __unmountCanvas: () => void;
  __resolveCanvasList: (botId: string, index: number, value: unknown[]) => void;
  __resolveCanvasDocument: (index: number, value: unknown) => void;
  __canvasPendingLists: Map<string, Array<(value: unknown[]) => void>>;
  __canvasPendingDocuments: Array<(value: unknown) => void>;
}).__mountCanvas = mountCanvas;
(window as any).__switchCanvasBot = switchBot;
(window as any).__unmountCanvas = unmountCanvas;
(window as any).__resolveCanvasList = (botId: string, index: number, value: unknown[]) => pendingLists.get(botId)?.[index]?.(value);
(window as any).__resolveCanvasDocument = (index: number, value: unknown) => pendingDocuments[index]?.(value);
(window as any).__canvasPendingLists = pendingLists;
(window as any).__canvasPendingDocuments = pendingDocuments;
