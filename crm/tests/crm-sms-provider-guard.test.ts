import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('legacy CRM SMS compatibility endpoint never reports provider delivery without provider evidence',()=>{
 const source=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
 const start=source.indexOf("app.post('/api/didar/sms/send'");
 const end=source.indexOf("\napp.post('/api/v1/portal/customer/",start);
 assert.ok(start>=0&&end>start);
 const route=source.slice(start,end);
 assert.match(route,/status:\s*'queued'/);
 assert.match(route,/ارسال واقعی از این مسیر انجام نمی‌شود/);
 assert.doesNotMatch(route,/status:\s*['"]sent['"]|smsProviderStatus/);
});
