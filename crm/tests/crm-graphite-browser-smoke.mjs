// Browser smoke against the exact compiled CRM. All API data is synthetic;
// never connect this test to a production CRM or its database.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';

const root=resolve('crm/dist');
const out=resolve(process.env.RUNNER_TEMP||'/tmp','crm-graphite-qa');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const target=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!target.startsWith(root+sep)){res.writeHead(403).end();return;}
    const body=await readFile(target);
    res.writeHead(200,{'Content-Type':mime[extname(target)]||'application/octet-stream'});res.end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const now='2026-12-31T10:00:00Z';
const user={id:'test-user',fullName:'کارشناس نمونه',username:'test-only',roleIds:[],isActive:true};
const effective={isSuperAdmin:true,roleNames:['کارشناس فروش'],roleCodes:['sales_manager'],permissions:{},dataScope:'all',commercialLimits:{canViewFinancials:true}};
const bootstrap={meta:{schemaVersion:'test',storageEngine:'fixture',supabaseCompatible:false,updatedAt:now},pipelines:[],deals:[],proformas:[],finalInvoices:[],contacts:[{id:'test-customer',name:'مشتری نمونه'}],customerEvents:[],apiAuditLogs:[],settingsLists:{salesReps:[],crmUsers:[],activityTypes:[]},priceLists:[],priceListItems:[],sellerProfile:{name:'صنعت‌پیش'},sanatpishConfig:{},syncState:{},systemSettings:{},smsMessages:[],staffUsers:[user],roles:[],approvalRequests:[],pinnedRecords:[],dailyTasks:[],activities:[],orders:[],payments:[],shipments:[],inquiries:[{id:'test-inq',code:'WEB-123',customerName:'مشتری نمونه',contactId:'test-customer',channel:'website_sanatpish',status:'new',assignedExpert:'کارشناس نمونه',items:[],createdAt:now,updatedAt:now}],notifications:[]};
// Fully shaped, inert integration configuration for the configured-route smoke.
Object.assign(bootstrap,{
  accountingConfig:{providerName:'سپیدار',baseUrl:'',authType:'bearer',authHeaderName:'Authorization',
    endpoints:{pullPricesPath:'',pullCustomerBalancePath:'',pushCustomerPath:'',pushInvoicePath:''},
    fieldMapping:{skuField:'',titleField:'',unitField:'',stockField:'',basePriceField:'',gradeAField:'',gradeBField:'',gradeCField:'',gradeDField:'',gradeEField:''},
    autoSyncEnabled:false,syncIntervalMinutes:60,incomingWebhookSecret:''},
  accountingLogs:[],
  websiteIntegration:{siteName:'صنعت‌پیش',siteUrl:'https://fixture.invalid',framework:'React',webhookUrl:'',subscribedEvents:[],apiKeys:[],webhookLogs:[]},
  sanatpishConfig:{baseUrl:'https://fixture.invalid',clientId:'',connectedScopes:[]},
  syncState:{isPaused:true,consecutiveFailures:0,intervalSeconds:60,stats:{totalPolls:0,newInquiriesImported:0,newCustomersImported:0,conflictsRecovered:0}}
});
const origin={inquiryId:'test-inq',inquiryCode:'WEB-123',channelGroup:'website'};
const stats={needsReview:16,readyToSend:5,unmatched:1,revisionRequested:2};
const document={external_id:'1001',resource:'quotations',customer_name:'مشتری نمونه',document_number:'1001',document_date:now,items:[{external_id:'line-1',item_title:'تسمه صنعتی نمونه',quantity:2,unit_title:'عدد'}],origin};
const quote={external_document_id:'1001',document_number:'1001',document_date:now,customer_name:'مشتری نمونه',contact_id:'test-customer',identity_verified:true,status:'ready_to_send',stock:{status:'reserved',expiresAt:'2099-01-01T00:00:00Z',items:[]},item_count:1,net_price:2500000,item_net_total:'2500000',amount_valid:true,amount_integrity_issue:null,customer_grade_valid:true,currency_title:'ریال',origin};
let quoteStatus='ready_to_send';const queueActions=[];const queueSearches=[];const receiptCalls=[];const receiptRows=[];
const browser=await chromium.launch({headless:true});
try {
  for(const [label,viewport] of [['desktop',{width:1440,height:960}],['mobile',{width:412,height:915}]]) {
    quoteStatus='ready_to_send';queueActions.length=0;queueSearches.length=0;receiptCalls.length=0;receiptRows.length=0;
    const context=await browser.newContext({viewport,deviceScaleFactor:1,colorScheme:label==='mobile'?'dark':'light'});
    const page=await context.newPage();
    const errors=[];const queueRequests=[];let omitIntegrationConfig=false;let documentRequests=0;
    page.on('request',request=>{if(request.resourceType()==='document')documentRequests++;});
    page.on('pageerror',e=>{errors.push(e.message);console.error('CRM browser error:',e.stack||e.message);});
    await page.route('**/api/**',async route=>{
      const u=new URL(route.request().url()), path=u.pathname;
      let data={ok:true,data:[]};
      if(path==='/api/crm/auth/status')data={ok:true,requiresSetup:false,companyName:'صنعت‌پیش',authMode:'supabase'};
      else if(path==='/api/crm/auth/me')data={ok:true,user,effective,expiresAt:'2099-01-01T00:00:00Z'};
      else if(path==='/api/crm/bootstrap'){
        const payload=omitIntegrationConfig?Object.fromEntries(Object.entries(bootstrap).filter(([key])=>key!=='accountingConfig')):bootstrap;
        data={ok:true,data:payload,hashes:Object.fromEntries(Object.keys(payload).map(key=>[key,'fixture-'+key]))};
      }
      else if(path==='/api/crm/bootstrap/version')data={ok:true,version:now,changed:false};
      else if(path==='/api/crm/insights')data={ok:true,data:{dataSufficiency:'insufficient',insufficientDataMessage:'اطلاعات نمونه',salesSummary:{confirmedOrdersCount:0}}};
      else if(path==='/api/crm/sepidar/proforma-queue'){
        queueRequests.push(u.searchParams.get('status')||'');
        queueSearches.push(u.searchParams.get('q')||'');
        data={ok:true,configured:true,data:[{...quote,status:quoteStatus}],total:1,page:1,pageSize:50,stats};
      }else if(path==='/api/crm/sepidar/proforma-queue/1001/ready'&&route.request().method()==='POST'){
        queueActions.push('ready');quoteStatus='ready_to_send';data={ok:true,data:{status:quoteStatus}};
      }else if(path==='/api/crm/sepidar/proforma-queue/1001/send'&&route.request().method()==='POST'){
        queueActions.push('send');quoteStatus='sent';data={ok:true,data:{status:quoteStatus}};
      }else if(path==='/api/crm/inventory/official-stock'){
        data={ok:true,data:{configured:true,fresh:true,readAt:now,rows:[{id:'[1,2,3,"","عدد"]',itemRef:'1',code:'SKU-READ',title:'تسمه صنعتی',warehouse:'انبار اصلی',fiscalYear:'1405',tracingRef:'',unit:'عدد',physical:'10',reserved:'0',remaining:'10',status:'verified'}],total:1,page:1,pageSize:50}};
      }else if(path==='/api/crm/inventory/official-commitments'){
        data={ok:true,data:[]};
      }else if(path==='/api/crm/inventory/sepidar-products'){
        data={ok:true,data:{items:[{item_ref:'100',code:'SKU-100',title:'تسمه صنعتی آزمون',unit_title:'متر'}],generation:'fixture-g1',readAt:now}};
      }else if(path==='/api/crm/inventory/receipts'&&route.request().method()==='POST'){
        const body=JSON.parse(route.request().postData()||'{}');
        receiptCalls.push(body);
        receiptRows.unshift({id:'receipt-fixture-1',...body,status:'received'});
        data={ok:true,data:receiptRows[0]};
      }else if(path==='/api/crm/inventory/receipts'){
        data={ok:true,data:receiptRows};
      }else if(path==='/api/crm/inventory/reservable-orders'){
        data={ok:true,data:[{id:'order-1',orderNumber:'ORD-001',customerName:'مشتری نمونه',status:'confirmed',items:[{sku:'SKU-READ',title:'تسمه صنعتی',quantity:2,suppliedQuantity:0}]}]};
      }else if(path==='/api/crm/contacts/test-customer/sepidyar-documents'){
        data={ok:true,data:{status:'ok',records:[document],total:1,page:1,pageSize:1,hasMore:false}};
      }else if(path.startsWith('/api/crm/modules/')){
        const channel=u.searchParams.get('channelGroup');
        data={ok:true,version:now,data:[],page:1,pageSize:1,total:channel==='website'?12:channel==='direct'?8:3,totalPages:1};
      }
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    });
    try {
    await page.goto(base+'/',{waitUntil:'domcontentloaded'});
    await page.locator('.crm-daily-inbox').waitFor({timeout:30000});
    await page.waitForFunction(()=>document.querySelectorAll('.crm-inbox-row-count').length>=7&&Array.from(document.querySelectorAll('.crm-inbox-row-count')).every(e=>e.textContent.trim()!=='…'));
    // The owner's light-only UI must remain white even with a dark OS preference.
    const white='rgb(255, 255, 255)';
    async function assertWhiteSurface(selector) {
      const surface=page.locator(selector).first();
      await surface.waitFor({state:'attached'});
      assert.equal(await surface.evaluate(el=>getComputedStyle(el).backgroundColor),white,label+' '+selector+' white background');
    }
    for(const selector of ['body','.crm-app-shell','.crm-inbox-panel','.crm-topbar','.crm-nav-rail','.crm-mobile-nav']) {
      // The alternate navigation may not be mounted at this breakpoint.
      if(selector==='.crm-nav-rail'||selector==='.crm-mobile-nav'){
        if(await page.locator(selector).count()===0)continue;
      }
      await assertWhiteSurface(selector);
    }
    assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).colorScheme),'light');
    assert.equal(await page.locator('.crm-app-shell').evaluate(el=>getComputedStyle(el).color),'rgb(36, 38, 41)');
    assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--crm-brand').trim().toUpperCase()),'#E56B1E');
    await page.screenshot({path:resolve(out,label+'-workspace.png')});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),'workspace must fit viewport');
    await page.locator('.crm-inbox-row').filter({hasText:'ارسال به پنل مشتری'}).click();
    await page.locator('.crm-document-queue-row').first().waitFor({timeout:20000});
    await assertWhiteSurface('.crm-document-queue');
    await assertWhiteSurface('.crm-queue-metrics');
    assert.ok(queueRequests.includes('ready_to_send'),'today queue link must use exact ready filter');
    await page.getByText('درخواست سایت · WEB-123',{exact:true}).first().waitFor();
    await page.getByRole('button',{name:'مشاهده ریز اقلام سند'}).click();
    await page.getByText('تسمه صنعتی نمونه',{exact:true}).waitFor();
    // Exercise the real queue controls and mutation wiring against an isolated API fixture.
    quoteStatus='needs_review';
    await page.locator('.crm-filter-chips').getByRole('button',{name:'نیازمند بررسی',exact:true}).click();
    await page.getByRole('button',{name:'بررسی و آماده‌سازی ارسال'}).waitFor({timeout:10000});
    await page.getByRole('button',{name:'بررسی و آماده‌سازی ارسال'}).click();
    await page.locator('.crm-document-queue-row').getByRole('button',{name:'ارسال به پنل مشتری'}).waitFor({timeout:10000});
    await page.locator('.crm-document-queue-row').getByRole('button',{name:'ارسال به پنل مشتری'}).click();
    await page.getByRole('button',{name:'تأیید و انتشار'}).click();
    await page.waitForFunction(()=>document.querySelector('.crm-document-queue-row')?.textContent?.includes('ارسال‌شده به پنل'),{timeout:10000});
    assert.deepEqual(queueActions,['ready','send'],label+' queue actions must call each mutation exactly once');
    const search=page.locator('.crm-workspace-v2 input[type="search"]').first();
    await search.fill('WEB-123');
    await page.waitForTimeout(450);
    assert.ok(queueSearches.includes('WEB-123'),label+' tracking search must reach the filtered API request');
    assert.equal(documentRequests,1,label+' workflow must not reload the browser document');
    if(label==='mobile'){
      const layout=await page.locator('.crm-queue-metrics .crm-queue-kpi').evaluateAll(rows=>rows.map(el=>({x:el.offsetLeft,y:el.offsetTop,width:el.getBoundingClientRect().width})));
      assert.equal(layout.length,4);
      assert.equal(layout[0].y,layout[1].y);
      assert.equal(layout[2].y,layout[3].y);
      assert.notEqual(layout[0].y,layout[2].y);
      assert.ok(layout.every(row=>Math.abs(row.width-layout[0].width)<2),'mobile queue metrics must be equal-sized');
    }
    await page.screenshot({path:resolve(out,label+'-queue.png')});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),'queue must fit viewport');
    assert.ok(page.url().endsWith('#crm/sepidar-proforma-queue'));
    await page.goBack();
    await page.locator('.crm-daily-inbox').waitFor({timeout:20000});
    await page.goForward();
    await page.locator('.crm-document-queue-row').first().waitFor({timeout:20000});
    // Route sweep: every workspace destination and legacy alias must render
    // its intended page, without the generic unavailable-route fallback or viewport overflow.
    const routeCases=[["workspace","میزکار امروز"],["activities","فعالیت‌ها و پیگیری"],["inquiries-online","درخواست‌های سایت"],["inquiries-direct","فروش حضوری و تلفنی"],["inquiries-other","سایر درخواست‌ها"],["inquiries","نمای همه درخواست‌ها"],["deals","کاریز معاملات"],["cards","کارت‌های پیگیری"],["sepidar-proforma-queue","کارتابل پیش‌فاکتور سپیدار"],["documents-center","آرشیو اسناد رسمی"],["proformas","پیش‌فاکتورهای داخلی CRM"],["orders","سفارش‌ها"],["contacts","کارپوشه مشتریان"],["industrial","پرونده صنعتی و FORZA"],["price-lists","کالا و لیست قیمت A–E"],["warehouse-ops","انبار، مغایرت و قرنطینه"],["orders-supply","انبار، مغایرت و قرنطینه"],["warehouse-exit","کنترل خروج انبار"],["orders-shipping","ارسال و مرسوله‌ها"],["orders-returns","مرجوعی مشتری و خدمات پس از فروش"],["finance","بررسی پرداخت‌ها"],["finance-cheques","چک‌ها و اقساط"],["finance-credit","کنترل اعتبار"],["finance-ledger","کارتکس مالی مشتری"],["analytics-dashboard","شاخص‌های عملکرد"],["analytics-reports","گزارش‌های فروش"],["analytics-goals","اهداف و پورسانت"],["sms","پیامک‌ها"],["automation","اتوماسیون فروش"],["settings-system","تنظیمات سازمان"],["settings-import","ورود و تطبیق اطلاعات"],["settings-export","خروجی اطلاعات"],["settings-sms","تنظیمات پیامک"],["settings-contacts","تنظیمات مشتریان"],["settings-lostReasons","دلایل شکست"],["settings-leadSources","شیوه آشنایی"],["staff","کارکنان و دسترسی‌ها"],["integrations","اتصالات سایت و حسابداری"],["sepidar","اتصال سپیدیار"],["settings-ticketing","تیکتینگ"],["settings-automation","تنظیم اتوماسیون"],["settings-reservation","رزرواسیون"],["settings-fields","فیلدهای فرم"],["settings-formBuilder","فرم‌ساز"],["settings-activities","انواع فعالیت"],["settings-surveys","نظرسنجی"],["settings-products","تنظیم کالا"],["settings-notes","یادداشت‌ها"],["settings-payment","تنظیمات پرداخت"],["settings-auditLogs","سوابق تغییرات"],["settings-users","کارکنان و دسترسی‌ها"],["settings-integrations","اتصالات سایت و حسابداری"]];
    for (const [route,title] of routeCases) {
      await page.evaluate((id)=>{window.location.hash='#crm/'+id;},route);
      await page.waitForFunction((expected)=>document.querySelector('.crm-topbar-title .font-extrabold')?.textContent?.trim()===expected,title,{timeout:12000});
      assert.equal(await page.getByText(/این مسیر در دسترس نیست/).count(),0,route+' must not render the unavailable-route fallback');
      await assertWhiteSurface('.crm-app-shell');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),route+' must fit '+label+' viewport');
    }
    await page.screenshot({path:resolve(out,label+'-route-sweep.png')});
    await page.evaluate(()=>{window.location.hash='#crm/warehouse-ops';});
    await page.getByRole('tab',{name:'موجودی سپیدار و تعهد رسمی'}).waitFor({timeout:15000});
    await page.getByRole('tab',{name:'موجودی سپیدار و تعهد رسمی'}).click();
    await page.getByText('رزرو رسمی برای سفارش تأییدشده',{exact:true}).waitFor({timeout:15000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),'reservation workbench must fit '+label+' viewport');
    await page.screenshot({path:resolve(out,label+'-reservations.png')});
    // Exercise a real warehouse receipt form against a disposable, typed Sepidar fixture.
    await page.getByRole('tab',{name:'رسید ورودی'}).click();
    await page.locator('input[placeholder="جستجوی کد یا عنوان کالا در سپیدار"]').fill('SKU-100');
    await page.getByRole('button',{name:'جستجوی کاتالوگ سپیدار'}).click();
    await page.locator('select').last().selectOption('SKU-100');
    await page.getByLabel('شماره رسید').fill('RC-E2E-001');
    await page.getByRole('textbox',{name:'انبار'}).fill('انبار اصلی');
    await page.getByLabel('تأمین‌کننده').fill('تأمین‌کننده آزمون');
    await page.getByLabel('شماره خرید / حواله').fill('PO-E2E-001');
    await page.getByPlaceholder('مقدار مورد انتظار').fill('5');
    await page.getByPlaceholder('مقدار دریافتی').fill('4');
    await page.getByPlaceholder('شرح آسیب/نقص (در صورت وجود، قلم خودکار قرنطینه می‌شود)').fill('بسته‌بندی آسیب‌دیده');
    const receiptPost=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/crm/inventory/receipts'&&response.request().method()==='POST');
    await page.getByRole('button',{name:'ثبت رسید',exact:true}).click();
    await receiptPost;
    assert.equal(receiptCalls.length,1,label+' receipt form must submit exactly once');
    assert.equal(receiptCalls[0].receipt_code,'RC-E2E-001');
    assert.equal(receiptCalls[0].items[0].sku,'SKU-100');
    assert.equal(receiptCalls[0].items[0].expected_qty,5);
    assert.equal(receiptCalls[0].items[0].received_qty,4);
    assert.equal(receiptCalls[0].items[0].condition_note,'بسته‌بندی آسیب‌دیده');
    assert.equal(documentRequests,1,label+' warehouse form must not reload the browser document');
    // Simulate a missing/withheld configuration on a fresh bootstrap. A
    // protected settings route must show an explicit state, not a blank screen.
    omitIntegrationConfig=true;
    await page.evaluate(()=>{window.location.hash='#crm/integrations';});
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByText('تنظیمات اتصالات در دسترس نیست.',{exact:true}).waitFor({timeout:15000});
    assert.deepEqual(errors,[],label+' uncaught browser errors');
    } catch(error) {
      await page.screenshot({path:resolve(out,label+'-failure.png')}).catch(()=>{});
      console.error(label+' visible text:',await page.locator('body').innerText().catch(()=>''));
      throw error;
    } finally {await context.close();}
  }
  // A read-only warehouse role must see the reservation ledger without create/release controls.
  const readOnlyContext=await browser.newContext({viewport:{width:1280,height:900}});
  const readOnlyErrors=[];
  let malformedModulePage=false;
  try {
    const readOnlyPage=await readOnlyContext.newPage();
    const readOnlyEffective={isSuperAdmin:false,roleNames:['انباردار مشاهده‌گر'],roleCodes:['warehouse_viewer'],permissions:{orders:['view'],supply:['view'],shipping:['view'],returns:['view'],invoices:['view'],inquiries:['view'],proformas:['view'],finance:['view']},dataScope:'all',commercialLimits:{canViewFinancials:false}};
    readOnlyPage.on('pageerror',e=>{readOnlyErrors.push(e.message);console.error('Read-only browser error:',e.stack||e.message);});
    await readOnlyPage.route('**/api/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      let data={ok:true,data:[]};
      if(path==='/api/crm/auth/status')data={ok:true,requiresSetup:false,companyName:'صنعت‌پیش',authMode:'supabase'};
      else if(path==='/api/crm/auth/me')data={ok:true,user,effective:readOnlyEffective,expiresAt:'2099-01-01T00:00:00Z'};
      else if(path==='/api/crm/bootstrap')data={ok:true,data:bootstrap,hashes:Object.fromEntries(Object.keys(bootstrap).map(key=>[key,'fixture-'+key]))};
      else if(path==='/api/crm/bootstrap/version')data={ok:true,version:now,changed:false};
      else if(path==='/api/crm/insights')data={ok:true,data:{dataSufficiency:'insufficient',insufficientDataMessage:'اطلاعات نمونه',salesSummary:{confirmedOrdersCount:0}}};
      else if(path==='/api/crm/inventory/official-stock')data={ok:true,data:{configured:true,fresh:true,readAt:now,rows:[{id:'[1,2,3,"","عدد"]',itemRef:'1',code:'SKU-READ',title:'کالای نمونه',warehouse:'انبار مرکزی',fiscalYear:'1405',tracingRef:'',unit:'عدد',physical:'10',reserved:'1',remaining:'9',status:'verified'}],total:1,page:1,pageSize:50}};
      else if(path==='/api/crm/inventory/official-commitments')data={ok:true,data:[{id:'readonly-reservation',reservation_code:'RSV-READ-ONLY',origin_type:'warehouse_hold',origin_id:'order-readonly',contact_id:'test-customer',item_ref:'1',warehouse_ref:'2',fiscal_year_ref:'3',unit_title:'عدد',quantity:'1',status:'active',created_at:now,expires_at:'2099-01-01T00:00:00Z'}]};
      else if(path==='/api/crm/inventory/reservable-orders')data={ok:true,data:[{id:'order-readonly',orderNumber:'ORD-READ',customerName:'مشتری نمونه',status:'confirmed',items:[{sku:'SKU-READ',title:'کالای نمونه',quantity:2,suppliedQuantity:0}]}]};
      else if(path.startsWith('/api/crm/modules/'))data=malformedModulePage?{ok:true,data:[]}:{ok:true,version:now,data:[],page:1,pageSize:25,total:0,totalPages:0};
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    });
    await readOnlyPage.goto(base+'/',{waitUntil:'domcontentloaded'});
    await readOnlyPage.locator('.crm-daily-inbox').waitFor({timeout:30000});
    await readOnlyPage.evaluate(()=>{window.location.hash='#crm/warehouse-ops';});
    await readOnlyPage.getByRole('button',{name:'کار جدید'}).count().then(count=>assert.equal(count,0,'view-only shipping role must not create fulfillment tasks'));
    await readOnlyPage.getByRole('tab',{name:'بررسی خروج'}).click();
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت بررسی'}).isDisabled(),true,'view-only shipping role must not submit exit checks');
    await readOnlyPage.getByRole('tab',{name:'رسید ورودی'}).click();
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت رسید'}).isDisabled(),true,'view-only supply role must not submit receipts');
    await readOnlyPage.getByRole('tab',{name:'مغایرت موجودی'}).click();
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت مغایرت'}).isDisabled(),true,'view-only supply role must not create discrepancies');
    await readOnlyPage.getByRole('tab',{name:'دفتر عملیات داخلی'}).click();
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت تعدیل'}).isDisabled(),true,'view-only supply role must not adjust stock');
    await readOnlyPage.getByRole('tab',{name:'موجودی سپیدار و تعهد رسمی'}).click();
    await readOnlyPage.getByText('RSV-READ-ONLY',{exact:true}).waitFor({timeout:15000});
    assert.equal(await readOnlyPage.getByText('رزرو رسمی برای سفارش تأییدشده',{exact:true}).count(),0,'read-only warehouse role must not see reservation creation form');
    assert.equal(await readOnlyPage.getByRole('button',{name:'آزادسازی'}).count(),0,'view-only supply role must not see official commitment release controls');
    assert.ok(await readOnlyPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),'read-only reservation ledger must fit viewport');
    assert.deepEqual(readOnlyErrors,[],'read-only warehouse role must not throw browser errors');
    await readOnlyPage.screenshot({path:resolve(out,'readonly-warehouse-reservations.png')});
    // Do not rely on the first text match: the collapsed sidebar keeps its
    // navigation labels in the DOM. Assert the active route AND real work area.
    async function navigateReadOnly(route,title) {
      await readOnlyPage.evaluate(id=>{window.location.hash='#crm/'+id;},route);
      await readOnlyPage.waitForFunction(expected=>document.querySelector('.crm-topbar-title .font-extrabold')?.textContent?.trim()===expected,title,{timeout:15000});
    }
    await navigateReadOnly('orders-supply','انبار، مغایرت و قرنطینه');
    await readOnlyPage.getByRole('tab',{name:'موجودی سپیدار و تعهد رسمی'}).waitFor({timeout:15000});
    assert.equal(await readOnlyPage.getByRole('tab',{name:'موجودی سپیدار و تعهد رسمی'}).count(),1,'legacy supply alias must resolve to the single warehouse workspace');
    await navigateReadOnly('orders-shipping','ارسال و مرسوله‌ها');
    await readOnlyPage.locator('main').getByRole('heading',{name:'ارسال و تحویل',exact:true}).waitFor({timeout:15000});
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت مرسوله / ارسال سفارش'}).count(),0,'view-only shipping role must not create shipments');
    malformedModulePage=true;
    await navigateReadOnly('orders-returns','مرجوعی مشتری و خدمات پس از فروش');
    await readOnlyPage.locator('main').getByRole('heading',{name:'لغو و مرجوعی',exact:true}).waitFor({timeout:15000});
    await readOnlyPage.getByText('پاسخ صفحه‌بندی معتبر نیست؛ دوباره تلاش کنید.',{exact:true}).waitFor({timeout:15000});
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت درخواست لغو / مرجوعی'}).count(),0,'view-only returns role must not create returns');
    malformedModulePage=false;
    await readOnlyPage.reload({waitUntil:'domcontentloaded'});
    await readOnlyPage.locator('main').getByRole('heading',{name:'لغو و مرجوعی',exact:true}).waitFor({timeout:15000});
    await readOnlyPage.locator('.crm-module-toolbar').getByText('۰–۰ از ۰ مورد',{exact:true}).waitFor({timeout:15000});
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت درخواست لغو / مرجوعی'}).count(),0,'view-only returns role must not create returns after successful page data');
    await navigateReadOnly('finance','بررسی پرداخت‌ها');
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت پرداخت جدید (نقدی / ترکیبی)'}).count(),0,'finance view-only role must not see payment creation');
    await navigateReadOnly('finance-cheques','چک‌ها و اقساط');
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت چک / قسط جدید'}).count(),0,'finance view-only role must not see cheque creation');
    await navigateReadOnly('inquiries-direct','فروش حضوری و تلفنی');
    await readOnlyPage.locator('main').getByRole('heading',{name:'کارتابل فروش حضوری و تلفنی',exact:true}).waitFor({timeout:15000});
    assert.equal(await readOnlyPage.getByRole('button',{name:'ثبت استعلام جدید'}).count(),0,'view-only inquiry role must not create manual inquiries');
    assert.deepEqual(readOnlyErrors,[],'read-only role must not throw during route navigation');
  } catch(error) {
    const pages=readOnlyContext.pages();
    if(pages[0]){
      await pages[0].screenshot({path:resolve(out,'readonly-role-failure.png')}).catch(()=>{});
      console.error('read-only visible text:',await pages[0].locator('body').innerText().catch(()=>''));
    }
    throw error;
  } finally { await readOnlyContext.close(); }
  console.log('CRM_GRAPHITE_BROWSER_OK desktop mobile read-only roles reservation workbench');

}finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
