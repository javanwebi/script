import { createHash, randomUUID } from 'node:crypto';
import type { SepidyarParty } from './sepidyarLoginClient.ts';

type Sql = { query(sql:string, values?:unknown[]):Promise<{rows:any[];rowCount?:number|null}> };
type Action = 'create'|'update'|'conflict';
export type SepidyarContactPlanRow = { partyId:number; externalId:string; accountingCode:string|null; action:Action; reason:string|null; contactId:string|null };
export type SepidyarContactPlan = { digest:string; rows:SepidyarContactPlanRow[]; create:number; update:number; conflict:number };

function normalizedType(value:string|null):'person'|'company'|null {
  const v=(value??'').trim().toLowerCase();
  // Sepidyar Party.Get uses numeric party types: 1=natural person,
  // 2=legal entity. The live source profile confirms type 1 carries
  // lastName while type 2 does not; unknown values remain fail-closed.
  if(['2','company','legal','juridical','organization','organisation','حقوقی','شرکت'].includes(v))return 'company';
  if(['1','person','natural','individual','حقیقی','شخص'].includes(v))return 'person';
  return null;
}
function fullName(p:SepidyarParty):string {
  const name=[p.name,p.lastName].filter(Boolean).join(' ').trim() || p.title || '';
  return name.slice(0,200);
}
function tenantBinding(origin:string,username:string):string {
  return createHash('sha256').update(origin+'\0'+username).digest('hex');
}
function sourceId(binding:string,partyId:number):string {
  return 'sepidyar:'+binding+':'+String(partyId);
}
function validateRows(rows:SepidyarParty[]) {
  if(!Array.isArray(rows)||rows.length>100000)throw new Error('SEPIDYAR_IMPORT_INPUT_INVALID');
  const ids=new Set<number>(), codes=new Set<string>();
  for(const p of rows){
    if(!Number.isSafeInteger(p.partyId)||p.partyId<0||p.partyId>9999999999||!p.isCustomer||!fullName(p))
      throw new Error('SEPIDYAR_IMPORT_PARTY_INVALID');
    if(!normalizedType(p.partyType))throw new Error('SEPIDYAR_IMPORT_UNKNOWN_PARTY_TYPE');
    if(ids.has(p.partyId))throw new Error('SEPIDYAR_IMPORT_DUPLICATE_PARTY_ID');
    ids.add(p.partyId);
    if(p.code){
      if(codes.has(p.code))throw new Error('SEPIDYAR_IMPORT_DUPLICATE_ACCOUNTING_CODE');
      codes.add(p.code);
    }
    if(p.maximumCredit!==null&&(!Number.isFinite(p.maximumCredit)||p.maximumCredit<0))
      throw new Error('SEPIDYAR_IMPORT_CREDIT_INVALID');
  }
}
export async function planSepidyarContactSync(client:Sql,rows:SepidyarParty[],origin:string,username:string):Promise<SepidyarContactPlan>{
  validateRows(rows);
  const binding=tenantBinding(origin,username);
  const planned:SepidyarContactPlanRow[]=[];
  // Resolve every stable identity in one indexed lookup; avoid one DB round trip per party.
  const existing=rows.length?(await client.query(
    'SELECT id,source_system,external_id,accounting_code FROM crm.contacts WHERE external_id=ANY($1::text[]) OR accounting_code=ANY($2::text[]) ORDER BY id FOR UPDATE',
    [rows.map(p=>sourceId(binding,p.partyId)),rows.flatMap(p=>p.code?[p.code]:[])]
  )).rows:[];
  const byExternal=new Map<string,any[]>(),byCode=new Map<string,any[]>();
  for(const record of existing){
    for(const [key,map] of [[record.external_id,byExternal],[record.accounting_code,byCode]] as const){
      if(key==null)continue;
      const keyString=String(key),found=map.get(keyString)??[];
      found.push(record);map.set(keyString,found);
    }
  }
  for(const party of rows){
    const externalId=sourceId(binding,party.partyId);
    const matches=[...new Map([
      ...(byExternal.get(externalId)??[]),...(party.code?(byCode.get(party.code)??[]):[])
    ].map(record=>[record.id,record])).values()];
    const external=matches.filter(r=>r.external_id===externalId);
    const codeMatches=party.code?matches.filter(r=>r.accounting_code===party.code):[];
    let action:Action='create',reason:string|null=null,contactId:string|null=null;
    if(matches.length){
      if(matches.length===1&&external.length===1&&external[0].source_system==='sepidyar_v1'&&codeMatches.every(r=>r.id===external[0].id)){
        action='update';contactId=String(external[0].id);
      }else{
        action='conflict';
        reason=external.length?'external_identity_owned_by_other_source':codeMatches.length?'accounting_code_already_in_use':'multiple_contact_matches';
        contactId=matches.length===1?String(matches[0].id):null;
      }
    }
    planned.push({partyId:party.partyId,externalId,accountingCode:party.code,action,reason,contactId});
  }
  const digest=createHash('sha256').update(JSON.stringify({planned,profiles:rows})).digest('hex');
  return {digest,rows:planned,create:planned.filter(x=>x.action==='create').length,
    update:planned.filter(x=>x.action==='update').length,conflict:planned.filter(x=>x.action==='conflict').length};
}
export async function applySepidyarContactSync(client:Sql,rows:SepidyarParty[],origin:string,username:string,expectedDigest:string|undefined, options:{preserveExisting?:boolean;previousRows?:SepidyarParty[]}={}){
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
  await client.query('SELECT id FROM crm.schema_metadata WHERE id=1 FOR UPDATE');
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:sepidyar_login_contact_sync',0))");
  const plan=await planSepidyarContactSync(client,rows,origin,username);
  if((expectedDigest!==undefined||!options.preserveExisting)&&plan.digest!==expectedDigest)throw new Error('SEPIDYAR_IMPORT_PLAN_CHANGED');
  if(plan.conflict)throw new Error('SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW');
  const now=new Date().toISOString();
  const today=now.slice(0,10);
  let created=0,updated=0;
  for(let i=0;i<rows.length;i++){
    const p=rows[i],item=plan.rows[i],name=fullName(p),sourceType=normalizedType(p.partyType),type=sourceType!;
    const nationalId=p.economicCode||p.identificationCode;
    const city=[p.cityTitle,p.provinceTitle].filter(Boolean).join('، ')||null;
    const description=p.partyType?'Sepidyar party type: '+p.partyType:null;
    const credit=p.maximumCredit;
    if(item.action==='create'){
      const id='cnt-sepidyar-'+p.partyId+'-'+randomUUID();
      await client.query(`
        INSERT INTO crm.contacts (
          id,source_system,external_id,name,type,company_name,phone,email,customer_code,accounting_code,
          national_or_economic_id,city,address,description,owner,price_list_id,grade_code,
          payment_profile_default_method,payment_profile_cash_discount_percent,payment_profile_credit_limit,
          payment_profile_credit_used,payment_profile_credit_term_days,payment_profile_check_limit,
          payment_profile_check_max_days,payment_profile_active_checks_count,payment_profile_active_checks_amount,
          portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,
          created_at_date,raw_date,updated_at,accent_color,last_external_sync_at
        ) VALUES($1,'sepidyar_v1',$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12,'Sepidyar Sync',NULL,'E',
          'cash',0,$13,0,0,0,0,0,0,false,'','','not_created',$14,$15,$14,'teal',$14)`,
        [id,item.externalId,name,type,type==='company'?p.title:null,p.phone,p.email,p.code,nationalId,city,p.address,description,p.maximumCredit??0,now,today]);
      created++;
    }else if(item.action==='update'&&!options.preserveExisting){
      // Only source-owned fields are refreshed. CRM-managed price lists, grades,
      // owners, payment terms, portal settings and manually maintained fields stay intact.
      const previous=options.previousRows?.find(row=>row.partyId===p.partyId);
      const current=previous? (await client.query(`
        SELECT name,type,company_name,phone,email,customer_code,accounting_code,
          national_or_economic_id,city,address,description,payment_profile_credit_limit
        FROM crm.contacts WHERE id=$1 AND source_system='sepidyar_v1' AND external_id=$2 FOR UPDATE
      `,[item.contactId,item.externalId])).rows[0]:null;
      const previousName=previous?fullName(previous):null;
      const previousType=previous?normalizedType(previous.partyType):null;
      const previousNationalId=previous?(previous.economicCode||previous.identificationCode):null;
      const previousCity=previous?([previous.cityTitle,previous.provinceTitle].filter(Boolean).join('، ')||null):null;
      const previousDescription=previous?.partyType?'Sepidyar party type: '+previous.partyType:null;
      const refresh=(field:string,oldValue:unknown,newValue:unknown)=>!current||!previous||
        (String(current[field]??'')===String(oldValue??'')&&String(current[field]??'')!==String(newValue??''));
      const result=await client.query(`
        UPDATE crm.contacts SET
          name=CASE WHEN $15 THEN $2 ELSE name END,
          type=CASE WHEN $16 THEN $3 ELSE type END,
          company_name=CASE WHEN $17 THEN $4 ELSE company_name END,
          phone=CASE WHEN $18 THEN $5 ELSE phone END,
          email=CASE WHEN $19 THEN $6 ELSE email END,
          customer_code=CASE WHEN $20 THEN $7 ELSE customer_code END,
          accounting_code=CASE WHEN $21 THEN $7 ELSE accounting_code END,
          national_or_economic_id=CASE WHEN $22 THEN $8 ELSE national_or_economic_id END,
          city=CASE WHEN $23 THEN $9 ELSE city END,
          address=CASE WHEN $24 THEN $10 ELSE address END,
          description=CASE WHEN $25 THEN $11 ELSE description END,
          payment_profile_credit_limit=CASE WHEN $26 THEN COALESCE($12,payment_profile_credit_limit) ELSE payment_profile_credit_limit END,
          last_external_sync_at=$13,updated_at=CASE WHEN ($15 OR $16 OR $17 OR $18 OR $19 OR $20 OR $21 OR $22 OR $23 OR $24 OR $25 OR $26) THEN $13 ELSE updated_at END
        WHERE id=$1 AND source_system='sepidyar_v1' AND external_id=$14
      `,[item.contactId,name,type,type==='company'?p.title:null,p.phone,p.email,p.code,nationalId,city,p.address,description,credit,now,item.externalId,
        refresh('name',previousName,name),refresh('type',previousType,type),
        refresh('company_name',previous?.title??null,type==='company'?p.title:null),
        refresh('phone',previous?.phone??null,p.phone),refresh('email',previous?.email??null,p.email),
        refresh('customer_code',previous?.code??null,p.code),refresh('accounting_code',previous?.code??null,p.code),
        refresh('national_or_economic_id',previousNationalId,nationalId),refresh('city',previousCity,city),
        refresh('address',previous?.address??null,p.address),refresh('description',previousDescription,description),
        refresh('payment_profile_credit_limit',previous?.maximumCredit??0,credit)]);
      if(result.rowCount!==1)throw new Error('SEPIDYAR_IMPORT_UPDATE_LOST');
      updated++;
    }
  }
  if(created||updated){
    const revision=await client.query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1',[now]);
    if(revision.rowCount!==1)throw new Error('SEPIDYAR_IMPORT_REVISION_MISSING');
  }
  return {created,updated,total:rows.length,syncedAt:now};
}
