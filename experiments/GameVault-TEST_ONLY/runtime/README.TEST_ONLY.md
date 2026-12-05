# TEST_ONLY 런타임 준비
GPU 할당/이미지 빌드/다운로드는 하지 않습니다. 아래는 실제 검증 전 준비 코드입니다.
- launch_TEST_ONLY.py: 고정 digest 이미지, 승인된 빌드 manifest, 읽기 전용 마운트, 비특권 사용자, 네트워크 차단 등을 포함하는 Docker 실행 명령 **계획만** 생성합니다. 명령을 자동 실행하지 않습니다.
- game-launch.TEST_ONLY.sh: 준비된 이미지의 비특권 실행 계정에서 호출될 UMU/Proton 실행 스크립트입니다. /game 및 /state, /opt/proton, 사전 준비된 UMU/runtime이 필요합니다.
- selkies.TEST_ONLY.env: 공식 설정 참고 후보. 실제 버전의 --help와 파일/API/desktop escape 시험을 통과하기 전 사용자를 연결하지 않습니다. 인쇄/명령/파일 관리 경로 차단, 인증, TLS, ICE/TURN, 서버측 접근 차단, 비특권 실행 이미지 구성은 후속 통합 작업입니다. UI 숨김만으로 보안 통과 판정 금지.
현재 준비 단계에는 Docker 이미지, WebRTC 연결, 실제 게임 실행/스트리밍, 종료 감시자 및 네트워크 과금 제어의 실증이 없습니다. Docker 실행 계획은 오프라인 렌더링 시험용이며 브라우저 포트가 없습니다. 실제 이미지 설치·실행 및 유료 GPU 사용은 별도 승인 후 진행합니다.
