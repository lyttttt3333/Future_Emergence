import type { KnowledgeManifest } from "../types";

export default {
  id: "moon-phase",
  order: 70,
  title: "月相观测器",
  subtitle: "拖动农历日期，观察月球位置与月相如何对应",
  subject: "天文",
  icon: "☾",
  color: "#5967a8",
  soft: "#ebedfb",
  keywords: ["天文", "月相", "月球", "新月", "满月", "上弦月", "公转"],
  grade: ["小学高年级", "初中"],
  objectives: ["连接月球位置与可见亮面", "解释月相周期"],
  relations: { prerequisites: ["sun-earth-moon"], related: ["lunar-calendar"], next: ["eclipse"] },
} satisfies KnowledgeManifest;
