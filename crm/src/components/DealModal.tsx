import React, { useEffect, useMemo, useState } from 'react';
import { X, BriefcaseBusiness, UserRound, CalendarClock, Save } from 'lucide-react';
import type { Stage, Deal, Pipeline, ContactItem, PriceList, PriceListItem } from '../types';

interface DealModalProps {
  isOpen: boolean;
  onClose: () => void;
  stages: Stage[];
  pipelines?: Pipeline[];
  selectedPipelineId?: string;
  onSaveDeal: (dealData: Partial<Deal>) => void;
  initialDeal?: Deal | null;
  contacts?: ContactItem[];
  priceLists?: PriceList[];
  priceListItems?: PriceListItem[];
  salesReps?: string[];
}

export const PRESET_CONTACTS: any[] = [];

export default function DealModal({
  isOpen,
  onClose,
  stages,
  pipelines = [],
  selectedPipelineId = 'pipeline-sms',
  onSaveDeal,
  initialDeal,
  contacts = [],
  salesReps = [],
}: DealModalProps) {
  const defaultOwner = salesReps[0] || 'مدیر سیستم';
  const [title,setTitle]=useState('فرصت فروش جدید');
  const [contactId,setContactId]=useState('');
  const [customerName,setCustomerName]=useState('');
  const [companyName,setCompanyName]=useState('');
  const [phone,setPhone]=useState('');
  const [email,setEmail]=useState('');
  const [pipelineId,setPipelineId]=useState(selectedPipelineId);
  const [stageId,setStageId]=useState(stages[0]?.id || '');
  const [owner,setOwner]=useState(defaultOwner);
  const [expectedCloseDate,setExpectedCloseDate]=useState('');
  const [leadSource,setLeadSource]=useState('وب‌سایت');
  const [notes,setNotes]=useState('');
  const [nextActivityNote,setNextActivityNote]=useState('');
  const [saving,setSaving]=useState(false);

  const activePipeline=useMemo(()=>pipelines.find(p=>p.id===pipelineId),[pipelines,pipelineId]);
  const activeStages=activePipeline?.stages?.length?activePipeline.stages:stages;
  const selectedContact=useMemo(()=>contacts.find(c=>c.id===contactId),[contacts,contactId]);

  useEffect(()=>{
    if(!isOpen)return;
    if(initialDeal){
      setTitle(initialDeal.title||'فرصت فروش');
      setContactId(initialDeal.contactId||'');
      setCustomerName(initialDeal.customerName||'');
      setCompanyName(initialDeal.companyName||'');
      setPhone(initialDeal.phone||'');
      setEmail(initialDeal.email||'');
      setPipelineId(initialDeal.pipelineId||selectedPipelineId);
      setStageId(initialDeal.stageId||stages[0]?.id||'');
      setOwner(initialDeal.owner||defaultOwner);
      setExpectedCloseDate(initialDeal.expectedCloseDate||'');
      setLeadSource(initialDeal.leadSource||'وب‌سایت');
      setNotes(initialDeal.notes||'');
      setNextActivityNote(initialDeal.nextActivityNote||'');
    }else{
      setTitle('فرصت فروش جدید');setContactId('');setCustomerName('');setCompanyName('');
      setPhone('');setEmail('');setPipelineId(selectedPipelineId);setStageId(stages[0]?.id||'');
      setOwner(defaultOwner);setExpectedCloseDate('');setLeadSource('وب‌سایت');setNotes('');setNextActivityNote('');
    }
  },[isOpen,initialDeal,selectedPipelineId,stages,defaultOwner]);

  const chooseContact=(id:string)=>{
    setContactId(id);
    const c=contacts.find(item=>item.id===id);
    if(c){setCustomerName(c.name);setCompanyName(c.companyName||'');setPhone(c.mobile||c.phone||'');setEmail(c.email||'');}
  };

  const handleSave=async()=>{
    if(!title.trim()||!customerName.trim()){return;}
    setSaving(true);
    try{
      const payload:Partial<Deal>={
        ...(initialDeal?.id?{id:initialDeal.id}:{}),
        ...(initialDeal?.code?{code:initialDeal.code}:{}),
        title:title.trim(),
        contactId:contactId||undefined,
        customerName:customerName.trim(),
        companyName:companyName.trim()||undefined,
        phone:phone.trim()||undefined,
        email:email.trim()||undefined,
        pipelineId,
        pipelineName:activePipeline?.name,
        stageId:stageId||activeStages[0]?.id||'lead',
        stageName:activeStages.find(stage=>stage.id===stageId)?.title,
        owner,
        expectedCloseDate:expectedCloseDate||null,
        leadSource,
        notes,
        nextActivityNote,
        status:initialDeal?.status||'Pending',
        source:initialDeal?.source||'manual',
        // All commercial facts are owned by Sepidar; an opportunity starts unpriced.
        priceListId:null,
        gradeCode:null,
        paymentMethod:null,
        amount:0,
        currency:'IRR',
        accountingSyncStatus:'not_synced',
        hasWarning:false,
        createdAt:initialDeal?.createdAt||new Date().toISOString(),
        updatedAt:new Date().toISOString(),
      };
      await onSaveDeal(payload);
    } finally {
      setSaving(false);
    }
  };

  if(!isOpen)return null;
  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-3" dir="rtl">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <div className="flex items-center gap-2"><BriefcaseBusiness className="w-5 h-5 text-[#E56B1E]"/><div><h2 className="font-black text-slate-900">{initialDeal?'ویرایش فرصت فروش':'ایجاد فرصت فروش'}</h2><p className="text-[11px] text-slate-500 mt-1">پرونده و پیگیری در CRM؛ مبلغ و اسناد رسمی از سپیدار</p></div></div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18}/></button>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs leading-6 text-amber-900">
            قیمت، گرید، روش پرداخت و مبلغ معامله در این فرم ثبت نمی‌شود. پس از صدور پیش‌فاکتور در سپیدار، اطلاعات رسمی به پرونده متصل خواهد شد.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 sm:col-span-2"><span className="text-xs font-bold text-slate-700">عنوان فرصت فروش *</span><input value={title} onChange={e=>setTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="مثلاً تأمین تسمه خط بسته‌بندی"/></label>
            <label className="space-y-1 sm:col-span-2"><span className="text-xs font-bold text-slate-700">اتصال به پرونده مشتری</span><select value={contactId} onChange={e=>chooseContact(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"><option value="">انتخاب مشتری (اختیاری)</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}{c.companyName?' · '+c.companyName:''}</option>)}</select></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">نام مشتری *</span><input value={customerName} onChange={e=>setCustomerName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"/></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">شرکت</span><input value={companyName} onChange={e=>setCompanyName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"/></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">موبایل</span><input value={phone} onChange={e=>setPhone(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-left"/></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">ایمیل</span><input value={email} onChange={e=>setEmail(e.target.value)} dir="ltr" className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-left"/></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">کاریز</span><select value={pipelineId} onChange={e=>{setPipelineId(e.target.value);const p=pipelines.find(x=>x.id===e.target.value);setStageId(p?.stages?.[0]?.id||'');}} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">{pipelines.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">مرحله</span><select value={stageId} onChange={e=>setStageId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">{activeStages.map(stage=><option key={stage.id} value={stage.id}>{stage.title}</option>)}</select></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">مسئول پیگیری</span><select value={owner} onChange={e=>setOwner(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">{salesReps.map(rep=><option key={rep} value={rep}>{rep}</option>)}{!salesReps.includes(owner)&&<option value={owner}>{owner}</option>}</select></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">تاریخ پیگیری / بستن مورد انتظار</span><input type="date" value={expectedCloseDate} onChange={e=>setExpectedCloseDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"/></label>
            <label className="space-y-1"><span className="text-xs font-bold text-slate-700">منبع جذب</span><select value={leadSource} onChange={e=>setLeadSource(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">{['وب‌سایت','حضوری','تلفنی','نمایشگاه','معرفی','FORZA','پیامک','سایر'].map(x=><option key={x}>{x}</option>)}</select></label>
            <label className="space-y-1 sm:col-span-2"><span className="text-xs font-bold text-slate-700">یادداشت معامله</span><textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={3} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm resize-y" placeholder="نیاز مشتری، ماشین‌آلات، موعد پیگیری و..."/></label>
            <label className="space-y-1 sm:col-span-2"><span className="text-xs font-bold text-slate-700">اقدام بعدی</span><input value={nextActivityNote} onChange={e=>setNextActivityNote(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="تماس با مشتری برای تکمیل مشخصات فنی"/></label>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 p-4 border-t border-slate-100 bg-slate-50">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-600">انصراف</button>
          <button type="button" disabled={saving||!title.trim()||!customerName.trim()} onClick={()=>void handleSave()} className="inline-flex items-center gap-2 rounded-lg bg-[#E56B1E] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><Save size={15}/>{saving?'در حال ذخیره…':'ذخیره فرصت فروش'}</button>
        </div>
      </div>
    </div>
  );
}
