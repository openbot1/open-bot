/**
 * Real-renderer harness for BudgetMeter's ARIA range semantics and visuals.
 * Only synthetic local snapshots are used; no network or IPC is required.
 */
import { createRoot, type Root } from 'react-dom/client';
import BudgetMeter from '../../apps/desktop/src/renderer/components/BudgetMeter';
import type { BudgetSnapshotView } from '../../apps/desktop/src/renderer/types';

let root: Root | null = null;

function snapshotFor(state: 'over' | 'unknown'): BudgetSnapshotView {
  if (state === 'over') {
    return {
      conversationId: 'budget-evidence-over',
      model: 'gpt-test',
      inputTokens: 76000,
      outputTokens: 48000,
      totalTokens: 124000,
      costUsd: 0.62,
      hasUnknownCost: false,
      tokenLimit: 100000,
      costLimitUsd: 0.5,
      tokenPercentUsed: 124,
      costPercentUsed: 124,
      percentUsed: 124,
      status: 'exceeded',
      modelCount: 1,
      byModel: { 'gpt-test': { inputTokens: 76000, outputTokens: 48000, costUsd: 0.62 } },
      lastRecordedAtMs: 1798590000000,
    };
  }
  return {
    conversationId: 'budget-evidence-unknown',
    model: 'unknown-price-model',
    inputTokens: 12000,
    outputTokens: 4800,
    totalTokens: 16800,
    costUsd: null,
    hasUnknownCost: true,
    tokenLimit: null,
    costLimitUsd: null,
    tokenPercentUsed: null,
    costPercentUsed: null,
    percentUsed: null,
    status: 'ok',
    modelCount: 1,
    byModel: { 'unknown-price-model': { inputTokens: 12000, outputTokens: 4800, costUsd: null } },
    lastRecordedAtMs: 1798590000000,
  };
}

function setScenario(value: string): boolean {
  if (value !== 'over' && value !== 'unknown') return false;
  const element = document.getElementById('root');
  if (!element) return false;
  if (!root) root = createRoot(element);
  document.body.dataset.budgetState = value;
  root.render(
    <main
      data-testid="budget-meter-evidence-shell"
      style={{
        maxWidth: 920,
        margin: '0 auto',
        padding: 20,
        border: '1px solid var(--border)',
        borderRadius: 12,
        background: 'var(--bg-panel)',
      }}
    >
      <h1 style={{ marginTop: 0, fontSize: 22 }}>Conversation budget</h1>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>
        Live token and estimated-cost usage for the active assistant conversation.
      </p>
      <BudgetMeter snapshot={snapshotFor(value)} botName="Research Agent" />
    </main>,
  );
  return true;
}

(window as unknown as Record<string, unknown>).__setBudgetMeterScenario = setScenario;
