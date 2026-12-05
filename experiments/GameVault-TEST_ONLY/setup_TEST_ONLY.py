#!/usr/bin/env python3
"""TEST_ONLY: install the existing Wine/Selkies image; never start a game or rent a server."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
BASE = "ghcr.io/selkies-project/selkies/desktop@sha256:e15f7c87a37c9dc96fe406150faf9faa82612ecb8aa42ab7cb1501aec4526e0d"
IMAGE = "gamevault-wine-test-only:20261205"
MONO = "cf6173ae94b79e9de13d9a74cdb2560a886fc3d271f9489acb1cfdbd961cacb2"

def run(*args, capture=False):
    print("+", " ".join(map(str, args)), flush=True)
    result = subprocess.run([str(a) for a in args], check=True, cwd=ROOT,
                            text=True, stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test-only", action="store_true", required=True)
    parser.add_argument("--gpu-check", action="store_true",
                        help="Also check container GPU visibility; no game or encoding.")
    args = parser.parse_args()
    if not shutil.which("docker"):
        raise RuntimeError("Docker must be installed and running first; see setup guide.")
    if sys.version_info < (3, 11):
        raise RuntimeError("Python 3.11 or newer required.")
    if run("docker", "info", "--format", "{{.OSType}}/{{.Architecture}}", capture=True) != "linux/x86_64":
        raise RuntimeError("This image is for Linux x86_64 Docker only.")
    if subprocess.run(["docker", "image", "inspect", BASE],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        if shutil.disk_usage(ROOT).free < 12 * 1024**3:
            raise RuntimeError("At least 12 GiB free is required for a fresh image setup.")
        run("docker", "pull", BASE)
    with tempfile.TemporaryDirectory(prefix="gamevault-TEST_ONLY-build-") as context:
        run("docker", "build", "--pull=false", "--platform", "linux/amd64",
            "--file", ROOT / "runtime" / "Dockerfile.TEST_ONLY.wine",
            "--tag", IMAGE, context)
    run("docker", "image", "inspect", IMAGE, "--format", "{{.Id}} {{.Config.User}} {{.Size}}")
    safe = ["docker", "run", "--rm", "--pull=never", "--network", "none",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--memory", "1g", "--cpus", "1", "--pids-limit", "128"]
    probe = (
        "set -eu; test \"$(id -u)\" = 1000; "
        "wine --version; command -v selkies; command -v Xvfb; "
        "command -v xdpyinfo; command -v xdotool; command -v ffmpeg; "
        "printf '%s  %s\\n' '" + MONO + "' "
        "'/usr/share/wine/mono/wine-mono-9.4.0-x86.msi' | sha256sum -c -; "
        "Xvfb :91 -screen 0 1280x720x24 -nolisten tcp >/tmp/gv-prep.log 2>&1 & "
        "p=$!; trap 'kill $p 2>/dev/null || true' EXIT; "
        "i=0; until DISPLAY=:91 xdpyinfo >/dev/null 2>&1; do "
        "i=$((i+1)); test $i -lt 15; sleep 1; done; "
        "echo TEST_ONLY_INSTALL_CHECK_PASS"
    )
    run(*safe, "--entrypoint", "/bin/sh", IMAGE, "-c", probe)
    run(sys.executable, "-m", "unittest", "discover", "-s", ".", "-p", "test_*TEST_ONLY.py")
    if args.gpu_check:
        run(*safe, "--gpus", "all", "--entrypoint", "nvidia-smi", IMAGE)
        print("TEST_ONLY_GPU_VISIBILITY_PASS (not rendering or encoding)", flush=True)
    print("TEST_ONLY_SETUP_READY - no game, no public ports, no rental", flush=True)

if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError, OSError) as exc:
        print(f"TEST_ONLY_SETUP_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
