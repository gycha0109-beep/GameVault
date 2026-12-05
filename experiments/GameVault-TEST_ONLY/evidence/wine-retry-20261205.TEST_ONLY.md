# TEST_ONLY — Windows game launch retry with standalone Wine (2026-12-05 KST)

## Results
- Proton namespace failure independently reproduced: kernel max_user_namespaces=63818, seccomp filter active, unprivileged unshare returned Operation not permitted. No privilege or host security changes.
- Alternative Wine 10.0 from signed Ubuntu 26.04 package repository, version 10.0~repack-12ubuntu1, and Wine Mono 9.4.0 from official WineHQ HTTPS download.
- Observed Mono installer SHA256 cf6173ae94b79e9de13d9a74cdb2560a886fc3d271f9489acb1cfdbd961cacb2 (recorded digest, not independent publisher checksum verification).
- Build completed successfully. Local image gamevault-wine-test-only:20261205; image ID sha256:21dc5a5fc679da61bee73cb4c39aed3c503d2c87e62b69657d2db2067db1137b.
- Actual runtime used non-root UID 1000, all capabilities dropped, no-new-privileges, network none, no published ports, readonly own-fixture and test-script mounts, 3 GiB RAM and 2 CPU limit.
- X11 initialized, Mono installation command returned success, own Windows executable produced the visible window "GameVault TEST_ONLY - owned puzzle", window ID 14680065, geometry 800x450. Launch/window creation PASS.
- The PowerShell wrapper returned exit 1 because it attempted to inspect a container already automatically removed by --rm; subsequent label-filtered container listing was empty. This was a post-test cleanup-check error, not evidence of game startup failure. No live test container remains.
- Not tested: actual puzzle gameplay/input, decoded WebRTC video, audio, GPU rendering, concurrent game sessions, production security. Standalone Wine is not proof of Proton compatibility; Proton remains blocked on this host.
- No cloud rental, paid service, or production change. Images retained for the next test; free host disk after cleanup 6.76 GiB.

## Next test
Connect the Wine game to the existing Selkies display inside an isolated local session, verify the actual player workflow and browser video/input where permitted, then evaluate the real GPU server. No security relaxation.

## References
- https://www.winehq.org/news/2024120601
- https://dl.winehq.org/wine/wine-mono/9.4.0/
- https://github.com/Open-Wine-Components/umu-launcher
