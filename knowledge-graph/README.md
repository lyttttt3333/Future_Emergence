# Kid Vibe 知识演示工作台

一个完全静态的儿童知识演示平台。每个知识点是 app/knowledge 下的一个独立文件夹，平台会自动发现、搜索并按需加载，不需要维护中央知识点列表。

## 文档应该给谁看

| 文件 | 读者 | 用途 |
| --- | --- | --- |
| README.md | 所有人 | 项目入口、目录结构和最短开发流程 |
| CONTRIBUTING.md | 人类贡献者和所有编码 Agent | 完整的新增知识点流程、文件职责、检查与 PR 规则 |
| AGENTS.md | Codex 及支持 AGENTS.md 的编码 Agent | 强制修改边界和执行顺序 |
| CLAUDE.md | Claude Code | Claude Code 入口，要求继续读取 AGENTS.md 和 CONTRIBUTING.md |
| app/knowledge/README.md | 正在编写知识点的人或 Agent | 单个知识点文件夹的完整合同 |
| app/knowledge/<id>/README.md | 当前知识点维护者 | 该知识点的目标、交互设计和维护备注 |

CONTRIBUTING.md 是贡献规则的事实来源。其他 Agent 入口文件不要复制一套不同规则，只负责把 Agent 引导到 CONTRIBUTING.md。

## 项目结构

~~~text
knowledge-graph/
├── README.md
├── CONTRIBUTING.md
├── AGENTS.md
├── CLAUDE.md
├── scripts/
│   ├── create-knowledge.mjs
│   └── validate-knowledge.mjs
└── app/
    ├── page.tsx
    ├── globals.css
    └── knowledge/
        ├── README.md
        ├── registry.ts
        ├── types.ts
        ├── buoyancy/
        ├── trigonometry/
        └── <new-knowledge-id>/
~~~

## 标准开发流程

### 新增一个知识点

在 knowledge-graph 目录运行：

~~~bash
npm run knowledge:new -- \
  --id lever \
  --title 杠杆实验室 \
  --subject 物理 \
  --icon ⚖ \
  --keywords 杠杆,力臂,平衡
~~~

此后只修改：

~~~text
app/knowledge/lever/
~~~

不要修改 app/page.tsx、app/knowledge/registry.ts 或其他知识点。自动注册表会把新知识点加入搜索、下拉列表和快捷入口。

### 修改已有知识点

- 改标题、学科、关键词、年级、学习目标或知识关系：修改对应目录的 manifest.ts。
- 改互动演示和计算：修改对应目录的 Demo.tsx，并在同一目录增加 logic.ts、data.ts、components/ 等文件。
- 改当前知识点的新样式：优先使用同目录 styles.module.css。
- 现有七个早期 Demo 的部分样式仍在 app/globals.css；只有修改这些历史样式时才允许最小范围编辑 globals.css。

### 修改平台能力

只有任务明确要求平台级能力时才修改：

- app/page.tsx：搜索框、操作面板和平台外壳
- app/knowledge/registry.ts：自动发现、加载和排序机制
- app/knowledge/types.ts：所有知识点共享的数据协议
- app/globals.css：平台外壳或历史共享样式
- scripts/：生成器和校验器

平台改造与单个知识点内容应分开提交。

## 本地启动

~~~bash
npm ci
npm run dev -- --port 3200
~~~

打开 <http://localhost:3200/>。

## 提交前检查

~~~bash
npm run knowledge:check
npm run lint
npm run build
git diff --check
~~~

详细流程和 Manifest 示例见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 已内置的 Demo

- 浮力实验室
- 三角函数操场
- 英语词根树
- 遗传组合棋盘
- 海陆风模型
- 试剂混合台
- 月相观测器

## 技术边界

- 不调用 Agent 作为运行时
- 不需要 API Key
- 不发送网络请求
- 不使用数据库或登录
- 所有内容与计算都在浏览器本地完成
