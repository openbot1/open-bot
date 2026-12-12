/**
 * Settings tab bar + search box (UI-4, v0.59).
 *
 * Pure render: the active tab and the search query live in
 * `SettingsView` (the parent), so switching tabs cannot lose state.
 * While a query is typed, `SettingsView` shows the matching sections
 * from every tab instead of the active tab.
 */
import { useT } from '../i18n/useT';
import type { SettingsTab, SettingsTabId } from './settings/settingsTabs';

interface Props {
  tabs: SettingsTab[];
  activeTab: SettingsTabId;
  onSelect: (id: SettingsTabId) => void;
  query: string;
  onQueryChange: (query: string) => void;
}

export default function SettingsTabBar({ tabs, activeTab, onSelect, query, onQueryChange }: Props) {
  const t = useT();
  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (tabs.length === 0) return;
    const currentIndex = tabs.findIndex((tab) => tab.id === activeTab);
    if (currentIndex < 0) return;

    let nextIndex = currentIndex;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const nextTab = tabs[nextIndex];
    const tabButtons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabButtons?.[nextIndex]?.focus();
    onSelect(nextTab.id);
  };

  return (
    <div>
      <div className="settings-tabs" role="tablist" aria-label={t('settings.title')}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            tabIndex={activeTab === tab.id ? 0 : -1}
            id={`settings-tab-${tab.id}`}
            data-tab={tab.id}
            aria-controls={`settings-tabpanel-${tab.id}`}
            aria-selected={activeTab === tab.id}
            className={`btn secondary settings-tab${activeTab === tab.id ? ' active' : ''}`}
            onClick={() => onSelect(tab.id)}
            onKeyDown={handleTabKeyDown}
          >
            {t(tab.labelKey)}
          </button>
        ))}
      </div>
      <div className="field">
        <input
          data-testid="settings-search"
          className="settings-search"
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t('settings.searchPlaceholder')}
          aria-label={t('settings.searchPlaceholder')}
        />
      </div>
    </div>
  );
}
