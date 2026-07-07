import type { KnowledgeManifest } from "../types";

export default {
  id: "trigonometry",
  order: 20,
  title: "三角函数操场",
  subtitle: "拖动角度，观察 sin、cos、tan 如何一起变化",
  subject: "数学",
  icon: "△",
  color: "#d96f3c",
  soft: "#fff0e7",
  keywords: ["三角函数", "数学", "角度", "正弦", "余弦", "正切"],
  grade: ["初中", "高中"],
  objectives: ["建立角度与边长比的联系", "区分 sin、cos 与 tan"],
  relations: { prerequisites: ["right-triangle", "ratio"], related: ["pythagorean-theorem"], next: ["unit-circle"] },
} satisfies KnowledgeManifest;
