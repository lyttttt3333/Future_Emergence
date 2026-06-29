"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_AGENT_API_URL ?? "http://127.0.0.1:8000";

const SITE_FILES = ["index.html", "style.css", "script.js"] as const;
type SiteFilename = (typeof SITE_FILES)[number];
type StepOutput = SiteFilename | "preview";
type AgentHealth = "checking" | "ready" | "needs-key" | "offline";
type StepState = "locked" | "ready" | "running" | "done" | "error";
type PanelMode = "brief" | "step" | "file" | "preview";

type PlanStep = {
  title: string;
  detail: string;
  output: StepOutput;
};
type Plan = { summary: string; steps: PlanStep[] };
type DraftAttachment = { id: string; file: File };
type StoredAttachment = {
  original_name: string;
  stored_name: string;
  size: number;
  content_type: string;
};
type GeneratedFile = { name: SiteFilename; size: number };
type StepResponse = {
  summary: string;
  file: { name: SiteFilename; size: number; content: string };
  preview_ready: boolean;
};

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

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

function normalizePlan(raw: {
  summary?: string;
  steps?: Array<Partial<PlanStep>>;
}): Plan {
  const fallbacks: PlanStep[] = [
    { title: "搭建页面骨架", detail: "把标题、场景和主要角色放进页面", output: "index.html" },
    { title: "设计视觉风格", detail: "补上颜色、布局和角色造型", output: "style.css" },
    { title: "加入互动规则", detail: "让按钮、角色和游戏规则真正响应", output: "script.js" },
    { title: "运行作品检查", detail: "把三个文件组合起来并打开预览", output: "preview" },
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
      };
    }),
  };
}

export default function NodeWorkspace() {
  const [prompt, setPrompt] = useState("");
  const [projectId, setProjectId] = useState("node-studio-main");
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
  const [isPlanning, setIsPlanning] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [health, setHealth] = useState<AgentHealth>("checking");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/health`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: { configured: boolean }) =>
        setHealth(data.configured ? "ready" : "needs-key"),
      )
      .catch(() => setHealth("offline"));
    return () => controller.abort();
  }, []);

  const completedFileCount = writtenFiles.length;
  const progress = plan ? Math.round((completed.length / plan.steps.length) * 100) : 0;
  const activeStepIndex = useMemo(() => {
    if (!plan) return -1;
    const index = plan.steps.findIndex((step) => !completed.includes(step.output));
    return index === -1 ? plan.steps.length - 1 : index;
  }, [completed, plan]);

  const healthText = {
    checking: "正在连接 Agent",
    ready: "DeepSeek Agent 已就绪",
    "needs-key": "等待 API Key",
    offline: "Agent 后端未启动",
  }[health];

  const getStepState = (index: number): StepState => {
    if (!plan) return "locked";
    const output = plan.steps[index].output;
    if (completed.includes(output)) return "done";
    if (runningOutput === output) return "running";
    if (failedOutput === output) return "error";
    return index === activeStepIndex ? "ready" : "locked";
  };

  const selectFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const available = Math.max(0, 5 - attachments.length);
    const chosen = Array.from(event.target.files ?? [])
      .filter((file) => file.size <= 10 * 1024 * 1024)
      .slice(0, available);
    setAttachments((current) => [
      ...current,
      ...chosen.map((file) => ({ id: makeId("material"), file })),
    ]);
    event.target.value = "";
  };

  const analyzePrompt = async () => {
    const message = prompt.trim();
    if (!message || isPlanning) return;
    setIsPlanning(true);
    setError("");
    const formData = new FormData();
    formData.append("message", message);
    formData.append("project_id", projectId);
    attachments.forEach((item) => formData.append("files", item.file));
    try {
      const response = await fetch(`${API_URL}/api/workflow/plan`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) throw new Error(`步骤分析失败（${response.status}）`);
      const data = (await response.json()) as {
        plan: Plan;
        attachments: StoredAttachment[];
      };
      setPlan(normalizePlan(data.plan));
      setStoredAttachments(data.attachments);
      setCompleted([]);
      setStepSummaries({});
      setProjectTitle(message.length > 18 ? `${message.slice(0, 18)}…` : message);
      setSelectedStep(0);
      setPanelMode("step");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "步骤分析失败");
    } finally {
      setIsPlanning(false);
    }
  };

  const openFile = async (filename: SiteFilename) => {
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

  const runStep = async (index: number) => {
    if (!plan || getStepState(index) !== "ready") return;
    const step = plan.steps[index];
    setSelectedStep(index);
    setPanelMode("step");
    setRunningOutput(step.output);
    setFailedOutput(null);
    setError("");

    if (step.output === "preview") {
      const preview = `${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`;
      setPreviewUrl(preview);
      setResultUrl(`${API_URL}/p/${projectId}`);
      setCompleted((current) => [...current, "preview"]);
      setStepSummaries((current) => ({
        ...current,
        preview: "三个代码文件已经组合完成，作品可以直接运行。",
      }));
      setRunningOutput(null);
      setPanelMode("preview");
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
        }),
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(detail || `节点执行失败（${response.status}）`);
      }
      const data = (await response.json()) as StepResponse;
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
    if (!plan || getStepState(selectedStep) === "done") return;
    setPlan({
      ...plan,
      steps: plan.steps.map((step, index) =>
        index === selectedStep ? { ...step, [field]: value } : step,
      ),
    });
  };

  const newProject = () => {
    setProjectId(makeId("studio"));
    setProjectTitle("未命名作品");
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
    setPreviewUrl(null);
    setResultUrl(null);
    setError("");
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

  return (
    <main className="studio-app">
      <header className="studio-topbar">
        <div className="studio-brand">
          <span className="brand-mark"><i /><i /><i /></span>
          <div><strong>小搭 Studio</strong><small>把想法拆成看得见的代码</small></div>
        </div>
        <div className="project-breadcrumb">
          <span>当前项目</span>
          <strong>{projectTitle}</strong>
          <code>/{projectId}</code>
        </div>
        <div className="top-actions">
          <button type="button" onClick={newProject}>＋ 新建作品</button>
          <span className={`agent-status ${health}`}><i />{healthText}</span>
        </div>
      </header>

      <section className="studio-grid">
        <aside className="explorer-pane" aria-label="项目文件结构">
          <div className="pane-title">
            <div><small>PROJECT</small><h2>项目文件</h2></div>
            <span>{completedFileCount}/3</span>
          </div>
          <div className="project-root">
            <div className="root-line"><span>⌄</span><strong>{projectId}</strong></div>
            <div className="tree-branch" aria-live="polite">
              {writtenFiles.length === 0 && (
                <div className="empty-tree"><span>＋</span><p><strong>目录还是空的</strong><small>运行中间的第一个节点后，文件会出现在这里。</small></p></div>
              )}
              {SITE_FILES.filter((filename) =>
                writtenFiles.some((item) => item.name === filename),
              ).map((filename) => {
                const file = writtenFiles.find((item) => item.name === filename);
                const meta = FILE_META[filename];
                return (
                  <button
                    className={`tree-file exists ${selectedFile === filename ? "active" : ""}`}
                    key={filename}
                    onClick={() => void openFile(filename)}
                    type="button"
                  >
                    <span className={`file-icon ${meta.color}`}>{meta.icon}</span>
                    <span><strong>{filename}</strong><small>{file ? formatBytes(file.size) : "已落盘"}</small></span>
                    <i>✓</i>
                  </button>
                );
              })}
              {(attachments.length > 0 || storedAttachments.length > 0) && (
                <div className="material-folder">
                  <div><span>⌄</span><strong>materials</strong></div>
                  {(storedAttachments.length
                    ? storedAttachments.map((item) => item.original_name)
                    : attachments.map((item) => item.file.name)
                  ).map((name) => <span key={name}>↳ {name}</span>)}
                </div>
              )}
            </div>
          </div>
          <div className="explorer-progress" aria-live="polite">
            <div><span>构建进度</span><strong>{progress}%</strong></div>
            <i><b style={{ width: `${progress}%` }} /></i>
            <p>{plan ? "每运行一个节点，左侧就会多一个真实文件。" : "先在中间输入 Prompt，Agent 会拆出构建路线。"}</p>
          </div>
        </aside>

        <section className="graph-pane">
          <div className="prompt-dock">
            <div className="prompt-number">01</div>
            <div className="prompt-copy">
              <small>CREATIVE BRIEF</small>
              <textarea
                aria-label="作品 Prompt"
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="例如：做一个弹弓小鸟小游戏，有三关，可以拖动小鸟瞄准并发射……"
                rows={2}
                value={prompt}
              />
            </div>
            <button
              disabled={!prompt.trim() || isPlanning || health !== "ready"}
              onClick={analyzePrompt}
              type="button"
            >
              {isPlanning ? "正在分析…" : plan ? "重新分析" : "分析并拆解"}<span>→</span>
            </button>
          </div>

          <div className="graph-heading">
            <div><small>BUILD MAP</small><h1>图形化构建路线</h1></div>
            <div className="graph-legend"><span><i className="ready" />可运行</span><span><i className="done" />已落盘</span><span><i className="locked" />未解锁</span></div>
          </div>

          <div className={`workflow-canvas ${plan ? "has-plan" : "is-empty"}`} aria-live="polite">
            {!plan ? (
              <div className="empty-map">
                <span className="map-symbol">⌘</span>
                <h2>路线会在这里长出来</h2>
                <p>Agent 不会直接把网站全部做完。它会先判断页面、样式、互动与检查分别要做什么，再变成可点击的节点。</p>
                <div><span>Prompt</span><i>→</i><span>步骤节点</span><i>→</i><span>真实文件</span></div>
              </div>
            ) : (
              <div className="workflow-route">
                <div className="route-summary"><span>AI 分析结果</span><strong>{plan.summary}</strong></div>
                <div className="route-line" aria-hidden="true" />
                {plan.steps.map((step, index) => {
                  const state = getStepState(index);
                  const isFile = step.output !== "preview";
                  return (
                    <article
                      className={`workflow-node route-${index % 2 === 0 ? "left" : "right"} state-${state} ${selectedStep === index && panelMode === "step" ? "selected" : ""}`}
                      key={step.output}
                    >
                      <button className="node-main" onClick={() => selectStep(index)} type="button">
                        <span className="node-index">{String(index + 2).padStart(2, "0")}</span>
                        <span className="node-icon">{isFile ? FILE_META[step.output].icon : "↗"}</span>
                        <span className="node-text"><small>{isFile ? FILE_META[step.output].label : "运行检查"}</small><strong>{step.title}</strong><em>{step.detail}</em></span>
                        <span className="node-output">{step.output === "preview" ? "预览链接" : step.output}</span>
                      </button>
                      <div className="node-footer">
                        <span><i />{{ locked: "等待上一节点", ready: "可以运行", running: "Agent 正在写入", done: "文件已经落盘", error: "执行失败，可重试" }[state]}</span>
                        {state === "ready" && <button onClick={() => void runStep(index)} type="button">运行节点 →</button>}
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
                <div className="explain-card"><span>怎么工作？</span><h3>先拆步骤，再逐个落盘</h3><p>中间每个节点都对应一次清楚的工作。运行节点后，真实文件才会出现在左侧，代码会自动在这里打开。</p></div>
                <input ref={fileInputRef} className="hidden-file-input" type="file" multiple onChange={selectFiles} />
                <button className="upload-card" onClick={() => fileInputRef.current?.click()} type="button"><span>＋</span><strong>添加象征性材料</strong><small>图片、草图、需求文档 · 最多 5 个</small></button>
                {attachments.length > 0 && <div className="attachment-list">{attachments.map((item) => <div key={item.id}><span>◇</span><p><strong>{item.file.name}</strong><small>{formatBytes(item.file.size)}</small></p><button onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== item.id))} type="button">×</button></div>)}</div>}
                <div className="teaching-note"><span>人的决定点</span><p>你可以修改 Agent 分析出的节点说明，并决定何时运行下一步。这里不会一键把所有代码写完。</p></div>
                {error && <p className="studio-error">{error}</p>}
              </div>
            </>
          )}

          {panelMode === "step" && currentStep && (
            <>
              <div className="inspector-title"><span className="inspector-icon">{currentStep.output === "preview" ? "↗" : FILE_META[currentStep.output].icon}</span><div><small>NODE {String(selectedStep + 2).padStart(2, "0")} · {currentStep.output}</small><h2>节点检查器</h2></div><span className={`state-badge ${currentStepState}`}>{{ locked: "未解锁", ready: "可运行", running: "运行中", done: "已完成", error: "需重试" }[currentStepState]}</span></div>
              <div className="inspector-content">
                <label className="detail-label" htmlFor="step-title">步骤名称</label>
                <input id="step-title" className="detail-input" disabled={currentStepState === "done"} value={currentStep.title} onChange={(event) => updateSelectedStep("title", event.target.value)} />
                <label className="detail-label" htmlFor="step-detail">这个节点要完成什么</label>
                <textarea id="step-detail" className="detail-textarea" disabled={currentStepState === "done"} rows={4} value={currentStep.detail} onChange={(event) => updateSelectedStep("detail", event.target.value)} />
                <div className="output-contract"><span>本步输出</span><strong>{currentStep.output === "preview" ? "一个可以打开的作品链接" : `真实文件 /${projectId}/${currentStep.output}`}</strong><p>{currentStep.output === "preview" ? "读取前三个文件，组合成可以点击和运行的页面。" : "运行后才会写入磁盘，并同步显示到左侧目录。"}</p></div>
                {runningOutput === currentStep.output && <div className="agent-working"><i /><strong>Agent 正在完成这个节点</strong><small>生成完成后，右侧会自动切换到新代码。</small></div>}
                {currentStepState === "locked" && <div className="locked-note">先完成上一节点，才能保证当前文件有正确的上下文。</div>}
                {error && failedOutput === currentStep.output && <p className="studio-error">{error}</p>}
                <button className="run-step-button" disabled={currentStepState !== "ready" || !currentStep.title.trim() || !currentStep.detail.trim()} onClick={() => void runStep(selectedStep)} type="button">{currentStep.output === "preview" ? "运行并生成链接" : `运行节点，写入 ${currentStep.output}`} <span>→</span></button>
              </div>
            </>
          )}

          {panelMode === "file" && selectedFile && (
            <>
              <div className="inspector-title"><span className={`inspector-icon ${FILE_META[selectedFile].color}`}>{FILE_META[selectedFile].icon}</span><div><small>FILE · READ ONLY</small><h2>{selectedFile}</h2></div><span className="state-badge done">已落盘</span></div>
              <div className="inspector-content code-content">
                <div className="file-result"><span>✓</span><p><strong>文件已写入当前项目</strong><small>{stepSummaries[selectedFile] || FILE_META[selectedFile].label}</small></p></div>
                <div className="code-window"><div><span><i /><i /><i /></span><code>/{projectId}/{selectedFile}</code></div><pre><code>{sources[selectedFile] || "正在读取源码……"}</code></pre></div>
                {plan && completed.length < plan.steps.length && <button className="next-node-button" onClick={() => { setSelectedStep(activeStepIndex); setPanelMode("step"); }} type="button">回到下一个可运行节点 <span>→</span></button>}
              </div>
            </>
          )}

          {panelMode === "preview" && (
            <>
              <div className="inspector-title"><span className="inspector-icon">↗</span><div><small>OUTPUT · PREVIEW</small><h2>作品已经运行</h2></div><span className="state-badge done">完成</span></div>
              <div className="inspector-content preview-content">
                <div className="mini-browser"><div className="mini-browser-bar"><span><i /><i /><i /></span><code>{resultUrl}</code><button onClick={() => setPreviewUrl(`${API_URL}/api/projects/${projectId}/preview?v=${Date.now()}`)} type="button">↻</button></div>{previewUrl && <iframe key={previewUrl} sandbox="allow-scripts" src={previewUrl} title="作品预览" />}</div>
                <div className="result-link"><span>✓</span><p><small>本机作品链接</small><strong>点击就能打开完整页面</strong><code>{resultUrl}</code></p></div>
                <div className="result-actions"><a href={resultUrl ?? "#"} rel="noreferrer" target="_blank">打开作品 ↗</a><button onClick={copyResultLink} type="button">{copied ? "已复制" : "复制链接"}</button></div>
              </div>
            </>
          )}
        </aside>
      </section>
    </main>
  );
}
