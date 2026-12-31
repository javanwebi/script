import hashlib, importlib.util, io, json, os, tarfile, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
src=Path(__file__).with_name('deploy-crm-bundle.py')
spec=importlib.util.spec_from_file_location('release',src)
release=importlib.util.module_from_spec(spec);spec.loader.exec_module(release)
REV='a'*40
CID='c'*64
FILES={'dist/index.html':b'html','dist/server.cjs':b'code','dist/release-revision.json':json.dumps({'scope':'sanatpish-crm','revision':REV}).encode()}

class ReleaseTest(unittest.TestCase):
    def archive(self, base, extra=None):
        path=base/'artifact.tgz'
        with tarfile.open(path,'w:gz') as t:
            for name,data in {**FILES,**(extra or {})}.items():
                row=tarfile.TarInfo(name);row.size=len(data);t.addfile(row,io.BytesIO(data))
        return path,hashlib.sha256(path.read_bytes()).hexdigest()

    def test_extract_exact_manifest_and_reject_wrong_checksum_revision_or_escape(self):
        with tempfile.TemporaryDirectory() as name:
            path=Path(name);dest=path/'dest'
            arc,sha=self.archive(path)
            release.verify_archive(arc,sha,REV,dest)
            self.assertEqual((dest/'dist/index.html').read_bytes(),b'html')
            with self.assertRaisesRegex(release.Halt,'CHECKSUM_MISMATCH'):release.verify_archive(arc,'b'*64,REV)
            with self.assertRaisesRegex(release.Halt,'REVISION_MISMATCH'):release.verify_archive(arc,sha,'b'*40)
            arc,sha=self.archive(path,{'dist/../../escape':b'x'})
            with self.assertRaisesRegex(release.Halt,'UNSAFE_ARCHIVE_PATH'):release.verify_archive(arc,sha,REV)
            self.assertFalse((path/'escape').exists())

    def test_exchange_keeps_previous_compiled_bundle_and_rollback_restores_same_container(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);old=root/'old';new=root/'new'
            old.mkdir();new.mkdir()
            (old/'version').write_text('old');(new/'version').write_text('new')
            commands=[]
            def run(*args,**_):
                commands.append(args)
                return json.dumps([{'State':{'Running':True}}]) if args[1]=='inspect' else ''
            def check(revision=None):
                return revision is None and (old/'version').read_text()=='old'
            with self.assertRaisesRegex(release.Halt,'NEW_CRM_HEALTH_OR_REVISION_FAILED'):
                release.activate_staged(CID,old,new,REV,run,check)
            self.assertEqual((old/'version').read_text(),'old')
            self.assertEqual((new/'version').read_text(),'new')
            self.assertTrue(all(x[0]=='docker' and CID in x for x in commands))
            release.activate_staged(CID,old,new,REV,run,lambda revision=None: revision==REV)
            self.assertEqual((old/'version').read_text(),'new')
            self.assertEqual((new/'version').read_text(),'old')

    def test_adopted_auth_contract_rejects_legacy_login_and_root_assets(self):
        with tempfile.TemporaryDirectory() as name:
            staged=Path(name)
            (staged/'index.html').write_text('<script src="./assets/index.js"></script>')
            (staged/'server.cjs').write_bytes(b'scrypt password_hash')
            with self.assertRaisesRegex(release.Halt,'CRM_ADOPTED_SUPABASE_AUTH_CONTRACT_MISSING'):
                release.verify_adopted_bundle_contract(staged)
            (staged/'server.cjs').write_bytes(b'SELECT id,auth_user_id,email,is_active FROM crm.staff_users; signInWithPassword; auth_session_id')
            release.verify_adopted_bundle_contract(staged)
            (staged/'index.html').write_text('<script src="/assets/index.js"></script>')
            with self.assertRaisesRegex(release.Halt,'CRM_SUBPATH_ASSETS_INCOMPATIBLE'):
                release.verify_adopted_bundle_contract(staged)
            (staged/'index.html').write_text('<script src="/crm/assets/index.js"></script>')
            release.verify_adopted_bundle_contract(staged)

    def runtime_record(self):
        return {
            'Name':'/'+release.CRM_CONTAINER,'Id':CID,'State':{'Running':True},
            'Config':{'WorkingDir':'/workspace/crm','Entrypoint':['node'],'Cmd':['dist/server.cjs'],
                      'Env':['CRM_RUNTIME_BACKEND=postgres','DATA_BACKEND=postgres','DATABASE_SCHEMA=crm',
                             'CRM_DATABASE_NAME=sanatpish_crm','DATABASE_ENV=production','DATABASE_SSL=require',
                             'NODE_ENV=production','CRM_PREVIEW_MODE=0']},
            'HostConfig':{'Privileged':False},
            'NetworkSettings':{'Ports':{'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':'3022'}]},'Networks':{'one':{}}},
            'Mounts':[{'Type':'bind','Destination':'/workspace','Source':str(release.CRM_ROOT),'RW':False}],
        }

    def test_probe_runs_only_inspect_git_rev_parse_and_read_only_health(self):
        def read_only(*args, **kwargs):
            if args==('docker','inspect',release.CRM_CONTAINER):
                return json.dumps([self.runtime_record()])
            if args==('git','-C',str(release.CRM_ROOT),'rev-parse','HEAD'):
                return release.CRM_BASE
            self.fail(f'Probe issued unexpected command: {args!r}')
        with patch.object(release.os, 'geteuid', return_value=0), patch.object(release, 'command', side_effect=read_only) as cmd, \
             patch.object(release, 'healthy', return_value=True) as health, \
             patch.object(release, 'exchange', side_effect=AssertionError('probe tried to change files')), \
             patch.object(release, 'verify_archive', side_effect=AssertionError('probe tried to open a release archive')):
            release.probe_current_crm()
            self.assertEqual(cmd.call_count,2)
            health.assert_called_once_with(seconds=5)

    def test_probe_cannot_apply_and_aborts_on_different_base_before_http(self):
        with patch.object(release.sys,'argv',['driver','--probe','--apply-crm-only']), \
             patch.object(release,'probe_current_crm') as probe, patch.object(release,'release') as apply:
            self.assertEqual(release.main(),1)
            probe.assert_not_called()
            apply.assert_not_called()
        with patch.object(release.os,'geteuid',return_value=0), \
             patch.object(release,'runtime_id',return_value=CID), \
             patch.object(release,'git_head',return_value='b'*40), patch.object(release,'healthy') as health:
            with self.assertRaisesRegex(release.Halt,'CRM_BASE_CHANGED'):
                release.probe_current_crm()
            health.assert_not_called()

    def test_explicit_recovery_requires_exact_responsive_missing_revision(self):
        from urllib.error import HTTPError
        from urllib.error import URLError
        expected={'ok':False,'service':'sanatpish-crm','mode':'application','revision':None}
        with patch.object(release,'healthy',return_value=False), patch.object(release,'missing_release_marker_health',return_value=True) as degraded:
            with self.assertRaisesRegex(release.Halt,'CURRENT_CRM_UNHEALTHY'):
                release.verify_current_health()
            degraded.assert_not_called()
            self.assertTrue(release.verify_current_health(True))
        with patch.object(release,'healthy',return_value=False), patch.object(release,'missing_release_marker_health',return_value=False):
            with self.assertRaisesRegex(release.Halt,'CURRENT_CRM_UNHEALTHY'):
                release.verify_current_health(True)
        with patch.object(release,'healthy',return_value=True), patch.object(release,'missing_release_marker_health') as degraded:
            self.assertFalse(release.verify_current_health(True))
            degraded.assert_not_called()
        for code,body,eligible in [(503,expected,True),(500,expected,False),
                                  (503,{**expected,'revision':REV},False),
                                  (503,{**expected,'service':'another-app'},False),
                                  (503,{**expected,'ok':0},False)]:
            error=HTTPError(release.LOCAL_HEALTH,code,'test',{},io.BytesIO(json.dumps(body).encode()))
            with self.subTest(code=code,body=body), patch.object(release,'build_opener') as opener, \
                 patch.object(release.time,'monotonic',side_effect=[0,0,6]), patch.object(release.time,'sleep'):
                opener.return_value.open.side_effect=error
                self.assertEqual(release.missing_release_marker_health(),eligible)
        with patch.object(release,'build_opener') as opener, patch.object(release.time,'monotonic',side_effect=[0,0,6]), patch.object(release.time,'sleep'):
            opener.return_value.open.side_effect=URLError('test')
            self.assertFalse(release.missing_release_marker_health())

    def test_recovery_new_bundle_still_requires_health_and_rolls_back_to_baseline(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);old=root/'old';new=root/'new'
            old.mkdir();new.mkdir()
            (old/'version').write_text('old');(new/'version').write_text('new')
            commands=[]
            def run(*args,**_):
                commands.append(args)
                return json.dumps([{'State':{'Running':True}}]) if args[1]=='inspect' else ''
            def degraded(**_):
                return (old/'version').read_text()=='old'
            with self.assertRaisesRegex(release.Halt,'NEW_CRM_HEALTH_OR_REVISION_FAILED'):
                release.activate_staged(CID,old,new,REV,run,lambda revision=None:False,
                                       recovering_missing_marker=True,check_degraded=degraded)
            self.assertEqual((old/'version').read_text(),'old')
            self.assertEqual((new/'version').read_text(),'new')
            release.activate_staged(CID,old,new,REV,run,lambda revision=None:revision==REV,
                                   recovering_missing_marker=True,check_degraded=degraded)
            self.assertEqual((old/'version').read_text(),'new')
            self.assertEqual((new/'version').read_text(),'old')

    def test_port_workdir_postgres_and_read_only_bind_are_enforced(self):
        mutations=[
            ('UNEXPECTED_PORT',lambda d:d['NetworkSettings']['Ports']['3000/tcp'][0].update(HostPort='3013')),
            ('UNEXPECTED_WORKDIR',lambda d:d['Config'].update(WorkingDir='/workspace')),
            ('UNEXPECTED_CRM_RUNTIME',lambda d:d['Config']['Env'].append('CRM_RUNTIME_BACKEND=json')),
            ('UNEXPECTED_CRM_RUNTIME',lambda d:d['Config']['Env'].append('DATABASE_SCHEMA=adopted')),
            ('UNEXPECTED_CRM_RUNTIME',lambda d:d['Config']['Env'].append('CRM_DATABASE_NAME=website')),
            ('UNEXPECTED_CRM_RUNTIME',lambda d:d['Config']['Env'].append('DATABASE_SSL=disable')),
            ('UNEXPECTED_CRM_BIND',lambda d:d['Mounts'][0].update(Source='/opt/another-crm')),
            ('UNEXPECTED_CRM_BIND',lambda d:d['Mounts'][0].update(RW=True)),
            ('DIST_HAS_SEPARATE_MOUNT',lambda d:d['Mounts'].append({'Destination':'/workspace/crm/dist'})),
        ]
        for message,mutate in mutations:
            record=self.runtime_record()
            mutate(record)
            with self.subTest(message=message), self.assertRaisesRegex(release.Halt,message):
                release.inspect_runtime(record)
        self.assertEqual(release.inspect_runtime(self.runtime_record()),CID)

    def test_shared_runtime_requires_explicit_approval_and_exact_production_database(self):
        def shared_record():
            d=self.runtime_record()
            d['Config']['Env'] += ['DATABASE_SCHEMA=adopted','CRM_SHARED_DATABASE_APPROVED=1',
                                 'CRM_DATABASE_NAME=postgres','DATABASE_URL=postgresql://test:test@db/postgres']
            return d
        self.assertEqual(release.inspect_runtime(shared_record()),CID)
        for override in ['CRM_SHARED_DATABASE_APPROVED=0','CRM_DATABASE_NAME=other',
                         'DATABASE_URL=postgresql://test:test@db/other','DATABASE_URL=not-a-url',
                         'DATABASE_SSL=disable','DATABASE_ENV=test']:
            record=shared_record()
            record['Config']['Env'].append(override)
            with self.subTest(override=override), self.assertRaisesRegex(release.Halt,'UNEXPECTED_CRM_RUNTIME'):
                release.inspect_runtime(record)
        record=shared_record()
        record['Config']['Env']=[v for v in record['Config']['Env'] if not v.startswith('CRM_SHARED_DATABASE_APPROVED=')]
        with self.assertRaisesRegex(release.Halt,'UNEXPECTED_CRM_RUNTIME'):
            release.inspect_runtime(record)

    def test_rollback_restart_failure_is_reported_without_erasing_previous_build(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);old=root/'old';new=root/'new'
            old.mkdir();new.mkdir()
            (old/'version').write_text('old');(new/'version').write_text('new')
            commands=[]
            def run(*args,**_):
                commands.append(args)
                if args[1]=='inspect': return json.dumps([{'State':{'Running':True}}])
                if args[1]=='start' and sum(a[1]=='start' for a in commands)==2:
                    raise release.Halt('SIMULATED_RESTART_FAILURE')
                return ''
            with self.assertRaisesRegex(release.RollbackUnverified,'CRM_ROLLBACK_UNVERIFIED'):
                release.activate_staged(CID,old,new,REV,run,lambda revision=None:False)
            self.assertEqual((old/'version').read_text(),'old')
            self.assertEqual((new/'version').read_text(),'new')
            self.assertTrue(all(x[0]=='docker' and CID in x for x in commands))

    def test_archive_rejects_symlink_and_repeated_path(self):
        with tempfile.TemporaryDirectory() as name:
            path=Path(name);arc=path/'adversarial.tgz'
            for kind,message in [('symlink','UNSAFE_ARCHIVE_MEMBER'),('duplicate','DUPLICATE_OR_OVERSIZED_ARCHIVE')]:
                with tarfile.open(arc,'w:gz') as t:
                    for member,data in FILES.items():
                        row=tarfile.TarInfo(member);row.size=len(data);t.addfile(row,io.BytesIO(data))
                    row=tarfile.TarInfo('dist/escape' if kind=='symlink' else 'dist/index.html')
                    if kind=='symlink':row.type=tarfile.SYMTYPE;row.linkname='/etc/passwd'
                    t.addfile(row)
                digest=hashlib.sha256(arc.read_bytes()).hexdigest()
                with self.subTest(kind=kind), self.assertRaisesRegex(release.Halt,message):
                    release.verify_archive(arc,digest,REV)

    def test_wrong_live_runtime_rejected(self):
        with self.assertRaisesRegex(release.Halt,'WRONG_CONTAINER_STATE'):
            release.inspect_runtime({'Name':'/another-container','State':{'Running':True}})

if __name__=='__main__':unittest.main()
