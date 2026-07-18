import type { ComponentType } from "react";

export type AgentKind =
  | "input"
  | "definition"
  | "context"
  | "quiz"
  | "graph"
  | "search"
  | "custom"
  | "synthesis";

export type NodeStatus = "idle" | "queued" | "running" | "done" | "error";

export type WorkflowNode = {
  id: string;
  kind: AgentKind;
  title: string;
  subtitle: string;
  x: number;
  y: number;
  status: NodeStatus;
  locked?: boolean;
  customSpec?: CustomAgentSpec;
};

export type WorkflowEdge = {
  id: string;
  source: string;
  target: string;
};

export type AgentDefinition = {
  kind: AgentKind;
  icon: string;
  title: string;
  subtitle: string;
  description: string;
  tone: string;
  service: string;
  tools: string[];
  hidden?: boolean;
};

export type CustomAgentSpec = {
  icon: string;
  title: string;
  subtitle: string;
  description: string;
  prompt: string;
  outputHint: string;
  tools: string[];
  tone: string;
};

export type KnowledgeGraphLayout = "layered" | "process" | "cycle" | "cluster" | "comparison";

export type KnowledgeGraphNodeRole = "foundation" | "concept" | "mechanism" | "evidence" | "application" | "misconception" | "outcome";

export type KnowledgeGraphNode = {
  id: string;
  label: string;
  role: KnowledgeGraphNodeRole;
  description: string;
  level: number;
  group?: string;
};

export type KnowledgeGraphEdge = {
  source: string;
  target: string;
  label: string;
  relation: "depends_on" | "causes" | "explains" | "applies_to" | "contrasts" | "part_of" | "influences";
};

export type KnowledgeGraph = {
  center: string;
  prerequisites: string[];
  related: string[];
  next: string[];
  upstream?: KnowledgeRelationItem[];
  downstream?: KnowledgeRelationItem[];
  title?: string;
  description?: string;
  layout?: KnowledgeGraphLayout;
  nodes?: KnowledgeGraphNode[];
  edges?: KnowledgeGraphEdge[];
};

export type KnowledgeRelationItem = {
  label: string;
  relation: string;
};

export type KnowledgeNodeExpansion = {
  concept: string;
  summary: string;
  keyPoints: string[];
  questions: PracticeQuestion[];
  upstream: KnowledgeRelationItem[];
  downstream: KnowledgeRelationItem[];
};

export type KnowledgeExpandInput = {
  rootTopic: string;
  concept: string;
  parentConcept?: string;
  direction?: "upstream" | "downstream" | "root";
  existingConcepts?: string[];
  existingRelations?: Array<{ source: string; target: string; relation: string }>;
};

export type PracticeQuestion = {
  prompt: string;
  answer: string;
  level: "理解" | "应用" | "挑战";
};

export type ToolEvent = {
  name: string;
  status: "complete" | "simulated" | "disabled";
  message: string;
};

export type SourceReference = {
  id: string;
  title: string;
  url: string;
  provider: string;
  excerpt?: string;
  pageAge?: string;
};

export type AgentExecution = {
  provider: string;
  model: string;
  mode: "model" | "web-search" | "tool" | "local";
  durationMs: number;
  inputTokens?: number;
  outputTokens?: number;
};

export type AgentResult = {
  nodeId: string;
  kind: AgentKind;
  agentTitle: string;
  summary: string;
  body?: string;
  keywords?: string[];
  bullets?: string[];
  graph?: KnowledgeGraph;
  questions?: PracticeQuestion[];
  toolEvents?: ToolEvent[];
  sources?: SourceReference[];
  execution?: AgentExecution;
};

export type AgentRunInput = {
  node: WorkflowNode;
  topic: string;
  upstream: AgentResult[];
};

export type AgentService = {
  run(input: AgentRunInput): Promise<AgentResult>;
};

export type IconComponent = ComponentType<{ className?: string }>;
