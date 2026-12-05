# TEST_ONLY — 테스트 전용 / 정식 서비스 사용 금지 / 검증 후 삭제 대상
import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import stat
import tempfile
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath

MAX_ZIP = 2 * 1024**3
MAX_EXPANDED = 6 * 1024**3
MAX_ENTRIES = 50_000
MAX_RATIO = 250
RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}
ARCHIVES = {".zip", ".7z", ".rar", ".tar", ".gz", ".bz2", ".xz"}

class LabError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status

def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024**2), b""):
            h.update(block)
    return h.hexdigest()

def safe_name(name):
    if not name or "\\" in name or ":" in name or name.startswith("/") or any(ord(c) < 32 for c in name):
        raise LabError("unsafe archive path")
    parts = name.rstrip("/").split("/")
    if any(not p or p in (".", "..") or p.endswith((".", " ")) or p.split(".")[0].upper() in RESERVED for p in parts):
        raise LabError("unsafe archive path")
    return PurePosixPath(*parts)

def extract_fixture(source, entry, destination):
    source, destination = Path(source), Path(destination)
    entry = safe_name(entry).as_posix()
    if not entry.lower().endswith(".exe") or source.stat().st_size > MAX_ZIP:
        raise LabError("fixture size or executable invalid")
    if destination.exists():
        raise LabError("destination already exists")
    destination.mkdir(mode=0o700)
    manifest = {}
    try:
        before = digest(source)
        with zipfile.ZipFile(source) as z:
            infos = z.infolist()
            if not infos or len(infos) > MAX_ENTRIES or sum(i.file_size for i in infos) > MAX_EXPANDED:
                raise LabError("archive limits exceeded")
            seen = set()
            expanded = 0
            for i in infos:
                p = safe_name(i.filename)
                key = p.as_posix().casefold()
                if key in seen:
                    raise LabError("duplicate archive path")
                seen.add(key)
                mode = stat.S_IFMT(i.external_attr >> 16)
                if mode not in (0, stat.S_IFREG, stat.S_IFDIR) or i.flag_bits & 1:
                    raise LabError("special or encrypted file")
                out = destination.joinpath(*p.parts)
                if i.is_dir():
                    out.mkdir(parents=True, exist_ok=True)
                    continue
                if p.suffix.lower() in ARCHIVES or i.file_size > MAX_RATIO * max(1, i.compress_size):
                    raise LabError("nested archive or compression ratio")
                out.parent.mkdir(parents=True, exist_ok=True)
                actual = 0
                with z.open(i) as inp, out.open("xb") as target:
                    while chunk := inp.read(1024**2):
                        actual += len(chunk)
                        expanded += len(chunk)
                        if actual > i.file_size or expanded > MAX_EXPANDED:
                            raise LabError("expanded limit exceeded")
                        target.write(chunk)
                if actual != i.file_size:
                    raise LabError("size mismatch")
                manifest[p.as_posix()] = digest(out)
        if entry not in manifest or digest(source) != before:
            raise LabError("entry missing or archive changed")
        return {"sha256": before, "entry": entry, "files": manifest}
    except Exception:
        shutil.rmtree(destination)
        raise

def verify_fixture(directory, manifest):
    directory = Path(directory)
    found = {}
    for p in directory.rglob("*"):
        if p.is_symlink() or not (p.is_file() or p.is_dir()):
            raise LabError("fixture changed")
        if p.is_file():
            found[p.relative_to(directory).as_posix()] = digest(p)
    if found != manifest["files"]:
        raise LabError("fixture changed")
    return True

def token():
    return secrets.token_urlsafe(32)

def token_hash(value):
    if not isinstance(value, str) or len(value) > 256:
        raise LabError("invalid token", 401)
    return hashlib.sha256(value.encode()).hexdigest()

class Lab:
    def __init__(self, capacity=1, clock=time.monotonic, ttl=7200):
        if not 1 <= capacity <= 12 or ttl <= 0:
            raise ValueError("invalid test limits")
        self.capacity, self.clock, self.ttl = capacity, clock, ttl
        self.lock = threading.RLock()
        self.builds, self.invites, self.players, self.sessions = {}, {}, {}, {}
        self.admin = token()
        self.deadline = clock() + ttl

    def add_build(self, build_id, directory, manifest):
        with self.lock:
            if build_id in self.builds:
                raise LabError("build already registered", 409)
            verify_fixture(directory, manifest)
            self.builds[build_id] = (Path(directory), manifest)

    def check_admin(self, supplied):
        if not isinstance(supplied, str) or not hmac.compare_digest(self.admin, supplied):
            raise LabError("admin required", 403)

    def issue(self, build_id):
        with self.lock:
            self.sweep()
            if build_id not in self.builds or self.clock() >= self.deadline:
                raise LabError("build unavailable", 404)
            raw = token()
            iid = secrets.token_hex(16)
            self.invites[iid] = {"hash": token_hash(raw), "build": build_id, "used": False, "revoked": False}
            return {"id": iid, "invite": raw}

    def join(self, raw):
        with self.lock:
            self.sweep()
            if self.clock() >= self.deadline:
                raise LabError("test ended", 410)
            hashed = token_hash(raw)
            for iid, item in self.invites.items():
                if hmac.compare_digest(item["hash"], hashed) and not item["used"] and not item["revoked"]:
                    item["used"] = True
                    access = token()
                    self.players[token_hash(access)] = iid
                    return {"access": access, "build": item["build"]}
            raise LabError("invite unavailable", 403)

    def _player(self, access):
        pid = token_hash(access)
        iid = self.players.get(pid)
        if not iid or self.invites[iid]["revoked"] or self.clock() >= self.deadline:
            raise LabError("access denied", 403)
        return pid, self.invites[iid]["build"]

    def _promote(self):
        active = sum(s["state"] == "reserved" for s in self.sessions.values())
        if self.clock() >= self.deadline:
            return
        for s in self.sessions.values():
            if active >= self.capacity:
                break
            if s["state"] == "queued":
                s["state"] = "reserved"
                active += 1

    def sweep(self):
        with self.lock:
            if self.clock() >= self.deadline:
                for s in self.sessions.values():
                    if s["state"] != "ended":
                        s["state"] = "ended"
                return
            for s in self.sessions.values():
                if s["state"] == "queued" and self.clock() - s["created"] >= 600:
                    s["state"] = "ended"
            self._promote()

    def start(self, access):
        with self.lock:
            self.sweep()
            pid, build = self._player(access)
            for s in self.sessions.values():
                if s["owner"] == pid and s["state"] != "ended":
                    return self._public(s)
            directory, manifest = self.builds[build]
            verify_fixture(directory, manifest)
            sid = secrets.token_hex(16)
            self.sessions[sid] = {"id": sid, "owner": pid, "build": build, "state": "queued", "created": self.clock()}
            self._promote()
            return self._public(self.sessions[sid])

    def _public(self, s):
        return {"id": s["id"], "build": s["build"], "state": s["state"], "mode": "TEST_ONLY_CONTROL_NO_MEDIA"}

    def get(self, access, sid, end=False):
        with self.lock:
            self.sweep()
            pid, _ = self._player(access)
            s = self.sessions.get(sid)
            if not s or s["owner"] != pid:
                raise LabError("session not found", 404)
            if end:
                s["state"] = "ended"
                self._promote()
            return self._public(s)

    def revoke(self, iid):
        with self.lock:
            if iid not in self.invites:
                raise LabError("invite not found", 404)
            self.invites[iid]["revoked"] = True
            for s in self.sessions.values():
                if self.players.get(s["owner"]) == iid:
                    s["state"] = "ended"
            self._promote()

    def close(self):
        with self.lock:
            self.deadline = self.clock()
            self.sweep()

def handler(lab, port):
    origin = f"http://127.0.0.1:{port}"
    page = Path(__file__).with_name("player.TEST_ONLY.html").read_bytes()
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass
        def response(self, status, body, html=False):
            data = body if html else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "text/html; charset=utf-8" if html else "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def auth(self):
            v = self.headers.get("Authorization", "")
            return v[7:] if v.startswith("Bearer ") else ""
        def json_body(self):
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 <= n <= 4096:
                    raise ValueError()
                body = json.loads(self.rfile.read(n)) if n else {}
                if not isinstance(body, dict):
                    raise ValueError()
                return body
            except (ValueError, UnicodeError):
                raise LabError("invalid body")
        def route(self, verb):
            try:
                if self.headers.get("Host") != f"127.0.0.1:{port}":
                    raise LabError("invalid host", 403)
                if self.headers.get("Origin") not in (None, origin):
                    raise LabError("invalid origin", 403)
                path = self.path
                if verb == "GET" and path == "/":
                    return self.response(200, page, True)
                if verb == "POST" and path == "/test-only/invites":
                    lab.check_admin(self.auth())
                    return self.response(201, lab.issue(self.json_body().get("build")))
                if verb == "POST" and path == "/test-only/join":
                    return self.response(200, lab.join(self.json_body().get("invite")))
                if verb == "POST" and path == "/test-only/sessions":
                    return self.response(200, lab.start(self.auth()))
                m = re.fullmatch(r"/test-only/sessions/([0-9a-f]{32})", path)
                if m and verb in ("GET", "DELETE"):
                    return self.response(200, lab.get(self.auth(), m[1], end=verb == "DELETE"))
                m = re.fullmatch(r"/test-only/invites/([0-9a-f]{32})", path)
                if m and verb == "DELETE":
                    lab.check_admin(self.auth())
                    lab.revoke(m[1])
                    return self.response(200, {"revoked": True})
                raise LabError("not found", 404)
            except LabError as e:
                return self.response(e.status, {"error": str(e)})
            except Exception:
                return self.response(500, {"error": "test controller error"})
        def do_GET(self):
            self.route("GET")
        def do_POST(self):
            self.route("POST")
        def do_DELETE(self):
            self.route("DELETE")
    return Handler

def main():
    p = argparse.ArgumentParser(description="TEST_ONLY localhost control plane; no media, no cloud")
    p.add_argument("--zip", required=True, type=Path)
    p.add_argument("--entry", required=True)
    p.add_argument("--owned-fixture", action="store_true")
    p.add_argument("--capacity", type=int, default=1)
    p.add_argument("--port", type=int, default=8765)
    args = p.parse_args()
    if os.environ.get("GAMEVAULT_TEST_ONLY") != "1" or not args.owned_fixture:
        p.error("explicit test flag and owned fixture required")
    if not 1 <= args.port <= 65535:
        p.error("invalid port")
    with tempfile.TemporaryDirectory(prefix="gamevault-test-only-") as root:
        target = Path(root) / "build"
        manifest = extract_fixture(args.zip, args.entry, target)
        lab = Lab(args.capacity)
        lab.add_build("fixture-1", target, manifest)
        invite = lab.issue("fixture-1")
        with ThreadingHTTPServer(("127.0.0.1", args.port), handler(lab, args.port)) as server:
            print("TEST_ONLY: control only, no actual streaming")
            print(f"http://127.0.0.1:{args.port}/#invite={invite['invite']}", flush=True)
            print("Local admin token (do not share):", lab.admin, flush=True)
            try:
                while lab.clock() < lab.deadline:
                    server.timeout = 1
                    server.handle_request()
                    lab.sweep()
            except KeyboardInterrupt:
                pass
            finally:
                lab.close()

if __name__ == "__main__":
    main()
