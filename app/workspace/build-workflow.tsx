"use client";

import { useState, type FormEvent } from "react";
import type { Build, Campaign, ProjectWorkspace } from "@/lib/workspace/provider";
import type { StreamSession } from "@/lib/streaming/provider";

type Props = {
  userId: string;
  project: ProjectWorkspace;
  isOwner: boolean;
  canEditProjects: boolean;
  onRefresh: () => Promise<void>;
};

type ApiPayload<T> = { mode: "MOCK" } & T;

async function api<T>(userId: string, path: string, options: RequestInit = {}): Promise<ApiPayload<T>> {
  const response = await fetch(path, {
    cache: "no-store",
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-gamevault-mock-user": userId,
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.error) {
    throw new Error(payload?.error?.message ?? "요청을 완료하지 못했습니다. (HTTP " + response.status + ")");
  }
  return payload as ApiPayload<T>;
}

function statusLabel(status: Campaign["status"]): string {
  return {
    draft: "초안",
    approved: "모의 승인",
    active: "모의 실행 중",
    paused: "일시 중지",
    ended: "종료",
    cancelled: "취소",
  }[status];
}

function sessionStatusLabel(status: StreamSession["status"]): string {
  return {
    ACTIVATING: "준비 중",
    ACTIVE: "실행 가능",
    CONNECTED: "연결됨",
    PENDING_CLIENT_RECONNECTION: "재접속 대기",
    RECONNECTING: "재접속 중",
    TERMINATING: "종료 중",
    TERMINATED: "종료됨",
    ERROR: "오류",
  }[status];
}

export default function BuildWorkflow({
  userId,
  project,
  isOwner,
  canEditProjects,
  onRefresh,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState<Record<string, boolean>>({});
  const [sessions, setSessions] = useState<Record<string, StreamSession | undefined>>({});
  const [sessionTokens, setSessionTokens] = useState<Record<string, string>>({});

  async function run(action: () => Promise<void>, successMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await onRefresh();
      setNotice(successMessage);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "요청을 완료하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function reviewBuild(build: Build, decision: "approve" | "reject") {
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(project.organizationId) +
          "/projects/" + encodeURIComponent(project.id) +
          "/builds/" + encodeURIComponent(build.id) + "/review",
        {
          method: "POST",
          body: JSON.stringify({
            decision,
            rightsConfirmed: decision === "approve" && rightsConfirmed[build.id] === true,
            note: decision === "approve" ? "제출 권리 확인 및 기본 검사 결과 확인" : "소유자 수동 반려",
          }),
        },
      );
    }, decision === "approve" ? "빌드를 모의 승인했습니다." : "빌드를 반려했습니다.");
  }

  function createCampaign(event: FormEvent<HTMLFormElement>, build: Build) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const scheduledAt = String(values.get("scheduledAt") ?? "");
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(project.organizationId) +
          "/projects/" + encodeURIComponent(project.id) + "/campaigns",
        {
          method: "POST",
          body: JSON.stringify({
            buildId: build.id,
            name: values.get("name"),
            description: values.get("description"),
            scheduledAt: scheduledAt || undefined,
            maxParticipants: Number(values.get("maxParticipants")),
            maxConcurrentSessions: Number(values.get("maxConcurrentSessions")),
            sessionDurationMinutes: Number(values.get("sessionDurationMinutes")),
            ndaRequired: values.get("ndaRequired") === "on",
          }),
        },
      );
      form.reset();
    }, "테스트 캠페인을 초안으로 만들었습니다.");
  }

  function approveCampaign(campaign: Campaign) {
    void run(async () => {
      await api(
        userId,
        "/api/mock/campaigns/" + encodeURIComponent(campaign.id) + "/approve",
        { method: "POST" },
      );
    }, "캠페인을 모의 승인했습니다.");
  }

  function startSession(campaign: Campaign) {
    const clientToken = sessionTokens[campaign.id] ?? crypto.randomUUID().replace(/-/g, "");
    setSessionTokens((current) => ({ ...current, [campaign.id]: clientToken }));
    void run(async () => {
      const result = await api<{ session: StreamSession }>(
        userId,
        "/api/mock/campaigns/" + encodeURIComponent(campaign.id) + "/sessions",
        {
          method: "POST",
          body: JSON.stringify({ clientToken }),
        },
      );
      setSessions((current) => ({ ...current, [campaign.id]: result.session }));
      setSessionTokens((current) => {
        const next = { ...current };
        delete next[campaign.id];
        return next;
      });
    }, "모의 스트리밍 세션을 시작했습니다. 실제 GPU는 사용하지 않았습니다.");
  }

  function refreshSession(campaign: Campaign) {
    const session = sessions[campaign.id];
    if (!session) return;
    void run(async () => {
      const result = await api<{ session: StreamSession }>(
        userId,
        "/api/mock/campaigns/" + encodeURIComponent(campaign.id) +
          "/sessions/" + encodeURIComponent(session.streamSessionIdentifier),
      );
      setSessions((current) => ({ ...current, [campaign.id]: result.session }));
    }, "세션 상태를 갱신했습니다.");
  }

  function terminateSession(campaign: Campaign) {
    const session = sessions[campaign.id];
    if (!session) return;
    void run(async () => {
      const result = await api<{ session: StreamSession }>(
        userId,
        "/api/mock/campaigns/" + encodeURIComponent(campaign.id) +
          "/sessions/" + encodeURIComponent(session.streamSessionIdentifier),
        { method: "DELETE" },
      );
      setSessions((current) => ({ ...current, [campaign.id]: result.session }));
    }, "세션 종료 요청을 보냈습니다.");
  }

  const approvedBuilds = project.builds.filter((build) => build.status === "approved");

  return (
    <section className="workflow-section">
      <div className="workflow-heading">
        <div>
          <h4>빌드 심사</h4>
          <p>기본 검사를 통과한 빌드만 소유자가 권리 확인 후 모의 승인할 수 있습니다.</p>
        </div>
        <span className="workflow-count">{project.builds.filter((build) => build.status === "validating" || build.status === "quarantined").length}</span>
      </div>

      {project.builds.filter((build) => build.status === "validating" || build.status === "quarantined").length === 0 ? (
        <p className="empty-state">심사 대기 중인 빌드가 없습니다.</p>
      ) : (
        <div className="workflow-list">
          {project.builds.filter((build) => build.status === "validating" || build.status === "quarantined").map((build) => (
            <div className="workflow-item" key={build.id}>
              <div>
                <strong>{build.version} · {build.fileName}</strong>
                <p>{build.status === "validating" ? "기본 ZIP 검사 통과. 실제 악성코드 검사와 게임 실행 검증은 미수행입니다." : "ZIP 구조 또는 파일 검사에서 문제가 발견되어 격리된 상태입니다."}</p>
              </div>
              {isOwner ? (
                <div className="workflow-actions">
                  {build.status === "validating" && (
                    <label className="rights-check">
                      <input
                        type="checkbox"
                        checked={rightsConfirmed[build.id] === true}
                        disabled={busy}
                        onChange={(event) => setRightsConfirmed((current) => ({ ...current, [build.id]: event.target.checked }))}
                      />
                      제출 권리와 업로드 권한을 확인했습니다.
                    </label>
                  )}
                  <div className="actions">
                    {build.status === "validating" && (
                      <button className="primary" type="button" disabled={busy || rightsConfirmed[build.id] !== true} onClick={() => reviewBuild(build, "approve")}>모의 승인</button>
                    )}
                    <button type="button" disabled={busy} onClick={() => reviewBuild(build, "reject")}>반려</button>
                  </div>
                </div>
              ) : <span className="permission-note">빌드 심사는 소유자만 가능합니다.</span>}
            </div>
          ))}
        </div>
      )}

      {project.builds.some((build) => build.status === "approved" || build.status === "rejected") && (
        <div className="workflow-list review-history">
          {project.builds.filter((build) => build.status === "approved" || build.status === "rejected").map((build) => (
            <div className="workflow-item" key={build.id}>
              <div>
                <strong>{build.version} · {build.fileName}</strong>
                <p>{build.status === "approved" ? "소유자 모의 승인 완료" : "소유자 반려"}{build.reviewedAt ? " · " + new Date(build.reviewedAt).toLocaleString("ko-KR") : ""}</p>
                {build.reviewNote && <p>{build.reviewNote}</p>}
              </div>
              <span className={"build-status build-status-" + build.status}>{build.status === "approved" ? "승인됨" : "반려됨"}</span>
            </div>
          ))}
        </div>
      )}

      <div className="workflow-divider" />
      <div className="workflow-heading">
        <div>
          <h4>테스트 캠페인</h4>
          <p>승인된 빌드 버전을 고정해 테스트 캠페인 초안을 만듭니다.</p>
        </div>
        <span className="workflow-count">{project.campaigns.length}</span>
      </div>

      {canEditProjects && approvedBuilds.map((build) => (
        <form className="stack-form campaign-create-form" key={build.id} onSubmit={(event) => createCampaign(event, build)}>
          <h5>{build.version} · {build.fileName} 기반 캠페인</h5>
          <label htmlFor={"campaign-name-" + build.id}>캠페인 이름</label>
          <input id={"campaign-name-" + build.id} name="name" required minLength={2} maxLength={80} defaultValue={project.name + " " + build.version + " 테스트"} disabled={busy} />
          <label htmlFor={"campaign-description-" + build.id}>설명</label>
          <textarea id={"campaign-description-" + build.id} name="description" rows={2} maxLength={500} placeholder="테스트 목적과 확인할 항목" disabled={busy} />
          <label htmlFor={"campaign-schedule-" + build.id}>예정 시작 시간 (선택)</label>
          <input id={"campaign-schedule-" + build.id} name="scheduledAt" type="datetime-local" disabled={busy} />
          <div className="build-form-grid">
            <div>
              <label htmlFor={"campaign-testers-" + build.id}>최대 테스터</label>
              <select id={"campaign-testers-" + build.id} name="maxParticipants" defaultValue="5" disabled={busy}>
                <option value="1">1명</option>
                <option value="5">5명</option>
                <option value="10">10명</option>
                <option value="30">30명</option>
              </select>
            </div>
            <div>
              <label htmlFor={"campaign-concurrent-" + build.id}>동시 세션</label>
              <select id={"campaign-concurrent-" + build.id} name="maxConcurrentSessions" defaultValue="1" disabled={busy}>
                <option value="1">1개</option>
                <option value="2">2개</option>
                <option value="3">3개</option>
                <option value="5">5개</option>
              </select>
            </div>
            <div>
              <label htmlFor={"campaign-duration-" + build.id}>세션 시간</label>
              <select id={"campaign-duration-" + build.id} name="sessionDurationMinutes" defaultValue="15" disabled={busy}>
                <option value="5">5분</option>
                <option value="10">10분</option>
                <option value="15">15분</option>
                <option value="20">20분</option>
                <option value="30">30분</option>
              </select>
            </div>
            <div className="nda-field">
              <label>
                <input type="checkbox" name="ndaRequired" disabled={busy} />
                NDA 필요
              </label>
            </div>
          </div>
          <button className="primary" type="submit" disabled={busy}>캠페인 초안 생성</button>
        </form>
      ))}

      {project.campaigns.length === 0 ? (
        <p className="empty-state">아직 생성된 캠페인이 없습니다. 빌드를 승인한 뒤 캠페인을 만들 수 있습니다.</p>
      ) : (
        <div className="campaign-list">
          {project.campaigns.map((campaign) => {
            const session = sessions[campaign.id];
            return (
              <article className="campaign-card" key={campaign.id}>
                <div className="campaign-card-heading">
                  <div>
                    <strong>{campaign.name}</strong>
                    <p>{campaign.buildVersion} · 최대 {campaign.maxParticipants}명 · 동시 {campaign.maxConcurrentSessions}세션 · 세션 {campaign.sessionDurationMinutes}분</p>
                  </div>
                  <span className={"campaign-status campaign-status-" + campaign.status}>{statusLabel(campaign.status)}</span>
                </div>
                {campaign.description && <p>{campaign.description}</p>}
                <p className="campaign-meta">NDA {campaign.ndaRequired ? "필요" : "미설정"} · {campaign.scheduledAt ? new Date(campaign.scheduledAt).toLocaleString("ko-KR") : "일정 미지정"}</p>
                {campaign.status === "draft" && isOwner && (
                  <button className="primary" type="button" disabled={busy} onClick={() => approveCampaign(campaign)}>캠페인 모의 승인</button>
                )}
                {(campaign.status === "approved" || campaign.status === "active") && canEditProjects && (
                  <div className="campaign-session-controls">
                    <button className="primary" type="button" disabled={busy || (!!session && session.status !== "TERMINATED" && session.status !== "ERROR")} onClick={() => startSession(campaign)}>모의 스트리밍 시작</button>
                    {session && (
                      <div className="session-state">
                        <span>세션 {session.streamSessionIdentifier} · {sessionStatusLabel(session.status)}</span>
                        <div className="actions">
                          <button type="button" disabled={busy} onClick={() => refreshSession(campaign)}>상태 확인</button>
                          {session.status !== "TERMINATED" && session.status !== "ERROR" && (
                            <button type="button" disabled={busy || session.status === "TERMINATING"} onClick={() => terminateSession(campaign)}>세션 종료</button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <p className="mock-only-note">MOCK 전용 · 실제 GPU 할당, 비용 예약, 테스터 초대 및 NDA 서명은 연결되지 않았습니다.</p>
              </article>
            );
          })}
        </div>
      )}

      {notice && <p className="feedback" role="status">{notice}</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
    </section>
  );
}
