import crypto from 'node:crypto';
import { transaction } from '../../server/db/connection.ts';
import { fetchSepidyarV1Resources, type SepidyarV1Credentials, type SepidyarV1Resource } from './sepidyarV1ReadClient.ts';
import { normalizeSepidyarParty } from './sepidyarLoginClient.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from './sepidyarContactSync.ts';

type Sql = { query(sql:string, values?:unknown[]):Promise<{rows:any[];rowCount?:number|null}> };
type Resource = SepidyarV1Resource;
const ALLOWED:readonly Resource[]=['customers','products','stockSummary','warehouses'];

export class SepidyarV1SyncServiceError extends Error {
  readonly code:string;
  constructor(code:string){super(code);this.code=code;}
}
function encryptionKey(env:NodeJS.ProcessEnv):Buffer {
  const raw=env.CRM_SEPIDYAR_V1_ENCRYPTION_KEY;
  if(!raw)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ENCRYPTION_KEY_REQUIRED');
  let key:Buffer;
  if(/^[a-f0-9]{64}$/i.test(raw))key=Buffer.from(raw,'hex');
  else {try{key=Buffer.from(raw,'base64');}catch{throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ENCRYPTION_KEY_INVALID');}}
  if(key.length!==32)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ENCRYPTION_KEY_INVALID');
  return key;
}
function encryptCredentials(credentials:Pick<SepidyarV1Credentials,'username'|'password'>,env:NodeJS.ProcessEnv):string {
  const key=encryptionKey(env),iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const plain=Buffer.from(JSON.stringify(credentials),'utf8');
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
function decryptCredentials(value:string,env:NodeJS.ProcessEnv):{username:string;password:string} {
  const [version,ivText,tagText,dataText,...extra]=value.split('.');
  if(version!=='v1'||!ivText||!tagText||!dataText||extra.length)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CREDENTIAL_CIPHERTEXT_INVALID');
  try{
    const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(env),Buffer.from(ivText,'base64url'));
    decipher.setAuthTag(Buffer.from(tagText,'base64url'));
    const plain=Buffer.concat([decipher.update(Buffer.from(dataText,'base64url')),decipher.final()]);
    const value=JSON.parse(plain.toString('utf8'));
    if(!value||typeof value.username!=='string'||typeof value.password!=='string')throw new Error();
    return {username:value.username,password:value.password};
  }catch(error){if(error instanceof SepidyarV1SyncServiceError)throw error;throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CREDENTIAL_DECRYPT_FAILED');}
}
function validOrigin(origin:string):boolean {
  try{const u=new URL(origin);return u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash&&u.hostname.length>0&&u.origin===origin.replace(/\/$/,'');}
  catch{return false;}
}
function binding(origin:string,username:string):string {
  return crypto.createHash('sha256').update(origin+'\0'+username).digest('hex');
}
function selectedResources(value:unknown):Resource[] {
  if(!Array.isArray(value)||value.length<1||value.length>ALLOWED.length||
    value.some(x=>typeof x!=='string'||!ALLOWED.includes(x as Resource))||new Set(value).size!==value.length)
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SELECTION_INVALID');
  return value as Resource[];
}

/** Save a V1 configuration only after the caller has verified the secure origin and login. */
export async function configureSepidyarV1Sync(
  client:Sql,
  input:{origin:string;username:string;password:string;resources:unknown},
  env:NodeJS.ProcessEnv=process.env,
){
  const origin=input.origin.replace(/\/$/,'');
  if(!validOrigin(origin))throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ORIGIN_NOT_ALLOWED');
  if(typeof input.username!=='string'||!input.username.trim()||input.username.length>200||
    typeof input.password!=='string'||!input.password||input.password.length>500)
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CREDENTIALS_INVALID');
  const resources=selectedResources(input.resources);
  const encrypted=encryptCredentials({username:input.username,password:input.password},env);
  const sourceBinding=binding(origin,input.username);
  const result=await client.query(`
    INSERT INTO crm.sepidyar_v1_sync_config
      (id,source_binding,origin,resources,encrypted_credentials,enabled,generation,state,lease_token,lease_until,updated_at)
    VALUES(1,$1,$2,$3,$4,true,1,'pending',NULL,NULL,now())
    ON CONFLICT(id) DO UPDATE SET
      source_binding=EXCLUDED.source_binding,origin=EXCLUDED.origin,resources=EXCLUDED.resources,
      encrypted_credentials=EXCLUDED.encrypted_credentials,enabled=true,
      generation=crm.sepidyar_v1_sync_config.generation+1,state='pending',
      lease_token=NULL,lease_until=NULL,updated_at=now()
    RETURNING generation
  `,[sourceBinding,origin,resources,encrypted]);
  return {sourceBinding,generation:Number(result.rows[0]?.generation??1),resources};
}

/** Run one isolated cycle. A source failure marks only that source and preserves its last-good snapshot. */
export async function runSepidyarV1SyncCycle(
  env:NodeJS.ProcessEnv=process.env,
  request:typeof fetch=fetch,
){
  const lease=crypto.randomUUID();
  const config=await transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:sepidyar_v1_sync_claim',0))");
    const result=await client.query(`
      SELECT source_binding,origin,resources,encrypted_credentials,generation
      FROM crm.sepidyar_v1_sync_config
      WHERE id=1 AND enabled=true AND (lease_until IS NULL OR lease_until<now())
      FOR UPDATE
    `);
    if(result.rows.length!==1)return null;
    const row=result.rows[0];
    const updated=await client.query(`
      UPDATE crm.sepidyar_v1_sync_config SET lease_token=$1,lease_until=now()+interval '10 minutes',
        state='running',last_attempt_at=now(),updated_at=now()
      WHERE id=1 AND enabled=true AND generation=$2
      RETURNING id
    `,[lease,row.generation]);
    if(updated.rowCount!==1)return null;
    return row;
  });
  if(!config)return {claimed:false,resources:[] as Array<{resource:Resource;state:string;rowCount:number|null}>};
  let creds:{username:string;password:string};
  try{creds=decryptCredentials(String(config.encrypted_credentials),env);}
  catch(error){
    await transaction(async client=>{
      await client.query(`
        UPDATE crm.sepidyar_v1_sync_config SET state='authorization_required',
          lease_token=NULL,lease_until=NULL,updated_at=now()
        WHERE id=1 AND lease_token=$1 AND generation=$2
      `,[lease,config.generation]);
    });
    throw error;
  }
  const outcomes:Array<{resource:Resource;state:string;rowCount:number|null}>=[];
  for(const resource of selectedResources(config.resources)){
    try{
      const [snapshot]=await fetchSepidyarV1Resources({origin:String(config.origin),...creds},[resource],request);
      if(!snapshot)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SNAPSHOT_MISSING');
      await transaction(async client=>{
        const ownership=await client.query(`
          SELECT id FROM crm.sepidyar_v1_sync_config
          WHERE id=1 AND generation=$1 AND lease_token=$2 AND enabled=true
          FOR UPDATE
        `,[config.generation,lease]);
        if(ownership.rowCount!==1)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SYNC_LEASE_LOST');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[String(config.source_binding)+':'+resource]);
        await client.query(`
          INSERT INTO crm.sepidyar_v1_sync_snapshots
            (source_binding,resource,generation,read_at,row_count,rows)
          VALUES($1,$2,$3,$4,$5,$6::jsonb)
          ON CONFLICT(source_binding,resource) DO UPDATE SET
            generation=EXCLUDED.generation,read_at=EXCLUDED.read_at,
            row_count=EXCLUDED.row_count,rows=EXCLUDED.rows,committed_at=now()
        `,[config.source_binding,resource,config.generation,snapshot.readAt,snapshot.rows.length,JSON.stringify(snapshot.rows)]);
        await client.query(`
          INSERT INTO crm.sepidyar_v1_sync_resource_state
            (source_binding,resource,generation,state,last_attempt_at,last_success_at,last_error_code,last_row_count,updated_at)
          VALUES($1,$2,$3,'ok',now(),now(),NULL,$4,now())
          ON CONFLICT(source_binding,resource) DO UPDATE SET
            generation=EXCLUDED.generation,state='ok',last_attempt_at=now(),last_success_at=now(),
            last_error_code=NULL,last_row_count=EXCLUDED.last_row_count,updated_at=now()
        `,[config.source_binding,resource,config.generation,snapshot.rows.length]);
      });
      if(resource==='customers'){
        const contacts=snapshot.rows.map(normalizeSepidyarParty).filter(row=>row.isCustomer);
        await transaction(async client=>{
          const plan=await planSepidyarContactSync(client,contacts,String(config.origin),creds.username);
          if(plan.conflict>0)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CUSTOMER_LINK_CONFLICT');
          await applySepidyarContactSync(client,contacts,String(config.origin),creds.username,plan.digest);
        });
      }
      outcomes.push({resource,state:'ok',rowCount:snapshot.rows.length});
    }catch(error){
      const code=error instanceof Error&&/^SEPIDYAR_[A-Z0-9_]+$/.test(error.message)?error.message:'SEPIDYAR_V1_RESOURCE_FAILED';
      if(code==='SEPIDYAR_V1_SYNC_LEASE_LOST'){
        outcomes.push({resource,state:'stale',rowCount:null});
        break;
      }
      await transaction(async client=>{
        await client.query(`
          INSERT INTO crm.sepidyar_v1_sync_resource_state
            (source_binding,resource,generation,state,last_attempt_at,last_error_code,updated_at)
          VALUES($1,$2,$3,'failed',now(),$4,now())
          ON CONFLICT(source_binding,resource) DO UPDATE SET
            generation=EXCLUDED.generation,state='failed',last_attempt_at=now(),
            last_error_code=EXCLUDED.last_error_code,updated_at=now()
        `,[config.source_binding,resource,config.generation,code]);
      });
      outcomes.push({resource,state:'failed',rowCount:null});
    }
  }
  await transaction(async client=>{
    const succeeded=outcomes.filter(x=>x.state==='ok').length;
    const failed=outcomes.length-succeeded;
    await client.query(`
      UPDATE crm.sepidyar_v1_sync_config SET
        state=CASE WHEN $2=0 THEN 'ok' WHEN $3=0 THEN 'failed' ELSE 'partial' END,
        last_success_at=CASE WHEN $2>0 THEN now() ELSE last_success_at END,
        lease_token=NULL,lease_until=NULL,updated_at=now()
      WHERE id=1 AND lease_token=$1 AND generation=$4
    `,[lease,succeeded,failed,config.generation]);
  });
  return {claimed:true,resources:outcomes};
}


let workerStarted=false;
export function startSepidyarV1SyncWorker(env:NodeJS.ProcessEnv=process.env){
  if(workerStarted||env.NODE_ENV!=='production'||env.CRM_RUNTIME_BACKEND!=='postgres'||
    env.DATA_BACKEND!=='postgres'||env.CRM_PREVIEW_MODE==='1')return;
  workerStarted=true;
  const tick=async()=>{
    try{
      const result=await runSepidyarV1SyncCycle(env);
      if(result.claimed)process.stdout.write(JSON.stringify({
        event:'SEPIDYAR_V1_SYNC_CYCLE_FINISHED',
        resources:result.resources.map(x=>({resource:x.resource,state:x.state,rowCount:x.rowCount})),
        at:new Date().toISOString()
      })+'\\n');
    }catch(error){
      const code=error instanceof SepidyarV1SyncServiceError?error.code:'SEPIDYAR_V1_SYNC_WORKER_FAILED';
      process.stderr.write(JSON.stringify({event:'SEPIDYAR_V1_SYNC_WORKER_ERROR',code,at:new Date().toISOString()})+'\\n');
    }
    const timer=setTimeout(()=>void tick(),60_000);
    timer.unref();
  };
  void tick();
}
