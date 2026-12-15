/**
 * Settings tab bar + search box (UI-4, v0.59).
 *
 * Pure render: the active tab and the search query live in
 * `SettingsView` (the parent), so switching tabs cannot lose state.
 * While a query is typed, `SettingsView` shows the matching sections
 * from every tab instead of the active tab.
 */
import { useRef, type KeyboardEvent } from 'react';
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
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (tabs.length === 0) return;

    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (index + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        nextIndex = (index - 1 + tabs.length) % tabs.length;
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
    onSelect(tabs[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div>
      <div className="settings-tabs" role="tablist" aria-label={t('settings.title')} aria-orientation="horizontal" hidden={query.trim().length > 0}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => { tabRefs.current[index] = element; }}
            id={`settings-tab-${tab.id}`}
            type="button"
            role="tab"
            data-tab={tab.id}
            aria-selected={activeTab === tab.id}
            aria-controls={`settings-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={`btn secondary settings-tab${activeTab === tab.id ? ' active' : ''}`}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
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
          aria-controls={query.trim().length > 0 ? 'settings-search-results' : undefined}
          aria-describedby={query.trim().length > 0 ? 'settings-search-status' : undefined}
        />
      </div>
    </div>
  );
}
