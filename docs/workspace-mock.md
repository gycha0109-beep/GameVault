# GameVault 개발자 작업공간 MOCK

## 범위

현재 구현은 조직·팀 권한·프로젝트 흐름을 확인하기 위한 로컬 프로토타입이다. 실제 로그인, 사용자 가입, 초대 메일, 영구 저장소, 조직 간 실데이터 분리의 보안 보증은 제공하지 않는다. 데이터는 Node.js 프로세스 메모리에 저장되며 서버 재시작 시 초기화된다.

테스트 계정 전환은 x-gamevault-mock-user 요청 헤더로 사용자를 선택한다. 브라우저의 계정 선택기는 실제 인증 수단이 아니다. 이 API는 개발 환경에서만 기본 활성화되며 프로덕션에서는 GAMEVAULT_ENABLE_MOCK_API=1을 명시하지 않으면 404를 반환한다. 실제 배포 환경에서 이 플래그를 켜지 않는다.

## 기본 테스트 데이터

| 계정 | 조직 | 역할 |
|---|---|---|
| owner@gamevault.local | Northstar Studio | owner |
| editor@gamevault.local | Northstar Studio | editor |
| viewer@gamevault.local | Northstar Studio | viewer |
| owner@other-studio.local | Other Studio | owner |

각 계정은 조직별로 접근 가능한 데이터만 받는다. 다른 조직의 리소스 ID를 직접 지정해도 조회·변경은 404로 차단한다.

## 역할 정책

| 작업 | owner | editor | viewer |
|---|---:|---:|---:|
| 조직 조회 및 프로젝트 목록 조회 | 가능 | 가능 | 가능 |
| 프로젝트 생성 및 수정 | 가능 | 가능 | 불가 |
| 프로젝트 삭제 | 가능 | 불가 | 불가 |
| 팀원 추가·역할 변경·제거 | 가능 | 불가 | 불가 |
| 소유자 역할 변경·제거 | 불가 | 불가 | 불가 |

조직 소유자는 현재 단일 소유자로 고정한다. 팀원 추가는 사전 등록된 MOCK 사용자만 가능하며 역할은 editor 또는 viewer로 제한한다.

## API

- GET /api/mock/workspace: 현재 테스트 사용자와 접근 가능한 조직, 팀원, 프로젝트 반환
- POST /api/mock/organizations: 조직 생성 및 생성자 owner 등록
- POST /api/mock/organizations/{organizationId}/members: 팀원 추가
- PATCH /api/mock/organizations/{organizationId}/members/{userId}: 팀원 역할 변경
- DELETE /api/mock/organizations/{organizationId}/members/{userId}: 팀원 제거
- GET /api/mock/organizations/{organizationId}/projects: 프로젝트 목록
- POST /api/mock/organizations/{organizationId}/projects: 프로젝트 생성
- PATCH /api/mock/organizations/{organizationId}/projects/{projectId}: 프로젝트 이름·설명 수정
- DELETE /api/mock/organizations/{organizationId}/projects/{projectId}: 프로젝트 삭제

모든 응답은 mode: MOCK, X-GameVault-Mode: MOCK, Cache-Control: no-store를 포함한다.

## 실행 및 검증

필요한 패키지를 설치한 뒤 개발 서버를 실행한다.

npm ci
npm run dev

http://127.0.0.1:3000/workspace 에서 조직, 역할, 프로젝트를 확인한다. 기존 스트리밍 테스트는 / 에서 계속 제공한다.

테스트 명령은 다음과 같다.

npm test
npm run typecheck
npm run build
npm start
npm run test:smoke

HTTP 스모크 테스트를 위해 npm start 서버를 먼저 실행해야 한다. 로컬 프로덕션 서버에서 MOCK API를 검증할 때만 PowerShell 세션에서 GAMEVAULT_ENABLE_MOCK_API=1을 설정한다.

## 실제 서비스 연결 전 남은 일

1. Supabase/PostgreSQL 및 인증 공급자 선택 확정
2. 사용자 계정, 조직, 멤버십, 프로젝트 스키마와 마이그레이션
3. 실제 인증 세션에서 사용자 ID를 서버가 확인하도록 변경
4. DB 제약, 조직별 RLS, 서버 권한 검사를 함께 구현하고 교차 조직 공격 테스트
5. 조직 이름 변경·삭제, 소유권 이전 및 계정 초대/탈퇴 정책 확정
6. 실제 DB에서 권한 변경 즉시 적용, 삭제 및 감사 기록 검증

현재 MOCK 구현은 데이터 모델과 화면 흐름의 사전 검증이며 P-01의 실제 서비스 완료로 간주하지 않는다.


## 게임 빌드 ZIP 등록 MOCK

- GET /api/mock/organizations/{organizationId}/projects/{projectId}/builds: 해당 프로젝트의 빌드 버전 목록
- POST /api/mock/organizations/{organizationId}/projects/{projectId}/builds: multipart/form-data로 ZIP 파일과 실행 메타데이터 등록

업로드 필드: file, entryExecutable, engine, targetOS, resolution, inputMode, clientUploadId. 현재 제한은 ZIP 1개당 50 MiB, 프로세스 전체 보관 용량 250 MiB다. Windows x64 또는 Proton, Unity·Unreal·Godot·기타 엔진, 1280x720·1920x1080·2560x1440·3840x2160 해상도를 선택할 수 있다. 진입 파일은 ZIP 내부의 EXE 경로와 정확히 일치해야 한다.

등록 시 SHA-256, ZIP 중앙 디렉터리·경로·압축률·파일 수·진입 파일 존재를 확인한다. ZIP은 압축 해제하거나 실행하지 않는다. 실제 악성코드 검사, CRC/압축 스트림 전체 검증, 실제 게임 실행, GPU 호환성 및 별도 운영자 심사는 구현되지 않았다. 기본 검사를 통과한 뒤 조직 owner가 제출 권리·업로드 권한을 확인하고 MOCK 승인 또는 반려를 기록할 수 있다. 이 자체 확인은 법적 권리 검증이나 실제 운영자 심사를 대신하지 않는다.

업로드 재시도 식별자(clientUploadId)는 동일 파일 재전송을 같은 빌드로 처리하며, 같은 식별자에 다른 파일을 보내면 충돌을 반환한다. 빌드 버전은 프로젝트 내에서 증가하며 등록된 버전은 수정 API를 제공하지 않는다.

파일 바이트와 메타데이터는 모두 Node 프로세스 메모리에 보관된다. 서버 재시작 시 초기화되며 실제 배포용 영구 저장소가 아니다. 외부 고객 빌드나 민감한 상용 빌드를 업로드하지 않는다.

## 빌드 심사·테스트 캠페인·모의 스트리밍

### 빌드 심사

- POST /api/mock/organizations/{organizationId}/projects/{projectId}/builds/{buildId}/review
- 요청: decision=approve 또는 reject, rightsConfirmed=true(승인 시 필수), note(선택)
- 조직 owner만 심사할 수 있다. editor와 viewer는 심사할 수 없다.
- 승인 전 서버가 저장된 파일의 크기와 SHA-256을 다시 확인하고 ZIP 구조 및 지정한 EXE 경로를 재검증한다. 검사 통과 상태(validating)만 승인할 수 있으며, 격리 상태(quarantined)는 반려만 가능하다.
- 빌드 상태는 quarantined, validating, approved, rejected로 구분한다. 심사 시각·심사자·메모를 빌드에 기록한다.

### 캠페인

- GET /api/mock/organizations/{organizationId}/projects/{projectId}/campaigns: 프로젝트 캠페인 목록
- POST /api/mock/organizations/{organizationId}/projects/{projectId}/campaigns: 승인된 빌드를 지정해 캠페인 초안 생성
- POST /api/mock/campaigns/{campaignId}/approve: 조직 owner가 캠페인 초안 승인
- owner/editor는 캠페인을 생성할 수 있고 owner만 승인할 수 있다. viewer는 조회만 가능하다.
- 캠페인에는 빌드 ID와 버전, 이름·설명, 예정 시간, 최대 테스터 수(1~30), 동시 세션 수(1~5), 세션 시간(5~30분), NDA 필요 여부를 기록한다. 동시 세션 수는 최대 테스터 수를 넘을 수 없다.
- 상태는 draft → approved → active로 진행한다. 모의 스트리밍은 승인된 캠페인과 승인된 빌드에서만 시작한다.

### 캠페인 세션

- POST /api/mock/campaigns/{campaignId}/sessions: clientToken으로 모의 세션 시작
- GET /api/mock/campaigns/{campaignId}/sessions/{sessionId}: 세션 상태 조회
- DELETE /api/mock/campaigns/{campaignId}/sessions/{sessionId}: 세션 종료 요청
- 세션 시작은 기존 로컬 MemoryStreamSessionProvider에 연결한다. 준비 중(ACTIVATING), 실행 가능(ACTIVE), 종료 중(TERMINATING), 종료됨(TERMINATED) 등의 상태를 조회할 수 있다.
- 캠페인별 동시 세션 수를 제한하고 동일 clientToken 재전송은 같은 세션으로 수렴한다. 브라우저도 요청이 실패해 재시도할 때 같은 토큰을 재사용한다.
- 캠페인 삭제가 요청되면 종료되지 않은 세션이 있는 프로젝트는 삭제를 거부한다.

### MOCK 범위와 미완료 항목

이 단계는 빌드 승인 및 캠페인-세션 연결의 화면·API 흐름을 검증하는 MOCK이다. 실제 게임 빌드 실행, GPU 할당, 영상·오디오·입력 전달, 테스터 초대·참가자별 인원 집계, NDA 전자서명, 예약 시간에 따른 자동 시작, 세션 시간 자동 종료, 결제·예산 예약은 연결하지 않았다. 최대 테스터 수와 세션 시간은 현재 캠페인 설정값으로만 저장하며 실제 참가자 수나 자동 종료를 강제하지 않는다. 제출 권리 확인도 소유자의 자기 확인 입력일 뿐 권리 증빙 심사가 아니다.

## 2026-12-04 빌드·캠페인 MOCK 검증

- TypeScript 검사 통과 및 Next.js 프로덕션 빌드 통과.
- 단위 테스트 30/30 통과. 빌드 심사 권한·파일 재검증, 격리 빌드 반려, 캠페인 한도, 승인 전 실행 차단, 중복 세션 및 조직 접근 차단을 확인했다.
- 실제 로컬 Next.js 서버 HTTP 스모크 6/6 통과. ZIP 업로드부터 빌드 승인, 캠페인 생성·승인, 모의 스트리밍 시작·조회·종료, 조회자 실행 차단까지 확인했다.
- Chromium 브라우저에서 업로드·심사·캠페인·세션 전체 사용자 흐름과 조회자 읽기 전용 화면을 확인했다. 브라우저 오류 0건.
- 이 결과는 로컬 MOCK의 회귀 검증이며 관리형 GPU, 실제 사용자 인증, 영구 저장소 또는 외부 고객 대상 운영 검증이 아니다.
