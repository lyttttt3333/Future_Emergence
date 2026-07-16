# 为 Kid Vibe 贡献知识点

本文件是人类贡献者和编码 Agent 共用的完整流程。一个普通贡献的最小单位是：

~~~text
app/knowledge/<knowledge-id>/
~~~

新增知识点时，只增加这个文件夹。主页面通过 import.meta.glob 自动发现 manifest.ts 和 Demo.tsx，不需要手动注册。

## 一、先判断任务类型

### A. 新增一个知识点

只创建并修改 app/knowledge/<new-id>/。

### B. 修改一个已有知识点

只修改 app/knowledge/<existing-id>/。若涉及现有历史样式，可最小范围修改 app/globals.css。

### C. 修改平台 Infra

只有明确要求搜索、加载协议、全局布局、生成器或校验器发生变化时，才修改共享文件。Infra 改动不要和知识点内容混在同一个 PR。

## 二、创建知识点目录

在 knowledge-graph 目录运行：

~~~bash
npm run knowledge:new -- \
  --id lever \
  --title 杠杆实验室 \
  --subject 物理 \
  --icon ⚖ \
  --keywords 杠杆,力臂,平衡
~~~

ID 要求：

- 使用英文小写 kebab-case
- 在项目中唯一
- 稳定，不跟随中文标题变化
- 示例：lever、water-cycle、chemical-bond

生成后的标准结构：

~~~text
app/knowledge/lever/
├── manifest.ts          必需：搜索、展示和知识关系元数据
├── Demo.tsx             必需：默认导出的互动演示组件
├── styles.module.css    必需：当前知识点局部样式
├── README.md            必需：当前知识点的设计与维护说明
├── logic.ts             可选：计算、模拟和纯函数
├── logic.test.ts        可选：复杂计算测试
├── data.ts              可选：词表、题目和静态数据
├── types.ts             可选：当前知识点私有类型
├── components/          可选：当前知识点子组件
└── assets/              可选：通过 import 引入的图片或 SVG
~~~

这些可选文件仍然必须留在当前知识点目录内。

## 三、填写 manifest.ts

完整示例：

~~~ts
import type { KnowledgeManifest } from "../types";

export default {
  id: "lever",
  title: "杠杆实验室",
  subtitle: "拖动力和支点，观察力矩如何达到平衡",
  subject: "物理",
  icon: "⚖",
  color: "#8b5e34",
  soft: "#f6eee5",
  keywords: ["杠杆", "力矩", "支点", "力臂", "平衡"],
  grade: ["小学高年级", "初中"],
  objectives: ["理解力矩", "比较动力臂和阻力臂"],
  relations: {
    prerequisites: ["force"],
    related: ["balance"],
    next: ["torque"],
  },
} satisfies KnowledgeManifest;
~~~

字段职责：

| 字段 | 是否必需 | 作用 |
| --- | --- | --- |
| id | 是 | 与文件夹名称完全一致 |
| title | 是 | 搜索结果和面板标题 |
| subtitle | 是 | 一句话说明学习任务 |
| subject | 是 | 学科分类 |
| icon | 是 | 快捷入口图标 |
| color / soft | 是 | 入口强调色和浅背景色 |
| keywords | 是 | 搜索关键词 |
| grade | 推荐 | 适用年级 |
| objectives | 推荐 | 可观察的学习目标 |
| relations.prerequisites | 推荐 | 前置概念 ID |
| relations.related | 推荐 | 同层相关概念 ID |
| relations.next | 推荐 | 后续概念 ID |
| order | 可选 | 需要固定入口顺序时使用；未填写的排在后面 |

关系可以先指向尚未实现的 ID，后续贡献对应知识点时会自然连接。

## 四、实现 Demo.tsx

Demo.tsx 必须：

- 使用 default export
- 需要状态或事件时在第一行声明 "use client"
- 根据知识本身选择表达方式，不机械复制通用卡片
- 同时考虑鼠标、触摸和键盘操作
- 让数值、公式、状态或因果反馈保持同步
- 把复杂纯计算拆到同目录 logic.ts
- 使用同目录 styles.module.css

推荐表达：

- 物理：可拖动物体、受力箭头、实时公式
- 数学：参数控制、图像、高亮推导
- 英语：可展开词根树、词形关系
- 生物：组合棋盘、概率、过程动画
- 地理：时间轴、空间流向、对比模型
- 化学：安全的模拟实验、现象和方程式

## 五、编写当前知识点 README.md

每个知识点自己的 README.md 至少写明：

~~~markdown
# 知识点标题

- ID：
- 学科：
- 适用年级：
- 状态：草稿 / 可评审 / 完成

## 学习目标

## 核心交互

## 计算或知识依据

## 知识关系

## 已知限制
~~~

这里写当前知识点的设计事实，不要重复整个平台的贡献规则。

## 六、禁止事项

普通知识点贡献不要修改：

- app/page.tsx
- app/knowledge/registry.ts
- app/knowledge/types.ts
- 其他知识点目录
- package.json、package-lock.json
- vite.config.ts、next.config.ts

不要添加：

- Agent 运行时
- API Key 或环境密钥
- fetch、axios、WebSocket、EventSource
- 数据库或登录
- 远程字体、远程图片等运行时依赖

如果确实需要共享能力，先把它定义为单独的 Infra 任务。

## 七、本地开发和验证

启动：

~~~bash
npm run dev -- --port 3200
~~~

开发过程中先检查知识点合同：

~~~bash
npm run knowledge:check
~~~

提交前必须全部通过：

~~~bash
npm run knowledge:check
npm run lint
npm run build
git diff --check
~~~

检查变更范围：

~~~bash
git diff --name-only
~~~

新增单个知识点时，业务文件应该只出现在 app/knowledge/<id>/。不要顺手格式化或重写无关文件。

## 八、PR 规则

一个知识点一个 PR。PR 说明包括：

- 面向年龄或年级
- 核心学习目标
- 选择这种交互形式的原因
- 已实现的操作与反馈
- 前置、相关和后续知识关系
- 验证命令结果

若 PR 同时包含平台 Infra 与知识点内容，请拆分后再提交。
