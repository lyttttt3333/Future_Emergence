import type { AgentResult, AgentRunInput, AgentService, KnowledgeExpandInput, KnowledgeGraph, KnowledgeNodeExpansion, PracticeQuestion } from "./types";

type TopicProfile = {
  aliases: string[];
  definition: string;
  keywords: string[];
  graph: KnowledgeGraph;
  process: string[];
  questions: PracticeQuestion[];
};

const PROFILES: TopicProfile[] = [
  {
    aliases: ["光合作用", "photosynthesis"],
    definition: "光合作用是绿色植物利用光能，把二氧化碳和水转化为有机物，并释放氧气的过程。",
    keywords: ["叶绿体", "叶绿素", "光能", "二氧化碳", "葡萄糖", "氧气"],
    graph: {
      center: "光合作用",
      prerequisites: ["细胞", "叶绿体", "光能"],
      related: ["呼吸作用", "气孔", "水循环"],
      next: ["碳循环", "生态系统", "能量流动"],
    },
    process: ["叶绿素吸收光能", "根吸收的水进入叶片", "气孔吸收二氧化碳", "合成有机物并释放氧气"],
    questions: [
      { level: "理解", prompt: "光合作用需要哪些原料和条件？", answer: "主要需要水、二氧化碳和光能，并在含叶绿素的细胞结构中进行。" },
      { level: "应用", prompt: "为什么把植物长期放在黑暗处会影响生长？", answer: "缺少光能会降低光合作用，植物制造有机物的能力随之下降。" },
      { level: "挑战", prompt: "怎样设计实验验证光合作用会产生氧气？", answer: "可用水生植物在光照和遮光条件下对照，收集并检验产生的气体。" },
    ],
  },
  {
    aliases: ["勾股定理", "pythagorean theorem"],
    definition: "勾股定理说明：直角三角形两条直角边平方和等于斜边平方。",
    keywords: ["直角三角形", "直角边", "斜边", "平方", "面积"],
    graph: {
      center: "勾股定理",
      prerequisites: ["平方", "三角形", "直角"],
      related: ["距离公式", "面积证明", "勾股数"],
      next: ["余弦定理", "坐标几何", "三角函数"],
    },
    process: ["确认直角", "标出两条直角边", "代入 a²+b²=c²", "求解并检查长度合理性"],
    questions: [
      { level: "理解", prompt: "哪一条边对应公式中的 c？", answer: "直角所对的斜边，对应 c。" },
      { level: "应用", prompt: "直角边为 3 和 4，斜边是多少？", answer: "3²+4²=25，所以斜边为 5。" },
      { level: "挑战", prompt: "边长 6、8、10 能组成直角三角形吗？", answer: "可以，因为 6²+8²=10²。" },
    ],
  },
  {
    aliases: ["海陆风", "sea breeze"],
    definition: "海陆风是海洋和陆地升温、降温速度不同造成气压差，从而形成的昼夜局地风。",
    keywords: ["比热容", "气压", "海风", "陆风", "热力环流"],
    graph: {
      center: "海陆风",
      prerequisites: ["气压", "比热容", "对流"],
      related: ["海风", "陆风", "昼夜变化"],
      next: ["季风", "城市热岛", "大气环流"],
    },
    process: ["地表受热差异", "空气密度改变", "形成水平气压差", "空气构成闭合环流"],
    questions: [
      { level: "理解", prompt: "白天通常吹海风还是陆风？", answer: "白天陆地升温更快，近地面风通常由海洋吹向陆地，形成海风。" },
      { level: "应用", prompt: "夜间陆地降温更快会怎样改变风向？", answer: "陆地近地面气压相对较高，风由陆地吹向海洋。" },
      { level: "挑战", prompt: "阴天时海陆风为什么可能减弱？", answer: "太阳辐射减弱使海陆温差变小，气压差和风力也随之减弱。" },
    ],
  },
];

function profileFor(topic: string): TopicProfile {
  const normalized = topic.trim().toLowerCase();
  const match = PROFILES.find((profile) => profile.aliases.some((alias) => normalized.includes(alias.toLowerCase())));
  if (match) return match;

  return {
    aliases: [topic],
    definition: topic + " 是当前工作流要解释的核心知识点。可以从定义、形成条件、关键过程、例子和应用五个角度建立理解。",
    keywords: [topic, "定义", "条件", "过程", "应用"],
    graph: {
      center: topic,
      prerequisites: ["基础术语", "必要条件", "已有经验"],
      related: ["形成过程", "典型例子", "常见误区"],
      next: ["实际应用", "综合问题", "进阶主题"],
    },
    process: ["明确它是什么", "识别成立条件", "观察关键过程", "连接例子与应用"],
    questions: [
      { level: "理解", prompt: "请用自己的话解释“" + topic + "”。", answer: "回答应包含它的类别、核心特征和成立条件。" },
      { level: "应用", prompt: "请举一个能体现“" + topic + "”的例子。", answer: "例子需要指出具体情境，以及它如何符合定义。" },
      { level: "挑战", prompt: "“" + topic + "”最容易和哪个相近概念混淆？", answer: "比较两个概念的共同点、关键区别和适用范围。" },
    ],
  };
}

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function customPromptSummary(prompt = "") {
  const cleaned = prompt.replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, 90) : "按照自定义功能说明处理这个知识点";
}

export function createLocalAgentService(options: { minDelay?: number; maxDelay?: number } = {}): AgentService {
  const minDelay = options.minDelay ?? 280;
  const maxDelay = options.maxDelay ?? 540;

  return {
    async run({ node, topic, upstream }: AgentRunInput): Promise<AgentResult> {
      const delay = minDelay + Math.round(Math.random() * Math.max(0, maxDelay - minDelay));
      if (delay > 0) await wait(delay);
    const profile = profileFor(topic);

    if (node.kind === "definition") {
      return {
        nodeId: node.id,
        kind: node.kind,
        agentTitle: node.title,
        summary: "已生成核心定义与关键词",
        body: profile.definition,
        keywords: profile.keywords,
        bullets: profile.process,
      };
    }

    if (node.kind === "context") {
      return {
        nodeId: node.id,
        kind: node.kind,
        agentTitle: node.title,
        summary: "已梳理前置、相关与后续知识",
        graph: profile.graph,
        bullets: ["先补齐：" + profile.graph.prerequisites.join("、"), "同时连接：" + profile.graph.related.join("、"), "继续学习：" + profile.graph.next.join("、")],
        toolEvents: [{ name: "relation.extract", status: "complete", message: "提取 9 条知识关系" }],
      };
    }

    if (node.kind === "quiz") {
      return {
        nodeId: node.id,
        kind: node.kind,
        agentTitle: node.title,
        summary: "已生成 3 道分层练习",
        questions: profile.questions,
      };
    }

    if (node.kind === "graph") {
      const upstreamGraph = upstream.find((result) => result.graph)?.graph ?? profile.graph;
      return {
        nodeId: node.id,
        kind: node.kind,
        agentTitle: node.title,
        summary: "已把知识脉络转换成图结构",
        graph: upstreamGraph,
        toolEvents: [{ name: "graph.compose", status: "complete", message: "生成 10 个节点与 9 条关系" }],
      };
    }

    if (node.kind === "search") {
      return {
        nodeId: node.id,
        kind: node.kind,
        agentTitle: node.title,
        summary: "已生成检索计划（未访问互联网）",
        bullets: ["检索权威教材或课程标准中的定义", "寻找一个可验证的现实案例", "交叉检查关键数字与术语"],
        toolEvents: [{ name: "web.search", status: "simulated", message: "本地模式未配置真实搜索服务" }],
      };
    }

    if (node.kind === "custom") {
      const spec = node.customSpec;
      const upstreamSummaries = upstream.filter((result) => result.kind !== "synthesis").map((result) => result.agentTitle + "：" + result.summary);
      return {
        nodeId: node.id,
        kind: node.kind,
        agentTitle: node.title,
        summary: "已按自定义功能节点生成结果",
        body: "自定义功能：" + (spec?.description || spec?.subtitle || node.subtitle) + "\n执行提示：" + customPromptSummary(spec?.prompt),
        keywords: [topic, "自定义功能", node.title].filter(Boolean),
        bullets: upstreamSummaries.length ? upstreamSummaries : ["读取主题：" + topic, "按照自定义提示词组织输出", spec?.outputHint ? "输出要求：" + spec.outputHint : "输出为摘要、正文和要点"],
        toolEvents: [{ name: "custom.agent", status: "simulated", message: "本地模式按自定义节点配置生成占位结果" }],
      };
    }

    return {
      nodeId: node.id,
      kind: node.kind,
      agentTitle: node.title,
      summary: "学习任务包已汇合",
      body: "围绕“" + topic + "”的定义、知识关系、图谱和练习已经准备完成。",
      bullets: upstream.filter((result) => result.kind !== "synthesis").map((result) => result.agentTitle + "：" + result.summary),
      graph: upstream.find((result) => result.kind === "graph")?.graph ?? upstream.find((result) => result.graph)?.graph,
      questions: upstream.find((result) => result.questions)?.questions,
      toolEvents: [{ name: "result.merge", status: "complete", message: "合并 " + upstream.length + " 个上游结果" }],
    };
    },
  };
}

export const localAgentService = createLocalAgentService();

export const realAgentService: AgentService = {
  async run(input) {
    const response = await fetch("/api/agent/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const payload = await response.json().catch(() => ({})) as { result?: AgentResult; error?: string };
    if (!response.ok || !payload.result) {
      throw new Error(payload.error || "真实 Agent 服务没有返回结果");
    }
    return payload.result;
  },
};

export async function expandKnowledgeNode(input: KnowledgeExpandInput): Promise<KnowledgeNodeExpansion> {
  const response = await fetch("/api/knowledge/expand", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({})) as { expansion?: KnowledgeNodeExpansion; error?: string };
  if (!response.ok || !payload.expansion) throw new Error(payload.error || "知识节点没有返回内容");
  return payload.expansion;
}
