import { createRoot } from 'react-dom/client';
import Markdown from '../../apps/desktop/src/renderer/components/Markdown';
import { setLocale } from '../../apps/desktop/src/renderer/i18n';

const fence = String.fromCharCode(96).repeat(3);
const source = [
  fence + 'ts',
  'const payload = "' + 'x'.repeat(180) + '";',
  fence,
].join('\n');

setLocale('vi');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Missing real-renderer fixture root');

createRoot(rootElement).render(
  <div
    className="app app-shell"
    data-testid="app-shell"
    style={{ display: 'block', width: '100%', minHeight: '100vh' }}
  >
    <main
      style={{
        width: '360px',
        maxWidth: 'calc(100vw - 24px)',
        margin: '12px auto',
        padding: '12px',
      }}
    >
      <button type="button" data-testid="before-code">Before code</button>
      <Markdown text={source} />
      <button type="button" data-testid="after-code">After code</button>
    </main>
  </div>,
);
