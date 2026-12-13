import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createSiteIntegrationTokenHandler, requireSiteIntegrationScope } from '../server/siteIntegrationAuth.ts';

test('website bridge issues short-lived scoped tokens and protects read-only routes',async()=>{
  const priorId=process.env.SANATPISH_CLIENT_ID;
  const priorSecret=process.env.SANATPISH_CLIENT_SECRET;
  process.env.SANATPISH_CLIENT_ID='sanatpish-site-ci';
  process.env.SANATPISH_CLIENT_SECRET='ci-only-secret-value-that-is-at-least-thirty-two-characters';
  const app=express();
  app.use(express.json());
  app.post('/api/v1/site/oauth/token',createSiteIntegrationTokenHandler());
  app.get('/catalog',requireSiteIntegrationScope('catalog:read'),(_req,res)=>res.json({ok:true}));
  app.get('/write',requireSiteIntegrationScope('catalog:write'),(_req,res)=>res.json({ok:true}));
  const server=app.listen(0,'127.0.0.1');
  try{
    await new Promise<void>(resolve=>server.once('listening',resolve));
    const address=server.address();
    assert.ok(address&&typeof address==='object');
    const base='http://127.0.0.1:'+address.port;
    const basic=Buffer.from('sanatpish-site-ci:ci-only-secret-value-that-is-at-least-thirty-two-characters').toString('base64');
    const tokenResponse=await fetch(base+'/api/v1/site/oauth/token',{method:'POST',headers:{Authorization:'Basic '+basic,'Content-Type':'application/json'},body:JSON.stringify({grant_type:'client_credentials',scope:'catalog:read prices:read stock:read documents:read'})});
    assert.equal(tokenResponse.status,200);
    const token=await tokenResponse.json() as {access_token:string;expires_in:number;scope:string};
    assert.ok(token.access_token);
    assert.equal(token.expires_in,900);
    const allowed=await fetch(base+'/catalog',{headers:{Authorization:'Bearer '+token.access_token}});
    assert.equal(allowed.status,200);
    const forbidden=await fetch(base+'/write',{headers:{Authorization:'Bearer '+token.access_token}});
    assert.equal(forbidden.status,403);
    const anonymous=await fetch(base+'/catalog');
    assert.equal(anonymous.status,401);
    const wrong=await fetch(base+'/api/v1/site/oauth/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from('sanatpish-site-ci:wrong-secret').toString('base64'),'Content-Type':'application/json'},body:JSON.stringify({grant_type:'client_credentials'})});
    assert.equal(wrong.status,401);
  }finally{
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    if(priorId===undefined)delete process.env.SANATPISH_CLIENT_ID;else process.env.SANATPISH_CLIENT_ID=priorId;
    if(priorSecret===undefined)delete process.env.SANATPISH_CLIENT_SECRET;else process.env.SANATPISH_CLIENT_SECRET=priorSecret;
  }
});
