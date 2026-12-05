# TEST_ONLY setup reproduction — 2026-12-05
- Academy Windows PC, Docker Desktop server 29.8.2, Python 3.12.10.
- Ran python setup_TEST_ONLY.py --test-only --gpu-check using the existing base and build cache. Build, image inspection, non-root offline probe, Wine 10.0, Selkies and display tools, Mono recorded SHA256, Xvfb readiness all passed.
- Existing control tests 13/13 passed. NVIDIA GeForce GTX 1060 3GB recognized inside restricted GPU container. No GPU rendering or encoding tested.
- First run passed probes but final print failed on Windows cp949. Replaced non-ASCII punctuation; second complete run exited 0 (4.94 s, cached). Final marker TEST_ONLY_SETUP_READY.
- Fresh pull/build on rental Linux host not yet tested. Host Docker/driver/toolkit installation not automated. No new game downloads or actual game launch; no public ports, rental or production changes.
- Next: obtain authorized game, perform private integrated streaming verification. Do not interpret GPU visibility as streaming success.
