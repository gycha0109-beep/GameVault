# TEST_ONLY — 실제 로컬 검증 기록 (2026-12-05 KST)

운영 배포 금지. 학원 PC의 기존 Docker Desktop과 이미 설치된 Python 이미지만 사용했다. 신규 이미지 다운로드, GPU 임대, 외부 고객 파일, 클라우드 API 호출 없음.

## 검증 환경 및 결과
- 기준 코드: 5c51149f8a2c7ba8926e8bc2075e28a2a4d01eef.
- Python 3.12.10, Docker Engine 29.8.2 (Linux x86_64), NVIDIA GTX 1060 3GB, 드라이버 581.80.
- 기존 무료 단위/HTTP 테스트 13/13 통과 (두 차례 실행).
- 자체 제작 Windows 퍼즐 EXE x64 컴파일 및 ZIP 생성, 실제 ZIP 안전 해제와 전체 파일 무결성 검증 통과. ZIP SHA-256: 32b64f0ab3030bf46aba106a891c9bbde2f9f2da25f1f3f7383f97b7f70f6a20. 바이너리는 로컬 gitignore 경로에만 저장.
- 실제 Docker 격리 시험: CPU 모드 성공, GPU 접근 모드 성공. 개선된 시험 run ae41782fd74df9d693937777에서 서로 다른 빌드 디렉터리를 마운트한 컨테이너 2개 동시 실행.
- 기존 로컬 이미지 ID: sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016.
- 두 컨테이너 모두 UID 10001, 읽기 전용 루트/빌드, 네트워크 loopback-only, 유효 capability 0, no-new-privileges, Docker socket 미노출, 서로의 쓰기 상태 미노출. 각 빌드 표식 원본 변경 없음.
- 컨테이너 내부 CUDA 초기화 및 GPU 1개 인식 성공. 실제 GPU 그래픽 렌더링, Vulkan/NVENC, 영상 인코딩, 성능은 미검증.
- 시험별 고유 소유권 라벨로 컨테이너 삭제 및 잔존 0개 확인. 호스트의 다른 컨테이너/서비스 변경 없음.

## 재현
PowerShell에서 이 실험 디렉터리로 이동한 후:
```powershell
$env:GAMEVAULT_TEST_ONLY='1'
py -3 -m unittest discover -s . -p 'test_*TEST_ONLY.py' -v
powershell.exe -NoProfile -File .\fixtures\build.TEST_ONLY.ps1
py -3 .\runtime\container_probe_TEST_ONLY.py --image python:3.12-slim
py -3 .\runtime\container_probe_TEST_ONLY.py --image python:3.12-slim --gpu
```
이미지 로컬 존재 필수, pull 금지. 자체 제작 게임의 Windows 컴파일을 확인한 것이며 Proton 실행 성공을 의미하지 않는다.

## 미검증 / 다음 단계
- Selkies와 Proton/UMU 실행 이미지 확보 및 실제 실행. 현 PC의 로컬 이미지 목록에 해당 런타임 이미지 없음.
- 브라우저 영상, 소리, 입력, 세션별 프로세스·접속 격리, 파일 전송/클립보드/데스크톱 탈출 차단, 재접속.
- 동시 플레이 성능, 월정액 후보 서버 실제 GPU/전송비/청구.
- 기존 제어 코드와 Docker 시험 통과는 실서비스 보안 통과 판정이 아니다. 로컬 Python 컨테이너에는 WebRTC와 실제 게임 프로세스가 없다.
- 새 실행 이미지 다운로드와 실제 GPU 임대는 기존 명세의 별도 승인 경계 유지.
