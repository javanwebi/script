// Read-only customer source profile. Keep source values separate from CRM
// overrides, and never expose unrelated parties or unrecognized gateway fields.
type Sql={query(sql:string,values?:unknown[]):Promise<{rows:any[]}>};
const SHARED_FIELDS=[
  'partyId','type','name','lastName','title','code','economicCode','identificationCode','registrationCode',
  'website','email','phone','address','zipCode','cityTitle','provinceTitle','locationRef','dlRef',
  'isInBlacklist','isVendor','isBroker','isEmployee','isCustomer','customerGroupingRef',
  'customerCategoryForTax','vendorGroupingRef','brokerGroupingRef','birthDate','marriageDate'
] as const;
const FINANCIAL_FIELDS=[
  'discountRate','maximumCredit','hasCredit','creditCheckingType','brokerCommissionRate',
  'brokerOpeningBalance','brokerOpeningBalanceType'
] as const;
const PHONE_FIELDS=['partyPhoneId','partyRef','isMain','type','phone'] as const;
const ADDRESS_FIELDS=['partyAddressId','partyRef','isMain','type','address','locationRef','zipCode','title','cityTitle','provinceTitle'] as const;
type Scalar=string|number|boolean|null;
export function projectSourceFields(value:unknown,keys:readonly string[]):Record<string,Scalar>{
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const raw=value as Record<string,unknown>,result:Record<string,Scalar>={};
  for(const key of keys){
    if(!Object.prototype.hasOwnProperty.call(raw,key))continue;
    const field=raw[key];
    if(field===null||typeof field==='string'||typeof field==='boolean'||(typeof field==='number'&&Number.isFinite(field)))
      result[key]=field as Scalar;
  }
  return result;
}
export async function readSepidyarV1CustomerProfile(client:Sql,binding:string,partyRef:string,financials:boolean){
  const result=await client.query(`
    SELECT s.resource,s.read_at,COALESCE((
      SELECT jsonb_agg(p.value) FROM jsonb_array_elements(s.rows) p(value)
      WHERE p.value->>(CASE WHEN s.resource='customers' THEN 'partyId' ELSE 'partyRef' END)=$2
    ),'[]'::jsonb) AS records
    FROM crm.sepidyar_v1_sync_snapshots s
    WHERE s.source_binding=$1 AND s.resource IN ('customers','partyPhones','partyAddresses')
  `,[binding,partyRef]);
  const byResource=new Map(result.rows.map(row=>[String(row.resource),row]));
  const customers=byResource.get('customers'),phones=byResource.get('partyPhones'),addresses=byResource.get('partyAddresses');
  const customer=Array.isArray(customers?.records)?customers.records[0]:null;
  return {
    status:!customers?'pending':customer?'ok':'missing_in_source',
    customer:customer?projectSourceFields(customer,financials?[...SHARED_FIELDS,...FINANCIAL_FIELDS]:SHARED_FIELDS):null,
    phones:Array.isArray(phones?.records)?phones.records.map((row:unknown)=>projectSourceFields(row,PHONE_FIELDS)):[],
    addresses:Array.isArray(addresses?.records)?addresses.records.map((row:unknown)=>projectSourceFields(row,ADDRESS_FIELDS)):[],
    readAt:customers?.read_at??null,
    phonesReadAt:phones?.read_at??null,
    addressesReadAt:addresses?.read_at??null
  };
}
