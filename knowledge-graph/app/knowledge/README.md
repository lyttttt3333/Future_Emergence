# Knowledge Module Contract

app/knowledge 是知识点插件根目录。每个直接子目录代表一个知识点：

~~~text
app/knowledge/<knowledge-id>/
~~~

registry.ts 会自动扫描：

~~~text
./*/manifest.ts
./*/Demo.tsx
~~~

因此新增知识点不需要修改 registry.ts、page.tsx 或中央 ID 类型。

## 必需文件

~~~text
<knowledge-id>/
├── manifest.ts
├── Demo.tsx
├── styles.module.css
└── README.md
~~~

### manifest.ts

- default export 一个满足 KnowledgeManifest 的对象
- id 必须与目录名完全一致
- 必须包含 title、subtitle、subject、icon、color、soft、keywords
- 推荐包含 grade、objectives 和 relations

### Demo.tsx

- default export 一个 React 组件
- 负责当前知识点的完整互动体验
- 需要状态或事件时使用 "use client"
- 不发送网络请求

### styles.module.css

- 只服务当前知识点
- 类名通过 CSS Module 引入
- 不依赖其他知识点样式

### README.md

- 描述学习目标、核心交互、依据、知识关系和已知限制
- 不复制平台级 CONTRIBUTING.md

## 可选文件和目录

~~~text
logic.ts
logic.test.ts
data.ts
types.ts
components/
hooks/
assets/
~~~

所有私有实现都应放在当前知识点目录内。只有真正被多个知识点稳定复用的能力，才考虑单独发起平台 Infra 改造。

## 新建命令

从 knowledge-graph 根目录运行：

~~~bash
npm run knowledge:new -- --id <id> --title <标题> --subject <学科>
~~~

完成后运行：

~~~bash
npm run knowledge:check
npm run lint
npm run build
~~~

更完整的贡献与 PR 流程见 ../../CONTRIBUTING.md。
