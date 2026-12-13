import { createRoot } from 'react-dom/client';
import Markdown from '../../apps/desktop/src/renderer/components/Markdown';

declare global {
  interface Window {
    __mountMarkdown: () => boolean;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Markdown focus harness root is missing');
const root = createRoot(rootElement);

window.__mountMarkdown = () => {
  root.render(
    <Markdown
      text={'\u0060\u0060\u0060ts\nconst value = 1;\n  preserve spaces\n\u0060\u0060\u0060'}
    />,
  );
  return true;
};
