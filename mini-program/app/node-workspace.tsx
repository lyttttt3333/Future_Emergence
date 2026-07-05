"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_AGENT_API_URL ?? "http://127.0.0.1:8100";

const STANDARD_PROMPT = `做一个“少儿单词闯关”微信小程序。

要求：
1. 首页显示关卡标题、当前进度、得分和一张单词卡片。
2. 准备 5 个单词，每个包含英文、中文和 emoji 图片。
3. 点击“显示答案”后展示中文释义。
4. 点击“认识”和“不认识”切换下一题，并用 setData 更新进度和得分。
5. 完成全部题目后显示结算页面；得分达到 4 分显示“闯关成功”，否则显示“再试一次”。
6. 提供“重新开始”按钮，点击后使用 wx.showModal 确认。
7. 收藏单词时使用 wx.showToast 提示。
8. 使用鲜艳但清晰的儿童风格，适配手机屏幕，尺寸优先使用 rpx。
9. 必须生成真实微信小程序代码：WXML、WXSS 和 Page JavaScript。
10. 不使用 HTML、DOM API、外部网址、网络请求、CDN 或第三方库。`;

const EDITABLE_FILES = [
  "pages/index/index.wxml",
  "pages/index/index.wxss",
  "pages/index/index.js",
] as const;
const SCAFFOLD_FILES = [
  "app.json",
  "app.js",
  "app.wxss",
  "project.config.json",
  "sitemap.json",
  "pages/index/index.json",
] as const;
const SITE_FILES = [...SCAFFOLD_FILES, ...EDITABLE_FILES] as const;
type SiteFilename = (typeof SITE_FILES)[number];
type EditableFilename = (typeof EDITABLE_FILES)[number];
type StepOutput = EditableFilename | "preview";
type AgentHealth = "checking" | "ready" | "needs-key" | "offline";
type StepState = "locked" | "ready" | "running" | "done" | "error" | "skipped";
type PanelMode = "brief" | "step" | "file" | "preview";
type WorkflowMode = "create" | "revise";

type PlanStep = {
  title: string;
  detail: string;
  output: StepOutput;
  needs_change: boolean;
};
type Plan = { summary: string; steps: PlanStep[] };
type DraftAttachment = { id: string; file: File };
type StoredAttachment = {
  original_name: string;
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

function formatStageDuration(milliseconds: number) {
  if (milliseconds < 1000) return `${Math.max(0, Math.round(milliseconds))} ms`;
  return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)} s`;
}

function ActivityTimeline({ activity }: { activity: Activity | null }) {
  if (!activity || activity.events.length === 0) return null;
  const terminal = activity.status === "completed" || activity.status === "error";
  return (
    <section className="activity-timeline" aria-live="polite">
      <div className="activity-heading">
        <span>AGENT ACTIVITY</span>
        <strong>{activity.label}</strong>
        <small>{terminal ? (activity.status === "completed" ? "后台任务已完成" : "执行遇到问题") : activity.status === "landed" ? "文件已可查看，Agent 后台收尾中" : "正在执行"}</small>
      </div>
      <ol>
        {activity.events.map((event, index) => {
          const next = activity.events[index + 1];
          const elapsed = next ? next.at_ms - event.at_ms : null;
          const isCurrent = index === activity.events.length - 1 && !terminal;
          return (
            <li className={`${isCurrent ? "current" : "done"} ${event.state === "error" ? "failed" : ""}`} key={event.event_id}>
              <i>{event.state === "error" ? "!" : isCurrent ? "" : "✓"}</i>
              <p><strong>{event.label}</strong>{event.detail && <small>{event.detail}</small>}</p>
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
  "app.json": { label: "全局配置", icon: "{}", color: "json" },
  "app.js": { label: "小程序入口", icon: "JS", color: "js" },
  "app.wxss": { label: "全局样式", icon: "#", color: "css" },
  "project.config.json": { label: "开发工具配置", icon: "⚙", color: "json" },
  "sitemap.json": { label: "索引配置", icon: "{}", color: "json" },
  "pages/index/index.json": { label: "页面配置", icon: "{}", color: "json" },
  "pages/index/index.wxml": { label: "小程序结构", icon: "<>" , color: "html" },
  "pages/index/index.wxss": { label: "小程序样式", icon: "#", color: "css" },
  "pages/index/index.js": { label: "Page 互动", icon: "JS", color: "js" },
};

function makeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
}

function isNetworkFailure(reason: unknown) {
  return reason instanceof TypeError
    || (reason instanceof Error && /failed to fetch|network|load failed/i.test(reason.message));
}

async function readApiError(response: Response, fallback: string) {
  const body = await response.text();
  if (!body) return `${fallback}（${response.status}）`;
  try {
    const parsed = JSON.parse(body) as { detail?: string; message?: string };
    return parsed.detail?.trim() || parsed.message?.trim() || `${fallback}（${response.status}）`;
  } catch {
    return body.trim() || `${fallback}（${response.status}）`;
  }
}

async function fetchWithNetworkRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  retryCount = 1,
) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retryCount; attempt += 1) {
    try {
      return await fetch(input, init);
    } catch (reason) {
      lastError = reason;
      if (!isNetworkFailure(reason) || attempt === retryCount) throw reason;
      await delay(650 * (attempt + 1));
    }
  }
  throw lastError;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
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

function isEditableFilename(value: string): value is EditableFilename {
  return EDITABLE_FILES.some((filename) => filename === value);
}

function normalizePlan(raw: {
  summary?: string;
  steps?: Array<Partial<PlanStep>>;
}): Plan {
  const fallbacks: PlanStep[] = [
    { title: "编写页面结构", detail: "用真实 WXML 放入页面组件", output: "pages/index/index.wxml", needs_change: true },
    { title: "设计小程序样式", detail: "用 WXSS 和 rpx 完成手机画面", output: "pages/index/index.wxss", needs_change: true },
    { title: "加入 Page 互动", detail: "用 Page 与 setData 实现操作", output: "pages/index/index.js", needs_change: true },
    { title: "运行作品检查", detail: "解释三个真实文件并打开本地预览", output: "preview", needs_change: true },
  ];
  const incoming = raw.steps ?? [];
  return {
    summary: raw.summary?.trim() || "把这个想法拆成可以逐步完成的小程序原型",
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

function PhonePreviewDock({
  previewUrl,
  resultUrl,
  projectTitle,
  isGenerating,
}: {
  previewUrl: string | null;
  resultUrl: string | null;
  projectTitle: string;
  isGenerating: boolean;
}) {
  const [refreshToken, setRefreshToken] = useState(0);
  const framedSource = previewUrl
    ? `${previewUrl}${previewUrl.includes("?") ? "&" : "?"}dock=${refreshToken}`
    : "";
  const previewState = previewUrl ? "live" : isGenerating ? "building" : "empty";

  return (
    <aside className="phone-preview-pane" aria-label="手机预览模式">
      <div className="phone-preview-heading">
        <div>
          <small>WXML LOCAL RUNTIME</small>
          <h2>小程序本地预览</h2>
        </div>
        <span className={`is-${previewState}`}>
          <i />{previewUrl ? "实时结果" : isGenerating ? "生成中" : "等待 Prompt"}
        </span>
      </div>

      <div className="phone-preview-toolbar">
        <div>
          <small>{previewUrl ? "CURRENT PROJECT" : isGenerating ? "BUILDING PREVIEW" : "EMPTY CANVAS"}</small>
          <strong>{previewUrl || isGenerating ? projectTitle : "未命名小程序"}</strong>
        </div>
        <button
          aria-label="刷新手机预览"
          disabled={!previewUrl}
          onClick={() => setRefreshToken((value) => value + 1)}
          title="刷新手机预览"
          type="button"
        >
          ↻
        </button>
      </div>

      <div className="vibe-phone-device">
        <span className="vibe-phone-button vibe-phone-volume" />
        <span className="vibe-phone-button vibe-phone-power" />
        <div className="vibe-phone-frame">
          <div className="vibe-phone-screen">
            <div className="vibe-phone-island"><i /></div>
            <div className="vibe-phone-status" aria-hidden="true">
              <strong>9:41</strong>
              <span>▮▮▮ ⌁ ▱</span>
            </div>
            <div className="vibe-wechat-nav">
              <div><span>◫</span><strong>{previewUrl ? projectTitle : "未命名小程序"}</strong></div>
              <b><span>•••</span><i /><em>◉</em></b>
            </div>
            {previewUrl ? (
              <iframe
                key={framedSource}
                sandbox="allow-scripts"
                src={framedSource}
                title={`${projectTitle} 手机预览`}
              />
            ) : (
              <div className={`phone-empty-canvas ${isGenerating ? "is-generating" : ""}`}>
                <span className="empty-canvas-symbol">{isGenerating ? "···" : "＋"}</span>
                <strong>{isGenerating ? "正在生成小程序" : "空白小程序画布"}</strong>
                <p>{isGenerating ? "Agent 正在处理 Prompt；完成预览节点后，结果会自动出现在这里。" : "先在操作区输入 Prompt。生成结果前，手机屏幕保持空白。"}</p>
                {isGenerating && <i><b /><b /><b /></i>}
              </div>
            )}
            <span className="vibe-phone-home" />
          </div>
        </div>
      </div>

      <div className="phone-preview-meta">
        <span><i />390 × 844</span>
        <span>WXML 兼容解释器</span>
        {resultUrl ? (
          <a href={resultUrl} rel="noreferrer" target="_blank">新窗口 ↗</a>
        ) : (
          <span>{isGenerating ? "生成中" : "空白画布"}</span>
        )}
      </div>
    </aside>
  );
}

export default function NodeWorkspace() {
  const [prompt, setPrompt] = useState("");
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>("create");
  const [revisionRound, setRevisionRound] = useState(0);
  const [projectId, setProjectId] = useState("studio-draft");
  const [projectTitle, setProjectTitle] = useState("未命名小程序");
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
  const [devtoolsState, setDevtoolsState] = useState<"idle" | "opening" | "opened" | "error">("idle");
  const [devtoolsMessage, setDevtoolsMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const planningLockRef = useRef(false);
  const stepLockRef = useRef<StepOutput | null>(null);
  const devtoolsLockRef = useRef(false);
  const workspaceMutationLockRef = useRef(false);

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
    fetch(`${API_URL}/api/projects/new`, {
      method: "POST",
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((data: { project_id: string }) => setProjectId(data.project_id))
      .catch(() => setError("无法创建新的空白项目"));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (projectId === "studio-draft") return;
    const controller = new AbortController();
    fetch(`${API_URL}/api/projects/${projectId}/files`, { signal: controller.signal })
      .then((response) => response.json())
      .then(async (data: ProjectManifest) => {
        const files = data.files
          .filter((file) => isSiteFilename(file.name))
          .map((file) => ({ name: file.name as SiteFilename, size: file.size }));
        setWrittenFiles(files);
        const entries = await Promise.all(files.map(async (file) => {
          const response = await fetch(`${API_URL}/api/projects/${projectId}/source/${file.name}`, { signal: controller.signal });
          return response.ok ? [file.name, await response.text()] as const : null;
        }));
        setSources(Object.fromEntries(entries.filter((entry): entry is readonly [SiteFilename, string] => Boolean(entry))));
      })
      .catch(() => undefined);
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

  const completedFileCount = writtenFiles.filter((file) => EDITABLE_FILES.includes(file.name as EditableFilename)).length;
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
  const canAutoRevise = completedFileCount === EDITABLE_FILES.length && Boolean(
    versions.length > 0 || completed.includes("preview") || resultUrl,
  );
  const promptWillRevise = workflowMode === "revise" || canAutoRevise;
  const workspaceBusy = isPlanning
    || Boolean(runningOutput)
    || isUploadingMaterials
    || isRefreshing
    || devtoolsState === "opening";

  const healthText = {
    checking: "正在连接 Agent",
    ready: `${agentProvider} · ${agentModel}`,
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
    drafts.forEach((item) => formData.append("files", item.file));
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
    const available = Math.max(0, 12 - storedAttachments.length - attachments.length);
    const chosen = Array.from(event.target.files ?? [])
      .filter((file) => file.size <= 10 * 1024 * 1024)
      .slice(0, available);
    const drafts = chosen.map((file) => ({ id: makeId("material"), file }));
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

  const loadVersions = async () => {
    try {
      const response = await fetch(`${API_URL}/api/projects/${projectId}/versions`);
      if (!response.ok) return;
      const data = (await response.json()) as { versions: ProjectVersion[] };
      setVersions(data.versions);
    } catch {
      // Version loading is retried on refresh and finalization.
    }
  };

  const analyzePrompt = async (clientStartedAtMs: number) => {
    const message = prompt.trim();
    if (!message || isPlanning || planningLockRef.current || stepLockRef.current) return;
    planningLockRef.current = true;
    const requestMode: WorkflowMode = promptWillRevise ? "revise" : "create";
    setIsPlanning(true);
    setActivity(null);
    setError("");
    const formData = new FormData();
    formData.append("message", message);
    formData.append("project_id", projectId);
    formData.append("mode", requestMode);
    formData.append("client_started_at_ms", String(clientStartedAtMs));
    attachments.forEach((item) => formData.append("files", item.file));
    try {
      const response = await fetchWithNetworkRetry(`${API_URL}/api/workflow/plan`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) throw new Error(await readApiError(response, "步骤分析失败"));
      const data = (await response.json()) as {
        plan: Plan;
        attachments: StoredAttachment[];
        activity_id: string;
      };
      await refreshActivity(data.activity_id);
      const normalizedPlan = normalizePlan(data.plan);
      if (requestMode === "revise" && workflowMode !== "revise") {
        setWorkflowMode("revise");
        setRevisionRound((current) => current + 1);
        setSelectedVersion(null);
        showWorkspaceNotice("修改计划已建立：现有文件、正式版本和暂存素材都会保留。");
      }
      setPlan(normalizedPlan);
      setStoredAttachments(data.attachments);
      setAttachments([]);
      setCompleted([]);
      setStepSummaries({});
      if (requestMode === "create") {
        setProjectTitle(message.length > 18 ? `${message.slice(0, 18)}…` : message);
      }
      const firstActionableStep = normalizedPlan.steps.findIndex(
        (step) => step.needs_change,
      );
      setSelectedStep(firstActionableStep === -1 ? 0 : firstActionableStep);
      setPanelMode("step");
    } catch (reason) {
      setError(isNetworkFailure(reason)
        ? "暂时无法连接 Agent 后端，上一轮作品仍完整保留；请稍后直接重试。"
        : reason instanceof Error ? reason.message : "步骤分析失败");
    } finally {
      planningLockRef.current = false;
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

  const recoverFileStep = async (filename: EditableFilename) => {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      try {
        const activityResponse = await fetch(`${API_URL}/api/projects/${projectId}/activity`);
        if (activityResponse.ok) {
          const activityData = (await activityResponse.json()) as { activity: Activity | null };
          const latest = activityData.activity;
          if (latest) setActivity(latest);
          if (latest?.step === filename && latest.status === "error") {
            const detail = [...latest.events].reverse().find((event) => event.state === "error")?.detail;
            throw new Error(detail || `${filename} 后台执行失败`);
          }
          if (latest?.step === filename && ["landed", "completed"].includes(latest.status)) {
            const sourceResponse = await fetch(`${API_URL}/api/projects/${projectId}/source/${filename}`);
            if (!sourceResponse.ok) throw new Error(await readApiError(sourceResponse, `无法恢复 ${filename}`));
            const content = await sourceResponse.text();
            return {
              content,
              size: new TextEncoder().encode(content).byteLength,
              summary: "连接短暂中断，但文件已从磁盘自动恢复。",
            };
          }
        }
      } catch (reason) {
        if (!isNetworkFailure(reason)) throw reason;
      }
      await delay(750);
    }
    return null;
  };

  const runStep = async (index: number, clientStartedAtMs: number) => {
    const state = getStepState(index);
    if (!plan || stepLockRef.current || planningLockRef.current || (state !== "ready" && state !== "error")) return;
    const step = plan.steps[index];
    stepLockRef.current = step.output;
    setSelectedStep(index);
    setPanelMode("step");
    setRunningOutput(step.output);
    setActivity(null);
    setFailedOutput(null);
    setError("");

    if (step.output === "preview") {
      try {
        const response = await fetchWithNetworkRetry(`${API_URL}/api/workflow/finalize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            message: prompt.trim(),
            summary: workflowMode === "revise"
              ? `第 ${revisionRound} 轮修改检查完成`
              : "初始作品检查完成",
          }),
        }, 2);
        if (!response.ok) throw new Error(await readApiError(response, "版本归档失败"));
        const data = (await response.json()) as {
          version: ProjectVersion;
          versions: ProjectVersion[];
          activity_id: string;
        };
        setVersions(data.versions);
        await refreshActivity(data.activity_id);
        setSelectedVersion(null);
        setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${clientStartedAtMs}`);
        setResultUrl(`${API_URL}/p/${projectId}`);
        setCompleted((current) => [...current, "preview"]);
        setStepSummaries((current) => ({
          ...current,
          preview: `${data.version.version_id} 已完成原子归档，可以随时打开。`,
        }));
        setPrompt("");
        setPanelMode("preview");
      } catch (reason) {
        setFailedOutput("preview");
        setError(isNetworkFailure(reason)
          ? "连接中断，正式版本可能仍在归档；请点击“刷新工作区”核对后重试预览节点。"
          : reason instanceof Error ? reason.message : "版本归档失败");
        await refreshActivity();
      } finally {
        stepLockRef.current = null;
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
          attachments: storedAttachments,
          client_started_at_ms: clientStartedAtMs,
        }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "节点执行失败"));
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
      try {
        const recovered = isNetworkFailure(reason) && isEditableFilename(step.output)
          ? await recoverFileStep(step.output)
          : null;
        if (recovered) {
          setWrittenFiles((current) => [
            ...current.filter((file) => file.name !== step.output),
            { name: step.output as SiteFilename, size: recovered.size },
          ]);
          setSources((current) => ({ ...current, [step.output]: recovered.content }));
          setStepSummaries((current) => ({ ...current, [step.output]: recovered.summary }));
          setCompleted((current) => [...current.filter((item) => item !== step.output), step.output]);
          setSelectedFile(step.output as SiteFilename);
          setPanelMode("file");
          showWorkspaceNotice(`${step.output} 已从磁盘恢复，无需重复生成。`);
        } else {
          setFailedOutput(step.output);
          setError(isNetworkFailure(reason)
            ? "连接中断且暂未确认文件落盘；可以直接点击“重新运行”，已有文件不会被清空。"
            : reason instanceof Error ? reason.message : "节点执行失败");
        }
      } catch (recoveryReason) {
        setFailedOutput(step.output);
        setError(recoveryReason instanceof Error ? recoveryReason.message : "节点执行失败");
      }
    } finally {
      stepLockRef.current = null;
      setRunningOutput(null);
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

  const showWorkspaceNotice = (message: string) => {
    setWorkspaceNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setWorkspaceNotice(""), 3200);
  };

  const resetWorkspace = (nextProjectId: string, nextPrompt = "") => {
    setProjectId(nextProjectId);
    setProjectTitle("未命名小程序");
    setWorkflowMode("create");
    setRevisionRound(0);
    setPrompt(nextPrompt);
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
    setPreviewUrl(null);
    setResultUrl(null);
    setVersions([]);
    setSelectedVersion(null);
    setActivity(null);
    setIsUploadingMaterials(false);
    setMaterialUploadError("");
    setDevtoolsState("idle");
    setDevtoolsMessage("");
    setError("");
  };

  const createBlankWorkspace = async (nextPrompt = "") => {
    if (workspaceMutationLockRef.current || planningLockRef.current || stepLockRef.current || devtoolsLockRef.current) {
      showWorkspaceNotice("当前操作完成后再新建，避免旧请求写入新工作区。");
      return;
    }
    workspaceMutationLockRef.current = true;
    setIsRefreshing(true);
    setError("");
    let nextProjectId = makeId("studio");
    try {
      const response = await fetch(`${API_URL}/api/projects/new`, { method: "POST" });
      if (!response.ok) throw new Error(`无法创建新工作区（${response.status}）`);
      const data = (await response.json()) as { project_id: string };
      nextProjectId = data.project_id;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法创建新工作区");
    } finally {
      resetWorkspace(nextProjectId, nextPrompt);
      setRefreshDialogOpen(false);
      setIsRefreshing(false);
      workspaceMutationLockRef.current = false;
      showWorkspaceNotice("已切换到新的空白工作区，原项目文件仍保留在后台。");
    }
  };

  const refreshCurrentWorkspace = async () => {
    if (workspaceMutationLockRef.current || planningLockRef.current || stepLockRef.current || devtoolsLockRef.current) {
      showWorkspaceNotice("当前操作完成后再刷新，避免读取到一半状态。");
      return;
    }
    workspaceMutationLockRef.current = true;
    setIsRefreshing(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/projects/${projectId}/files`);
      if (!response.ok) throw new Error(`工作区刷新失败（${response.status}）`);
      const data = (await response.json()) as ProjectManifest;
      const files: GeneratedFile[] = data.files
        .filter((file) => isSiteFilename(file.name))
        .map((file) => ({ name: file.name as SiteFilename, size: file.size }));
      const sourceEntries = await Promise.all(
        files.map(async (file) => {
          const sourceResponse = await fetch(
            `${API_URL}/api/projects/${projectId}/source/${file.name}`,
          );
          if (!sourceResponse.ok) throw new Error(`无法重新读取 ${file.name}`);
          return [file.name, await sourceResponse.text()] as const;
        }),
      );
      const refreshedSources = Object.fromEntries(sourceEntries) as Partial<
        Record<SiteFilename, string>
      >;
      const availableNames = files.map((file) => file.name);
      const availableEditableNames = availableNames.filter(isEditableFilename);

      setWrittenFiles(files);
      setSources(refreshedSources);
      setCompleted((current) => {
        const stillAvailable = current.filter(
          (output) => output === "preview" || availableEditableNames.includes(output),
        );
        if (workflowMode === "revise") return stillAvailable;
        return [
          ...stillAvailable,
          ...availableEditableNames.filter((filename) => !current.includes(filename)),
        ];
      });
      if (selectedFile && !availableNames.includes(selectedFile)) {
        setSelectedFile(null);
        setPanelMode("brief");
      }
      if (data.preview_ready) {
        setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`);
        setResultUrl(`${API_URL}/p/${projectId}`);
      } else {
        setPreviewUrl(null);
        setResultUrl(null);
        if (panelMode === "preview") setPanelMode("brief");
      }
      await loadVersions();
      setRefreshDialogOpen(false);
      showWorkspaceNotice(
        files.length > 0
          ? `刷新完成：已从磁盘重新读取 ${files.length} 个代码文件。`
          : "刷新完成：这个项目目前确实还没有生成代码文件。",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "工作区刷新失败");
    } finally {
      setIsRefreshing(false);
      workspaceMutationLockRef.current = false;
    }
  };

  const prepareRevisionRound = (nextPrompt = "", automated = false) => {
    if (workspaceBusy || planningLockRef.current || stepLockRef.current || devtoolsLockRef.current) {
      showWorkspaceNotice("当前操作完成后再开始下一轮修改。");
      return;
    }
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
    setSelectedVersion(null);
    setActivity(null);
    setError("");
    if (automated) {
      showWorkspaceNotice("已识别为修改意见：会读取当前作品，并继续使用暂存区素材。");
    }
  };

  const startRevision = () => prepareRevisionRound();

  const updatePrompt = (value: string) => setPrompt(value);

  const useStandardPrompt = () => {
    if (promptWillRevise) {
      void createBlankWorkspace(STANDARD_PROMPT);
      return;
    }
    setPrompt(STANDARD_PROMPT);
    setProjectTitle("少儿单词闯关");
    showWorkspaceNotice("标准测试 Prompt 已填入，直接点击“分析并拆解”即可。");
  };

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

  const currentStep = plan?.steps[selectedStep];
  const currentStepState = plan ? getStepState(selectedStep) : "locked";

  const openWechatDevtools = async () => {
    if (devtoolsLockRef.current || planningLockRef.current || stepLockRef.current) return;
    devtoolsLockRef.current = true;
    setDevtoolsState("opening");
    setDevtoolsMessage("");
    try {
      const response = await fetchWithNetworkRetry(
        `${API_URL}/api/projects/${projectId}/wechat-devtools/open`,
        { method: "POST" },
        2,
      );
      if (!response.ok) throw new Error(await readApiError(response, "微信开发者工具打开失败"));
      const body = (await response.json()) as { opened?: boolean; message?: string; detail?: string };
      if (!body.opened) throw new Error(body.detail || "微信开发者工具打开失败");
      setDevtoolsState("opened");
      setDevtoolsMessage(body.message || "已在微信开发者工具中打开当前项目");
      showWorkspaceNotice(body.message || "微信开发者工具已打开");
    } catch (reason) {
      setDevtoolsState("error");
      setDevtoolsMessage(isNetworkFailure(reason)
        ? "平台后端暂时不可达；微信开发者工具没有收到重复打开请求，请稍后重试。"
        : reason instanceof Error ? reason.message : "微信开发者工具打开失败");
    } finally {
      devtoolsLockRef.current = false;
    }
  };

  return (
    <main className="studio-app">
      <header className="studio-topbar">
        <div className="studio-brand">
          <span className="brand-mark"><i /><i /><i /></span>
          <div><strong>小程序 Vibe Studio</strong><small>操作节点旁实时查看手机效果</small></div>
        </div>
        <div className="project-breadcrumb">
          <span>{workflowMode === "revise" ? `正在进行第 ${revisionRound} 轮修改` : "当前项目"}</span>
          <strong>{projectTitle}</strong>
          <code>/{projectId}</code>
        </div>
        <div className="top-actions">
          <span className="zoom-tip" aria-label="使用 Command 加号或减号缩放页面" title="⌘ + 放大 · ⌘ − 缩小 · ⌘ 0 还原">
            <kbd>⌘</kbd><kbd>＋</kbd><span>缩放</span>
          </span>
          <button disabled={workspaceBusy} type="button" onClick={() => setRefreshDialogOpen(true)}>↻ 刷新工作区</button>
          <button disabled={workspaceBusy} type="button" onClick={() => void createBlankWorkspace()}>＋ 新建小程序</button>
          <span className={`agent-status ${health}`}><i />{healthText}</span>
        </div>
      </header>

      {workspaceNotice && (
        <div className="workspace-notice" role="status">
          <span>✓</span>{workspaceNotice}
        </div>
      )}

      <div className="studio-workbench">
      <section className="studio-grid">
        <aside className="explorer-pane" aria-label="项目文件结构">
          <div className="pane-title">
            <div><small>PROJECT</small><h2>项目文件</h2></div>
            <span>{completedFileCount}/3</span>
          </div>
          <div className="project-root">
            <div className="root-line"><span>⌄</span><strong>{projectId}</strong></div>
            <div className="tree-branch" aria-live="polite">
              {SITE_FILES.map((filename) => {
                const file = writtenFiles.find((item) => item.name === filename);
                const meta = FILE_META[filename];
                const isWritten = Boolean(file);
                const isEditable = isEditableFilename(filename);
                const reviewStep = plan?.steps.find((step) => step.output === filename);
                const needsRevision = Boolean(
                  workflowMode === "revise"
                    && reviewStep?.needs_change
                    && isEditable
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
                    <span><strong>{filename}</strong><small>{isWritten ? (!isEditable ? `真实小程序工程文件 · ${formatBytes(file?.size ?? 0)}` : needsRevision ? `审阅发现需要修改 · ${formatBytes(file?.size ?? 0)}` : reviewPassed ? `审阅通过，无需修改 · ${formatBytes(file?.size ?? 0)}` : completed.includes(filename) ? `本轮已落盘 · ${formatBytes(file?.size ?? 0)}` : `已在磁盘 · ${formatBytes(file?.size ?? 0)}`) : "尚未落盘 · 等待对应节点"}</small></span>
                    <i>{needsRevision ? "!" : isWritten ? "✓" : "○"}</i>
                  </button>
                );
              })}
              {(attachments.length > 0 || storedAttachments.length > 0) && (
                <div className="material-folder">
                  <div><span>⌄</span><strong>materials</strong><small>{storedAttachments.length + attachments.length}</small></div>
                  {[
                    ...storedAttachments.map((item) => item.original_name),
                    ...attachments.map((item) => item.file.name),
                  ].map((name, index) => <span key={`${name}-${index}`}>↳ {name}</span>)}
                </div>
              )}
              {(versions.length > 0 || completedFileCount === EDITABLE_FILES.length) && (
                <div className="version-folder">
                  <div className="version-folder-title"><span>⌄</span><strong>小程序版本</strong><small>{versions.length} 个正式版本</small></div>
                  <button
                    className={`version-entry current ${selectedVersion ? "" : "active"}`}
                    disabled={completedFileCount !== EDITABLE_FILES.length}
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
                      <i>◇</i><span><strong>{version.version_id} · {version.label}</strong><small>{version.summary || version.message || "完整小程序源码快照"}</small></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="explorer-progress" aria-live="polite">
            <div><span>构建进度</span><strong>{progress}%</strong></div>
            <i><b style={{ width: `${progress}%` }} /></i>
            <p>{workflowMode === "revise" ? (plan ? `第 ${revisionRound} 轮：逐个运行节点，对应旧文件会在这一刻更新。` : `第 ${revisionRound} 轮：现有文件不会消失，先描述这次具体想改什么。`) : (plan ? "每运行一个节点，左侧就会多一个真实文件。" : "先在中间输入 Prompt，Agent 会拆出构建路线。")}</p>
          </div>
        </aside>

        <section className="graph-pane">
          <div className="prompt-dock">
            <div className="prompt-number">{promptWillRevise ? `R${workflowMode === "revise" ? revisionRound : revisionRound + 1}` : "01"}</div>
            <div className="prompt-copy">
              <div className="prompt-copy-heading">
                <small>{promptWillRevise ? "REVISION BRIEF" : "CREATIVE BRIEF"}</small>
                <div className="prompt-tabs" role="tablist" aria-label="Prompt 输入方式">
                  <button
                    aria-selected={prompt !== STANDARD_PROMPT}
                    className={prompt !== STANDARD_PROMPT ? "active" : ""}
                    disabled={workspaceBusy}
                    onClick={() => prompt === STANDARD_PROMPT && setPrompt("")}
                    role="tab"
                    type="button"
                  >自由输入</button>
                  <button
                    aria-selected={prompt === STANDARD_PROMPT}
                    className={prompt === STANDARD_PROMPT ? "active standard" : "standard"}
                    disabled={workspaceBusy}
                    onClick={useStandardPrompt}
                    role="tab"
                    type="button"
                  >✦ 标准测试 Prompt</button>
                </div>
              </div>
              <textarea
                aria-label={promptWillRevise ? "修改要求" : "小程序 Prompt"}
                disabled={workspaceBusy}
                onChange={(event) => updatePrompt(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault();
                    void analyzePrompt(Date.now());
                  }
                }}
                placeholder={promptWillRevise ? "直接写修改意见，例如：让名句卡增加收藏状态，并调整手机内间距……" : "例如：做一个单词卡、语文故事卡和名句卡小程序，可以切换、翻卡和收藏……"}
                rows={2}
                value={prompt}
              />
              {promptWillRevise && (
                <span className="prompt-mode-hint">{workflowMode === "revise" ? "正在修改当前作品" : "检测到已有完成作品，提交后自动进入下一轮修改"} · 会保留现有文件与素材</span>
              )}
            </div>
            <button
              disabled={!prompt.trim() || workspaceBusy || health !== "ready" || projectId === "studio-draft"}
              onClick={() => void analyzePrompt(Date.now())}
              type="button"
            >
              {isPlanning ? "正在审阅…" : promptWillRevise ? "审阅并规划修改" : plan ? "重新分析" : "分析并拆解"}<span>→</span>
            </button>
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
            <div className="material-tray-heading">
              <span className="material-tray-icon">◇</span>
              <p><strong>素材暂存区</strong><small>在 Prompt 里点名“使用上传的小鸟形象”，Agent 会优先读取对应素材；后续修改轮次不会清空。</small></p>
              <em>{storedAttachments.length + attachments.length}/12</em>
            </div>
            <div className="material-tray-items">
              {storedAttachments.map((item) => (
                <div className="material-item saved" key={item.stored_name}>
                  <span className="material-thumb">
                    {materialKind(item.content_type) === "image" ? (
                      <span
                        aria-hidden="true"
                        className="material-preview-image"
                        style={{ backgroundImage: `url(${API_URL}/api/projects/${projectId}/materials/${encodeURIComponent(item.stored_name)})` }}
                      />
                    ) : (
                      <b>{materialKind(item.content_type) === "pdf" ? "PDF" : "FILE"}</b>
                    )}
                  </span>
                  <p><strong>{item.original_name}</strong><small>已保留 · {formatBytes(item.size)}</small></p>
                  <i aria-label="会在后续轮次继续使用" title="会在后续轮次继续使用">✓</i>
                </div>
              ))}
              {attachments.map((item) => (
                <div className="material-item pending" key={item.id}>
                  <span className="material-thumb"><DraftMaterialThumb file={item.file} /></span>
                  <p><strong>{item.file.name}</strong><small>{isUploadingMaterials ? "正在加入暂存区" : materialUploadError || "等待上传"} · {formatBytes(item.file.size)}</small></p>
                  <button aria-label={`移除 ${item.file.name}`} onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== item.id))} type="button">×</button>
                </div>
              ))}
              {storedAttachments.length === 0 && attachments.length === 0 && (
                <p className="material-empty">还没有素材，可以上传角色图、草图或需求文档。</p>
              )}
            </div>
            <button
              className="material-upload-button"
              disabled={isUploadingMaterials || isPlanning || Boolean(runningOutput) || (storedAttachments.length + attachments.length >= 12 && !materialUploadError)}
              onClick={() => materialUploadError && attachments.length > 0 ? void uploadMaterials(attachments) : fileInputRef.current?.click()}
              type="button"
            >
              <span>＋</span>{isUploadingMaterials ? "正在上传" : materialUploadError && attachments.length > 0 ? "重试上传" : storedAttachments.length + attachments.length >= 12 ? "暂存区已满" : "上传本地素材"}
            </button>
          </section>

          <div className="graph-heading">
            <div><small>{workflowMode === "revise" ? `REVISION ROUND ${revisionRound}` : "BUILD MAP"}</small><h1>{workflowMode === "revise" ? `第 ${revisionRound} 轮要修改什么` : "图形化构建路线"}</h1></div>
            <div className="graph-legend">{workflowMode === "revise" && <span><i className="review" />审阅后需修改</span>}<span><i className="ready" />可运行</span><span><i className="done" />已落盘</span><span><i className="locked" />未解锁</span></div>
          </div>

          <div className={`workflow-canvas ${plan ? "has-plan" : "is-empty"}`} aria-live="polite">
            {!plan ? (
              <div className="empty-map">
                <span className="map-symbol">⌘</span>
                <h2>{workflowMode === "revise" ? "说清楚这次想改哪里" : "小程序路线会在这里长出来"}</h2>
                <p>{workflowMode === "revise" ? "Agent 会读取左侧现有文件，先规划结构、手机样式和互动分别怎样修改，再让你逐个确认执行。" : "Agent 不会直接把小程序原型全部做完。它会先判断结构、手机样式、互动与检查分别要做什么，再变成可点击的节点。"}</p>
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
                        <span className="node-text"><small>{stepFile?.label ?? "运行检查"}</small><strong>{step.title}</strong><em>{step.detail}</em></span>
                        <span className={`node-output ${state === "skipped" ? "review-clear" : workflowMode === "revise" && isFile ? "review-change" : ""}`}>{state === "skipped" ? "审阅：无需修改" : workflowMode === "revise" && isFile ? `需要修改 · ${step.output}` : step.output === "preview" ? "预览链接" : step.output}</span>
                      </button>
                      <div className="node-footer">
                        <span><i />{{ locked: "等待上一节点", ready: "可以运行", running: "Agent 正在写入", done: "文件已经落盘", error: "执行失败，可重试", skipped: "审阅完成，无需修改" }[state]}</span>
                        {state === "ready" && <button onClick={() => void runStep(index, Date.now())} type="button">运行节点 →</button>}
                        {state === "error" && <button onClick={() => void runStep(index, Date.now())} type="button">重新运行 →</button>}
                        {state === "done" && <button onClick={() => selectStep(index)} type="button">查看结果</button>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <aside className="inspector-pane" aria-label="节点与代码详情">
          {panelMode === "brief" && (
            <>
              <div className="inspector-title"><span className="inspector-icon">✦</span><div><small>INPUT · PROMPT</small><h2>创作材料</h2></div></div>
              <div className="inspector-content">
                <ActivityTimeline activity={activity} />
                <div className={`explain-card ${workflowMode === "revise" ? "revision" : ""}`}><span>{workflowMode === "revise" ? `第 ${revisionRound} 轮修改` : "怎么工作？"}</span><h3>{workflowMode === "revise" ? "先说要改什么，再重新规划" : "先拆步骤，再逐个落盘"}</h3><p>{workflowMode === "revise" ? "左侧当前文件会继续保留。Agent 先读取旧代码并列出修改节点，只有你运行节点时才会覆盖对应文件。完成后还能继续开始下一轮。" : "中间每个节点都对应一次清楚的工作。运行节点后，真实文件才会出现在左侧，代码会自动在这里打开。"}</p></div>
                <div className="material-helper-card"><span>◇</span><p><strong>素材会持续跟随这个作品</strong><small>随时在中间的暂存区添加；开始下一轮修改时不会清空。</small></p></div>
                <div className="teaching-note"><span>人的决定点</span><p>你可以修改 Agent 分析出的节点说明，并决定何时运行下一步。这里不会一键把所有代码写完。</p></div>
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
                <div className={`output-contract ${currentStepState === "skipped" ? "review-clear" : ""}`}><span>{currentStepState === "skipped" ? "审阅结论" : workflowMode === "revise" ? "本步修改" : "本步输出"}</span><strong>{currentStepState === "skipped" ? `${currentStep.output} 保持现状` : currentStep.output === "preview" ? "一个可以打开的本地解释预览" : `真实文件 /${projectId}/${currentStep.output}`}</strong><p>{currentStepState === "skipped" ? "Agent 已阅读现有代码，判断本轮要求不影响这个文件，因此不会覆盖它。" : currentStep.output === "preview" ? "读取真实 WXML、WXSS 与 Page JS，在右侧兼容解释运行。" : workflowMode === "revise" ? "运行前旧文件继续保留；运行后才会用修改后的完整文件覆盖。" : "运行后才会写入磁盘，并同步显示到左侧目录。"}</p></div>
                {runningOutput === currentStep.output && <div className="agent-working"><i /><strong>Agent 正在完成这个节点</strong><small>生成完成后，右侧会自动切换到新代码。</small></div>}
                {currentStepState === "locked" && <div className="locked-note">先完成上一节点，才能保证当前文件有正确的上下文。</div>}
                {currentStepState === "skipped" && <div className="review-clear-note">这个文件已经审阅通过，可以直接查看现有代码，不需要运行修改节点。</div>}
                {error && failedOutput === currentStep.output && <p className="studio-error">{error}</p>}
                {currentStepState !== "skipped" && <button className="run-step-button" disabled={(currentStepState !== "ready" && currentStepState !== "error") || !currentStep.title.trim() || !currentStep.detail.trim()} onClick={() => void runStep(selectedStep, Date.now())} type="button">{currentStepState === "error" ? "重新运行当前节点" : currentStep.output === "preview" ? (workflowMode === "revise" ? "检查修改并刷新链接" : "运行并生成链接") : workflowMode === "revise" ? `运行修改，更新 ${currentStep.output}` : `运行节点，写入 ${currentStep.output}`} <span>→</span></button>}
              </div>
            </>
          )}

          {panelMode === "file" && selectedFile && (
            <>
              <div className="inspector-title"><span className={`inspector-icon ${FILE_META[selectedFile].color}`}>{FILE_META[selectedFile].icon}</span><div><small>FILE · READ ONLY</small><h2>{selectedFile}</h2></div><span className="state-badge done">已落盘</span></div>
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
                <div className="preview-runtime-note"><strong>右侧：快速兼容预览</strong><span>直接读取同一份 WXML、WXSS 与 Page JS，适合快速看布局和常见交互；官方结果以微信开发者工具为准。</span></div>
                {!selectedVersion && (
                  <section className={`devtools-open-card is-${devtoolsState}`}>
                    <div>
                      <small>OFFICIAL DESKTOP RUNTIME</small>
                      <strong>同时在微信开发者工具打开</strong>
                      <p>点击后会弹出本机微信开发者工具并载入当前项目。两边使用同一份源码，但渲染细节可能不同。</p>
                    </div>
                    <button disabled={devtoolsState === "opening"} onClick={() => void openWechatDevtools()} type="button">
                      {devtoolsState === "opening" ? "正在打开…" : devtoolsState === "opened" ? "重新聚焦开发者工具" : "在微信开发者工具打开"}
                    </button>
                    {devtoolsMessage && <p className={devtoolsState === "error" ? "studio-error" : "devtools-success"}>{devtoolsMessage}</p>}
                  </section>
                )}
                <div className="result-link"><span>✓</span><p><small>{selectedVersion ? "不可变历史快照" : "本机解释预览链接"}</small><strong>{selectedVersion ? selectedVersion.summary || selectedVersion.message : "浏览器内查看小程序源码运行效果"}</strong><code>{resultUrl}</code></p></div>
                <div className="result-actions"><a href={resultUrl ?? "#"} rel="noreferrer" target="_blank">打开本地预览 ↗</a><button onClick={copyResultLink} type="button">{copied ? "已复制" : "复制链接"}</button></div>
                {selectedVersion ? (
                  <button className="revision-action" onClick={() => { setSelectedVersion(null); setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`); setResultUrl(`${API_URL}/p/${projectId}`); }} type="button">返回当前工作区</button>
                ) : (
                  <button className="revision-action" disabled={workspaceBusy} onClick={startRevision} type="button">↻ 开始第 {revisionRound + 1} 轮修改</button>
                )}
              </div>
            </>
          )}
        </aside>
      </section>

      <PhonePreviewDock
        isGenerating={isPlanning || Boolean(runningOutput)}
        previewUrl={previewUrl}
        projectTitle={projectTitle}
        resultUrl={resultUrl}
      />
      </div>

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
