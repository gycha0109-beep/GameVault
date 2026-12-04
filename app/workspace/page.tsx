"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import BuildWorkflow from "./build-workflow";
import type {
  BuildStatus,
  DemoUser,
  OrganizationWorkspace,
  ProjectWorkspace,
  WorkspaceRole,
  WorkspaceSnapshot,
} from "@/lib/workspace/provider";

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

function jsonBody(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}

function roleLabel(role: WorkspaceRole): string {
  return { owner: "소유자", editor: "편집자", viewer: "조회자" }[role];
}

function buildStatusLabel(status: BuildStatus): string {
  return {
    quarantined: "격리됨 · 확인 필요",
    validating: "기본 검사 통과 · 승인 전",
    approved: "승인됨",
    rejected: "반려됨",
  }[status];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export default function WorkspacePage() {
  const [userId, setUserId] = useState("usr-owner");
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [memberUserId, setMemberUserId] = useState("");
  const [memberRole, setMemberRole] = useState<"editor" | "viewer">("editor");
  const [editingProjectId, setEditingProjectId] = useState("");
  const [editingName, setEditingName] = useState("");
  const [editingDescription, setEditingDescription] = useState("");

  const loadWorkspace = useCallback(async () => {
    const result = await api<WorkspaceSnapshot>(userId, "/api/mock/workspace");
    setWorkspace({ user: result.user, organizations: result.organizations });
    setOrganizationId((current) =>
      result.organizations.some((entry) => entry.organization.id === current)
        ? current
        : result.organizations[0]?.organization.id ?? "",
    );
  }, [userId]);

  useEffect(() => {
    setWorkspace(null);
    setError("");
    void loadWorkspace().catch((failure) => {
      setError(failure instanceof Error ? failure.message : "작업공간을 불러오지 못했습니다.");
    });
  }, [loadWorkspace]);

  const selected = useMemo<OrganizationWorkspace | undefined>(
    () => workspace?.organizations.find((entry) => entry.organization.id === organizationId),
    [workspace, organizationId],
  );

  async function run(action: () => Promise<void>, successMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await loadWorkspace();
      setNotice(successMessage);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "요청을 완료하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const result = await api<{ organization: { id: string } }>(
        userId, "/api/mock/organizations", jsonBody("POST", { name: organizationName }),
      );
      setOrganizationId(result.organization.id);
      setOrganizationName("");
    }, "새 조직을 만들었습니다.");
  }

  function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(selected.organization.id) + "/projects",
        jsonBody("POST", { name: projectName, description: projectDescription }),
      );
      setProjectName("");
      setProjectDescription("");
    }, "프로젝트를 만들었습니다.");
  }

  function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !editingProjectId) return;
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(selected.organization.id) +
          "/projects/" + encodeURIComponent(editingProjectId),
        jsonBody("PATCH", { name: editingName, description: editingDescription }),
      );
      setEditingProjectId("");
    }, "프로젝트를 수정했습니다.");
  }

  function deleteProject(projectId: string) {
    if (!selected) return;
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(selected.organization.id) +
          "/projects/" + encodeURIComponent(projectId),
        { method: "DELETE" },
      );
    }, "프로젝트를 삭제했습니다.");
  }

  function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !memberUserId) return;
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(selected.organization.id) + "/members",
        jsonBody("POST", { userId: memberUserId, role: memberRole }),
      );
      setMemberUserId("");
    }, "팀원을 추가했습니다.");
  }

  function changeMemberRole(targetUserId: string, role: "editor" | "viewer") {
    if (!selected) return;
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(selected.organization.id) +
          "/members/" + encodeURIComponent(targetUserId),
        jsonBody("PATCH", { role }),
      );
    }, "팀원 권한을 변경했습니다.");
  }

  function removeMember(targetUserId: string) {
    if (!selected) return;
    void run(async () => {
      await api(
        userId,
        "/api/mock/organizations/" + encodeURIComponent(selected.organization.id) +
          "/members/" + encodeURIComponent(targetUserId),
        { method: "DELETE" },
      );
    }, "팀원을 조직에서 제거했습니다.");
  }

  function uploadBuild(event: FormEvent<HTMLFormElement>, project: ProjectWorkspace) {
    event.preventDefault();
    const form = event.currentTarget;
    const tokenField = form.elements.namedItem("clientUploadId") as HTMLInputElement | null;
    if (tokenField && !tokenField.value) {
      tokenField.value = crypto.randomUUID().replace(/-/g, "");
    }

    void run(async () => {
      const formData = new FormData(form);
      const response = await fetch(
        "/api/mock/organizations/" + encodeURIComponent(project.organizationId) +
          "/projects/" + encodeURIComponent(project.id) + "/builds",
        {
          method: "POST",
          cache: "no-store",
          headers: { "x-gamevault-mock-user": userId },
          body: formData,
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.error) {
        throw new Error(payload?.error?.message ?? "빌드 업로드에 실패했습니다. (HTTP " + response.status + ")");
      }
      form.reset();
    }, "빌드 업로드가 접수됐습니다. 검사 결과와 격리 상태를 확인하세요.");
  }

  function beginEdit(project: ProjectWorkspace) {
    setEditingProjectId(project.id);
    setEditingName(project.name);
    setEditingDescription(project.description);
  }

  const isOwner = selected?.role === "owner";
  const canEditProjects = selected?.role === "owner" || selected?.role === "editor";

  return (
    <main className="shell workspace-shell">
      <header className="masthead workspace-masthead">
        <div>
          <p className="brand">GameVault</p>
          <span className="workspace-kicker">DEVELOPER WORKSPACE</span>
        </div>
        <div className="workspace-nav">
          <span className="badge">LOCAL MOCK</span>
          <Link href="/">스트리밍 테스트</Link>
        </div>
      </header>

      <h1>개발자 작업공간</h1>
      <p className="subtitle">조직과 팀 권한, 게임 빌드 심사, 테스트 캠페인 및 모의 스트리밍 흐름을 관리합니다.</p>

      <div className="mock-warning" role="note">
        <strong>테스트 환경</strong>
        <span>계정 전환은 실제 로그인이 아닙니다. 조직·빌드 정보와 파일은 서버 메모리에 저장되며 서버 재시작 시 초기화됩니다. 빌드는 파일당 50 MiB, 프로세스 전체 250 MiB까지 가능합니다.</span>
      </div>

      <section className="panel identity-panel">
        <div>
          <label htmlFor="mock-user">테스트 개발자 계정</label>
          <select id="mock-user" value={userId} disabled={busy} onChange={(event) => setUserId(event.target.value)}>
            <option value="usr-owner">Owner Demo · owner@gamevault.local</option>
            <option value="usr-editor">Editor Demo · editor@gamevault.local</option>
            <option value="usr-viewer">Viewer Demo · viewer@gamevault.local</option>
            <option value="usr-other">Other Studio Owner · owner@other-studio.local</option>
          </select>
        </div>
        <div className="identity-copy">
          <span className="muted">현재 선택된 사용자</span>
          <strong>{workspace?.user.displayName ?? "불러오는 중…"}</strong>
        </div>
      </section>

      <div className="workspace-grid">
        <section className="panel">
          <div className="section-heading">
            <div><h2>내 조직</h2><p className="hint">참여 중인 조직을 선택합니다.</p></div>
            <span className="count">{workspace?.organizations.length ?? 0}</span>
          </div>

          <label htmlFor="organization">현재 조직</label>
          <select
            id="organization"
            value={organizationId}
            disabled={busy || !workspace?.organizations.length}
            onChange={(event) => setOrganizationId(event.target.value)}
          >
            {workspace?.organizations.map((entry) => (
              <option key={entry.organization.id} value={entry.organization.id}>
                {entry.organization.name} · {roleLabel(entry.role)}
              </option>
            ))}
          </select>

          {selected && <div className="organization-meta"><span>{selected.organization.id}</span><strong>{roleLabel(selected.role)}</strong></div>}

          <form className="stack-form create-org-form" onSubmit={createOrganization}>
            <label htmlFor="organization-name">새 조직 만들기</label>
            <input id="organization-name" value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} minLength={2} maxLength={80} placeholder="예: My Indie Studio" required disabled={busy} />
            <button className="primary" type="submit" disabled={busy}>조직 생성</button>
          </form>
        </section>

        <section className="panel">
          <div className="section-heading">
            <div><h2>프로젝트 및 빌드</h2><p className="hint">프로젝트별 실행 빌드 버전을 관리합니다.</p></div>
            <span className="count">{selected?.projects.length ?? 0}</span>
          </div>

          {selected?.projects.length ? (
            <div className="project-list">
              {selected.projects.map((project) => (
                <article className="project-card" key={project.id}>
                  {editingProjectId === project.id ? (
                    <form className="stack-form" onSubmit={saveProject}>
                      <label htmlFor={"edit-name-" + project.id}>프로젝트 이름</label>
                      <input id={"edit-name-" + project.id} value={editingName} onChange={(event) => setEditingName(event.target.value)} required minLength={2} maxLength={80} disabled={busy} />
                      <label htmlFor={"edit-description-" + project.id}>설명</label>
                      <textarea id={"edit-description-" + project.id} value={editingDescription} onChange={(event) => setEditingDescription(event.target.value)} maxLength={500} rows={3} disabled={busy} />
                      <div className="actions">
                        <button className="primary" type="submit" disabled={busy}>저장</button>
                        <button type="button" disabled={busy} onClick={() => setEditingProjectId("")}>취소</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="project-card-heading"><h3>{project.name}</h3><span className="project-mark">PROJECT</span></div>
                      <p>{project.description || "설명이 없습니다."}</p>
                      <code>{project.slug}</code>
                      <div className="actions project-actions">
                        {canEditProjects && <button type="button" disabled={busy} onClick={() => beginEdit(project)}>수정</button>}
                        {isOwner && <button type="button" disabled={busy} onClick={() => deleteProject(project.id)}>삭제</button>}
                      </div>
                    </>
                  )}

                  <div className="build-section">
                    <div className="build-section-heading">
                      <h4>등록된 빌드</h4>
                      <span>{project.builds.length}</span>
                    </div>
                    {project.builds.length ? (
                      <div className="build-list">
                        {project.builds.map((build) => (
                          <div className="build-item" key={build.id}>
                            <div className="build-item-heading">
                              <strong>{build.version} · {build.fileName}</strong>
                              <span className={"build-status build-status-" + build.status}>{buildStatusLabel(build.status)}</span>
                            </div>
                            <p>{build.engine} · {build.targetOS === "proton" ? "Proton" : "Windows x64"} · {build.resolution} · {build.inputMode === "gamepad" ? "게임패드" : build.inputMode === "both" ? "키보드/마우스 + 게임패드" : "키보드/마우스"}</p>
                            <p>진입 파일: <code>{build.entryExecutable}</code></p>
                            <p>파일 {formatBytes(build.fileSizeBytes)} · 내부 파일 {build.archiveEntryCount}개 · 압축 해제 예정 {formatBytes(build.totalUncompressedBytes)}</p>
                            <p className="build-hash">SHA-256: <code>{build.sha256 ?? "계산되지 않음"}</code></p>
                            <p className="build-date">등록: {new Date(build.uploadedAt).toLocaleString("ko-KR")}</p>
                            {build.validationIssues.length > 0 && (
                              <ul className="build-issues">
                                {build.validationIssues.map((issue, index) => <li key={index}>{issue}</li>)}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : <p className="empty-state">등록된 실행 빌드가 없습니다.</p>}
                  </div>

                  {canEditProjects && (
                    <form className="stack-form build-upload-form" onSubmit={(event) => uploadBuild(event, project)}>
                      <h4>실행 빌드 ZIP 등록</h4>
                      <label htmlFor={"build-file-" + project.id}>ZIP 파일 (최대 50 MiB)</label>
                      <input id={"build-file-" + project.id} name="file" type="file" accept=".zip,application/zip" required disabled={busy} onChange={(event) => { const token = event.currentTarget.form?.elements.namedItem("clientUploadId") as HTMLInputElement | null; if (token) token.value = ""; }} />
                      <label htmlFor={"build-entry-" + project.id}>진입 실행 파일 경로</label>
                      <input id={"build-entry-" + project.id} name="entryExecutable" placeholder="예: Build/Game.exe" required maxLength={255} disabled={busy} />
                      <div className="build-form-grid">
                        <div>
                          <label htmlFor={"build-engine-" + project.id}>게임 엔진</label>
                          <select id={"build-engine-" + project.id} name="engine" defaultValue="Unity" disabled={busy}>
                            <option value="Unity">Unity</option>
                            <option value="Unreal Engine">Unreal Engine</option>
                            <option value="Godot">Godot</option>
                            <option value="Custom">기타</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor={"build-os-" + project.id}>실행 환경</label>
                          <select id={"build-os-" + project.id} name="targetOS" defaultValue="windows-x64" disabled={busy}>
                            <option value="windows-x64">Windows x64</option>
                            <option value="proton">Proton</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor={"build-resolution-" + project.id}>기본 해상도</label>
                          <select id={"build-resolution-" + project.id} name="resolution" defaultValue="1920x1080" disabled={busy}>
                            <option value="1280x720">1280 × 720</option>
                            <option value="1920x1080">1920 × 1080</option>
                            <option value="2560x1440">2560 × 1440</option>
                            <option value="3840x2160">3840 × 2160</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor={"build-input-" + project.id}>입력 방식</label>
                          <select id={"build-input-" + project.id} name="inputMode" defaultValue="keyboard-mouse" disabled={busy}>
                            <option value="keyboard-mouse">키보드 / 마우스</option>
                            <option value="gamepad">게임패드</option>
                            <option value="both">둘 다</option>
                          </select>
                        </div>
                      </div>
                      <input type="hidden" name="clientUploadId" value="" />
                      <button className="primary" type="submit" disabled={busy}>빌드 업로드 및 검사</button>
                    </form>
                  )}
                  <BuildWorkflow
                    userId={userId}
                    project={project}
                    isOwner={isOwner === true}
                    canEditProjects={canEditProjects === true}
                    onRefresh={loadWorkspace}
                  />
                </article>
              ))}
            </div>
          ) : <p className="empty-state">먼저 프로젝트를 생성하세요.</p>}

          {canEditProjects && (
            <form className="stack-form create-project-form" onSubmit={createProject}>
              <h3>프로젝트 추가</h3>
              <label htmlFor="project-name">프로젝트 이름</label>
              <input id="project-name" value={projectName} onChange={(event) => setProjectName(event.target.value)} minLength={2} maxLength={80} required disabled={busy} placeholder="게임 이름" />
              <label htmlFor="project-description">설명</label>
              <textarea id="project-description" value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} maxLength={500} rows={3} disabled={busy} placeholder="게임의 간단한 소개" />
              <button className="primary" type="submit" disabled={busy}>프로젝트 생성</button>
            </form>
          )}
          {!canEditProjects && <p className="permission-note">조회자 권한은 프로젝트와 빌드 정보를 읽을 수만 있습니다.</p>}
        </section>

        <section className="panel team-panel">
          <div className="section-heading">
            <div><h2>팀원 및 권한</h2><p className="hint">조직 소유자가 팀원 권한을 관리합니다.</p></div>
            <span className="count">{selected?.members.length ?? 0}</span>
          </div>

          {selected?.members.map((member) => (
            <div className="member-row" key={member.user.id}>
              <div className="member-details"><strong>{member.user.displayName}</strong><span>{member.user.email}</span></div>
              {isOwner && member.role !== "owner" ? (
                <div className="member-controls">
                  <select aria-label={member.user.displayName + " 권한"} value={member.role} disabled={busy} onChange={(event) => changeMemberRole(member.user.id, event.target.value as "editor" | "viewer")}>
                    <option value="editor">편집자</option>
                    <option value="viewer">조회자</option>
                  </select>
                  <button type="button" disabled={busy} onClick={() => removeMember(member.user.id)}>제거</button>
                </div>
              ) : <span className="role-chip">{roleLabel(member.role)}</span>}
            </div>
          ))}

          {isOwner && selected && (
            <form className="stack-form add-member-form" onSubmit={addMember}>
              <h3>테스트 팀원 추가</h3>
              <label htmlFor="member-user">사용자</label>
              <select id="member-user" value={memberUserId} onChange={(event) => setMemberUserId(event.target.value)} disabled={busy || !selected.availableUsers.length} required>
                <option value="">추가할 계정 선택</option>
                {selected.availableUsers.map((user: DemoUser) => <option key={user.id} value={user.id}>{user.displayName} · {user.email}</option>)}
              </select>
              <label htmlFor="member-role">권한</label>
              <select id="member-role" value={memberRole} onChange={(event) => setMemberRole(event.target.value as "editor" | "viewer")} disabled={busy}>
                <option value="editor">편집자</option>
                <option value="viewer">조회자</option>
              </select>
              <button className="primary" type="submit" disabled={busy || !memberUserId}>팀원 추가</button>
            </form>
          )}
          {!isOwner && <p className="permission-note">팀원 관리 권한은 조직 소유자에게만 있습니다.</p>}
        </section>
      </div>

      <div className="build-warning" role="note">
        <strong>빌드 검사 범위</strong>
        <span>현재는 파일 크기, SHA-256, ZIP 구조·경로·압축률과 진입 EXE 경로를 확인한 뒤 소유자가 제출 권리를 확인하고 모의 승인합니다. 악성코드 검사, 실제 게임 실행, GPU 호환성, 실제 테스터 초대, NDA 서명, 예산 예약 및 실제 관리자 심사는 아직 연결되지 않았습니다.</span>
      </div>

      {notice && <p className="feedback" role="status">{notice}</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
    </main>
  );
}
