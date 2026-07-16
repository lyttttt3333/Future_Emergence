import assert from "node:assert/strict";
import test from "node:test";
import { addKnowledgeLink, findEquivalentKnowledgeNode, isKnowledgeDag, reconcileKnowledgeExpansion, reduceKnowledgeLinks, sameKnowledgeConcept, type KnowledgeLink } from "../app/workflow/knowledge-network";
import type { KnowledgeNodeExpansion } from "../app/workflow/types";

const link = (id: string, source: string, target: string): KnowledgeLink => ({ id, source, target, relation: source + " 指向 " + target });

test("knowledge graph removes transitive shortcut links", () => {
  const reduced = reduceKnowledgeLinks([
    link("archimedes-buoyancy", "archimedes", "buoyancy"),
    link("buoyancy-submarine", "buoyancy", "submarine"),
    link("archimedes-submarine", "archimedes", "submarine"),
  ]);
  assert.deepEqual(reduced.map((edge) => edge.id), ["archimedes-buoyancy", "buoyancy-submarine"]);
});

test("new links cannot rewrite or remove an older locked edge", () => {
  let edges = [link("archimedes-submarine", "archimedes", "submarine")];
  edges = addKnowledgeLink(edges, link("archimedes-buoyancy", "archimedes", "buoyancy"));
  edges = addKnowledgeLink(edges, link("buoyancy-submarine", "buoyancy", "submarine"));
  assert.deepEqual(edges.map((edge) => edge.id), ["archimedes-submarine", "archimedes-buoyancy"]);
});

test("duplicate model output cannot overwrite a locked relation", () => {
  const edges = [{ ...link("fluid-buoyancy", "fluid", "buoyancy"), relation: "流体产生的压强差形成浮力" }];
  const next = addKnowledgeLink(edges, { ...link("new-fluid-buoyancy", "fluid", "buoyancy"), relation: "模型改写后的关系" });
  assert.deepEqual(next, edges);
  assert.equal(next[0].relation, "流体产生的压强差形成浮力");
});

test("knowledge graph rejects links that create a cycle", () => {
  const edges = [
    link("archimedes-buoyancy", "archimedes", "buoyancy"),
    link("buoyancy-submarine", "buoyancy", "submarine"),
  ];
  const next = addKnowledgeLink(edges, link("submarine-archimedes", "submarine", "archimedes"));
  assert.deepEqual(next, edges);
  assert.equal(isKnowledgeDag(next), true);
});

test("synonymous concepts reuse an existing knowledge node", () => {
  const nodes = [
    { id: "submarine", label: "潜艇" },
    { id: "pressure", label: "压强" },
  ];
  assert.equal(sameKnowledgeConcept("潜水艇", "潜艇"), true);
  assert.equal(sameKnowledgeConcept("潜水", "潜艇"), true);
  assert.equal(sameKnowledgeConcept("流体压强", "压强"), true);
  assert.equal(findEquivalentKnowledgeNode(nodes, "潜水艇")?.id, "submarine");
  assert.equal(findEquivalentKnowledgeNode(nodes, "液体压强")?.id, "pressure");
});

test("knowledge expansion restores locked incident edges and canonical labels", () => {
  const nodes = [
    { id: "fluid", label: "流体" },
    { id: "buoyancy", label: "浮力" },
    { id: "pressure", label: "压强" },
  ];
  const lockedEdges = [{ id: "fluid-buoyancy", source: "fluid", target: "buoyancy", relation: "流体内部的压强差形成浮力" }];
  const expansion: KnowledgeNodeExpansion = {
    concept: "流体概念",
    summary: "流体包括液体和气体。",
    keyPoints: ["能够流动", "各方向传递压强"],
    questions: [
      { level: "理解", prompt: "什么是流体？", answer: "能够流动的物质。" },
      { level: "应用", prompt: "举一个例子。", answer: "水。" },
    ],
    upstream: [
      { label: "流体压强", relation: "模型生成的新关系" },
      { label: "浮力", relation: "模型错误地把旧下游放到了上游" },
    ],
    downstream: [{ label: "潜水艇", relation: "流体知识用于解释潜艇运动" }],
  };
  const reconciled = reconcileKnowledgeExpansion(expansion, nodes[0], nodes, lockedEdges);
  assert.equal(reconciled.concept, "流体");
  assert.equal(reconciled.upstream.find((item) => item.label === "压强")?.relation, "模型生成的新关系");
  assert.equal(reconciled.upstream.some((item) => item.label === "浮力"), false);
  assert.deepEqual(reconciled.downstream[0], { label: "浮力", relation: "流体内部的压强差形成浮力" });
});
