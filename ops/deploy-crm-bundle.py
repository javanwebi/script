#!/usr/bin/env python3
"""Guarded code-only swap of the existing CRM bundle. Default mode never changes the host."""
import argparse, ctypes, hashlib, json, os, re, secrets, shutil, stat, subprocess, sys, tarfile, tempfile, time
from pathlib import Path, PurePosixPath
from urllib.request import build_opener, HTTPRedirectHandler
from urllib.parse import urlsplit, unquote

ROOT = Path('/opt/sanatpish')
CRM_ROOT = Path('/opt/sanatpish-review-17b7aee')
CRM_CONTAINER = 'sanatpish-crm-postgres-17b7aee'
CRM_BASE = '17b7aeeda018cfdeef5c583f97137ba1dbbaa51f'
LOCAL_HEALTH = 'http://127.0.0.1:3022/healthz'
HEX40 = re.compile(r'[a-f0-9]{40}\Z')
HEX64 = re.compile(r'[a-f0-9]{64}\Z')
WANTED = {'dist/index.html','dist/server.cjs','dist/release-revision.json'}
MAX_FILE = 64 * 1024 * 1024
MAX_SUM = 256 * 1024 * 1024

class Halt(RuntimeError):
    pass

def need(ok, message):
    if not ok:
        raise Halt(message)

def command(*args, deadline=12):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
                            timeout=deadline, text=True, env={**os.environ,'GIT_TERMINAL_PROMPT':'0'})
    if result.returncode:
        # Docker inspection and subprocess diagnostics can contain secrets. Never echo them.
        raise Halt(f'CHECK_COMMAND_FAILED:{Path(args[0]).name}')
    return result.stdout.strip()

def git_head(path):
    return command('git', '-C', str(path), 'rev-parse', 'HEAD')

def main_head():
    remote=command('git', '-C', str(ROOT), 'remote', 'get-url', 'origin')
    need(remote in {'git@github.com:javanwebi/script.git','ssh://git@github.com/javanwebi/script.git',
                    'https://github.com/javanwebi/script.git','https://github.com/javanwebi/script'}, 'UNEXPECTED_ORIGIN')
    line=command('git', '-C', str(ROOT), 'ls-remote', '--exit-code', 'origin', 'refs/heads/main').split()
    need(len(line)==2 and line[1]=='refs/heads/main' and HEX40.fullmatch(line[0]), 'UNVERIFIED_REMOTE_MAIN')
    return line[0]

def inspect_runtime(d):
    config=d.get('Config') or {}; host=d.get('HostConfig') or {}
    settings=d.get('NetworkSettings') or {}
    need(d.get('Name')=='/'+CRM_CONTAINER and (d.get('State') or {}).get('Running') is True, 'WRONG_CONTAINER_STATE')
    need(isinstance(d.get('Id'),str) and HEX64.fullmatch(d['Id']), 'UNVERIFIED_CONTAINER_ID')
    need(config.get('WorkingDir')=='/workspace/crm', 'UNEXPECTED_WORKDIR')
    args=' '.join((config.get('Entrypoint') or [])+(config.get('Cmd') or []))
    need(re.search(r'(?:^|[/ ])dist/server\.cjs(?:$|[ ;])',args) and
         not re.search(r'migrat|psql|db:apply|(?:npm|pnpm|yarn)\s+(?:run\s+)?build\b',args,re.I), 'UNSAFE_START_COMMAND')
    need(settings.get('Ports',{}).get('3000/tcp')==[{'HostIp':'127.0.0.1','HostPort':'3022'}], 'UNEXPECTED_PORT')
    need(len(settings.get('Networks') or {})==1 and not host.get('Privileged'), 'UNEXPECTED_CONTAINER_NETWORK_OR_PRIVILEGE')
    mounts=[m for m in d.get('Mounts',[]) if m.get('Destination')=='/workspace']
    need(len(mounts)==1 and mounts[0].get('Type')=='bind' and mounts[0].get('RW') is False and mounts[0].get('Source')==str(CRM_ROOT), 'UNEXPECTED_CRM_BIND')
    need(not any(m.get('Destination','').startswith('/workspace/crm/dist') for m in d.get('Mounts',[])), 'DIST_HAS_SEPARATE_MOUNT')
    env=dict(e.split('=',1) for e in config.get('Env',[]) if '=' in e)
    dedicated=env.get('DATABASE_SCHEMA')=='crm' and env.get('CRM_DATABASE_NAME')=='sanatpish_crm'
    shared=False
    if (env.get('DATABASE_SCHEMA')=='adopted' and env.get('CRM_SHARED_DATABASE_APPROVED')=='1'
        and env.get('CRM_DATABASE_NAME')=='postgres'):
        try:
            url=urlsplit(env.get('DATABASE_URL',''))
            shared=(url.scheme in ('postgres','postgresql') and bool(url.hostname)
                    and unquote(url.path)=='/postgres')
        except ValueError:
            shared=False
    need(env.get('CRM_RUNTIME_BACKEND')=='postgres' and env.get('DATA_BACKEND')=='postgres' and
         (dedicated or shared) and
         env.get('DATABASE_ENV')=='production' and env.get('DATABASE_SSL')=='require' and
         env.get('NODE_ENV')=='production' and env.get('CRM_PREVIEW_MODE')!='1', 'UNEXPECTED_CRM_RUNTIME')
    return d['Id']

def runtime_id():
    records=json.loads(command('docker','inspect',CRM_CONTAINER))
    need(isinstance(records,list) and len(records)==1, 'CONTAINER_AMBIGUOUS')
    return inspect_runtime(records[0])

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def healthy(revision=None, seconds=35):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            with build_opener(NoRedirect()).open(LOCAL_HEALTH,timeout=2) as response:
                data=json.loads(response.read(4096))
            if (data.get('ok') is True and data.get('service')=='sanatpish-crm' and data.get('mode')=='application' and
                (revision is None or data.get('revision')==revision)):
                return True
        except Exception:
            pass
        time.sleep(1)
    return False

def missing_release_marker_health(seconds=5):
    """Recognize only the observed, responding CRM with a missing release id.
    Network failures, other services, and unrelated unhealthy responses never qualify."""
    from urllib.error import HTTPError
    end=time.monotonic()+seconds
    expected={'ok':False,'service':'sanatpish-crm','mode':'application','revision':None}
    while time.monotonic()<end:
        try:
            with build_opener(NoRedirect()).open(LOCAL_HEALTH,timeout=2):
                pass
        except HTTPError as error:
            with error:
                try:
                    data=json.loads(error.read(4096))
                    if error.code==503 and isinstance(data,dict) and data.get('ok') is False and data==expected:
                        return True
                except (ValueError,OSError):
                    pass
        except Exception:
            pass
        time.sleep(1)
    return False

def verify_current_health(allow_recovery=False):
    if healthy(seconds=5):
        return False
    need(allow_recovery and missing_release_marker_health(),
         'CURRENT_CRM_UNHEALTHY')
    return True

def member_path(member):
    original=member.name
    path=PurePosixPath(original)
    need(not path.is_absolute() and not any(p in ('.','..') for p in original.split('/')) and
         path.parts and path.parts[0]=='dist' and not any(p.startswith('.') for p in path.parts) and
         not any(re.search(r'[^A-Za-z0-9_@.+ -]',p) for p in path.parts), 'UNSAFE_ARCHIVE_PATH')
    need(member.isdir() or member.isfile(), 'UNSAFE_ARCHIVE_MEMBER')
    return path

def verify_archive(archive, digest, revision, dest=None):
    need(HEX64.fullmatch(digest) and HEX40.fullmatch(revision), 'PINNED_HASHES_REQUIRED')
    with archive.open('rb') as raw:
        need(stat.S_ISREG(os.fstat(raw.fileno()).st_mode) and not archive.is_symlink() and
             os.fstat(raw.fileno()).st_size <= MAX_SUM, 'UNSAFE_ARCHIVE_INPUT')
        need(secrets.compare_digest(hashlib.file_digest(raw,'sha256').hexdigest(),digest), 'ARCHIVE_CHECKSUM_MISMATCH')
        raw.seek(0)
        seen=set(); regular=set(); size=0; marker=None
        with tarfile.open(fileobj=raw,mode='r:gz') as tar:
            for member in tar:
                path=member_path(member); name=str(path)
                need(name not in seen and len(seen)<15000,'DUPLICATE_OR_OVERSIZED_ARCHIVE')
                seen.add(name)
                target=dest.joinpath(*path.parts) if dest is not None else None
                if member.isdir():
                    if target is not None: target.mkdir(parents=True,exist_ok=True)
                    continue
                need(member.size<=MAX_FILE and path.name not in ('.env','credentials.json'),'UNSAFE_ARCHIVE_FILE')
                regular.add(name);size+=member.size
                need(size<=MAX_SUM,'ARCHIVE_TOO_LARGE')
                if name in WANTED: need(member.size>0,'EMPTY_REQUIRED_FILE')
                stream=tar.extractfile(member)
                need(stream is not None,'UNREADABLE_ARCHIVE_MEMBER')
                if name=='dist/release-revision.json':
                    need(member.size<=256,'INVALID_REVISION_MARKER')
                    data=stream.read();marker=json.loads(data)
                    if target is not None:
                        target.parent.mkdir(parents=True,exist_ok=True)
                        with target.open('xb') as f:f.write(data)
                elif target is not None:
                    target.parent.mkdir(parents=True,exist_ok=True)
                    with target.open('xb') as f:shutil.copyfileobj(stream,f)
        need(WANTED.issubset(regular),'MISSING_REQUIRED_BUILD_FILES')
        need(marker=={'scope':'sanatpish-crm','revision':revision},'ARCHIVE_REVISION_MISMATCH')

def exchange(a,b):
    fn=ctypes.CDLL(None,use_errno=True).renameat2
    fn.argtypes=(ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint)
    fn.restype=ctypes.c_int
    if fn(-100,os.fsencode(a),-100,os.fsencode(b),2)!=0:
        raise Halt('ATOMIC_EXCHANGE_FAILED')

def verify_adopted_bundle_contract(staged):
    """Fail closed before stopping the live CRM if its auth contract is incompatible.
    This checks known required bundle markers; successful login remains a separate release check."""
    server=(staged/'server.cjs').read_bytes()
    need(re.search(rb'SELECT\s+id,\s*auth_user_id,\s*email,\s*is_active\s+FROM\s+crm\.staff_users',server,re.I)
         and b'signInWithPassword' in server and b'auth_session_id' in server,
         'CRM_ADOPTED_SUPABASE_AUTH_CONTRACT_MISSING')
    index=(staged/'index.html').read_text(encoding='utf-8')
    need(not re.search(r"""(?:src|href)\s*=\s*["']/assets/""",index,re.I),
         'CRM_SUBPATH_ASSETS_INCOMPATIBLE')

def verify_runtime_bundle(cid,staged):
    records=json.loads(command('docker','inspect',cid))
    need(isinstance(records,list) and len(records)==1 and inspect_runtime(records[0])==cid,
         'RUNTIME_OR_MAIN_MOVED')
    env=dict(e.split('=',1) for e in records[0]['Config'].get('Env',[]) if '=' in e)
    if env.get('DATABASE_SCHEMA')=='adopted':
        verify_adopted_bundle_contract(staged)

def release(archive,digest,revision,allow_recovery=False):
    need(os.geteuid()==0,'ROOT_REQUIRED')
    import fcntl
    lock=Path('/run/lock/sanatpish-crm-code-only.lock')
    with lock.open('a') as f:
        try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise Halt('CRM_RELEASE_ALREADY_RUNNING')
        need(main_head()==revision,'TARGET_NOT_CURRENT_MAIN')
        cid=runtime_id()
        need(git_head(CRM_ROOT)==CRM_BASE,'CRM_BASE_CHANGED')
        parent=CRM_ROOT/'crm'; active=parent/'dist'
        need(parent.resolve()==parent and active.is_dir() and not active.is_symlink(),'UNEXPECTED_DIST_PATH')
        need(command('git','-C',str(CRM_ROOT),'ls-files','--','crm/dist')=='','DIST_IS_TRACKED')
        recovering=verify_current_health(allow_recovery)
        # A temporary sibling allows a single atomic exchange. It is not a second CRM.
        work=Path(tempfile.mkdtemp(prefix='.crm-release-tx-',dir=parent))
        keep_work=False
        try:
            staged=work/'dist'
            verify_archive(archive,digest,revision,work)
            verify_runtime_bundle(cid,staged)
            need(runtime_id()==cid and main_head()==revision,'RUNTIME_OR_MAIN_MOVED')
            if recovering:
                need(missing_release_marker_health(), 'CRM_RECOVERY_BASELINE_CHANGED')
            activate_staged(cid,active,staged,revision,recovering_missing_marker=recovering)
            keep_work=True
            print('CRM_RUNNING_LOOPBACK_REVISION='+revision)
            print('PREVIOUS_COMPILED_BUNDLE_RETAINED='+str(staged))
        except RollbackUnverified:
            keep_work=True
            print('CRM_ROLLBACK_REQUIRES_OPERATOR_PREVIOUS_BUNDLE_NOT_REMOVED='+str(staged),file=sys.stderr)
            raise
        finally:
            if not keep_work: shutil.rmtree(work)

class RollbackUnverified(Halt):
    pass

def activate_staged(cid, active, staged, revision, run=command, check=healthy, flip=exchange,
                    recovering_missing_marker=False, check_degraded=missing_release_marker_health):
    attempted_stop=False; swapped=False
    try:
        # The only service touched is the already-running CRM container.
        attempted_stop=True
        run('docker','stop','--time','15',cid,deadline=30)
        flip(active,staged);swapped=True
        run('docker','start',cid,deadline=25)
        need(check(revision), 'NEW_CRM_HEALTH_OR_REVISION_FAILED')
    except BaseException as original:
        try:
            if swapped:
                rollback_records=json.loads(run('docker','inspect',cid))
                if rollback_records[0].get('State',{}).get('Running'):
                    run('docker','stop','--time','15',cid,deadline=30)
                flip(active,staged)
            if attempted_stop:
                run('docker','start',cid,deadline=25)
                if recovering_missing_marker:
                    need(check() or check_degraded(seconds=35), 'CRM_ROLLBACK_BASELINE_UNVERIFIED')
                    print('CRM_PREVIOUS_BUNDLE_RESTORED_FROM_RECOVERY_ATTEMPT',file=sys.stderr)
                else:
                    need(check(), 'CRM_ROLLBACK_HEALTH_UNVERIFIED')
                    print('CRM_PREVIOUS_BUNDLE_RESTORED',file=sys.stderr)
        except BaseException as rollback_error:
            raise RollbackUnverified('CRM_ROLLBACK_UNVERIFIED') from rollback_error
        raise original

def probe_current_crm(allow_recovery=False):
    need(os.geteuid()==0,'ROOT_REQUIRED')
    runtime_id()
    need(git_head(CRM_ROOT)==CRM_BASE,'CRM_BASE_CHANGED')
    recovering=verify_current_health(allow_recovery)
    status='CRM_PROBE_RECOVERY_ELIGIBLE_MISSING_REVISION' if recovering else 'CRM_PROBE_OK'
    print(status+' container='+CRM_CONTAINER+' base='+CRM_BASE+' port=3022')

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--probe',action='store_true')
    parser.add_argument('--artifact',type=Path)
    parser.add_argument('--sha256')
    parser.add_argument('--revision')
    parser.add_argument('--apply-crm-only',action='store_true')
    parser.add_argument('--recover-missing-release-marker',action='store_true',
                        help='Explicitly recover the verified CRM responding with 503 and no release revision; new release must be healthy')
    o=parser.parse_args()
    try:
        if o.probe:
            need(not (o.artifact or o.sha256 or o.revision or o.apply_crm_only),'PROBE_CANNOT_APPLY')
            probe_current_crm(o.recover_missing_release_marker)
            return 0
        need(not o.recover_missing_release_marker or o.apply_crm_only,'RECOVERY_REQUIRES_APPLY_OR_PROBE')
        need(o.artifact is not None and o.sha256 and o.revision,'PINNED_ARTIFACT_AND_HASH_REQUIRED')
        verify_archive(o.artifact,o.sha256,o.revision)
        if o.apply_crm_only: release(o.artifact,o.sha256,o.revision,o.recover_missing_release_marker)
        else: print('CRM_ARTIFACT_VERIFIED_ONLY='+o.revision)
        return 0
    except (Halt,OSError,ValueError,TypeError,tarfile.TarError,subprocess.TimeoutExpired) as e:
        print(str(e) if isinstance(e,Halt) else 'CRM_RELEASE_INPUT_OR_HOST_CHECK_FAILED',file=sys.stderr)
        return 1

if __name__=='__main__': sys.exit(main())
