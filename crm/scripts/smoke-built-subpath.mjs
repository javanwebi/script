import assert from 'node:assert/strict';
import express from 'express';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const app = express();
app.get('/api/auth/status', (_req,res)=>res.json({ok:true,requiresSetup:false,envAdminConfigured:true,companyName:'CRM smoke'}));
app.get('/api/public/proformas/:token', (_req,res)=>res.status(404).json({error:'Smoke fixture: no public proforma'}));
app.use('/crm',express.static(fileURLToPath(new URL('../dist/',import.meta.url))));
const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage();
  const problems=[];
  page.on('pageerror',error=>problems.push(error.message));
  page.on('response',response=>{
    const url=new URL(response.url());
    if(url.origin===origin&&url.pathname.includes('/assets/')&&
       (!url.pathname.startsWith('/crm/assets/')||response.status()>=400)){
      problems.push(url.pathname+' HTTP '+response.status());
    }
  });
  await page.route('https://fonts.googleapis.com/**',r=>r.abort());
  await page.route('https://fonts.gstatic.com/**',r=>r.abort());
  await page.goto(origin+'/crm/',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'ورود کارکنان به سامانه'}).waitFor({timeout:20000});
  assert.equal(await page.locator('input[type=password]').isVisible(),true);
  await page.goto(origin+'/crm/?proformaShare=smoke-fixture',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'عدم دسترسی به پیش‌فاکتور'}).waitFor({timeout:20000});
  assert.deepEqual(problems,[]);
  console.log('CRM_BROWSER_SUBPATH_SMOKE_OK');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
