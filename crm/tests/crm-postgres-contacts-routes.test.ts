import { test } from 'node:test';
import assert from 'node:assert/strict';
import express, { type RequestHandler } from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { CrmDatabase } from '../server/db.ts';
import { createPostgresContactsRouter } from '../server/routes/postgresContactsRoutes.ts';

test('staged contact HTTP handlers await commits, enforce scope and reject protected fields', async () => {
  let state = {
    contacts: [],
    priceLists: [{id:'grade-a',code:'A',isDefault:true,isActive:true}],
    auditLogs: [],
  } as unknown as CrmDatabase;
  let refuseCommit = false;
  const repo = {
    async read() { return structuredClone(state); },
    async update<T>(_roots: readonly (keyof CrmDatabase)[], fn: (db: CrmDatabase)=>T): Promise<T> {
      const next = structuredClone(state);
      const result = fn(next);
      if(refuseCommit) throw Error('simulated commit failure');
      state = next;
      return result;
    },
  };
  const auth: RequestHandler = (req,res,next)=>{
    const name=String(req.headers['x-test-actor']||'Alice');
    req.staffAuth={user:{id:name,fullName:name},isSuperAdmin:false,dataScope:'own'} as any;
    next();
  };
  const app=express();
  app.use(express.json());
  app.use(createPostgresContactsRouter(repo,auth,()=> (_req,_res,next)=>next()));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+ (server.address() as AddressInfo).port;
  const call=(method:string,path:string,body?:unknown,actor='Alice')=>fetch(base+path,{
    method,headers:{'content-type':'application/json','x-test-actor':actor},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  try {
    let response=await call('POST','/api/crm/contacts',{name:'Factory',mobile:'۰۹۱۲',categories:['industrial']});
    assert.equal(response.status,201);
    const created=(await response.json()).data;
    assert.equal(created.mobile,'0912');
    assert.equal(created.owner,'Alice');
    assert.equal(created.gradeCode,'A');
    assert.equal(state.auditLogs.length,1);
    const endpoint='/api/crm/contacts/'+created.id;
    response=await call('GET','/api/crm/contacts',undefined,'Bob');
    assert.deepEqual((await response.json()).data,[]);
    response=await call('PATCH',endpoint,{name:'Unauthorized'},'Bob');
    assert.equal(response.status,404);
    response=await call('PATCH',endpoint,{paymentProfile:{creditLimit:999999}});
    assert.equal(response.status,400);
    refuseCommit=true;
    response=await call('PATCH',endpoint,{name:'Uncommitted'});
    assert.equal(response.status,500);
    assert.equal(state.contacts[0].name,'Factory');
    refuseCommit=false;
    response=await call('PATCH',endpoint,{name:'Updated'});
    assert.equal(response.status,200);
    assert.equal(state.contacts[0].name,'Updated');
    response=await call('DELETE',endpoint,undefined,'Bob');
    assert.equal(response.status,404);
    response=await call('DELETE',endpoint);
    assert.equal(response.status,200);
    assert.equal(state.contacts.length,0);
    assert.equal(state.auditLogs.length,3);
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});
