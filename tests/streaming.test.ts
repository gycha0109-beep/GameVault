import assert from "node:assert/strict";
import test from "node:test";
import { parseSessionReference, parseStartRequest } from "../lib/streaming/mock-http.ts";
import { MemoryStreamSessionProvider } from "../lib/streaming/mock-provider.ts";

const group = "sg-mock-demo";
const body = {
  applicationIdentifier: "a-mock-demo",
  protocol: "WebRTC",
  signalRequest: "NO_CLIENT_CONNECTION",
  clientToken: "A".repeat(32),
};
const request = parseStartRequest(group, body);

test("시작, 상태 조회, 종료는 주입한 시계에 따라 전이한다", async () => {
  let time = 0;
  const provider = new MemoryStreamSessionProvider(() => time);

  const { session } = await provider.start(request);
  assert.equal(session.status, "ACTIVATING");
  assert.equal(session.streamSessionIdentifier, "mock-000001");

  time = 999;
  assert.equal((await provider.get(session)).status, "ACTIVATING");
  await assert.rejects(provider.terminate(session), { code: "SESSION_ACTIVATING" });

  time = 1000;
  assert.equal((await provider.get(session)).status, "ACTIVE");
  await provider.terminate(session);
  assert.equal((await provider.get(session)).status, "TERMINATING");

  time = 1799;
  await provider.terminate(session);
  assert.equal((await provider.get(session)).status, "TERMINATING");
  time = 1800;
  assert.deepEqual(await provider.get(session), {
    ...session,
    status: "TERMINATED",
    statusReason: "apiTerminated",
  });
});

test("동시에 같은 시작 요청이 와도 세션 하나만 만들고 최신 상태를 반환한다", async () => {
  let time = 0;
  const provider = new MemoryStreamSessionProvider(() => time);
  const [first, second] = await Promise.all([provider.start(request), provider.start(request)]);
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.deepEqual(second.session, first.session);

  time = 1000;
  const replay = await provider.start(request);
  assert.equal(replay.replayed, true);
  assert.equal(replay.session.streamSessionIdentifier, first.session.streamSessionIdentifier);
  assert.equal(replay.session.status, "ACTIVE");

  const newRequest = { ...request, clientToken: "B".repeat(32) };
  assert.equal((await provider.start(newRequest)).session.streamSessionIdentifier, "mock-000002");
});

test("같은 토큰으로 애플리케이션 또는 그룹을 바꾸면 기존 세션을 보존하고 충돌을 반환한다", async () => {
  const provider = new MemoryStreamSessionProvider(() => 0);
  const first = await provider.start(request);
  for (const changed of [
    { applicationIdentifier: "a-other" },
    { streamGroupIdentifier: "sg-other" },
  ]) {
    await assert.rejects(provider.start({ ...request, ...changed }), { code: "TOKEN_CONFLICT" });
  }
  assert.deepEqual((await provider.start(request)).session, first.session);
});

test("잘못된 입력을 거부하고 그룹과 애플리케이션의 식별자 형식을 확인한다", () => {
  for (const invalid of [
    null,
    [],
    { ...body, applicationIdentifier: "" },
    { ...body, applicationIdentifier: "a/demo" },
    { ...body, applicationIdentifier: "arn:aws:gameliftstreams:us-west-2:111122223333:streamgroup/sg-demo" },
    { ...body, protocol: "WEBRTC" },
    { ...body, signalRequest: "sdp-offer" },
    { ...body, clientToken: undefined },
    { ...body, clientToken: "A".repeat(31) },
    { ...body, clientToken: "A".repeat(129) },
    { ...body, clientToken: "A".repeat(31) + " " },
    { ...body, clientToken: "A".repeat(32) + "\n" },
    { ...body, clientToken: "A".repeat(31) + "한" },
    { ...body, sessionLengthSeconds: 1 },
  ]) {
    assert.throws(() => parseStartRequest(group, invalid), { code: "INVALID_INPUT" });
  }

  assert.throws(() => parseStartRequest("sg demo", body), { code: "INVALID_INPUT" });
  assert.throws(() => parseSessionReference(group, "mock/1"), { code: "INVALID_INPUT" });

  const prefix = "arn:aws:gameliftstreams:us-west-2:111122223333:";
  const groupArn = `${prefix}streamgroup/sg-demo`;
  const applicationArn = `${prefix}application/a-demo`;
  const sessionArn = `${prefix}streamsession/sg-demo/ABC123def4567`;
  assert.equal(parseStartRequest(groupArn, {
    ...body,
    applicationIdentifier: applicationArn,
    clientToken: "~".repeat(128),
  }).applicationIdentifier, applicationArn);
  assert.equal(parseSessionReference(groupArn, sessionArn).streamSessionIdentifier, sessionArn);
});

test("없는 세션과 다른 그룹 참조는 조회와 종료에서 모두 찾을 수 없다", async () => {
  const provider = new MemoryStreamSessionProvider(() => 0);
  const { session } = await provider.start(request);
  for (const reference of [
    { ...session, streamSessionIdentifier: "missing" },
    { ...session, streamGroupIdentifier: "sg-other" },
  ]) {
    await assert.rejects(provider.get(reference), { code: "SESSION_NOT_FOUND" });
    await assert.rejects(provider.terminate(reference), { code: "SESSION_NOT_FOUND" });
  }
});

test("종료된 세션의 종료 재시도와 동일 토큰 재전송은 세션을 되살리지 않는다", async () => {
  let time = 0;
  const provider = new MemoryStreamSessionProvider(() => time);
  const { session } = await provider.start(request);
  time = 1000;
  await provider.terminate(session);

  time = 2000;
  const ended = await provider.get(session);
  assert.equal(ended.status, "TERMINATED");
  await provider.terminate(session);
  assert.deepEqual(await provider.start(request), { replayed: true, session: ended });
  assert.deepEqual(await provider.get(session), ended);
});
