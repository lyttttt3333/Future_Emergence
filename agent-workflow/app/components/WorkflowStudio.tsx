"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AGENT_CATALOG, cloneInitialEdges, cloneInitialNodes, cloneRecommendedWorkflow, definitionFor } from "../workflow/catalog";
import { expandKnowledgeNode, realAgentService } from "../workflow/agent-service";
import { buildExecutionPlan, reachableNodeIds, validateNewEdge } from "../workflow/engine";
import { addKnowledgeLink, findEquivalentKnowledgeNode, reconcileKnowledgeExpansion, reduceKnowledgeLinks, type KnowledgeLink } from "../workflow/knowledge-network";
import type { AgentDefinition, AgentResult, CustomAgentSpec, KnowledgeGraph, KnowledgeNodeExpansion, PracticeQuestion, SourceReference, WorkflowEdge, WorkflowNode } from "../workflow/types";

const NODE_WIDTH = 220;
const NODE_HEIGHT = 134;
const CANVAS_WIDTH = 1800;
const CANVAS_HEIGHT = 1050;
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 1.6;
const STORAGE_KEY = "kid-vibe-agent-workflow-draft";
const DEFAULT_CUSTOM_OUTPUT = "输出一句摘要、3-5 条要点和一段清楚的结果，方便继续接到后面的工作流。";

type AgentDisplayDefinition = Pick<AgentDefinition, "icon" | "title" | "subtitle" | "description" | "tone" | "service" | "tools">;

function splitToolLabels(value: string) {
  return value.split(/[，,、\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 6);
}

function displayDefinitionForNode(node: WorkflowNode | null): AgentDisplayDefinition | null {
  if (!node) return null;
  const fixed = definitionFor(node.kind);
  if (fixed) return fixed;
  if (node.kind !== "custom" || !node.customSpec) return null;
  return {
    icon: node.customSpec.icon || "能",
    title: node.customSpec.title || node.title,
    subtitle: node.customSpec.subtitle || node.subtitle,
    description: node.customSpec.description || "用户自己定义的新功能节点。",
    tone: node.customSpec.tone || "custom",
    service: "custom.prompt.v1",
    tools: node.customSpec.tools,
  };
}

function displayDefinitionForResult(kind: AgentResult["kind"]): Pick<AgentDisplayDefinition, "icon" | "tone"> {
  const fixed = definitionFor(kind);
  if (fixed) return fixed;
  return kind === "custom" ? { icon: "能", tone: "custom" } : { icon: "合", tone: "dark" };
}

function nextCustomCounter(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
  const ids = [...nodes.map((node) => node.id), ...edges.map((edge) => edge.id)];
  const highest = ids.reduce((current, id) => {
    const match = id.match(/custom-(\d+)$/);
    return Math.max(current, match ? Number(match[1]) : 0);
  }, 0);
  return Math.max(1, highest + 1);
}

function edgePath(source: WorkflowNode, target: WorkflowNode) {
  const startX = source.x + NODE_WIDTH;
  const startY = source.y + NODE_HEIGHT / 2;
  const endX = target.x;
  const endY = target.y + NODE_HEIGHT / 2;
  const curve = Math.max(55, Math.abs(endX - startX) * 0.5);
  return "M " + startX + " " + startY + " C " + (startX + curve) + " " + startY + " " + (endX - curve) + " " + endY + " " + endX + " " + endY;
}

function edgeMidpoint(source: WorkflowNode, target: WorkflowNode) {
  return {
    x: (source.x + NODE_WIDTH + target.x) / 2,
    y: (source.y + target.y) / 2 + NODE_HEIGHT / 2,
  };
}

function openNodePosition(nodes: WorkflowNode[]) {
  for (let x = 310; x <= CANVAS_WIDTH - NODE_WIDTH - 80; x += 270) {
    for (let y = 90; y <= CANVAS_HEIGHT - NODE_HEIGHT - 80; y += 185) {
      const available = nodes.every((node) => (
        Math.abs(x - node.x) >= NODE_WIDTH + 18 || Math.abs(y - node.y) >= NODE_HEIGHT + 18
      ));
      if (available) return { x, y };
    }
  }
  return { x: 320 + (nodes.length % 6) * 260, y: 80 + ((nodes.length * 157) % 740) };
}

type KnowledgeNetworkNode = {
  id: string;
  label: string;
  x: number;
  y: number;
  expanded: boolean;
  root?: boolean;
  card?: KnowledgeNodeExpansion;
};

type KnowledgeNetworkEdge = KnowledgeLink;

type KnowledgeNetworkSnapshot = {
  nodes: KnowledgeNetworkNode[];
  edges: KnowledgeNetworkEdge[];
  selectedId: string;
  zoom: number;
};

const KNOWLEDGE_WORLD_WIDTH = 3600;
const KNOWLEDGE_WORLD_HEIGHT = 2600;
const KNOWLEDGE_NODE_WIDTH = 128;
const KNOWLEDGE_NODE_HEIGHT = 128;
const knowledgeNetworkCache = new Map<string, KnowledgeNetworkSnapshot>();

function initialKnowledgeNetwork(graph: KnowledgeGraph, questions: PracticeQuestion[] = []): KnowledgeNetworkSnapshot {
  const rootX = KNOWLEDGE_WORLD_WIDTH / 2;
  const rootY = KNOWLEDGE_WORLD_HEIGHT / 2;
  const upstream = graph.upstream?.slice(0, 4) || graph.prerequisites.slice(0, 4).map((label) => ({ label, relation: label + " → " + graph.center }));
  const downstream = graph.downstream?.slice(0, 4) || graph.next.slice(0, 4).map((label) => ({ label, relation: graph.center + " → " + label }));
  const rootQuestions = questions.length >= 2 ? questions : graph.related.slice(0, 2).map((point, index) => ({
    level: (index ? "应用" : "理解") as PracticeQuestion["level"],
    prompt: "请用自己的话解释：“" + point + "”。",
    answer: point,
  }));
  const rootCard: KnowledgeNodeExpansion = {
    concept: graph.center,
    summary: graph.description || "这是这张知识图的起点。点击其他节点可以继续向外扩展。",
    keyPoints: graph.related.slice(0, 4),
    questions: rootQuestions,
    upstream,
    downstream,
  };
  const root: KnowledgeNetworkNode = { id: "knowledge-root", label: graph.center, x: rootX, y: rootY, expanded: true, root: true, card: rootCard };
  const nodes: KnowledgeNetworkNode[] = [root];
  const edges: KnowledgeNetworkEdge[] = [];
  upstream.forEach((item, index) => {
    if (findEquivalentKnowledgeNode(nodes, item.label)) return;
    const id = "knowledge-up-" + index;
    const offset = (index - (upstream.length - 1) / 2) * 230;
    nodes.push({ id, label: item.label, x: rootX + offset, y: rootY - 250, expanded: false });
    edges.push({ id: id + "-root", source: id, target: root.id, relation: item.relation });
  });
  downstream.forEach((item, index) => {
    if (findEquivalentKnowledgeNode(nodes, item.label)) return;
    const id = "knowledge-down-" + index;
    const offset = (index - (downstream.length - 1) / 2) * 230;
    nodes.push({ id, label: item.label, x: rootX + offset, y: rootY + 250, expanded: false });
    edges.push({ id: "root-" + id, source: root.id, target: id, relation: item.relation });
  });
  return { nodes, edges: reduceKnowledgeLinks(edges), selectedId: root.id, zoom: .8 };
}

function knowledgeEdgePath(source: KnowledgeNetworkNode, target: KnowledgeNetworkNode) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const radius = KNOWLEDGE_NODE_WIDTH / 2;
  const startX = source.x + dx / distance * radius;
  const startY = source.y + dy / distance * radius;
  const endX = target.x - dx / distance * radius;
  const endY = target.y - dy / distance * radius;
  return "M " + startX + " " + startY + " L " + endX + " " + endY;
}

function GraphView({ graph, questions = [], sessionKey }: { graph: KnowledgeGraph; questions?: PracticeQuestion[]; sessionKey: string }) {
  const [initialSnapshot] = useState<KnowledgeNetworkSnapshot>(() => {
    const cached = typeof window !== "undefined" ? knowledgeNetworkCache.get(sessionKey) : undefined;
    return cached ? {
      nodes: cached.nodes.map((node) => ({ ...node, card: node.card ? { ...node.card } : undefined })),
      edges: cached.edges.map((edge) => ({ ...edge })),
      selectedId: cached.selectedId,
      zoom: cached.zoom,
    } : initialKnowledgeNetwork(graph, questions);
  });
  const [networkNodes, setNetworkNodes] = useState(initialSnapshot.nodes);
  const [networkEdges, setNetworkEdges] = useState(initialSnapshot.edges);
  const [selectedId, setSelectedId] = useState(initialSnapshot.selectedId);
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(null);
  const [networkZoom, setNetworkZoom] = useState(initialSnapshot.zoom);
  const [loadingId, setLoadingId] = useState("");
  const [expandError, setExpandError] = useState("");
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [cardFullscreen, setCardFullscreen] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(networkNodes);
  const edgesRef = useRef(networkEdges);
  const nodeCounterRef = useRef(networkNodes.length + 1);
  const nodeDragRef = useRef<{ id: string; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null);
  const canvasDragRef = useRef<{ startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const selectedNode = networkNodes.find((node) => node.id === selectedId) || networkNodes[0];
  const selectedRelation = networkEdges.find((edge) => edge.id === selectedRelationId) ?? null;
  const openCardNode = openCardId ? networkNodes.find((node) => node.id === openCardId) : undefined;

  useEffect(() => {
    nodesRef.current = networkNodes;
    edgesRef.current = networkEdges;
    if (typeof window !== "undefined") {
      knowledgeNetworkCache.set(sessionKey, { nodes: networkNodes, edges: networkEdges, selectedId, zoom: networkZoom });
    }
  }, [networkEdges, networkNodes, networkZoom, selectedId, sessionKey]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const root = nodesRef.current.find((node) => node.root);
    if (!viewport || !root) return;
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = root.x * initialSnapshot.zoom - viewport.clientWidth / 2;
      viewport.scrollTop = root.y * initialSnapshot.zoom - viewport.clientHeight / 2;
    });
  }, [initialSnapshot.zoom]);

  useEffect(() => {
    if (!openCardId) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenCardId(null);
      setCardFullscreen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [openCardId]);

  function updateNetworkNodes(updater: (current: KnowledgeNetworkNode[]) => KnowledgeNetworkNode[]) {
    setNetworkNodes((current) => {
      const next = updater(current);
      nodesRef.current = next;
      return next;
    });
  }

  function removeKnowledgeNode(nodeId: string) {
    const node = nodesRef.current.find((candidate) => candidate.id === nodeId);
    if (!node) return;
    if (node.root) {
      setExpandError("中心概念是这张知识图谱的起点，不能删除");
      return;
    }
    const nextNodes = nodesRef.current.filter((candidate) => candidate.id !== nodeId);
    const nextEdges = edgesRef.current.filter((edge) => edge.source !== nodeId && edge.target !== nodeId);
    nodesRef.current = nextNodes;
    edgesRef.current = nextEdges;
    setNetworkNodes(nextNodes);
    setNetworkEdges(nextEdges);
    setSelectedId((current) => current === nodeId ? (nextNodes.find((candidate) => candidate.root)?.id ?? nextNodes[0]?.id ?? "") : current);
    setSelectedRelationId(null);
    if (openCardId === nodeId) {
      setOpenCardId(null);
      setCardFullscreen(false);
    }
    setExpandError("");
  }

  function removeKnowledgeEdge(edgeId: string) {
    const nextEdges = edgesRef.current.filter((edge) => edge.id !== edgeId);
    edgesRef.current = nextEdges;
    setNetworkEdges(nextEdges);
    setSelectedRelationId(null);
    setExpandError("");
  }

  function openPosition(parent: KnowledgeNetworkNode, index: number, total: number, direction: "upstream" | "downstream", current: KnowledgeNetworkNode[]) {
    const vertical = direction === "upstream" ? -1 : 1;
    let x = parent.x + (index - (total - 1) / 2) * 215;
    let y = parent.y + vertical * 230;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const collision = current.some((node) => Math.abs(node.x - x) < KNOWLEDGE_NODE_WIDTH + 30 && Math.abs(node.y - y) < KNOWLEDGE_NODE_HEIGHT + 34);
      if (!collision) break;
      const step = Math.ceil((attempt + 1) / 2) * 80;
      x += attempt % 2 === 0 ? step : -step;
      y += vertical * 18;
    }
    return {
      x: Math.max(100, Math.min(KNOWLEDGE_WORLD_WIDTH - 100, x)),
      y: Math.max(100, Math.min(KNOWLEDGE_WORLD_HEIGHT - 100, y)),
    };
  }

  function mergeExpansion(parentId: string, expansion: KnowledgeNodeExpansion) {
    const currentNodes = nodesRef.current;
    const parent = currentNodes.find((node) => node.id === parentId);
    if (!parent) return;
    const reconciled = reconcileKnowledgeExpansion(expansion, parent, currentNodes, edgesRef.current);
    const nextNodes = currentNodes.map((node) => ({ ...node }));
    const nextEdges = [...edgesRef.current];
    const addRelation = (item: { label: string; relation: string }, direction: "upstream" | "downstream", index: number, total: number) => {
      let related = findEquivalentKnowledgeNode(nextNodes, item.label);
      const isNewNode = !related;
      if (!related) {
        const position = openPosition(parent, index, total, direction, nextNodes);
        related = { id: "knowledge-node-" + nodeCounterRef.current++, label: item.label, x: position.x, y: position.y, expanded: false };
      }
      const source = direction === "upstream" ? related.id : parentId;
      const target = direction === "upstream" ? parentId : related.id;
      const edge = { id: "knowledge-edge-" + source + "-" + target, source, target, relation: item.relation };
      const mergedEdges = addKnowledgeLink(nextEdges, edge);
      const accepted = mergedEdges.some((candidate) => candidate.source === source && candidate.target === target);
      if (!accepted) return;
      if (isNewNode) nextNodes.push(related);
      nextEdges.splice(0, nextEdges.length, ...mergedEdges);
    };
    reconciled.upstream.forEach((item, index) => addRelation(item, "upstream", index, reconciled.upstream.length));
    reconciled.downstream.forEach((item, index) => addRelation(item, "downstream", index, reconciled.downstream.length));
    const actualUpstream = nextEdges.filter((edge) => edge.target === parentId).map((edge) => ({
      label: nextNodes.find((node) => node.id === edge.source)?.label ?? "相关概念",
      relation: edge.relation,
    }));
    const actualDownstream = nextEdges.filter((edge) => edge.source === parentId).map((edge) => ({
      label: nextNodes.find((node) => node.id === edge.target)?.label ?? "相关概念",
      relation: edge.relation,
    }));
    const grew = nextNodes.length > currentNodes.length || nextEdges.length > edgesRef.current.length;
    const parentIndex = nextNodes.findIndex((node) => node.id === parentId);
    nextNodes[parentIndex] = {
      ...nextNodes[parentIndex],
      card: { ...reconciled, upstream: actualUpstream, downstream: actualDownstream },
      expanded: grew,
    };
    nodesRef.current = nextNodes;
    edgesRef.current = nextEdges;
    setNetworkNodes(nextNodes);
    setNetworkEdges(nextEdges);
  }

  async function selectAndExpand(node: KnowledgeNetworkNode) {
    setSelectedId(node.id);
    setSelectedRelationId(null);
    setExpandError("");
    if (loadingId) return;
    if (node.expanded && (node.card?.questions.length ?? 0) >= 2) {
      setOpenCardId(node.id);
      setCardFullscreen(false);
      return;
    }
    setLoadingId(node.id);
    const incident = edgesRef.current.find((edge) => edge.source === node.id || edge.target === node.id);
    const otherId = incident ? (incident.source === node.id ? incident.target : incident.source) : undefined;
    const parentConcept = nodesRef.current.find((candidate) => candidate.id === otherId)?.label;
    const direction = incident ? (incident.source === node.id ? "upstream" : "downstream") : "root";
    try {
      const existingRelations = edgesRef.current.map((edge) => ({
        source: nodesRef.current.find((candidate) => candidate.id === edge.source)?.label ?? edge.source,
        target: nodesRef.current.find((candidate) => candidate.id === edge.target)?.label ?? edge.target,
        relation: edge.relation,
      }));
      const expansion = await expandKnowledgeNode({
        rootTopic: graph.center,
        concept: node.label,
        parentConcept,
        direction,
        existingConcepts: nodesRef.current.map((candidate) => candidate.label),
        existingRelations,
      });
      mergeExpansion(node.id, expansion);
      setOpenCardId(node.id);
      setCardFullscreen(false);
    } catch (error) {
      setExpandError(error instanceof Error ? error.message : "知识节点展开失败");
    } finally {
      setLoadingId("");
    }
  }

  function startNodeDrag(event: React.PointerEvent<HTMLElement>, node: KnowledgeNetworkNode) {
    if ((event.target as HTMLElement).closest(".knowledge-node-delete")) return;
    event.stopPropagation();
    nodeDragRef.current = { id: node.id, startX: event.clientX, startY: event.clientY, x: node.x, y: node.y, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function dragKnowledgeNode(event: React.PointerEvent<HTMLElement>) {
    const drag = nodeDragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startX) / networkZoom;
    const dy = (event.clientY - drag.startY) / networkZoom;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    updateNetworkNodes((current) => current.map((node) => node.id === drag.id ? {
      ...node,
      x: Math.max(80, Math.min(KNOWLEDGE_WORLD_WIDTH - 80, drag.x + dx)),
      y: Math.max(60, Math.min(KNOWLEDGE_WORLD_HEIGHT - 60, drag.y + dy)),
    } : node));
  }

  function endNodeDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = nodeDragRef.current;
    nodeDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!drag?.moved) {
      const node = nodesRef.current.find((candidate) => candidate.id === drag?.id);
      if (node) void selectAndExpand(node);
    }
  }

  function startCanvasDrag(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest(".knowledge-network-node")) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    canvasDragRef.current = { startX: event.clientX, startY: event.clientY, scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function dragCanvas(event: React.PointerEvent<HTMLDivElement>) {
    const drag = canvasDragRef.current;
    const viewport = viewportRef.current;
    if (!drag || !viewport) return;
    viewport.scrollLeft = drag.scrollLeft - (event.clientX - drag.startX);
    viewport.scrollTop = drag.scrollTop - (event.clientY - drag.startY);
  }

  function endCanvasDrag(event: React.PointerEvent<HTMLDivElement>) {
    canvasDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function changeNetworkZoom(next: number) {
    const viewport = viewportRef.current;
    const clamped = Math.max(.45, Math.min(1.25, Math.round(next * 100) / 100));
    if (!viewport || clamped === networkZoom) return;
    const worldX = (viewport.scrollLeft + viewport.clientWidth / 2) / networkZoom;
    const worldY = (viewport.scrollTop + viewport.clientHeight / 2) / networkZoom;
    setNetworkZoom(clamped);
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = worldX * clamped - viewport.clientWidth / 2;
      viewport.scrollTop = worldY * clamped - viewport.clientHeight / 2;
    });
  }

  function centerOnRoot() {
    const viewport = viewportRef.current;
    const root = nodesRef.current.find((node) => node.root);
    if (!viewport || !root) return;
    viewport.scrollTo({ left: root.x * networkZoom - viewport.clientWidth / 2, top: root.y * networkZoom - viewport.clientHeight / 2, behavior: "smooth" });
  }

  function resetKnowledgeNetwork() {
    const fresh = initialKnowledgeNetwork(graph, questions);
    knowledgeNetworkCache.delete(sessionKey);
    nodesRef.current = fresh.nodes;
    edgesRef.current = fresh.edges;
    setNetworkNodes(fresh.nodes);
    setNetworkEdges(fresh.edges);
    setSelectedId(fresh.selectedId);
    setSelectedRelationId(null);
    setNetworkZoom(fresh.zoom);
    setExpandError("");
    setOpenCardId(null);
    setCardFullscreen(false);
    window.requestAnimationFrame(centerOnRoot);
  }

  const openCardEdges = openCardNode ? networkEdges.filter((edge) => edge.source === openCardNode.id || edge.target === openCardNode.id) : [];
  const selectedRelationSource = selectedRelation ? networkNodes.find((node) => node.id === selectedRelation.source) : undefined;
  const selectedRelationTarget = selectedRelation ? networkNodes.find((node) => node.id === selectedRelation.target) : undefined;
  return (
    <div className="knowledge-network-card" data-testid="knowledge-graph">
      <header className="knowledge-network-heading">
        <div><small>GROWING KNOWLEDGE NETWORK</small><strong>{graph.center} · 知识图谱</strong></div>
        <span>{networkNodes.length} 个节点 · {networkEdges.length} 条关系 · {networkNodes.filter((node) => node.card).length} 张知识卡</span>
      </header>
      <div className="knowledge-network-toolbar">
        <p>点击节点或关系边先选中；删除按钮会出现在画布外的工具栏里。</p>
        <div>
          <em className="knowledge-edit-badge">EDITING</em>
          {selectedRelation ? (
            <button type="button" className="knowledge-delete-action" data-testid="delete-selected-knowledge-edge" aria-label={"删除关系：" + (selectedRelationSource?.label ?? "相关概念") + "到" + (selectedRelationTarget?.label ?? "相关概念")} onClick={() => removeKnowledgeEdge(selectedRelation.id)}>× 删除选中关系</button>
          ) : selectedNode && !selectedNode.root ? (
            <button type="button" className="knowledge-delete-action" data-testid="delete-selected-knowledge-node" aria-label={"删除知识节点：" + selectedNode.label} onClick={() => removeKnowledgeNode(selectedNode.id)}>× 删除选中节点</button>
          ) : (
            <span className="knowledge-selection-hint">选中节点或边后可删除</span>
          )}
          <button type="button" data-testid="knowledge-zoom-out" onClick={() => changeNetworkZoom(networkZoom - .1)}>−</button><span data-testid="knowledge-zoom-value">{Math.round(networkZoom * 100)}%</span><button type="button" data-testid="knowledge-zoom-in" onClick={() => changeNetworkZoom(networkZoom + .1)}>＋</button><button type="button" data-testid="knowledge-center-root" onClick={centerOnRoot}>回到起点</button><button type="button" data-testid="knowledge-reset" onClick={resetKnowledgeNetwork}>重置图谱</button>
        </div>
      </div>
      <div
        className="knowledge-network-viewport"
        data-testid="knowledge-network-viewport"
        ref={viewportRef}
        onPointerDown={startCanvasDrag}
        onPointerMove={dragCanvas}
        onPointerUp={endCanvasDrag}
        onPointerCancel={endCanvasDrag}
      >
        <div className="knowledge-network-scene" style={{ width: KNOWLEDGE_WORLD_WIDTH * networkZoom, height: KNOWLEDGE_WORLD_HEIGHT * networkZoom }}>
          <div className="knowledge-network-world" style={{ width: KNOWLEDGE_WORLD_WIDTH, height: KNOWLEDGE_WORLD_HEIGHT, transform: "scale(" + networkZoom + ")" }}>
            <svg width={KNOWLEDGE_WORLD_WIDTH} height={KNOWLEDGE_WORLD_HEIGHT} aria-label={graph.center + "的可扩展知识图谱"}>
              <defs><marker id="network-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" /></marker></defs>
              {networkEdges.map((edge) => {
                const source = networkNodes.find((node) => node.id === edge.source);
                const target = networkNodes.find((node) => node.id === edge.target);
                if (!source || !target) return null;
                const midpoint = { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 };
                const selected = selectedNode && (edge.source === selectedNode.id || edge.target === selectedNode.id);
                const relationSelected = selectedRelationId === edge.id;
                const selectRelation = () => {
                  setSelectedRelationId(edge.id);
                  setSelectedId(source.id);
                };
                return (
                  <g className={"knowledge-network-edge" + (selected ? " selected" : "") + (relationSelected ? " relation-selected" : "")} data-testid="knowledge-network-edge" data-source={edge.source} data-target={edge.target} data-relation={edge.relation} key={edge.id}>
                    <path d={knowledgeEdgePath(source, target)} markerEnd="url(#network-arrow)" onClick={selectRelation} />
                    <text x={midpoint.x} y={midpoint.y - 7} textAnchor="middle" onClick={selectRelation}>{edge.relation}</text>
                  </g>
                );
              })}
            </svg>
            {networkNodes.map((node) => (
              <div
                className={"knowledge-network-node" + (node.root ? " root" : "") + (node.id === selectedId ? " selected" : "") + (node.card ? " card-ready" : "") + (node.id === loadingId ? " loading" : "")}
                data-testid="knowledge-network-node"
                data-node-id={node.id}
                key={node.id}
                style={{ left: node.x - KNOWLEDGE_NODE_WIDTH / 2, top: node.y - KNOWLEDGE_NODE_HEIGHT / 2 }}
                onPointerDown={(event) => startNodeDrag(event, node)}
                onPointerMove={dragKnowledgeNode}
                onPointerUp={endNodeDrag}
                onPointerCancel={endNodeDrag}
                onKeyDown={(event) => {
                  if (event.key === "Delete" || event.key === "Backspace") {
                    event.preventDefault();
                    removeKnowledgeNode(node.id);
                  }
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    void selectAndExpand(node);
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label={node.label + (node.card ? "，已有知识卡" : "，点击生成知识卡")}
              >
                {node.root ? <span className="knowledge-node-fixed">中心</span> : null}
                <small>{node.root ? "起点概念" : node.card ? "知识卡已生成" : "待探索节点"}</small>
                <strong>{node.id === loadingId ? "正在生成…" : node.label}</strong>
                <span>{node.card ? "点击打开" : "点击生成"}</span>
                <span className="knowledge-node-preview" data-testid="knowledge-card-hover-preview">
                  <b>{node.label}</b>
                  <em>{node.card?.summary || "点击生成这个概念的知识卡与下一层关系。"}</em>
                  {node.card?.keyPoints.slice(0, 2).map((point) => <i key={point}>{point}</i>)}
                  {networkEdges.filter((edge) => edge.source === node.id || edge.target === node.id).slice(0, 2).map((edge) => {
                    const neighborId = edge.source === node.id ? edge.target : edge.source;
                    const neighbor = networkNodes.find((candidate) => candidate.id === neighborId);
                    return <i className="knowledge-preview-relation" key={edge.id}>{neighbor?.label ?? "相关概念"} · {edge.relation}</i>;
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {loadingId ? <div className="knowledge-expand-status" data-testid="knowledge-expand-status"><i />DeepSeek 正在生成知识卡，并把新节点追加到原图…</div> : null}
      {expandError ? <div className="knowledge-expand-error" role="alert">{expandError}</div> : null}
      {openCardNode?.card ? <div className="knowledge-card-modal-backdrop" data-testid="knowledge-card-modal" role="dialog" aria-modal="true" aria-label={openCardNode.card.concept + "知识卡"} onClick={() => { setOpenCardId(null); setCardFullscreen(false); }}>
        <article className={"knowledge-card-modal" + (cardFullscreen ? " fullscreen" : "")} onClick={(event) => event.stopPropagation()}>
          <header><div><small>KNOWLEDGE CARD</small><strong>{openCardNode.card.concept}</strong><span>{openCardEdges.length} 条图谱连接</span></div><nav>{!openCardNode.root ? <button type="button" data-testid="knowledge-card-delete-node" onClick={() => removeKnowledgeNode(openCardNode.id)}>删除节点</button> : null}<button type="button" data-testid="knowledge-card-fullscreen" onClick={() => setCardFullscreen((current) => !current)}>{cardFullscreen ? "退出全屏" : "全屏查看"}</button><button type="button" data-testid="knowledge-card-close" aria-label="关闭知识卡" onClick={() => { setOpenCardId(null); setCardFullscreen(false); }}>×</button></nav></header>
          <div className="knowledge-card-modal-body">
            <section className="knowledge-card-definition"><small>CONCEPT</small><p>{openCardNode.card.summary}</p></section>
            {openCardNode.card.keyPoints.length ? <section className="knowledge-card-points"><small>KEY POINTS</small><ul>{openCardNode.card.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul></section> : null}
            {openCardEdges.length ? <section className="knowledge-card-relations"><small>GRAPH CONNECTIONS</small><ul>{openCardEdges.map((edge) => {
              const source = networkNodes.find((node) => node.id === edge.source)?.label ?? "相关概念";
              const target = networkNodes.find((node) => node.id === edge.target)?.label ?? "相关概念";
              return <li key={edge.id}><strong>{source} → {target}</strong><span>{edge.relation}</span><button type="button" data-testid={"delete-card-relation-" + edge.id} onClick={() => removeKnowledgeEdge(edge.id)}>删除关系</button></li>;
            })}</ul></section> : null}
            {openCardNode.card.questions.length ? <section className="knowledge-card-questions"><strong>试一试</strong>{openCardNode.card.questions.map((question, index) => <details key={question.prompt}><summary><span>{question.level}</span>{index + 1}. {question.prompt}</summary><p>{question.answer}</p></details>)}</section> : null}
          </div>
        </article>
      </div> : null}
    </div>
  );
}

function SourceEvidence({ sources }: { sources: SourceReference[] }) {
  return (
    <section className="source-evidence" data-testid="sources">
      <header><div><small>EVIDENCE</small><strong>引用与支持材料</strong></div><span>{sources.length} 个真实来源</span></header>
      <div className="source-list">
        {sources.map((source) => (
          <a href={source.url} key={source.id + source.url} target="_blank" rel="noreferrer">
            <b>[{source.id}]</b>
            <span><strong>{source.title}</strong><small>{source.provider}{source.pageAge ? " · " + source.pageAge : ""}</small>{source.excerpt ? <p>{source.excerpt}</p> : null}</span>
            <i>↗</i>
          </a>
        ))}
      </div>
    </section>
  );
}

function ResultDetail({ result }: { result: AgentResult }) {
  if (result.kind === "synthesis" && result.graph) {
    return <article className="result-detail result-synthesis result-graph-product" data-testid="result-synthesis"><GraphView key={result.nodeId} graph={result.graph} questions={result.questions} sessionKey={result.graph.center} /></article>;
  }
  const display = displayDefinitionForResult(result.kind);
  return (
    <article className={"result-detail result-" + result.kind} data-testid={"result-" + result.kind}>
      <header><span className={"agent-icon tiny " + display.tone}>{display.icon}</span><div><small>{result.kind.toUpperCase()} AGENT</small><h3>{result.agentTitle}</h3></div></header>
      {result.execution ? (
        <div className="execution-proof" data-testid="execution-proof">
          <span className={result.execution.mode}><i />{result.execution.mode === "web-search" ? "真实联网" : result.execution.mode === "tool" ? "确定性工具" : result.execution.mode === "local" ? "本地模拟" : "真实模型"}</span>
          <strong>{result.execution.provider}</strong>
          <code>{result.execution.model}</code>
          <small>{(result.execution.durationMs / 1000).toFixed(1)}s{result.execution.inputTokens || result.execution.outputTokens ? " · " + (result.execution.inputTokens ?? 0) + " in / " + (result.execution.outputTokens ?? 0) + " out" : ""}</small>
        </div>
      ) : null}
      <p className="result-summary">{result.summary}</p>
      {result.sources?.length ? <SourceEvidence sources={result.sources} /> : null}
      {result.body ? <p className="result-body">{result.body}</p> : null}
      {result.keywords?.length ? <div className="keyword-row">{result.keywords.map((keyword) => <span key={keyword}>{keyword}</span>)}</div> : null}
      {result.bullets?.length ? <ul className="result-bullets">{result.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul> : null}
      {result.graph ? <GraphView key={result.nodeId} graph={result.graph} questions={result.questions} sessionKey={result.graph.center} /> : null}
      {result.questions?.length ? (
        <div className="question-list" data-testid="questions">
          {result.questions.map((question, index) => (
            <details key={question.prompt}>
              <summary><span>{question.level}</span><b>{index + 1}. {question.prompt}</b></summary>
              <p>{question.answer}</p>
            </details>
          ))}
        </div>
      ) : null}
      {result.toolEvents?.length ? (
        <div className="tool-events">
          <strong>工具调用</strong>
          {result.toolEvents.map((event) => <div key={event.name}><span className={event.status} /> <b>{event.name}</b><small>{event.message}</small></div>)}
        </div>
      ) : null}
    </article>
  );
}

export default function WorkflowStudio() {
  const [nodes, setNodes] = useState<WorkflowNode[]>(cloneInitialNodes);
  const [edges, setEdges] = useState<WorkflowEdge[]>(cloneInitialEdges);
  const [topic, setTopic] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>("input-1");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.8);
  const [isCanvasExpanded, setIsCanvasExpanded] = useState(false);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);
  const [results, setResults] = useState<AgentResult[]>([]);
  const [activeResultId, setActiveResultId] = useState<string>("overview");
  const [runState, setRunState] = useState<"idle" | "running" | "done" | "error">("idle");
  const [notice, setNotice] = useState("从左侧添加 Agent，再把每条路线连接到知识图谱");
  const [serviceInfo, setServiceInfo] = useState<{ ready: boolean; provider: string; model: string; search: string } | null>(null);
  const [customDraft, setCustomDraft] = useState({ title: "", subtitle: "自定义功能", description: "", prompt: "", outputHint: DEFAULT_CUSTOM_OUTPUT, toolsText: "" });
  const dragRef = useRef<{ nodeId: string; offsetX: number; offsetY: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const idCounterRef = useRef(1);

  useEffect(() => {
    if (!isCanvasExpanded && !isPreviewExpanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeExpandedView = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsPreviewExpanded(false);
      setIsCanvasExpanded(false);
    };
    window.addEventListener("keydown", closeExpandedView);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeExpandedView);
    };
  }, [isCanvasExpanded, isPreviewExpanded]);

  useEffect(() => {
    let active = true;
    fetch("/api/agent/health")
      .then(async (response) => {
        const payload = await response.json() as { ready?: boolean; provider?: string; model?: string; search?: string };
        if (!response.ok || !payload.ready) throw new Error("Agent API is not ready");
        if (active) setServiceInfo({
          ready: true,
          provider: payload.provider || "DeepSeek API",
          model: payload.model || "deepseek-v4-flash",
          search: payload.search || "DeepSeek Web Search",
        });
      })
      .catch(() => {
        if (active) setServiceInfo({ ready: false, provider: "真实 Agent 未配置", model: "不可用", search: "不可用" });
      });
    return () => { active = false; };
  }, []);

  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedDefinition = displayDefinitionForNode(selectedNode);
  const selectedConnections = selectedNode ? edges.filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id) : [];
  const selectedEdge = edges.find((edge) => edge.id === selectedEdgeId) ?? null;
  const edgeModels = useMemo(() => edges.map((edge) => ({
    edge,
    source: nodes.find((node) => node.id === edge.source),
    target: nodes.find((node) => node.id === edge.target),
  })).filter((item) => item.source && item.target), [edges, nodes]);

  function updateNode(nodeId: string, update: Partial<WorkflowNode>) {
    setNodes((current) => current.map((node) => node.id === nodeId ? { ...node, ...update } : node));
  }

  function updateNodeTitle(nodeId: string, title: string) {
    setNodes((current) => current.map((node) => node.id === nodeId ? {
      ...node,
      title,
      customSpec: node.customSpec ? { ...node.customSpec, title } : node.customSpec,
    } : node));
  }

  function updateCustomSpec(nodeId: string, update: Partial<CustomAgentSpec>) {
    setNodes((current) => current.map((node) => {
      if (node.id !== nodeId || node.kind !== "custom" || !node.customSpec) return node;
      const customSpec = { ...node.customSpec, ...update };
      return {
        ...node,
        title: update.title ?? node.title,
        subtitle: update.subtitle ?? node.subtitle,
        customSpec,
      };
    }));
  }

  function changeZoom(nextZoom: number) {
    const viewport = canvasViewportRef.current;
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 100) / 100));
    if (!viewport || clamped === zoom) {
      setZoom(clamped);
      return;
    }
    const centerX = (viewport.scrollLeft + viewport.clientWidth / 2) / zoom;
    const centerY = (viewport.scrollTop + viewport.clientHeight / 2) / zoom;
    setZoom(clamped);
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = Math.max(0, centerX * clamped - viewport.clientWidth / 2);
      viewport.scrollTop = Math.max(0, centerY * clamped - viewport.clientHeight / 2);
    });
  }

  function fitCanvas() {
    const viewport = canvasViewportRef.current;
    if (!viewport || !nodes.length) return;
    const padding = 84;
    const minX = Math.max(0, Math.min(...nodes.map((node) => node.x)) - padding);
    const minY = Math.max(0, Math.min(...nodes.map((node) => node.y)) - padding);
    const maxX = Math.max(...nodes.map((node) => node.x + NODE_WIDTH)) + padding;
    const maxY = Math.max(...nodes.map((node) => node.y + NODE_HEIGHT)) + padding;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(1.2, (viewport.clientWidth - 32) / (maxX - minX), (viewport.clientHeight - 32) / (maxY - minY)));
    setZoom(nextZoom);
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = minX * nextZoom;
      viewport.scrollTop = minY * nextZoom;
    });
  }

  function toggleCanvasExpanded() {
    setIsCanvasExpanded((expanded) => !expanded);
    window.requestAnimationFrame(() => window.requestAnimationFrame(fitCanvas));
  }

  function addAgent(kind: WorkflowNode["kind"]) {
    const definition = definitionFor(kind);
    if (!definition) return;
    const count = nodes.filter((node) => node.kind === kind).length + 1;
    const id = kind + "-custom-" + idCounterRef.current;
    idCounterRef.current += 1;
    const position = openNodePosition(nodes);
    const next: WorkflowNode = {
      id,
      kind,
      title: definition.title.replace(" Agent", ""),
      subtitle: definition.subtitle,
      x: position.x,
      y: position.y,
      status: "idle",
    };
    setNodes((current) => [...current, next]);
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setNotice("已添加第 " + count + " 个“" + definition.title + "”，请连接输入与输出端口");
  }

  function addCustomAgent() {
    const title = customDraft.title.trim();
    const prompt = customDraft.prompt.trim();
    if (!title) {
      setNotice("请先给新功能节点起一个名字");
      return;
    }
    if (!prompt) {
      setNotice("请写清楚这个新功能节点要做什么");
      return;
    }
    const tools = splitToolLabels(customDraft.toolsText);
    const spec: CustomAgentSpec = {
      icon: "能",
      title,
      subtitle: customDraft.subtitle.trim() || "自定义功能",
      description: customDraft.description.trim() || title,
      prompt,
      outputHint: customDraft.outputHint.trim() || DEFAULT_CUSTOM_OUTPUT,
      tools,
      tone: "custom",
    };
    const id = "custom-function-custom-" + idCounterRef.current;
    idCounterRef.current += 1;
    const position = openNodePosition(nodes);
    const next: WorkflowNode = {
      id,
      kind: "custom",
      title: spec.title,
      subtitle: spec.subtitle,
      x: position.x,
      y: position.y,
      status: "idle",
      customSpec: spec,
    };
    setNodes((current) => [...current, next]);
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setCustomDraft({ title: "", subtitle: "自定义功能", description: "", prompt: "", outputHint: DEFAULT_CUSTOM_OUTPUT, toolsText: "" });
    setNotice("已增加新功能节点“" + title + "”，请把它接到你的工作流里");
  }

  function removeNode(nodeId: string) {
    const node = nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.locked) {
      setNotice("输入和最终输出节点不能删除");
      return;
    }
    setNodes((current) => current.filter((candidate) => candidate.id !== nodeId));
    setEdges((current) => current.filter((edge) => edge.source !== nodeId && edge.target !== nodeId));
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setNotice("节点及相关连线已删除");
  }

  function removeEdge(edgeId: string) {
    setEdges((current) => current.filter((edge) => edge.id !== edgeId));
    setSelectedEdgeId(null);
    setNotice("连线已删除");
  }

  function connectTo(targetId: string) {
    if (!connectingFrom) {
      setNotice("请先点击一个节点右侧的输出端口");
      return;
    }
    if (connectingFrom === targetId) {
      setConnectingFrom(null);
      setNotice("节点不能连接到自己");
      return;
    }
    const validation = validateNewEdge(nodes, edges, connectingFrom, targetId, "edge-custom-" + idCounterRef.current);
    if (!validation.ok || !validation.edge) {
      setConnectingFrom(null);
      setNotice(validation.message ?? "无法创建连线");
      return;
    }
    idCounterRef.current += 1;
    setEdges((current) => [...current, validation.edge as WorkflowEdge]);
    setConnectingFrom(null);
    setNotice("连线完成");
  }

  function beginDrag(event: React.PointerEvent<HTMLElement>, node: WorkflowNode) {
    const target = event.target as HTMLElement;
    if (target.closest("button")) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      nodeId: node.id,
      offsetX: (event.clientX - rect.left) / zoom - node.x,
      offsetY: (event.clientY - rect.top) / zoom - node.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  }

  function dragNode(event: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!drag || !rect) return;
    const x = Math.max(0, Math.min(CANVAS_WIDTH - NODE_WIDTH, (event.clientX - rect.left) / zoom - drag.offsetX));
    const y = Math.max(0, Math.min(CANVAS_HEIGHT - NODE_HEIGHT, (event.clientY - rect.top) / zoom - drag.offsetY));
    updateNode(drag.nodeId, { x: Math.round(x), y: Math.round(y) });
  }

  function endDrag(event: React.PointerEvent<HTMLElement>) {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function saveDraft() {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ topic, nodes: nodes.map((node) => ({ ...node, status: "idle" })), edges }));
    setNotice("草稿已保存在这个浏览器里");
  }

  function loadDraft() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        setNotice("这个浏览器里还没有保存过草稿");
        return;
      }
      const saved = JSON.parse(raw) as { topic?: string; nodes?: WorkflowNode[]; edges?: WorkflowEdge[] };
      if (!Array.isArray(saved.nodes) || !Array.isArray(saved.edges)) throw new Error("invalid draft");
      setNodes(saved.nodes.map((node) => ({ ...node, status: "idle" })));
      setEdges(saved.edges);
      idCounterRef.current = nextCustomCounter(saved.nodes, saved.edges);
      if (typeof saved.topic === "string") setTopic(saved.topic);
      setResults([]);
      setRunState("idle");
      setNotice("已恢复保存在本机的草稿");
    } catch {
      setNotice("草稿格式不正确，未覆盖当前工作流");
    }
  }

  function resetWorkflow() {
    setNodes(cloneInitialNodes());
    setEdges(cloneInitialEdges());
    setTopic("");
    setResults([]);
    setRunState("idle");
    setActiveResultId("overview");
    setSelectedNodeId("input-1");
    setSelectedEdgeId(null);
    setConnectingFrom(null);
    idCounterRef.current = 1;
    setZoom(0.8);
    setNotice("已清空工作流，可以重新搭建");
  }

  function applyRecommendedWorkflow() {
    if (runState === "running") {
      setNotice("Agent 正在运行，完成后再应用默认流程");
      return;
    }
    const isBlankWorkspace = nodes.length === 2 && nodes.every((node) => node.locked) && edges.length === 0;
    if (!isBlankWorkspace) {
      setNotice("当前画布已有流程；如需使用默认流程，请先点击“重置”");
      return;
    }
    const recommended = cloneRecommendedWorkflow();
    setNodes(recommended.nodes);
    setEdges(recommended.edges);
    idCounterRef.current = nextCustomCounter(recommended.nodes, recommended.edges);
    setResults([]);
    setRunState("idle");
    setActiveResultId("overview");
    setSelectedNodeId("context-default");
    setSelectedEdgeId(null);
    setConnectingFrom(null);
    setZoom(0.55);
    setNotice("已应用默认学习流程：定义、检索、脉络和练习最终汇入知识图谱");
    window.requestAnimationFrame(() => {
      if (!canvasViewportRef.current) return;
      canvasViewportRef.current.scrollLeft = 0;
      canvasViewportRef.current.scrollTop = 0;
    });
  }

  async function runWorkflow() {
    const cleanTopic = topic.trim();
    if (!serviceInfo?.ready) {
      setNotice("真实 Agent 服务尚未连接，请稍后再试");
      return;
    }
    if (!cleanTopic) {
      setNotice("请先输入一个知识点");
      return;
    }

    const plan = buildExecutionPlan(nodes, edges);
    if (!plan.ok) {
      setRunState("error");
      setNotice(plan.error ?? "工作流无法执行");
      return;
    }

    setRunState("running");
    setResults([]);
    setActiveResultId("overview");
    const reachable = new Set(plan.nodes.map((node) => node.id));
    setNodes((current) => current.map((node) => ({ ...node, status: reachable.has(node.id) ? "queued" : "idle" })));
    setNotice("工作流开始运行" + (plan.skipped ? "，将跳过 " + plan.skipped + " 个未连接节点" : ""));
    const completed: AgentResult[] = [];

    for (const node of plan.order) {
      if (node.kind === "input") {
        updateNode(node.id, { status: "done", subtitle: cleanTopic });
        continue;
      }

      updateNode(node.id, { status: "running" });
      const upstreamIds = plan.edges.filter((edge) => edge.target === node.id).map((edge) => edge.source);
      const upstream = completed.filter((result) => upstreamIds.includes(result.nodeId));
      try {
        const result = await realAgentService.run({ node, topic: cleanTopic, upstream });
        completed.push(result);
        setResults([...completed]);
        updateNode(node.id, { status: "done" });
      } catch (error) {
        updateNode(node.id, { status: "error" });
        setRunState("error");
        setNotice(node.title + " 执行失败：" + (error instanceof Error ? error.message : "未知错误"));
        return;
      }
    }

    setRunState("done");
    const finalResult = completed.find((result) => result.kind === "synthesis") ?? completed[completed.length - 1];
    setActiveResultId(finalResult?.nodeId ?? "overview");
    setNotice("运行完成：得到 " + completed.length + " 份 Agent 结果");
  }

  const activeResult = results.find((result) => result.nodeId === activeResultId) ?? null;
  const runningCount = nodes.filter((node) => node.status === "running").length;
  const connectedIds = reachableNodeIds(nodes, edges);
  const connectedCount = nodes.filter((node) => connectedIds.has(node.id) && node.kind !== "input" && node.kind !== "synthesis").length;

  return (
    <main className="app-shell" data-testid="workflow-studio">
      <header className="topbar">
        <div className="brand">
          <span className="brand-cube"><i /><i /><i /></span>
          <span><strong>KID VIBE</strong><small>AGENT WORKFLOW LAB</small></span>
        </div>
        <div className="project-title"><i className={runState === "running" ? "pulse" : ""} /> {topic || "未命名知识点"} · 知识图谱工作流</div>
        <div className="top-actions"><button className="ghost-button template" data-testid="apply-default-workflow" disabled={runState === "running"} onClick={applyRecommendedWorkflow}>✦ 默认流程</button><button className="ghost-button" data-testid="load-draft" onClick={loadDraft}>恢复</button><button className="ghost-button" data-testid="reset-workflow" onClick={resetWorkflow}>重置</button><button className="ghost-button primary" data-testid="save-draft" onClick={saveDraft}>保存草稿</button></div>
      </header>

      <section className="workspace">
        <aside className="agent-library">
          <div className="panel-heading">
            <span>01</span><div><small>AGENT BLOCKS</small><h2>选择智能积木</h2></div>
          </div>
          <p className="panel-intro">点击添加能力节点，再用节点两侧的端口连接自己的工作流。</p>
          <div className="agent-list">
            {AGENT_CATALOG.filter((agent) => !agent.hidden).map((agent) => (
              <button type="button" className="agent-card" key={agent.kind} data-testid={"add-" + agent.kind} onClick={() => addAgent(agent.kind)} aria-label={"添加" + agent.title}>
                <span className={"agent-icon " + agent.tone}>{agent.icon}</span>
                <span><strong>{agent.title}</strong><small>{agent.subtitle}</small></span><b>＋</b>
              </button>
            ))}
          </div>

          <form className="custom-agent-builder" onSubmit={(event) => { event.preventDefault(); addCustomAgent(); }}>
            <div className="custom-builder-head"><span>＋</span><div><strong>增加新功能节点</strong><small>像搭积木一样设计一个自己的 Agent</small></div></div>
            <label>功能名称<input data-testid="custom-agent-title" aria-label="自定义功能名称" value={customDraft.title} onChange={(event) => setCustomDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="例如：错因分析 Agent" /></label>
            <label>一句话说明<input data-testid="custom-agent-subtitle" aria-label="自定义功能一句话说明" value={customDraft.subtitle} onChange={(event) => setCustomDraft((draft) => ({ ...draft, subtitle: event.target.value }))} placeholder="例如：帮我找出容易错在哪里" /></label>
            <label>功能说明<textarea data-testid="custom-agent-description" aria-label="自定义功能说明" value={customDraft.description} onChange={(event) => setCustomDraft((draft) => ({ ...draft, description: event.target.value }))} placeholder="写下你想让这个节点负责什么，它会怎样处理前面节点的结果。" /></label>
            <label>具体提示词<textarea data-testid="custom-agent-prompt" aria-label="自定义功能提示词" value={customDraft.prompt} onChange={(event) => setCustomDraft((draft) => ({ ...draft, prompt: event.target.value }))} placeholder="例如：根据前面节点的内容，帮我分析这个知识点最容易混淆的地方，并给出避免犯错的方法。" /></label>
            <label>期望输出<textarea data-testid="custom-agent-output" aria-label="自定义功能期望输出" value={customDraft.outputHint} onChange={(event) => setCustomDraft((draft) => ({ ...draft, outputHint: event.target.value }))} /></label>
            <label>工具标签<input data-testid="custom-agent-tools" aria-label="自定义功能工具标签" value={customDraft.toolsText} onChange={(event) => setCustomDraft((draft) => ({ ...draft, toolsText: event.target.value }))} placeholder="可选，如 rubrics.check, misconception.find" /></label>
            <button type="submit" data-testid="add-custom-agent">增加新功能节点</button>
          </form>

          <div className="inspector">
            <div className="inspector-label"><span>NODE INSPECTOR</span><b>{selectedNode ? "已选择" : "未选择"}</b></div>
            {selectedNode ? (
              <>
                <div className="inspector-title"><span className={"agent-icon tiny " + (selectedDefinition?.tone ?? "dark")}>{selectedDefinition?.icon ?? "•"}</span><div><strong>{selectedNode.title}</strong><small>{selectedNode.id}</small></div></div>
                <p>{selectedDefinition?.description ?? "工作流固定节点"}</p>
                <label>节点名称<input data-testid="node-title-input" aria-label="节点名称" value={selectedNode.title} onChange={(event) => updateNodeTitle(selectedNode.id, event.target.value)} /></label>
                <div className="service-line"><span>API 服务</span><code>{selectedDefinition?.service ?? "workflow.input"}</code></div>
                <div className="tool-chips">{selectedDefinition?.tools.length ? selectedDefinition.tools.map((tool) => <span key={tool}>{tool}</span>) : <span className="muted">不使用工具</span>}</div>
                {selectedNode.kind === "custom" && selectedNode.customSpec ? (
                  <div className="custom-node-editor">
                    <label>功能说明<textarea data-testid="selected-custom-description" value={selectedNode.customSpec.description} onChange={(event) => updateCustomSpec(selectedNode.id, { description: event.target.value })} /></label>
                    <label>具体提示词<textarea data-testid="selected-custom-prompt" value={selectedNode.customSpec.prompt} onChange={(event) => updateCustomSpec(selectedNode.id, { prompt: event.target.value })} /></label>
                    <label>期望输出<textarea data-testid="selected-custom-output" value={selectedNode.customSpec.outputHint} onChange={(event) => updateCustomSpec(selectedNode.id, { outputHint: event.target.value })} /></label>
                    <label>工具标签<input data-testid="selected-custom-tools" value={selectedNode.customSpec.tools.join("，")} onChange={(event) => updateCustomSpec(selectedNode.id, { tools: splitToolLabels(event.target.value) })} /></label>
                  </div>
                ) : null}
                <div className="connection-list">
                  <strong>节点连接</strong>
                  {selectedConnections.length ? selectedConnections.map((edge) => {
                    const source = nodes.find((node) => node.id === edge.source);
                    const target = nodes.find((node) => node.id === edge.target);
                    return (
                      <div key={edge.id}>
                        <span>{source?.title ?? "?"} → {target?.title ?? "?"}</span>
                        <button data-testid={"delete-edge-item-" + edge.id} aria-label={"删除" + (source?.title ?? "") + "到" + (target?.title ?? "") + "的连线"} onClick={() => removeEdge(edge.id)}>×</button>
                      </div>
                    );
                  }) : <small>还没有连接</small>}
                </div>
                <button className="delete-node" data-testid="delete-node" disabled={selectedNode.locked} onClick={() => removeNode(selectedNode.id)}>删除这个节点</button>
              </>
            ) : <p>点击画布中的节点查看服务与工具配置。</p>}
          </div>
        </aside>

        <section className={"flow-stage" + (isCanvasExpanded ? " expanded" : "")}>
          <div className="stage-toolbar">
            <div><span className="status-dot" /> 工作流画布 <small>{nodes.length} 个节点 · {edges.length} 条连接</small></div>
            <div className="stage-actions">
              <span className="edit-mode-badge">编辑中 · 图上可删</span>
              {selectedEdge ? <button className="remove-edge" data-testid="delete-edge" onClick={() => removeEdge(selectedEdge.id)}>删除选中连线</button> : null}
              {selectedNode && !selectedNode.locked ? <button className="remove-edge" data-testid="delete-selected-node" onClick={() => removeNode(selectedNode.id)}>删除选中节点</button> : null}
              <button className="stage-tool" data-testid="fit-canvas" onClick={fitCanvas}>适应内容</button>
              <button className="stage-tool" data-testid="toggle-canvas" aria-pressed={isCanvasExpanded} onClick={toggleCanvasExpanded}>{isCanvasExpanded ? "返回工作台" : "展开画布"}</button>
              <div className="zoom-tools">
                <button data-testid="zoom-out" aria-label="缩小画布" onClick={() => changeZoom(zoom - .1)}>−</button>
                <span data-testid="zoom-value">{Math.round(zoom * 100)}%</span>
                <button data-testid="zoom-in" aria-label="放大画布" onClick={() => changeZoom(zoom + .1)}>＋</button>
              </div>
            </div>
          </div>
          <div className="canvas-viewport" data-testid="canvas-viewport" ref={canvasViewportRef}>
            <div className="canvas-surface" style={{ width: CANVAS_WIDTH * zoom, height: CANVAS_HEIGHT * zoom }}>
              <div className="canvas-scene" data-testid="canvas-scene" ref={canvasRef} style={{ transform: "scale(" + zoom + ")" }}>
              <svg className="edge-layer" viewBox={"0 0 " + CANVAS_WIDTH + " " + CANVAS_HEIGHT} aria-label="工作流连线">
                {edgeModels.map(({ edge, source, target }) => {
                  if (!source || !target) return null;
                  const midpoint = edgeMidpoint(source, target);
                  const selectEdge = () => { setSelectedEdgeId(edge.id); setSelectedNodeId(null); };
                  const deleteEdge = (event: React.MouseEvent<SVGGElement>) => {
                    event.stopPropagation();
                    removeEdge(edge.id);
                  };
                  return (
                    <g key={edge.id} className={"edge-group" + (selectedEdgeId === edge.id ? " selected" : "")}>
                      <path data-testid={"edge-" + edge.id} d={edgePath(source, target)} onClick={selectEdge} />
                      <circle data-testid={"edge-handle-" + edge.id} className="edge-handle" cx={midpoint.x} cy={midpoint.y} r="6" onClick={selectEdge} />
                      <g
                        className="edge-delete"
                        data-testid={"delete-edge-on-canvas-" + edge.id}
                        transform={"translate(" + (midpoint.x + 27) + " " + (midpoint.y - 23) + ")"}
                        role="button"
                        tabIndex={0}
                        aria-label={"删除连线：" + source.title + "到" + target.title}
                        onClick={deleteEdge}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " " || event.key === "Delete" || event.key === "Backspace") {
                            event.preventDefault();
                            event.stopPropagation();
                            removeEdge(edge.id);
                          }
                        }}
                      >
                        <circle r="12" />
                        <text textAnchor="middle" y="4">×</text>
                      </g>
                    </g>
                  );
                })}
              </svg>
              {nodes.map((node) => {
                const definition = displayDefinitionForNode(node);
                const isSelected = node.id === selectedNodeId;
                return (
                  <article
                    className={"flow-node " + (definition?.tone ?? "dark") + (isSelected ? " selected" : "") + (node.locked ? " locked" : "") + (" status-" + node.status)}
                    key={node.id}
                    data-testid={"node-" + node.id}
                    data-node-kind={node.kind}
                    style={{ left: node.x, top: node.y }}
                    onPointerDown={(event) => beginDrag(event, node)}
                    onPointerMove={dragNode}
                    onPointerUp={endDrag}
                    onClick={() => { setSelectedNodeId(node.id); setSelectedEdgeId(null); }}
                    onKeyDown={(event) => {
                      if (event.key === "Delete" || event.key === "Backspace") {
                        event.preventDefault();
                        removeNode(node.id);
                      }
                      if (event.key === "Enter") {
                        setSelectedNodeId(node.id);
                        setSelectedEdgeId(null);
                      }
                    }}
                    tabIndex={0}
                    role="group"
                    aria-label={node.title + "节点，状态" + node.status}
                  >
                    {node.kind !== "input" ? <button className="port in" data-testid={"port-in-" + node.id} aria-label={"连接到" + node.title} onClick={(event) => { event.stopPropagation(); connectTo(node.id); }} /> : null}
                    {node.locked ? <span className="node-lock-badge">固定</span> : <button type="button" className="node-delete" data-testid={"delete-node-on-canvas-" + node.id} aria-label={"删除节点：" + node.title} title="删除节点" onClick={(event) => { event.stopPropagation(); removeNode(node.id); }}>×</button>}
                    <div className="node-topline"><span>{node.kind === "input" ? "INPUT" : node.kind === "synthesis" ? "OUTPUT" : "AGENT · " + node.kind.toUpperCase()}</span><i className={node.status} /></div>
                    <div className="node-main"><span className={"agent-icon mini " + (definition?.tone ?? "dark")}>{definition?.icon ?? "知"}</span><div><strong>{node.title}</strong><small>{node.kind === "input" ? (topic || "等待输入") : node.subtitle}</small></div></div>
                    {definition?.tools.length ? <div className="node-tools">{definition.tools.map((tool) => <span key={tool}>{tool}</span>)}</div> : null}
                    {node.kind !== "synthesis" ? <button className={"port out" + (connectingFrom === node.id ? " active" : "")} data-testid={"port-out-" + node.id} aria-label={"从" + node.title + "开始连线"} onClick={(event) => { event.stopPropagation(); setConnectingFrom(node.id); setNotice("请选择目标节点左侧端口"); }} /> : null}
                  </article>
                );
              })}
                <div className={"canvas-tip" + (connectingFrom ? " connecting" : "")}>{connectingFrom ? "正在连线：点击目标节点左侧端口" : "拖动节点 · 点击 × 删除节点/连线 · 固定入口出口不可删"}</div>
              </div>
            </div>
          </div>
          <div className="stage-notice" data-testid="notice" aria-live="polite"><span className={runState} />{notice}</div>
        </section>

        <aside className="run-panel">
          <div className="panel-heading compact">
            <span>02</span><div><small>RUN WORKFLOW</small><h2>输入并运行</h2></div>
          </div>
          <label className="topic-field"><span>今天学习什么？</span><textarea data-testid="topic-input" aria-label="输入新知识点" value={topic} onChange={(event) => setTopic(event.target.value)} /></label>
          <div className="topic-presets">{["光合作用", "勾股定理", "海陆风"].map((preset) => <button key={preset} onClick={() => setTopic(preset)}>{preset}</button>)}</div>
          <div className="run-summary"><span><i className={runState === "running" ? "pulse" : ""} /> {connectedCount} 个 Agent 已接入</span><small data-testid="agent-service-state" className={serviceInfo?.ready ? "service-ready" : "service-waiting"}>{runningCount ? runningCount + " 个正在执行" : serviceInfo ? (serviceInfo.ready ? serviceInfo.provider + " · " + serviceInfo.model : serviceInfo.provider) : "正在连接真实 Agent"}</small></div>
          {serviceInfo?.ready ? <div className="live-service-card" data-testid="live-service-card"><span>LIVE</span><div><strong>真实 Agent 已接入</strong><small>{serviceInfo.model} · {serviceInfo.search}</small></div></div> : null}
          <button className={"run-button " + runState} data-testid="run-workflow" disabled={runState === "running" || !serviceInfo?.ready} onClick={runWorkflow}><span>{runState === "running" ? "•••" : "▶"}</span>{runState === "running" ? " Agent 正在协作" : serviceInfo?.ready ? "运行并生成知识图谱" : "正在连接真实 Agent"}</button>

          <section
            className={"result-preview" + (isPreviewExpanded ? " expanded" : "")}
            data-testid="result-preview"
            role={isPreviewExpanded ? "dialog" : undefined}
            aria-modal={isPreviewExpanded ? true : undefined}
            aria-label="知识图谱预览"
          >
            <div className="result-preview-head">
              <div><small>KNOWLEDGE GRAPH</small><strong>知识图谱预览</strong></div>
              <button data-testid="toggle-result-preview" aria-pressed={isPreviewExpanded} onClick={() => setIsPreviewExpanded((expanded) => !expanded)}>
                <span>{isPreviewExpanded ? "↙" : "↗"}</span>{isPreviewExpanded ? "返回工作流" : "全屏预览"}
              </button>
            </div>

            <div className="result-tabs">
              <button className={activeResultId === "overview" ? "active" : ""} onClick={() => setActiveResultId("overview")}>总览</button>
              {results.map((result) => <button className={activeResultId === result.nodeId ? "active" : ""} data-testid={"result-tab-" + result.nodeId} key={result.nodeId} onClick={() => setActiveResultId(result.nodeId)}>{displayDefinitionForResult(result.kind).icon}</button>)}
            </div>

            <div className="result-area" data-testid="result-area" aria-live="polite">
              {!results.length ? (
                <div className="result-placeholder">
                  <div className="orbit-mark"><i /><i /><i /><b>✦</b></div>
                  <strong>{runState === "running" ? "Agent 正在依次工作" : "知识图谱会在这里生成"}</strong>
                  <p>搭好路线并运行后，所有 Agent 的结果会汇入一张可交互知识图。</p>
                </div>
              ) : activeResult ? <ResultDetail result={activeResult} /> : (
                <div className="result-overview">
                  <div className="overview-title"><span>✓</span><div><strong>协作结果</strong><small>{results.length} 个 Agent 已返回</small></div></div>
                  {results.map((result) => (
                    <button key={result.nodeId} onClick={() => setActiveResultId(result.nodeId)}>
                      <span className={"agent-icon tiny " + displayDefinitionForResult(result.kind).tone}>{displayDefinitionForResult(result.kind).icon}</span>
                      <span><strong>{result.agentTitle}</strong><small>{result.summary}</small></span><b>›</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </aside>
      </section>
    </main>
  );
}
