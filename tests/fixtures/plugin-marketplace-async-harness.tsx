import { createRoot, type Root } from 'react-dom/client';
import PluginMarketplaceView from '../../apps/desktop/src/renderer/components/PluginMarketplaceView';

type ReviewResolver = (value: { reviews: Array<{ permission: string; risk: 'low' | 'medium' | 'high'; summary: string }>; risk: string }) => void;
type ReviewRejector = (reason: unknown) => void;

let root: Root | null = null;
const resolvers = new Map<string, { resolve: ReviewResolver; reject: ReviewRejector }>();
let toggleError: string | null = null;

const catalog = [
  {
    id: 'plugin-a',
    name: 'Plugin A',
    version: '1.0.0',
    description: 'Installed fixture plugin.',
    author: 'Fixture',
    permissions: ['fs'],
    source: 'installed' as const,
    enabled: true,
    hasEntry: true,
  },
  {
    id: 'plugin-b',
    name: 'Plugin B',
    version: '2.0.0',
    description: 'Template fixture plugin.',
    author: 'Fixture',
    permissions: ['network'],
    source: 'template' as const,
    enabled: null,
    hasEntry: true,
  },
];

function installMock(): void {
  resolvers.clear();
  toggleError = null;
  const api: Record<string, unknown> = {
    'plugin-marketplace:catalog': async () => catalog,
    'plugin-marketplace-v3:updates': async () => [],
    'plugin-marketplace-v3:dependencies': async () => [],
    'plugin-marketplace-v3:queue': async () => [],
    'plugin-marketplace:review': (permissions: string[]) =>
      new Promise((resolve, reject) => {
        resolvers.set(permissions[0], {
          resolve: resolve as ReviewResolver,
          reject,
        });
      }),
    'plugins:toggle': async () => {
      if (toggleError) throw new Error(toggleError);
      return { id: 'plugin-a', enabled: false };
    },
    'plugin-templates:apply': async () => ({ installed: true }),
  };
  (window as unknown as { openBot: unknown }).openBot = api;
}

function mount(): boolean {
  installMock();
  const el = document.getElementById('root');
  if (!el) return false;
  if (root) {
    root.unmount();
    root = null;
  }
  root = createRoot(el);
  root.render(<PluginMarketplaceView onBack={() => undefined} />);
  return true;
}

function unmount(): void {
  if (root) {
    root.unmount();
    root = null;
  }
}

function resolveReview(permission: string, summary: string): boolean {
  const pending = resolvers.get(permission);
  if (!pending) return false;
  resolvers.delete(permission);
  pending.resolve({
    risk: 'medium',
    reviews: [{ permission, risk: 'medium', summary }],
  });
  return true;
}

function rejectReview(permission: string, message: string): boolean {
  const pending = resolvers.get(permission);
  if (!pending) return false;
  resolvers.delete(permission);
  pending.reject(new Error(message));
  return true;
}

function setToggleError(message: string | null): void {
  toggleError = message;
}

const win = window as unknown as Record<string, unknown>;
win.__mountPluginMarketplace = mount;
win.__unmountPluginMarketplace = unmount;
win.__resolvePluginReview = resolveReview;
win.__rejectPluginReview = rejectReview;
win.__setPluginToggleError = setToggleError;
