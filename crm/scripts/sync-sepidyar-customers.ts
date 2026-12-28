import { database, transaction } from '../../server/db/connection.ts';
import { fetchAllSepidyarCustomers, SepidyarLoginError } from '../server/sepidyarLoginClient.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from '../server/sepidyarContactSync.ts';

function readLine(label:string):Promise<string>{
  return new Promise((resolve,reject)=>{
    process.stdout.write(label);
    let value='';
    const onData=(chunk:Buffer)=>{
      for(const byte of chunk){
        if(byte===3){cleanup();reject(new Error('CANCELLED'));return;}
        if(byte===10||byte===13){cleanup();process.stdout.write('\n');resolve(value);return;}
        if(byte===127||byte===8){value=value.slice(0,-1);continue;}
        if(byte>=32&&byte<=126)value+=String.fromCharCode(byte);
      }
    };
    const cleanup=()=>{process.stdin.off('data',onData);if(process.stdin.isTTY)process.stdin.setRawMode(false);};
    if(!process.stdin.isTTY){reject(new Error('INTERACTIVE_TERMINAL_REQUIRED'));return;}
    process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('data',onData);
  });
}
async function readSecret(label:string):Promise<string>{
  process.stdout.write(label);
  return new Promise((resolve,reject)=>{
    let value='';
    const onData=(chunk:Buffer)=>{
      for(const byte of chunk){
        if(byte===3){cleanup();reject(new Error('CANCELLED'));return;}
        if(byte===10||byte===13){cleanup();process.stdout.write('\n');resolve(value);return;}
        if(byte===127||byte===8){value=value.slice(0,-1);continue;}
        if(byte>=32&&byte<=126)value+=String.fromCharCode(byte);
      }
    };
    const cleanup=()=>{process.stdin.off('data',onData);if(process.stdin.isTTY)process.stdin.setRawMode(false);};
    if(!process.stdin.isTTY){reject(new Error('INTERACTIVE_TERMINAL_REQUIRED'));return;}
    process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('data',onData);
  });
}
async function main(){
  const apply=process.argv.includes('--apply');
  const digestArgument=process.argv.find(arg=>arg.startsWith('--digest='));
  const approvedDigest=digestArgument?.slice('--digest='.length);
  if(apply&&!/^[a-f0-9]{64}$/.test(approvedDigest??''))throw new Error('SEPIDYAR_IMPORT_REVIEW_DIGEST_REQUIRED');
  if(!apply&&digestArgument)throw new Error('SEPIDYAR_IMPORT_DIGEST_WITHOUT_APPLY');
  const origin=process.env.SEPIDYAR_GATEWAY_ORIGIN||'http://78.39.83.109:8585';
  const username=await readLine('Sepidyar username: ');
  const password=await readSecret('Sepidyar password (hidden): ');
  try{
    const rows=await fetchAllSepidyarCustomers({
      origin,username,password,
      allowInsecureHttpForTesting:process.env.CRM_SEPIDYAR_ALLOW_INSECURE_HTTP_TEST==='1'
    });
    const plan=await transaction(client=>planSepidyarContactSync(client,rows,origin,username));
    process.stdout.write([
      'LOGIN_AND_READ: SUCCESS',
      'CUSTOMERS_READ: '+rows.length,
      'WILL_CREATE: '+plan.create,
      'WILL_UPDATE: '+plan.update,
      'CONFLICTS: '+plan.conflict,
      'REVIEW_DIGEST: '+plan.digest,
      'PARTY_TYPE_COUNTS: '+JSON.stringify(rows.reduce((acc,row)=>{const key=row.partyType??'null';acc[key]=(acc[key]??0)+1;return acc;},{} as Record<string,number>)),
      'TITLE_PRESENT: '+rows.filter(row=>Boolean(row.title)).length,
      'MODE: '+(apply?'APPLY':'DRY_RUN'),
    ].join('\n')+'\n');
    if(!apply){
      process.stdout.write('NO_DATABASE_CHANGES. Re-run with --apply --digest=<REVIEW_DIGEST> only after reviewing this plan.\n');
      return;
    }
    if(plan.conflict)throw new Error('SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW');
    if(plan.digest!==approvedDigest)throw new Error('SEPIDYAR_IMPORT_PLAN_CHANGED');
    const result=await transaction(client=>applySepidyarContactSync(client,rows,origin,username,plan.digest));
    process.stdout.write('DATABASE_SYNC: SUCCESS\\nCREATED: '+result.created+'\nUPDATED: '+result.updated+'\nTOTAL: '+result.total+'\n');
  }finally{
    await database().end();
  }
}
main().catch(error=>{
  const code=error instanceof SepidyarLoginError?error.code:
    error instanceof Error&&/^[A-Z0-9_]+$/.test(error.message)?error.message:'SEPIDYAR_SYNC_FAILED';
  process.stderr.write('SEPIDYAR_SYNC_ERROR: '+code+'\n');
  process.exitCode=1;
});
