import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createSiteIntegrationTokenHandler } from '../../crm/server/siteIntegrationAuth.ts';
import { crmReadOnlyClient } from './crmReadOnlyClient.ts';

test('website server client obtains a scoped CRM token and reads only Sepidar projections',async()=>{
  const prior={base:process.env.CRM_SITE_API_BASE_URL,id:process.env.SANATPISH_CLIENT_ID,secret:process.env.SANATPISH_CLIENT_SECRET};
  process.env.SANATPISH_CLIENT_ID='sanatpish-site-client-ci';
  process.env.SANATPISH_CLIENT_SECRET='ci-only-secret-value-that-is-at-least-thirty-two-characters';
  const app=express();app.use(express.json());
  app.post('/api/v1/site/oauth/token',createSiteIntegrationTokenHandler());
  app.get('/api/v1/site/catalog/products',(_req,res)=>res.json({ok:true,source:'sepidar',readOnly:true,data:{items:[{sku:'SKU-1'}],total:1,limit:10,offset:0,asOf:'2026-12-09T00:00:00Z'}}));
  const server=app.listen(0,'127.0.0.1');
  try{
    await new Promise<void>(resolve=>server.once('listening',resolve));
    const address=server.address();assert.ok(address&&typeof address==='object');
    process.env.CRM_SITE_API_BASE_URL='http://127.0.0.1:'+address.port;
    const result=await crmReadOnlyClient.listProducts('SKU',10,0);
    assert.equal(result.total,1);
    assert.equal(result.items[0].sku,'SKU-1');
  }finally{
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    if(prior.base===undefined)delete process.env.CRM_SITE_API_BASE_URL;else process.env.CRM_SITE_API_BASE_URL=prior.base;
    if(prior.id===undefined)delete process.env.SANATPISH_CLIENT_ID;else process.env.SANATPISH_CLIENT_ID=prior.id;
    if(prior.secret===undefined)delete process.env.SANATPISH_CLIENT_SECRET;else process.env.SANATPISH_CLIENT_SECRET=prior.secret;
  }
});
