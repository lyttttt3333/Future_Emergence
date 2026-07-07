import type { KnowledgeManifest } from "../types";

export default {
  id: "word-roots",
  order: 30,
  title: "英语词根树",
  subtitle: "从一个词根出发，长出一整个单词家族",
  subject: "英语",
  icon: "Aa",
  color: "#4e6fb7",
  soft: "#ebf0ff",
  keywords: ["英语", "词根", "词缀", "前缀", "单词", "spect", "port"],
  grade: ["小学高年级", "初中", "高中"],
  objectives: ["识别常见词根和词缀", "通过构词关系推测词义"],
  relations: { prerequisites: ["morpheme"], related: ["prefix", "suffix"], next: ["etymology"] },
} satisfies KnowledgeManifest;
