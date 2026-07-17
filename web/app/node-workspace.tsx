"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_AGENT_API_URL ?? "http://127.0.0.1:8000";

const SITE_FILES = ["index.html", "style.css", "script.js"] as const;
const MAX_MATERIALS = 64;
type SiteFilename = (typeof SITE_FILES)[number];
type StepOutput = SiteFilename | "preview";
type AgentHealth = "checking" | "ready" | "needs-key" | "offline";
type StepState = "locked" | "ready" | "running" | "done" | "error" | "skipped";
type PanelMode = "brief" | "step" | "file" | "preview";
type WorkflowMode = "create" | "revise";
type AppMode = "builder" | "chat";

type PlanStep = {
  title: string;
  detail: string;
  output: StepOutput;
  needs_change: boolean;
};
type Plan = { summary: string; steps: PlanStep[] };
type BrowserFile = File & { webkitRelativePath?: string };
type DraftAttachment = { id: string; file: File; relativePath: string };
type StoredAttachment = {
  original_name: string;
  relative_path?: string;
  stored_name: string;
  size: number;
  content_type: string;
  sha256: string;
  project_path: string;
  web_path: string;
};
type GeneratedFile = { name: SiteFilename; size: number };
type StepResponse = {
  summary: string;
  file: { name: SiteFilename; size: number; content: string };
  preview_ready: boolean;
  activity_id: string;
  agent_finalizing: boolean;
};

type ActivityEvent = {
  event_id: string;
  code: string;
  label: string;
  detail: string;
  state: "running" | "landed" | "completed" | "error";
  at: string;
  at_ms: number;
};

type Activity = {
  activity_id: string;
  kind: string;
  step: string;
  label: string;
  status: "running" | "landed" | "completed" | "error";
  events: ActivityEvent[];
};

type ProjectVersion = {
  version_id: string;
  sequence: number;
  label: string;
  parent_version: string | null;
  created_at: string;
  message: string;
  summary: string;
  files: Array<{ name: SiteFilename; size: number; sha256: string }>;
};

type ProjectManifest = {
  project_id: string;
  files: Array<{ name: string; size: number }>;
  preview_ready: boolean;
};

type WorkspaceSession = {
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  first_prompt_named: boolean;
  renamed: boolean;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: string;
  attachments?: string[];
  previewLink?: string;
  downloadLink?: string;
};

const SESSIONS_STORAGE_KEY = "kid-vibe-web-sessions-v1";
const chatStorageKey = (projectId: string) => `kid-vibe-web-chat-${projectId}`;

function formatStageDuration(milliseconds: number) {
  if (milliseconds < 1000) return `${Math.max(0, Math.round(milliseconds))} ms`;
  return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)} s`;
}

function visibleActivityFile(value: string) {
  const match = value.match(/\b(index\.html|style\.css|script\.js)\b/i);
  return (match?.[1] ?? "") as SiteFilename | "";
}

function looksLikeInternalActivityText(value: string) {
  return /(\.kid-vibe|\.claude|runtime|\/Users\/|file:\/\/|settings\.local\.json|request\.json|plan\.json|review\.json|result(?:\.template)?\.json|\.log\b|[a-f0-9]{24,})/i.test(value)
    || /\.json\b/i.test(value);
}

function cleanActivityDetail(value: string) {
  const trimmed = value.trim();
  if (!trimmed || looksLikeInternalActivityText(trimmed)) return "";
  const file = visibleActivityFile(trimmed);
  if (file) return file;
  if (trimmed.length > 72) return "";
  return trimmed
    .replace(/Claude Code/g, "小搭助手")
    .replace(/Agent/g, "小搭助手")
    .replace(/Prompt/g, "想法")
    .replace(/模型/g, "小搭助手");
}

function cleanActivityLabel(value: string, fallback: string) {
  const trimmed = value.trim();
  if (!trimmed || looksLikeInternalActivityText(trimmed)) return fallback;
  const file = visibleActivityFile(trimmed);
  if (file) return `${fallback} ${file}`;
  return trimmed
    .replace(/Claude Code/g, "小搭助手")
    .replace(/Agent/g, "小搭助手")
    .replace(/Prompt/g, "想法")
    .replace(/模型/g, "小搭助手")
    .replace(/落盘/g, "保存");
}

function friendlyActivityTitle(activity: Activity) {
  const file = visibleActivityFile(activity.step);
  if (activity.kind === "plan") return "小搭正在拆解创作路线";
  if (activity.kind === "review") return "小搭正在看这次要改哪里";
  if (activity.kind === "finalize") return "小搭正在准备作品链接";
  if (activity.kind === "file_step") {
    return file ? `小搭正在完成 ${file}` : "小搭正在完成这个节点";
  }
  return cleanActivityLabel(activity.label, "小搭正在继续工作");
}

function friendlyActivityStatus(status: Activity["status"]) {
  if (status === "completed") return "这一步完成了";
  if (status === "error") return "这一步遇到问题";
  if (status === "landed") return "文件已经能看了，小搭还在收尾";
  return "正在做这一步";
}

function friendlyActivityEvent(event: ActivityEvent) {
  const file = visibleActivityFile(`${event.label} ${event.detail}`);
  const detail = cleanActivityDetail(event.detail);
  const withFile = (prefix: string, fallback: string) => ({
    label: file ? `${prefix} ${file}` : fallback,
    detail: "",
  });
  const simple = (label: string, nextDetail = "") => ({
    label,
    detail: nextDetail,
  });
  const mapped = (() => {
    switch (event.code) {
      case "request_received":
        return simple("小搭收到任务了");
      case "validate_request":
        return simple("正在看你的想法");
      case "attachments_ready":
        return simple(cleanActivityLabel(event.label, "素材已经放进暂存区"));
      case "attachment_error":
        return simple("素材处理遇到问题", detail);
      case "revision_lock":
        return simple("正在确认从哪个版本开始改");
      case "draft_ready":
        return simple("修改草稿准备好了");
      case "validate_dependencies":
        return simple("正在确认前面的文件都准备好");
      case "queued":
        return simple("任务已经排队，马上开始");
      case "wait_background":
        return simple("正在等上一位小搭助手收尾");
      case "agent_ready":
        return simple("小搭助手开始工作");
      case "worker_started":
        return simple("小搭助手开始动手");
      case "model_thinking":
        return simple("正在思考下一步怎么做");
      case "model_response":
        return simple("正在整理结果");
      case "tool_read":
        return withFile("正在读取", "正在看需要的资料");
      case "tool_write":
        return withFile("正在写入", "正在保存这一步结果");
      case "tool_edit":
        return withFile("正在修改", "正在调整作品内容");
      case "tool_glob":
        return simple("正在找项目里的文件");
      case "tool_grep":
        return simple("正在找相关代码");
      case "tool_bash":
        return simple("正在做本地检查");
      case "file_change_detected":
        return withFile("发现已经写好", "发现文件已经写好");
      case "file_landed":
        return withFile("已经稳定保存", "文件已经稳定保存");
      case "scope_check":
        return simple("正在确认没有改错地方");
      case "agent_complete":
        return simple("小搭助手已经收尾完成");
      case "agent_error":
        return simple("小搭助手遇到问题", detail);
      case "validate_output":
        return withFile("正在检查", "正在检查这一步结果");
      case "source_ready":
        return withFile("已经检查好", "文件已经检查好");
      case "plan_landed":
        return simple("创作路线已经写好");
      case "plan_validated":
        return simple("步骤已经排好了");
      case "response_ready":
        return simple("页面已经收到结果");
      case "validate_site":
        return simple("正在检查三个文件能不能合在一起");
      case "hash_site":
        return simple("正在记录这次作品版本");
      case "archive_version":
        return simple("正在保存一个正式版本");
      case "version_ready":
        return simple("作品版本保存好了");
      case "plan_error":
      case "step_error":
      case "finalize_error":
        return simple("这一步遇到问题", detail);
      default:
        return simple(
          cleanActivityLabel(event.label, event.state === "error" ? "这一步遇到问题" : "正在继续处理"),
          detail,
        );
    }
  })();
  return {
    ...event,
    label: mapped.label,
    detail: mapped.detail,
  };
}

function ActivityTimeline({ activity }: { activity: Activity | null }) {
  if (!activity || activity.events.length === 0) return null;
  const terminal = activity.status === "completed" || activity.status === "error";
  const title = friendlyActivityTitle(activity);
  const status = friendlyActivityStatus(activity.status);
  return (
    <section className="activity-timeline" aria-live="polite">
      <div className="activity-heading">
        <span>小搭进度</span>
        <strong>{title}</strong>
        <small>{status}</small>
      </div>
      <ol>
        {activity.events.map((event, index) => {
          const displayEvent = friendlyActivityEvent(event);
          const next = activity.events[index + 1];
          const elapsed = next ? next.at_ms - event.at_ms : null;
          const isCurrent = index === activity.events.length - 1 && !terminal;
          return (
            <li className={`${isCurrent ? "current" : "done"} ${event.state === "error" ? "failed" : ""}`} key={event.event_id}>
              <i>{event.state === "error" ? "!" : isCurrent ? "" : "✓"}</i>
              <p><strong>{displayEvent.label}</strong>{displayEvent.detail && <small>{displayEvent.detail}</small>}</p>
              <time>{isCurrent ? "进行中" : elapsed === null ? "完成" : formatStageDuration(elapsed)}</time>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const FILE_META: Record<
  SiteFilename,
  { label: string; icon: string; color: string }
> = {
  "index.html": { label: "页面结构", icon: "<>" , color: "html" },
  "style.css": { label: "视觉样式", icon: "#", color: "css" },
  "script.js": { label: "互动逻辑", icon: "JS", color: "js" },
};

function makeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function readStoredSessions() {
  if (typeof window === "undefined") return [] as WorkspaceSession[];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SESSIONS_STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is WorkspaceSession => Boolean(item?.project_id && item?.title))
      .slice(0, 60);
  } catch {
    return [];
  }
}

function readStoredChat(projectId: string) {
  if (typeof window === "undefined" || !projectId) return [] as ChatMessage[];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(chatStorageKey(projectId)) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ChatMessage => item?.role === "user" || item?.role === "assistant")
      .slice(-80);
  } catch {
    return [];
  }
}

function summarizeProjectTitle(message: string) {
  const cleaned = message
    .replace(/\s+/g, " ")
    .replace(/[，。！？；,.!?;]+/g, " ")
    .trim();
  if (!cleaned) return "新的小作品";
  const prefix = cleaned.slice(0, 18);
  return cleaned.length > 18 ? `${prefix}…` : prefix;
}

function makeSessionRecord(projectId: string, title = "未命名作品"): WorkspaceSession {
  const now = new Date().toISOString();
  return {
    project_id: projectId,
    title,
    created_at: now,
    updated_at: now,
    first_prompt_named: false,
    renamed: false,
  };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

function browserRelativePath(file: BrowserFile) {
  return file.webkitRelativePath || file.name;
}

function materialUrl(storedName: string) {
  return storedName.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function materialKind(contentType: string) {
  if (contentType.startsWith("image/")) return "image";
  if (contentType === "application/pdf") return "pdf";
  return "file";
}

function DraftMaterialThumb({ file }: { file: File }) {
  const previewUrl = useMemo(
    () => (file.type.startsWith("image/") ? URL.createObjectURL(file) : ""),
    [file],
  );
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);
  if (previewUrl) {
    return <span aria-hidden="true" className="material-preview-image" style={{ backgroundImage: `url(${previewUrl})` }} />;
  }
  return <span>{materialKind(file.type) === "pdf" ? "PDF" : "FILE"}</span>;
}

function isSiteFilename(value: string): value is SiteFilename {
  return SITE_FILES.some((filename) => filename === value);
}

function normalizePlan(raw: {
  summary?: string;
  steps?: Array<Partial<PlanStep>>;
}): Plan {
  const fallbacks: PlanStep[] = [
    { title: "搭建页面骨架", detail: "把标题、场景和主要角色放进页面", output: "index.html", needs_change: true },
    { title: "设计视觉风格", detail: "补上颜色、布局和角色造型", output: "style.css", needs_change: true },
    { title: "加入互动规则", detail: "让按钮、角色和游戏规则真正响应", output: "script.js", needs_change: true },
    { title: "运行作品检查", detail: "把三个文件组合起来并打开预览", output: "preview", needs_change: true },
  ];
  const incoming = raw.steps ?? [];
  return {
    summary: raw.summary?.trim() || "把这个想法拆成可以逐步完成的网页作品",
    steps: fallbacks.map((fallback, index) => {
      const byOutput = incoming.find((step) => step.output === fallback.output);
      const candidate = byOutput ?? incoming[index];
      return {
        title: candidate?.title?.trim() || fallback.title,
        detail: candidate?.detail?.trim() || fallback.detail,
        output: fallback.output,
        needs_change: candidate?.needs_change ?? fallback.needs_change,
      };
    }),
  };
}

export default function NodeWorkspace() {
  const [appMode, setAppMode] = useState<AppMode>("builder");
  const [sessions, setSessions] = useState<WorkspaceSession[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState("");
  const [renamingSessionId, setRenamingSessionId] = useState("");
  const [renameValue, setRenameValue] = useState("");
  const [prompt, setPrompt] = useState("");
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>("create");
  const [revisionRound, setRevisionRound] = useState(0);
  const [projectId, setProjectId] = useState("studio-draft");
  const [projectTitle, setProjectTitle] = useState("未命名作品");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [completed, setCompleted] = useState<StepOutput[]>([]);
  const [runningOutput, setRunningOutput] = useState<StepOutput | null>(null);
  const [failedOutput, setFailedOutput] = useState<StepOutput | null>(null);
  const [selectedStep, setSelectedStep] = useState(0);
  const [panelMode, setPanelMode] = useState<PanelMode>("brief");
  const [selectedFile, setSelectedFile] = useState<SiteFilename | null>(null);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [storedAttachments, setStoredAttachments] = useState<StoredAttachment[]>([]);
  const [writtenFiles, setWrittenFiles] = useState<GeneratedFile[]>([]);
  const [sources, setSources] = useState<Partial<Record<SiteFilename, string>>>({});
  const [stepSummaries, setStepSummaries] = useState<Partial<Record<StepOutput, string>>>({});
  const [stepPrompts, setStepPrompts] = useState<Partial<Record<StepOutput, string>>>({});
  const [isPlanning, setIsPlanning] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [health, setHealth] = useState<AgentHealth>("checking");
  const [agentModel, setAgentModel] = useState("正在识别模型");
  const [agentProvider, setAgentProvider] = useState("Claude-compatible API");
  const [activity, setActivity] = useState<Activity | null>(null);
  const [versions, setVersions] = useState<ProjectVersion[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<ProjectVersion | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [refreshDialogOpen, setRefreshDialogOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUploadingMaterials, setIsUploadingMaterials] = useState(false);
  const [materialUploadError, setMaterialUploadError] = useState("");
  const [workspaceNotice, setWorkspaceNotice] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatAttachments, setChatAttachments] = useState<DraftAttachment[]>([]);
  const [isChatSending, setIsChatSending] = useState(false);
  const [chatStatus, setChatStatus] = useState("");
  const [downloadingProjectId, setDownloadingProjectId] = useState("");
  const [isDirectRunning, setIsDirectRunning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const chatFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatFolderInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/health`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: { configured: boolean; provider?: string; resolved_model?: string }) => {
        setHealth(data.configured ? "ready" : "needs-key");
        if (data.provider) setAgentProvider(data.provider);
        if (data.resolved_model) setAgentModel(data.resolved_model);
      })
      .catch(() => setHealth("offline"));
    const savedSessions = readStoredSessions();
    if (savedSessions.length > 0) {
      const latest = [...savedSessions].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      setSessions(savedSessions);
      setSessionsLoaded(true);
      setActiveSessionId(latest.project_id);
      resetWorkspace(latest.project_id, latest.title);
      void refreshCurrentWorkspace(latest.project_id, true);
      setChatMessages(readStoredChat(latest.project_id));
    } else {
      fetch(`${API_URL}/api/projects/new`, {
        method: "POST",
        signal: controller.signal,
      })
        .then((response) => response.json())
        .then((data: { project_id: string }) => {
          const session = makeSessionRecord(data.project_id);
          setSessions([session]);
          setSessionsLoaded(true);
          setActiveSessionId(session.project_id);
          resetWorkspace(session.project_id, session.title);
          setChatMessages([]);
        })
        .catch(() => {
          setSessionsLoaded(true);
          setError("无法创建新的空白项目");
        });
    }
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!sessionsLoaded || typeof window === "undefined") return;
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  }, [sessions, sessionsLoaded]);

  useEffect(() => {
    if (!activeSessionId || typeof window === "undefined") return;
    window.localStorage.setItem(
      chatStorageKey(activeSessionId),
      JSON.stringify(chatMessages.slice(-80)),
    );
  }, [activeSessionId, chatMessages]);

  useEffect(() => {
    if (projectId === "studio-draft") return;
    const controller = new AbortController();
    fetch(`${API_URL}/api/projects/${projectId}/versions`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: { versions?: ProjectVersion[] }) => setVersions(data.versions ?? []))
      .catch(() => undefined);
    return () => controller.abort();
  }, [projectId]);

  useEffect(() => {
    if (projectId === "studio-draft") return;
    const controller = new AbortController();
    fetch(`${API_URL}/api/projects/${projectId}/materials`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: { materials?: StoredAttachment[] }) => {
        setStoredAttachments(data.materials ?? []);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [projectId]);

  useEffect(() => {
    const shouldPoll = Boolean(
      isPlanning
      || runningOutput
      || activity?.status === "running"
      || activity?.status === "landed",
    );
    if (!shouldPoll || projectId === "studio-draft") return;
    let disposed = false;
    const refresh = async () => {
      try {
        const query = !isPlanning && !runningOutput && activity?.activity_id
          ? `?activity_id=${encodeURIComponent(activity.activity_id)}`
          : "";
        const response = await fetch(`${API_URL}/api/projects/${projectId}/activity${query}`);
        if (!response.ok) return;
        const data = (await response.json()) as { activity: Activity | null };
        if (!disposed && data.activity) setActivity(data.activity);
      } catch {
        // The main request surfaces connection failures; activity polling stays quiet.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 450);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activity?.activity_id, activity?.status, isPlanning, projectId, runningOutput]);

  const completedFileCount = writtenFiles.length;
  const reviewedWithoutChanges = plan?.steps.filter(
    (step) => workflowMode === "revise" && !step.needs_change,
  ).length ?? 0;
  const progress = plan
    ? Math.round(((completed.length + reviewedWithoutChanges) / plan.steps.length) * 100)
    : 0;
  const activeStepIndex = useMemo(() => {
    if (!plan) return -1;
    const index = plan.steps.findIndex(
      (step) => step.needs_change && !completed.includes(step.output),
    );
    return index === -1 ? plan.steps.length - 1 : index;
  }, [completed, plan]);
  const hasPendingActionableStep = Boolean(
    plan?.steps.some(
      (step) => step.needs_change && !completed.includes(step.output),
    ),
  );
  const canAutoRevise = writtenFiles.length === 3 && Boolean(
    versions.length > 0 || completed.includes("preview") || resultUrl,
  );
  const promptWillRevise = workflowMode === "revise" || canAutoRevise;

  const healthText = {
    checking: "正在连接",
    ready: "Agent 已连接",
    "needs-key": "等待 API Key",
    offline: "Agent 后端未启动",
  }[health];

  const getStepState = (index: number): StepState => {
    if (!plan) return "locked";
    const step = plan.steps[index];
    const output = step.output;
    if (workflowMode === "revise" && !step.needs_change) return "skipped";
    if (completed.includes(output)) return "done";
    if (runningOutput === output) return "running";
    if (failedOutput === output) return "error";
    return index === activeStepIndex ? "ready" : "locked";
  };

  const uploadMaterials = async (drafts: DraftAttachment[]) => {
    if (drafts.length === 0 || projectId === "studio-draft") return;
    setIsUploadingMaterials(true);
    setMaterialUploadError("");
    const formData = new FormData();
    drafts.forEach((item) => {
      formData.append("files", item.file);
      formData.append("relative_paths", item.relativePath);
    });
    try {
      const response = await fetch(`${API_URL}/api/projects/${projectId}/materials`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) throw new Error(`素材上传失败（${response.status}）`);
      const data = (await response.json()) as { materials: StoredAttachment[]; added_count: number };
      setStoredAttachments(data.materials);
      const uploadedIds = new Set(drafts.map((item) => item.id));
      setAttachments((current) => current.filter((item) => !uploadedIds.has(item.id)));
      showWorkspaceNotice(data.added_count > 0 ? `已将 ${data.added_count} 个素材加入暂存区，后续轮次会继续保留。` : "这些素材已经在暂存区中，不会重复保存。");
    } catch (reason) {
      setMaterialUploadError(reason instanceof Error ? reason.message : "素材上传失败");
    } finally {
      setIsUploadingMaterials(false);
    }
  };

  const selectFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const available = Math.max(0, MAX_MATERIALS - storedAttachments.length - attachments.length);
    const chosen = Array.from(event.target.files ?? []) as BrowserFile[];
    const selectedFiles = chosen
      .filter((file) => file.size <= 10 * 1024 * 1024)
      .slice(0, available);
    const drafts = selectedFiles.map((file) => ({
      id: makeId("material"),
      file,
      relativePath: browserRelativePath(file),
    }));
    setAttachments((current) => [...current, ...drafts]);
    void uploadMaterials(drafts);
    event.target.value = "";
  };

  const refreshActivity = async (activityId?: string) => {
    try {
      const query = activityId ? `?activity_id=${encodeURIComponent(activityId)}` : "";
      const response = await fetch(`${API_URL}/api/projects/${projectId}/activity${query}`);
      if (!response.ok) return;
      const data = (await response.json()) as { activity: Activity | null };
      if (data.activity) setActivity(data.activity);
    } catch {
      // Activity is supplementary; the main request handles errors.
    }
  };

  const loadVersions = async (targetProjectId = projectId) => {
    try {
      const response = await fetch(`${API_URL}/api/projects/${targetProjectId}/versions`);
      if (!response.ok) return;
      const data = (await response.json()) as { versions: ProjectVersion[] };
      setVersions(data.versions);
    } catch {
      // Version loading is retried on refresh and finalization.
    }
  };

  const analyzePrompt = async (clientStartedAtMs: number) => {
    const message = prompt.trim();
    if (!message || isPlanning) return;
    const requestMode: WorkflowMode = promptWillRevise ? "revise" : "create";
    if (requestMode === "revise" && workflowMode !== "revise") {
      setWorkflowMode("revise");
      setRevisionRound((current) => current + 1);
      setPlan(null);
      setCompleted([]);
      setFailedOutput(null);
      setSelectedStep(0);
      setPanelMode("brief");
      setSelectedFile(null);
      setStepSummaries({});
      setSelectedVersion(null);
      showWorkspaceNotice("已按修改意见进入下一轮：现有文件、正式版本和暂存素材都会保留。");
    }
    setIsPlanning(true);
    setActivity(null);
    setError("");
    const formData = new FormData();
    formData.append("message", message);
    formData.append("project_id", projectId);
    formData.append("mode", requestMode);
    formData.append("client_started_at_ms", String(clientStartedAtMs));
    attachments.forEach((item) => {
      formData.append("files", item.file);
      formData.append("relative_paths", item.relativePath);
    });
    try {
      const response = await fetch(`${API_URL}/api/workflow/plan`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) throw new Error(`步骤分析失败（${response.status}）`);
      const data = (await response.json()) as {
        plan: Plan;
        attachments: StoredAttachment[];
        activity_id: string;
      };
      await refreshActivity(data.activity_id);
      const normalizedPlan = normalizePlan(data.plan);
      setPlan(normalizedPlan);
      setStoredAttachments(data.attachments);
      setAttachments([]);
      setCompleted([]);
      setStepSummaries({});
      setStepPrompts({});
      touchSession(projectId);
      if (requestMode === "create") {
        const autoTitle = summarizeProjectTitle(message);
        const currentSession = sessions.find((session) => session.project_id === projectId);
        if (!currentSession?.first_prompt_named && !currentSession?.renamed) {
          setProjectTitle(autoTitle);
          const now = new Date().toISOString();
          setSessions((current) => current.map((session) =>
            session.project_id === projectId
              ? {
                  ...session,
                  title: autoTitle,
                  first_prompt_named: true,
                  updated_at: now,
                }
              : session,
          ));
        }
      }
      const firstActionableStep = normalizedPlan.steps.findIndex(
        (step) => step.needs_change,
      );
      setSelectedStep(firstActionableStep === -1 ? 0 : firstActionableStep);
      setPanelMode("step");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "步骤分析失败");
    } finally {
      setIsPlanning(false);
    }
  };

  const openFile = async (filename: SiteFilename) => {
    setSelectedVersion(null);
    setSelectedFile(filename);
    setPanelMode("file");
    if (sources[filename]) return;
    try {
      const response = await fetch(
        `${API_URL}/api/projects/${projectId}/source/${filename}`,
      );
      if (!response.ok) throw new Error(`无法读取 ${filename}`);
      const content = await response.text();
      setSources((current) => ({ ...current, [filename]: content }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "源码读取失败");
    }
  };

  const openVersion = (version: ProjectVersion) => {
    setSelectedVersion(version);
    setSelectedFile(null);
    setPreviewUrl(
      `${API_URL}/api/projects/${projectId}/versions/${version.version_id}/preview`,
    );
    setResultUrl(
      `${API_URL}/api/projects/${projectId}/versions/${version.version_id}/preview`,
    );
    setPanelMode("preview");
  };

  const runStep = async (index: number) => {
    const clientStartedAtMs = Date.now();
    const state = getStepState(index);
    if (!plan || (state !== "ready" && state !== "error")) return;
    const step = plan.steps[index];
    setSelectedStep(index);
    setPanelMode("step");
    setRunningOutput(step.output);
    setActivity(null);
    setFailedOutput(null);
    setError("");

    if (step.output === "preview") {
      try {
        const response = await fetch(`${API_URL}/api/workflow/finalize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            message: prompt.trim(),
            summary: workflowMode === "revise"
              ? `第 ${revisionRound} 轮修改检查完成`
              : "初始作品检查完成",
          }),
        });
        if (!response.ok) throw new Error(`作品保存失败（${response.status}）`);
        const data = (await response.json()) as {
          version: ProjectVersion;
          versions: ProjectVersion[];
          activity_id: string;
        };
        setVersions(data.versions);
        await refreshActivity(data.activity_id);
        setSelectedVersion(null);
        setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`);
        setResultUrl(`${API_URL}/p/${projectId}`);
        setCompleted((current) => [...current, "preview"]);
        setStepSummaries((current) => ({
          ...current,
          preview: `${data.version.version_id} 已保存成正式作品，可以随时打开。`,
        }));
        setPrompt("");
        setPanelMode("preview");
      } catch (reason) {
        setFailedOutput("preview");
        setError(reason instanceof Error ? reason.message : "作品保存失败");
        await refreshActivity();
      } finally {
        setRunningOutput(null);
      }
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/workflow/step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_id: projectId,
          message: prompt.trim(),
          plan,
          step,
          step_prompt: stepPrompts[step.output]?.trim() ?? "",
          attachments: storedAttachments,
          client_started_at_ms: clientStartedAtMs,
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        let detail = body;
        try {
          const parsed = JSON.parse(body) as { detail?: string };
          detail = parsed.detail || body;
        } catch {
          // Keep a non-JSON backend response as-is.
        }
        throw new Error(detail || `节点执行失败（${response.status}）`);
      }
      const data = (await response.json()) as StepResponse;
      await refreshActivity(data.activity_id);
      setWrittenFiles((current) => [
        ...current.filter((file) => file.name !== data.file.name),
        { name: data.file.name, size: data.file.size },
      ]);
      setSources((current) => ({ ...current, [data.file.name]: data.file.content }));
      setStepSummaries((current) => ({ ...current, [step.output]: data.summary }));
      setCompleted((current) => [...current.filter((item) => item !== step.output), step.output]);
      setSelectedFile(data.file.name);
      setPanelMode("file");
    } catch (reason) {
      setFailedOutput(step.output);
      setError(reason instanceof Error ? reason.message : "节点执行失败");
    } finally {
      setRunningOutput(null);
    }
  };

  const runPlanToEnd = async () => {
    if (!plan || isPlanning || runningOutput || isDirectRunning) return;
    if (!hasPendingActionableStep) {
      showWorkspaceNotice("这个作品已经跑到底了，可以直接预览或下载。");
      return;
    }

    setIsDirectRunning(true);
    setFailedOutput(null);
    setError("");
    setActivity(null);
    showWorkspaceNotice("小搭开始一键到底：会按顺序写完文件并保存预览。");

    let localCompleted = [...completed];
    let currentOutput: StepOutput | null = null;
    const markCompleted = (output: StepOutput) => {
      localCompleted = [...localCompleted.filter((item) => item !== output), output];
      setCompleted(localCompleted);
    };

    try {
      for (const [index, step] of plan.steps.entries()) {
        if (workflowMode === "revise" && !step.needs_change) continue;
        if (localCompleted.includes(step.output)) continue;

        currentOutput = step.output;
        setSelectedStep(index);
        setPanelMode("step");
        setRunningOutput(step.output);
        setFailedOutput(null);
        setActivity(null);

        if (step.output === "preview") {
          const response = await fetch(`${API_URL}/api/workflow/finalize`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              project_id: projectId,
              message: prompt.trim(),
              summary: workflowMode === "revise"
                ? `第 ${revisionRound} 轮修改检查完成`
                : "初始作品检查完成",
            }),
          });
          if (!response.ok) throw new Error(`作品保存失败（${response.status}）`);
          const data = (await response.json()) as {
            version: ProjectVersion;
            versions: ProjectVersion[];
            activity_id: string;
          };
          setVersions(data.versions);
          await refreshActivity(data.activity_id);
          setSelectedVersion(null);
          setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`);
          setResultUrl(`${API_URL}/p/${projectId}`);
          markCompleted("preview");
          setStepSummaries((current) => ({
            ...current,
            preview: `${data.version.version_id} 已保存成正式作品，可以随时打开。`,
          }));
          setPrompt("");
          setPanelMode("preview");
          continue;
        }

        const response = await fetch(`${API_URL}/api/workflow/step`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            message: prompt.trim(),
            plan,
            step,
            step_prompt: stepPrompts[step.output]?.trim() ?? "",
            attachments: storedAttachments,
            client_started_at_ms: Date.now(),
          }),
        });
        if (!response.ok) {
          const body = await response.text();
          let detail = body;
          try {
            const parsed = JSON.parse(body) as { detail?: string };
            detail = parsed.detail || body;
          } catch {
            // Keep a non-JSON backend response as-is.
          }
          throw new Error(detail || `节点执行失败（${response.status}）`);
        }
        const data = (await response.json()) as StepResponse;
        await refreshActivity(data.activity_id);
        setWrittenFiles((current) => [
          ...current.filter((file) => file.name !== data.file.name),
          { name: data.file.name, size: data.file.size },
        ]);
        setSources((current) => ({ ...current, [data.file.name]: data.file.content }));
        setStepSummaries((current) => ({ ...current, [step.output]: data.summary }));
        markCompleted(step.output);
        setSelectedFile(data.file.name);
        setPanelMode("file");
      }
      showWorkspaceNotice("作品已经一键生成完成，可以预览、下载或继续修改。");
    } catch (reason) {
      if (currentOutput) setFailedOutput(currentOutput);
      setError(reason instanceof Error ? reason.message : "一键生成失败");
      await refreshActivity();
    } finally {
      setRunningOutput(null);
      setIsDirectRunning(false);
    }
  };

  const selectStep = (index: number) => {
    if (!plan) return;
    const step = plan.steps[index];
    setSelectedStep(index);
    if (step.output === "preview" && completed.includes("preview")) {
      setPanelMode("preview");
    } else if (step.output !== "preview" && completed.includes(step.output)) {
      void openFile(step.output);
    } else {
      setPanelMode("step");
    }
  };

  const updateSelectedStep = (field: "title" | "detail", value: string) => {
    if (!plan || ["done", "skipped"].includes(getStepState(selectedStep))) return;
    setPlan({
      ...plan,
      steps: plan.steps.map((step, index) =>
        index === selectedStep ? { ...step, [field]: value } : step,
      ),
    });
  };

  const updateStepPrompt = (output: StepOutput, value: string) => {
    if (["done", "skipped"].includes(getStepState(selectedStep))) return;
    setStepPrompts((current) => ({ ...current, [output]: value }));
  };

  const showWorkspaceNotice = (message: string) => {
    setWorkspaceNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setWorkspaceNotice(""), 3200);
  };

  const resetWorkspace = (nextProjectId: string, nextTitle = "未命名作品") => {
    setProjectId(nextProjectId);
    setProjectTitle(nextTitle);
    setWorkflowMode("create");
    setRevisionRound(0);
    setPrompt("");
    setPlan(null);
    setCompleted([]);
    setRunningOutput(null);
    setFailedOutput(null);
    setSelectedStep(0);
    setPanelMode("brief");
    setSelectedFile(null);
    setAttachments([]);
    setStoredAttachments([]);
    setWrittenFiles([]);
    setSources({});
    setStepSummaries({});
    setStepPrompts({});
    setPreviewUrl(null);
    setResultUrl(null);
    setVersions([]);
    setSelectedVersion(null);
    setActivity(null);
    setIsUploadingMaterials(false);
    setMaterialUploadError("");
    setError("");
  };

  const touchSession = (targetProjectId = projectId) => {
    const now = new Date().toISOString();
    setSessions((current) => current.map((session) =>
      session.project_id === targetProjectId
        ? { ...session, updated_at: now }
        : session,
    ));
  };

  const activateSession = (session: WorkspaceSession) => {
    if (session.project_id === projectId) return;
    setActiveSessionId(session.project_id);
    resetWorkspace(session.project_id, session.title);
    setChatMessages(readStoredChat(session.project_id));
    void refreshCurrentWorkspace(session.project_id, true);
    touchSession(session.project_id);
  };

  const beginRenameSession = (session: WorkspaceSession) => {
    setRenamingSessionId(session.project_id);
    setRenameValue(session.title);
  };

  const commitRenameSession = (targetProjectId = renamingSessionId) => {
    const nextTitle = renameValue.trim();
    if (!targetProjectId || !nextTitle) {
      setRenamingSessionId("");
      return;
    }
    const now = new Date().toISOString();
    setSessions((current) => current.map((session) =>
      session.project_id === targetProjectId
        ? { ...session, title: nextTitle, renamed: true, updated_at: now }
        : session,
    ));
    if (targetProjectId === projectId) setProjectTitle(nextTitle);
    setRenamingSessionId("");
    setRenameValue("");
  };

  const removeSessionFromHistory = async (targetProjectId: string) => {
    if (sessions.length <= 1) {
      await createBlankWorkspace();
      setSessions((current) => current.filter((session) => session.project_id !== targetProjectId));
      if (typeof window !== "undefined") window.localStorage.removeItem(chatStorageKey(targetProjectId));
      showWorkspaceNotice("已从历史里移除旧会话，并打开一个新的空白项目。");
      return;
    }
    const remaining = sessions.filter((session) => session.project_id !== targetProjectId);
    setSessions(remaining);
    if (typeof window !== "undefined") window.localStorage.removeItem(chatStorageKey(targetProjectId));
    if (targetProjectId === projectId) {
      activateSession([...remaining].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]);
    }
    showWorkspaceNotice("已从左侧历史里移除这个会话；硬盘里的项目文件没有被删除。");
  };

  const createBlankWorkspace = async () => {
    setIsRefreshing(true);
    setError("");
    let nextProjectId = makeId("studio");
    let nextSession = makeSessionRecord(nextProjectId);
    try {
      const response = await fetch(`${API_URL}/api/projects/new`, { method: "POST" });
      if (!response.ok) throw new Error(`无法创建新工作区（${response.status}）`);
      const data = (await response.json()) as { project_id: string };
      nextProjectId = data.project_id;
      nextSession = makeSessionRecord(nextProjectId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法创建新工作区");
    } finally {
      setSessions((current) => [nextSession, ...current.filter((session) => session.project_id !== nextProjectId)]);
      setActiveSessionId(nextProjectId);
      resetWorkspace(nextProjectId, nextSession.title);
      setChatMessages([]);
      setRefreshDialogOpen(false);
      setIsRefreshing(false);
      showWorkspaceNotice("已在左侧新建一个空白项目，原项目会留在历史里。");
    }
  };

  const refreshCurrentWorkspace = async (targetProjectId = projectId, quiet = false) => {
    if (!quiet) setIsRefreshing(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/projects/${targetProjectId}/files`);
      if (!response.ok) throw new Error(`工作区刷新失败（${response.status}）`);
      const data = (await response.json()) as ProjectManifest;
      const files: GeneratedFile[] = data.files
        .filter((file) => isSiteFilename(file.name))
        .map((file) => ({ name: file.name as SiteFilename, size: file.size }));
      const sourceEntries = await Promise.all(
        files.map(async (file) => {
          const sourceResponse = await fetch(
            `${API_URL}/api/projects/${targetProjectId}/source/${file.name}`,
          );
          if (!sourceResponse.ok) throw new Error(`无法重新读取 ${file.name}`);
          return [file.name, await sourceResponse.text()] as const;
        }),
      );
      const refreshedSources = Object.fromEntries(sourceEntries) as Partial<
        Record<SiteFilename, string>
      >;
      const availableNames = files.map((file) => file.name);

      setWrittenFiles(files);
      setSources(refreshedSources);
      setCompleted((current) => {
        const stillAvailable = current.filter(
          (output) => output === "preview" || availableNames.includes(output as SiteFilename),
        );
        if (workflowMode === "revise") return stillAvailable;
        return [
          ...stillAvailable,
          ...availableNames.filter((filename) => !current.includes(filename)),
        ];
      });
      if (selectedFile && !availableNames.includes(selectedFile)) {
        setSelectedFile(null);
        setPanelMode("brief");
      }
      if (data.preview_ready) {
        setPreviewUrl(`${API_URL}/api/projects/${targetProjectId}/preview?v=${Date.now()}`);
        setResultUrl(`${API_URL}/p/${targetProjectId}`);
      } else {
        setPreviewUrl(null);
        setResultUrl(null);
        if (panelMode === "preview") setPanelMode("brief");
      }
      await loadVersions(targetProjectId);
      try {
        const materialsResponse = await fetch(`${API_URL}/api/projects/${targetProjectId}/materials`);
        if (materialsResponse.ok) {
          const materialsData = (await materialsResponse.json()) as { materials?: StoredAttachment[] };
          setStoredAttachments(materialsData.materials ?? []);
        }
      } catch {
        // Materials can be refreshed again later.
      }
      if (!quiet) {
        setRefreshDialogOpen(false);
        showWorkspaceNotice(
          files.length > 0
            ? `刷新完成：已从磁盘重新读取 ${files.length} 个代码文件。`
            : "刷新完成：这个项目目前确实还没有生成代码文件。",
        );
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "工作区刷新失败");
    } finally {
      if (!quiet) setIsRefreshing(false);
    }
  };

  const prepareRevisionRound = (nextPrompt = "", automated = false) => {
    setWorkflowMode("revise");
    setRevisionRound((current) => current + 1);
    setPrompt(nextPrompt);
    setPlan(null);
    setCompleted([]);
    setRunningOutput(null);
    setFailedOutput(null);
    setSelectedStep(0);
    setPanelMode("brief");
    setSelectedFile(null);
    setStepSummaries({});
    setStepPrompts({});
    setSelectedVersion(null);
    setActivity(null);
    setError("");
    if (automated) {
      showWorkspaceNotice("已识别为修改意见：会读取当前作品，并继续使用暂存区素材。");
    }
  };

  const startRevision = () => prepareRevisionRound();

  const updatePrompt = (value: string) => setPrompt(value);

  const copyResultLink = async () => {
    if (!resultUrl) return;
    try {
      await navigator.clipboard.writeText(resultUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const projectDownloadUrl = (targetProjectId = projectId, title = projectTitle) =>
    `${API_URL}/api/projects/${targetProjectId}/download?title=${encodeURIComponent(title)}`;

  const downloadProjectPackage = async (targetProjectId = projectId, title = projectTitle) => {
    if (!targetProjectId || targetProjectId === "studio-draft") {
      showWorkspaceNotice("先新建并生成一个网页作品，再下载作品包。");
      return;
    }
    setDownloadingProjectId(targetProjectId);
    try {
      const response = await fetch(`${API_URL}/api/projects/${targetProjectId}/files`);
      if (!response.ok) throw new Error(`项目检查失败（${response.status}）`);
      const manifest = (await response.json()) as ProjectManifest;
      if (!manifest.preview_ready) {
        showWorkspaceNotice("这个项目还没生成完整网页，等三个代码文件都完成后再下载。");
        return;
      }
      touchSession(targetProjectId);
      window.location.href = projectDownloadUrl(targetProjectId, title);
    } catch {
      showWorkspaceNotice("暂时没找到这个作品包，请先打开项目确认它已经生成完成。");
    } finally {
      setDownloadingProjectId("");
    }
  };

  const downloadCurrentProject = () => {
    if (writtenFiles.length !== 3) {
      showWorkspaceNotice("三个代码文件都生成后，就能下载完整作品包。");
      return;
    }
    void downloadProjectPackage(projectId, projectTitle);
  };

  const copyStartCommand = async () => {
    try {
      await navigator.clipboard.writeText("python -m http.server 8000");
      showWorkspaceNotice("已复制 Windows 启动命令：下载解压后，在作品文件夹里运行它。");
    } catch {
      showWorkspaceNotice("Windows 启动命令：python -m http.server 8000");
    }
  };

  const selectChatFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []) as BrowserFile[];
    const selectedFiles = chosen
      .filter((file) => file.size <= 10 * 1024 * 1024)
      .slice(0, MAX_MATERIALS);
    const drafts = selectedFiles.map((file) => ({
      id: makeId("chat-file"),
      file,
      relativePath: browserRelativePath(file),
    }));
    setChatAttachments((current) => [...current, ...drafts]);
    event.target.value = "";
  };

  const patchChatMessage = (messageId: string, updater: (message: ChatMessage) => ChatMessage) => {
    setChatMessages((current) => current.map((message) =>
      message.id === messageId ? updater(message) : message,
    ));
  };

  const appendAssistantDelta = (messageId: string, delta: string) => {
    patchChatMessage(messageId, (message) => ({
      ...message,
      content: `${message.content}${delta}`,
      status: "",
    }));
  };

  const handleChatEvent = async (event: Record<string, unknown>, assistantId: string) => {
    const type = String(event.type || "");
    if (type === "status") {
      const status = String(event.content || "");
      setChatStatus(status);
      patchChatMessage(assistantId, (message) => ({ ...message, status }));
    } else if (type === "attachments") {
      const items = Array.isArray(event.items) ? event.items as StoredAttachment[] : [];
      setStoredAttachments(items);
    } else if (type === "plan") {
      const summary = String(event.summary || "");
      patchChatMessage(assistantId, (message) => ({
        ...message,
        status: summary ? `计划：${summary}` : "计划已生成",
      }));
    } else if (type === "file_written") {
      const filename = String(event.name || "");
      const size = Number(event.size || 0);
      if (isSiteFilename(filename)) {
        setWrittenFiles((current) => [
          ...current.filter((file) => file.name !== filename),
          { name: filename, size },
        ]);
      }
    } else if (type === "preview") {
      const preview = `${API_URL}${String(event.url || "")}?v=${Date.now()}`;
      const link = `${API_URL}${String(event.link || "")}`;
      setPreviewUrl(preview);
      setResultUrl(link);
      setPanelMode("preview");
      patchChatMessage(assistantId, (message) => ({
        ...message,
        previewLink: link,
        downloadLink: projectDownloadUrl(projectId, projectTitle),
        status: "作品已经可以预览和下载",
      }));
      void refreshCurrentWorkspace(projectId, true);
    } else if (type === "delta") {
      appendAssistantDelta(assistantId, String(event.content || ""));
    } else if (type === "error") {
      const content = String(event.content || "Agent 遇到问题");
      patchChatMessage(assistantId, (message) => ({
        ...message,
        content: message.content || content,
        status: "遇到问题",
      }));
      setError(content);
    } else if (type === "done") {
      setChatStatus("");
      patchChatMessage(assistantId, (message) => ({
        ...message,
        status: "",
      }));
      touchSession(projectId);
    }
  };

  const sendChatMessage = async () => {
    const message = chatInput.trim();
    if (!message || isChatSending || projectId === "studio-draft") return;
    setIsChatSending(true);
    setError("");
    const userMessage: ChatMessage = {
      id: makeId("chat-user"),
      role: "user",
      content: message,
      attachments: chatAttachments.map((item) => item.relativePath),
    };
    const assistantId = makeId("chat-assistant");
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      status: "小搭正在思考",
    };
    setChatMessages((current) => [...current, userMessage, assistantMessage]);
    setChatInput("");
    const currentSession = sessions.find((session) => session.project_id === projectId);
    if (!currentSession?.first_prompt_named && !currentSession?.renamed) {
      const autoTitle = summarizeProjectTitle(message);
      const now = new Date().toISOString();
      setProjectTitle(autoTitle);
      setSessions((current) => current.map((session) =>
        session.project_id === projectId
          ? { ...session, title: autoTitle, first_prompt_named: true, updated_at: now }
          : session,
      ));
    }

    const drafts = chatAttachments;
    setChatAttachments([]);
    const formData = new FormData();
    formData.append("message", message);
    formData.append("project_id", projectId);
    formData.append(
      "history",
      JSON.stringify(
        chatMessages
          .filter((item) => item.content.trim())
          .slice(-8)
          .map((item) => ({ role: item.role, content: item.content })),
      ),
    );
    drafts.forEach((item) => {
      formData.append("files", item.file);
      formData.append("relative_paths", item.relativePath);
    });

    try {
      const response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok || !response.body) throw new Error(`Agent 对话失败（${response.status}）`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";
        for (const chunk of chunks) {
          const line = chunk.split("\n").find((item) => item.startsWith("data:"));
          if (!line) continue;
          const payload = JSON.parse(line.replace(/^data:\s*/, "")) as Record<string, unknown>;
          await handleChatEvent(payload, assistantId);
        }
        if (done) break;
      }
    } catch (reason) {
      const content = reason instanceof Error ? reason.message : "Agent 对话失败";
      setError(content);
      patchChatMessage(assistantId, (messageItem) => ({
        ...messageItem,
        content: messageItem.content || content,
        status: "遇到问题",
      }));
    } finally {
      setIsChatSending(false);
      setChatStatus("");
    }
  };

  const currentStep = plan?.steps[selectedStep];
  const currentStepState = plan ? getStepState(selectedStep) : "locked";
  const currentStepPrompt = currentStep ? stepPrompts[currentStep.output] ?? "" : "";

  return (
    <main className="studio-app">
      <header className="studio-topbar">
        <div className="studio-brand">
          <span className="brand-mark"><i /><i /><i /></span>
          <div><strong>小搭 Studio</strong><small>把想法拆成看得见的代码</small></div>
        </div>
        <div className="project-breadcrumb">
          <span>{workflowMode === "revise" ? `正在进行第 ${revisionRound} 轮修改` : "当前项目"}</span>
          <strong>{projectTitle}</strong>
          <code>/{projectId}</code>
        </div>
        <div className="top-actions">
          <div className="mode-switch" aria-label="切换工作模式">
            <button className={appMode === "builder" ? "active" : ""} onClick={() => setAppMode("builder")} type="button">作品工坊</button>
            <button className={appMode === "chat" ? "active" : ""} onClick={() => setAppMode("chat")} type="button">Agent 对话</button>
          </div>
          <button type="button" onClick={() => setRefreshDialogOpen(true)}>↻ 刷新工作区</button>
          <button type="button" onClick={() => void createBlankWorkspace()}>＋ 新建作品</button>
          <span className={`agent-status ${health}`}><i />{healthText}</span>
        </div>
      </header>

      {workspaceNotice && (
        <div className="workspace-notice" role="status">
          <span>✓</span>{workspaceNotice}
        </div>
      )}

      <section className="studio-grid">
        <aside className="explorer-pane" aria-label="项目文件结构">
          <div className="pane-title">
            <div><small>PROJECT</small><h2>项目文件</h2></div>
            <span>{completedFileCount}/3</span>
          </div>
          <div className="project-root">
            <section className="session-shelf" aria-label="项目会话历史">
              <div className="session-shelf-head">
                <span>会话历史</span>
                <button disabled={isRefreshing || isPlanning || Boolean(runningOutput)} onClick={() => void createBlankWorkspace()} type="button">＋ 新建</button>
              </div>
              <div className="session-list">
                {[...sessions].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((session) => {
                  const isActive = session.project_id === projectId;
                  const isRenaming = renamingSessionId === session.project_id;
                  return (
                    <article className={`session-item ${isActive ? "active" : ""}`} key={session.project_id}>
                      {isRenaming ? (
                        <input
                          autoFocus
                          aria-label="修改会话名称"
                          onBlur={() => commitRenameSession(session.project_id)}
                          onChange={(event) => setRenameValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") commitRenameSession(session.project_id);
                            if (event.key === "Escape") setRenamingSessionId("");
                          }}
                          value={renameValue}
                        />
                      ) : (
                        <button className="session-open" onClick={() => activateSession(session)} type="button">
                          <strong>{session.title}</strong>
                          <small>{session.project_id}</small>
                        </button>
                      )}
                      <div className="session-actions">
                        <button
                          aria-label={`下载 ${session.title} 的作品包`}
                          className="session-download"
                          disabled={downloadingProjectId === session.project_id}
                          onClick={() => void downloadProjectPackage(session.project_id, session.title)}
                          title="下载作品包"
                          type="button"
                        >
                          {downloadingProjectId === session.project_id ? "…" : "⤓"}
                        </button>
                        <button aria-label={`重命名 ${session.title}`} onClick={() => beginRenameSession(session)} type="button">Rename</button>
                        <button aria-label={`从历史移除 ${session.title}`} onClick={() => void removeSessionFromHistory(session.project_id)} type="button">删除</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
            <div className="root-line"><span>⌄</span><strong>{projectId}</strong></div>
            <div className="tree-branch" aria-live="polite">
              {SITE_FILES.map((filename) => {
                const file = writtenFiles.find((item) => item.name === filename);
                const meta = FILE_META[filename];
                const isWritten = Boolean(file);
                const reviewStep = plan?.steps.find((step) => step.output === filename);
                const needsRevision = Boolean(
                  workflowMode === "revise"
                    && reviewStep?.needs_change
                    && !completed.includes(filename),
                );
                const reviewPassed = Boolean(
                  workflowMode === "revise"
                    && plan
                    && reviewStep
                    && !reviewStep.needs_change,
                );
                return (
                  <button
                    className={`tree-file ${isWritten ? "exists" : "waiting"} ${needsRevision ? "needs-revision" : ""} ${selectedFile === filename ? "active" : ""}`}
                    disabled={!isWritten}
                    key={filename}
                    onClick={() => void openFile(filename)}
                    type="button"
                  >
                    <span className={`file-icon ${meta.color}`}>{meta.icon}</span>
                    <span><strong>{filename}</strong><small>{isWritten ? (needsRevision ? `审阅发现需要修改 · ${formatBytes(file?.size ?? 0)}` : reviewPassed ? `审阅通过，无需修改 · ${formatBytes(file?.size ?? 0)}` : completed.includes(filename) ? `本轮已保存 · ${formatBytes(file?.size ?? 0)}` : `已在磁盘 · ${formatBytes(file?.size ?? 0)}`) : "还没保存 · 等待对应节点"}</small></span>
                    <i>{needsRevision ? "!" : isWritten ? "✓" : "○"}</i>
                  </button>
                );
              })}
              {(attachments.length > 0 || storedAttachments.length > 0) && (
                <div className="material-folder">
                  <div><span>⌄</span><strong>materials</strong><small>{storedAttachments.length + attachments.length}</small></div>
                  {[
                    ...storedAttachments.map((item) => item.relative_path || item.original_name),
                    ...attachments.map((item) => item.relativePath),
                  ].map((name, index) => <span key={`${name}-${index}`}>↳ {name}</span>)}
                </div>
              )}
              {(versions.length > 0 || writtenFiles.length === 3) && (
                <div className="version-folder">
                  <div className="version-folder-title"><span>⌄</span><strong>网页版本</strong><small>{versions.length} 个正式版本</small></div>
                  <button
                    className={`version-entry current ${selectedVersion ? "" : "active"}`}
                    disabled={writtenFiles.length !== 3}
                    onClick={() => {
                      setSelectedVersion(null);
                      setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`);
                      setResultUrl(`${API_URL}/p/${projectId}`);
                      setPanelMode("preview");
                    }}
                    type="button"
                  >
                    <i>◆</i><span><strong>当前工作区</strong><small>{workflowMode === "revise" && !completed.includes("preview") ? `v${String(versions.length).padStart(3, "0")} 修改中` : "磁盘中的最新内容"}</small></span>
                  </button>
                  {[...versions].reverse().map((version) => (
                    <button
                      className={`version-entry ${selectedVersion?.version_id === version.version_id ? "active" : ""}`}
                      key={version.version_id}
                      onClick={() => openVersion(version)}
                      type="button"
                    >
                      <i>◇</i><span><strong>{version.version_id} · {version.label}</strong><small>{version.summary || version.message || "完整网页快照"}</small></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="explorer-progress" aria-live="polite">
            <div><span>构建进度</span><strong>{progress}%</strong></div>
            <i><b style={{ width: `${progress}%` }} /></i>
            <p>{workflowMode === "revise" ? (plan ? `第 ${revisionRound} 轮：可以逐个运行节点，也可以点“一键到底”。` : `第 ${revisionRound} 轮：现有文件不会消失，先描述这次具体想改什么。`) : (plan ? "可以逐个运行节点，也可以点“一键到底”自动生成到预览。" : "先在中间输入 Prompt，Agent 会拆出构建路线。")}</p>
          </div>
        </aside>

        <section className="graph-pane">
          {appMode === "builder" ? (
            <>
          <div className="prompt-dock">
            <div className="prompt-number">{promptWillRevise ? `R${workflowMode === "revise" ? revisionRound : revisionRound + 1}` : "01"}</div>
            <div className="prompt-copy">
              <small>{promptWillRevise ? "REVISION BRIEF" : "CREATIVE BRIEF"}</small>
              <textarea
                aria-label={promptWillRevise ? "修改要求" : "作品 Prompt"}
                onChange={(event) => updatePrompt(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault();
                    void analyzePrompt(Date.now());
                  }
                }}
                placeholder={promptWillRevise ? "直接写修改意见，例如：把小鸟改成红色，并修复拖动发射……" : "例如：做一个弹弓小鸟小游戏，有三关，可以拖动小鸟瞄准并发射……"}
                rows={2}
                value={prompt}
              />
              {promptWillRevise && (
                <span className="prompt-mode-hint">{workflowMode === "revise" ? "正在修改当前作品" : "检测到已有完成作品，提交后自动进入下一轮修改"} · 会保留现有文件与素材</span>
              )}
            </div>
            <div className="prompt-actions">
              <button
                disabled={!prompt.trim() || isPlanning || isUploadingMaterials || health !== "ready" || projectId === "studio-draft" || isDirectRunning}
                onClick={() => void analyzePrompt(Date.now())}
                type="button"
              >
                {isPlanning ? "正在审阅…" : promptWillRevise ? "审阅并规划修改" : plan ? "重新分析" : "分析并拆解"}<span>→</span>
              </button>
              {plan && (
                <button
                  className="direct-run-button"
                  disabled={isPlanning || Boolean(runningOutput) || isDirectRunning || health !== "ready" || !hasPendingActionableStep}
                  onClick={() => void runPlanToEnd()}
                  type="button"
                >
                  {isDirectRunning ? "一键生成中…" : "一键到底"}<span>↓</span>
                </button>
              )}
            </div>
          </div>

          <section className="material-tray" aria-label="素材暂存区">
            <input
              ref={fileInputRef}
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.pdf,.txt,.md,.doc,.docx"
              className="hidden-file-input"
              multiple
              onChange={selectFiles}
              type="file"
            />
            <input
              ref={folderInputRef}
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.pdf,.txt,.md"
              className="hidden-file-input"
              multiple
              onChange={selectFiles}
              type="file"
              {...{ webkitdirectory: "", directory: "" }}
            />
            <div className="material-tray-heading">
              <span className="material-tray-icon">◇</span>
              <p><strong>素材暂存区</strong><small>支持上传单个文件或整个素材文件夹；Agent 会收到相对路径清单，后续修改轮次不会清空。</small></p>
              <em>{storedAttachments.length + attachments.length}/{MAX_MATERIALS}</em>
            </div>
            <div className="material-tray-items">
              {storedAttachments.map((item) => (
                <div className="material-item saved" key={item.stored_name}>
                  <span className="material-thumb">
                    {materialKind(item.content_type) === "image" ? (
                      <span
                        aria-hidden="true"
                        className="material-preview-image"
                        style={{ backgroundImage: `url(${API_URL}/api/projects/${projectId}/materials/${materialUrl(item.stored_name)})` }}
                      />
                    ) : (
                      <b>{materialKind(item.content_type) === "pdf" ? "PDF" : "FILE"}</b>
                    )}
                  </span>
                  <p><strong>{item.original_name}</strong><small>{item.relative_path || item.web_path} · {formatBytes(item.size)}</small></p>
                  <i aria-label="会在后续轮次继续使用" title="会在后续轮次继续使用">✓</i>
                </div>
              ))}
              {attachments.map((item) => (
                <div className="material-item pending" key={item.id}>
                  <span className="material-thumb"><DraftMaterialThumb file={item.file} /></span>
                  <p><strong>{item.file.name}</strong><small>{item.relativePath} · {isUploadingMaterials ? "正在加入暂存区" : materialUploadError || "等待上传"} · {formatBytes(item.file.size)}</small></p>
                  <button aria-label={`移除 ${item.file.name}`} onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== item.id))} type="button">×</button>
                </div>
              ))}
              {storedAttachments.length === 0 && attachments.length === 0 && (
                <p className="material-empty">还没有素材，可以上传角色图、草图或需求文档。</p>
              )}
            </div>
            <div className="material-actions">
              <button
                className="material-upload-button"
                disabled={isUploadingMaterials || isPlanning || Boolean(runningOutput) || (storedAttachments.length + attachments.length >= MAX_MATERIALS && !materialUploadError)}
                onClick={() => materialUploadError && attachments.length > 0 ? void uploadMaterials(attachments) : fileInputRef.current?.click()}
                type="button"
              >
                <span>＋</span>{isUploadingMaterials ? "正在上传" : materialUploadError && attachments.length > 0 ? "重试上传" : storedAttachments.length + attachments.length >= MAX_MATERIALS ? "暂存区已满" : "上传素材"}
              </button>
              <button
                className="material-upload-button folder"
                disabled={isUploadingMaterials || isPlanning || Boolean(runningOutput) || storedAttachments.length + attachments.length >= MAX_MATERIALS}
                onClick={() => folderInputRef.current?.click()}
                type="button"
              >
                <span>▣</span>{storedAttachments.length + attachments.length >= MAX_MATERIALS ? "暂存区已满" : "上传文件夹"}
              </button>
            </div>
          </section>

          <div className="graph-heading">
            <div><small>{workflowMode === "revise" ? `REVISION ROUND ${revisionRound}` : "BUILD MAP"}</small><h1>{workflowMode === "revise" ? `第 ${revisionRound} 轮要修改什么` : "图形化构建路线"}</h1></div>
            <div className="graph-legend">{workflowMode === "revise" && <span><i className="review" />审阅后需修改</span>}<span><i className="ready" />可运行</span><span><i className="done" />已保存</span><span><i className="locked" />未解锁</span></div>
          </div>

          <div className={`workflow-canvas ${plan ? "has-plan" : "is-empty"}`} aria-live="polite">
            {!plan ? (
              <div className="empty-map">
                <span className="map-symbol">⌘</span>
                <h2>{workflowMode === "revise" ? "说清楚这次想改哪里" : "路线会在这里长出来"}</h2>
                <p>{workflowMode === "revise" ? "Agent 会读取左侧现有文件，先规划 HTML、样式和互动分别怎样修改；你可以逐个确认执行，也可以一键到底。" : "Agent 会先判断页面、样式、互动与检查分别要做什么，变成可点击节点；想省事也可以一键到底。"}</p>
                <div><span>{workflowMode === "revise" ? "修改要求" : "Prompt"}</span><i>→</i><span>{workflowMode === "revise" ? "修改节点" : "步骤节点"}</span><i>→</i><span>{workflowMode === "revise" ? "更新文件" : "真实文件"}</span></div>
              </div>
            ) : (
              <div className="workflow-route">
                <div className="route-summary"><span>{workflowMode === "revise" ? `第 ${revisionRound} 轮修改计划` : "AI 分析结果"}</span><strong>{plan.summary}</strong></div>
                <div className="route-line" aria-hidden="true" />
                {plan.steps.map((step, index) => {
                  const state = getStepState(index);
                  const isFile = step.output !== "preview";
                  const stepFile = isFile ? FILE_META[step.output as SiteFilename] : null;
                  return (
                    <article
                      className={`workflow-node route-${index % 2 === 0 ? "left" : "right"} state-${state} ${selectedStep === index && panelMode === "step" ? "selected" : ""}`}
                      key={step.output}
                    >
                      <button className="node-main" onClick={() => selectStep(index)} type="button">
                        <span className="node-index">{String(index + 2).padStart(2, "0")}</span>
                        <span className="node-icon">{stepFile?.icon ?? "↗"}</span>
                        <span className="node-text"><small>{stepFile?.label ?? "运行检查"}</small><strong>{step.title}</strong><em>{step.detail}</em>{isFile && stepPrompts[step.output] && <b className="node-prompt-badge">有补充提示</b>}</span>
                        <span className={`node-output ${state === "skipped" ? "review-clear" : workflowMode === "revise" && isFile ? "review-change" : ""}`}>{state === "skipped" ? "审阅：无需修改" : workflowMode === "revise" && isFile ? `需要修改 · ${step.output}` : step.output === "preview" ? "预览链接" : step.output}</span>
                      </button>
                      <div className="node-footer">
                        <span><i />{{ locked: "等待上一节点", ready: "可以运行", running: "小搭正在写", done: "文件已经保存", error: "执行失败，可重试", skipped: "审阅完成，无需修改" }[state]}</span>
                        {state === "ready" && <button disabled={isDirectRunning} onClick={() => void runStep(index)} type="button">运行节点 →</button>}
                        {state === "error" && <button disabled={isDirectRunning} onClick={() => void runStep(index)} type="button">重新运行 →</button>}
                        {state === "done" && <button onClick={() => selectStep(index)} type="button">查看结果</button>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
            </>
          ) : (
            <section className="chat-workbench" aria-label="通用 Agent 对话平台">
              <input
                ref={chatFileInputRef}
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.pdf,.txt,.md,.doc,.docx,.html,.css,.js,.json"
                className="hidden-file-input"
                multiple
                onChange={selectChatFiles}
                type="file"
              />
              <input
                ref={chatFolderInputRef}
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.pdf,.txt,.md,.html,.css,.js,.json"
                className="hidden-file-input"
                multiple
                onChange={selectChatFiles}
                type="file"
                {...{ webkitdirectory: "", directory: "" }}
              />
              <div className="chat-hero">
                <span>小搭 Agent</span>
                <h1>像聊天一样做网页和小游戏</h1>
                <p>可以发需求、继续修改、上传文件或整个素材文件夹。生成后会出现预览和下载按钮。</p>
              </div>
              <div className="chat-scroll" aria-live="polite">
                {chatMessages.length === 0 ? (
                  <div className="chat-empty">
                    <strong>开始一个新对话</strong>
                    <p>比如：帮我做一个像素风答题闯关小游戏，支持三关、分数和失败重来。</p>
                  </div>
                ) : chatMessages.map((message) => (
                  <article className={`chat-bubble ${message.role}`} key={message.id}>
                    <small>{message.role === "user" ? "你" : "小搭 Agent"}</small>
                    {message.attachments && message.attachments.length > 0 && (
                      <div className="chat-attachments">
                        {message.attachments.map((name) => <span key={name}>📎 {name}</span>)}
                      </div>
                    )}
                    <p>{message.content || message.status || "正在处理……"}</p>
                    {message.status && message.content && <em>{message.status}</em>}
                    {message.previewLink && (
                      <div className="chat-result-card">
                        <strong>作品已经生成</strong>
                        <span>可以打开预览，也可以下载 zip 发给别人。</span>
                        <div>
                          <a href={message.previewLink} rel="noreferrer" target="_blank">打开作品 ↗</a>
                          <a href={message.downloadLink || projectDownloadUrl()} rel="noreferrer">下载作品包</a>
                          <button onClick={copyStartCommand} type="button">复制启动命令</button>
                        </div>
                      </div>
                    )}
                  </article>
                ))}
                {chatStatus && <p className="chat-live-status">{chatStatus}</p>}
              </div>
              <div className="chat-composer">
                {chatAttachments.length > 0 && (
                  <div className="chat-file-strip">
                    {chatAttachments.map((item) => (
                      <span key={item.id}>
                        {item.relativePath}
                        <button aria-label={`移除 ${item.relativePath}`} onClick={() => setChatAttachments((current) => current.filter((entry) => entry.id !== item.id))} type="button">×</button>
                      </span>
                    ))}
                  </div>
                )}
                <textarea
                  aria-label="和小搭 Agent 对话"
                  onChange={(event) => setChatInput(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                      event.preventDefault();
                      void sendChatMessage();
                    }
                  }}
                  placeholder="发消息给小搭，例如：用我上传的素材做一个马里奥风格跳跃 Demo……"
                  rows={3}
                  value={chatInput}
                />
                <div className="chat-composer-actions">
                  <button onClick={() => chatFileInputRef.current?.click()} type="button">上传文件</button>
                  <button onClick={() => chatFolderInputRef.current?.click()} type="button">上传文件夹</button>
                  <button className="chat-send" disabled={!chatInput.trim() || isChatSending || health !== "ready"} onClick={() => void sendChatMessage()} type="button">
                    {isChatSending ? "小搭处理中…" : "发送"}
                  </button>
                </div>
              </div>
            </section>
          )}
        </section>

        <aside className="inspector-pane" aria-label="节点与代码详情">
          {appMode === "chat" ? (
            <>
              <div className="inspector-title"><span className="inspector-icon">⌁</span><div><small>AGENT CHAT</small><h2>项目操作</h2></div><span className={`state-badge ${writtenFiles.length === 3 ? "done" : "ready"}`}>{writtenFiles.length === 3 ? "可下载" : "生成中"}</span></div>
              <div className="inspector-content chat-side-panel">
                <div className="explain-card"><span>对话式创作</span><h3>更像 Codex / Claude 的聊天界面</h3><p>左侧选会话，中间对话，文件可以随消息上传。生成出的网页仍然会保存成当前项目的三个代码文件。</p></div>
                <div className="download-card">
                  <strong>本地下载</strong>
                  <p>下载 zip 后可直接双击 index.html；如果打不开，就在解压后的文件夹运行 <code>python -m http.server 8000</code>，再打开 localhost:8000。</p>
                  <button disabled={writtenFiles.length !== 3} onClick={downloadCurrentProject} type="button">下载当前项目</button>
                  <button onClick={copyStartCommand} type="button">复制 Terminal 启动命令</button>
                  {resultUrl && <a href={resultUrl} rel="noreferrer" target="_blank">打开当前预览 ↗</a>}
                </div>
                {storedAttachments.length > 0 && (
                  <div className="chat-material-summary">
                    <strong>已跟随项目的素材</strong>
                    {storedAttachments.slice(0, 8).map((item) => <span key={item.stored_name}>{item.relative_path || item.original_name}</span>)}
                    {storedAttachments.length > 8 && <small>还有 {storedAttachments.length - 8} 个素材</small>}
                  </div>
                )}
                {error && <p className="studio-error">{error}</p>}
              </div>
            </>
          ) : (
            <>
          {panelMode === "brief" && (
            <>
              <div className="inspector-title"><span className="inspector-icon">✦</span><div><small>INPUT · PROMPT</small><h2>创作材料</h2></div></div>
              <div className="inspector-content">
                <ActivityTimeline activity={activity} />
                <div className={`explain-card ${workflowMode === "revise" ? "revision" : ""}`}><span>{workflowMode === "revise" ? `第 ${revisionRound} 轮修改` : "怎么工作？"}</span><h3>{workflowMode === "revise" ? "先说要改什么，再重新规划" : "先拆步骤，再逐个保存"}</h3><p>{workflowMode === "revise" ? "左侧当前文件会继续保留。小搭先读取旧代码并列出修改节点，只有你运行节点时才会覆盖对应文件。完成后还能继续开始下一轮。" : "中间每个节点都对应一次清楚的工作。运行节点后，真实文件才会出现在左侧，代码会自动在这里打开。"}</p></div>
                <div className="material-helper-card"><span>◇</span><p><strong>素材会持续跟随这个作品</strong><small>随时在中间的暂存区添加；开始下一轮修改时不会清空。</small></p></div>
                <div className="teaching-note"><span>两种生成方式</span><p>想教学就逐个节点运行，想快速出结果就点“一键到底”。节点说明和细节提示词仍然可以人工修改。</p></div>
                {error && <p className="studio-error">{error}</p>}
              </div>
            </>
          )}

          {panelMode === "step" && currentStep && (
            <>
              <div className="inspector-title"><span className="inspector-icon">{currentStep.output === "preview" ? "↗" : FILE_META[currentStep.output].icon}</span><div><small>NODE {String(selectedStep + 2).padStart(2, "0")} · {currentStep.output}</small><h2>节点检查器</h2></div><span className={`state-badge ${currentStepState}`}>{{ locked: "未解锁", ready: "可运行", running: "运行中", done: "已完成", error: "需重试", skipped: "无需修改" }[currentStepState]}</span></div>
              <div className="inspector-content">
                <ActivityTimeline activity={activity} />
                <label className="detail-label" htmlFor="step-title">步骤名称</label>
                <input id="step-title" className="detail-input" disabled={["done", "skipped"].includes(currentStepState)} value={currentStep.title} onChange={(event) => updateSelectedStep("title", event.target.value)} />
                <label className="detail-label" htmlFor="step-detail">这个节点要完成什么</label>
                <textarea id="step-detail" className="detail-textarea" disabled={["done", "skipped"].includes(currentStepState)} rows={4} value={currentStep.detail} onChange={(event) => updateSelectedStep("detail", event.target.value)} />
                {currentStep.output !== "preview" && (
                  <div className="step-prompt-card">
                    <label className="step-prompt-heading" htmlFor={`step-prompt-${currentStep.output}`}>给小搭助手的细节提示词</label>
                    <textarea
                      id={`step-prompt-${currentStep.output}`}
                      className="detail-textarea step-prompt-textarea"
                      disabled={["done", "skipped"].includes(currentStepState)}
                      maxLength={2000}
                      onChange={(event) => updateStepPrompt(currentStep.output, event.target.value)}
                      placeholder={`例如：${currentStep.output === "index.html" ? "主标题要写“太空闯关”，页面里预留分数和开始按钮。" : currentStep.output === "style.css" ? "整体像像素游戏，按钮大一点，颜色更活泼。" : "点击开始后角色会跳，吃金币加分，碰到怪物扣生命。"}`}
                      rows={4}
                      value={currentStepPrompt}
                    />
                    <small className="step-prompt-hint">运行这个节点时，这段会一起交给小搭助手；只影响当前文件节点，不会自动改其它文件。</small>
                  </div>
                )}
                <div className={`output-contract ${currentStepState === "skipped" ? "review-clear" : ""}`}><span>{currentStepState === "skipped" ? "审阅结论" : workflowMode === "revise" ? "本步修改" : "本步输出"}</span><strong>{currentStepState === "skipped" ? `${currentStep.output} 保持现状` : currentStep.output === "preview" ? "一个可以打开的作品链接" : `真实文件 /${projectId}/${currentStep.output}`}</strong><p>{currentStepState === "skipped" ? "GLM 已阅读现有代码，判断本轮要求不影响这个文件，因此不会覆盖它。" : currentStep.output === "preview" ? "读取三个更新后的文件，组合并重新打开页面。" : workflowMode === "revise" ? "运行前旧文件继续保留；运行后才会用修改后的完整文件覆盖。" : "运行后才会写入磁盘，并同步显示到左侧目录。"}</p></div>
                {runningOutput === currentStep.output && <div className="agent-working"><i /><strong>小搭正在完成这个节点</strong><small>生成完成后，右侧会自动切换到新代码。</small></div>}
                {currentStepState === "locked" && <div className="locked-note">先完成上一节点，才能保证当前文件有正确的上下文。</div>}
                {currentStepState === "skipped" && <div className="review-clear-note">这个文件已经审阅通过，可以直接查看现有代码，不需要运行修改节点。</div>}
                {error && failedOutput === currentStep.output && <p className="studio-error">{error}</p>}
                {currentStepState !== "skipped" && <button className="run-step-button" disabled={(currentStepState !== "ready" && currentStepState !== "error") || !currentStep.title.trim() || !currentStep.detail.trim()} onClick={() => void runStep(selectedStep)} type="button">{currentStepState === "error" ? "重新运行当前节点" : currentStep.output === "preview" ? (workflowMode === "revise" ? "检查修改并刷新链接" : "运行并生成链接") : workflowMode === "revise" ? `运行修改，更新 ${currentStep.output}` : `运行节点，写入 ${currentStep.output}`} <span>→</span></button>}
              </div>
            </>
          )}

          {panelMode === "file" && selectedFile && (
            <>
              <div className="inspector-title"><span className={`inspector-icon ${FILE_META[selectedFile].color}`}>{FILE_META[selectedFile].icon}</span><div><small>FILE · READ ONLY</small><h2>{selectedFile}</h2></div><span className="state-badge done">已保存</span></div>
              <div className="inspector-content code-content">
                <ActivityTimeline activity={activity} />
                <div className="file-result"><span>✓</span><p><strong>{workflowMode === "revise" ? "文件已完成本轮更新" : "文件已写入当前项目"}</strong><small>{stepSummaries[selectedFile] || FILE_META[selectedFile].label}</small></p></div>
                <div className="code-window"><div><span><i /><i /><i /></span><code>/{projectId}/{selectedFile}</code></div><pre><code>{sources[selectedFile] || "正在读取源码……"}</code></pre></div>
                {plan && hasPendingActionableStep && <button className="next-node-button" onClick={() => { setSelectedStep(activeStepIndex); setPanelMode("step"); }} type="button">回到下一个可运行节点 <span>→</span></button>}
              </div>
            </>
          )}

          {panelMode === "preview" && (
            <>
              <div className="inspector-title"><span className="inspector-icon">↗</span><div><small>{selectedVersion ? "VERSION · READ ONLY" : "OUTPUT · PREVIEW"}</small><h2>{selectedVersion ? `${selectedVersion.version_id} · ${selectedVersion.label}` : workflowMode === "revise" ? `第 ${revisionRound} 轮修改完成` : "作品已经运行"}</h2></div><span className="state-badge done">{selectedVersion ? "历史版本" : "完成"}</span></div>
              <div className="inspector-content preview-content">
                {!selectedVersion && <ActivityTimeline activity={activity} />}
                <div className="mini-browser"><div className="mini-browser-bar"><span><i /><i /><i /></span><code>{resultUrl}</code><button onClick={() => setPreviewUrl(selectedVersion ? `${API_URL}/api/projects/${projectId}/versions/${selectedVersion.version_id}/preview?v=${Date.now()}` : `${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`)} type="button">↻</button></div>{previewUrl && <iframe key={previewUrl} sandbox="allow-scripts" src={previewUrl} title={selectedVersion ? `${selectedVersion.version_id} 历史版本预览` : "作品预览"} />}</div>
                <div className="result-link"><span>✓</span><p><small>{selectedVersion ? "不可变历史快照" : "本机作品链接"}</small><strong>{selectedVersion ? selectedVersion.summary || selectedVersion.message : "点击就能打开完整页面"}</strong><code>{resultUrl}</code></p></div>
                <div className="result-actions">
                  <a href={resultUrl ?? "#"} rel="noreferrer" target="_blank">打开作品 ↗</a>
                  <button onClick={copyResultLink} type="button">{copied ? "已复制" : "复制链接"}</button>
                  <button disabled={writtenFiles.length !== 3} onClick={downloadCurrentProject} type="button">下载作品包</button>
                  <button onClick={copyStartCommand} type="button">复制启动命令</button>
                </div>
                {selectedVersion ? (
                  <button className="revision-action" onClick={() => { setSelectedVersion(null); setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`); setResultUrl(`${API_URL}/p/${projectId}`); }} type="button">返回当前工作区</button>
                ) : (
                  <button className="revision-action" onClick={startRevision} type="button">↻ 开始第 {revisionRound + 1} 轮修改</button>
                )}
              </div>
            </>
          )}
            </>
          )}
        </aside>
      </section>

      {refreshDialogOpen && (
        <div
          className="workspace-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target && !isRefreshing) {
              setRefreshDialogOpen(false);
            }
          }}
        >
          <section
            aria-labelledby="refresh-workspace-title"
            aria-modal="true"
            className="workspace-dialog"
            role="dialog"
          >
            <button
              aria-label="关闭对话框"
              className="workspace-dialog-close"
              disabled={isRefreshing}
              onClick={() => setRefreshDialogOpen(false)}
              type="button"
            >
              ×
            </button>
            <span className="workspace-dialog-icon">↻</span>
            <div className="workspace-dialog-copy">
              <small>REFRESH WORKSPACE</small>
              <h2 id="refresh-workspace-title">刷新前，要清空当前工作区吗？</h2>
              <p>
                “保留并刷新”会重新读取当前项目的磁盘文件；“清空后刷新”会切换到一个新的空白工作区。
              </p>
            </div>
            <div className="workspace-dialog-status">
              <span>当前项目</span>
              <strong>{projectTitle}</strong>
              <code>/{projectId}</code>
              <small>已发现 {writtenFiles.length} 个代码文件</small>
            </div>
            <p className="workspace-dialog-note">
              清空只影响当前界面：原项目文件仍保留在后台，不会被删除。
            </p>
            <div className="workspace-dialog-actions">
              <button
                className="dialog-cancel"
                disabled={isRefreshing}
                onClick={() => setRefreshDialogOpen(false)}
                type="button"
              >
                取消
              </button>
              <button
                className="dialog-clear"
                disabled={isRefreshing}
                onClick={() => void createBlankWorkspace()}
                type="button"
              >
                清空后刷新
              </button>
              <button
                className="dialog-refresh"
                disabled={isRefreshing}
                onClick={() => void refreshCurrentWorkspace()}
                type="button"
              >
                {isRefreshing ? "正在刷新…" : "保留并刷新"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
