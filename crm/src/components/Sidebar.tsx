import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { LayoutDashboard, Inbox, Users, ShoppingCart, FileText, Warehouse, BarChart2, Settings, ChevronDown, PanelRightClose, PanelRightOpen, MoreHorizontal, X, FolderOpen, CreditCard, MessageSquare, Truck, Package, Activity, type LucideIcon } from 'lucide-react';
import { toPersianDigits } from '../utils/persian';
import { type EffectiveAuthInfo } from '../types';
import { visibleWorkspaceGroups, workspaceGroupFor, mobileWorkspaceRoutes, type WorkspaceRoute } from '../navigation';

interface SidebarProps {
  isExpanded: boolean;
  onToggleExpand: () => void;
  activeItem: string;
  onSelectItem: (item: string) => void;
  effectiveAuth?: EffectiveAuthInfo;
  warningDealsCount?: number;
  proformasBadgeCount?: number;
  sepidarQueueBadgeCount?: number;
  inquiriesBadgeCount?: number;
  approvalsBadgeCount?: number;
}
const groupIcons: Record<string, LucideIcon> = { daily: LayoutDashboard, sales: Inbox, documents: FileText, customers: Users, logistics: Warehouse, management: BarChart2, settings: Settings, finance: CreditCard, communications: MessageSquare };
const primaryMeta:Record<string,{label:string;icon:LucideIcon}> = {
 workspace:{label:'میزکار',icon:LayoutDashboard},inquiries:{label:'فروش',icon:Inbox},contacts:{label:'مشتریان',icon:Users},orders:{label:'سفارش',icon:ShoppingCart},
 'warehouse-ops':{label:'انبار',icon:Warehouse},'orders-shipping':{label:'ارسال',icon:Truck},finance:{label:'مالی',icon:CreditCard},
 'orders-supply':{label:'تأمین',icon:Package},activities:{label:'پیگیری',icon:Activity},'analytics-dashboard':{label:'گزارش',icon:BarChart2},
 'settings-system':{label:'تنظیمات',icon:Settings},staff:{label:'کارکنان',icon:Users}
};
export default function Sidebar(props: SidebarProps) {
  const { isExpanded, onToggleExpand, activeItem, onSelectItem, effectiveAuth } = props;
  const groups = visibleWorkspaceGroups(effectiveAuth);
  
  const activeGroup = workspaceGroupFor(activeItem)?.id;
  const [openGroups, setOpenGroups] = useState<string[]>(() => [activeGroup || 'daily']);
  const previousActiveGroup = useRef(activeGroup);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Do not let the initial active-route effect overwrite a user's group click.
  // Route changes still reveal their owning group; manual expansion remains stable.
  useEffect(() => {
    if (activeGroup && activeGroup !== previousActiveGroup.current) {
      previousActiveGroup.current = activeGroup;
      setOpenGroups(current => current.includes(activeGroup) ? current : [...current, activeGroup]);
    }
  }, [activeGroup]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => { if (desktop.matches) setSheetOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  function choose(id: string) {
    const group = workspaceGroupFor(id)?.id;
    if (group) setOpenGroups([group]);
    onSelectItem(id);
    setSheetOpen(false);
  }
  function badge(id: string) {
    return ({
      inquiries: props.inquiriesBadgeCount,
      proformas: props.proformasBadgeCount,
      'sepidar-proforma-queue': props.sepidarQueueBadgeCount,
      deals: props.warningDealsCount,
      finance: props.approvalsBadgeCount,
    } as Record<string, number | undefined>)[id] || 0;
  }
  function routeButton(route: WorkspaceRoute, mobile = false) {
    const selected = activeItem === route.id || (route.id==='settings-system'&&activeItem.startsWith('settings-')&&!groups.some(g=>g.routes.some(r=>r.id===activeItem)));
    const count = badge(route.id);
    return <li key={route.id}>
      <button type="button" onClick={() => choose(route.id)} aria-label={route.label} aria-current={selected ? 'page' : undefined}
        className={`crm-nav-route ${mobile ? 'crm-nav-route-light' : ''}`}
        data-current={selected ? 'true' : undefined}>
        <span className="min-w-0 flex-1">{route.label}</span>
        {count > 0 && <span className="crm-nav-count">{toPersianDigits(count)}</span>}
        {selected && <span className="crm-nav-dot" aria-hidden="true" />}
      </button>
    </li>;
  }
  const mobilePrimary = mobileWorkspaceRoutes(effectiveAuth).map(id=>({id,...primaryMeta[id]}));
  const primaryActive = (id: string) => id === activeItem || (id === 'inquiries' && activeItem.startsWith('inquiries-')) || (id==='finance'&&activeItem.startsWith('finance-')) || (id==='settings-system'&&activeItem.startsWith('settings-'));
  const moreActive = !mobilePrimary.some(item => primaryActive(item.id));

  return <>
    <aside className={`crm-nav-rail hidden md:flex fixed top-0 right-0 h-full z-40 flex-col ${isExpanded ? 'w-[244px]' : 'w-[76px]'}`} aria-label="منوی اصلی CRM">
      <div className={`crm-nav-brand ${isExpanded ? '' : 'justify-center'}`}>
        <div className="crm-nav-logo" aria-hidden="true">ص</div>
        {isExpanded && <div className="min-w-0"><div className="text-[17px] font-extrabold leading-tight">صنعت‌پیش</div><div className="text-[11px] text-crm-ink-muted mt-0.5">مدیریت ارتباط با مشتری</div></div>}
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="بخش‌ها">
        <ul className="space-y-2">
          {groups.map(group => {
            const Icon = groupIcons[group.id] || FolderOpen;
            const open = openGroups.includes(group.id);
            const selected = activeGroup === group.id;
            return <li key={group.id}>
              <button type="button" className={`crm-nav-group ${isExpanded ? '' : 'justify-center'}`}
                data-current={selected ? 'true' : undefined}
                title={group.label} aria-label={group.label} aria-expanded={isExpanded && open}
                onClick={() => {
                  if (!isExpanded) { setOpenGroups([group.id]); onToggleExpand(); }
                  else setOpenGroups(current => current.includes(group.id) ? [] : [group.id]);
                }}>
                <Icon size={19} strokeWidth={1.8} className="shrink-0" />
                {isExpanded && <><span className="flex-1">{group.label}</span><ChevronDown size={15} className={open ? 'rotate-180' : ''} /></>}
              </button>
              {isExpanded && open && <ul className="crm-nav-children">{group.routes.map(route => routeButton(route))}</ul>}
            </li>;
          })}
        </ul>
      </nav>
      <div className="p-3 border-t border-crm-line">
        <button type="button" className={`crm-nav-group ${isExpanded ? '' : 'justify-center'}`} onClick={onToggleExpand} aria-label={isExpanded ? 'جمع کردن منو' : 'باز کردن منو'} aria-expanded={isExpanded}>
          {isExpanded ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
          {isExpanded && <span>جمع کردن منو</span>}
        </button>
      </div>
    </aside>
    <Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
      <nav className="crm-mobile-nav md:hidden fixed bottom-0 inset-x-0 z-40" aria-label="ناوبری اصلی">
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${mobilePrimary.length + 1}, minmax(0, 1fr))` }}>
          {mobilePrimary.map(item => <li key={item.id}><button type="button" onClick={() => choose(item.id)} aria-current={primaryActive(item.id) ? 'page' : undefined} className="crm-mobile-nav-item" data-current={primaryActive(item.id) ? 'true' : undefined}>
            <span className="relative"><item.icon size={21} strokeWidth={1.8} />{item.id === 'inquiries' && badge('inquiries') > 0 && <i className="crm-mobile-dot" />}</span><span>{item.label}</span>
          </button></li>)}
          <li><Dialog.Trigger asChild><button type="button" className="crm-mobile-nav-item" data-current={moreActive ? 'true' : undefined}><MoreHorizontal size={21} /><span>بیشتر</span></button></Dialog.Trigger></li>
        </ul>
      </nav>
      <Dialog.Portal>
        <Dialog.Overlay className="md:hidden fixed inset-0 z-50 bg-[#35373a]/65" />
        <Dialog.Content dir="rtl" className="md:hidden fixed bottom-0 inset-x-0 z-[51] bg-crm-surface max-h-[85dvh] rounded-t-3xl flex flex-col outline-none" aria-describedby={undefined}>
          <div className="flex items-center justify-between px-5 py-4 border-b border-crm-line">
            <Dialog.Title className="text-lg font-extrabold text-crm-ink-strong">همه بخش‌ها</Dialog.Title>
            <Dialog.Close aria-label="بستن منو" className="h-10 w-10 flex items-center justify-center rounded-xl bg-crm-canvas"><X size={20} /></Dialog.Close>
          </div>
          <nav className="overflow-y-auto px-4 py-3 pb-[max(20px,env(safe-area-inset-bottom))]" aria-label="همه بخش‌های CRM">
            {groups.map(group => <section key={group.id} className="pb-3 mb-3 border-b border-crm-line last:border-none">
              <h2 className="px-3 py-2 text-xs font-bold text-crm-ink-muted">{group.label}</h2>
              <ul className="space-y-1">{group.routes.map(route => routeButton(route, true))}</ul>
            </section>)}
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}
