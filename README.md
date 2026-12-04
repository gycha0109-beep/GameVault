# GameVault

게임 IP 보호 및 클라우드 기반 데모 배포 플랫폼.

Share your game. Not your game files.

현재 단계는 로컬 MOCK 스트리밍 세션 검증입니다. 제품 요구사항과 기존 검증 기록은 아래 문서에서 확인할 수 있습니다.

## 제품 명세

- [00_MASTER](docs/prd/00_MASTER.md)
- [01_PRODUCT](docs/prd/01_PRODUCT.md)
- [02_SECURITY_IP](docs/prd/02_SECURITY_IP.md)
- [03_GPU_OPERATIONS](docs/prd/03_GPU_OPERATIONS.md)
- [04_AI_ANALYTICS](docs/prd/04_AI_ANALYTICS.md)
- [05_BUSINESS_GTM](docs/prd/05_BUSINESS_GTM.md)
- [06_MARKETING_AUTOMATION](docs/prd/06_MARKETING_AUTOMATION.md)
- [07_IMPLEMENTATION_QA](docs/prd/07_IMPLEMENTATION_QA.md)
- [08_REVIEW_DECISIONS](docs/prd/08_REVIEW_DECISIONS.md)

## 로컬 MOCK 실행

Node.js 22.18 이상과 npm이 필요합니다. 최초 의존성 설치 후 앱과 MOCK 공급자는 로컬에서 실행됩니다.

```sh
npm ci
npm run dev
```

같은 컴퓨터에서 `http://127.0.0.1:3000/`을 열고 **세션 시작**을 누릅니다. 약 1초 후 **상태 조회**로 `ACTIVE`를 확인하고 **세션 종료**를 누릅니다. 약 0.8초 후 다시 조회하면 `TERMINATED`가 표시됩니다. 같은 ClientToken과 같은 애플리케이션으로 다시 시작하면 기존 세션을 가져옵니다. 애플리케이션을 바꾸고 같은 토큰으로 시작하면 충돌이 표시됩니다.

[공식 GameLift Streams API와 MOCK 계약 비교](docs/mock-streaming.md)

## 테스트

```sh
npm test
npm run typecheck
npm run build
npm start
```

`npm start`로 빌드한 앱이 실행 중일 때 별도 터미널에서 `npm run test:smoke`를 실행합니다. HTTP 스모크는 루프백 서버의 홈 화면, 세션 API, 조직 권한, ZIP 빌드 업로드·심사, 캠페인 승인 및 모의 스트리밍 연결을 확인합니다. 개발 서버(`npm run dev`)에서는 MOCK API가 기본 활성화됩니다. 프로덕션 서버에서만 로컬 검증을 위해 `GAMEVAULT_ENABLE_MOCK_API=1`을 설정합니다. Windows PowerShell에서 포트 3001을 사용하는 예시는 다음과 같습니다.

```powershell
# 첫 번째 터미널
$env:GAMEVAULT_ENABLE_MOCK_API = "1"
npm start -- --port 3001

# 두 번째 터미널
$env:MOCK_PORT = "3001"
npm run test:smoke
```

## 다음 검증 범위

[기존 로컬 검증 기록](docs/validation/2026-12-04-local-streaming.md)의 조건부 판정에 따라 다음 단계에서는 별도 승인 후 자체 소유 게임 빌드로 관리형 GPU의 브라우저 영상·오디오·입력, 지연과 프레임, 실행 격리 및 초기화, 종료 후 자원 반환과 실제 청구를 확인합니다. 운영 인증과 실서버 배포는 별도 작업입니다.

## 개발자 작업공간 MOCK

개발 서버를 실행한 뒤 http://127.0.0.1:3000/workspace 에 접속하면 조직·팀원·프로젝트 관리, ZIP 빌드 등록, 소유자 빌드 심사, 테스트 캠페인 생성·승인 및 모의 스트리밍을 확인할 수 있습니다. Owner Demo, Editor Demo, Viewer Demo, Other Studio Owner 계정 전환을 지원합니다. 계정 전환은 실제 인증이 아니며 데이터는 서버 메모리에 저장됩니다.

역할·API·빌드 심사·캠페인 한도와 MOCK에서 아직 구현하지 않은 항목은 [개발자 작업공간 MOCK 문서](docs/workspace-mock.md), 세션 상태 전이와 스트리밍 계약은 [MOCK 스트리밍 문서](docs/mock-streaming.md)를 참고하세요.
