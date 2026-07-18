import type {
  AgentResult,
  AgentRunInput,
  KnowledgeGraph,
  KnowledgeGraphEdge,
  KnowledgeGraphLayout,
  KnowledgeGraphNode,
  KnowledgeGraphNodeRole,
  KnowledgeNodeExpansion,
  KnowledgeRelationItem,
  PracticeQuestion,
  SourceReference,
  WorkflowNode,
} from "../app/workflow/types";

export type AgentRuntimeConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

type Usage = {
  inputTokens?: number;
  outputTokens?: number;
};

const AGENT_KINDS = new Set(["definition", "context", "quiz", "graph", "search", "custom", "synthesis"]);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asString(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function asStringArray(value: unknown, limit = 8) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asString(item)).filter(Boolean).slice(0, limit);
}

function trimText(value: string, limit: number) {
  return value.length <= limit ? value : value.slice(0, limit - 1) + "…";
}

function stripCodeFence(value: string) {
  return value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
}

function cleanMarkdown(value: string) {
  return value
    .replace(/\*\*/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .trim();
}

function normalizeBaseUrl(baseUrl: string) {
  return (baseUrl.trim() || "https://api.deepseek.com").replace(/\/+$/, "").replace(/\/anthropic$/, "");
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 60_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function apiError(status: number, payload: unknown) {
  const record = asRecord(payload);
  const error = asRecord(record.error);
  return "DeepSeek API 请求失败（HTTP " + status + "）：" + asString(error.message, "未知错误");
}

async function callJsonAgent(
  config: AgentRuntimeConfig,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 1600,
) {
  const startedAt = Date.now();
  const endpoint = normalizeBaseUrl(config.baseUrl) + "/chat/completions";
  let lastError = "模型没有返回内容";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + config.apiKey,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        thinking: { type: "disabled" },
        response_format: { type: "json_object" },
        max_tokens: maxTokens,
        temperature: 0.2,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(apiError(response.status, payload));
    const record = asRecord(payload);
    const choices = Array.isArray(record.choices) ? record.choices : [];
    const message = asRecord(asRecord(choices[0]).message);
    const content = asString(message.content);
    if (!content) {
      lastError = "DeepSeek 返回了空内容";
      continue;
    }
    try {
      const usageRecord = asRecord(record.usage);
      return {
        data: JSON.parse(stripCodeFence(content)) as unknown,
        durationMs: Date.now() - startedAt,
        usage: {
          inputTokens: typeof usageRecord.prompt_tokens === "number" ? usageRecord.prompt_tokens : undefined,
          outputTokens: typeof usageRecord.completion_tokens === "number" ? usageRecord.completion_tokens : undefined,
        } satisfies Usage,
      };
    } catch {
      lastError = "DeepSeek 返回的 JSON 无法解析";
    }
  }
  throw new Error(lastError);
}

function upstreamContext(upstream: AgentResult[]) {
  if (!upstream.length) return "没有上游结果。";
  return JSON.stringify(upstream.slice(0, 12).map((result) => ({
    agent: result.agentTitle,
    kind: result.kind,
    summary: trimText(result.summary, 300),
    body: result.body ? trimText(result.body, 1600) : undefined,
    keywords: result.keywords?.slice(0, 10),
    bullets: result.bullets?.slice(0, 8),
    graph: result.graph,
    questions: result.questions?.slice(0, 3),
    sources: result.sources?.slice(0, 6).map((source) => ({ title: source.title, url: source.url })),
  })));
}

function execution(config: AgentRuntimeConfig, durationMs: number, usage: Usage, mode: "model" | "web-search" | "tool" = "model") {
  return {
    provider: mode === "tool" ? "Kid Vibe Tool Runtime" : "DeepSeek API",
    model: mode === "tool" ? "graph.compose" : config.model,
    mode,
    durationMs,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
  } as const;
}

function normalizeGraph(value: unknown, topic: string): KnowledgeGraph {
  const graph = asRecord(value);
  const relativeUpstream = normalizeKnowledgeRelations(graph.upstream ?? graph.upstreamConcepts ?? graph.upstream_concepts, topic);
  const relativeDownstream = normalizeKnowledgeRelations(graph.downstream ?? graph.downstreamConcepts ?? graph.downstream_concepts, topic);
  if (relativeUpstream.length >= 2 && relativeDownstream.length >= 2) {
    return {
      center: asString(graph.center, topic),
      title: trimText(asString(graph.title, topic + " · 知识图谱"), 80),
      description: trimText(asString(graph.description, "上游和下游只表示相对于当前中心概念的直接关系；切换中心后会重新计算。"), 320),
      upstream: relativeUpstream,
      downstream: relativeDownstream,
      prerequisites: relativeUpstream.map((item) => item.label),
      related: asStringArray(graph.keyPoints, 4),
      next: relativeDownstream.map((item) => item.label),
    };
  }
  const layouts = new Set<KnowledgeGraphLayout>(["layered", "process", "cycle", "cluster", "comparison"]);
  const roles = new Set<KnowledgeGraphNodeRole>(["foundation", "concept", "mechanism", "evidence", "application", "misconception", "outcome"]);
  const relations = new Set<KnowledgeGraphEdge["relation"]>(["depends_on", "causes", "explains", "applies_to", "contrasts", "part_of", "influences"]);
  const rawNodes = Array.isArray(graph.nodes) ? graph.nodes.slice(0, 16).map(asRecord) : [];
  const seenIds = new Set<string>();
  const nodes: KnowledgeGraphNode[] = rawNodes.map((item, index) => {
    const fallbackId = "node-" + (index + 1);
    const requestedId = asString(item.id, fallbackId).replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 48) || fallbackId;
    let id = requestedId;
    while (seenIds.has(id)) id = requestedId + "-" + (index + 1);
    seenIds.add(id);
    const role = roles.has(item.role as KnowledgeGraphNodeRole) ? item.role as KnowledgeGraphNodeRole : "concept";
    const levelValue = typeof item.level === "number" && Number.isFinite(item.level) ? Math.round(item.level) : index;
    const label = asString(item.label, "知识节点 " + (index + 1));
    return {
      id,
      label: trimText(label, 24),
      role,
      description: trimText(asString(item.description, label + "与“" + topic + "”存在知识关系。"), 260),
      level: Math.max(0, Math.min(7, levelValue)),
      group: asString(item.group) ? trimText(asString(item.group), 24) : undefined,
    };
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  const rawEdges = Array.isArray(graph.edges) ? graph.edges.slice(0, 28).map(asRecord) : [];
  const edges: KnowledgeGraphEdge[] = rawEdges.map((item) => ({
    source: asString(item.source),
    target: asString(item.target),
    label: trimText(asString(item.label, "影响"), 28),
    relation: relations.has(item.relation as KnowledgeGraphEdge["relation"]) ? item.relation as KnowledgeGraphEdge["relation"] : "influences",
  })).filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target) && edge.source !== edge.target);

  if (nodes.length >= 5 && edges.length >= Math.max(4, nodes.length - 2)) {
    const prerequisites = nodes.filter((node) => node.role === "foundation").map((node) => node.label).slice(0, 5);
    const related = nodes.filter((node) => ["mechanism", "evidence", "misconception"].includes(node.role)).map((node) => node.label).slice(0, 5);
    const next = nodes.filter((node) => ["application", "outcome"].includes(node.role)).map((node) => node.label).slice(0, 5);
    return {
      center: asString(graph.center, topic),
      title: trimText(asString(graph.title, topic + " · 知识关系图"), 80),
      description: trimText(asString(graph.description, "图中的箭头说明知识如何依赖、形成、影响或应用。"), 320),
      layout: layouts.has(graph.layout as KnowledgeGraphLayout) ? graph.layout as KnowledgeGraphLayout : "layered",
      nodes,
      edges,
      prerequisites: prerequisites.length ? prerequisites : nodes.filter((node) => node.level === Math.min(...nodes.map((candidate) => candidate.level))).map((node) => node.label).slice(0, 3),
      related: related.length ? related : nodes.filter((node) => node.role === "concept").map((node) => node.label).slice(0, 3),
      next: next.length ? next : nodes.filter((node) => node.level === Math.max(...nodes.map((candidate) => candidate.level))).map((node) => node.label).slice(0, 3),
    };
  }

  const prerequisites = asStringArray(graph.prerequisites, 5);
  const related = asStringArray(graph.related, 5);
  const next = asStringArray(graph.next, 5);
  if (!prerequisites.length || !related.length || !next.length) {
    throw new Error("知识脉络 Agent 没有返回完整图谱");
  }
  return {
    center: asString(graph.center, topic),
    title: trimText(asString(graph.title, topic + " · 知识图谱"), 80),
    description: trimText(asString(graph.description, "上游和下游只表示相对于当前中心概念的直接关系；切换中心后会重新计算。"), 320),
    prerequisites,
    related,
    next,
  };
}

function normalizeKnowledgeRelations(value: unknown, concept: string, limit = 4): KnowledgeRelationItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.map((item) => {
    if (typeof item === "string") {
      const label = trimText(asString(item), 24);
      return { label, relation: label + "与“" + concept + "”存在直接的有向关系" };
    }
    const record = asRecord(item);
    return {
      label: trimText(asString(record.label, asString(record.name, asString(record.concept))), 24),
      relation: trimText(asString(record.relation, asString(record.connection, asString(record.reason, "与“" + concept + "”直接相连"))), 72),
    };
  }).filter((item) => {
    const key = item.label.toLowerCase();
    if (!item.label || key === concept.toLowerCase() || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}

function normalizeKnowledgeExpansion(value: unknown, concept: string): KnowledgeNodeExpansion {
  const data = asRecord(value);
  const upstream = normalizeKnowledgeRelations(data.upstream, concept);
  const downstream = normalizeKnowledgeRelations(data.downstream, concept);
  const keyPoints = asStringArray(data.keyPoints, 4);
  const summary = trimText(asString(data.summary), 420);
  const levels: PracticeQuestion["level"][] = ["理解", "应用", "挑战"];
  const questions = (Array.isArray(data.questions) ? data.questions : []).slice(0, 3).map((item, index) => {
    const record = asRecord(item);
    return {
      level: levels.includes(record.level as PracticeQuestion["level"]) ? record.level as PracticeQuestion["level"] : levels[index] ?? "理解",
      prompt: trimText(asString(record.prompt), 180),
      answer: trimText(asString(record.answer), 320),
    };
  }).filter((item) => item.prompt && item.answer);
  while (questions.length < 2 && keyPoints[questions.length]) {
    questions.push({
      level: levels[questions.length] ?? "理解",
      prompt: "请解释“" + concept + "”中的要点：“" + keyPoints[questions.length] + "”。",
      answer: keyPoints[questions.length],
    });
  }
  if (!summary || upstream.length < 2 || downstream.length < 2 || keyPoints.length < 2) {
    throw new Error("知识节点没有返回完整的介绍与上下游关系");
  }
  return {
    concept: trimText(asString(data.concept, concept), 40),
    summary,
    keyPoints,
    questions,
    upstream,
    downstream,
  };
}

export async function handleKnowledgeExpandRequest(request: Request, config: AgentRuntimeConfig) {
  try {
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return Response.json({ error: "请求必须使用 application/json" }, { status: 415 });
    }
    const body = asRecord(await request.json());
    const concept = trimText(asString(body.concept), 120);
    const rootTopic = trimText(asString(body.rootTopic, concept), 120);
    const parentConcept = trimText(asString(body.parentConcept), 120);
    const direction = ["upstream", "downstream", "root"].includes(asString(body.direction)) ? asString(body.direction) : "root";
    const existingConcepts = asStringArray(body.existingConcepts, 80);
    const existingRelations = (Array.isArray(body.existingRelations) ? body.existingRelations : []).slice(0, 120).map((item) => {
      const relation = asRecord(item);
      return {
        source: trimText(asString(relation.source), 40),
        target: trimText(asString(relation.target), 40),
        relation: trimText(asString(relation.relation), 80),
      };
    }).filter((item) => item.source && item.target);
    if (!concept) return Response.json({ error: "缺少要展开的知识概念" }, { status: 400 });
    if (!config.apiKey.trim()) throw new Error("DeepSeek API Key 未配置");
    const systemPrompt = "你是儿童知识网络扩展助手。围绕当前概念生成一张知识卡，以及 2-4 个新的上游概念和 2-4 个新的下游概念。这里的上下游只有相对含义：上游概念用一条有方向的关系指向当前概念，下游概念由当前概念用一条有方向的关系指向；它们不是永久的基础、机制、结果或应用类别。现有节点与现有有向边都是锁定事实：不得改名、删除、反向或改写关系；系统会自动把当前概念已有的入边和出边回填到知识卡，所以不要用旧邻居占用新概念名额。每个方向优先给出至少 2 个不在现有概念列表中的新概念，让图谱能继续向外生长。若确实必须引用现有概念，则必须使用它的原标签；禁止用同义或近义标签创建重复节点。新关系只允许追加。关系必须具体，不要写‘相关知识’等空话；不要重复当前概念或机械复制根主题节点。语言适合 9-14 岁孩子。只输出合法 json：{\"concept\":\"概念\",\"summary\":\"2-3句简明介绍\",\"keyPoints\":[\"2-4个关键点\"],\"questions\":[{\"level\":\"理解\",\"prompt\":\"问题\",\"answer\":\"答案\"},{\"level\":\"应用\",\"prompt\":\"问题\",\"answer\":\"答案\"}],\"upstream\":[{\"label\":\"上游概念\",\"relation\":\"它如何指向并解释当前概念\"}],\"downstream\":[{\"label\":\"下游概念\",\"relation\":\"当前概念如何指向它\"}]}。";
    const userPrompt = "根知识点：" + rootTopic + "\n当前展开：" + concept + (parentConcept ? "\n从节点“" + parentConcept + "”沿" + direction + "方向进入。" : "")
      + (existingConcepts.length ? "\n现有锁定概念（同义词必须复用这里的原标签）：" + existingConcepts.join("、") : "")
      + (existingRelations.length ? "\n现有锁定关系：\n" + existingRelations.map((item) => item.source + " → " + item.target + "：" + item.relation).join("\n") : "");
    let lastError: Error = new Error("知识节点没有返回完整的介绍与上下游关系");
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await callJsonAgent(
        config,
        systemPrompt,
        userPrompt + (attempt ? "\n上一轮结构不完整。请重新独立生成完整对象，确保 summary、至少 2 个 keyPoints、2 个 upstream、2 个 downstream 和 2 道 questions 都存在。" : ""),
        1300,
      );
      try {
        return Response.json({
          expansion: normalizeKnowledgeExpansion(response.data, concept),
          execution: execution(config, response.durationMs, response.usage),
        });
      } catch (error) {
        lastError = error instanceof Error ? error : lastError;
      }
    }
    throw lastError;
  } catch (error) {
    const message = error instanceof Error ? error.message : "知识节点展开失败";
    return Response.json({ error: message }, { status: 502 });
  }
}

function normalizeQuestions(value: unknown): PracticeQuestion[] {
  if (!Array.isArray(value)) throw new Error("练习 Agent 没有返回题目数组");
  const levels: PracticeQuestion["level"][] = ["理解", "应用", "挑战"];
  const questions = value.slice(0, 3).map((item, index) => {
    const record = asRecord(item);
    return {
      level: levels.includes(record.level as PracticeQuestion["level"]) ? record.level as PracticeQuestion["level"] : levels[index] ?? "理解",
      prompt: asString(record.prompt),
      answer: asString(record.answer),
    };
  }).filter((item) => item.prompt && item.answer);
  if (questions.length !== 3) throw new Error("练习 Agent 必须返回 3 道含答案的题目");
  return questions;
}

function normalizeOptionalQuestions(value: unknown): PracticeQuestion[] {
  if (!Array.isArray(value)) return [];
  const levels: PracticeQuestion["level"][] = ["理解", "应用", "挑战"];
  return value.slice(0, 3).map((item, index) => {
    const record = asRecord(item);
    return {
      level: levels.includes(record.level as PracticeQuestion["level"]) ? record.level as PracticeQuestion["level"] : levels[index] ?? "理解",
      prompt: trimText(asString(record.prompt), 180),
      answer: trimText(asString(record.answer), 320),
    };
  }).filter((item) => item.prompt && item.answer);
}

async function runDefinition(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const response = await callJsonAgent(
    config,
    "你是少儿知识定义 Agent。拒绝空话，给出准确类别、机制、成立条件和一个具体例子。只输出合法 json。格式示例：{\"summary\":\"一句完成状态\",\"body\":\"三到五句具体讲解\",\"keywords\":[\"词1\"],\"bullets\":[\"事实1\"]}。keywords 5-8 个，bullets 3-5 条。",
    "知识点：" + input.topic + "\n上游材料：" + upstreamContext(input.upstream),
  );
  const data = asRecord(response.data);
  const body = asString(data.body);
  if (!body) throw new Error("定义 Agent 没有返回具体讲解");
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: asString(data.summary, "已生成具体定义与机制说明"),
    body,
    keywords: asStringArray(data.keywords, 8),
    bullets: asStringArray(data.bullets, 6),
    execution: execution(config, response.durationMs, response.usage),
  };
}

async function callRelativeGraphAgent(
  config: AgentRuntimeConfig,
  systemPrompt: string,
  userPrompt: string,
  topic: string,
  maxTokens: number,
) {
  let lastError: Error = new Error("知识图谱的初始关系没有返回完整结构");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await callJsonAgent(
      config,
      systemPrompt,
      userPrompt + (attempt ? "\n上一轮结构不完整。请严格返回 graph.upstream 和 graph.downstream，每边至少 2 个带 label 与 relation 的对象。" : ""),
      maxTokens,
    );
    const data = asRecord(response.data);
    try {
      return { ...response, data, graph: normalizeGraph(data.graph ?? data.tree, topic) };
    } catch (error) {
      lastError = error instanceof Error ? error : lastError;
    }
  }
  throw lastError;
}

async function runContext(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const response = await callRelativeGraphAgent(
    config,
    "你是少儿可扩展知识图谱 Agent。只生成图谱的初始一圈：当前中心概念、2-4 个相对上游概念和 2-4 个相对下游概念。后续点击会在同一张图上继续追加节点，不能要求替换旧图。上下游不是永久类别，只表示箭头相对于当前中心的方向；不要使用‘基础/机制/应用/结果’等固定角色给节点定性。每条 relation 必须是具体、可读的关系短句，禁止只写‘相关’。只输出合法 json：{\"summary\":\"一句状态\",\"graph\":{\"center\":\"当前概念\",\"title\":\"知识图谱标题\",\"description\":\"2-3句中心概念简介\",\"keyPoints\":[\"2-4个关键点\"],\"upstream\":[{\"label\":\"上游概念\",\"relation\":\"上游如何指向当前中心\"}],\"downstream\":[{\"label\":\"下游概念\",\"relation\":\"当前中心如何指向下游\"}]},\"bullets\":[\"2-4条理解提示\"]}。",
    "知识点：" + input.topic + "\n上游材料：" + upstreamContext(input.upstream),
    input.topic,
    1400,
  );
  const data = response.data;
  const graph = response.graph;
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: asString(data.summary, "已建立具体知识关系"),
    graph,
    bullets: asStringArray(data.bullets, 6),
    toolEvents: [{ name: "relation.extract", status: "complete", message: "DeepSeek 生成 " + ((graph.upstream?.length ?? graph.prerequisites.length) + (graph.downstream?.length ?? graph.next.length)) + " 个相对关系节点" }],
    execution: execution(config, response.durationMs, response.usage),
  };
}

async function runQuiz(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const response = await callJsonAgent(
    config,
    "你是少儿练习题 Agent。题目必须直接针对知识点，答案要写出推理或计算过程。只输出合法 json。格式：{\"summary\":\"一句状态\",\"questions\":[{\"level\":\"理解\",\"prompt\":\"题目\",\"answer\":\"具体答案\"},{\"level\":\"应用\",\"prompt\":\"题目\",\"answer\":\"具体答案\"},{\"level\":\"挑战\",\"prompt\":\"题目\",\"answer\":\"具体答案\"}]}。",
    "知识点：" + input.topic + "\n上游材料：" + upstreamContext(input.upstream),
  );
  const data = asRecord(response.data);
  const questions = normalizeQuestions(data.questions);
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: asString(data.summary, "已生成 3 道具体分层练习"),
    questions,
    execution: execution(config, response.durationMs, response.usage),
  };
}

function searchExcerpt(answer: string, sourceId: string) {
  const marker = "[" + sourceId + "]";
  const line = answer.split(/\n+/).map((item) => item.trim()).find((item) => item.includes(marker) && item.length > marker.length + 8);
  if (line) return trimText(cleanMarkdown(line), 260);
  const paragraph = answer.split(/\n\s*\n/).find((item) => item.includes(marker));
  return paragraph ? trimText(cleanMarkdown(paragraph), 260) : undefined;
}

async function runSearch(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const startedAt = Date.now();
  const endpoint = normalizeBaseUrl(config.baseUrl) + "/anthropic/v1/messages";
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": config.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 1800,
      thinking: { type: "disabled" },
      system: "你是少儿学习资料检索 Agent。必须实际调用 web_search。优先政府、大学、科研机构、科普机构和权威教材来源。最终用中文给出 3-5 条具体事实或数据，解释它们如何支持知识点；每条事实句末用 [1][2] 标注来源编号。最后输出‘来源对应’列表，编号必须与搜索结果出现顺序一致，并写网页标题和 URL。不要写空泛的检索建议。",
      messages: [{
        role: "user",
        content: "检索知识点：“" + input.topic + "”。已有上游材料：" + upstreamContext(input.upstream),
      }],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 4 }],
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(apiError(response.status, payload));
  const record = asRecord(payload);
  const blocks = Array.isArray(record.content) ? record.content.map(asRecord) : [];
  const answer = blocks.filter((block) => block.type === "text").map((block) => asString(block.text)).filter(Boolean).join("\n");
  const resultItems = blocks.flatMap((block) => block.type === "web_search_tool_result" && Array.isArray(block.content) ? block.content.map(asRecord) : [])
    .filter((item) => item.type === "web_search_result");
  const uniqueResults = Array.from(new Map(resultItems.map((item) => [asString(item.url), item])).values()).filter((item) => asString(item.url));
  if (!answer || !uniqueResults.length) throw new Error("真实检索没有返回可引用的网页来源");
  const sourceSectionIndex = answer.search(/(?:^|\n)[#*\s-]*来源对应/);
  const answerBody = (sourceSectionIndex >= 0 ? answer.slice(0, sourceSectionIndex) : answer).trim();
  const referencedIds = new Set(Array.from(answerBody.matchAll(/\[(\d+)\]/g)).map((match) => match[1]));
  const indexedResults = uniqueResults.map((item, index) => ({ item, id: String(index + 1) }));
  const selectedResults = (referencedIds.size ? indexedResults.filter((candidate) => referencedIds.has(candidate.id)) : indexedResults).slice(0, 6);
  const sources: SourceReference[] = selectedResults.map(({ item, id }) => {
    const url = asString(item.url);
    let provider = "网页来源";
    try { provider = new URL(url).hostname.replace(/^www\./, ""); } catch { /* keep fallback */ }
    return {
      id,
      title: asString(item.title, provider + " 的检索结果"),
      url,
      provider,
      excerpt: searchExcerpt(answerBody, id),
      pageAge: asString(item.page_age) || undefined,
    };
  });
  const bullets = answerBody.split("\n").map((line) => line.trim()).filter((line) => /^\d+[.、]\s*/.test(line)).map((line) => cleanMarkdown(line.replace(/^\d+[.、]\s*/, ""))).slice(0, 5);
  const usageRecord = asRecord(record.usage);
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: "已真实联网检索 " + sources.length + " 个来源并整理证据",
    body: cleanMarkdown(answerBody),
    bullets,
    keywords: [input.topic, "真实检索", "来源证据"],
    sources,
    toolEvents: [{ name: "web.search", status: "complete", message: "DeepSeek Web Search 返回 " + sources.length + " 个可打开来源" }],
    execution: execution(config, Date.now() - startedAt, {
      inputTokens: typeof usageRecord.input_tokens === "number" ? usageRecord.input_tokens : undefined,
      outputTokens: typeof usageRecord.output_tokens === "number" ? usageRecord.output_tokens : undefined,
    }, "web-search"),
  };
}

async function runCustom(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const spec = input.node.customSpec;
  if (!spec?.prompt.trim()) throw new Error("自定义功能节点缺少提示词");
  const response = await callJsonAgent(
    config,
    "你是用户在 KID VIBE 里自定义的新功能 Agent。必须严格按照用户给出的功能说明和提示词工作，并结合上游 Agent 结果。语言面向 9-14 岁孩子，清楚、具体、可执行。只输出合法 json：{\"summary\":\"一句完成状态\",\"body\":\"主要结果正文\",\"keywords\":[\"关键词\"],\"bullets\":[\"要点\"],\"questions\":[{\"level\":\"理解\",\"prompt\":\"问题\",\"answer\":\"答案\"}]}。questions 可选；如果用户要求出题，就返回 2-3 道题。不要解释 JSON 格式，不要输出 markdown 代码块。",
    "知识点：" + input.topic
      + "\n自定义节点名称：" + input.node.title
      + "\n一句话说明：" + (spec.description || input.node.subtitle)
      + "\n用户定义的功能提示词：\n" + spec.prompt
      + "\n期望输出：" + (spec.outputHint || "返回摘要、正文和 3-5 条要点")
      + (spec.tools.length ? "\n工具/能力标签：" + spec.tools.join("、") : "")
      + "\n上游材料：" + upstreamContext(input.upstream),
    1800,
  );
  const data = asRecord(response.data);
  const body = asString(data.body, asString(data.output, asString(data.result)));
  const bullets = asStringArray(data.bullets ?? data.points ?? data.steps, 8);
  const questions = normalizeOptionalQuestions(data.questions);
  if (!body && !bullets.length && !questions.length) throw new Error("自定义功能节点没有返回可展示内容");
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: asString(data.summary, "已完成自定义功能节点"),
    body: body || undefined,
    keywords: asStringArray(data.keywords, 8),
    bullets,
    questions: questions.length ? questions : undefined,
    toolEvents: [
      { name: "custom.agent", status: "complete", message: "DeepSeek 按用户自定义提示词执行" },
      ...spec.tools.slice(0, 4).map((tool) => ({ name: tool, status: "simulated" as const, message: "作为自定义能力标签传入模型" })),
    ],
    execution: execution(config, response.durationMs, response.usage),
  };
}

async function runGraph(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const response = await callRelativeGraphAgent(
    config,
    "你是少儿可扩展知识图谱整理 Agent。审阅上游结果，为整张图生成最清楚的初始一圈：当前中心、2-4 个相对上游概念和 2-4 个相对下游概念。后续点击会在同一画布增量扩图，旧节点不能被替换。上下游只是相对箭头方向，不是概念的固定类型；禁止把节点永久标成基础、应用、结果等角色。relation 要具体说明两个概念如何相连。只输出合法 json：{\"summary\":\"一句状态\",\"graph\":{\"center\":\"当前概念\",\"title\":\"知识图谱标题\",\"description\":\"2-3句中心概念简介\",\"keyPoints\":[\"关键点\"],\"upstream\":[{\"label\":\"上游概念\",\"relation\":\"上游如何指向中心\"}],\"downstream\":[{\"label\":\"下游概念\",\"relation\":\"中心如何指向下游\"}]}}。",
    "知识点：" + input.topic + "\n上游材料（需要审阅而不是照抄）：" + upstreamContext(input.upstream),
    input.topic,
    1400,
  );
  const data = response.data;
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: asString(data.summary, "已生成知识图谱"),
    graph: response.graph,
    toolEvents: [{ name: "graph.compose", status: "complete", message: "DeepSeek 整理当前中心的一层上下游概念" }],
    execution: execution(config, response.durationMs, response.usage),
  };
}

async function runSynthesis(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  const response = await callJsonAgent(
    config,
    "你是知识图谱汇总 Agent。基于上游真实结果，为最终知识图谱整理准确摘要，不要虚构上游没有的来源。只输出合法 json：{\"summary\":\"一句完成状态\",\"body\":\"4-7句整合说明\",\"bullets\":[\"每个上游 Agent 的具体收获\"]}。",
    "知识点：" + input.topic + "\n上游结果：" + upstreamContext(input.upstream),
    1800,
  );
  const data = asRecord(response.data);
  const sources = Array.from(new Map(input.upstream.flatMap((result) => result.sources ?? []).map((source) => [source.url, source])).values());
  return {
    nodeId: input.node.id,
    kind: input.node.kind,
    agentTitle: input.node.title,
    summary: asString(data.summary, "知识图谱已由真实 Agent 汇总"),
    body: asString(data.body, "已汇总“" + input.topic + "”的上游学习结果。"),
    bullets: asStringArray(data.bullets, 10),
    graph: input.upstream.find((result) => result.kind === "graph")?.graph ?? input.upstream.find((result) => result.graph)?.graph,
    questions: input.upstream.find((result) => result.questions)?.questions,
    sources,
    toolEvents: [{ name: "result.merge", status: "complete", message: "DeepSeek 将 " + input.upstream.length + " 个上游结果汇入知识图谱" }],
    execution: execution(config, response.durationMs, response.usage),
  };
}

export async function runRealAgent(config: AgentRuntimeConfig, input: AgentRunInput): Promise<AgentResult> {
  if (!config.apiKey.trim()) throw new Error("DeepSeek API Key 未配置");
  if (input.node.kind === "definition") return runDefinition(config, input);
  if (input.node.kind === "context") return runContext(config, input);
  if (input.node.kind === "quiz") return runQuiz(config, input);
  if (input.node.kind === "graph") return runGraph(config, input);
  if (input.node.kind === "search") return runSearch(config, input);
  if (input.node.kind === "custom") return runCustom(config, input);
  if (input.node.kind === "synthesis") return runSynthesis(config, input);
  throw new Error("不支持的 Agent 类型：" + input.node.kind);
}

function validCustomSpec(value: unknown) {
  const spec = asRecord(value);
  const title = trimText(asString(spec.title), 80);
  const prompt = trimText(asString(spec.prompt), 2200);
  if (!title || !prompt) return undefined;
  return {
    icon: trimText(asString(spec.icon, "能"), 2),
    title,
    subtitle: trimText(asString(spec.subtitle, "自定义功能"), 80),
    description: trimText(asString(spec.description, title), 320),
    prompt,
    outputHint: trimText(asString(spec.outputHint, "返回摘要、正文和要点"), 420),
    tools: asStringArray(spec.tools, 6).map((tool) => trimText(tool, 32)),
    tone: trimText(asString(spec.tone, "custom"), 24),
  };
}

function validNode(value: unknown): WorkflowNode | null {
  const node = asRecord(value);
  const kind = asString(node.kind);
  if (!AGENT_KINDS.has(kind)) return null;
  const id = asString(node.id);
  if (!id) return null;
  const customSpec = kind === "custom" ? validCustomSpec(node.customSpec) : undefined;
  if (kind === "custom" && !customSpec) return null;
  return {
    id,
    kind: kind as WorkflowNode["kind"],
    title: trimText(asString(node.title, kind + " Agent"), 120),
    subtitle: trimText(asString(node.subtitle), 200),
    x: 0,
    y: 0,
    status: "idle",
    customSpec,
  };
}

export async function handleAgentRunRequest(request: Request, config: AgentRuntimeConfig) {
  try {
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return Response.json({ error: "请求必须使用 application/json" }, { status: 415 });
    }
    const body = asRecord(await request.json());
    const node = validNode(body.node);
    const topic = trimText(asString(body.topic), 500);
    const upstream = Array.isArray(body.upstream) ? body.upstream.slice(0, 20) as AgentResult[] : [];
    if (!node || !topic) return Response.json({ error: "缺少有效的 node 或 topic" }, { status: 400 });
    const result = await runRealAgent(config, { node, topic, upstream });
    return Response.json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "真实 Agent 执行失败";
    return Response.json({ error: message }, { status: 502 });
  }
}
