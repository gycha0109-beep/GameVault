import { createHash, randomUUID } from "node:crypto";
import { inspectZipArchive, MAX_BUILD_BYTES, MAX_TOTAL_BUILD_BYTES } from "./zip-validation.ts";

export type WorkspaceRole = "owner" | "editor" | "viewer";
export type BuildStatus = "quarantined" | "validating" | "approved" | "rejected";
export type BuildTargetOS = "windows-x64" | "proton";
export type BuildInputMode = "keyboard-mouse" | "gamepad" | "both";

export interface DemoUser {
  id: string;
  email: string;
  displayName: string;
}

export interface Organization {
  id: string;
  name: string;
  createdAt: string;
}

export interface Membership {
  user: DemoUser;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface Build {
  id: string;
  organizationId: string;
  projectId: string;
  version: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string | null;
  entryExecutable: string;
  engine: string;
  targetOS: BuildTargetOS;
  resolution: string;
  inputMode: BuildInputMode;
  status: BuildStatus;
  archiveEntryCount: number;
  totalUncompressedBytes: number;
  validationIssues: string[];
  uploadedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
}

export type CampaignStatus = "draft" | "approved" | "active" | "paused" | "ended" | "cancelled";
export type CampaignSessionStatus =
  | "RESERVED"
  | "ACTIVATING"
  | "ACTIVE"
  | "CONNECTED"
  | "PENDING_CLIENT_RECONNECTION"
  | "RECONNECTING"
  | "TERMINATING"
  | "TERMINATED"
  | "ERROR";

export interface Campaign {
  id: string;
  organizationId: string;
  projectId: string;
  buildId: string;
  buildVersion: string;
  name: string;
  description: string;
  scheduledAt: string | null;
  maxParticipants: number;
  maxConcurrentSessions: number;
  sessionDurationMinutes: number;
  ndaRequired: boolean;
  status: CampaignStatus;
  streamGroupIdentifier: string;
  applicationIdentifier: string;
  mockOnly: true;
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  startedAt: string | null;
}

export interface CreateCampaignInput {
  name: unknown;
  description?: unknown;
  scheduledAt?: unknown;
  maxParticipants?: unknown;
  maxConcurrentSessions?: unknown;
  sessionDurationMinutes?: unknown;
  ndaRequired?: unknown;
}

interface CampaignSessionRecord {
  clientToken: string;
  sessionId: string | null;
  status: CampaignSessionStatus;
}

export interface ProjectWorkspace extends Project {
  builds: Build[];
  campaigns: Campaign[];
}

export interface OrganizationWorkspace {
  organization: Organization;
  role: WorkspaceRole;
  members: Membership[];
  projects: ProjectWorkspace[];
  availableUsers: DemoUser[];
}

export interface WorkspaceSnapshot {
  user: DemoUser;
  organizations: OrganizationWorkspace[];
}

export type WorkspaceErrorCode =
  | "UNAUTHENTICATED"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE";

export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode;

  constructor(code: WorkspaceErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface MembershipRecord {
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
}

interface ProviderOptions {
  now?: () => Date;
  createId?: () => string;
}

export interface UploadBuildInput {
  fileName: unknown;
  fileSizeBytes: number;
  bytes: Uint8Array;
  entryExecutable: unknown;
  engine: unknown;
  targetOS: unknown;
  resolution: unknown;
  inputMode: unknown;
  clientUploadId?: unknown;
}

const demoUsers: DemoUser[] = [
  { id: "usr-owner", email: "owner@gamevault.local", displayName: "Owner Demo" },
  { id: "usr-editor", email: "editor@gamevault.local", displayName: "Editor Demo" },
  { id: "usr-viewer", email: "viewer@gamevault.local", displayName: "Viewer Demo" },
  { id: "usr-other", email: "owner@other-studio.local", displayName: "Other Studio Owner" },
];

const supportedResolutions = new Set(["1280x720", "1920x1080", "2560x1440", "3840x2160"]);

function cleanText(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== "string") {
    throw new WorkspaceError("INVALID_INPUT", field + "은(는) 문자열이어야 합니다.");
  }
  const result = value.trim();
  if (result.length < min || result.length > max) {
    throw new WorkspaceError("INVALID_INPUT", field + "은(는) " + min + "~" + max + "자여야 합니다.");
  }
  return result;
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number, field: string): number {
  const result = value === undefined ? fallback : typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(result) || result < min || result > max) {
    throw new WorkspaceError("INVALID_INPUT", field + "은(는) " + min + "~" + max + " 사이의 정수여야 합니다.");
  }
  return result;
}

function slugFor(name: string, id: string): string {
  const base = name.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return (base || "project") + "-" + id.slice(-6);
}

function safeArchivePath(value: string): string {
  return value.replace(/\\/g, "/");
}

export class MemoryWorkspaceProvider {
  private readonly users = new Map(demoUsers.map((user) => [user.id, user]));
  private readonly organizations = new Map<string, Organization>();
  private readonly memberships = new Map<string, Map<string, MembershipRecord>>();
  private readonly projects = new Map<string, Project>();
  private readonly builds = new Map<string, Build>();
  private readonly buildFiles = new Map<string, Uint8Array>();
  private readonly uploadRequests = new Map<string, { sha256: string; buildId: string }>();
  private readonly campaigns = new Map<string, Campaign>();
  private readonly campaignSessions = new Map<string, Map<string, CampaignSessionRecord>>();
  private readonly now: () => Date;
  private readonly createId: () => string;

  constructor(options: ProviderOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.createId = options.createId ?? randomUUID;
    this.seed();
  }

  private timestamp(): string {
    return this.now().toISOString();
  }

  private seed(): void {
    const createdAt = this.timestamp();
    this.organizations.set("org-demo", { id: "org-demo", name: "Northstar Studio", createdAt });
    this.organizations.set("org-other", { id: "org-other", name: "Other Studio", createdAt });
    this.memberships.set("org-demo", new Map([
      ["usr-owner", { userId: "usr-owner", role: "owner", joinedAt: createdAt }],
      ["usr-editor", { userId: "usr-editor", role: "editor", joinedAt: createdAt }],
      ["usr-viewer", { userId: "usr-viewer", role: "viewer", joinedAt: createdAt }],
    ]));
    this.memberships.set("org-other", new Map([
      ["usr-other", { userId: "usr-other", role: "owner", joinedAt: createdAt }],
    ]));
    this.projects.set("project-demo", {
      id: "project-demo",
      organizationId: "org-demo",
      name: "First Adventure",
      slug: "first-adventure-demo",
      description: "첫 번째 GameVault 테스트 프로젝트입니다.",
      createdAt,
      updatedAt: createdAt,
    });
    this.projects.set("project-other", {
      id: "project-other",
      organizationId: "org-other",
      name: "Private Prototype",
      slug: "private-prototype-other",
      description: "다른 조직에 속한 비공개 프로젝트입니다.",
      createdAt,
      updatedAt: createdAt,
    });
  }

  private requireUser(userId: string): DemoUser {
    const user = this.users.get(userId);
    if (!user) throw new WorkspaceError("UNAUTHENTICATED", "테스트 사용자 계정을 찾을 수 없습니다.");
    return { ...user };
  }

  private requireOrganization(userId: string, organizationId: string): { organization: Organization; role: WorkspaceRole } {
    const organization = this.organizations.get(organizationId);
    const membership = this.memberships.get(organizationId)?.get(userId);
    if (!organization || !membership) {
      throw new WorkspaceError("NOT_FOUND", "조직을 찾을 수 없습니다.");
    }
    return { organization: { ...organization }, role: membership.role };
  }

  private requireRole(userId: string, organizationId: string, allowed: WorkspaceRole[]): WorkspaceRole {
    const { role } = this.requireOrganization(userId, organizationId);
    if (!allowed.includes(role)) {
      throw new WorkspaceError("FORBIDDEN", "이 작업을 수행할 권한이 없습니다.");
    }
    return role;
  }

  getWorkspace(userId: string): WorkspaceSnapshot {
    const user = this.requireUser(userId);
    const organizations: OrganizationWorkspace[] = [];
    for (const [organizationId, members] of this.memberships) {
      const ownMembership = members.get(userId);
      if (!ownMembership) continue;
      const organization = this.organizations.get(organizationId);
      if (!organization) continue;
      const memberList = [...members.values()].flatMap((membership) => {
        const member = this.users.get(membership.userId);
        return member ? [{ user: { ...member }, role: membership.role, joinedAt: membership.joinedAt }] : [];
      });
      const projectList: ProjectWorkspace[] = [...this.projects.values()]
        .filter((project) => project.organizationId === organizationId)
        .map((project) => ({
          ...project,
          builds: [...this.builds.values()]
            .filter((build) => build.projectId === project.id)
            .map((build) => ({ ...build, validationIssues: [...build.validationIssues] })),
          campaigns: [...this.campaigns.values()]
            .filter((campaign) => campaign.projectId === project.id)
            .map((campaign) => ({ ...campaign })),
        }));
      const availableUsers = ownMembership.role === "owner"
        ? [...this.users.values()].filter((candidate) => !members.has(candidate.id)).map((candidate) => ({ ...candidate }))
        : [];
      organizations.push({
        organization: { ...organization },
        role: ownMembership.role,
        members: memberList,
        projects: projectList,
        availableUsers,
      });
    }
    return { user, organizations };
  }

  createOrganization(userId: string, name: unknown): Organization {
    this.requireUser(userId);
    const cleanName = cleanText(name, "조직 이름", 2, 80);
    const id = "org-" + this.createId();
    const organization = { id, name: cleanName, createdAt: this.timestamp() };
    this.organizations.set(id, organization);
    this.memberships.set(id, new Map([
      [userId, { userId, role: "owner", joinedAt: organization.createdAt }],
    ]));
    return { ...organization };
  }

  addMember(userId: string, organizationId: string, targetUserId: unknown, role: unknown): Membership {
    this.requireRole(userId, organizationId, ["owner"]);
    if (typeof targetUserId !== "string" || !this.users.has(targetUserId)) {
      throw new WorkspaceError("INVALID_INPUT", "추가할 테스트 사용자를 선택하세요.");
    }
    if (role !== "editor" && role !== "viewer") {
      throw new WorkspaceError("INVALID_INPUT", "팀원 역할은 editor 또는 viewer여야 합니다.");
    }
    const members = this.memberships.get(organizationId)!;
    if (members.has(targetUserId)) {
      throw new WorkspaceError("CONFLICT", "이미 조직에 포함된 사용자입니다.");
    }
    const memberRole: WorkspaceRole = role;
    const record = { userId: targetUserId, role: memberRole, joinedAt: this.timestamp() };
    members.set(targetUserId, record);
    return { user: this.requireUser(targetUserId), role: memberRole, joinedAt: record.joinedAt };
  }

  updateMemberRole(userId: string, organizationId: string, targetUserId: string, role: unknown): Membership {
    this.requireRole(userId, organizationId, ["owner"]);
    const members = this.memberships.get(organizationId)!;
    const current = members.get(targetUserId);
    if (!current) throw new WorkspaceError("NOT_FOUND", "팀원을 찾을 수 없습니다.");
    if (current.role === "owner") {
      throw new WorkspaceError("CONFLICT", "조직 소유자의 역할은 이 화면에서 변경할 수 없습니다.");
    }
    if (role !== "editor" && role !== "viewer") {
      throw new WorkspaceError("INVALID_INPUT", "팀원 역할은 editor 또는 viewer여야 합니다.");
    }
    current.role = role;
    return { user: this.requireUser(targetUserId), role, joinedAt: current.joinedAt };
  }

  removeMember(userId: string, organizationId: string, targetUserId: string): void {
    this.requireRole(userId, organizationId, ["owner"]);
    const members = this.memberships.get(organizationId)!;
    const current = members.get(targetUserId);
    if (!current) throw new WorkspaceError("NOT_FOUND", "팀원을 찾을 수 없습니다.");
    if (current.role === "owner") {
      throw new WorkspaceError("CONFLICT", "조직 소유자는 제거할 수 없습니다.");
    }
    members.delete(targetUserId);
  }

  listProjects(userId: string, organizationId: string): Project[] {
    this.requireOrganization(userId, organizationId);
    return [...this.projects.values()]
      .filter((project) => project.organizationId === organizationId)
      .map((project) => ({ ...project }));
  }

  createProject(userId: string, organizationId: string, input: { name: unknown; description?: unknown }): Project {
    this.requireRole(userId, organizationId, ["owner", "editor"]);
    const name = cleanText(input.name, "프로젝트 이름", 2, 80);
    const description = input.description === undefined ? "" : cleanText(input.description, "설명", 0, 500);
    const id = "project-" + this.createId();
    const timestamp = this.timestamp();
    const project: Project = {
      id,
      organizationId,
      name,
      slug: slugFor(name, id),
      description,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.projects.set(id, project);
    return { ...project };
  }

  updateProject(
    userId: string,
    organizationId: string,
    projectId: string,
    input: { name?: unknown; description?: unknown },
  ): Project {
    this.requireRole(userId, organizationId, ["owner", "editor"]);
    const project = this.projects.get(projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    }
    if (input.name !== undefined) project.name = cleanText(input.name, "프로젝트 이름", 2, 80);
    if (input.description !== undefined) project.description = cleanText(input.description, "설명", 0, 500);
    project.updatedAt = this.timestamp();
    return { ...project };
  }

  uploadBuild(
    userId: string,
    organizationId: string,
    projectId: string,
    input: UploadBuildInput,
  ): Build {
    this.requireRole(userId, organizationId, ["owner", "editor"]);
    const clientUploadId = cleanText(input.clientUploadId, "업로드 재시도 식별자", 16, 128);
    if (!/^[a-zA-Z0-9_-]+$/.test(clientUploadId)) {
      throw new WorkspaceError("INVALID_INPUT", "업로드 재시도 식별자가 올바르지 않습니다.");
    }
    const project = this.projects.get(projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    }

    const fileName = cleanText(input.fileName, "ZIP 파일 이름", 1, 255);
    const entryExecutable = cleanText(input.entryExecutable, "진입 실행 파일", 1, 255);
    const engine = cleanText(input.engine, "게임 엔진", 2, 40);
    if (input.targetOS !== "windows-x64" && input.targetOS !== "proton") {
      throw new WorkspaceError("INVALID_INPUT", "지원 대상 OS를 선택하세요.");
    }
    if (typeof input.resolution !== "string" || !supportedResolutions.has(input.resolution)) {
      throw new WorkspaceError("INVALID_INPUT", "지원 해상도를 선택하세요.");
    }
    if (input.inputMode !== "keyboard-mouse" && input.inputMode !== "gamepad" && input.inputMode !== "both") {
      throw new WorkspaceError("INVALID_INPUT", "입력 방식을 선택하세요.");
    }
    if (!Number.isSafeInteger(input.fileSizeBytes) || input.fileSizeBytes < 0) {
      throw new WorkspaceError("INVALID_INPUT", "파일 크기 정보가 올바르지 않습니다.");
    }

    const bytes = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array();
    const issues: string[] = [];
    let sha256: string | null = null;
    let archiveEntryCount = 0;
    let totalUncompressedBytes = 0;

    if (fileName.includes("/") || fileName.includes("\\") || fileName.includes("\0")) {
      issues.push("파일 이름에 경로 문자를 사용할 수 없습니다.");
    }
    if (!fileName.toLowerCase().endsWith(".zip")) issues.push("실행 빌드는 ZIP 파일이어야 합니다.");
    if (input.fileSizeBytes === 0) issues.push("빈 파일은 등록할 수 없습니다.");
    if (input.fileSizeBytes > MAX_BUILD_BYTES) issues.push("ZIP 파일은 50 MiB 이하여야 합니다.");
    if (input.fileSizeBytes <= MAX_BUILD_BYTES && bytes.length !== input.fileSizeBytes) {
      issues.push("업로드된 파일 크기와 전송된 데이터 크기가 일치하지 않습니다.");
    }

    if (input.fileSizeBytes <= MAX_BUILD_BYTES && bytes.length === input.fileSizeBytes && bytes.length > 0) {
      sha256 = createHash("sha256").update(bytes).digest("hex");
      const inspection = inspectZipArchive(bytes);
      issues.push(...inspection.issues);
      archiveEntryCount = inspection.entries.length;
      totalUncompressedBytes = inspection.totalUncompressedBytes;

      const normalizedEntry = safeArchivePath(entryExecutable);
      if (
        normalizedEntry.startsWith("/") ||
        /^[a-zA-Z]:/.test(normalizedEntry) ||
        normalizedEntry.split("/").some((part) => part === ".." || part === "." || part === "")
      ) {
        issues.push("진입 실행 파일 경로가 올바르지 않습니다.");
      } else if (!inspection.entries.some((entry) => entry.toLowerCase() === normalizedEntry.toLowerCase())) {
        issues.push("지정한 진입 실행 파일이 ZIP 내부에 없습니다.");
      }
    } else if (input.fileSizeBytes > MAX_BUILD_BYTES) {
      issues.push("용량 초과 파일은 격리 상태로 보관하며 심사할 수 없습니다.");
    }

    if (!entryExecutable.toLowerCase().endsWith(".exe")) {
      issues.push("V1 진입 실행 파일은 Windows EXE여야 합니다.");
    }

    const uploadKey = [userId, organizationId, projectId, clientUploadId].join(":");
    if (sha256) {
      const previous = this.uploadRequests.get(uploadKey);
      if (previous) {
        if (previous.sha256 !== sha256) {
          throw new WorkspaceError("CONFLICT", "같은 업로드 식별자로 다른 파일을 등록할 수 없습니다.");
        }
        const previousBuild = this.builds.get(previous.buildId);
        if (previousBuild) return { ...previousBuild, validationIssues: [...previousBuild.validationIssues] };
      }
    }

    if (bytes.length > 0 && input.fileSizeBytes <= MAX_BUILD_BYTES) {
      const retainedBytes = [...this.buildFiles.values()].reduce((total, file) => total + file.byteLength, 0);
      if (retainedBytes + bytes.length > MAX_TOTAL_BUILD_BYTES) {
        throw new WorkspaceError("PAYLOAD_TOO_LARGE", "로컬 테스트 환경의 빌드 보관 한도 250 MiB를 초과했습니다.");
      }
    }

    const existingVersions = [...this.builds.values()].filter((build) => build.projectId === projectId).length;
    const id = "build-" + this.createId();
    const build: Build = {
      id,
      organizationId,
      projectId,
      version: "v" + (existingVersions + 1),
      fileName,
      fileSizeBytes: input.fileSizeBytes,
      sha256,
      entryExecutable,
      engine,
      targetOS: input.targetOS,
      resolution: input.resolution,
      inputMode: input.inputMode,
      status: issues.length > 0 ? "quarantined" : "validating",
      archiveEntryCount,
      totalUncompressedBytes,
      validationIssues: [...new Set(issues)],
      uploadedAt: this.timestamp(),
      reviewedAt: null,
      reviewedBy: null,
      reviewNote: null,
    };

    this.builds.set(id, build);
    if (sha256) this.uploadRequests.set(uploadKey, { sha256, buildId: id });
    if (bytes.length > 0 && input.fileSizeBytes <= MAX_BUILD_BYTES) {
      this.buildFiles.set(id, new Uint8Array(bytes));
    }
    return { ...build, validationIssues: [...build.validationIssues] };
  }

  listBuilds(userId: string, organizationId: string, projectId: string): Build[] {
    this.requireOrganization(userId, organizationId);
    const project = this.projects.get(projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    }
    return [...this.builds.values()]
      .filter((build) => build.projectId === projectId)
      .map((build) => ({ ...build, validationIssues: [...build.validationIssues] }));
  }

  reviewBuild(
    userId: string,
    organizationId: string,
    projectId: string,
    buildId: string,
    input: { decision: unknown; rightsConfirmed?: unknown; note?: unknown },
  ): Build {
    this.requireRole(userId, organizationId, ["owner"]);
    const project = this.projects.get(projectId);
    const build = this.builds.get(buildId);
    if (!project || project.organizationId !== organizationId || !build || build.projectId !== projectId || build.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "빌드를 찾을 수 없습니다.");
    }
    if (input.decision !== "approve" && input.decision !== "reject") {
      throw new WorkspaceError("INVALID_INPUT", "심사 결과는 approve 또는 reject여야 합니다.");
    }
    const note = input.note === undefined ? "" : cleanText(input.note, "심사 메모", 0, 500);

    if (input.decision === "approve") {
      if (input.rightsConfirmed !== true) {
        throw new WorkspaceError("INVALID_INPUT", "빌드의 권리 및 제출 권한을 확인해야 승인할 수 있습니다.");
      }
      if (build.status !== "validating" || build.validationIssues.length > 0) {
        throw new WorkspaceError("CONFLICT", "기본 검사를 통과한 빌드만 승인할 수 있습니다.");
      }
      const bytes = this.buildFiles.get(buildId);
      if (
        !bytes ||
        bytes.byteLength !== build.fileSizeBytes ||
        !build.sha256 ||
        createHash("sha256").update(bytes).digest("hex") !== build.sha256
      ) {
        throw new WorkspaceError("CONFLICT", "저장된 빌드 파일의 크기 또는 SHA-256이 일치하지 않습니다.");
      }
      const inspection = inspectZipArchive(bytes);
      const entry = safeArchivePath(build.entryExecutable);
      if (inspection.issues.length > 0 || !inspection.entries.some((item) => item.toLowerCase() === entry.toLowerCase())) {
        throw new WorkspaceError("CONFLICT", "승인 직전 ZIP 구조 또는 진입 파일 재검증에 실패했습니다.");
      }
      build.status = "approved";
      build.reviewNote = note || "제출 권리 확인 및 기본 구조 검사 확인 완료";
    } else {
      if (build.status !== "validating" && build.status !== "quarantined") {
        throw new WorkspaceError("CONFLICT", "검토 대기 또는 격리 상태의 빌드만 반려할 수 있습니다.");
      }
      build.status = "rejected";
      build.reviewNote = note || "소유자 수동 반려";
    }

    build.reviewedAt = this.timestamp();
    build.reviewedBy = userId;
    return { ...build, validationIssues: [...build.validationIssues] };
  }

  listCampaigns(userId: string, organizationId: string, projectId: string): Campaign[] {
    this.requireOrganization(userId, organizationId);
    const project = this.projects.get(projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    }
    return [...this.campaigns.values()]
      .filter((campaign) => campaign.organizationId === organizationId && campaign.projectId === projectId)
      .map((campaign) => ({ ...campaign }));
  }

  createCampaign(
    userId: string,
    organizationId: string,
    projectId: string,
    buildId: string,
    input: CreateCampaignInput,
  ): Campaign {
    this.requireRole(userId, organizationId, ["owner", "editor"]);
    const project = this.projects.get(projectId);
    const build = this.builds.get(buildId);
    if (!project || project.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    }
    if (!build || build.organizationId !== organizationId || build.projectId !== projectId) {
      throw new WorkspaceError("NOT_FOUND", "선택한 빌드를 찾을 수 없습니다.");
    }
    if (build.status !== "approved") {
      throw new WorkspaceError("CONFLICT", "승인된 빌드만 테스트 캠페인에 연결할 수 있습니다.");
    }

    const name = cleanText(input.name, "캠페인 이름", 2, 80);
    const description = input.description === undefined ? "" : cleanText(input.description, "설명", 0, 500);
    const maxParticipants = boundedInteger(input.maxParticipants, 5, 1, 30, "최대 테스터");
    const maxConcurrentSessions = boundedInteger(input.maxConcurrentSessions, 1, 1, 5, "동시 세션");
    const sessionDurationMinutes = boundedInteger(input.sessionDurationMinutes, 15, 5, 30, "세션 시간");
    if (maxConcurrentSessions > maxParticipants) {
      throw new WorkspaceError("INVALID_INPUT", "동시 세션 수는 최대 테스터 수를 초과할 수 없습니다.");
    }
    const ndaRequired = input.ndaRequired === undefined ? false : input.ndaRequired;
    if (typeof ndaRequired !== "boolean") {
      throw new WorkspaceError("INVALID_INPUT", "NDA 필요 여부는 true 또는 false여야 합니다.");
    }

    let scheduledAt: string | null = null;
    if (input.scheduledAt !== undefined && input.scheduledAt !== null && input.scheduledAt !== "") {
      if (typeof input.scheduledAt !== "string" || !Number.isFinite(Date.parse(input.scheduledAt))) {
        throw new WorkspaceError("INVALID_INPUT", "예정 시작 시간이 올바르지 않습니다.");
      }
      scheduledAt = new Date(input.scheduledAt).toISOString();
    }

    const id = "campaign-" + this.createId();
    const campaign: Campaign = {
      id,
      organizationId,
      projectId,
      buildId,
      buildVersion: build.version,
      name,
      description,
      scheduledAt,
      maxParticipants,
      maxConcurrentSessions,
      sessionDurationMinutes,
      ndaRequired,
      status: "draft",
      streamGroupIdentifier: "sg-" + this.createId(),
      applicationIdentifier: "app-" + this.createId(),
      mockOnly: true,
      createdAt: this.timestamp(),
      approvedAt: null,
      approvedBy: null,
      startedAt: null,
    };
    this.campaigns.set(id, campaign);
    return { ...campaign };
  }

  private requireCampaign(userId: string, campaignId: string, allowedRoles: WorkspaceRole[]): Campaign {
    const campaign = this.campaigns.get(campaignId);
    if (!campaign) throw new WorkspaceError("NOT_FOUND", "캠페인을 찾을 수 없습니다.");
    this.requireRole(userId, campaign.organizationId, allowedRoles);
    const project = this.projects.get(campaign.projectId);
    if (!project || project.organizationId !== campaign.organizationId) {
      throw new WorkspaceError("NOT_FOUND", "캠페인 프로젝트를 찾을 수 없습니다.");
    }
    return campaign;
  }

  approveCampaign(userId: string, campaignId: string): Campaign {
    const campaign = this.requireCampaign(userId, campaignId, ["owner"]);
    if (campaign.status !== "draft") {
      throw new WorkspaceError("CONFLICT", "초안 상태의 캠페인만 승인할 수 있습니다.");
    }
    const build = this.builds.get(campaign.buildId);
    if (!build || build.status !== "approved") {
      throw new WorkspaceError("CONFLICT", "캠페인에 연결된 빌드가 승인 상태가 아닙니다.");
    }
    campaign.status = "approved";
    campaign.approvedAt = this.timestamp();
    campaign.approvedBy = userId;
    return { ...campaign };
  }

  getCampaignForStream(userId: string, campaignId: string): Campaign {
    const campaign = this.requireCampaign(userId, campaignId, ["owner", "editor"]);
    if (campaign.status !== "approved" && campaign.status !== "active") {
      throw new WorkspaceError("CONFLICT", "모의 스트리밍은 승인된 캠페인에서만 시작할 수 있습니다.");
    }
    const build = this.builds.get(campaign.buildId);
    if (!build || build.status !== "approved") {
      throw new WorkspaceError("CONFLICT", "캠페인 빌드가 승인 상태가 아닙니다.");
    }
    return { ...campaign };
  }

  reserveCampaignSession(
    userId: string,
    campaignId: string,
    clientToken: unknown,
  ): { replayed: boolean; sessionId: string | null } {
    const campaign = this.getCampaignForStream(userId, campaignId);
    const token = cleanText(clientToken, "세션 재시도 식별자", 32, 128);
    if (!/^[\x21-\x7E]+$/.test(token)) {
      throw new WorkspaceError("INVALID_INPUT", "세션 재시도 식별자는 공백 없는 ASCII여야 합니다.");
    }
    const sessions = this.campaignSessions.get(campaignId) ?? new Map<string, CampaignSessionRecord>();
    const previous = sessions.get(token);
    if (previous) return { replayed: true, sessionId: previous.sessionId };

    const activeCount = [...sessions.values()].filter(
      (session) => session.status !== "TERMINATED" && session.status !== "ERROR",
    ).length;
    if (activeCount >= campaign.maxConcurrentSessions) {
      throw new WorkspaceError("CONFLICT", "캠페인의 동시 세션 한도에 도달했습니다.");
    }

    sessions.set(token, { clientToken: token, sessionId: null, status: "RESERVED" });
    this.campaignSessions.set(campaignId, sessions);
    return { replayed: false, sessionId: null };
  }

  recordCampaignSession(
    userId: string,
    campaignId: string,
    clientToken: string,
    sessionId: string,
    status: CampaignSessionStatus,
  ): void {
    const campaign = this.requireCampaign(userId, campaignId, ["owner", "editor"]);
    const sessions = this.campaignSessions.get(campaignId);
    const record = sessions?.get(clientToken);
    if (!record) throw new WorkspaceError("CONFLICT", "캠페인 세션 예약을 찾을 수 없습니다.");
    if (record.sessionId && record.sessionId !== sessionId) {
      throw new WorkspaceError("CONFLICT", "재시도 식별자가 다른 세션에 연결되어 있습니다.");
    }
    record.sessionId = sessionId;
    record.status = status;
    if (campaign.status === "approved") {
      campaign.status = "active";
      campaign.startedAt = this.timestamp();
    }
  }

  releaseCampaignSessionReservation(userId: string, campaignId: string, clientToken: string): void {
    this.requireCampaign(userId, campaignId, ["owner", "editor"]);
    const sessions = this.campaignSessions.get(campaignId);
    const record = sessions?.get(clientToken);
    if (record && record.sessionId === null && record.status === "RESERVED") {
      sessions!.delete(clientToken);
    }
  }

  updateCampaignSessionStatus(
    userId: string,
    campaignId: string,
    sessionId: string,
    status: CampaignSessionStatus,
  ): void {
    this.requireCampaign(userId, campaignId, ["owner", "editor"]);
    const record = [...(this.campaignSessions.get(campaignId)?.values() ?? [])]
      .find((session) => session.sessionId === sessionId);
    if (!record) throw new WorkspaceError("NOT_FOUND", "캠페인에 연결된 세션을 찾을 수 없습니다.");
    record.status = status;
  }

  deleteProject(userId: string, organizationId: string, projectId: string): void {
    this.requireRole(userId, organizationId, ["owner"]);
    const project = this.projects.get(projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new WorkspaceError("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    }
    const projectCampaigns = [...this.campaigns.values()].filter((campaign) => campaign.projectId === projectId);
    for (const campaign of projectCampaigns) {
      const sessions = this.campaignSessions.get(campaign.id);
      const activeSessions = [...(sessions?.values() ?? [])].filter(
        (session) => session.status !== "TERMINATED" && session.status !== "ERROR",
      );
      if (activeSessions.length > 0) {
        throw new WorkspaceError("CONFLICT", "실행 중인 캠페인 세션을 종료한 뒤 프로젝트를 삭제하세요.");
      }
    }
    for (const campaign of projectCampaigns) {
      this.campaigns.delete(campaign.id);
      this.campaignSessions.delete(campaign.id);
    }
    for (const [buildId, build] of this.builds) {
      if (build.projectId === projectId) {
        this.builds.delete(buildId);
        this.buildFiles.delete(buildId);
        for (const [key, request] of this.uploadRequests) {
          if (request.buildId === buildId) this.uploadRequests.delete(key);
        }
      }
    }
    this.projects.delete(projectId);
  }
}
