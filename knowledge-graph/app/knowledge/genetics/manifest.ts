import type { KnowledgeManifest } from "../types";

export default {
  id: "genetics",
  order: 40,
  title: "遗传组合棋盘",
  subtitle: "选择父母基因型，看后代组合会怎样变化",
  subject: "生物",
  icon: "DNA",
  color: "#815da8",
  soft: "#f1eafb",
  keywords: ["生物", "遗传", "基因", "显性", "隐性", "孟德尔", "DNA"],
  grade: ["初中", "高中"],
  objectives: ["读懂基因型与表现型", "用棋盘计算后代概率"],
  relations: { prerequisites: ["cell", "chromosome"], related: ["probability"], next: ["dihybrid-cross"] },
} satisfies KnowledgeManifest;
