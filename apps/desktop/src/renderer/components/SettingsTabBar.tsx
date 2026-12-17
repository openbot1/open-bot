/**
 * Settings tab bar + search box (UI-4, v0.59).
 *
 * Pure render: the active tab and the search query live in
 * `SettingsView` (the parent), so switching tabs cannot lose state.
 * While a query is typed, `SettingsView` shows matching sections
 * from every tab instead of the active tab.
 */
import type { KeyboardEvent } from 'react';
import { useT } from '../i18n/useT';
import type { SettingsTab, SettingsTabId } from './settings/settingsTabs';
import { getSettingsTabForKey } from './settings/settingsTabs';

interface Props {
  tabs: SettingsTab[];
  activeTab: SettingsTabId;
  onSelect: (id: SettingsTabId) => void;
  query: string;
  onQueryChange: (query: string) => void;
}

export default function SettingsTabBar({ tabs, activeTab, onSelect, query, onQueryChange }: Props) {
  const t = useT();
  const searchActive = query.trim().length > 0;

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: SettingsTabId) => {
    const nextTabId = getSettingsTabForKey(current, event.key);
    if (!nextTabId) return;

    event.preventDefault();
    onSelect(nextTabId);
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-tab="${nextTabId}"]`)
      ?.focus();
  };

  return (
    <div>
      {!searchActive && (
        <div className="settings-tabs" role="tablist" aria-label={t('settings.title')}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              data-tab={tab.id}
              aria-controls={`settings-tabpanel-${tab.id}`}
              aria-selected={activeTab === tab.id}
              tabIndex={activeTab === tab.id ? 0 : -1}
              className={`btn secondary settings-tab${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => onSelect(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      )}
      <div className="field">
        <input
          id="settings-search"
          data-testid="settings-search"
          className="settings-search"
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t('settings.searchPlaceholder')}
          aria-label={t('settings.searchPlaceholder')}
          aria-controls={searchActive ? 'settings-search-results' : `settings-tabpanel-${activeTab}`}
        />
      </div>
    </div>
  );
}
