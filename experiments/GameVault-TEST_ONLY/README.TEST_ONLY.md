# GameVault TEST_ONLY — 운영 배포 금지

기존 모의 구현과 독립된 실험 코드입니다. 별도 외부 계정, GPU, 웹 공개, 기존 앱 변경 없이 준비 단계를 검증합니다. 실제 Selkies/Proton 영상 연결은 아직 미완료입니다.

## 무료 로컬 검증
Python 3.11 이상, 외부 패키지 불필요. 이 폴더에서:
```sh
python -m unittest discover -s . -p 'test_*TEST_ONLY.py' -v
python control_TEST_ONLY.py --help
```
테스트는 임시 디렉터리만 사용하며 Docker/GPU/API를 호출하지 않습니다.

## 자체 소유 테스트 게임으로 제어 흐름 실행
Linux/macOS:
```sh
GAMEVAULT_TEST_ONLY=1 python control_TEST_ONLY.py --zip /absolute/own-game.zip --entry Game.exe --owned-fixture --capacity 2
```
Windows PowerShell에서는 먼저 `$env:GAMEVAULT_TEST_ONLY = '1'` 설정. 출력된 localhost 초대 링크를 독립 브라우저에서 열면 세션 상태 및 대기열을 확인할 수 있습니다. 실제 영상 대신 TEST_ONLY 제어 흐름임을 명시합니다. Ctrl+C 후 임시 빌드 삭제. 서버는 오직 127.0.0.1에 바인딩합니다. 관리자 토큰과 초대 링크를 공개하지 마십시오.

## 실제 실행 준비
runtime/README.TEST_ONLY.md 참조. 별도 승인 전 GPU 임대·Docker 이미지 다운로드·외부 연결 금지. 실행 이미지 digest 및 실제 Selkies 기능 차단 검증 전 제어 서버를 외부에 노출하지 않습니다. 현재 Docker 계획 생성만 구현되어 있습니다.

설계: [개정 상세 명세](GameVault_TEST_ONLY_implementation_spec.md).
정리: 이 디렉터리만 제거. 기존 앱과 의존성 파일에는 변경 없음. 실제 고객 파일을 사용하지 않습니다.

## ?? ?? ?? ??
[?? ??](evidence/local-validation-20261205.TEST_ONLY.md): ?? ?? Docker ??? ?? ??? ?? ?? EXE ??. ?? ?? ?? ? ??? ???.

## Selkies 서버 기동 검증
[검증 기록](evidence/selkies-startup-20261205.TEST_ONLY.md) — 공식 이미지, WebRTC 서버 기동 및 HTTP 200 확인. 실제 영상, 입력 및 Windows 게임 실행 미검증.

## Proton 실행 환경 검증
[검증 기록](evidence/proton-runtime-20261205.TEST_ONLY.md) — UMU/GE-Proton 설치 및 Steam 런타임 무결성 통과. Docker 내부 user namespace 권한 문제로 실제 게임 실행 실패. 보안 설정은 완화하지 않음.

## Wine 대체 실행 검증
[검증 기록](evidence/wine-retry-20261205.TEST_ONLY.md) — 네트워크 차단 및 기존 보안 조건에서 자체 Windows 게임 창 생성 성공. Proton 및 실제 스트리밍 검증은 별도.

## Next-day TEST_ONLY setup
[Setup guide](SETUP.TEST_ONLY.md) | [Validation](evidence/setup-reproduction-20261205.TEST_ONLY.md)
