import assert from 'node:assert/strict';
import test from 'node:test';
import { readCrmReleaseRevision } from '../server/releaseRevision.ts';

test('health revision reads a precise packaged CRM commit, not an ambiguous checkout or env value',()=>{
 const sha='0123456789abcdef0123456789abcdef01234567';
 const file=(value:string)=>((_path:unknown)=>value) as Parameters<typeof readCrmReleaseRevision>[1];
 assert.equal(readCrmReleaseRevision('/app/dist',file(JSON.stringify({scope:'sanatpish-crm',revision:sha}))),sha);
 assert.equal(readCrmReleaseRevision('/app/dist',file(JSON.stringify({scope:'website',revision:sha}))),null);
 assert.equal(readCrmReleaseRevision('/app/dist',file(JSON.stringify({scope:'sanatpish-crm',revision:sha.slice(0,7)}))),null);
 assert.equal(readCrmReleaseRevision('/app/dist',file('{oops')),null);
 assert.equal(readCrmReleaseRevision(null,file(JSON.stringify({scope:'sanatpish-crm',revision:sha}))),null);
});
