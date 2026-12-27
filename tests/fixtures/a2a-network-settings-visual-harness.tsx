import React from 'react';
import { createRoot } from 'react-dom/client';
import A2aNetworkSettings from '../../apps/desktop/src/renderer/components/A2aNetworkSettings';
import '../../apps/desktop/src/renderer/styles.css';

const bridge = {
  getA2aNetworkPolicy: async () => ({ allowExternal: false, warningAcknowledged: false }),
  setA2aNetworkPolicy: async (policy: { allowExternal: boolean; warningAcknowledged: boolean }) => ({
    policy,
    localApiStillLoopback: true,
  }),
};

Object.defineProperty(window, 'openBot', { configurable: true, value: bridge });

let root: ReturnType<typeof createRoot> | null = null;
(window as Window & { __mountA2aNetworkSettings?: () => boolean }).__mountA2aNetworkSettings = () => {
  const target = document.getElementById('root');
  if (!target) return false;
  root = createRoot(target);
  root.render(<A2aNetworkSettings />);
  return true;
};
