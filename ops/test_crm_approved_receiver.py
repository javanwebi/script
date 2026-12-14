import hashlib, importlib.util, tempfile, unittest
from pathlib import Path
from zipfile import ZipFile
spec=importlib.util.spec_from_file_location('receiver',Path(__file__).with_name('sanatpish-crm-approved-receiver.py'))
receiver=importlib.util.module_from_spec(spec);spec.loader.exec_module(receiver)
REV='a'*40
DIGEST='b'*64

class ReceiverTest(unittest.TestCase):
    def metadata(self):
        return {
            '/branches/main':{'commit':{'sha':REV}},
            '/actions/runs/10':{'id':10,'head_sha':REV,'head_branch':'main','name':'CRM Sepidar scoped release verification',
                'path':'.github/workflows/crm-sepidar-scoped-release.yml','event':'push','conclusion':'success',
                'head_repository':{'full_name':receiver.REPO}},
            '/actions/artifacts/20':{'id':20,'expired':False,'name':'sanatpish-crm-scoped-'+REV,
                'workflow_run':{'id':10,'head_sha':REV,'head_branch':'main'},'digest':'sha256:'+DIGEST,'size_in_bytes':123}
        }
    def test_digest_comes_from_exact_main_successful_build_not_ssh_client(self):
        meta=self.metadata()
        self.assertEqual(receiver.trusted_digest(REV,'10','20',meta.__getitem__),(DIGEST,123))
        for path,key,value in [('/branches/main','commit',{'sha':'c'*40}),('/actions/runs/10','event','pull_request'),
            ('/actions/runs/10','conclusion','failure'),('/actions/artifacts/20','expired',True),
            ('/actions/artifacts/20','workflow_run',{'id':11,'head_sha':REV,'head_branch':'main'}),
            ('/actions/artifacts/20','digest','file-supplied')]:
            meta=self.metadata();meta[path][key]=value
            with self.subTest(path=path,key=key),self.assertRaisesRegex(ValueError,'UNVERIFIED'):
                receiver.trusted_digest(REV,'10','20',meta.__getitem__)
    def test_rejects_artifact_path_injection_before_metadata_access(self):
        with self.assertRaisesRegex(ValueError,'IDS_INVALID'):
            receiver.trusted_digest(REV,'10','../../secrets',lambda _:self.fail('Unexpected metadata request'))
    def test_does_not_extract_arbitrary_zip_members(self):
        with tempfile.TemporaryDirectory() as name:
            path=Path(name);archive=path/'test.zip';bundle='sanatpish-crm-'+REV+'.tgz'
            payload=b'tarball';digest=hashlib.sha256(payload).hexdigest()
            with ZipFile(archive,'w') as z:
                z.writestr(bundle,payload);z.writestr(bundle+'.sha256',digest+'  '+bundle+'\n')
            unpacked,sha=receiver.unpack(archive,path,REV)
            self.assertEqual(sha,digest)
            self.assertEqual(unpacked.read_bytes(),payload)
            with ZipFile(archive,'w') as z:
                z.writestr('../../escape',b'no');z.writestr(bundle+'.sha256',digest+'  '+bundle+'\n')
            with self.assertRaisesRegex(ValueError,'UNEXPECTED_ARTIFACT_CONTENTS'):
                receiver.unpack(archive,path,REV)

if __name__=='__main__':unittest.main()
