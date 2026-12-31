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

// Compare the previous verified source value with the current CRM value before
// applying an upstream edit. Unknown baseline and manual overrides win.
function sourceContactFields(p:SepidyarParty):Record<string,string|number|null>{
  const type=normalizedType(p.partyType)!;
  return {
    name:fullName(p),type,company_name:type==='company'?p.title:null,
    phone:p.phone,email:p.email,customer_code:p.code,accounting_code:p.code,
    national_or_economic_id:p.economicCode||p.identificationCode,
    city:[p.cityTitle,p.provinceTitle].filter(Boolean).join('، ')||null,
    address:p.address,payment_profile_credit_limit:p.maximumCredit??0,
  };
}

async function applyVerifiedSourceChanges(client:Sql,item:SepidyarContactPlanRow,previous:SepidyarParty,current:SepidyarParty,now:string){
  const before=sourceContactFields(previous),after=sourceContactFields(current);
  const values:unknown[]=[item.contactId,item.externalId,now];
  const sets:string[]=[],conditions:string[]=[];
  for(const field of Object.keys(before)){
    if(Object.is(before[field],after[field]))continue;
    // A missing upstream credit value does not authorize resetting a known limit.
    if(field==='payment_profile_credit_limit'&&current.maximumCredit===null)continue;
    const oldIndex=values.push(before[field]),newIndex=values.push(after[field]);
    const guard=`${field} IS NOT DISTINCT FROM $${oldIndex}`;
    sets.push(`${field}=CASE WHEN ${guard} THEN $${newIndex} ELSE ${field} END`);
    conditions.push(`(${guard})`);
  }
  if(!sets.length)return 0;
  const result=await client.query(
    `UPDATE crm.contacts SET ${sets.join(',')},last_external_sync_at=$3,updated_at=$3
      WHERE id=$1 AND source_system='sepidyar_v1' AND external_id=$2
      AND (${conditions.join(' OR ')})`,values);
  return result.rowCount??0;
}

export async function applySepidyarContactSync(client:Sql,rows:SepidyarParty[],origin:string,username:string,expectedDigest:string|undefined, options:{preserveExisting?:boolean;previousSourceRows?:SepidyarParty[]}={}){
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
  await client.query('SELECT id FROM crm.schema_metadata WHERE id=1 FOR UPDATE');
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:sepidyar_login_contact_sync',0))");
  const plan=await planSepidyarContactSync(client,rows,origin,username);
  if((expectedDigest!==undefined||!options.preserveExisting)&&plan.digest!==expectedDigest)throw new Error('SEPIDYAR_IMPORT_PLAN_CHANGED');
  if(plan.conflict)throw new Error('SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW');
  const now=new Date().toISOString();
  const today=now.slice(0,10);
  let created=0,updated=0;
  const previousById=new Map((options.previousSourceRows??[]).map(row=>[row.partyId,row]));
  for(let i=0;i<rows.length;i++){
    const p=rows[i],item=plan.rows[i],name=fullName(p),sourceType=normalizedType(p.partyType),type=sourceType!;
    const nationalId=p.economicCode||p.identificationCode;
    const city=[p.cityTitle,p.provinceTitle].filter(Boolean).join('، ')||null;
    // Sepidar party type is source-owned and stored in source_description; `description` is CRM-owned.
    const sourceDescription=p.partyType?'Sepidyar party type: '+p.partyType:null;
    const credit=p.maximumCredit;
    if(item.action==='create'){
      const id='cnt-sepidyar-'+p.partyId+'-'+randomUUID();
      await client.query(`
        INSERT INTO crm.contacts (
          id,source_system,external_id,name,type,company_name,phone,email,customer_code,accounting_code,
          national_or_economic_id,city,address,source_description,owner,price_list_id,grade_code,
          payment_profile_default_method,payment_profile_cash_discount_percent,payment_profile_credit_limit,
          payment_profile_credit_used,payment_profile_credit_term_days,payment_profile_check_limit,
          payment_profile_check_max_days,payment_profile_active_checks_count,payment_profile_active_checks_amount,
          portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,
          created_at_date,raw_date,updated_at,accent_color,last_external_sync_at
        ) VALUES($1,'sepidyar_v1',$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12,'Sepidyar Sync',NULL,'E',
          'cash',0,$13,0,0,0,0,0,0,false,'','','not_created',$14,$15,$14,'teal',$14)`,
        [id,item.externalId,name,type,type==='company'?p.title:null,p.phone,p.email,p.code,nationalId,city,p.address,sourceDescription,p.maximumCredit??0,now,today]);
      created++;
    }else if(item.action==='update'&&options.preserveExisting){
      const previous=previousById.get(p.partyId);
      if(previous)updated+=await applyVerifiedSourceChanges(client,item,previous,p,now);
    }else if(item.action==='update'&&!options.preserveExisting){
      // Only source-owned fields are refreshed. CRM-managed fields (description/notes, price lists,
      // grades, owners, payment terms, portal settings, manual data) are never written here.
      const result=await client.query(`
        UPDATE crm.contacts SET
          name=$2,type=$3,company_name=$4,phone=$5,email=$6,customer_code=$7,accounting_code=$7,
          national_or_economic_id=$8,city=$9,address=$10,source_description=$11,
          payment_profile_credit_limit=COALESCE($12,payment_profile_credit_limit),
          last_external_sync_at=$13,updated_at=$13
        WHERE id=$1 AND source_system='sepidyar_v1' AND external_id=$14
      `,[item.contactId,name,type,type==='company'?p.title:null,p.phone,p.email,p.code,nationalId,city,p.address,sourceDescription,credit,now,item.externalId]);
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
