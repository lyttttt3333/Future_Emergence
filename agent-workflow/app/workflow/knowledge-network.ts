import type { KnowledgeNodeExpansion, KnowledgeRelationItem } from "./types";

export type KnowledgeLink = {
  id: string;
  source: string;
  target: string;
  relation: string;
};

export type KnowledgeConceptNode = {
  id: string;
  label: string;
};

const KNOWLEDGE_SYNONYM_GROUPS = [
  ["潜艇", "潜水艇", "潜水"],
  ["压强", "流体压强", "液体压强"],
  ["船舶", "轮船", "船只"],
  ["光合作用", "光合"],
  ["重力", "地球引力"],
];

function cleanedConcept(label: string) {
  return label.trim().toLocaleLowerCase("zh-CN").replace(/[\s·•・—_()（）\[\]【】“”"'，,。.：:；;！？!?/\\-]+/g, "");
}

function synonymKey(label: string) {
  const cleaned = cleanedConcept(label);
  const group = KNOWLEDGE_SYNONYM_GROUPS.find((items) => items.some((item) => cleanedConcept(item) === cleaned));
  return group ? cleanedConcept(group[0]) : cleaned;
}

function characterSimilarity(left: string, right: string) {
  const leftChars = new Set(left);
  const rightChars = new Set(right);
  let shared = 0;
  leftChars.forEach((character) => { if (rightChars.has(character)) shared += 1; });
  return shared * 2 / (leftChars.size + rightChars.size);
}

export function sameKnowledgeConcept(left: string, right: string) {
  const leftKey = synonymKey(left);
  const rightKey = synonymKey(right);
  if (!leftKey || !rightKey) return false;
  if (leftKey === rightKey) return true;
  const shorter = leftKey.length <= rightKey.length ? leftKey : rightKey;
  const longer = shorter === leftKey ? rightKey : leftKey;
  if (shorter.length >= 2 && longer.includes(shorter) && longer.length - shorter.length <= 2) return true;
  return Math.min(leftKey.length, rightKey.length) >= 2 && characterSimilarity(leftKey, rightKey) >= .8;
}

export function findEquivalentKnowledgeNode<T extends KnowledgeConceptNode>(nodes: T[], label: string) {
  return nodes.find((node) => sameKnowledgeConcept(node.label, label));
}

function canReach(edges: KnowledgeLink[], source: string, target: string, omittedId?: string) {
  const visited = new Set([source]);
  const queue = [source];
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    for (const edge of edges) {
      if (edge.id === omittedId || edge.source !== current) continue;
      if (edge.target === target) return true;
      if (!visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return false;
}

export function reduceKnowledgeLinks(edges: KnowledgeLink[]) {
  const unique = Array.from(new Map(edges.map((edge) => [edge.source + "→" + edge.target, edge])).values());
  return unique.filter((edge) => !canReach(unique, edge.source, edge.target, edge.id));
}

export function addKnowledgeLink(edges: KnowledgeLink[], next: KnowledgeLink) {
  if (next.source === next.target) return edges;
  const duplicate = edges.find((edge) => edge.source === next.source && edge.target === next.target);
  if (duplicate) return edges;
  if (canReach(edges, next.source, next.target)) return edges;
  if (canReach(edges, next.target, next.source)) return edges;
  const candidate = [...edges, next];
  const changesLockedEdge = edges.some((edge) => canReach(candidate, edge.source, edge.target, edge.id));
  return changesLockedEdge ? edges : candidate;
}

export function isKnowledgeDag(edges: KnowledgeLink[]) {
  return !edges.some((edge) => canReach(edges, edge.target, edge.source));
}

function canonicalRelations(items: KnowledgeRelationItem[], nodes: KnowledgeConceptNode[], currentLabel: string) {
  const unique: KnowledgeRelationItem[] = [];
  for (const item of items) {
    const label = findEquivalentKnowledgeNode(nodes, item.label)?.label ?? item.label.trim();
    if (!label || sameKnowledgeConcept(label, currentLabel) || unique.some((existing) => sameKnowledgeConcept(existing.label, label))) continue;
    unique.push({ label, relation: item.relation });
  }
  return unique;
}

export function reconcileKnowledgeExpansion(
  expansion: KnowledgeNodeExpansion,
  currentNode: KnowledgeConceptNode,
  nodes: KnowledgeConceptNode[],
  lockedEdges: KnowledgeLink[],
) {
  let upstream = canonicalRelations(expansion.upstream, nodes, currentNode.label);
  let downstream = canonicalRelations(expansion.downstream, nodes, currentNode.label);
  for (const edge of lockedEdges) {
    if (edge.source !== currentNode.id && edge.target !== currentNode.id) continue;
    const neighborId = edge.source === currentNode.id ? edge.target : edge.source;
    const neighbor = nodes.find((node) => node.id === neighborId);
    if (!neighbor) continue;
    if (edge.target === currentNode.id) {
      downstream = downstream.filter((item) => !sameKnowledgeConcept(item.label, neighbor.label));
      upstream = [{ label: neighbor.label, relation: edge.relation }, ...upstream.filter((item) => !sameKnowledgeConcept(item.label, neighbor.label))];
    } else {
      upstream = upstream.filter((item) => !sameKnowledgeConcept(item.label, neighbor.label));
      downstream = [{ label: neighbor.label, relation: edge.relation }, ...downstream.filter((item) => !sameKnowledgeConcept(item.label, neighbor.label))];
    }
  }
  return { ...expansion, concept: currentNode.label, upstream, downstream };
}
