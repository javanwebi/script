import { useState, useEffect } from 'react';
import {
  Plus,
  MoreHorizontal,
  Check,
  CheckCircle2,
  Trash2,
  Edit2,
  Copy,
  Info,
  Power,
  ArrowRight,
  ShieldCheck,
  Send,
  Radio,
} from 'lucide-react';
import {
  SMSSubTabId,
  SMSTemplate,
  SMSRule,
  SMSNumber,
  SMSGroupRuleConfig,
} from './types';
import { CrmBootstrapData } from '../../types';
import { crmApi } from '../../services/crmApi';
import SMSAnswerModal from './SMSAnswerModal';
import SMSRuleModal from './SMSRuleModal';
import SMSNumberModal from './SMSNumberModal';
import { toPersianDigits } from '../../utils/persian';

interface SettingsSMSViewProps {
  initialSubTab?: SMSSubTabId;
  bootstrap?: CrmBootstrapData | null;
  onRefreshBootstrap?: () => Promise<void>;
}

export default function SettingsSMSView({
  initialSubTab = 'smsAnswer',
  bootstrap,
  onRefreshBootstrap,
}: SettingsSMSViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<SMSSubTabId>(initialSubTab);

  // 1. Templates State (hydrated from bootstrap.smsTemplates)
  const [templates, setTemplates] = useState<SMSTemplate[]>(() =>
    (bootstrap?.smsTemplates || []).map((t: any) => ({
      id: t.id,
      title: t.title || 'قالب پیامک',
      topic: t.category || t.topic || 'پاسخ های آماده',
      smsBody: t.message || t.smsBody || '',
      emailSubject: t.emailSubject || '',
      emailBody: t.emailBody || '',
      createdAt: t.createdAt,
    }))
  );

  // 2. Rules State (hydrated from bootstrap.smsAutomationRules)
  const [rules, setRules] = useState<SMSRule[]>(() =>
    (bootstrap?.smsAutomationRules || []).map((r: any) => ({
      id: r.id,
      title: r.title || 'قانون خودکار پیامکی',
      allNumbers: r.allNumbers ?? true,
      selectedNumber: r.lineNumber || r.selectedNumber || '',
      allIncoming: r.allIncoming ?? false,
      matchType: r.matchType || 'contains',
      textPattern: r.textPattern || r.triggerStage || '',
      prefixFilter: r.prefixFilter || '',
      mustBeInPhonebook: Boolean(r.mustBeInPhonebook),
      selectedGroup: r.selectedGroup || 'همه مشتریان',
      actions: r.actions || {
        addSender: true,
        autoReply: true,
        autoReplyText: r.messagePreview || '',
        forwardSMS: false,
        callWebhook: false,
        saveEmailFromSMS: false,
      },
      isActive: Boolean(r.isActive ?? true),
    }))
  );

  // 3. Numbers State (hydrated from bootstrap.smsLines)
  const [numbers, setNumbers] = useState<SMSNumber[]>(() =>
    (bootstrap?.smsLines || []).map((l: any) => ({
      id: l.id,
      provider: l.provider || bootstrap?.smsGatewayConfig?.providerLabel || 'کاوه‌نگار',
      number: l.number,
      apiKey: l.apiKeyMasked || '••••••••',
      isDefault: Boolean(l.isDefault),
      status: l.status === 'active' || l.status === 'connected' ? 'connected' : 'error',
    }))
  );

  // 4. Bulk SMS Rules State (hydrated from bootstrap.settingsLists.smsGroupRuleConfig)
  const [groupRuleConfig, setGroupRuleConfig] = useState<SMSGroupRuleConfig>(() => ({
    requiresManagerApproval:
      bootstrap?.settingsLists?.smsGroupRuleConfig?.requiresManagerApproval ?? true,
    thresholdNumber: bootstrap?.settingsLists?.smsGroupRuleConfig?.thresholdNumber ?? 1,
  }));

  useEffect(() => {
    if (!bootstrap) return;
    setTemplates(
      (bootstrap.smsTemplates || []).map((t: any) => ({
        id: t.id,
        title: t.title || 'قالب پیامک',
        topic: t.category || t.topic || 'پاسخ های آماده',
        smsBody: t.message || t.smsBody || '',
        emailSubject: t.emailSubject || '',
        emailBody: t.emailBody || '',
        createdAt: t.createdAt,
      }))
    );
    setRules(
      (bootstrap.smsAutomationRules || []).map((r: any) => ({
        id: r.id,
        title: r.title || 'قانون خودکار پیامکی',
        allNumbers: r.allNumbers ?? true,
        selectedNumber: r.lineNumber || r.selectedNumber || '',
        allIncoming: r.allIncoming ?? false,
        matchType: r.matchType || 'contains',
        textPattern: r.textPattern || r.triggerStage || '',
        prefixFilter: r.prefixFilter || '',
        mustBeInPhonebook: Boolean(r.mustBeInPhonebook),
        selectedGroup: r.selectedGroup || 'همه مشتریان',
        actions: r.actions || {
          addSender: true,
          autoReply: true,
          autoReplyText: r.messagePreview || '',
          forwardSMS: false,
          callWebhook: false,
          saveEmailFromSMS: false,
        },
        isActive: Boolean(r.isActive ?? true),
      }))
    );
    setNumbers(
      (bootstrap.smsLines || []).map((l: any) => ({
        id: l.id,
        provider: l.provider || bootstrap?.smsGatewayConfig?.providerLabel || 'کاوه‌نگار',
        number: l.number,
        apiKey: l.apiKeyMasked || '••••••••',
        isDefault: Boolean(l.isDefault),
        status: l.status === 'active' || l.status === 'connected' ? 'connected' : 'error',
      }))
    );
    if (bootstrap.settingsLists?.smsGroupRuleConfig) {
      setGroupRuleConfig(bootstrap.settingsLists.smsGroupRuleConfig);
    }
  }, [bootstrap]);

  // Modals state
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<SMSTemplate | null>(null);

  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<SMSRule | null>(null);

  const [isNumberModalOpen, setIsNumberModalOpen] = useState(false);
  const [editingNumber, setEditingNumber] = useState<SMSNumber | null>(null);

  // Active action dropdown
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [saveSuccessToast, setSaveSuccessToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setSaveSuccessToast(msg);
    setTimeout(() => setSaveSuccessToast(null), 3000);
  };

  // Handlers for Template (persisted to server)
  const handleSaveTemplate = async (tpl: SMSTemplate) => {
    try {
      await crmApi.saveSmsTemplate({
        id: editingTemplate ? tpl.id : undefined,
        title: tpl.title,
        category: tpl.topic || 'پاسخ های آماده',
        message: tpl.smsBody,
        emailSubject: tpl.emailSubject,
        emailBody: tpl.emailBody,
      });
      await onRefreshBootstrap?.();
      showToast(
        editingTemplate
          ? 'پیامک آماده در دیتابیس ویرایش شد.'
          : 'پیامک آماده جدید در دیتابیس ذخیره شد.'
      );
    } catch {
      showToast('خطا در ذخیره پیامک آماده');
    }
    setEditingTemplate(null);
  };

  const handleDeleteTemplate = async (id: string) => {
    try {
      await crmApi.deleteSmsTemplate(id);
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      await onRefreshBootstrap?.();
      showToast('پیامک آماده از دیتابیس حذف شد.');
    } catch {
      showToast('خطا در حذف پیامک آماده');
    }
  };

  // Handlers for Rules (persisted to server)
  const handleSaveRule = async (rule: SMSRule) => {
    try {
      const payload = {
        ...rule,
        triggerType: 'inbound_keyword',
        triggerStage: rule.textPattern || 'همه پیامک‌های ورودی',
        lineNumber: rule.selectedNumber || numbers[0]?.number || '',
        messagePreview: rule.actions.autoReplyText || '',
      };
      if (editingRule) {
        await crmApi.updateSmsAutomation(rule.id, payload);
        showToast('قانون پیامکی در دیتابیس به‌روزرسانی شد.');
      } else {
        await crmApi.createSmsAutomation(payload);
        showToast('قانون پیامکی جدید در دیتابیس ایجاد شد.');
      }
      await onRefreshBootstrap?.();
    } catch {
      showToast('خطا در ذخیره قانون پیامکی');
    }
    setEditingRule(null);
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await crmApi.deleteSmsAutomation(id);
      setRules((prev) => prev.filter((r) => r.id !== id));
      await onRefreshBootstrap?.();
      showToast('قانون پیامکی حذف شد.');
    } catch {
      showToast('خطا در حذف قانون پیامکی');
    }
  };

  const handleToggleRule = async (id: string) => {
    const target = rules.find((r) => r.id === id);
    if (!target) return;
    const nextActive = !target.isActive;
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, isActive: nextActive } : r)));
    try {
      await crmApi.updateSmsAutomation(id, { isActive: nextActive });
      await onRefreshBootstrap?.();
    } catch {
      // ignore
    }
  };

  // Handlers for Numbers (persisted to server + updates gateway config)
  const handleSaveNumber = async (numItem: SMSNumber) => {
    try {
      const providerCode = numItem.provider.includes('ملی')
        ? 'melipayamak'
        : numItem.provider.includes('فراز')
        ? 'farazsms'
        : numItem.provider.includes('SMS') || numItem.provider.includes('اس‌ام‌اس')
        ? 'smsir'
        : 'kavenegar';

      if (editingNumber) {
        await crmApi.updateSmsLine(numItem.id, {
          number: numItem.number,
          provider: numItem.provider,
          isDefault: numItem.isDefault,
          status: 'active',
        });
        showToast('اطلاعات خط پیامک در سرور ذخیره شد.');
      } else {
        await crmApi.createSmsLine({
          number: numItem.number,
          title: `خط ${numItem.provider}`,
          type: 'اختصاصی',
          provider: numItem.provider,
          isDefault: numItem.isDefault || numbers.length === 0,
          status: 'active',
          canReceive: true,
        });
        showToast('شماره خط جدید با موفقیت به CRM متصل شد.');
      }

      if (numItem.apiKey && !numItem.apiKey.includes('•')) {
        await crmApi.saveSmsGatewayConfig({
          provider: providerCode,
          apiKey: numItem.apiKey,
          defaultSenderLine: numItem.number,
        });
      }
      await onRefreshBootstrap?.();
    } catch {
      showToast('خطا در ثبت خط پیامکی');
    }
    setEditingNumber(null);
  };

  const handleSetDefaultNumber = async (id: string) => {
    try {
      await crmApi.updateSmsLine(id, { isDefault: true });
      await onRefreshBootstrap?.();
      showToast('شماره پیش‌فرض سیستم در سرور تغییر یافت.');
    } catch {
      showToast('خطا در تغییر شماره پیش‌فرض');
    }
  };

  const handleDeleteNumber = async (id: string) => {
    try {
      await crmApi.deleteSmsLine(id);
      setNumbers((prev) => prev.filter((n) => n.id !== id));
      await onRefreshBootstrap?.();
      showToast('خط پیامکی با موفقیت حذف گردید.');
    } catch {
      showToast('خطا در حذف خط پیامکی');
    }
  };

  // Handlers for Bulk SMS
  const handleSaveGroupRules = async () => {
    try {
      await crmApi.saveSettingsLists({ smsGroupRuleConfig: groupRuleConfig });
      await onRefreshBootstrap?.();
      showToast('تنظیمات قوانین ارسال گروهی در دیتابیس ذخیره شد.');
    } catch {
      showToast('خطا در ذخیره قوانین ارسال گروهی');
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] text-right font-sans min-h-screen select-none" dir="rtl">
      {/* Toast Notification */}
      {saveSuccessToast && (
        <div className="fixed bottom-6 left-6 z-50 bg-crm-g900 text-white px-4 py-2.5 rounded-lg shadow-xl text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 text-crm-success" />
          <span>{saveSuccessToast}</span>
        </div>
      )}

      {/* Top Tabs Bar - exactly matching all 5 screenshots */}
      <div className="bg-white border-b border-crm-g200 px-6 pt-3 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-8 text-xs font-bold">
          {/* Tab 1: پیامک های آماده */}
          <button
            type="button"
            onClick={() => setActiveSubTab('smsAnswer')}
            className={`pb-3 px-1 transition-colors cursor-pointer relative ${
              activeSubTab === 'smsAnswer'
                ? 'text-crm-g900 font-black'
                : 'text-crm-g500 hover:text-crm-g800'
            }`}
          >
            <span>پیامک های آماده</span>
            {activeSubTab === 'smsAnswer' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#E56B1E] rounded-full" />
            )}
          </button>

          {/* Tab 2: قوانین پیامک */}
          <button
            type="button"
            onClick={() => setActiveSubTab('smsRule')}
            className={`pb-3 px-1 transition-colors cursor-pointer relative ${
              activeSubTab === 'smsRule'
                ? 'text-crm-g900 font-black'
                : 'text-crm-g500 hover:text-crm-g800'
            }`}
          >
            <span>قوانین پیامک</span>
            {activeSubTab === 'smsRule' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#E56B1E] rounded-full" />
            )}
          </button>

          {/* Tab 3: شماره های پیامک */}
          <button
            type="button"
            onClick={() => setActiveSubTab('smsNumber')}
            className={`pb-3 px-1 transition-colors cursor-pointer relative ${
              activeSubTab === 'smsNumber'
                ? 'text-crm-g900 font-black'
                : 'text-crm-g500 hover:text-crm-g800'
            }`}
          >
            <span>شماره های پیامک</span>
            {activeSubTab === 'smsNumber' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#E56B1E] rounded-full" />
            )}
          </button>

          {/* Tab 4: قوانین ارسال گروهی */}
          <button
            type="button"
            onClick={() => setActiveSubTab('smsGroupRule')}
            className={`pb-3 px-1 transition-colors cursor-pointer relative ${
              activeSubTab === 'smsGroupRule'
                ? 'text-crm-g900 font-black'
                : 'text-crm-g500 hover:text-crm-g800'
            }`}
          >
            <span>قوانین ارسال گروهی</span>
            {activeSubTab === 'smsGroupRule' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#E56B1E] rounded-full" />
            )}
          </button>
        </div>
      </div>

      {/* Main Tab Content Area */}
      <div className="p-6 flex-1 max-w-7xl mx-auto w-full space-y-4">
        {/* ========================================================================= */}
        {/* TAB 1: پیامک های آماده (Templates - matching Image 1 & Image 2)            */}
        {/* ========================================================================= */}
        {activeSubTab === 'smsAnswer' && (
          <div className="space-y-4">
            {/* Top action button on left (in RTL layout) */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setEditingTemplate(null);
                  setIsTemplateModalOpen(true);
                }}
                className="bg-[#E56B1E] hover:bg-[#CC5C15] text-white px-4 py-2 rounded-md font-bold text-xs transition-colors shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <span>افزودن پیامک آماده جدید</span>
              </button>
            </div>

            {/* Templates Table matching Image 1 */}
            <div className="bg-white rounded-lg border border-crm-g200 shadow-2xs overflow-hidden">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-crm-g200 bg-crm-g50/70 text-crm-g700 font-bold">
                    <th className="py-3 px-4 w-1/4">عنوان</th>
                    <th className="py-3 px-4 w-1/6">نوع</th>
                    <th className="py-3 px-4">متن</th>
                    <th className="py-3 px-4 w-12 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-crm-g100">
                  {templates.map((tpl) => (
                    <tr key={tpl.id} className="hover:bg-crm-g50 transition-colors group">
                      <td className="py-3.5 px-4 font-bold text-crm-g800 align-top">
                        {tpl.title}
                      </td>
                      <td className="py-3.5 px-4 text-crm-g600 align-top">
                        {tpl.topic}
                      </td>
                      <td className="py-3.5 px-4 text-crm-g600 leading-relaxed align-top">
                        {tpl.smsBody}
                      </td>
                      <td className="py-3.5 px-4 text-center align-top relative">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDropdownId(activeDropdownId === tpl.id ? null : tpl.id)
                          }
                          className="text-crm-g400 hover:text-crm-g700 p-1 rounded hover:bg-crm-g100 transition-colors cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {/* Dropdown Menu */}
                        {activeDropdownId === tpl.id && (
                          <div className="absolute left-4 top-10 bg-white border border-crm-g200 rounded-lg shadow-lg py-1 w-32 z-20 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTemplate(tpl);
                                setIsTemplateModalOpen(true);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-g50 flex items-center gap-2 text-crm-g700 text-xs"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-crm-g400" />
                              <span>ویرایش</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(tpl.smsBody);
                                showToast('متن پیامک کپی شد.');
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-g50 flex items-center gap-2 text-crm-g700 text-xs"
                            >
                              <Copy className="w-3.5 h-3.5 text-crm-g400" />
                              <span>کپی متن</span>
                            </button>
                            <div className="border-t border-crm-g100 my-1" />
                            <button
                              type="button"
                              onClick={() => {
                                handleDeleteTemplate(tpl.id);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-danger-soft flex items-center gap-2 text-crm-danger text-xs"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: قوانین پیامک (Rules - matching Image 3)                               */}
        {/* ========================================================================= */}
        {activeSubTab === 'smsRule' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setEditingRule(null);
                  setIsRuleModalOpen(true);
                }}
                className="bg-[#E56B1E] hover:bg-[#CC5C15] text-white px-4 py-2 rounded-md font-bold text-xs transition-colors shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <span>ایجاد قوانین جدید</span>
              </button>
            </div>

            {/* Rules Table */}
            <div className="bg-white rounded-lg border border-crm-g200 shadow-2xs overflow-hidden">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-crm-g200 bg-crm-g50/70 text-crm-g700 font-bold">
                    <th className="py-3 px-4">عنوان قانون</th>
                    <th className="py-3 px-4">شماره خط پیامک</th>
                    <th className="py-3 px-4">شرط پیامک ورودی</th>
                    <th className="py-3 px-4">اقدامات خودکار</th>
                    <th className="py-3 px-4 text-center">وضعیت</th>
                    <th className="py-3 px-4 w-12 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-crm-g100">
                  {rules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-crm-g50 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-crm-g800">
                        {rule.title}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-crm-g600">
                        {rule.allNumbers ? 'همه شماره‌ها' : rule.selectedNumber}
                      </td>
                      <td className="py-3.5 px-4 text-crm-g600">
                        {rule.allIncoming ? (
                          'همه پیامک‌های ورودی'
                        ) : (
                          <span>
                            {rule.matchType === 'contains'
                              ? 'شامل عبارت'
                              : rule.matchType === 'startsWith'
                              ? 'شروع با'
                              : 'برابر با'}{' '}
                            <strong className="text-crm-g800">«{rule.textPattern}»</strong>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-crm-g600">
                        <div className="flex flex-wrap gap-1">
                          {rule.actions.addSender && (
                            <span className="bg-crm-brand-soft text-[#E56B1E] px-2 py-0.5 rounded text-[11px]">
                              افزودن فرستنده
                            </span>
                          )}
                          {rule.actions.autoReply && (
                            <span className="bg-crm-info-soft text-crm-info px-2 py-0.5 rounded text-[11px]">
                              پاسخ خودکار
                            </span>
                          )}
                          {rule.actions.forwardSMS && (
                            <span className="bg-crm-info-soft text-crm-info px-2 py-0.5 rounded text-[11px]">
                              فوروارد
                            </span>
                          )}
                          {rule.actions.callWebhook && (
                            <span className="bg-crm-warning-soft text-crm-warning px-2 py-0.5 rounded text-[11px]">
                              فراخوانی آدرس
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule.id)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                            rule.isActive
                              ? 'bg-crm-success-soft text-crm-success border border-crm-success-soft'
                              : 'bg-crm-g100 text-crm-g500'
                          }`}
                        >
                          {rule.isActive ? 'فعال' : 'غیرفعال'}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-center relative">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDropdownId(activeDropdownId === rule.id ? null : rule.id)
                          }
                          className="text-crm-g400 hover:text-crm-g700 p-1 rounded hover:bg-crm-g100 transition-colors cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {activeDropdownId === rule.id && (
                          <div className="absolute left-4 top-10 bg-white border border-crm-g200 rounded-lg shadow-lg py-1 w-28 z-20 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRule(rule);
                                setIsRuleModalOpen(true);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-g50 flex items-center gap-2 text-crm-g700 text-xs"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-crm-g400" />
                              <span>ویرایش</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                handleDeleteRule(rule.id);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-danger-soft flex items-center gap-2 text-crm-danger text-xs"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: شماره های پیامک (Numbers - matching Image 4)                           */}
        {/* ========================================================================= */}
        {activeSubTab === 'smsNumber' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setEditingNumber(null);
                  setIsNumberModalOpen(true);
                }}
                className="bg-[#E56B1E] hover:bg-[#CC5C15] text-white px-4 py-2 rounded-md font-bold text-xs transition-colors shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <span>افزودن شماره</span>
              </button>
            </div>

            {/* Numbers Table matching Image 4 */}
            <div className="bg-white rounded-lg border border-crm-g200 shadow-2xs overflow-hidden">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-crm-g200 bg-crm-g50/70 text-crm-g700 font-bold">
                    <th className="py-3 px-4 w-28 text-center">پیش فرض</th>
                    <th className="py-3 px-4">شماره</th>
                    <th className="py-3 px-4">سرویس دهنده</th>
                    <th className="py-3 px-4">وضعیت ارتباط</th>
                    <th className="py-3 px-4 w-12 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-crm-g100">
                  {numbers.map((num) => (
                    <tr key={num.id} className="hover:bg-crm-g50 transition-colors">
                      <td className="py-3.5 px-4 text-center">
                        {num.isDefault ? (
                          <div className="w-6 h-6 rounded-full bg-crm-success-soft text-crm-success flex items-center justify-center mx-auto shadow-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultNumber(num.id)}
                            className="text-[11px] text-crm-g400 hover:text-crm-g700 hover:underline cursor-pointer"
                          >
                            انتخاب به عنوان پیش‌فرض
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-crm-g800 text-sm" dir="ltr">
                        {num.number}
                      </td>
                      <td className="py-3.5 px-4 text-crm-g700 font-medium">
                        {num.provider}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-crm-success-soft text-crm-success border border-crm-success-soft">
                          <span className="w-1.5 h-1.5 rounded-full bg-crm-success animate-pulse" />
                          <span>متصل و آماده ارسال</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center relative">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDropdownId(activeDropdownId === num.id ? null : num.id)
                          }
                          className="text-crm-g400 hover:text-crm-g700 p-1 rounded hover:bg-crm-g100 transition-colors cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {activeDropdownId === num.id && (
                          <div className="absolute left-4 top-10 bg-white border border-crm-g200 rounded-lg shadow-lg py-1 w-36 z-20 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                handleSetDefaultNumber(num.id);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-g50 flex items-center gap-2 text-crm-g700 text-xs"
                            >
                              <Check className="w-3.5 h-3.5 text-crm-success" />
                              <span>تعیین پیش‌فرض</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNumber(num);
                                setIsNumberModalOpen(true);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-g50 flex items-center gap-2 text-crm-g700 text-xs"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-crm-g400" />
                              <span>ویرایش خط</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                handleDeleteNumber(num.id);
                                setActiveDropdownId(null);
                              }}
                              className="w-full px-3 py-1.5 hover:bg-crm-danger-soft flex items-center gap-2 text-crm-danger text-xs"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: قوانین ارسال گروهی (Group Rules - matching Image 5)                   */}
        {/* ========================================================================= */}
        {activeSubTab === 'smsGroupRule' && (
          <div className="space-y-6">
            {/* Top Save button on top-left matching Image 5 */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={handleSaveGroupRules}
                className="bg-[#E56B1E] hover:bg-[#CC5C15] text-white px-6 py-1.5 rounded-md font-bold text-xs transition-colors shadow-2xs cursor-pointer"
              >
                ذخیره
              </button>
            </div>

            {/* Section: تایید مدیر matching Image 5 */}
            <div className="bg-white rounded-lg border border-crm-g200 p-6 space-y-4 shadow-2xs">
              <h3 className="font-bold text-crm-g800 text-sm">تایید مدیر</h3>

              <div className="flex items-center gap-3 pt-2">
                <label className="flex items-center gap-2.5 cursor-pointer text-xs text-crm-g700">
                  <input
                    type="checkbox"
                    checked={groupRuleConfig.requiresManagerApproval}
                    onChange={(e) =>
                      setGroupRuleConfig((prev) => ({
                        ...prev,
                        requiresManagerApproval: e.target.checked,
                      }))
                    }
                    className="rounded text-[#E56B1E] w-4 h-4 cursor-pointer"
                  />
                  <span>ارسال پیامک گروهی به بیش از</span>
                </label>

                {/* Numeric input field */}
                <input
                  type="number"
                  min={1}
                  value={groupRuleConfig.thresholdNumber}
                  onChange={(e) =>
                    setGroupRuleConfig((prev) => ({
                      ...prev,
                      thresholdNumber: parseInt(e.target.value) || 1,
                    }))
                  }
                  className="w-16 px-2 py-1 text-center font-mono border border-crm-g300 rounded text-xs focus:outline-none focus:border-[#E56B1E]"
                  disabled={!groupRuleConfig.requiresManagerApproval}
                />

                <span className="text-xs text-crm-g700">
                  شماره نیازمند تایید مدیر بیزدامنه است
                </span>

                {/* Info tooltip icon (i) */}
                <div
                  className="text-crm-g400 hover:text-crm-g600 cursor-pointer p-0.5"
                  title="در صورت فعال بودن این گزینه، پیامک‌های گروهی که تعداد مخاطبان آن‌ها از این عدد بیش‌تر باشد در صف تایید مدیر باقی می‌مانند."
                >
                  <Info className="w-4 h-4" />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <SMSAnswerModal
        isOpen={isTemplateModalOpen}
        onClose={() => {
          setIsTemplateModalOpen(false);
          setEditingTemplate(null);
        }}
        onSave={handleSaveTemplate}
        initialData={editingTemplate}
      />

      <SMSRuleModal
        isOpen={isRuleModalOpen}
        onClose={() => {
          setIsRuleModalOpen(false);
          setEditingRule(null);
        }}
        onSave={handleSaveRule}
        initialData={editingRule}
      />

      <SMSNumberModal
        isOpen={isNumberModalOpen}
        onClose={() => {
          setIsNumberModalOpen(false);
          setEditingNumber(null);
        }}
        onSave={handleSaveNumber}
        initialData={editingNumber}
      />
    </div>
  );
}
