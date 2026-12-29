/** Verified read-only resource selection shared by the connection form and its regression tests. */
export const resourceLabels={
 customers:'مشتریان',products:'کالاها',stockSummary:'خلاصه موجودی',warehouses:'انبارها',
 partyPhones:'شماره تماس‌ها',partyAddresses:'آدرس‌ها',itemStocks:'ارتباط کالا و انبار',
 units:'واحدها',saleTypes:'انواع فروش',locations:'مناطق جغرافیایی',currencies:'ارزها',
 quotations:'پیش‌فاکتورها',invoices:'فاکتورها',returnedInvoices:'برگشت فاکتورها'
} as const;
export type Resource=keyof typeof resourceLabels;
export const availableResources=Object.keys(resourceLabels) as Resource[];
const documentDependencies:readonly Resource[]=['customers','products','warehouses','units','saleTypes','currencies'];
const dependencies:Partial<Record<Resource,readonly Resource[]>>={
 stockSummary:['products','warehouses'],itemStocks:['products','warehouses'],
 partyPhones:['customers'],partyAddresses:['customers'],
 quotations:documentDependencies,invoices:documentDependencies,returnedInvoices:documentDependencies
};
export function toggleResource(selected:Resource[],resource:Resource):Resource[]{
 if(selected.includes(resource)){
  return selected.filter(item=>item!==resource&&!dependencies[item]?.includes(resource));
 }
 return Array.from(new Set<Resource>([...selected,...(dependencies[resource]??[]),resource]));
}
