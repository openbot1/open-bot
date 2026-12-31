import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('MCP Marketplace server tools disclosure exposes state and persistent per-server regions', () => {
  assert.ok(source.includes("import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'"));
  assert.ok(source.includes('const toolsDisclosureBaseId = useId();'));
  assert.ok(source.includes('const toolsRegionId = `${toolsDisclosureBaseId}-server-${encodeURIComponent(server.id)}`;'));
  assert.ok(source.includes('aria-expanded={expanded}'));
  assert.ok(source.includes("aria-label={`${expanded ? t('mcp.hideTools') : t('mcp.viewTools')}: ${server.name}`}"));
  assert.ok(source.includes('aria-controls={toolsRegionId}'));
  assert.ok(source.includes('id={toolsRegionId}'));
  assert.ok(source.includes('hidden={!expanded}'));
  assert.ok(source.includes("style={{ display: expanded ? 'block' : 'none' }}"));
  assert.ok(!source.includes('{expanded && (\n              <div className="mcp-marketplace-card__tools">'));
});

test('MCP Marketplace preserves lazy probe/cache, loading, error redaction and tool content', () => {
  for (const snippet of [
    'const toggleTools = async (server: McpMarketplaceServerLike) => {',
    'if (toolsById[server.id] || toolsLoadingId === server.id) return;',
    'window.openBot.listMcpServerTools(server.id)',
    "t('mcp.toolsLoading')",
    "t('mcp.toolsNeedsKey')",
    "redactToolEventValue(probe.error ?? '')",
    'redactToolEventValue(w.message)',
    "t('mcp.toolsEmpty')",
    "t('mcp.toolsTitle'",
    'probe.tools.map((tool) => {',
    'toolParamSummary(tool)',
    "t('mcp.toolsRequired'",
    'disabled={probing}',
    'onClick={() => void toggleTools(server)}',
  ]) {
    assert.ok(source.includes(snippet), 'existing MCP Marketplace behavior missing: ' + snippet);
  }
});
