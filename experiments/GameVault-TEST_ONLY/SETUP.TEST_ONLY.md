# GameVault TEST_ONLY — next-day server preparation

## Scope
Rebuild the previously tested Wine/Selkies image and run offline installation checks. This is not production deployment or actual streaming integration. Do not open public ports, rent a server, use customer files, or weaken isolation as part of setup.

## Before rental
- Select x86_64 Ubuntu Linux with NVIDIA GPU, sufficient disk (recommend 30 GiB free), SSH access, and a provider-supported NVIDIA driver.
- Prefer a server image with Docker and NVIDIA Container Toolkit preinstalled. Otherwise use official guides:
  - Docker: https://docs.docker.com/engine/install/ubuntu/
  - NVIDIA: https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html
- Python 3.11+ and Git are required. Do not run a blind host installer or overwrite existing drivers.
- Keep GitHub access ready via existing authorized credentials; never paste tokens into the repo.
- Download candidates from official project pages (Windows x64 releases; retain license files):
  - SuperTuxKart 1.5: https://supertuxkart.net/Download.html
  - Xonotic: https://xonotic.org/download/
- Use only local authorized game copies. No third-party public streaming or redistribution until license/asset permissions are confirmed. Downloads are separate from setup and not bundled.

## After rental — run on the server, not on the home PC
```sh
git clone --single-branch --branch codex/gamevault-test-only-20261205 https://github.com/gycha0109-beep/GameVault.git GameVault-TEST_ONLY
cd GameVault-TEST_ONLY/experiments/GameVault-TEST_ONLY
python3 setup_TEST_ONLY.py --test-only --gpu-check
```
Expected output: TEST_ONLY_INSTALL_CHECK_PASS and TEST_ONLY_GPU_VISIBILITY_PASS and TEST_ONLY_SETUP_READY.
If GPU check fails, stop and diagnose driver/toolkit; do not use privileged containers. A first-time pull/build needs download time and disk; cached setup is faster.

## Windows local reproduction
From this folder, with Linux Docker Desktop already running:
```powershell
python setup_TEST_ONLY.py --test-only
```
Optional GPU check uses the same --gpu-check flag if supported.

## Next stage (not performed by this script)
Start one private test session, attach the Wine game to the Selkies display, verify actual browser video/input/audio and GPU encoding. Only then move to concurrency testing. No public desktop or file access. End the rental via the provider console after testing; stopping a Docker container does not end provider billing.
