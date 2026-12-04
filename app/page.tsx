"use client";

import { useState, type FormEvent } from "react";
import type { StreamSession } from "@/lib/streaming/provider";

const group = "sg-mock-demo";
const sessionCollection = `/api/mock/stream-groups/${group}/sessions`;

const stateDescriptions = {
  ACTIVATING: "세션 준비 중",
  ACTIVE: "연결 대기 상태",
  TERMINATING: "세션 종료 중",
  TERMINATED: "세션 종료 완료",
  CONNECTED: "클라이언트 연결됨",
  PENDING_CLIENT_RECONNECTION: "재연결 대기 중",
  RECONNECTING: "재연결 중",
  ERROR: "세션 오류",
};

type SessionResponse =
  | { mode: "MOCK"; session: StreamSession; replayed?: boolean }
  | { mode: "MOCK"; error: { code: string; message: string } };

async function requestSession(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });

  if (response.status === 204) return;

  const body = (await response.json()) as SessionResponse;
  if ("error" in body) {
    throw new Error(`${body.error.code} · ${body.error.message}`);
  }

  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return body;
}

export default function MockSessionPage() {
  const [application, setApplication] = useState("a-mock-demo");
  const [token, setToken] = useState("");
  const [session, setSession] = useState<StreamSession>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "요청을 완료하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const clientToken = token || crypto.randomUUID();
      setToken(clientToken);
      const result = await requestSession(sessionCollection, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationIdentifier: application,
          clientToken,
          protocol: "WebRTC",
          signalRequest: "NO_CLIENT_CONNECTION",
        }),
      });
      if (!result) throw new Error("시작 응답에 세션이 없습니다.");

      setSession(result.session);
      setNotice(result.replayed ? "같은 요청으로 기존 세션을 조회했습니다." : "MOCK 세션을 만들었습니다.");
    });
  }

  function inspect(method: "GET" | "DELETE") {
    if (!session) return;
    const url = `${sessionCollection}/${encodeURIComponent(session.streamSessionIdentifier)}`;
    void run(async () => {
      if (method === "DELETE") {
        await requestSession(url, { method });
        setNotice("종료 요청을 접수했습니다. 상태 조회로 종료 완료를 확인하세요.");
      }

      const result = await requestSession(url);
      if (!result) throw new Error("상태 응답에 세션이 없습니다.");
      setSession(result.session);
    });
  }

  return (
    <main className="shell">
      <header className="masthead workspace-masthead">
        <p className="brand">GameVault</p>
        <div className="workspace-nav">
          <span className="badge">MOCK</span>
          <a href="/workspace">개발자 작업공간</a>
        </div>
      </header>
      <h1>스트리밍 세션 테스트</h1>
      <p className="subtitle">로컬 메모리에서 세션 시작, 상태 조회, 종료를 확인합니다.</p>

      <div className="panels">
        <section className="panel" aria-labelledby="request-heading">
          <h2 id="request-heading">시작 요청</h2>
          <form onSubmit={start}>
            <label htmlFor="application">애플리케이션 식별자</label>
            <input
              id="application"
              value={application}
              onChange={(event) => setApplication(event.target.value)}
              required
              maxLength={128}
              disabled={busy}
            />
            <label htmlFor="token">ClientToken</label>
            <div className="token-field">
              <input
                id="token"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="비우면 자동 생성"
                minLength={32}
                maxLength={128}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                aria-describedby="token-help"
              />
              <button type="button" disabled={busy} onClick={() => setToken(crypto.randomUUID())}>
                새 토큰
              </button>
            </div>
            <p className="hint" id="token-help">같은 값으로 다시 시작하면 기존 세션을 조회합니다.</p>
            <button className="primary" type="submit" disabled={busy}>세션 시작</button>
          </form>
        </section>

        <section className="panel" aria-labelledby="session-heading">
          <h2 id="session-heading">MOCK 세션</h2>
          <div className="status" aria-live="polite">
            <span className="state">{session?.status ?? "대기"}</span>
            <span>{session ? stateDescriptions[session.status] : "시작 요청을 보내면 세션이 여기에 표시됩니다."}</span>
          </div>
          <dl className="details">
            <div><dt>스트림 그룹</dt><dd>{group}</dd></div>
            <div><dt>세션 식별자</dt><dd>{session?.streamSessionIdentifier ?? "—"}</dd></div>
            <div><dt>프로토콜</dt><dd>WebRTC</dd></div>
            {session?.statusReason && <div><dt>종료 사유</dt><dd>{session.statusReason}</dd></div>}
          </dl>
          <div className="actions">
            <button type="button" disabled={busy || !session} onClick={() => inspect("GET")}>상태 조회</button>
            <button type="button" disabled={busy || !session} onClick={() => inspect("DELETE")}>세션 종료</button>
          </div>
        </section>
      </div>

      {notice && <p className="feedback" role="status">{notice}</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
    </main>
  );
}
