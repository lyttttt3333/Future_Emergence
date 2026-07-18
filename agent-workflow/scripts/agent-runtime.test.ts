import assert from "node:assert/strict";
import test from "node:test";
import { handleAgentRunRequest, handleKnowledgeExpandRequest, runRealAgent, type AgentRuntimeConfig } from "../worker/agent-runtime";
import type { WorkflowNode } from "../app/workflow/types";

const config: AgentRuntimeConfig = {
  apiKey: "test-secret",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-v4-flash",
};

function node(kind: WorkflowNode["kind"]): WorkflowNode {
  return { id: kind + "-test", kind, title: kind + " Agent", subtitle: "", x: 0, y: 0, status: "idle" };
}

test("definition agent calls DeepSeek JSON API and exposes execution proof", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-secret");
    return Response.json({
      choices: [{ message: { content: JSON.stringify({
        summary: "已完成具体定义",
        body: "海陆风由海洋与陆地热力性质差异形成，白天吹海风，夜间吹陆风。",
        keywords: ["比热容", "气压差"],
        bullets: ["陆地升温更快", "近地面空气由高压流向低压"],
      }) } }],
      usage: { prompt_tokens: 101, completion_tokens: 88 },
    });
  };
  try {
    const result = await runRealAgent(config, { node: node("definition"), topic: "海陆风", upstream: [] });
    assert.equal(requestedUrl, "https://api.deepseek.com/chat/completions");
    assert.equal(result.execution?.provider, "DeepSeek API");
    assert.equal(result.execution?.model, "deepseek-v4-flash");
    assert.equal(result.execution?.inputTokens, 101);
    assert.match(result.body ?? "", /白天吹海风/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("custom function agent sends the user-defined prompt and returns structured output", async () => {
  const originalFetch = globalThis.fetch;
  let requestPrompt = "";
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
    requestPrompt = request.messages.map((message) => message.content).join("\n");
    return Response.json({
      choices: [{ message: { content: JSON.stringify({
        summary: "已完成错因分析",
        body: "浮力最常见的错误是把浮力方向、排开液体体积和物体重力混在一起。",
        keywords: ["浮力", "错因", "排开体积"],
        bullets: ["先画受力方向", "再判断排开液体体积", "最后比较浮力和重力"],
      }) } }],
      usage: { prompt_tokens: 260, completion_tokens: 110 },
    });
  };
  try {
    const customNode: WorkflowNode = {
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
        description: "分析这个知识点的常见错误。",
        prompt: "根据上游内容找出 3 个常见错因，并给出避免犯错的方法。",
        outputHint: "返回错因、原因和避免方法。",
        tools: ["misconception.find"],
        tone: "custom",
      },
    };
    const result = await runRealAgent(config, {
      node: customNode,
      topic: "浮力",
      upstream: [{
        nodeId: "definition-1",
        kind: "definition",
        agentTitle: "定义讲解",
        summary: "已解释浮力由上下压强差形成",
        body: "浮力是液体或气体对物体产生的合力。",
      }],
    });

    assert.match(requestPrompt, /用户在 KID VIBE 里自定义的新功能 Agent/);
    assert.match(requestPrompt, /找出 3 个常见错因/);
    assert.match(requestPrompt, /已解释浮力由上下压强差形成/);
    assert.equal(result.kind, "custom");
    assert.equal(result.execution?.inputTokens, 260);
    assert.equal(result.toolEvents?.[0]?.name, "custom.agent");
    assert.equal(result.toolEvents?.[1]?.status, "simulated");
    assert.match(result.body ?? "", /浮力最常见的错误/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("context agent returns one layer of topic-specific relative concepts", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    choices: [{ message: { content: JSON.stringify({
      summary: "已梳理浮力的形成、受力结果与工程应用",
      graph: {
        center: "浮力",
        title: "浮力如何产生并改变物体运动",
        description: "上下游只表示相对于浮力这个中心的箭头方向。",
        keyPoints: ["方向随中心改变", "关系必须具体"],
        upstream: [
          { label: "流体压强", relation: "上下表面的压强差形成浮力" },
          { label: "阿基米德原理", relation: "给出浮力大小的计算关系" },
        ],
        downstream: [
          { label: "潜水艇", relation: "利用浮力变化控制沉浮" },
          { label: "轮船", relation: "利用排水获得承载浮力" },
        ],
        layout: "layered",
        nodes: [
          { id: "density", label: "流体密度", role: "foundation", description: "同体积流体的质量。", level: 0, group: "形成条件" },
          { id: "depth", label: "浸入深度", role: "foundation", description: "物体上下表面所处深度不同。", level: 0, group: "形成条件" },
          { id: "pressure", label: "上下压强差", role: "mechanism", description: "下表面压强通常大于上表面。", level: 1, group: "形成机制" },
          { id: "buoyancy", label: "浮力", role: "concept", description: "流体对物体产生的合力。", level: 2, group: "核心受力" },
          { id: "weight", label: "重力", role: "concept", description: "地球对物体的引力。", level: 2, group: "核心受力" },
          { id: "motion", label: "上浮或下沉", role: "outcome", description: "合力方向决定运动趋势。", level: 3, group: "结果" },
          { id: "ship", label: "船舶设计", role: "application", description: "通过增大排水体积获得足够浮力。", level: 4, group: "应用" },
          { id: "submarine", label: "潜艇沉浮", role: "application", description: "调节压载舱改变平均密度。", level: 4, group: "应用" },
        ],
        edges: [
          { source: "density", target: "pressure", label: "决定压强梯度", relation: "causes" },
          { source: "depth", target: "pressure", label: "形成上下差异", relation: "causes" },
          { source: "pressure", target: "buoyancy", label: "合成为向上作用力", relation: "explains" },
          { source: "buoyancy", target: "motion", label: "与重力比较决定", relation: "influences" },
          { source: "weight", target: "motion", label: "与浮力比较决定", relation: "influences" },
          { source: "buoyancy", target: "ship", label: "用于承载设计", relation: "applies_to" },
          { source: "density", target: "submarine", label: "用于调节平均密度", relation: "applies_to" },
          { source: "buoyancy", target: "submarine", label: "控制沉浮状态", relation: "applies_to" },
        ],
      },
      bullets: ["密度和深度先影响压强差", "受力比较决定运动状态"],
    }) } }],
    usage: { prompt_tokens: 420, completion_tokens: 560 },
  });
  try {
    const result = await runRealAgent(config, { node: node("context"), topic: "浮力", upstream: [] });
    assert.deepEqual(result.graph?.upstream?.map((item) => item.label), ["流体压强", "阿基米德原理"]);
    assert.deepEqual(result.graph?.downstream?.map((item) => item.label), ["潜水艇", "轮船"]);
    assert.equal(result.graph?.nodes, undefined, "相对知识树不应保留复杂拓扑节点");
    assert.match(result.graph?.upstream?.[0]?.relation ?? "", /形成浮力/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("graph agent keeps upstream and downstream relative to the current center", async () => {
  const originalFetch = globalThis.fetch;
  let requestPrompt = "";
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
    requestPrompt = request.messages.map((message) => message.content).join("\n");
    return Response.json({
      choices: [{ message: { content: JSON.stringify({
        summary: "已选择循环结构展示水循环",
        graph: {
          center: "水循环",
          title: "水在地球系统中的循环路径",
          description: "上下游只表示相对于水循环这个中心的箭头方向。",
          keyPoints: ["中心可切换", "关系会重新生成"],
          upstream: [
            { label: "物态变化", relation: "解释水如何在不同形态间转化" },
            { label: "太阳辐射", relation: "为蒸发过程提供能量" },
          ],
          downstream: [
            { label: "降水分布", relation: "水循环影响不同地区的降水" },
            { label: "河流补给", relation: "水循环为河流补充水量" },
          ],
          layout: "cycle",
          nodes: [
            { id: "ocean", label: "海洋水体", role: "foundation", description: "主要水体储库。", level: 0, group: "储库" },
            { id: "evaporation", label: "蒸发", role: "mechanism", description: "液态水进入大气。", level: 1, group: "相变" },
            { id: "vapor", label: "水汽输送", role: "mechanism", description: "风输送水汽。", level: 2, group: "大气" },
            { id: "condensation", label: "凝结成云", role: "mechanism", description: "水汽冷却凝结。", level: 3, group: "相变" },
            { id: "rain", label: "降水", role: "outcome", description: "水回到地表。", level: 4, group: "大气" },
            { id: "runoff", label: "地表径流", role: "mechanism", description: "水沿地表汇集。", level: 5, group: "陆地" },
            { id: "groundwater", label: "地下水", role: "concept", description: "下渗形成地下储水。", level: 5, group: "陆地" },
          ],
          edges: [
            { source: "ocean", target: "evaporation", label: "受热发生", relation: "causes" },
            { source: "evaporation", target: "vapor", label: "补充大气水汽", relation: "causes" },
            { source: "vapor", target: "condensation", label: "冷却后形成", relation: "causes" },
            { source: "condensation", target: "rain", label: "水滴增大产生", relation: "causes" },
            { source: "rain", target: "runoff", label: "在地表汇流", relation: "causes" },
            { source: "rain", target: "groundwater", label: "下渗补给", relation: "causes" },
            { source: "runoff", target: "ocean", label: "最终汇入", relation: "causes" },
            { source: "groundwater", target: "ocean", label: "缓慢补给", relation: "influences" },
          ],
        },
      }) } }],
      usage: { prompt_tokens: 510, completion_tokens: 630 },
    });
  };
  try {
    const result = await runRealAgent(config, { node: node("graph"), topic: "水循环", upstream: [] });
    assert.match(requestPrompt, /上下游只是相对箭头方向/);
    assert.match(requestPrompt, /禁止把节点永久标成基础、应用、结果/);
    assert.equal(result.execution?.mode, "model");
    assert.equal(result.execution?.provider, "DeepSeek API");
    assert.deepEqual(result.graph?.upstream?.map((item) => item.label), ["物态变化", "太阳辐射"]);
    assert.deepEqual(result.graph?.downstream?.map((item) => item.label), ["降水分布", "河流补给"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("knowledge expansion treats upstream and downstream as relative directions", async () => {
  const originalFetch = globalThis.fetch;
  let requestPrompt = "";
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
    requestPrompt = request.messages.map((message) => message.content).join("\n");
    return Response.json({
      choices: [{ message: { content: JSON.stringify({
        concept: "潜水艇",
        summary: "潜水艇能在水下航行，并通过改变自身状态控制上浮和下潜。",
        keyPoints: ["压载舱调节水量", "平均密度改变沉浮状态"],
        questions: [
          { level: "理解", prompt: "潜水艇如何改变自身平均密度？", answer: "通过压载舱吸水或排水改变总质量。" },
          { level: "应用", prompt: "潜水艇准备上浮时应该怎样调节？", answer: "排出部分压载水，使浮力相对大于重力。" },
        ],
        upstream: [
          { label: "平均密度", relation: "平均密度影响潜水艇的沉浮趋势" },
          { label: "浮力", relation: "浮力与重力的比较影响运动" },
        ],
        downstream: [
          { label: "压载舱控制", relation: "潜水艇用压载舱执行沉浮调节" },
          { label: "水下航行", relation: "稳定沉浮后才能控制航行深度" },
        ],
      }) } }],
      usage: { prompt_tokens: 220, completion_tokens: 180 },
    });
  };
  try {
    const response = await handleKnowledgeExpandRequest(new Request("http://localhost/api/knowledge/expand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        rootTopic: "浮力",
        concept: "潜水艇",
        parentConcept: "浮力",
        direction: "downstream",
        existingConcepts: ["浮力", "潜艇", "压强"],
        existingRelations: [{ source: "浮力", target: "潜艇", relation: "浮力变化影响潜艇沉浮" }],
      }),
    }), config);
    const payload = await response.json() as { expansion?: { concept?: string; questions?: unknown[]; upstream?: unknown[]; downstream?: unknown[] } };
    assert.equal(response.status, 200);
    assert.equal(payload.expansion?.concept, "潜水艇");
    assert.equal(payload.expansion?.upstream?.length, 2);
    assert.equal(payload.expansion?.downstream?.length, 2);
    assert.equal(payload.expansion?.questions?.length, 2);
    assert.match(requestPrompt, /不是永久的基础、机制、结果或应用类别/);
    assert.match(requestPrompt, /当前展开：潜水艇/);
    assert.match(requestPrompt, /现有锁定概念.*浮力、潜艇、压强/);
    assert.match(requestPrompt, /浮力 → 潜艇：浮力变化影响潜艇沉浮/);
    assert.match(requestPrompt, /不要用旧邻居占用新概念名额/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("knowledge expansion retries once when the model omits required graph fields", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let retryPrompt = "";
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
    retryPrompt = request.messages.map((message) => message.content).join("\n");
    const content = calls === 1 ? {
      concept: "潜水艇",
      summary: "潜水艇能在水下航行。",
      keyPoints: ["压载舱调节"],
      upstream: [{ label: "浮力", relation: "浮力影响沉浮" }],
      downstream: [],
    } : {
      concept: "潜水艇",
      summary: "潜水艇通过压载舱改变平均密度，从而控制上浮、下潜和悬浮。",
      keyPoints: ["压载舱调节水量", "平均密度决定沉浮趋势"],
      questions: [
        { level: "理解", prompt: "压载舱怎样帮助下潜？", answer: "吸入海水增加总质量。" },
        { level: "应用", prompt: "准备上浮时应怎样做？", answer: "排出压载水降低平均密度。" },
      ],
      upstream: [
        { label: "浮力", relation: "浮力与重力共同决定运动" },
        { label: "平均密度", relation: "平均密度影响沉浮趋势" },
      ],
      downstream: [
        { label: "压载舱", relation: "压载舱执行水量调节" },
        { label: "水下航行", relation: "稳定沉浮后控制航行深度" },
      ],
    };
    return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
  };
  try {
    const response = await handleKnowledgeExpandRequest(new Request("http://localhost/api/knowledge/expand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rootTopic: "浮力", concept: "潜水艇", parentConcept: "浮力", direction: "downstream" }),
    }), config);
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
    assert.match(retryPrompt, /上一轮结构不完整/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("search agent returns real source cards and supporting excerpts", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.deepseek.com/anthropic/v1/messages");
    assert.equal(new Headers(init?.headers).get("x-api-key"), "test-secret");
    return Response.json({
      content: [
        {
          type: "web_search_tool_result",
          content: [
            { type: "web_search_result", title: "中国气象局：沿海地区的海陆风", url: "https://www.cma.gov.cn/example", page_age: "2026-06-01" },
            { type: "web_search_result", title: "科普中国：海陆风", url: "https://www.kepuchina.cn/example" },
          ],
        },
        {
          type: "text",
          text: "1. 白天陆地升温更快，近地面风由海洋吹向陆地。[1]\n\n2. 夜间风向反转，形成陆风。[2]\n\n### 来源对应：\n[1] 中国气象局 https://www.cma.gov.cn/example",
        },
      ],
      usage: { input_tokens: 300, output_tokens: 120 },
    });
  };
  try {
    const result = await runRealAgent(config, { node: node("search"), topic: "海陆风", upstream: [] });
    assert.equal(result.execution?.mode, "web-search");
    assert.equal(result.sources?.length, 2);
    assert.equal(result.sources?.[0]?.provider, "cma.gov.cn");
    assert.match(result.sources?.[0]?.excerpt ?? "", /陆地升温更快/);
    assert.equal(result.toolEvents?.[0]?.status, "complete");
    assert.doesNotMatch(result.summary, /未访问互联网/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("agent endpoint rejects malformed requests before calling a model", async () => {
  const response = await handleAgentRunRequest(new Request("http://localhost/api/agent/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ topic: "" }),
  }), config);
  assert.equal(response.status, 400);
  assert.match(JSON.stringify(await response.json()), /node.*topic/);
});
