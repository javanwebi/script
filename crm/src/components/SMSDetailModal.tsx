import React, { useState } from 'react';
import {
  X,
  Phone,
  User,
  Building,
  CheckCheck,
  Check,
  Clock,
  AlertCircle,
  Copy,
  Send,
  RotateCw,
  ExternalLink,
  MessageSquare,
  ShieldCheck,
  Calendar,
  Layers,
} from 'lucide-react';
import { SMSItem, SMSReceivedItem, Deal } from '../types';
import { toPersianDigits, formatPersianNumber } from '../utils/persian';

interface SMSDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  sentItem?: SMSItem | null;
  receivedItem?: SMSReceivedItem | null;
  onOpenDeal?: (dealId: string) => void;
  onReply?: (mobile: string, name?: string) => void;
}

export default function SMSDetailModal({
  isOpen,
  onClose,
  sentItem,
  receivedItem,
  onOpenDeal,
  onReply,
}: SMSDetailModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen || (!sentItem && !receivedItem)) return null;

  const isSent = !!sentItem;
  const messageText = sentItem?.message || receivedItem?.message || '';

  const handleCopy = () => {
    navigator.clipboard.writeText(messageText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-crm-g900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-crm-g200 w-full max-w-2xl overflow-hidden flex flex-col text-right"
        dir="rtl"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-crm-g100 flex items-center justify-between bg-crm-g50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-brand-soft border border-crm-brand-soft flex items-center justify-center text-crm-brand-hover shadow-2xs">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-crm-g800 flex items-center gap-2">
                <span>{isSent ? 'جزئیات پیامک ارسالی' : 'جزئیات پیامک دریافتی'}</span>
                {sentItem?.batchId && (
                  <span className="text-[11px] font-mono text-crm-g500 bg-crm-g100 px-2 py-0.5 rounded border border-crm-g200">
                    {sentItem.batchId}
                  </span>
                )}
              </h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                {isSent ? 'اطلاعات تحویل مخابرات، هزینه و سوابق ثبت شده' : 'پیامک ورودی مشتری به خط دیدار'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-crm-g400 hover:text-crm-g600 hover:bg-crm-g100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-crm-g700">
          {/* Status Banner */}
          {sentItem && (
            <div
              className={`p-3 rounded-xl border flex items-center justify-between ${
                sentItem.status === 'delivered'
                  ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
                  : sentItem.status === 'sent'
                  ? 'bg-crm-info-soft border-crm-info-soft text-crm-info'
                  : sentItem.status === 'queued'
                  ? 'bg-crm-warning-soft border-crm-warning-soft text-crm-warning'
                  : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {sentItem.status === 'delivered' ? (
                  <CheckCheck className="w-5 h-5 text-crm-success" />
                ) : sentItem.status === 'sent' ? (
                  <Check className="w-5 h-5 text-crm-info" />
                ) : sentItem.status === 'queued' ? (
                  <Clock className="w-5 h-5 text-crm-warning" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-crm-danger" />
                )}
                <div>
                  <div className="font-bold">{sentItem.statusText}</div>
                  {sentItem.failureReason && (
                    <div className="text-[11px] opacity-90 mt-0.5">{sentItem.failureReason}</div>
                  )}
                </div>
              </div>
              <div className="text-left font-mono text-[11px]">
                {toPersianDigits(sentItem.date)} - {toPersianDigits(sentItem.time)}
              </div>
            </div>
          )}

          {/* Key Properties Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-crm-g50 p-4 rounded-xl border border-crm-g200/80">
            <div>
              <span className="text-[11px] text-crm-g400 block mb-1">
                {isSent ? 'گیرنده پیامک:' : 'فرستنده پیامک:'}
              </span>
              <div className="font-bold text-crm-g900 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-crm-brand-hover" />
                <span>{isSent ? sentItem?.recipientName : receivedItem?.senderName || 'مخاطب ناشناس'}</span>
              </div>
              <div className="text-[11px] text-crm-g500 font-mono mt-0.5" dir="ltr">
                {isSent ? sentItem?.recipientMobile : receivedItem?.senderMobile}
              </div>
            </div>

            <div>
              <span className="text-[11px] text-crm-g400 block mb-1">خط ارتباطی:</span>
              <div className="font-bold text-crm-g900 font-mono" dir="ltr">
                {isSent ? sentItem?.senderNumber : receivedItem?.receiverNumber}
              </div>
              <div className="text-[11px] text-crm-brand-hover mt-0.5">خط اختصاصی دیدار</div>
            </div>

            <div>
              <span className="text-[11px] text-crm-g400 block mb-1">تاریخ و ساعت ثبت:</span>
              <div className="font-semibold text-crm-g900 font-mono">
                {toPersianDigits(isSent ? sentItem?.date || '' : receivedItem?.date || '')}
              </div>
              <div className="text-[11px] text-crm-g500 font-mono mt-0.5">
                ساعت {toPersianDigits(isSent ? sentItem?.time || '' : receivedItem?.time || '')}
              </div>
            </div>

            {isSent && (
              <>
                <div>
                  <span className="text-[11px] text-crm-g400 block mb-1">تعداد پارت / هزینه:</span>
                  <div className="font-semibold text-crm-g900">
                    {toPersianDigits(sentItem?.partsCount || 1)} پارت پیامک
                  </div>
                  <div className="text-[11px] text-crm-g500 mt-0.5">
                    {toPersianDigits(formatPersianNumber(sentItem?.cost || 195))} ریال
                  </div>
                </div>

                <div>
                  <span className="text-[11px] text-crm-g400 block mb-1">ارسال کننده:</span>
                  <div className="font-semibold text-crm-g900">{sentItem?.senderUser}</div>
                  <div className="text-[11px] text-crm-g500 mt-0.5">پنل وب CRM</div>
                </div>

                {sentItem?.dealTitle && (
                  <div>
                    <span className="text-[11px] text-crm-g400 block mb-1">معامله مرتبط:</span>
                    <div className="font-semibold text-crm-brand-hover flex items-center gap-1">
                      <span>{sentItem.dealTitle}</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Message Content Bubble */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-crm-g800">متن پیامک:</span>
              <button
                onClick={handleCopy}
                className="text-[11px] text-crm-brand-hover hover:text-crm-brand-hover flex items-center gap-1 bg-crm-brand-soft px-2 py-1 rounded-md transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? 'کپی شد!' : 'کپی متن'}</span>
              </button>
            </div>
            <div className="p-4 bg-crm-g100 rounded-xl border border-crm-g200 text-xs text-crm-g800 leading-relaxed font-sans whitespace-pre-wrap">
              {messageText}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3 bg-crm-g50 border-t border-crm-g100 flex items-center justify-between">
          <div className="text-[11px] text-crm-g400">شناسه سیستم: {sentItem?.id || receivedItem?.id}</div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold text-crm-g600 hover:bg-crm-g200/60 rounded-xl transition-colors cursor-pointer"
            >
              بستن
            </button>
            {receivedItem && onReply && (
              <button
                onClick={() => {
                  onReply(receivedItem.senderMobile, receivedItem.senderName);
                  onClose();
                }}
                className="px-4 py-1.5 text-xs font-bold text-white bg-crm-brand-hover hover:bg-crm-brand-hover rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 -rotate-45" />
                <span>پاسخ با پیامک</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
