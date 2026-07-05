export type DemoId = "buoyancy" | "trigonometry" | "word-roots" | "genetics" | "sea-breeze" | "chemistry-mix" | "moon-phase";

export type DemoCatalogItem = {
  id: DemoId;
  title: string;
  subtitle: string;
  subject: string;
  icon: string;
  color: string;
  soft: string;
  keywords: string[];
};

export const demoCatalog: DemoCatalogItem[] = [
  {
    id: "buoyancy",
    title: "浮力实验室",
    subtitle: "密度改变时，物体为什么会浮起或下沉？",
    subject: "物理",
    icon: "⚓",
    color: "#157f92",
    soft: "#e5f6f7",
    keywords: ["浮力", "物理", "密度", "阿基米德", "漂浮", "下沉"],
  },
  {
    id: "trigonometry",
    title: "三角函数操场",
    subtitle: "拖动角度，观察 sin、cos、tan 如何一起变化",
    subject: "数学",
    icon: "△",
    color: "#d96f3c",
    soft: "#fff0e7",
    keywords: ["三角函数", "数学", "角度", "正弦", "余弦", "正切"],
  },
  {
    id: "word-roots",
    title: "英语词根树",
    subtitle: "从一个词根出发，长出一整个单词家族",
    subject: "英语",
    icon: "Aa",
    color: "#4e6fb7",
    soft: "#ebf0ff",
    keywords: ["英语", "词根", "词缀", "前缀", "单词", "spect", "port"],
  },
  {
    id: "genetics",
    title: "遗传组合棋盘",
    subtitle: "选择父母基因型，看后代组合会怎样变化",
    subject: "生物",
    icon: "DNA",
    color: "#815da8",
    soft: "#f1eafb",
    keywords: ["生物", "遗传", "基因", "显性", "隐性", "孟德尔", "DNA"],
  },
  {
    id: "sea-breeze",
    title: "海陆风模型",
    subtitle: "拖动一天的时间，看海风和陆风为什么会反向",
    subject: "地理",
    icon: "≈",
    color: "#247a9c",
    soft: "#e4f4fb",
    keywords: ["地理", "海陆风", "海风", "陆风", "气压", "热力环流", "昼夜"],
  },
  {
    id: "chemistry-mix",
    title: "试剂混合台",
    subtitle: "选择两种试剂倒入烧杯，观察颜色、气泡和沉淀",
    subject: "化学",
    icon: "⚗",
    color: "#348a68",
    soft: "#e7f6ef",
    keywords: ["化学", "试剂", "反应", "沉淀", "气泡", "酸碱", "烧杯"],
  },
  {
    id: "moon-phase",
    title: "月相观测器",
    subtitle: "拖动农历日期，观察月球位置与月相如何对应",
    subject: "天文",
    icon: "☾",
    color: "#5967a8",
    soft: "#ebedfb",
    keywords: ["天文", "月相", "月球", "新月", "满月", "上弦月", "公转"],
  },
];
