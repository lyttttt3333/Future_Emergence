import type { WorkflowEdge, WorkflowNode } from "./types";

export type EdgeValidation = {
  ok: boolean;
  message?: string;
  edge?: WorkflowEdge;
};

export type ExecutionPlan = {
  ok: boolean;
  error?: string;
  order: WorkflowNode[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  skipped: number;
};

export function reachableNodeIds(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
  const reachable = new Set(nodes.filter((node) => node.kind === "input").map((node) => node.id));
  let changed = true;

  while (changed) {
    changed = false;
    for (const edge of edges) {
      if (reachable.has(edge.source) && !reachable.has(edge.target)) {
        reachable.add(edge.target);
        changed = true;
      }
    }
  }

  return reachable;
}

export function topologicalOrder(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  const queue = nodes.filter((node) => (indegree.get(node.id) ?? 0) === 0);
  const order: WorkflowNode[] = [];

  while (queue.length) {
    const node = queue.shift();
    if (!node) break;
    order.push(node);
    for (const edge of edges.filter((candidate) => candidate.source === node.id)) {
      const next = (indegree.get(edge.target) ?? 1) - 1;
      indegree.set(edge.target, next);
      if (next === 0) {
        const target = nodes.find((candidate) => candidate.id === edge.target);
        if (target) queue.push(target);
      }
    }
  }

  return order.length === nodes.length ? order : null;
}

export function validateNewEdge(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  sourceId: string,
  targetId: string,
  edgeId: string,
): EdgeValidation {
  const source = nodes.find((node) => node.id === sourceId);
  const target = nodes.find((node) => node.id === targetId);
  if (!source || !target) return { ok: false, message: "节点不存在" };
  if (sourceId === targetId) return { ok: false, message: "节点不能连接到自己" };
  if (source.kind === "synthesis") return { ok: false, message: "最终输出节点不能继续连出" };
  if (target.kind === "input") return { ok: false, message: "输入节点不能接收连线" };
  if (edges.some((edge) => edge.source === sourceId && edge.target === targetId)) {
    return { ok: false, message: "这两个节点已经连接" };
  }

  const edge = { id: edgeId, source: sourceId, target: targetId };
  if (!topologicalOrder(nodes, [...edges, edge])) {
    return { ok: false, message: "这条连线会形成循环，已阻止" };
  }
  return { ok: true, edge };
}

export function buildExecutionPlan(nodes: WorkflowNode[], edges: WorkflowEdge[]): ExecutionPlan {
  const reachable = reachableNodeIds(nodes, edges);
  const runnableNodes = nodes.filter((node) => reachable.has(node.id));
  const runnableEdges = edges.filter((edge) => reachable.has(edge.source) && reachable.has(edge.target));
  const order = topologicalOrder(runnableNodes, runnableEdges);

  if (!order) {
    return { ok: false, error: "工作流中存在循环，请删除一条反向连线", order: [], nodes: runnableNodes, edges: runnableEdges, skipped: nodes.length - runnableNodes.length };
  }
  const synthesisIds = new Set(runnableNodes.filter((node) => node.kind === "synthesis").map((node) => node.id));
  if (!synthesisIds.size) {
    return { ok: false, error: "请把至少一条路线连接到“知识图谱”", order, nodes: runnableNodes, edges: runnableEdges, skipped: nodes.length - runnableNodes.length };
  }

  const agentNodes = runnableNodes.filter((node) => node.kind !== "input" && node.kind !== "synthesis");
  if (!agentNodes.length) {
    return { ok: false, error: "请先在知识输入和知识图谱之间加入至少一个 Agent", order, nodes: runnableNodes, edges: runnableEdges, skipped: nodes.length - runnableNodes.length };
  }

  const reachesLearningPack = new Set(synthesisIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of runnableEdges) {
      if (reachesLearningPack.has(edge.target) && !reachesLearningPack.has(edge.source)) {
        reachesLearningPack.add(edge.source);
        changed = true;
      }
    }
  }

  const unfinishedRoutes = agentNodes.filter((node) => !reachesLearningPack.has(node.id));
  if (unfinishedRoutes.length) {
    const titles = unfinishedRoutes.slice(0, 3).map((node) => "“" + node.title + "”").join("、");
    return {
      ok: false,
      error: titles + " 还没有汇总到知识图谱，请补上连线",
      order,
      nodes: runnableNodes,
      edges: runnableEdges,
      skipped: nodes.length - runnableNodes.length,
    };
  }

  return { ok: true, order, nodes: runnableNodes, edges: runnableEdges, skipped: nodes.length - runnableNodes.length };
}
