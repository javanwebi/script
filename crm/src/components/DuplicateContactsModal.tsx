import React, { useEffect, useState } from 'react';
import { X, GitMerge, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { crmApi } from '../services/crmApi';
import { toPersianDigits } from '../utils/persian';

interface DuplicateContactsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMerged: () => Promise<void>;
}

export default function DuplicateContactsModal({
  isOpen,
  onClose,
  onMerged,
}: DuplicateContactsModalProps) {
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<any[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadDuplicates = async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await crmApi.detectDuplicateContacts();
      setGroups(res.data || []);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در بررسی مشتریان تکراری' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadDuplicates();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleMerge = async (primaryId: string, duplicateId: string) => {
    const key = `${primaryId}:${duplicateId}`;
    setBusyKey(key);
    setNotice(null);
    try {
      await crmApi.mergeContacts(primaryId, duplicateId, 'ادغام ایمن از لیست مشتریان تکراری');
      setNotice({
        type: 'ok',
        text: 'ادغام ایمن انجام شد؛ تمام معاملات، پیش‌فاکتورها، سفارش‌ها و رویدادها حفظ و منتقل شدند.',
      });
      await onMerged();
      await loadDuplicates();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ادغام مشتریان' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white border border-crm-g200 rounded-xl w-full max-w-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 bg-[#2E2F33] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitMerge className="w-4 h-4 text-crm-brand" />
            <h3 className="text-sm font-bold">تشخیص و ادغام ایمن مشتریان تکراری</h3>
          </div>
          <button type="button" onClick={onClose} className="text-crm-g300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          {notice && (
            <div
              className={`rounded-lg px-3.5 py-2.5 flex items-center gap-2 border ${
                notice.type === 'ok'
                  ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
                  : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
              }`}
            >
              {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{notice.text}</span>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-crm-g500">
              <Loader2 className="w-5 h-5 animate-spin text-crm-brand-hover" />
              <span>در حال بررسی شماره موبایل، تلفن و شناسه ملی...</span>
            </div>
          ) : groups.length === 0 ? (
            <div className="py-10 text-center text-crm-g500 space-y-2">
              <CheckCircle2 className="w-8 h-8 text-crm-success mx-auto" />
              <div className="font-bold text-crm-g800">مشتری تکراری یافت نشد</div>
              <p className="text-[11px] text-crm-g400">
                تمام رکوردها از نظر شماره موبایل و شناسه یکتا هستند.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {groups.map((grp, idx) => {
                const primary = grp.contacts[0];
                return (
                  <div key={idx} className="border border-crm-g200 rounded-lg p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-crm-g800">
                        تطابق بر اساس {grp.matchType}: <span className="font-mono">{grp.matchValue}</span>
                      </span>
                      <span className="text-[11px] text-crm-g500">
                        {toPersianDigits(grp.contacts.length)} رکورد
                      </span>
                    </div>
                    <div className="divide-y divide-crm-g100">
                      {grp.contacts.map((c: any, ci: number) => (
                        <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-crm-g900">
                              {c.name} {c.companyName ? `— ${c.companyName}` : ''}{' '}
                              {ci === 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-crm-brand-soft text-crm-brand-hover border border-crm-brand-line mr-1">
                                  رکورد اصلی
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-crm-g500 font-mono">
                              {c.mobile || c.phone || '—'} | {c.sourceSystem || 'crm'}
                            </div>
                          </div>
                          {ci > 0 && (
                            <button
                              type="button"
                              disabled={busyKey === `${primary.id}:${c.id}`}
                              onClick={() => handleMerge(primary.id, c.id)}
                              className="px-2.5 py-1.5 bg-[#E56B1E] hover:bg-[#CC5C15] text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <GitMerge className="w-3.5 h-3.5" />
                              <span>ادغام در رکورد اصلی</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
