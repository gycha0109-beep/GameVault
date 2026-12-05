# TEST_ONLY — Proton 실행 환경 및 자체 게임 실행 검증 (2026-12-05 KST)

## 범위
기존 Selkies 테스트 이미지를 바탕으로 공식 UMU/GE-Proton 배포본을 설치. 별도 로컬 Docker 이미지, 자체 제작 Windows 퍼즐만 사용. 클라우드 임대·외부 포트 공개·고객 데이터 사용 없음.

## 설치 결과
- Base: ghcr.io/selkies-project/selkies/desktop@sha256:e15f7c87a37c9dc96fe406150faf9faa82612ecb8aa42ab7cb1501aec4526e0d.
- UMU 1.4.4 Ubuntu resolute amd64 패키지와 GE-Proton11-16 x86_64 고정, 공식 SHA256 대조 모두 성공. Ubuntu 의존 패키지 설치 성공.
- Docker build exit 0. 로컬 이미지 gamevault-proton-test-only:20261205, ID sha256:3e76b01e4e081faea6f51389c9e27191fb666fcc4087cfdd96108b1cb0706f07, size 6478941760 bytes, 기본 UID 1000.
- 별도 네트워크 없는 비특권 컨테이너에서 umu-run --version, /opt/proton/version, Xvfb, xdpyinfo, xdotool 확인 성공.
- 실행 시험: 학원 PC Docker Desktop Linux backend, root 아닌 UID 1000, cap-drop ALL, no-new-privileges, 4GiB RAM 제한, 2 CPU, PID 제한, 자체 게임/시험 스크립트만 읽기 전용 마운트. 공개 포트 없음. 초기 Steam 런타임 다운로드를 위해 기본 브리지 인터넷 사용. 이는 실행 중 네트워크 차단 실증이 아니다.
- Xvfb 화면 :91 초기화 성공. UMU가 GE-Proton11-16을 선택하고 Valve Steam Runtime 4 (4.0.20261110.268882)를 내려받아 SHA256 및 mtree 검증 성공. SHA256 44ac1a893aab6d8b602e08f36e857c1aaae268a7842731683b09db83dc627f24.
- 실제 게임 실행 실패 (exit 1). pressure-vessel-wrap: bwrap: No permissions to create a new namespace. Windows 게임 창은 생성되지 않았다. 일반 Linux GPU 호스트에서도 같은 조건을 확인하기 전 성공 여부 확정 불가.
- 격리 완화, privileged, seccomp 해제, 호스트 sysctl 변경을 하지 않았다. 실행 시험의 임시 컨테이너는 --rm으로 제거. Steam 런타임 다운로드는 임시 컨테이너 내부에서 수행되어 재사용 이미지에는 아직 포함되지 않는다. 로컬 테스트 이미지는 보관.
- 이번 시험은 CPU 기반 Xvfb 초기화 및 호환성 시작 시험으로, GPU 렌더링·WebRTC 연결·실제 화면/입력/음성은 미검증.

## 재현
runtime/Dockerfile.TEST_ONLY.proton: 이미지 빌드, 공식 버전/해시 고정. Ubuntu 저장소 의존성은 시점에 따라 달라질 수 있다.
runtime/proton-probe.TEST_ONLY.sh: Xvfb 및 UMU 실행, 지정 자체 게임 창 확인, 종료 시간 제한. 최초 Steam 런타임 다운로드가 필요한 네트워크 준비 단계는 고객 파일 없이 실행할 것. GAMEVAULT_TEST_ONLY=1 필요. 포트 공개 금지.

## 다음 단계
보안 경계를 유지하는 native Linux 환경에서 user namespace/pressure-vessel 지원 여부부터 확인하고, 공식 지원 런타임 구성을 검증한다. 다운로드 캐시와 실행 상태 분리, 오프라인 실제 게임 실행, Selkies 영상 및 입력 연동, 부정 보안 시험 순서. 현 환경에서 보안 설정을 해제해 통과시키지 않는다. 유료 임대는 별도 승인. 실제 게임 실행 및 서비스 완성으로 판정하지 않는다.

## 공식 자료
- https://github.com/Open-Wine-Components/umu-launcher/releases/tag/1.4.4
- https://github.com/GloriousEggroll/proton-ge-custom/releases/tag/GE-Proton11-16
- https://github.com/Open-Wine-Components/umu-launcher/blob/main/README.md
- https://docs.selkies.io/latest/components/desktop-image/
