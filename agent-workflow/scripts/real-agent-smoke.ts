import assert from "node:assert/strict";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:3300";

async function run(topic: string, kind: string, title: string, upstream: unknown[] = []) {
  const response = await fetch(baseUrl + "/api/agent/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      topic,
      node: { id: kind + "-smoke", kind, title, subtitle: "", x: 0, y: 0, status: "idle" },
      upstream,
    }),
  });
  const payload = await response.json() as { result?: Record<string, unknown>; error?: string };
  assert.equal(response.status, 200, payload.error ?? kind + " failed");
  assert.ok(payload.result);
  return payload.result;
}

const healthResponse = await fetch(baseUrl + "/api/agent/health");
const health = await healthResponse.json() as { ready?: boolean; model?: string; search?: string };
assert.equal(healthResponse.status, 200);
assert.equal(health.ready, true);
assert.equal(health.model, "deepseek-v4-flash");
assert.equal(health.search, "DeepSeek Web Search");

const definition = await run("海陆风", "definition", "定义讲解");
assert.equal((definition.execution as { provider?: string })?.provider, "DeepSeek API");
assert.equal((definition.execution as { mode?: string })?.mode, "model");
assert.ok(String(definition.body ?? "").length > 80);

const search = await run("海陆风", "search", "资料检索");
const searchSources = search.sources as Array<{ url: string; excerpt?: string }>;
assert.equal((search.execution as { mode?: string })?.mode, "web-search");
assert.ok(searchSources.length >= 2);
assert.ok(searchSources.every((source) => /^https?:\/\//.test(source.url)));
assert.ok(searchSources.some((source) => Boolean(source.excerpt)));
assert.doesNotMatch(String(search.summary), /未访问互联网|检索计划/);

const synthesis = await run("海陆风", "synthesis", "知识图谱", [definition, search]);
assert.equal((synthesis.execution as { provider?: string })?.provider, "DeepSeek API");
assert.equal((synthesis.sources as unknown[])?.length, searchSources.length);
assert.ok(String(synthesis.body ?? "").length > 60);

type GraphResult = {
  upstream?: Array<{ label?: string; relation?: string }>;
  downstream?: Array<{ label?: string; relation?: string }>;
};

const buoyancy = await run("浮力", "context", "知识脉络");
const buoyancyGraph = buoyancy.graph as GraphResult;
assert.ok((buoyancyGraph.upstream?.length ?? 0) >= 2);
assert.ok((buoyancyGraph.downstream?.length ?? 0) >= 2);
assert.match(buoyancyGraph.upstream?.map((item) => item.label).join(" ") ?? "", /密度|压强|阿基米德/);
assert.ok(buoyancyGraph.upstream?.every((item) => Boolean(item.relation)));

const waterCycle = await run("水循环", "context", "知识脉络");
const waterCycleGraph = waterCycle.graph as GraphResult;
assert.ok((waterCycleGraph.upstream?.length ?? 0) >= 2);
assert.ok((waterCycleGraph.downstream?.length ?? 0) >= 2);
assert.notDeepEqual(
  buoyancyGraph.upstream?.map((item) => item.label),
  waterCycleGraph.upstream?.map((item) => item.label),
  "不同中心不能复制同一套相对关系",
);

const expandResponse = await fetch(baseUrl + "/api/knowledge/expand", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ rootTopic: "浮力", concept: "潜水艇", parentConcept: "浮力", direction: "downstream" }),
});
const expanded = await expandResponse.json() as { expansion?: { concept?: string; questions?: unknown[]; upstream?: unknown[]; downstream?: unknown[] }; error?: string };
assert.equal(expandResponse.status, 200, expanded.error ?? "knowledge expansion failed");
assert.equal(expanded.expansion?.concept, "潜水艇");
assert.ok((expanded.expansion?.upstream?.length ?? 0) >= 2);
assert.ok((expanded.expansion?.downstream?.length ?? 0) >= 2);
assert.ok((expanded.expansion?.questions?.length ?? 0) >= 2);

console.log(JSON.stringify({
  ok: true,
  model: health.model,
  definitionCharacters: String(definition.body).length,
  searchSources: searchSources.length,
  synthesisCharacters: String(synthesis.body).length,
  buoyancyTree: { upstream: buoyancyGraph.upstream?.length, downstream: buoyancyGraph.downstream?.length },
  waterCycleTree: { upstream: waterCycleGraph.upstream?.length, downstream: waterCycleGraph.downstream?.length },
  expandedConcept: expanded.expansion?.concept,
}));
