import type { KnowledgeManifest } from "../types";

export default {
  id: "sea-breeze",
  order: 50,
  title: "海陆风模型",
  subtitle: "拖动一天的时间，看海风和陆风为什么会反向",
  subject: "地理",
  icon: "≈",
  color: "#247a9c",
  soft: "#e4f4fb",
  keywords: ["地理", "海陆风", "海风", "陆风", "气压", "热力环流", "昼夜"],
  grade: ["初中", "高中"],
  objectives: ["比较海陆升温速度", "解释昼夜风向变化"],
  relations: { prerequisites: ["air-pressure", "specific-heat"], related: ["convection"], next: ["monsoon"] },
} satisfies KnowledgeManifest;
