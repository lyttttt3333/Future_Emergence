# Workflow Runtime

这个目录定义工作流编辑器与 Agent API 之间的稳定边界。

## 文件职责

- types.ts：节点、连线、结果、图谱、练习和 AgentService 类型
- catalog.ts：Agent 积木目录，以及输入/知识图谱两个固定端点
- engine.ts：连线合法性、拓扑排序和知识图谱汇总校验
- knowledge-network.ts：知识图谱无环检查、锁定边保护、传递约简与同义概念合并
- agent-service.ts：浏览器侧真实 API 客户端，以及仅供测试的本地替身
- ../../worker/agent-runtime.ts：服务端 DeepSeek Agent 与原生 Web Search 运行时

## 执行模型

1. 从输入节点计算可达节点。
2. 跳过没有接入输入路线的节点。
3. 检查至少接入一个 Agent。
4. 检查每条可达路线都能最终进入唯一的 synthesis 知识图谱节点。
5. 对可达子图进行拓扑排序。
6. 依次通过 `/api/agent/run` 执行真实 AgentService。
7. 把直接上游结果传给当前节点。
8. 将每次结果推送到预览面板。
9. 最终由 synthesis 节点汇合知识图谱，检索与练习结果进入图节点卡片。

## 真实 API 适配要求

服务端实现必须满足 AgentService，并且：

- 不在浏览器代码中保存 API Key
- 服务端按节点类型选择模型和工具
- 返回结构化 AgentResult
- Web Search 的来源和状态写入 toolEvents
- 图谱输出使用 KnowledgeGraph
- 练习输出使用 PracticeQuestion
- 联网证据输出使用 SourceReference
- 模型、耗时和 Token 信息写入 AgentExecution

真实服务故障时，应返回可识别错误，画布会把节点标为 error。
