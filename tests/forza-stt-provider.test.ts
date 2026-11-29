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

test('the existing STT runtime is preserved but is not a Gisoo conversation promotion gate',()=>{
  const deploy=readFileSync(new URL('../ops/deploy-single-port-vps.sh',import.meta.url),'utf8');
  const runtime=readFileSync(new URL('../ops/Dockerfile.forza-stt-runtime',import.meta.url),'utf8');
  const canary=readFileSync(new URL('../ops/verify-single-port-canary.mjs',import.meta.url),'utf8');
  const bluegreen=readFileSync(new URL('../ops/deploy-main-bluegreen-vps.sh',import.meta.url),'utf8');
  const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');

  // Keep the existing optional STT runtime packaged; it is outside the
  // Gisoo/Qwen conversation promotion gate and is not reconfigured here.
  assert.ok(runtime.includes('vosk==0.3.45'));
  assert.ok(runtime.includes('Dibachain/Diba-STT'));
  assert.ok(runtime.includes('FORZA_STT_PROVIDER=avalai'));
  assert.ok(deploy.includes('docker build --progress=plain -t "$STT_IMAGE"'));
  assert.ok(deploy.includes('docker build --progress=plain --network=host -t "$STT_IMAGE"'));
  assert.ok(deploy.includes('STT_RUNTIME_KEY='));
  assert.ok(deploy.includes('docker image inspect "$STT_IMAGE"'));
  assert.ok(deploy.includes('test -d /opt/diba-stt/model/am'));
  assert.ok(runtime.includes('FROM python:3.11-bookworm AS python-runtime'));
  assert.ok(runtime.includes('FROM mwader/static-ffmpeg:8.1.2 AS ffmpeg-runtime'));
  assert.ok(runtime.includes('FROM node:22-bookworm'));
  assert.ok(runtime.includes('COPY --from=python-runtime /usr/local/ /usr/local/'));
  assert.ok(runtime.includes('COPY --from=ffmpeg-runtime /ffmpeg /usr/local/bin/ffmpeg'));
  assert.ok(runtime.includes('RUN --mount=type=cache,target=/root/.cache/pip'));
  assert.ok(runtime.includes('/opt/forza-pocket/bin/python -m pip --isolated check'));
  assert.ok(runtime.includes('--timeout 12 --retries 1 --prefer-binary'));
  assert.ok(runtime.includes('FORZA_STT_PYTHON=/opt/forza-pocket/bin/python'));
  assert.ok(deploy.includes('"$STT_IMAGE" node --import tsx server.ts'));

  assert.ok(!deploy.includes('PUBLIC_FORZA_STT_AVALAI_READY_DIBA_FALLBACK_OK'));
  assert.ok(!canary.includes('serverSttProvider'));
  assert.ok(!canary.includes('serverSttFallbackProvider'));
  assert.ok(canary.includes('FORZA_QWEN_GISOO_REALTIME_CANARY_OK'));

  // The old rotating-port implementation is unreachable; the dispatcher
  // always selects the single-port release script above.
  assert.ok(bluegreen.includes('SINGLE-PUBLISHED-APP-PORT DEPLOY'));
  assert.ok(bluegreen.includes('git -C "$APP" show "$EXPECTED:ops/deploy-single-port-vps.sh"'));

  assert.ok(server.includes('if(hasForzaDibaSttModel())'));
  assert.ok(server.includes("sttProviderUsed='diba-fallback'"));
  assert.equal(server.split('transcribeForzaDibaAudio(cleanAudioData').length - 1, 4);
});
