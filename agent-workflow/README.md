# Kid Vibe Agent Workflow Lab

一个让孩子用“搭积木”的方式组合学习 Agent 的工作流平台。

孩子输入一个知识点，把定义讲解、知识脉络、练习生成、图谱转换、资料检索和结果汇总等节点连成图，然后运行整条工作流。

## 当前版本

- 支持从积木库添加 Agent 节点
- 支持在左侧直接“增加新功能节点”：填写功能名称、说明、具体提示词、期望输出和工具标签后接入画布
- 默认只保留“新知识点”和“知识图谱”两个固定端点，不预设学习路线
- 顶部“默认流程”按钮可按需写入定义、检索、脉络、练习和知识图谱的完整推荐路线；已有流程时不会覆盖
- 支持拖动、选择、重命名和删除节点
- 支持在节点检查器里继续编辑自定义功能节点的提示词与输出要求
- 支持点击输入/输出端口创建连线
- 阻止自连、重复连线和循环工作流
- 运行前检查每条已接入路线最终都汇总到知识图谱
- 支持选择并删除连线
- 支持 45%–160% 缩放、适应内容和画布全屏编辑
- 按拓扑顺序执行已连接的节点
- 显示每个节点的等待、运行、完成和失败状态
- 定义、知识脉络、练习和知识图谱由 DeepSeek V4 Flash 真实生成
- 资料检索调用 DeepSeek 原生 Web Search，返回具体事实、证据编号、网页标题和链接
- 每份结果显示真实执行模式、模型、耗时和 Token 用量
- 首要产物是可持续生长的知识图谱，第二产物是与每个图节点绑定的知识卡片
- 初始图只生成中心概念和第一圈相对关系；点击任一节点后，在原图上追加它的新节点与连线，不替换已有结构
- 知识卡包含概念简介、关键点和练习题；已生成卡片的节点会在图中标记
- 知识画布支持节点拖动、整体平移、缩放和回到起点，拖动后的图形在结果标签切换后仍会保留
- 知识图谱强制保持无环和非冗余；已经建立的边会被锁定，后续扩图不能改名、改方向、改关系或删除
- 新概念会先做同义匹配，“潜艇/潜水艇”“压强/流体压强”等会复用图上的原节点
- 每次首次点击未展开节点仍会生成新的上下游；新节点与它的关系边会作为一个整体提交，不会留下无连接孤立点
- 图谱节点为圆形；悬停预览知识卡，点击弹窗打开完整卡片，并支持卡片全屏与 Esc 返回
- 最终结果只呈现知识图谱，不再渲染学习包长文
- 支持将工作流草稿保存在当前浏览器
- 草稿会保存自定义功能节点配置，恢复后可以继续运行或编辑

API Key 只由服务端 Worker 读取，不会进入浏览器。`localAgentService` 仅作为自动测试的确定性替身，产品界面只调用真实 `/api/agent/run`。

## 本地启动

~~~bash
npm ci
npm run dev -- --port 3300
~~~

打开 <http://localhost:3300/>。

当前同目录套件会自动复用 `../mini-program/backend/.env` 中已有的 DeepSeek 凭证。独立运行时，将 `.env.example` 复制为 `.env.local` 并填写 `DEEPSEEK_API_KEY`；模型默认固定为 `deepseek-v4-flash`。

## 项目结构

~~~text
agent-workflow/
├── app/
│   ├── components/
│   │   └── WorkflowStudio.tsx
│   ├── workflow/
│   │   ├── types.ts
│   │   ├── catalog.ts
│   │   ├── engine.ts
│   │   ├── knowledge-network.ts
│   │   └── agent-service.ts
│   ├── globals.css
│   └── page.tsx
├── worker/
│   ├── index.ts
│   └── agent-runtime.ts
├── scripts/
│   ├── with-agent-env.sh
│   └── real-agent-smoke.ts
└── README.md
~~~

## Agent 服务边界

界面只依赖 types.ts 中的 AgentService：

~~~ts
type AgentService = {
  run(input: {
    node: WorkflowNode;
    topic: string;
    upstream: AgentResult[];
  }): Promise<AgentResult>;
};
~~~

agent-service.ts 的 `realAgentService` 调用同源服务端接口：

~~~text
POST /api/agent/run

输入：
- 节点类型与配置
- 当前知识点
- 上游 Agent 结果

输出：
- summary
- body / bullets
- graph
- questions
- toolEvents
- sources
- execution
~~~

`worker/agent-runtime.ts` 在服务端调用 DeepSeek OpenAI 兼容接口生成结构化结果；检索节点改用 DeepSeek Anthropic 兼容接口的原生 Web Search。密钥不会随响应返回。

## 工具能力

- relation.extract：从内容中提取知识关系
- graph.compose：把知识关系转换成图结构
- web.search：DeepSeek 原生联网检索，返回可打开来源
- result.merge：合并多个 Agent 输出

知识脉络和 `graph.compose` 都由 DeepSeek V4 Flash 根据主题生成知识图谱的初始一圈。点击节点时，前端调用 `/api/knowledge/expand`，同时把现有节点和锁定关系交给服务端；服务端生成该节点的概念介绍、关键点、练习题和新一层关系。前端会回填全部既有入边和出边、锁定原关系，并按同义概念复用已有节点后再增量合并。未配置凭证时，运行按钮会保持禁用并明确显示“真实 Agent 未配置”，不会悄悄退回模拟内容。

图谱协议的核心字段如下：

~~~ts
type KnowledgeGraphSeed = {
  center: string;
  upstream: Array<{ label: string; relation: string }>;
  downstream: Array<{ label: string; relation: string }>;
};
~~~

## 新增 Agent 节点

### 页面内新增“功能节点”

不需要改代码。打开页面后，在左侧“增加新功能节点”里填写：

1. 功能名称：例如“错因分析”“学习计划”“类比解释”。
2. 一句话说明：显示在节点卡片上的短说明。
3. 功能说明：写清楚你想让这个节点负责什么，以及它怎样处理前面节点的结果。
4. 具体提示词：你给这个 Agent 的执行指令。
5. 期望输出：你希望它返回摘要、要点、题目还是其它结构。
6. 工具标签：可选，用来描述这个功能需要的能力，例如 `misconception.find`。

添加后，把新节点像其它 Agent 一样接到画布路线里，并让它最终连到“知识图谱”。运行时服务端会按这个节点自己的提示词调用 DeepSeek；保存草稿后，自定义配置会一起保存在当前浏览器。

### 代码级新增固定 Agent 类型

如果要把某种能力做成左侧固定积木，而不是临时自定义节点，再改代码：

1. 在 app/workflow/types.ts 增加 AgentKind。
2. 在 app/workflow/catalog.ts 增加积木定义、服务 ID 和工具列表。
3. 在 app/workflow/agent-service.ts 增加本地或远程执行分支。
4. 如有新结果类型，在 WorkflowStudio.tsx 增加对应结果展示。

## 验证

~~~bash
npm test
npm run test:real
npm run lint
npm run build
npm run test:browser
git diff --check
~~~

完整测试矩阵和真实 Agent 验证记录见 [VALIDATION.md](./VALIDATION.md)。
