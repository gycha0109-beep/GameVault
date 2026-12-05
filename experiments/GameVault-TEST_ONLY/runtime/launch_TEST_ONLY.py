# TEST_ONLY — command planner only; no subprocess or cloud calls
import argparse
import json
import os
import re
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_TEST_ONLY import safe_name, verify_fixture

def plan(image, run_id, directory, manifest, gpu="0"):
    if not re.fullmatch(r"[a-z0-9][a-z0-9./_:-]*@sha256:[a-f0-9]{64}", image):
        raise ValueError("pinned image digest required")
    if not re.fullmatch(r"[a-f0-9]{16,32}", run_id):
        raise ValueError("test run ID required")
    if not re.fullmatch(r"[0-9]+|GPU-[a-fA-F0-9-]+", gpu):
        raise ValueError("single GPU ID required")
    entry = safe_name(manifest["entry"]).as_posix()
    if not entry.lower().endswith(".exe") or entry not in manifest["files"]:
        raise ValueError("approved executable required")
    directory = Path(directory).resolve(strict=True)
    if any(c in str(directory) for c in ",\n\r"):
        raise ValueError("invalid mount path")
    verify_fixture(directory, manifest)
    name = "gamevault-test-only-" + run_id
    return ["docker", "run", "--rm", "--pull", "never", "--name", name,
            "--label", "gamevault.test-only=true", "--network", "none",
            "--user", "10001:10001", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--read-only", "--pids-limit", "512", "--cpus", "4", "--memory", "12g",
            "--gpus", "device=" + gpu, "--shm-size", "512m",
            "--tmpfs", "/state:rw,nosuid,nodev,uid=10001,gid=10001,size=4g",
            "--tmpfs", "/tmp:rw,nosuid,nodev,size=1g",
            "--mount", "type=bind,src=" + str(directory) + ",dst=/game,readonly",
            "--env", "GAMEVAULT_TEST_ONLY=1",
            "--entrypoint", "/usr/local/bin/game-launch.TEST_ONLY.sh", image, entry]

def main():
    p = argparse.ArgumentParser(description="Print a TEST_ONLY offline render command; never execute")
    for flag in ("image", "run-id", "directory", "manifest"):
        p.add_argument("--"+flag, required=True)
    p.add_argument("--gpu", default="0")
    a = p.parse_args()
    if os.environ.get("GAMEVAULT_TEST_ONLY") != "1":
        p.error("GAMEVAULT_TEST_ONLY=1 required")
    print(json.dumps(plan(a.image, a.run_id, a.directory, json.loads(Path(a.manifest).read_text()), a.gpu), indent=2))
if __name__ == "__main__":
    main()
