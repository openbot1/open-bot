import { createRoot, type Root } from 'react-dom/client';
import Markdown from '../../apps/desktop/src/renderer/components/Markdown';
import McpAppsRenderV2 from '../../apps/desktop/src/renderer/components/McpAppsRenderV2';


let root: Root | null = null;

(window as unknown as { __mountMarkdown?: (source: string) => boolean }).__mountMarkdown = (source: string): boolean => {
  const target = document.getElementById('root');
  if (!target) return false;
  if (!root) root = createRoot(target);
  root.render(<Markdown text={`![consented remote image](${source})`} />);
  return true;
};

(window as unknown as { __mountMcpAppImage?: (source: string) => boolean }).__mountMcpAppImage = (source: string): boolean => {
  const target = document.getElementById('root');
  if (!target) return false;
  if (!root) root = createRoot(target);
  root.render(
    <McpAppsRenderV2
      session={{
        sessionId: 'consent-test',
        templateId: 'consent-test',
        serverName: 'consent-test',
        title: 'MCP image consent',
        state: 'mounted',
        nodeCount: 2,
        reviewWarning: false,
        inputState: {},
        actionCount: 0,
        deniedCount: 0,
      }}
      root={{
        id: 'root',
        kind: 'container',
        children: [{ id: 'remote-image', kind: 'image', src: source, alt: 'MCP remote image' }],
      }}
    />,
  );
  return true;
};
