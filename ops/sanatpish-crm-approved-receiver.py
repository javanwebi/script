#!/usr/bin/python3
"""Root-owned receiver. Accept only the exact GitHub Actions ZIP from a successful main build."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zipfile import ZipFile, BadZipFile

DRIVER='/usr/local/sbin/sanatpish-crm-bundle.py'
REPO='javanwebi/script'
API='https://api.github.com/repos/'+REPO
MAX=256*1024*1024
HEX=re.compile(r'[a-f0-9]{64}')
NUM=re.compile(r'[1-9][0-9]{0,15}')

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def github_metadata(path):
    with build_opener(NoRedirect()).open(Request(API+path,headers={
        'Accept':'application/vnd.github+json','User-Agent':'Sanatpish-CRM-Release-Receiver'
    }),timeout=10) as response:
        raw=response.read(512*1024+1)
        if len(raw)>512*1024: raise ValueError('CRM_METADATA_TOO_LARGE')
        data=json.loads(raw)
    if not isinstance(data,dict): raise ValueError('CRM_METADATA_INVALID')
    return data

def trusted_digest(revision, run_id, artifact_id, fetch=github_metadata):
    if (not re.fullmatch(r'[a-f0-9]{40}',revision) or not NUM.fullmatch(run_id) or not NUM.fullmatch(artifact_id)):
        raise ValueError('CRM_RELEASE_IDS_INVALID')
    branch=fetch('/branches/main')
    run=fetch('/actions/runs/'+run_id)
    artifact=fetch('/actions/artifacts/'+artifact_id)
    linked=artifact.get('workflow_run') or {}
    digest=artifact.get('digest')
    if ((branch.get('commit') or {}).get('sha')!=revision or run.get('id')!=int(run_id) or
        run.get('head_sha')!=revision or run.get('head_branch')!='main' or
        run.get('path')!='.github/workflows/crm-sepidar-scoped-release.yml' or
        run.get('name')!='CRM Sepidar scoped release verification' or
        run.get('event') not in ('push','workflow_dispatch') or run.get('conclusion')!='success' or
        (run.get('head_repository') or {}).get('full_name')!=REPO or
        artifact.get('id')!=int(artifact_id) or artifact.get('expired') is not False or
        artifact.get('name')!='sanatpish-crm-scoped-'+revision or
        linked.get('id')!=int(run_id) or linked.get('head_sha')!=revision or linked.get('head_branch')!='main' or
        not isinstance(digest,str) or not re.fullmatch(r'sha256:[a-f0-9]{64}',digest) or
        not isinstance(artifact.get('size_in_bytes'),int) or not 1<=artifact['size_in_bytes']<=MAX):
        raise ValueError('CRM_GITHUB_BUILD_OR_ARTIFACT_UNVERIFIED')
    return digest[7:],artifact['size_in_bytes']

def unpack(archive, directory, revision):
    bundle='sanatpish-crm-'+revision+'.tgz'
    with ZipFile(archive) as z:
        members=z.infolist()
        if len(members)!=2 or {x.filename for x in members}!={bundle,bundle+'.sha256'}:
            raise ValueError('CRM_UNEXPECTED_ARTIFACT_CONTENTS')
        def check(name, cap):
            info=z.getinfo(name)
            if info.is_dir() or stat.S_ISLNK(info.external_attr>>16) or not 1<=info.file_size<=cap:
                raise ValueError('CRM_ARTIFACT_UNSAFE_MEMBER')
            return info
        check(bundle,MAX)
        check(bundle+'.sha256',512)
        with z.open(bundle+'.sha256') as checksum:
            line=checksum.read(513).decode('ascii').strip()
        match=re.fullmatch(r'([a-f0-9]{64})[ \t]+'+re.escape(bundle),line)
        if not match: raise ValueError('CRM_ARTIFACT_CHECKSUM_LINE_INVALID')
        out=directory/bundle
        with z.open(bundle) as src,out.open('xb') as dst: shutil.copyfileobj(src,dst,1024*1024)
        return out,match[1]

def main():
    if os.geteuid()!=0: return 2
    env={'PATH':'/usr/bin:/bin','HOME':'/root','LANG':'C.UTF-8'}
    if sys.argv[1:]==['--probe']:
        return subprocess.run(['/usr/bin/python3',DRIVER,'--probe'],check=False,env=env).returncode
    if len(sys.argv)!=4: return 2
    revision,run_id,artifact_id=sys.argv[1:]
    os.umask(0o077)
    try:
        # Metadata is fetched independently from public GitHub, not supplied by the SSH client.
        digest,max_bytes=trusted_digest(revision,run_id,artifact_id)
        with tempfile.TemporaryDirectory(prefix='sanatpish-crm-incoming-') as name:
            directory=Path(name);archive=directory/'artifact.zip';sha=hashlib.sha256();count=0
            with archive.open('xb') as f:
                while data:=sys.stdin.buffer.read(1024*1024):
                    count+=len(data)
                    if count>max_bytes: raise ValueError('CRM_TRANSFER_TOO_LARGE')
                    sha.update(data)
                    f.write(data)
            if count!=max_bytes or not hmac.compare_digest(sha.hexdigest(),digest):
                raise ValueError('CRM_GITHUB_ARTIFACT_DIGEST_MISMATCH')
            bundle,bundle_digest=unpack(archive,directory,revision)
            return subprocess.run(['/usr/bin/python3',DRIVER,'--artifact',str(bundle),'--sha256',bundle_digest,
                '--revision',revision,'--apply-crm-only'],check=False,start_new_session=True,env=env).returncode
    except (OSError,ValueError,TypeError,AttributeError,BadZipFile):
        print('CRM_TRUSTED_ARTIFACT_TRANSFER_OR_DRIVER_FAILED',file=sys.stderr)
        return 1

if __name__=='__main__': sys.exit(main())
