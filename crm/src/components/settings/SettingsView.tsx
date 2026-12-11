import WebsitePriceSettings from './WebsitePriceSettings';
import { useState, useEffect } from 'react';
import { SettingsTabId, SMSSubTabId } from './types';
import SettingsSidebar from './SettingsSidebar';
import SettingsSMSView from './SettingsSMSView';
import SettingsContactsView from './SettingsContactsView';
import SettingsLostReasonsView from './SettingsLostReasonsView';
import SettingsLeadSourcesView from './SettingsLeadSourcesView';
import SettingsActivitiesView from './SettingsActivitiesView';
import SettingsExportView from './SettingsExportView';
import SettingsImportView from './SettingsImportView';
import SettingsGeneralPanels from './SettingsGeneralPanels';
import {
  ContactItem,
  CrmBootstrapData,
  CrmSettingsLists,
  Deal,
  ExportLog,
  ImportLog,
  PriceList,
  PriceListItem,
} from '../../types';

interface SettingsViewProps {
  initialTab?: SettingsTabId;
  canManageWebsitePrices?: boolean;
  initialSMSSubTab?: SMSSubTabId;
  onBackToDeals?: () => void;
  bootstrap?: CrmBootstrapData | null;
  contacts?: ContactItem[];
  priceLists?: PriceList[];
  priceListItems?: PriceListItem[];
  deals?: Deal[];
  importLogs?: ImportLog[];
  exportLogs?: ExportLog[];
  settingsLists?: CrmSettingsLists;
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}

export default function SettingsView({
  initialTab = 'import',
  canManageWebsitePrices = false,
  initialSMSSubTab = 'smsAnswer',
  bootstrap,
  contacts = [],
  priceLists = [],
  priceListItems = [],
  deals = [],
  importLogs = [],
  exportLogs = [],
  settingsLists,
  onRefreshBootstrap,
  onShowToast,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  return (
    <div
      className="flex-1 flex h-full min-h-screen bg-[#f4f6f9] text-right font-sans overflow-hidden select-none"
      dir="rtl"
    >
      <SettingsSidebar
        activeTab={activeTab}
        canManageWebsitePrices={canManageWebsitePrices}
        onSelectTab={(tab) => setActiveTab(tab)}
      />

      <div className="flex-1 flex flex-col overflow-y-auto custom-scrollbar">
        {activeTab === 'sms' && (
          <SettingsSMSView
            initialSubTab={initialSMSSubTab}
            bootstrap={bootstrap}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        )}
        {activeTab === 'contacts' && (
          <SettingsContactsView
            settingsLists={settingsLists || bootstrap?.settingsLists}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        )}
        {activeTab === 'lostReasons' && (
          <SettingsLostReasonsView
            settingsLists={settingsLists || bootstrap?.settingsLists}
            onRefreshBootstrap={onRefreshBootstrap}
            onShowToast={onShowToast}
          />
        )}
        {activeTab === 'leadSources' && (
          <SettingsLeadSourcesView
            settingsLists={settingsLists || bootstrap?.settingsLists}
            onRefreshBootstrap={onRefreshBootstrap}
            onShowToast={onShowToast}
          />
        )}
        {activeTab === 'activities' && (
          <SettingsActivitiesView
            settingsLists={settingsLists || bootstrap?.settingsLists}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        )}
        {activeTab === 'export' && (
          <SettingsExportView
            contacts={contacts}
            priceLists={priceLists}
            priceListItems={priceListItems}
            deals={deals}
            exportLogs={exportLogs}
            onRefreshBootstrap={onRefreshBootstrap}
            onShowToast={onShowToast}
          />
        )}
        {activeTab === 'import' && (
          <SettingsImportView
            priceLists={priceLists}
            importLogs={importLogs}
            onRefreshBootstrap={onRefreshBootstrap}
            onShowToast={onShowToast}
          />
        )}
        {activeTab === 'websitePrices' && canManageWebsitePrices && <WebsitePriceSettings contacts={contacts} />}
        {activeTab !== 'websitePrices' && activeTab !== 'sms' &&
          activeTab !== 'contacts' &&
          activeTab !== 'lostReasons' &&
          activeTab !== 'leadSources' &&
          activeTab !== 'activities' &&
          activeTab !== 'export' &&
          activeTab !== 'import' && (
            <SettingsGeneralPanels
              activeTab={activeTab}
              bootstrap={bootstrap}
              settingsLists={settingsLists || bootstrap?.settingsLists}
              onRefreshBootstrap={onRefreshBootstrap}
              onShowToast={onShowToast}
            />
          )}
      </div>
    </div>
  );
}
