import { useState, useMemo } from 'react';
import { X, Search, ExternalLink, Calendar, User, DollarSign, Tag, CheckCircle2, AlertCircle } from 'lucide-react';
import { Deal } from '../../types';
import { toPersianDigits, formatIRR } from '../../utils/persian';

interface ReportDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  deals: Deal[];
  onOpenDeal?: (deal: Deal) => void;
}

export default function ReportDrillDownModal({
  isOpen,
  onClose,
  title,
  subtitle,
  deals,
  onOpenDeal,
}: ReportDrillDownModalProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredDeals = useMemo(() => {
    if (!searchTerm.trim()) return deals;
    const term = searchTerm.toLowerCase();
    return deals.filter(
      (d) =>
        d.title.toLowerCase().includes(term) ||
        d.customerName.toLowerCase().includes(term) ||
        (d.companyName && d.companyName.toLowerCase().includes(term)) ||
        (d.owner && d.owner.toLowerCase().includes(term))
    );
  }, [deals, searchTerm]);

  const totalAmount = useMemo(() => {
    return filteredDeals.reduce((sum, d) => sum + (d.amount || 0), 0);
  }, [filteredDeals]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-sans text-right" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#009688]" />
              <h3 className="font-black text-slate-900 text-base">{title}</h3>
            </div>
            {subtitle && (
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar: Search and Summary */}
        <div className="p-4 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="جستجو در عنوان معامله، مشتری، شرکت یا کارشناس..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg pr-9 pl-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#009688] focus:bg-white transition-all"
            />
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="bg-slate-100 text-slate-700 px-3 py-1 rounded-md font-bold">
              تعداد: {toPersianDigits(filteredDeals.length)} معامله
            </span>
            <span className="bg-teal-50 text-[#009688] border border-teal-200 px-3 py-1 rounded-md font-bold font-mono">
              مجموع ارزش: {toPersianDigits(formatIRR(totalAmount))}
            </span>
          </div>
        </div>

        {/* Deal List Table */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredDeals.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              موردی برای نمایش با این شرایط یافت نشد.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredDeals.map((deal) => {
                const isWon = deal.status === 'Won' || deal.amount > 0;
                const isLost = deal.status === 'Lost';

                return (
                  <div
                    key={deal.id}
                    className="p-3.5 bg-white border border-slate-200 hover:border-[#009688] rounded-xl transition-all shadow-2xs hover:shadow-xs flex items-center justify-between gap-4 group"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-xs truncate">
                          {deal.title}
                        </span>
                        {isWon && (
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>موفق</span>
                          </span>
                        )}
                        {isLost && (
                          <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" />
                            <span>ناموفق</span>
                          </span>
                        )}
                        {!isWon && !isLost && (
                          <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            در جریان
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-y-1 gap-x-4 mt-1.5 text-[11px] text-slate-500">
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-400" />
                          <span className="text-slate-700 font-medium">
                            {deal.customerName} {deal.companyName ? `(${deal.companyName})` : ''}
                          </span>
                        </span>

                        {deal.stageName && (
                          <span className="flex items-center gap-1">
                            <Tag className="w-3 h-3 text-slate-400" />
                            <span>مرحله: {deal.stageName}</span>
                          </span>
                        )}

                        {deal.owner && (
                          <span className="text-slate-400">
                            مسئول: <strong className="text-slate-600 font-normal">{deal.owner}</strong>
                          </span>
                        )}

                        {deal.createdAt && (
                          <span className="flex items-center gap-1 text-slate-400 font-mono">
                            <Calendar className="w-3 h-3" />
                            <span>{deal.createdAt}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-left">
                      <div className="text-left font-mono font-black text-slate-900 text-xs sm:text-sm">
                        {toPersianDigits(formatIRR(deal.amount || 0))}
                      </div>

                      {onOpenDeal && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenDeal(deal);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-[#009688] text-[#009688] hover:text-white border border-teal-200 text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                          title="مشاهده پرونده کامل معامله"
                        >
                          <span>مشاهده</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
}
