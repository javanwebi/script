import React, { useMemo, useState } from 'react';
import { Factory, Cog, Wrench, Cpu, Plus, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { CrmBootstrapData } from '../types';
import { crmApi } from '../services/crmApi';
import { toPersianDigits } from '../utils/persian';

interface IndustrialProfileViewProps {
  bootstrap: CrmBootstrapData;
  embeddedContactId?: string;
  onRefresh: () => Promise<void>;
}

export default function IndustrialProfileView({
  bootstrap,
  embeddedContactId,
  onRefresh,
}: IndustrialProfileViewProps) {
  const [selectedContactId, setSelectedContactId] = useState(
    embeddedContactId || bootstrap.contacts[0]?.id || ''
  );
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add factory
  const [showFactoryModal, setShowFactoryModal] = useState(false);
  const [facName, setFacName] = useState('');
  const [facCity, setFacCity] = useState('');
  const [facIndustry, setFacIndustry] = useState('کاشی و سرامیک');

  // Add machine
  const [machineFactoryId, setMachineFactoryId] = useState<string | null>(null);
  const [lineName, setLineName] = useState('');
  const [machineName, setMachineName] = useState('');
  const [machineModel, setMachineModel] = useState('');

  // Add part
  const [partTarget, setPartTarget] = useState<{ factoryId: string; machineId: string } | null>(null);
  const [partName, setPartName] = useState('');
  const [partType, setPartType] = useState<'belt' | 'pulley' | 'bearing' | 'seal' | 'chain' | 'other'>('belt');
  const [partSpecs, setPartSpecs] = useState('');
  const [partInterval, setPartInterval] = useState(90);
  const [partCritical, setPartCritical] = useState(false);

  // Add FORZA record
  const [showForzaModal, setShowForzaModal] = useState(false);
  const [forzaType, setForzaType] = useState<'belt_marking_ocr' | 'image_identification' | 'cross_reference' | 'engineering_selection' | 'failure_analysis'>('belt_marking_ocr');
  const [forzaCode, setForzaCode] = useState('');
  const [forzaSummary, setForzaSummary] = useState('');

  const activeContactId = embeddedContactId || selectedContactId;
  const activeContact = bootstrap.contacts.find((c) => c.id === activeContactId);

  const factories = useMemo(
    () => (bootstrap.factories || []).filter((f: any) => !activeContactId || f.contactId === activeContactId),
    [bootstrap.factories, activeContactId]
  );

  const forzaRecords = useMemo(
    () => (bootstrap.forzaRecords || []).filter((r: any) => !activeContactId || r.contactId === activeContactId),
    [bootstrap.forzaRecords, activeContactId]
  );

  const handleCreateFactory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContactId) {
      setNotice({ type: 'err', text: 'ابتدا یک مشتری انتخاب کنید.' });
      return;
    }
    try {
      await crmApi.createFactory({
        contactId: activeContactId,
        name: facName.trim(),
        branchOrCity: facCity.trim() || undefined,
        industryType: facIndustry,
      });
      setShowFactoryModal(false);
      setFacName('');
      setFacCity('');
      setNotice({ type: 'ok', text: 'شناسنامه کارخانه / واحد تولیدی ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت کارخانه' });
    }
  };

  const handleAddMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!machineFactoryId) return;
    try {
      await crmApi.addFactoryMachine(machineFactoryId, {
        productionLineName: lineName.trim(),
        machineName: machineName.trim(),
        model: machineModel.trim() || undefined,
      });
      setMachineFactoryId(null);
      setLineName('');
      setMachineName('');
      setMachineModel('');
      setNotice({ type: 'ok', text: 'دستگاه به خط تولید اضافه شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت دستگاه' });
    }
  };

  const handleAddPart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partTarget) return;
    try {
      await crmApi.addMachinePart(partTarget.factoryId, partTarget.machineId, {
        partName: partName.trim(),
        partType,
        technicalSpecs: partSpecs.trim(),
        replacementIntervalDays: Number(partInterval) || 90,
        isCriticalOrRare: partCritical,
      });
      setPartTarget(null);
      setPartName('');
      setPartSpecs('');
      setPartCritical(false);
      setNotice({ type: 'ok', text: 'قطعه مصرفی در شناسنامه دستگاه ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت قطعه' });
    }
  };

  const handleAddForza = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await crmApi.addForzaRecord({
        contactId: activeContactId || undefined,
        customerName: activeContact?.name,
        eventType: forzaType,
        detectedCode: forzaCode.trim() || undefined,
        summary: forzaSummary.trim(),
      });
      setShowForzaModal(false);
      setForzaCode('');
      setForzaSummary('');
      setNotice({ type: 'ok', text: 'سابقه فنی FORZA ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت سابقه FORZA' });
    }
  };

  const [quotingPartId, setQuotingPartId] = useState<string | null>(null);
  const [followupDates,setFollowupDates]=useState<Record<string,string>>({});
  const [savingFollowupId,setSavingFollowupId]=useState<string|null>(null);

  const handleCreatePartFollowup=async(fac:any,machine:any,part:any)=>{
    const dueDate=followupDates[part.id];
    if(!dueDate||savingFollowupId)return;
    setSavingFollowupId(part.id);
    try{
      await crmApi.createActivity({
        title:`پیگیری قطعه ${part.partName} — ${machine.machineName}`,
        type:'call',date:dueDate,rawDate:dueDate,time:'10:00',durationMinutes:15,
        priority:part.isCriticalOrRare?'high':'normal',isDone:false,
        description:`پیگیری اعلام‌شده برای کارخانه ${fac.name}، خط ${machine.productionLineName}، دستگاه ${machine.machineName}. دوره تعویض ثبت‌شده: ${part.replacementIntervalDays||'نامشخص'} روز. موعد را کارشناس تعیین کرده؛ این تاریخ از سابقه نصب/تعویض استنباط نشده.`,
        contactId:fac.contactId,personName:bootstrap.contacts.find(c=>c.id===fac.contactId)?.name||fac.name,
        companyName:bootstrap.contacts.find(c=>c.id===fac.contactId)?.companyName||fac.name,
        hasReminder:true,
      });
      setFollowupDates(current=>({...current,[part.id]:''}));
      setNotice({type:'ok',text:'پیگیری قطعه در کارتابل فعالیت‌ها ثبت شد.'});
      await onRefresh();
    }catch(error:any){setNotice({type:'err',text:error?.message||'ثبت پیگیری انجام نشد.'});}
    finally{setSavingFollowupId(null);}
  };

  const handleQuickInquiryForPart = async (fac: any, machine: any, part: any) => {
    setQuotingPartId(part.id);
    try {
      const contact = bootstrap.contacts.find((c) => c.id === fac.contactId);
      const catalogMatch = part.sku
        ? (bootstrap.priceListItems || []).find(ci => ci.sku.toLowerCase() === part.sku!.toLowerCase())
        : undefined;
      if(!catalogMatch){
        setNotice({type:'err',text:'برای این قطعه SKU دقیق و قابل تطبیق در کاتالوگ پیدا نشد؛ استعلام بدون شناسهٔ معتبر ساخته نشد.'});
        return;
      }
      const rawGradePrice=contact?.priceListId?catalogMatch.prices?.[contact.priceListId]:undefined;
      const gradePrice=Number(rawGradePrice);
      if(!contact?.priceListId||rawGradePrice===undefined||rawGradePrice===null||!Number.isFinite(gradePrice)||gradePrice<=0){
        setNotice({type:'err',text:'قیمت معتبر برای لیست قیمت اختصاص‌یافتهٔ این مشتری موجود نیست؛ از قیمت پایه یا گرید دیگر حدس زده نشد.'});
        return;
      }
      await crmApi.createInquiry({
        channel: 'forza',
        contactId: fac.contactId,
        customerName: contact?.name || fac.name,
        companyName: contact?.companyName || fac.name,
        phone: contact?.mobile || contact?.phone || '',
        priority: part.isCriticalOrRare ? 'urgent' : 'high',
        notes: `استعلام دوره‌ای قطعه مصرفی (${part.replacementIntervalDays || 90} روزه) — کارخانه: ${fac.name} | خط: ${machine.productionLineName} | دستگاه: ${machine.machineName}`,
        items: [
          {
            sku: catalogMatch.sku,
            title: `${part.partName} (${machine.machineName})`,
            quantity: part.quantityPerUnit || 1,
            unit: catalogMatch?.unit || 'عدد',
            unitPrice: gradePrice,
            technicalSpecs: part.technicalSpecs || '',
          },
        ],
      });
      setNotice({
        type: 'ok',
        text: `استعلام تامین قطعه «${part.partName}» برای کارخانه «${fac.name}» در صندوق استعلام‌ها ثبت شد.`,
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت استعلام قطعه' });
    } finally {
      setQuotingPartId(null);
    }
  };

  return (
    <div className={embeddedContactId ? 'space-y-4' : 'p-4 sm:p-6 space-y-4 max-w-[1600px] mx-auto'} dir="rtl">
      {!embeddedContactId && (
        <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-bold text-crm-g900 flex items-center gap-2">
              <Factory className="w-5 h-5 text-crm-brand-hover" />
              <span>فروش صنعتی، شناسنامه کارخانه و زیرساخت FORZA</span>
            </h1>
            <p className="text-xs text-crm-g500 mt-0.5">
              ثبت کارخانه، خطوط تولید، دستگاه‌ها، تسمه‌ها و قطعات مصرفی با دوره تعویض و سوابق تشخیصی FORZA
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedContactId}
              onChange={(e) => setSelectedContactId(e.target.value)}
              className="px-3 py-2 text-xs border border-crm-g300 rounded-lg bg-white min-w-[220px]"
            >
              <option value="">همه مشتریان</option>
              {bootstrap.contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.companyName ? `(${c.companyName})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between border ${
            notice.type === 'ok'
              ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
              : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            بستن
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setShowFactoryModal(true)}
          className="px-3 py-1.5 bg-[#E56B1E] hover:bg-[#CC5C15] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>ثبت کارخانه / خط تولید</span>
        </button>
        <button
          type="button"
          onClick={() => setShowForzaModal(true)}
          className="px-3 py-1.5 bg-[#2E2F33] hover:bg-[#2E2F33] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>ثبت سابقه فنی FORZA</span>
        </button>
      </div>

      {/* Factories & Machines */}
      <div className="space-y-3">
        {factories.length === 0 ? (
          <div className="bg-white border border-crm-g200 rounded-xl p-8 text-center text-xs text-crm-g400">
            هنوز شناسنامه کارخانه‌ای برای این مشتری ثبت نشده است.
          </div>
        ) : (
          factories.map((fac: any) => (
            <div key={fac.id} className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-crm-g50 border-b border-crm-g200 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-crm-g900 flex items-center gap-2">
                    <Factory className="w-4 h-4 text-crm-brand-hover" />
                    <span>{fac.name}</span>
                  </div>
                  <div className="text-[11px] text-crm-g500">
                    صنعت: {fac.industryType || '—'} | شهر/شعبه: {fac.branchOrCity || '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMachineFactoryId(fac.id)}
                  className="px-2.5 py-1.5 bg-white border border-crm-g300 hover:bg-crm-g100 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Cog className="w-3.5 h-3.5" />
                  <span>افزودن دستگاه</span>
                </button>
              </div>
              <div className="p-4 space-y-3">
                {(fac.machines || []).length === 0 ? (
                  <div className="text-xs text-crm-g400">دستگاهی ثبت نشده است.</div>
                ) : (
                  (fac.machines || []).map((m: any) => (
                    <div
                      key={m.id}
                      className="border border-crm-g200 rounded-lg p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-crm-g800">{m.machineName}</span>
                          <span className="text-crm-g500 mr-2">
                            (خط: {m.productionLineName} {m.model ? `— مدل ${m.model}` : ''})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPartTarget({ factoryId: fac.id, machineId: m.id })}
                          className="px-2 py-1 bg-crm-brand-soft text-crm-brand-hover border border-crm-brand-line rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Wrench className="w-3 h-3" />
                          <span>ثبت قطعه / تسمه</span>
                        </button>
                      </div>
                      {(m.parts || []).length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                          {(m.parts || []).map((pt: any) => (
                            <div
                              key={pt.id}
                              className="p-2.5 rounded bg-crm-g50 border border-crm-g200 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-semibold text-crm-g800">
                                  {pt.partName}{' '}
                                  {pt.isCriticalOrRare && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-crm-danger-soft text-crm-danger border border-crm-danger-soft mr-1">
                                      حیاتی / نایاب
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-crm-g500">{pt.technicalSpecs}</div>
                                <div className="text-[10px] text-crm-warning font-semibold mt-0.5">
                                  دوره تعویض اعلام‌شده: هر {toPersianDigits(pt.replacementIntervalDays)} روز
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <label className="text-[10px] text-crm-g600" htmlFor={`part-followup-${pt.id}`}>موعد پیگیری</label>
                                  <input id={`part-followup-${pt.id}`} type="date" dir="ltr"
                                    value={followupDates[pt.id]||''}
                                    onChange={e=>setFollowupDates(current=>({...current,[pt.id]:e.target.value}))}
                                    className="min-w-0 rounded-md border border-crm-g300 bg-white px-2 py-1 text-[11px]"/>
                                  <button type="button" disabled={!followupDates[pt.id]||savingFollowupId===pt.id}
                                    onClick={()=>void handleCreatePartFollowup(fac,m,pt)}
                                    className="rounded-md border border-crm-g300 bg-white px-2 py-1 text-[10px] font-semibold disabled:opacity-50">
                                    {savingFollowupId===pt.id?'در حال ثبت…':'ثبت پیگیری'}
                                  </button>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={quotingPartId === pt.id}
                                onClick={() => void handleQuickInquiryForPart(fac, m, pt)}
                                className="px-2.5 py-1.5 bg-[#E56B1E] hover:bg-[#CC5C15] text-white rounded text-[11px] font-bold shrink-0 cursor-pointer"
                              >
                                {quotingPartId === pt.id ? 'در حال ثبت...' : 'ثبت فوری استعلام قطعه'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* FORZA Diagnostic Records */}
      <div className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-crm-g50 border-b border-crm-g200 text-xs font-bold text-crm-g800 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-crm-brand-hover" />
          <span>سوابق فنی و تشخیصی FORZA ({toPersianDigits(forzaRecords.length)})</span>
        </div>
        <div className="divide-y divide-crm-g100 text-xs">
          {forzaRecords.length === 0 ? (
            <div className="p-6 text-center text-crm-g400">سابقه فنی FORZA ثبت نشده است.</div>
          ) : (
            forzaRecords.map((rec: any) => (
              <div key={rec.id} className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-crm-g800">
                    {rec.eventType} {rec.detectedCode ? `— کد: ${rec.detectedCode}` : ''}
                  </div>
                  <div className="text-crm-g600 mt-0.5">{rec.summary}</div>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded bg-crm-g100 text-crm-g600">
                  {rec.sourceSystem}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Modals */}
      {showFactoryModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت کارخانه جدید</span>
              <button type="button" onClick={() => setShowFactoryModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFactory} className="p-4 space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="نام کارخانه / واحد تولیدی *"
                value={facName}
                onChange={(e) => setFacName(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <input
                type="text"
                placeholder="شهر / شهرک صنعتی"
                value={facCity}
                onChange={(e) => setFacCity(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <input
                type="text"
                placeholder="نوع صنعت"
                value={facIndustry}
                onChange={(e) => setFacIndustry(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowFactoryModal(false)} className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer">
                  انصراف
                </button>
                <button type="submit" className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer">
                  ثبت
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {machineFactoryId && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">افزودن دستگاه و خط تولید</span>
              <button type="button" onClick={() => setMachineFactoryId(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddMachine} className="p-4 space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="نام خط تولید (مثال: خط پرس شماره ۲) *"
                value={lineName}
                onChange={(e) => setLineName(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <input
                type="text"
                required
                placeholder="نام دستگاه *"
                value={machineName}
                onChange={(e) => setMachineName(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <input
                type="text"
                placeholder="مدل / سازنده"
                value={machineModel}
                onChange={(e) => setMachineModel(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setMachineFactoryId(null)} className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer">
                  انصراف
                </button>
                <button type="submit" className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer">
                  افزودن
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {partTarget && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت قطعه مصرفی دستگاه</span>
              <button type="button" onClick={() => setPartTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddPart} className="p-4 space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="نام قطعه (مثال: تسمه تایمینگ HTD 8M-1600) *"
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={partType}
                  onChange={(e) => setPartType(e.target.value as any)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="belt">تسمه</option>
                  <option value="pulley">پولی</option>
                  <option value="bearing">بلبرینگ</option>
                  <option value="seal">کاسه‌نمد / آب‌بند</option>
                  <option value="chain">زنجیر</option>
                  <option value="other">سایر</option>
                </select>
                <input
                  type="number"
                  min={1}
                  placeholder="دوره تعویض (روز)"
                  value={partInterval}
                  onChange={(e) => setPartInterval(Number(e.target.value))}
                  className="px-3 py-2 border border-crm-g300 rounded-lg tabular-nums"
                />
              </div>
              <input
                type="text"
                placeholder="مشخصات فنی / برندهای مجاز"
                value={partSpecs}
                onChange={(e) => setPartSpecs(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={partCritical}
                  onChange={(e) => setPartCritical(e.target.checked)}
                />
                <span>قطعه حیاتی یا کمیاب (اولویت تأمین بالا)</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPartTarget(null)} className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer">
                  انصراف
                </button>
                <button type="submit" className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer">
                  ثبت قطعه
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showForzaModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت سابقه فنی FORZA</span>
              <button type="button" onClick={() => setShowForzaModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddForza} className="p-4 space-y-3 text-xs">
              <select
                value={forzaType}
                onChange={(e) => setForzaType(e.target.value as any)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="belt_marking_ocr">خوانش مارکینگ تسمه</option>
                <option value="image_identification">تشخیص تصویری قطعه</option>
                <option value="cross_reference">معادل‌یابی فنی</option>
                <option value="engineering_selection">انتخاب مهندسی</option>
                <option value="failure_analysis">تحلیل خرابی</option>
              </select>
              <input
                type="text"
                placeholder="کد فنی / مارکینگ شناسایی‌شده"
                value={forzaCode}
                onChange={(e) => setForzaCode(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg font-mono"
              />
              <textarea
                rows={3}
                required
                placeholder="شرح تشخیص فنی و کدهای پیشنهادی *"
                value={forzaSummary}
                onChange={(e) => setForzaSummary(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForzaModal(false)} className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer">
                  انصراف
                </button>
                <button type="submit" className="px-4 py-2 bg-[#2E2F33] text-white font-bold rounded-lg cursor-pointer">
                  ثبت سابقه
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
