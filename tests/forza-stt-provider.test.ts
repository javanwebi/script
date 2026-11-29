import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectForzaSttProvider} from '../server/ai/forzaSttProvider';
import {applyPrivateForzaConfig} from '../server/ai/privateForzaConfig';

test('xKiro chat and TTS keys are never interpreted as Gemini STT keys',()=>{
  const selection=selectForzaSttProvider({
    FORZA_VOICE_PROVIDER:'xkiro',
    FORZA_DESK_PROVIDER:'xkiro',
    XKIRO_API_KEY:'test-xkiro-key',
    AI_FORZA_API_KEY:'legacy-non-gemini-key',
    'ai-forza':'legacy-alias-value',
    GEMINI_API_KEY:'old-unrelated-setting',
  });
  assert.deepEqual(selection,{provider:'none',reason:'not_configured'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'xkiro',XKIRO_API_KEY:'test-key'}),
    {provider:'none',reason:'unsupported_provider'});
});

test('Gemini STT requires explicit opt-in and a dedicated Gemini credential',()=>{
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'gemini',XKIRO_API_KEY:'test'}),
    {provider:'none',reason:'missing_gemini_key'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'gemini',GEMINI_API_KEY:'MY_GEMINI_API_KEY'}),
    {provider:'none',reason:'missing_gemini_key'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'browser',GEMINI_API_KEY:'old-key'}),
    {provider:'none',reason:'disabled'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'gemini',FORZA_STT_GEMINI_API_KEY:'dedicated-key'}),
    {provider:'gemini',key:'dedicated-key',reason:'configured'});
});

test('AvalAI GPT-Transcribe requires its dedicated key and falls back to bundled Diba if it is missing',()=>{
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'avalai'}),
    {provider:'none',reason:'missing_avalai_key'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'avalai',AVALAI_API_KEY:'YOUR_AVALAI_API_KEY'}),
    {provider:'none',reason:'missing_avalai_key'});
  assert.deepEqual(selectForzaSttProvider({
    FORZA_STT_PROVIDER:'avalai',
    FORZA_STT_DIBA_MODEL_PATH:'/opt/diba-stt/model',
  }),{provider:'diba',modelPath:'/opt/diba-stt/model',reason:'avalai_key_missing_fallback'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'avalai',AVALAI_API_KEY:'private-avalai-key'}),
    {provider:'avalai',key:'private-avalai-key',model:'gpt-transcribe',reason:'configured'});
});

test('legacy AI_FORZA_API_KEY and ai-forza cannot silently enable Gemini STT',()=>{
  assert.deepEqual(selectForzaSttProvider({
    FORZA_STT_PROVIDER:'gemini',
    AI_FORZA_API_KEY:'unrelated-key',
    'ai-forza':'other-key',
  }),{provider:'none',reason:'missing_gemini_key'});
});

test('Diba Persian STT is the local default only when the server model is bundled',()=>{
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_DIBA_MODEL_PATH:'/opt/diba-stt/model'}),
    {provider:'diba',modelPath:'/opt/diba-stt/model',reason:'configured'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'diba'}),
    {provider:'none',reason:'model_missing'});
  assert.deepEqual(selectForzaSttProvider({FORZA_STT_PROVIDER:'disabled',FORZA_STT_DIBA_MODEL_PATH:'/opt/diba-stt/model'}),
    {provider:'none',reason:'disabled'});
});

test('private config preserves AvalAI as primary and the bundled Diba fallback runtime',()=>{
  const env:Record<string,string|undefined>={
    FORZA_STT_PROVIDER:'avalai',
    FORZA_STT_DIBA_MODEL_PATH:'/opt/diba-stt/model',
    FORZA_STT_PYTHON:'/opt/forza-pocket/bin/python',
    FORZA_STT_WORKERS:'2',
  };
  applyPrivateForzaConfig(env,{
    FORZA_STT_PROVIDER:'none',
    FORZA_STT_DIBA_MODEL_PATH:'/missing/model',
    FORZA_STT_PYTHON:'/missing/python',
    FORZA_STT_WORKERS:'0',
    FORZA_VOICE_PROVIDER:'avalai',
    AVALAI_API_KEY:'private-key',
  });
  assert.equal(env.FORZA_STT_PROVIDER,'avalai');
  assert.equal(env.FORZA_STT_DIBA_MODEL_PATH,'/opt/diba-stt/model');
  assert.equal(env.FORZA_STT_PYTHON,'/opt/forza-pocket/bin/python');
  assert.equal(env.FORZA_STT_WORKERS,'2');
  assert.equal(env.FORZA_VOICE_PROVIDER,'avalai');
  assert.equal(env.AVALAI_API_KEY,'private-key');

  const nonBundledEnv:Record<string,string|undefined>={};
  applyPrivateForzaConfig(nonBundledEnv,{FORZA_STT_PROVIDER:'gemini'});
  assert.equal(nonBundledEnv.FORZA_STT_PROVIDER,'gemini');
});

test('the real VPS runtime selects AvalAI STT and requires a ready Diba fallback',()=>{
  const deploy=readFileSync(new URL('../ops/deploy-single-port-vps.sh',import.meta.url),'utf8');
  const runtime=readFileSync(new URL('../ops/Dockerfile.forza-stt-runtime',import.meta.url),'utf8');
  const canary=readFileSync(new URL('../ops/verify-single-port-canary.mjs',import.meta.url),'utf8');
  const bluegreen=readFileSync(new URL('../ops/deploy-main-bluegreen-vps.sh',import.meta.url),'utf8');
  const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
  assert.match(runtime,/vosk==0\.3\.45/);
  assert.match(runtime,/Dibachain\/Diba-STT/);
  assert.match(runtime,/FORZA_STT_PROVIDER=avalai/);
  assert.match(deploy,/docker build --progress=plain -t "\$STT_IMAGE"/);
  assert.match(deploy,/docker build --progress=plain --network=host -t "\$STT_IMAGE"/);
  assert.match(deploy,/STT_RUNTIME_KEY=.*sha256sum/);
  assert.match(deploy,/docker image inspect "\$STT_IMAGE"/);
  assert.match(deploy,/command -v ffmpeg/);
  assert.match(deploy,/test -d \/opt\/diba-stt\/model\/am/);
  assert.match(runtime,/FROM python:3\.11-bookworm AS python-runtime/);
  assert.match(runtime,/FROM mwader\/static-ffmpeg:8\.1\.2 AS ffmpeg-runtime/);
  assert.match(runtime,/FROM node:22-bookworm/);
  assert.match(runtime,/COPY --from=python-runtime \/usr\/local\/ \/usr\/local\//);
  assert.match(runtime,/COPY --from=ffmpeg-runtime \/ffmpeg \/usr\/local\/bin\/ffmpeg/);
  assert.doesNotMatch(runtime,/(?:RUN|&&|;)\s*apt-get\b/);
  assert.match(runtime,/RUN --mount=type=cache,target=\/root\/\.cache\/pip/);
  assert.doesNotMatch(runtime,/--no-cache-dir/);
  assert.match(runtime,/\/opt\/forza-pocket\/bin\/python -m pip --isolated check/);
  assert.match(runtime,/pip --isolated install/);
  assert.match(runtime,/--timeout 12 --retries 1 --prefer-binary/);
  assert.ok(runtime.includes('https://mirrors.aliyun.com/pypi/simple'));
  assert.ok(runtime.includes('https://pypi.tuna.tsinghua.edu.cn/simple'));
  assert.ok(runtime.includes('https://mirrors.ustc.edu.cn/pypi/simple'));
  assert.ok(runtime.includes('https://pypi.org/simple'));
  assert.ok(runtime.includes('test "$installed" -eq 1'));
  assert.match(runtime,/import vosk, cffi/);
  assert.match(runtime,/node --version/);
  assert.match(runtime,/FORZA_STT_PYTHON=\/opt\/forza-pocket\/bin\/python/);
  assert.match(deploy,/"\$STT_IMAGE" node --import tsx server\.ts/);
  assert.doesNotMatch(deploy,/node:22-bookworm node --import tsx server\.ts/);
  assert.match(deploy,/FORZA_STT_PROVIDER=avalai/);
  assert.match(canary,/assert\.equal\(stt\?\.serverSttProvider, "avalai"\)/);
  assert.match(canary,/assert\.equal\(stt\?\.serverSttReady, true\)/);
  assert.match(canary,/assert\.equal\(stt\?\.serverSttFallbackProvider, "diba"\)/);
  assert.match(canary,/assert\.equal\(stt\?\.serverSttFallbackReady, true, "FORZA_STT_DIBA_FALLBACK_NOT_READY"\)/);
  assert.match(bluegreen,/info\.get\('serverSttProvider'\) == 'avalai'/);
  assert.match(bluegreen,/stt_info\.get\('serverSttProvider'\) == 'avalai'/);
  assert.match(bluegreen,/serverSttFallbackProvider/);
  assert.match(server,/if\(hasForzaDibaSttModel\(\)\)/);
  assert.match(server,/sttProviderUsed='diba-fallback'/);
  assert.equal((server.match(/transcribeForzaDibaAudio\(cleanAudioData/g)||[]).length,4);
});
