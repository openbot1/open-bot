/**
 * Real-renderer harness for the Vault NO_STORAGE feedback in SettingsSecurityTab.
 * The state and callbacks are deterministic test data; the component and DOM
 * semantics under test are the production implementation.
 */
import { createRoot, type Root } from 'react-dom/client';
import SettingsSecurityTab from '../../apps/desktop/src/renderer/components/SettingsSecurityTab';
import type { SettingsShared } from '../../apps/desktop/src/renderer/components/settings/settingsShared';

type Scenario = 'loading' | 'ready' | 'error';

let root: Root | null = null;

function mountVaultNoStorage(scenario: Scenario): boolean {
  const target = document.getElementById('root');
  if (!target) return false;

  const win = window as unknown as { __vaultRetryCount: number };
  const shared = {
    t: (key: string) => key,
    vaultStorageStatus: null,
    vaultSecrets: {},
    deleteVaultKey: async () => undefined,
    vaultLoading: false,
    vaultError: '',
    reloadVault: async () => undefined,
    noStorage: false,
    changeNoStorage: async () => undefined,
    noStorageLoading: scenario === 'loading',
    noStorageError: scenario === 'error' ? 'Vault NO_STORAGE status could not be verified.' : '',
    reloadNoStorage: async () => {
      win.__vaultRetryCount += 1;
    },
  } as unknown as SettingsShared;

  if (!root) root = createRoot(target);
  root.render(<SettingsSecurityTab s={shared} onlySections={['vault']} />);
  return true;
}

(window as unknown as Record<string, unknown>).__vaultRetryCount = 0;
(window as unknown as Record<string, unknown>).__mountVaultNoStorage = mountVaultNoStorage;
