import assert from "node:assert/strict";
import test from "node:test";
import { createLocalAgentService } from "../app/workflow/agent-service";
import { cloneInitialEdges, cloneInitialNodes, cloneRecommendedWorkflow } from "../app/workflow/catalog";
import { buildExecutionPlan, reachableNodeIds, topologicalOrder, validateNewEdge } from "../app/workflow/engine";
import type { AgentResult, WorkflowEdge, WorkflowNode } from "../app/workflow/types";

function completeWorkflow() {
  const nodes: WorkflowNode[] = [
    ...cloneInitialNodes(),
    { id: "definition-1", kind: "definition", title: "定义讲解", subtitle: "核心概念", x: 300, y: 80, status: "idle" },
    { id: "context-1", kind: "context", title: "知识脉络", subtitle: "前因后果", x: 300, y: 240, status: "idle" },
    { id: "quiz-1", kind: "quiz", title: "课后练习", subtitle: "分层练习", x: 300, y: 400, status: "idle" },
    { id: "graph-1", kind: "graph", title: "图谱转换", subtitle: "关系成图", x: 540, y: 240, status: "idle" },
  ];
  const edges: WorkflowEdge[] = [
    { id: "input-definition", source: "input-1", target: "definition-1" },
    { id: "input-context", source: "input-1", target: "context-1" },
    { id: "input-quiz", source: "input-1", target: "quiz-1" },
    { id: "context-graph", source: "context-1", target: "graph-1" },
    { id: "definition-pack", source: "definition-1", target: "synthesis-1" },
    { id: "graph-pack", source: "graph-1", target: "synthesis-1" },
    { id: "quiz-pack", source: "quiz-1", target: "synthesis-1" },
  ];
  return { nodes, edges };
}

test("default workspace is intentionally blank between its fixed endpoints", () => {
  const nodes = cloneInitialNodes();
  const edges = cloneInitialEdges();
  const plan = buildExecutionPlan(nodes, edges);

  assert.equal(nodes.length, 2);
  assert.equal(edges.length, 0);
  assert.equal(plan.ok, false);
  assert.match(plan.error ?? "", /知识图谱/);
});

test("recommended workflow is complete without changing the blank default", () => {
  const recommended = cloneRecommendedWorkflow();
  const plan = buildExecutionPlan(recommended.nodes, recommended.edges);

  assert.equal(recommended.nodes.length, 7);
  assert.equal(recommended.edges.length, 10);
  assert.equal(plan.ok, true);
  assert.equal(plan.skipped, 0);
  assert.deepEqual(
    new Set(recommended.nodes.map((node) => node.kind)),
    new Set(["input", "definition", "search", "context", "graph", "quiz", "synthesis"]),
  );
});

test("a complete workflow is a valid acyclic execution plan", () => {
  const { nodes, edges } = completeWorkflow();
  const plan = buildExecutionPlan(nodes, edges);

  assert.equal(plan.ok, true);
  assert.equal(plan.skipped, 0);
  assert.equal(plan.order[0]?.kind, "input");
  assert.equal(plan.order.at(-1)?.kind, "synthesis");
  assert.equal(new Set(plan.order.map((node) => node.id)).size, nodes.length);
});

test("custom function nodes can be connected into an executable workflow", () => {
  const nodes: WorkflowNode[] = [
    ...cloneInitialNodes(),
    {
      id: "custom-1",
      kind: "custom",
      title: "错因分析",
      subtitle: "找出容易错在哪里",
      x: 320,
      y: 260,
      status: "idle",
      customSpec: {
        icon: "能",
        title: "错因分析",
        subtitle: "找出容易错在哪里",
        description: "分析这个知识点的常见错误。",
        prompt: "根据上游内容找出 3 个常见错因，并给出避免犯错的方法。",
        outputHint: "返回错因、原因和避免方法。",
        tools: ["misconception.find"],
        tone: "custom",
      },
    },
  ];
  const edges: WorkflowEdge[] = [
    { id: "input-custom", source: "input-1", target: "custom-1" },
    { id: "custom-output", source: "custom-1", target: "synthesis-1" },
  ];
  const plan = buildExecutionPlan(nodes, edges);

  assert.equal(plan.ok, true);
  assert.equal(plan.skipped, 0);
  assert.deepEqual(plan.order.map((node) => node.kind), ["input", "custom", "synthesis"]);
});

test("disconnected nodes are skipped instead of executed", () => {
  const { nodes, edges } = completeWorkflow();
  nodes.push({ id: "search-disconnected", kind: "search", title: "检索", subtitle: "未连接", x: 0, y: 0, status: "idle" });
  const plan = buildExecutionPlan(nodes, edges);

  assert.equal(plan.ok, true);
  assert.equal(plan.skipped, 1);
  assert.equal(plan.order.some((node) => node.id === "search-disconnected"), false);
  assert.equal(reachableNodeIds(nodes, edges).has("search-disconnected"), false);
});

test("edge validator rejects self, duplicate, invalid direction, and cycle", () => {
  const { nodes, edges } = completeWorkflow();

  assert.equal(validateNewEdge(nodes, edges, "context-1", "context-1", "self").ok, false);
  assert.equal(validateNewEdge(nodes, edges, "input-1", "definition-1", "duplicate").ok, false);
  assert.equal(validateNewEdge(nodes, edges, "synthesis-1", "context-1", "output-source").ok, false);
  assert.equal(validateNewEdge(nodes, edges, "context-1", "input-1", "input-target").ok, false);
  const cycle = validateNewEdge(nodes, edges, "graph-1", "context-1", "cycle");
  assert.equal(cycle.ok, false);
  assert.match(cycle.message ?? "", /循环/);
});

test("execution plan reports a route that never reaches the knowledge graph", () => {
  const { nodes, edges } = completeWorkflow();
  edges.splice(edges.findIndex((edge) => edge.id === "quiz-pack"), 1);
  const plan = buildExecutionPlan(nodes, edges);
  assert.equal(plan.ok, false);
  assert.match(plan.error ?? "", /课后练习.*汇总到知识图谱/);
});

test("execution plan requires at least one agent between input and knowledge graph", () => {
  const nodes = cloneInitialNodes();
  const edges: WorkflowEdge[] = [{ id: "direct", source: "input-1", target: "synthesis-1" }];
  const plan = buildExecutionPlan(nodes, edges);
  assert.equal(plan.ok, false);
  assert.match(plan.error ?? "", /至少一个 Agent/);
});

test("topological order detects a manually corrupted cycle", () => {
  const { nodes, edges } = completeWorkflow();
  edges.push({ id: "bad-cycle", source: "graph-1", target: "context-1" });
  assert.equal(topologicalOrder(nodes, edges), null);
});

const topicExpectations = {
  光合作用: { body: "二氧化碳", keyword: "叶绿体", related: "呼吸作用", question: "黑暗" },
  勾股定理: { body: "直角三角形", keyword: "斜边", related: "距离公式", question: "3 和 4" },
  海陆风: { body: "气压差", keyword: "比热容", related: "昼夜变化", question: "白天" },
};

for (const topic of Object.keys(topicExpectations) as Array<keyof typeof topicExpectations>) {
  test(topic + " runs through definition, context, quiz, graph and synthesis", async () => {
    const service = createLocalAgentService({ minDelay: 0, maxDelay: 0 });
    const { nodes } = completeWorkflow();
    const byKind = (kind: WorkflowNode["kind"]) => {
      const node = nodes.find((candidate) => candidate.kind === kind);
      assert.ok(node);
      return node;
    };

    const definition = await service.run({ node: byKind("definition"), topic, upstream: [] });
    const context = await service.run({ node: byKind("context"), topic, upstream: [] });
    const quiz = await service.run({ node: byKind("quiz"), topic, upstream: [] });
    const graph = await service.run({ node: byKind("graph"), topic, upstream: [context] });
    const upstream: AgentResult[] = [definition, graph, quiz];
    const synthesis = await service.run({ node: byKind("synthesis"), topic, upstream });

    assert.ok(definition.body?.includes(topic));
    assert.ok(definition.body?.includes(topicExpectations[topic].body));
    assert.ok((definition.keywords?.length ?? 0) >= 5);
    assert.ok(definition.keywords?.includes(topicExpectations[topic].keyword));
    assert.equal(context.graph?.center, topic);
    assert.ok(context.graph?.related.includes(topicExpectations[topic].related));
    assert.equal(graph.graph?.center, topic);
    assert.equal(quiz.questions?.length, 3);
    assert.ok(quiz.questions?.some((question) => question.prompt.includes(topicExpectations[topic].question)));
    assert.equal(new Set(quiz.questions?.map((question) => question.level)).size, 3);
    assert.equal(synthesis.kind, "synthesis");
    assert.equal(synthesis.graph?.center, topic);
    assert.equal(synthesis.questions?.length, 3);
    assert.equal(synthesis.bullets?.length, 3);
    assert.equal(synthesis.toolEvents?.[0]?.status, "complete");
  });
}

test("unknown topics use a complete local fallback", async () => {
  const service = createLocalAgentService({ minDelay: 0, maxDelay: 0 });
  const node = completeWorkflow().nodes.find((candidate) => candidate.kind === "definition");
  assert.ok(node);
  const result = await service.run({ node, topic: "量子纠缠", upstream: [] });
  assert.ok(result.body?.includes("量子纠缠"));
  assert.equal(result.keywords?.[0], "量子纠缠");
});

test("local test double keeps search explicitly simulated", async () => {
  const service = createLocalAgentService({ minDelay: 0, maxDelay: 0 });
  const node: WorkflowNode = { id: "search-test", kind: "search", title: "资料检索", subtitle: "测试", x: 0, y: 0, status: "idle" };
  const result = await service.run({ node, topic: "光合作用", upstream: [] });
  assert.equal(result.toolEvents?.[0]?.name, "web.search");
  assert.equal(result.toolEvents?.[0]?.status, "simulated");
  assert.match(result.summary, /未访问互联网/);
});

test("local test double exposes custom function node output", async () => {
  const service = createLocalAgentService({ minDelay: 0, maxDelay: 0 });
  const node: WorkflowNode = {
    id: "custom-test",
    kind: "custom",
    title: "错因分析",
    subtitle: "找出容易错在哪里",
    x: 0,
    y: 0,
    status: "idle",
    customSpec: {
      icon: "能",
      title: "错因分析",
      subtitle: "找出容易错在哪里",
      description: "分析常见错误。",
      prompt: "请找出浮力学习中最容易混淆的 3 个点。",
      outputHint: "输出错因、例子和避免方法。",
      tools: ["misconception.find"],
      tone: "custom",
    },
  };
  const upstream: AgentResult[] = [{
    nodeId: "definition-1",
    kind: "definition",
    agentTitle: "定义讲解",
    summary: "已生成核心定义",
    body: "浮力是流体对物体产生的向上合力。",
  }];
  const result = await service.run({ node, topic: "浮力", upstream });

  assert.equal(result.kind, "custom");
  assert.match(result.body ?? "", /分析常见错误/);
  assert.match(result.body ?? "", /最容易混淆/);
  assert.deepEqual(result.bullets, ["定义讲解：已生成核心定义"]);
  assert.equal(result.toolEvents?.[0]?.name, "custom.agent");
  assert.equal(result.toolEvents?.[0]?.status, "simulated");
});
