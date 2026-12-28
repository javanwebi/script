import { SepidarResourcesPreviewPanel } from './SepidarResourcesPreviewPanel';
import SepidyarV1SyncPanel from './SepidyarV1SyncPanel';

export default function SepidarConnectionView() {
  return <main className="min-h-full bg-slate-50 p-3 sm:p-5 lg:p-7" dir="rtl">
    <SepidarResourcesPreviewPanel kinds={['customers','products','prices','warehouses','stock','proformas','invoices']} central />
    <SepidyarV1SyncPanel />
  </main>;
}
