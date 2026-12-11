import { getPublishedCustomerProforma, listPublishedCustomerProformas } from '../../server/db/customerPublishedProformas';
import type { SqlClient } from '../../server/db/connection';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';
import type { Express, Request, Response } from 'express';
import { adoptedDatabase } from './adopted.fixture';
import { registerPrivateIntegrationApi } from '../../server/db/privateIntegrationApi';
import { readPortal, writePortal } from '../../server/db/repository';
import { closeDatabase } from '../../server/db/connection';
import { resolveCustomerProforma } from '../../src/utils/customerProformaPresentation';

test('approved fixture changes only the matching website request and appears to its customer', async t => {
  const db = await adoptedDatabase();
  const env = { DATA_BACKEND: process.env.DATA_BACKEND, DATABASE_SCHEMA: process.env.DATABASE_SCHEMA, DATABASE_URL: process.env.DATABASE_URL };
  Object.assign(process.env, { DATA_BACKEND:'postgres', DATABASE_SCHEMA:'adopted', DATABASE_URL:'postgresql://test:test@127.0.0.1:1/test' });
  const sql = (query: string, values?: unknown[]) => db.query(query, values);
  t.mock.method(pg.Pool.prototype, 'query', sql);
  t.mock.method(pg.Pool.prototype, 'connect', async () => ({ query: sql, release() {} }));
  try {
    const token = 'spat_' + 't'.repeat(43);
    const client = (await db.query<{ id: string }>(
      "insert into app_private.api_integration_clients(client_id,name,secret_salt,secret_hash,scopes) values ('spc_test_return','Fixture CRM','unused','unused',array['quotes:write','inquiries:read']) returning id"
    )).rows[0];
    await db.query("insert into app_private.api_integration_tokens(client_pk,token_hash,scopes,expires_at) values ($1,$2,array['quotes:write','inquiries:read'],now()+interval '10 minutes')", [client.id,createHash('sha256').update(token).digest('hex')]);
    const catalogueItems = [{ productCode:'SKU-1', productName:'Part 1', quantity:2 },{ productCode:'SKU-9', productName:'Part 9', quantity:3 }];
    const state = await readPortal();
    const key = 'atlas_admin_inquiries_v1';
    state.values[key] = [
      { id:'INQ-RETURN', customerId:'buyer-a', customerName:'Buyer A', status:'pending', revision:1, productCode:'SKU-1', requestedQty:5, items:catalogueItems },
      { id:'INQ-OTHER', customerId:'buyer-b', customerName:'Buyer B', status:'pending', revision:1, productCode:'SKU-1', requestedQty:5, items:catalogueItems },
    ];
    await writePortal(state,state.revision,false,[key]);
    const handlers = new Map<string,(req: Request,res: Response) => Promise<unknown>>();
    registerPrivateIntegrationApi(new Proxy({}, {
      get: (_target, method) => (path: string, handler: (req:Request,res:Response) => Promise<unknown>) => {
        handlers.set(String(method) + ' ' + path, handler);
      },
    }) as Express);
    const path = '/api/v1/inquiries/:id/sepidar-document';
    const publish = handlers.get('post ' + path);
    assert.ok(publish);
    const req = {
      params:{ id:'INQ-RETURN' }, method:'POST', path:'/api/v1/inquiries/INQ-RETURN/sepidar-document', ip:'127.0.0.1',
      get: (name: string) => name === 'authorization' ? 'Bearer ' + token : undefined,
      body:{ expectedRevision:1, paymentPolicy:{ methods:['online'] }, document:{
        source:'sepidar', type:'proforma', id:'FIXTURE-SEP-1', number:'FIXTURE-001',
        customerCode:'LEDGER-A', customerName:'Buyer A', issueDate:'2026-12-11', dueDate:'2027-01-01',
        currency:'IRR', subtotal:5000, taxAmount:0, totalAmount:5000, relatedInquiryReference:'INQ-RETURN',
        pdfUrl:'https://files.example.test/fixture.pdf',
        lines:catalogueItems.map(item => ({ sku:item.productCode,title:item.productName,quantity:item.quantity,unitPrice:1000,totalAmount:item.quantity*1000 })),
      } },
    };
    let code = 200;
    let payload: any;
    const res = { setHeader() {}, status(n:number){ code=n; return this; },json(body:unknown){ payload=body; return this; } } as unknown as Response;
    assert.equal(resolveCustomerProforma(state.values[key][0],'buyer-a').document, null);
    assert.equal(await getPublishedCustomerProforma(db as unknown as SqlClient,'buyer-a','FIXTURE-SEP-1'),null);
    await publish({...req,body:{...req.body,document:{...req.body.document,relatedInquiryReference:'INQ-OTHER'}}} as unknown as Request,res);
    assert.equal(code,409,JSON.stringify(payload));
    code=200;
    await publish(req as unknown as Request,res);
    assert.equal(code,200,JSON.stringify(payload));
    assert.equal(payload.inquiry.status,'answered');
    const refreshed=(await readPortal()).values[key] as any[];
    const mine=refreshed.find(row=>row.id==='INQ-RETURN');
    const other=refreshed.find(row=>row.id==='INQ-OTHER');
    const now=Date.parse('2026-12-12T12:00:00Z');
    assert.equal(resolveCustomerProforma(mine,'buyer-a',now).document?.id,'FIXTURE-SEP-1');
    assert.equal(resolveCustomerProforma(mine,'buyer-a',now).actionable,true);
    assert.equal(resolveCustomerProforma(mine,'buyer-b',now).document,null);
    const clientSql = db as unknown as SqlClient;
    assert.equal((await getPublishedCustomerProforma(clientSql,'buyer-a','FIXTURE-SEP-1'))?.id,'FIXTURE-SEP-1');
    assert.equal(await getPublishedCustomerProforma(clientSql,'buyer-b','FIXTURE-SEP-1'),null);
    assert.deepEqual((await listPublishedCustomerProformas(clientSql,'buyer-b',50,0)).items,[]);
    assert.equal((await listPublishedCustomerProformas(clientSql,'buyer-a',50,0)).total,1);
    assert.equal(other.status,'pending');
    assert.equal(String(other.sepidarDocument?.id || ''),'');
  } finally {
    await closeDatabase();
    Object.entries(env).forEach(([key,value]) => { if(value===undefined) delete process.env[key]; else process.env[key]=value; });
    await db.close();
  }
});
