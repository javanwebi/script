#!/usr/bin/python3
"""Root-owned receiver for the CRM-only deploy key; reads only the archive from stdin."""
import hashlib
import hmac
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

DRIVER='/usr/local/sbin/sanatpish-crm-bundle.py'
MAX=256*1024*1024

def main():
    if os.geteuid()!=0: return 2
    env={'PATH':'/usr/bin:/bin','HOME':'/root','LANG':'C.UTF-8'}
    if sys.argv[1:]==['--probe']:
        return subprocess.run(['/usr/bin/python3',DRIVER,'--probe'],check=False,env=env).returncode
    if len(sys.argv)!=3: return 2
    revision,digest=sys.argv[1:]
    if not re.fullmatch(r'[a-f0-9]{40}',revision) or not re.fullmatch(r'[a-f0-9]{64}',digest):
        return 2
    os.umask(0o077)
    try:
        # Keep the temporary archive off the app source and preserve no credentials.
        with tempfile.TemporaryDirectory(prefix='sanatpish-crm-incoming-') as name:
            path=Path(name)/'bundle.tgz'
            count=0
            sha=hashlib.sha256()
            with path.open('xb') as f:
                while data:=sys.stdin.buffer.read(1024*1024):
                    count+=len(data)
                    if count>MAX: raise ValueError('CRM_TRANSFER_TOO_LARGE')
                    sha.update(data)
                    f.write(data)
            if not count or not hmac.compare_digest(sha.hexdigest(),digest):
                raise ValueError('CRM_TRANSFER_CHECKSUM_MISMATCH')
            return subprocess.run(['/usr/bin/python3',DRIVER,'--artifact',str(path),'--sha256',digest,'--revision',revision,
                '--apply-crm-only'],check=False,start_new_session=True,
                env=env).returncode
    except (OSError,ValueError):
        print('CRM_TRANSFER_OR_DRIVER_FAILED',file=sys.stderr)
        return 1

if __name__=='__main__': sys.exit(main())
