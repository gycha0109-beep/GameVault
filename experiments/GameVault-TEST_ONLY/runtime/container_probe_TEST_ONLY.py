# TEST_ONLY — 테스트 전용 / 운영 배포 금지
"""Exercise real Docker isolation and cleanup using an already-installed Python image.
No network, image pull, actual game, or cloud API. GPU mode probes CUDA access only.
"""
import argparse
import json
import os
import secrets
import subprocess
import tempfile
from pathlib import Path

LABEL = "gamevault.test-only.probe"
CHECK = r"""
import json, os, pathlib
p = pathlib.Path('/game/private.txt')
assert os.getuid() == 10001
assert p.read_text() == os.environ['EXPECTED_TEST_CANARY']
assert not pathlib.Path('/game/other-build.txt').exists()
try:
    p.write_text('overwrite')
except OSError:
    pass
else:
    raise AssertionError('build writable')
try:
    pathlib.Path('/root-TEST_ONLY').write_text('x')
except OSError:
    pass
else:
    raise AssertionError('root writable')
assert not pathlib.Path('/var/run/docker.sock').exists()
assert not pathlib.Path('/state/other-session.txt').exists()
assert set(os.listdir('/sys/class/net')) == {'lo'}
status = pathlib.Path('/proc/self/status').read_text()
assert 'CapEff:\t0000000000000000' in status
assert 'NoNewPrivs:\t1' in status
print(json.dumps({'uid':os.getuid(),'build_readonly':True,'root_readonly':True,'network':'loopback-only','capabilities':'none','no_new_privileges':True,'no_docker_socket':True}))
"""
GPU_CHECK = r"""
import ctypes, json
lib=ctypes.CDLL('libcuda.so.1')
count=ctypes.c_int()
init=lib.cuInit(0)
assert init == 0, f'cuInit={init}'
result=lib.cuDeviceGetCount(ctypes.byref(count))
assert result == 0 and count.value > 0, f'cuDeviceGetCount={result}, count={count.value}'
print(json.dumps({'cuda_device_count':count.value,'graphics_and_encoding':'NOT_TESTED'}))
"""

def docker(*args, timeout=35, required=True):
    r = subprocess.run(["docker", *args], capture_output=True, text=True,
                       timeout=timeout, encoding="utf-8", errors="replace")
    if required and r.returncode:
        raise RuntimeError(f"docker {args[0]} failed: {r.stderr.strip()[:600]}")
    return r

def run(image, gpu=False):
    if os.environ.get("GAMEVAULT_TEST_ONLY") != "1":
        raise RuntimeError("explicit TEST_ONLY flag required")
    image_id = docker("image", "inspect", "--format", "{{.Id}}", image).stdout.strip()
    if not image_id.startswith("sha256:") or len(image_id) != 71:
        raise RuntimeError("local immutable image ID required")
    run_id = secrets.token_hex(12)
    ids = []
    result = {"mode":"TEST_ONLY_REAL_DOCKER", "image_id":image_id,
              "run_id":run_id, "isolation":[], "gpu":"NOT_TESTED", "cleanup":False}
    try:
        with tempfile.TemporaryDirectory(prefix="gamevault-TEST_ONLY-") as temp:
            fixture = Path(temp).resolve()

            if any(c in str(fixture) for c in ",\r\n"):
                raise RuntimeError("unsafe mount path")
            for index in range(2):
                name=f"gamevault-test-only-{run_id}-{index}"
                game=fixture/f"game-{index}"
                game.mkdir()
                canary=f"owned-test-canary-{index}"
                (game/"private.txt").write_text(canary,encoding="utf-8")
                args=["create","--rm","--pull","never","--name",name,"--label",f"{LABEL}={run_id}",
                      "--network","none","--user","10001:10001","--read-only",
                      "--cap-drop","ALL","--security-opt","no-new-privileges",
                      "--pids-limit","64","--cpus","0.5","--memory","128m",
                      "--tmpfs","/state:rw,nosuid,nodev,uid=10001,gid=10001,size=8m",
                      "--mount",f"type=bind,source={game},target=/game,readonly",
                      "--env",f"EXPECTED_TEST_CANARY={canary}",
                      "--entrypoint","python"]
                if gpu and index == 0:
                    args += ["--gpus","1","--env","NVIDIA_DRIVER_CAPABILITIES=compute,utility"]
                cid=docker(*args,image_id,"-B","-c","import time; time.sleep(120)").stdout.strip()
                ids.append(cid)
                docker("start",cid)
            for cid in ids:
                config=json.loads(docker("inspect",cid).stdout)[0]
                assert config["HostConfig"]["ReadonlyRootfs"] is True
                assert config["HostConfig"]["NetworkMode"] == "none"
                assert not config["HostConfig"]["Privileged"]
                assert len(config["Mounts"]) == 1 and config["Mounts"][0]["Destination"] == "/game" and not config["Mounts"][0]["RW"]
                evidence=json.loads(docker("exec",cid,"python","-B","-c",CHECK).stdout)
                result["isolation"].append(evidence)
            docker("exec",ids[0],"python","-B","-c","from pathlib import Path; Path('/state/other-session.txt').write_text('one')")
            docker("exec",ids[1],"python","-B","-c","from pathlib import Path; assert not Path('/state/other-session.txt').exists()")
            result["independent_state"]=True
            if gpu:
                result["gpu"]=json.loads(docker("exec",ids[0],"python","-B","-c",GPU_CHECK).stdout)
            for index in range(2):
                assert (fixture/f"game-{index}"/"private.txt").read_text(encoding="utf-8") == f"owned-test-canary-{index}"
            result["independent_build_mounts"]=True
    finally:
        # Exact random ownership label, never touch other projects.
        discovered=docker("ps","-aq","--filter",f"label={LABEL}={run_id}",required=False)
        if discovered.returncode:
            raise RuntimeError("could not inspect test resources for cleanup")
        for cid in set(ids+discovered.stdout.split()):
            inspect=docker("inspect","--format",'{{index .Config.Labels "'+LABEL+'"}}',cid,required=False)
            if inspect.returncode == 0 and inspect.stdout.strip() == run_id:
                docker("rm","-f",cid)
        remaining=docker("ps","-aq","--filter",f"label={LABEL}={run_id}").stdout.strip()
        result["cleanup"]=not remaining
        if remaining:
            raise RuntimeError("test resource cleanup incomplete")
    return result

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image",required=True,help="existing local Python image, never pulled")
    parser.add_argument("--gpu",action="store_true")
    args=parser.parse_args()
    print(json.dumps(run(args.image,args.gpu),indent=2))
if __name__=="__main__":
    main()
