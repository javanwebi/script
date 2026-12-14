import hashlib, importlib.util, io, json, os, tarfile, tempfile, unittest
from pathlib import Path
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

    def test_wrong_live_runtime_rejected(self):
        with self.assertRaisesRegex(release.Halt,'WRONG_CONTAINER_STATE'):
            release.inspect_runtime({'Name':'/another-container','State':{'Running':True}})

if __name__=='__main__':unittest.main()
