# Knowledge Graph Agent Instructions

适用范围：knowledge-graph 目录及其所有子目录。适用于 Codex 和任何会读取 AGENTS.md 的编码 Agent。

## 必读顺序

1. README.md：确认项目结构和任务类型。
2. CONTRIBUTING.md：执行完整贡献流程。
3. app/knowledge/README.md：遵守知识点文件合同。
4. 目标 app/knowledge/<id>/README.md：理解当前知识点目标。

CONTRIBUTING.md 是事实来源。本文件提供强制执行边界，不另建冲突规则。

## 先分类任务

### 单个知识点任务

包括新增、补充或修复某一个知识点。默认只允许修改：

~~~text
app/knowledge/<target-id>/
~~~

新增时必须先运行：

~~~bash
npm run knowledge:new -- --id <id> --title <标题> --subject <学科>
~~~

不要手动向 page.tsx 增加 import、条件分支或知识点列表。registry.ts 会自动发现目录。

### 平台 Infra 任务

只有用户明确要求平台级功能时才可修改共享文件：

- app/page.tsx
- app/knowledge/registry.ts
- app/knowledge/types.ts
- app/globals.css
- scripts/
- 构建配置或依赖

平台 Infra 与知识点内容应分开提交。

## 单个知识点内的文件职责

- manifest.ts：ID、标题、搜索、年级、目标和知识关系。
- Demo.tsx：互动演示入口，必须 default export。
- styles.module.css：当前知识点局部样式。
- README.md：该知识点的设计与维护说明。
- logic.ts：纯计算和模拟逻辑。
- logic.test.ts：复杂计算测试。
- data.ts：静态知识数据。
- components/：当前知识点私有子组件。
- assets/：当前知识点私有资源。

除现有历史样式的最小修复外，不要把知识点专属 CSS 写进 app/globals.css。

## 强制边界

- 不调用 Agent 作为网页运行时。
- 不添加 API、密钥、数据库、登录或网络请求。
- 不修改其他知识点。
- 不修改 package.json 或锁文件来解决单个知识点问题。
- 不复制同一种 UI 到所有学科；表达方式必须服从知识内容。
- 不覆盖用户现有的无关改动。

## 执行顺序

1. 读取目标和相关文档。
2. 创建或定位唯一知识点目录。
3. 先完成 manifest.ts 和 README.md。
4. 在 Demo.tsx 实现最小可用互动。
5. 在同目录补逻辑、数据、组件和局部样式。
6. 运行知识点校验。
7. 运行 Lint 和生产构建。
8. 检查 Git 变更范围，只保留当前任务文件。

必须运行：

~~~bash
npm run knowledge:check
npm run lint
npm run build
git diff --check
~~~

## 交付说明

Agent 完成后应报告：

- 修改的知识点 ID
- 新增或修改了哪些目录内文件
- 核心交互和学习目标
- 验证结果
- 是否触及共享文件；如触及，说明必要性

不得声称已经推送、部署或发布，除非用户明确要求且该操作确实完成。
