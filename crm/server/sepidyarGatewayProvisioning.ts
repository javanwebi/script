import { lstatSync, readFileSync } from 'node:fs';
import { crmRuntimeDatabaseMode } from './postgresConfig.ts';
import { readSepidyarGatewayConfig } from './sepidyarGateway.ts';

const configPath = '/workspace/.sepidyar-gateway-config.json';
type Reason = 'ready' | 'not-configured' | 'invalid-config' | 'secure-transport-required' | 'runtime-disabled';
type Status = {enabled:boolean; reason:Reason; origin?:string};
type Provisioning = {status:Status; env:NodeJS.ProcessEnv | null};
function disabled(reason: Reason): Provisioning { return {status:{enabled:false,reason},env:null}; }

export function approvedSepidyarGatewayProvisioning(env:NodeJS.ProcessEnv, config:unknown):Provisioning {
  if (env.NODE_ENV!=='production' || env.CRM_RUNTIME_BACKEND!=='postgres' ||
      env.DATA_BACKEND!=='postgres' || !crmRuntimeDatabaseMode(env) ||
      env.CRM_PREVIEW_MODE==='1' || !env.DATABASE_ENV) return disabled('runtime-disabled');
  if (config===undefined) return disabled('not-configured');
  if (!config || typeof config!=='object' || Array.isArray(config)) return disabled('invalid-config');
  const c=config as Record<string,unknown>;
  if (Object.keys(c).some(k=>!['version','enabled','origin','apiKeyHeader'].includes(k)) ||
      c.version!==1 || c.enabled!==true || typeof c.origin!=='string' || typeof c.apiKeyHeader!=='string')
    return disabled('invalid-config');
  try {
    const url=new URL(c.origin);
    if(url.protocol!=='https:' && !(url.protocol==='http:'&&url.origin==='http://78.39.83.109:8585'))return disabled('secure-transport-required');
    const next={...env,CRM_SEPIDYAR_GATEWAY_PROBE:'1',CRM_SEPIDYAR_GATEWAY_PROTOCOL:'gateway-v1',
      CRM_SEPIDYAR_GATEWAY_ORIGIN:c.origin,CRM_SEPIDYAR_GATEWAY_KEY_HEADER:c.apiKeyHeader};
    const settings=readSepidyarGatewayConfig(next);
    if(!settings)return disabled('invalid-config');
    return {status:{enabled:true,reason:'ready',origin:settings.origin},env:next};
  }catch{return disabled('invalid-config');}
}

// Same host-admin trust boundary as native Sepidar. Never accept a URL or
// API-key header from the browser and never store the credentials in this file.
export function readSepidyarGatewayProvisioning(env:NodeJS.ProcessEnv):Provisioning {
  try {
    const stat=lstatSync(configPath);
    if(!stat.isFile()||stat.uid!==0||(stat.mode&0o022)!==0||stat.size>4096)
      return disabled('invalid-config');
    return approvedSepidyarGatewayProvisioning(env,JSON.parse(readFileSync(configPath,'utf8')));
  }catch(error){
    return disabled((error as NodeJS.ErrnoException)?.code==='ENOENT'?'not-configured':'invalid-config');
  }
}
