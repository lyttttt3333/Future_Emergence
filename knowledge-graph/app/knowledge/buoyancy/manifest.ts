import type { KnowledgeManifest } from "../types";

export default {
  id: "buoyancy",
  order: 10,
  title: "浮力实验室",
  subtitle: "密度改变时，物体为什么会浮起或下沉？",
  subject: "物理",
  icon: "⚓",
  color: "#157f92",
  soft: "#e5f6f7",
  keywords: ["浮力", "物理", "密度", "阿基米德", "漂浮", "下沉"],
  grade: ["小学高年级", "初中"],
  objectives: ["比较重力、浮力与支持力", "用密度解释漂浮和下沉"],
  relations: { prerequisites: ["density", "gravity"], related: ["pressure"], next: ["fluid-mechanics"] },
} satisfies KnowledgeManifest;
