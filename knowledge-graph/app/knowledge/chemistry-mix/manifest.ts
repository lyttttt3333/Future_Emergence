import type { KnowledgeManifest } from "../types";

export default {
  id: "chemistry-mix",
  order: 60,
  title: "试剂混合台",
  subtitle: "选择两种试剂倒入烧杯，观察颜色、气泡和沉淀",
  subject: "化学",
  icon: "⚗",
  color: "#348a68",
  soft: "#e7f6ef",
  keywords: ["化学", "试剂", "反应", "沉淀", "气泡", "酸碱", "烧杯"],
  grade: ["初中", "高中"],
  objectives: ["识别常见反应现象", "把观察结果对应到反应方程式"],
  relations: { prerequisites: ["chemical-formula"], related: ["acid-base", "precipitation"], next: ["ionic-equation"] },
} satisfies KnowledgeManifest;
