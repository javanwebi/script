import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedBrowserOrigin } from '../server/adoptedAuth.ts';
import { setSupabaseAuthCookies } from '../server/adoptedSupabase.ts';
import { usesAdoptedAuth } from '../server/auth.ts';

test('adopted CRM uses only verified configured production origins and explicit shared mode', () => {
  const before = {...process.env};
  try {
    process.env.NODE_ENV='production';
    process.env.APP_URL='https://sanatpish.com';
    process.env.DATABASE_SCHEMA='adopted';
    process.env.CRM_SHARED_DATABASE_APPROVED='1';
    assert.equal(usesAdoptedAuth(),true);
    const allowed = (origin: string) => isAllowedBrowserOrigin({headers:{origin}} as any);
    assert.equal(allowed('https://sanatpish.com'), true);
    assert.equal(allowed('https://www.sanatpish.com'), true);
    for(const origin of ['', 'null','https://sanatpish.com.evil.example','http://sanatpish.com','https://sanatpish.com/path','https://sanatpish.com:444','http://localhost:3000']) assert.equal(allowed(origin),false,origin);
    process.env.APP_URL='https://other.example';
    assert.equal(allowed('https://sanatpish.com'),false);
    assert.equal(allowed('https://other.example'),true);
    delete process.env.CRM_SHARED_DATABASE_APPROVED;
    assert.equal(usesAdoptedAuth(),false);
  } finally {
    for(const key of ['NODE_ENV','APP_URL','DATABASE_SCHEMA','CRM_SHARED_DATABASE_APPROVED']) {
      if(before[key]===undefined) delete process.env[key]; else process.env[key]=before[key];
    }
  }
});


test('CRM cookies never overwrite site authentication cookies and are server-only', () => {
  const request = {headers:{cookie:'sp_access=website; sp_refresh=website-refresh'}} as any;
  let cookies:string[]=[];
  const response={setHeader:(name:string, value:string[])=>{if(name==='Set-Cookie') cookies=value;}} as any;
  setSupabaseAuthCookies(request,response,{access_token:'crm-access',refresh_token:'crm-refresh',expires_in:3600} as any);
  assert.equal(cookies.length,2);
  assert.ok(cookies.every(value=>value.startsWith('sp_crm_') && value.includes('HttpOnly') && value.includes('SameSite=Lax') && value.includes('Path=/api;')));
  assert.ok(request.headers.cookie.includes('sp_access=website'));
  setSupabaseAuthCookies(request,response,null);
  assert.ok(cookies.every(value=>value.includes('Max-Age=0')));
});
