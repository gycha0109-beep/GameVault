# TEST_ONLY — 무료 단위 테스트, GPU 및 외부 API 호출 없음
import concurrent.futures
import hashlib
import http.client
import json
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path
from http.server import ThreadingHTTPServer
from control_TEST_ONLY import Lab, LabError, extract_fixture, verify_fixture, handler
from runtime.launch_TEST_ONLY import plan

class TestLab(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        self.archive=self.root/"fixture.zip"
        with zipfile.ZipFile(self.archive,"w") as z:
            z.writestr("Game.exe",b"fixture only")
            z.writestr("assets/canary.txt",b"private marker")
        self.build=self.root/"build"
        self.manifest=extract_fixture(self.archive,"Game.exe",self.build)
        self.now=0
        self.lab=Lab(1,clock=lambda:self.now)
        self.lab.add_build("a",self.build,self.manifest)
    def tearDown(self):
        self.tmp.cleanup()
    def player(self):
        invite=self.lab.issue("a")
        return invite,self.lab.join(invite["invite"])["access"]
    def test_manifest(self):
        self.assertTrue(verify_fixture(self.build,self.manifest))
        self.assertEqual(self.manifest["sha256"],hashlib.sha256(self.archive.read_bytes()).hexdigest())
    def test_traversal(self):
        bad=self.root/"bad.zip"
        with zipfile.ZipFile(bad,"w") as z:
            z.writestr("../outside.exe",b"x")
        with self.assertRaises(LabError):extract_fixture(bad,"Game.exe",self.root/"bad")
        self.assertFalse((self.root/"outside.exe").exists())
        self.assertFalse((self.root/"bad").exists())
    def test_duplicates(self):
        bad=self.root/"bad.zip"
        with zipfile.ZipFile(bad,"w") as z:
            z.writestr("Game.exe",b"x")
            z.writestr("game.exe",b"y")
        with self.assertRaises(LabError):extract_fixture(bad,"Game.exe",self.root/"bad")
    def test_symlink(self):
        bad=self.root/"bad.zip"
        with zipfile.ZipFile(bad,"w") as z:
            i=zipfile.ZipInfo("Game.exe");i.create_system=3;i.external_attr=(0o120777 << 16)
            z.writestr(i,"/etc/passwd")
        with self.assertRaises(LabError):extract_fixture(bad,"Game.exe",self.root/"bad")
    def test_tampered_build(self):
        _,a=self.player()
        (self.build/"Game.exe").write_bytes(b"changed")
        with self.assertRaises(LabError): self.lab.start(a)
    def test_one_time_invite(self):
        i,_=self.player()
        with self.assertRaises(LabError):self.lab.join(i["invite"])
    def test_queue_replay_and_isolation(self):
        _,a=self.player();_,b=self.player()
        x=self.lab.start(a);y=self.lab.start(b)
        self.assertEqual(x["state"],"reserved")
        self.assertEqual(y["state"],"queued")
        self.assertEqual(x,self.lab.start(a))
        with self.assertRaises(LabError):self.lab.get(b,x["id"],end=True)
        self.lab.get(a,x["id"],end=True)
        self.assertEqual(self.lab.get(b,y["id"])["state"],"reserved")
        self.assertEqual(self.lab.start(a)["state"],"queued")
    def test_atomic_duplicate(self):
        _,a=self.player()
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(lambda _:self.lab.start(a),range(20)))
        self.assertEqual(len({r["id"] for r in results}),1)
    def test_revoke(self):
        i,a=self.player();_,b=self.player()
        self.lab.start(a);y=self.lab.start(b)
        self.lab.revoke(i["id"])
        with self.assertRaises(LabError):self.lab.start(a)
        self.assertEqual(self.lab.get(b,y["id"])["state"],"reserved")
    def test_expiry(self):
        _,a=self.player();_,b=self.player()
        self.lab.start(a);y=self.lab.start(b)
        self.now=601
        self.assertEqual(self.lab.get(b,y["id"])["state"],"ended")
        self.now=7200
        with self.assertRaises(LabError):self.lab.start(a)
    def test_admin(self):
        with self.assertRaises(LabError):self.lab.check_admin("invalid")
        self.lab.check_admin(self.lab.admin)
    def test_runtime_plan(self):
        argv=plan("example/test@sha256:"+"a"*64,"a"*16,self.build,self.manifest)
        self.assertIn("--read-only",argv);self.assertIn("--cap-drop",argv)
        self.assertEqual(argv[argv.index("--network")+1],"none")
        self.assertNotIn("--privileged",argv)
        self.assertNotIn("--publish",argv)
        with self.assertRaises(ValueError):plan("example/test:latest","a"*16,self.build,self.manifest)
    def test_http_boundaries(self):
        # Bind a known ephemeral port before creating the real handler.
        server=ThreadingHTTPServer(("127.0.0.1",0),None)
        port=server.server_port
        server.RequestHandlerClass=handler(self.lab,port)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        def req(method,path,body=None,auth=None,origin=None):
            c=http.client.HTTPConnection("127.0.0.1",port,timeout=3)
            headers={}
            if auth:headers["Authorization"]="Bearer "+auth
            if origin:headers["Origin"]=origin
            if body is not None:headers["Content-Type"]="application/json"
            try:
                c.request(method,path,None if body is None else json.dumps(body),headers)
                r=c.getresponse();return r.status,r.read()
            finally:c.close()
        try:
            self.assertEqual(req("GET","/")[0],200)
            self.assertEqual(req("GET","/Game.exe")[0],404)
            self.assertEqual(req("POST","/test-only/invites",{"build":"a"})[0],403)
            self.assertEqual(req("POST","/test-only/invites",{"build":"a"},self.lab.admin,"https://other.invalid")[0],403)
            code,data=req("POST","/test-only/invites",{"build":"a"},self.lab.admin)
            self.assertEqual(code,201)
            inv=json.loads(data)["invite"]
            code,data=req("POST","/test-only/join",{"invite":inv})
            self.assertEqual(code,200)
            access=json.loads(data)["access"]
            code,data=req("POST","/test-only/sessions",auth=access)
            self.assertEqual(code,200)
            sid=json.loads(data)["id"]
            self.assertEqual(req("GET","/test-only/sessions/"+sid)[0],403)
            self.assertEqual(req("GET","/test-only/sessions/"+sid,auth=access)[0],200)
            self.assertEqual(req("DELETE","/test-only/sessions/"+sid,auth=access)[0],200)
        finally:
            server.shutdown();server.server_close();thread.join(timeout=3)
if __name__=="__main__":unittest.main()
