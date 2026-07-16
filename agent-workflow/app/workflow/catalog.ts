import type { AgentDefinition, WorkflowEdge, WorkflowNode } from "./types";

export const AGENT_CATALOG: AgentDefinition[] = [
  {
    kind: "definition",
    icon: "定",
    title: "定义讲解 Agent",
    subtitle: "把概念说清楚",
    description: "提炼核心定义、关键词和一句话理解。",
    tone: "orange",
    service: "deepseek.definition.v1",
    tools: [],
  },
  {
    kind: "context",
    icon: "脉",
    title: "知识脉络 Agent",
    subtitle: "找到前因后果",
    description: "梳理前置概念、相邻概念和后续方向。",
    tone: "blue",
    service: "deepseek.context.v1",
    tools: ["relation.extract"],
  },
  {
    kind: "quiz",
    icon: "题",
    title: "练习生成 Agent",
    subtitle: "检查是否学会",
    description: "生成理解、应用和挑战三个层级的练习。",
    tone: "green",
    service: "deepseek.quiz.v1",
    tools: [],
  },
  {
    kind: "graph",
    icon: "图",
    title: "图谱工具 Agent",
    subtitle: "转成图结构",
    description: "把上游知识关系转换成可视化图谱。",
    tone: "purple",
    service: "graph.compose.v1",
    tools: ["graph.compose"],
  },
  {
    kind: "search",
    icon: "搜",
    title: "资料检索 Agent",
    subtitle: "补充可信来源",
    description: "调用 DeepSeek 原生 Web Search，返回具体事实、网页标题和链接。",
    tone: "cyan",
    service: "deepseek.web-search.v1",
    tools: ["web.search"],
  },
  {
    kind: "synthesis",
    icon: "图",
    title: "知识图谱汇总 Agent",
    subtitle: "汇合成最终知识图",
    description: "把多个 Agent 结果整理成最终可交互知识图谱。",
    tone: "dark",
    service: "deepseek.synthesis.v1",
    tools: ["result.merge"],
    hidden: true,
  },
];

export const INITIAL_NODES: WorkflowNode[] = [
  { id: "input-1", kind: "input", title: "新知识点", subtitle: "等待输入", x: 70, y: 260, status: "idle", locked: true },
  { id: "synthesis-1", kind: "synthesis", title: "知识图谱", subtitle: "所有路线在这里汇总成图", x: 760, y: 260, status: "idle", locked: true },
];

export const INITIAL_EDGES: WorkflowEdge[] = [];

export const RECOMMENDED_WORKFLOW_NODES: WorkflowNode[] = [
  { id: "input-1", kind: "input", title: "新知识点", subtitle: "等待输入", x: 70, y: 410, status: "idle", locked: true },
  { id: "definition-default", kind: "definition", title: "定义讲解", subtitle: "先把核心概念说清楚", x: 320, y: 160, status: "idle" },
  { id: "search-default", kind: "search", title: "资料检索", subtitle: "寻找可信事实与来源", x: 320, y: 560, status: "idle" },
  { id: "context-default", kind: "context", title: "知识脉络", subtitle: "汇合定义与证据", x: 610, y: 360, status: "idle" },
  { id: "graph-default", kind: "graph", title: "知识图谱", subtitle: "把关系转成有向图", x: 880, y: 180, status: "idle" },
  { id: "quiz-default", kind: "quiz", title: "分层练习", subtitle: "用题目检查理解", x: 880, y: 540, status: "idle" },
  { id: "synthesis-1", kind: "synthesis", title: "知识图谱", subtitle: "所有路线在这里汇总成图", x: 1160, y: 360, status: "idle", locked: true },
];

export const RECOMMENDED_WORKFLOW_EDGES: WorkflowEdge[] = [
  { id: "default-input-definition", source: "input-1", target: "definition-default" },
  { id: "default-input-search", source: "input-1", target: "search-default" },
  { id: "default-definition-context", source: "definition-default", target: "context-default" },
  { id: "default-search-context", source: "search-default", target: "context-default" },
  { id: "default-context-graph", source: "context-default", target: "graph-default" },
  { id: "default-context-quiz", source: "context-default", target: "quiz-default" },
  { id: "default-definition-pack", source: "definition-default", target: "synthesis-1" },
  { id: "default-search-pack", source: "search-default", target: "synthesis-1" },
  { id: "default-graph-pack", source: "graph-default", target: "synthesis-1" },
  { id: "default-quiz-pack", source: "quiz-default", target: "synthesis-1" },
];

export function cloneInitialNodes() {
  return INITIAL_NODES.map((node) => ({ ...node }));
}

export function cloneInitialEdges() {
  return INITIAL_EDGES.map((edge) => ({ ...edge }));
}

export function cloneRecommendedWorkflow() {
  return {
    nodes: RECOMMENDED_WORKFLOW_NODES.map((node) => ({ ...node })),
    edges: RECOMMENDED_WORKFLOW_EDGES.map((edge) => ({ ...edge })),
  };
}

export function definitionFor(kind: AgentDefinition["kind"]) {
  return AGENT_CATALOG.find((agent) => agent.kind === kind);
}
