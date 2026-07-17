export const navItems = [
  { label: "团队概况", href: "#overview" },
  { label: "师资团队", href: "#faculty" },
  { label: "平台矩阵", href: "#teaching-platform" },
  { label: "科研项目", href: "#research" },
  { label: "成果展示", href: "#achievements" },
  { label: "联系我们", href: "#contact" },
];

export const teachingPlatforms = [
  {
    title: "小搭 Studio",
    subtitle: "网页创作教学平台",
    summary:
      "面向网页作品教学，把 Prompt 拆成结构、样式、互动和预览节点，支持逐步确认与代码落盘。",
    href: process.env.NEXT_PUBLIC_WEB_PLATFORM_URL ?? "http://localhost:3500",
    meta: "web/",
  },
  {
    title: "小程序 Vibe Studio",
    subtitle: "微信小程序教学平台",
    summary:
      "面向小程序原型课程，生成真实 WXML、WXSS 与 Page JS，并提供手机尺寸本地预览。",
    href:
      process.env.NEXT_PUBLIC_MINI_PROGRAM_PLATFORM_URL ??
      "http://localhost:3100",
    meta: "mini-program/",
  },
  {
    title: "知识图谱演示工作台",
    subtitle: "可交互知识点展示",
    summary:
      "把浮力、三角函数、词根、遗传等知识点做成可搜索、可切换、可操作的互动演示页面。",
    href:
      process.env.NEXT_PUBLIC_KNOWLEDGE_GRAPH_URL ??
      "http://localhost:3300",
    meta: "knowledge-graph/",
  },
  {
    title: "Agent Workflow 知识案例",
    subtitle: "知识卡片与图谱流程",
    summary:
      "通过可编辑节点和连线组织定义讲解、资料检索、知识脉络、练习生成与图谱汇总，展示知识案例如何被 Agent 协作生成。",
    href:
      process.env.NEXT_PUBLIC_AGENT_WORKFLOW_URL ??
      "http://localhost:3600",
    meta: "agent-workflow/",
  },
  {
    title: "个人知识库与记忆教练",
    subtitle: "知识树、图谱与联想记忆",
    summary:
      "接入 memory-system：从知识树或知识图谱选择学习材料，生成儿童可执行的记忆方法、复习提醒和历史记录。",
    href:
      process.env.NEXT_PUBLIC_MEMORY_SYSTEM_URL ??
      "http://localhost:8765",
    meta: "memory-system/",
  },
  {
    title: "经典马里奥游戏 Demo",
    subtitle: "KIDVIBE 原始游戏网页",
    summary:
      "打开 KIDVIBE 文件夹中原本的 Mario_Game_Demo 网页，使用本地素材包运行经典横版像素游戏。",
    href:
      process.env.NEXT_PUBLIC_MARIO_DEMO_URL ??
      "http://localhost:3900",
    meta: "Mario_Game_Demo/",
  },
  {
    title: "滑雪大冒险原创素材包",
    subtitle: "透明背景 SVG 游戏素材",
    summary:
      "基于雪崩追逐、动物助力、雪坡滑行等设计模式重新绘制原创素材，包含滑雪主角、企鹅、雪怪、老鹰、雪地摩托、障碍物和雪山场景。",
    href:
      process.env.NEXT_PUBLIC_SKI_ADVENTURE_ASSETS_URL ??
      "http://localhost:4000/Ski_Adventure_Assets/",
    meta: "Ski_Adventure_Assets/",
  },
  {
    title: "滑雪大冒险 Demo",
    subtitle: "原创滑雪逃脱小游戏",
    summary:
      "使用自制滑雪素材包搭建的 Canvas 小游戏：点击跳跃、长按翻转、收集星星、骑乘动物助力并躲开雪崩。",
    href:
      process.env.NEXT_PUBLIC_SKI_ADVENTURE_DEMO_URL ??
      "http://localhost:4000/Ski_Adventure_Demo/",
    meta: "Ski_Adventure_Demo/",
  },
  {
    title: "第一视角枪战 Demo",
    subtitle: "房间射击训练小游戏",
    summary:
      "一个纯 Canvas 的 2.5D 第一视角射击训练房：WASD 移动，鼠标转向，点击射击机器人靶机，适合展示简单 FPS 原型。",
    href:
      process.env.NEXT_PUBLIC_FPS_ROOM_SHOOTER_URL ??
      "http://localhost:4000/FPS_Room_Shooter_Demo/",
    meta: "FPS_Room_Shooter_Demo/",
  },
];

export const notices = [
  "未来涌现团队主页已升级为统一作品入口",
  "网页制作、小程序制作、知识图谱、Agent Workflow 与个人知识库已纳入平台矩阵",
  "经典马里奥 Demo、原创滑雪 Demo 与第一视角射击 Demo 已作为游戏案例收录",
];

export const faculty = [
  { name: "课程负责人", field: "智能创作课程设计" },
  { name: "平台工程组", field: "AI Coding 工作台研发" },
  { name: "教学实验组", field: "儿童编程与交互学习" },
];

export const research = [
  "面向少儿创作的图形化 Vibe Coding 流程",
  "微信小程序教学原型的自动生成与本地解释预览",
  "知识图谱、知识卡片与 Agent 工作流的可编辑学习界面",
  "面向 K12 学习材料的个人知识库、联想记忆策略与复习提醒",
  "游戏运行素材复刻、原创素材绘制、Prompt 打磨与候选案例评估流程",
  "Canvas 游戏原型，包括横版平台、滑雪逃脱和第一视角射击训练房",
];

export const showcases = [
  {
    title: "知识图谱：把知识点动起来",
    detail:
      "通过搜索和快捷选择进入不同知识演示，让抽象概念变成可操作的互动实验、参数图或关系图。",
    href:
      process.env.NEXT_PUBLIC_KNOWLEDGE_GRAPH_URL ??
      "http://localhost:3300",
  },
  {
    title: "知识案例：Agent Workflow",
    detail:
      "把一个知识点拆成多个 Agent 节点，让定义、检索、练习和图谱汇总形成可编辑的案例流程。",
    href:
      process.env.NEXT_PUBLIC_AGENT_WORKFLOW_URL ??
      "http://localhost:3600",
  },
  {
    title: "个人知识库：联想记忆教练",
    detail:
      "从 K12 知识树和知识图谱选择材料，自动生成怎么记、怎么复习和历史记录管理。",
    href:
      process.env.NEXT_PUBLIC_MEMORY_SYSTEM_URL ??
      "http://localhost:8765",
  },
  {
    title: "马里奥 Demo：原始游戏网页",
    detail:
      "打开 KIDVIBE 中原本的 Mario_Game_Demo，可直接试玩本地素材驱动的横版像素游戏。",
    href:
      process.env.NEXT_PUBLIC_MARIO_DEMO_URL ??
      "http://localhost:3900",
  },
  {
    title: "滑雪 Demo：原创素材复刻流程",
    detail:
      "从滑雪逃脱类玩法里提取设计模式，重新绘制透明 SVG 素材，并用 Canvas 做成可试玩小游戏。",
    href:
      process.env.NEXT_PUBLIC_SKI_ADVENTURE_DEMO_URL ??
      "http://localhost:4000/Ski_Adventure_Demo/",
  },
  {
    title: "FPS Demo：第一视角房间训练",
    detail:
      "用 Canvas raycasting 做出房间、墙面遮挡、准星命中、弹药血量和机器人靶机巡逻。",
    href:
      process.env.NEXT_PUBLIC_FPS_ROOM_SHOOTER_URL ??
      "http://localhost:4000/FPS_Room_Shooter_Demo/",
  },
];
