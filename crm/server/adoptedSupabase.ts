import {createClient,type Session} from '@supabase/supabase-js';
import type {IncomingMessage,ServerResponse} from 'node:http';
// CRM and the public site share verified identities, not browser cookies. Keep CRM logout and refresh isolated.
const error=(status:number,message:string)=>Object.assign(new Error(message),{status});
function client(){const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;if(!url || !key)throw error(503,'اتصال Supabase Auth هنوز کامل نشده است.');return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});}
function adminClient(){const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url || !key)throw error(503,'کلید مدیریتی Supabase در سمت سرور پیکربندی نشده است.');return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});}
export async function signInSupabaseWithPassword(email:string,password:string){return client().auth.signInWithPassword({email,password});}
export async function verifySupabaseAccessToken(accessToken:string){return client().auth.getUser(accessToken);}
export async function signOutSupabaseSession(accessToken:string,refreshToken:string){const sdk=client();const restored=await sdk.auth.setSession({access_token:accessToken,refresh_token:refreshToken});if(restored.error)return restored;return sdk.auth.signOut({scope:'local'});}
export async function updateSupabasePassword(accessToken:string,refreshToken:string,password:string){const sdk=client();const restored=await sdk.auth.setSession({access_token:accessToken,refresh_token:refreshToken});if(restored.error)return {data:null,error:restored.error};return sdk.auth.updateUser({password});}
export async function createSupabaseAuthUser(input:any){return adminClient().auth.admin.createUser(input);}
export async function updateSupabaseAuthUserById(userId:string,input:any){return adminClient().auth.admin.updateUserById(userId,input);}
export async function deleteSupabaseAuthUser(userId:string){return adminClient().auth.admin.deleteUser(userId);}
const cookie=(req:IncomingMessage,name:string)=>(req.headers.cookie || '').split(';').map(value=>value.trim()).find(value=>value.startsWith(name+'='))?.slice(name.length+1);
export function setSupabaseAuthCookies(req:IncomingMessage,res:ServerResponse,session:Session|null){
 const secure=process.env.NODE_ENV==='production'?'; Secure':'';
 const values=[
  `sp_crm_access=${session?.access_token || ''}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${session?.expires_in || 0}${secure}`,
  `sp_crm_refresh=${session?.refresh_token || ''}; Path=/api; HttpOnly; SameSite=Lax${session ? '' : '; Max-Age=0'}${secure}`,
 ];
 res.setHeader('Set-Cookie',values);
 req.headers.cookie=[...(req.headers.cookie || '').split(';').filter(value=>!/^\s*sp_crm_(access|refresh)=/.test(value)),`sp_crm_access=${session?.access_token || ''}`,`sp_crm_refresh=${session?.refresh_token || ''}`].join(';');
}
export async function refreshAuth(req:IncomingMessage,res:ServerResponse,force=false){
 const token=cookie(req,'sp_crm_access'),refresh=cookie(req,'sp_crm_refresh');
 if(!refresh)return;
 // Do not call Supabase getUser here: requireStaffAuth immediately performs
 // the authoritative getUser verification. Decode exp only as an untrusted
 // refresh hint, never as authentication. This removes one network round-trip
 // from every ordinary CRM API request while retaining signature verification.
 if(token && !force){
  try{
   const parts=token.split('.');
   if(parts.length===3){
    const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
    if(Number.isFinite(claims.exp) && claims.exp*1000>Date.now()+60_000)return;
   }
  }catch{/* Invalid or unreadable token: attempt refresh, then normal verification. */}
 }
 const result=await client().auth.refreshSession({refresh_token:refresh});
 if(!result.error && result.data.session)setSupabaseAuthCookies(req,res,result.data.session);
}
