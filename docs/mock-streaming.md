# GameVault MOCK 스트리밍 계약

`StreamSessionProvider`는 시작, 조회, 종료를 비동기 메서드로 정의합니다. Next.js의 `/api/mock`는 프로세스 내 `MemoryStreamSessionProvider`만 사용합니다. 구현에는 AWS SDK, 자격 증명 처리, 외부 공급자 요청 경로가 없으며 브라우저 화면은 같은 출처의 로컬 API만 호출합니다.

## GameLift Streams API와 로컬 동작

| 항목 | 공식 API | GameVault MOCK |
|---|---|---|
| 시작 | `POST /streamgroups/{Identifier}/streamsessions`는 그룹 ID/ARN과 `ApplicationIdentifier`(앱 ID/ARN), `Protocol`, `SignalRequest`를 사용합니다. 성공 응답은 201이며 세션 ARN을 반환합니다. [StartStreamSession][start] | `POST /api/mock/stream-groups/{group}/sessions`는 `applicationIdentifier`, `protocol`, `signalRequest`, `clientToken`을 받습니다. 새 세션은 201, 동일 요청 재시도는 200입니다. |
| 조회·종료 | 그룹 ID/ARN과 세션 ID/ARN이 필요합니다. 조회는 200, 종료는 빈 204를 반환합니다. 세션 ARN 형식은 `arn:aws:gameliftstreams:<region>:<account>:streamsession/<group-id>/<session-id>`입니다. [GetStreamSession][get] · [TerminateStreamSession][terminate] | 시작 경로 뒤에 `/{session}`을 붙여 GET(200) 또는 DELETE(빈 204)합니다. 세션 키는 `mock-000001`처럼 순번으로 생성됩니다. 그룹이 다르거나 세션이 없으면 404입니다. |
| 식별자 | 문서의 요청 필드 길이는 1~128자입니다. ID는 영문·숫자·하이픈을 허용하며, 예시에서는 그룹 `sg-…`, 앱 `a-…`를 사용합니다. [StartStreamSession][start] · [GetStreamSession][get] | 같은 길이의 짧은 ID와 리소스 종류별 ARN 형식을 검사합니다. 앱·그룹은 문자열만 비교하므로 같은 자원의 ID와 ARN을 연결하거나 존재 여부를 확인하지 않습니다. 조회할 수 있는 세션은 로컬에서 발급된 ID뿐입니다. URL 경로에 ARN을 넣을 때는 경로 요소 단위로 인코딩합니다. |
| WebRTC | 프로토콜 값은 대소문자를 구분하는 `WebRTC`입니다. `SignalRequest`는 WebRTC ICE offer 또는 `NO_CLIENT_CONNECTION`입니다. 후자를 사용한 실제 세션은 별도의 연결 요청을 기다립니다. [StartStreamSession][start] | `WebRTC`와 `NO_CLIENT_CONNECTION` 조합만 허용합니다. 시그널 응답과 SDK URL을 생성하지 않습니다. |
| 중복 | 선택 필드 `ClientToken`은 동일 요청을 한 번만 완료하기 위한 멱등 키입니다. 문자 범위는 ASCII `0x21–0x7E`, 길이는 32~128자입니다. 시작 API의 409는 일반 충돌로 문서화되어 있습니다. [StartStreamSession][start] · [ConflictException][conflict] | 호출자가 토큰을 보냅니다. 한 프로세스에서 같은 토큰·같은 요청은 기존 ID와 최신 상태를 반환합니다. 그룹 등 지원 입력이 달라지면 409 `TOKEN_CONFLICT`입니다. 이 충돌 규칙, 중복 응답 200, 재사용 기간은 로컬 계약입니다. |
| 상태 전이 | 자원 배치 중에는 `ACTIVATING`, 배치 성공 시 `ACTIVE`와 연결 정보, 배치 실패 시 `ERROR`를 반환할 수 있습니다. 종료를 요청하면 `TERMINATING`으로 바뀌며 완료 여부는 조회로 확인합니다. `ACTIVATING` 중 종료는 예외입니다. [StartStreamSession][start] · [GetStreamSession][get] · [TerminateStreamSession][terminate] | 시작 응답은 즉시 `ACTIVATING`입니다. 단조 시계 기준 1초 후 `ACTIVE`, 종료 접수 후 `TERMINATING`, 0.8초 후 `TERMINATED`와 `apiTerminated`를 조회할 수 있습니다. 준비 중 종료에는 409 `SESSION_ACTIVATING`을 반환합니다. |
| 종료 및 보관 | 세션은 연결·재연결 제한, 최대 세션 시간 등으로도 자동 종료될 수 있습니다. [StartStreamSession][start] · [GetStreamSession][get] | 종료 상태를 프로세스가 재시작될 때까지 조회할 수 있습니다. 종료 재요청은 204이고 타이머를 연장하지 않습니다. 같은 시작 요청을 다시 보내도 종료 기록이 반환됩니다. 클라이언트 연결, 재연결, 자동 만료, 용량 및 장애는 시뮬레이션 범위 밖입니다. |

JSON 응답에는 `mode: "MOCK"`, 응답 헤더에는 `X-GameVault-Mode: MOCK`이 붙습니다. 메모리는 단일 Node.js 프로세스에서 공유합니다. 서버를 재시작하면 세션과 토큰 기록이 초기화됩니다. API는 `application/json`을 받으며 지원하지 않는 필드나 잘못된 입력에 400 `INVALID_INPUT`을 반환합니다.

## 로컬 검증 기록 (2026-12-04 KST)

공개 저장소 `main`의 `3e04656794fa52d45b3954754ac02283e3e73b00`을 기준으로 클라우드 작업 공간에서 Node.js 24.22.3으로 실행했습니다.

- `npm test` 6개 통과. 주입한 시계로 시작과 종료의 중간 상태, 동시 중복 시작, 토큰 충돌, 잘못된 입력, 없는 세션과 종료된 세션을 확인했습니다.
- `npm run typecheck`, `npm run build` 통과.
- 빌드한 서버를 루프백에서 실행해 `npm run test:smoke` 3개를 통과했습니다.
- Chromium에서 시작·조회·중복·충돌·종료 조작과 360px 너비를 확인했습니다. 해당 화면 검사에서 페이지 오류와 외부 페이지 요청은 0건이었습니다.

관리형 GPU의 실제 스트리밍, 격리·초기화, 자원 반환, 과금은 미검증입니다. 기존 로컬 기록과 P0 종료 조건은 [로컬 스트리밍 검증 기록](validation/2026-12-04-local-streaming.md) 및 [PRD 07](prd/07_IMPLEMENTATION_QA.md)을 따릅니다.

[start]: https://docs.aws.amazon.com/gameliftstreams/latest/apireference/API_StartStreamSession.html
[get]: https://docs.aws.amazon.com/gameliftstreams/latest/apireference/API_GetStreamSession.html
[terminate]: https://docs.aws.amazon.com/gameliftstreams/latest/apireference/API_TerminateStreamSession.html
[conflict]: https://docs.aws.amazon.com/gameliftstreams/latest/apireference/API_ConflictException.html

## 캠페인 연결 모의 스트리밍 (2026-12-04 KST)

빌드와 캠페인 심사 흐름은 [개발자 작업공간 MOCK](workspace-mock.md)에 정의한다. 캠페인은 승인된 빌드의 특정 버전을 고정하며, 소유자가 캠페인을 승인한 뒤에만 기존 MemoryStreamSessionProvider를 통해 세션을 시작한다.

- 캠페인 세션 시작: POST /api/mock/campaigns/{campaignId}/sessions (ClientToken 포함, 201 신규 / 동일 요청 재시도)
- 캠페인 세션 조회: GET /api/mock/campaigns/{campaignId}/sessions/{sessionId}
- 캠페인 세션 종료: DELETE /api/mock/campaigns/{campaignId}/sessions/{sessionId}
- 캠페인별 동시 세션 한도는 로컬 메모리에서 검사한다. 종료된 세션은 한도에서 제외한다.
- 클라이언트가 시작 요청을 재시도할 때 같은 ClientToken을 재사용한다. UI는 요청 실패 시 토큰을 유지하고 성공 응답 후 폐기한다.

이 연결은 AWS GameLift Streams API를 호출하지 않는다. 실제 GPU 할당, 영상·오디오·입력, 테스터 연결, 세션 시간 자동 종료, 비용 예약과 청구는 포함하지 않는다. maxParticipants, sessionDurationMinutes, scheduledAt은 캠페인 설정값으로만 저장되며 현재 실제 참가자 수나 자동 실행·종료를 강제하지 않는다.

### 2026-12-04 통합 검증 추가

- npm run typecheck 통과.
- npm test: 30/30 통과.
- npm run build: Next.js 16.5.0 프로덕션 빌드 통과.
- 새 프로덕션 서버에서 MOCK_PORT=3001 npm run test:smoke: 6/6 통과. 조직/빌드/캠페인/세션 API와 권한 차단을 확인했다.
- Chromium 브라우저에서 ZIP 등록 → 권리 확인 → 빌드 승인 → 캠페인 생성·승인 → 모의 세션 시작·조회·종료 → 조회자 읽기 전용 전환을 확인했다. 브라우저 오류 0건.
- 위 검증은 로컬 MOCK의 동작 증거이며 실제 GPU·공급자 계정·외부 고객 인증·영구 DB·실제 과금의 증거가 아니다.
