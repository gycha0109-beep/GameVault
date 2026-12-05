# TEST_ONLY — Selkies 실행 환경 검증 (2026-12-05 KST)

## 범위
사용자 승인에 따라 무료 공식 이미지를 내려받고 학원 PC의 Docker에서 내부 시험만 수행했다. 유료 GPU 서버, 고객 빌드, 외부 공개, 실제 운영 배포 없음. 기존 제어 코드와 분리된 시험이다.

## 실제 결과
- 공식 ghcr.io/selkies-project/selkies/desktop Ubuntu 26.04 amd64 이미지 확보.
- 고정 digest: sha256:e15f7c87a37c9dc96fe406150faf9faa82612ecb8aa42ab7cb1501aec4526e0d. 압축 레이어 약 1.08 GiB. 이미지 보관(다음 시험에 재사용).
- 이미지 자체 확인: Selkies 기본 사용자 UID 1000, Python3, Xvfb, xdotool, glxinfo, ffmpeg 존재. wine/umu-run 미설치. 배포 이미지에 기본 비밀번호와 일반 데스크톱이 있으므로 그대로 외부 공개 금지.
- 실행: Selkies 2.3.0, X11 :20, 1920x1080, H.264 인코더 설정, WebRTC 모드, 오디오 활성, HTTPS 자체 서명 인증서, Basic Auth. GPU 자동 선택 비활성화(이번에는 소프트웨어 기반 시작 시험).
- 루프백 전용 포트: HTTPS 18880, TURN 13478 TCP/UDP, 릴레이 16532~16535 TCP/UDP. 호스트 디렉터리 마운트 없음.
- 임시 무작위 비밀번호, 이중 전송 모드/클립보드/명령/파일 전송/인쇄/공유/마이크/웹캠 비활성화 설정 전달. 서버가 실제로 모든 기능을 차단하는지는 미검증.
- Docker healthy 및 HTTPS /api/health HTTP 200 실측 성공. 서버 로그에서 webrtc transport 시작 및 HTTPS 리스닝 확인.
- 브라우저 자동 연결 검사는 실행 도구의 안전 검사에서 차단되어 실행하지 못함. 우회하지 않음. 실제 영상 프레임 수신/음성/입력 전달/재연결은 미검증.
- 시험 컨테이너 ID 0eebe7c175ce61bce3226f6c50040aa7705865d1e9e40f4fb41bb2c4acc7520b. 이름/ID/소유 라벨 확인 후 종료, 잔존 0개, 임시 비밀번호 파일 삭제 확인.

## 판정 및 후속
서버 기동만 PASS. 실제 PC 게임을 실행한 결과나 웹 플레이의 성공으로 간주하지 않는다. 기본 이미지는 원격 데스크톱이며 자체 시험에서 사용한 설정은 운영 보안 보증이 아니다. Docker 기본 브리지의 외부 통신 제한도 미검증.
다음: 브라우저 수동 연결로 실제 WebRTC 영상·입력 확인; 별도 이미지에서 Proton/UMU 및 실행 환경 확보; 자체 게임을 실행해 파일 보호와 격리를 검증. GPU 그래픽 가속과 동시 플레이, 임대 서버 원가는 미검증. 실제 고객 파일 및 외부 사용자는 아직 연결 금지.

## 공식 자료
- https://docs.selkies.io/start/
- https://docs.selkies.io/latest/components/desktop-image/
- https://docs.selkies.io/latest/settings/
- https://github.com/Open-Wine-Components/umu-launcher
