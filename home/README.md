# KIDVIBE Home Portal

KIDVIBE 的统一入口页。它把仓库中的平台与作品收拢到一个 Home 页面里，方便老师、学生或展示时从一个地方打开所有内容。

当前主页包含：

- `web`：小搭 Studio，少儿网页 / Vibe Coding 工作台
- `mini-program`：小程序 Vibe Studio，微信小程序原型工作台
- `knowledge-graph`：知识图谱演示工作台
- `agent-workflow`：Agent Workflow 知识案例 / 知识卡片展示
- `memory-system`：个人知识库 / 联想记忆教练
- `Mario_Game_Demo`：KIDVIBE 原本的经典马里奥游戏网页
- `Ski_Adventure_Assets`：原创滑雪主题透明 SVG 素材包
- `Ski_Adventure_Demo`：使用原创素材搭建的滑雪逃脱 Demo
- `FPS_Room_Shooter_Demo`：第一视角房间射击训练 Demo

## 当前架构说明

现在 Home 是一个“统一入口门户”，其它页面仍然是各自独立的小项目：

- Home 自己运行在 `3400`
- 网页制作平台运行在 `3500`，并连接它自己的 Agent 后端
- 小程序制作平台运行在 `3100`，并连接它自己的 Agent 后端
- 知识图谱运行在 `3300`
- Agent Workflow 运行在 `3600`
- 个人知识库 / 联想记忆教练运行在 `8765`
- 原始马里奥 Demo 是静态网页，可以用任意静态服务器运行在 `3900`
- 滑雪素材包、滑雪 Demo 和 FPS Demo 可以从 KIDVIBE 根目录启动静态服务，运行在 `4000`

所以在本地开发阶段，如果只是点链接访问完整功能，相关子项目需要分别启动。

如果后续要做成“一个 server / 一个完整网页”，有两种路线：

1. **轻量整合**：把知识图谱、知识案例展示、马里奥 Demo 这类展示型页面合并进 Home 的路由里。这样它们可以跟 Home 共用一个 server。
2. **深度整合**：把网页制作平台和小程序制作平台也迁进同一个前端项目，再为 Agent 后端做统一代理。这能做到一个入口更像一个产品，但改造量更大。

当前这个文件夹先保证 Home 门户本身是干净、独立、可提交到 GitHub 的。

完整的新电脑部署说明见仓库根目录：

```text
INTEGRATED_VERSION_DEPLOYMENT.md
```

Windows 裸机推荐直接从仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows-one-click-install-cn.ps1
```

该脚本会在 WSL Ubuntu 中自动安装 Node/npm、Python、tmux、Claude Code CLI / Harness 和项目依赖。

## 本地启动

```bash
npm install
npm run dev -- --port 3400
```

打开 <http://localhost:3400/>。

## 配置平台链接

本地默认链接：

```dotenv
NEXT_PUBLIC_WEB_PLATFORM_URL=http://localhost:3500
NEXT_PUBLIC_MINI_PROGRAM_PLATFORM_URL=http://localhost:3100
NEXT_PUBLIC_KNOWLEDGE_GRAPH_URL=http://localhost:3300
NEXT_PUBLIC_AGENT_WORKFLOW_URL=http://localhost:3600
NEXT_PUBLIC_MEMORY_SYSTEM_URL=http://localhost:8765
NEXT_PUBLIC_MARIO_DEMO_URL=http://localhost:3900
NEXT_PUBLIC_SKI_ADVENTURE_ASSETS_URL=http://localhost:4000/Ski_Adventure_Assets/
NEXT_PUBLIC_SKI_ADVENTURE_DEMO_URL=http://localhost:4000/Ski_Adventure_Demo/
NEXT_PUBLIC_FPS_ROOM_SHOOTER_URL=http://localhost:4000/FPS_Room_Shooter_Demo/
```

线上部署主页时，把这些变量改成对应平台或作品的生产地址即可。

核心链接配置集中在：

```text
app/portal-config.ts
```

新增或修改入口时，优先改这个文件。

## GitHub 提交范围

这个文件夹可以作为 KIDVIBE 根仓库里的一个独立目录提交。推荐只提交：

```bash
git add home
git commit -m "Add KIDVIBE home portal"
git push
```

不要提交 `home/node_modules`、`.vinext`、`.wrangler`、`dist` 等生成目录；这些已经在 `home/.gitignore` 里排除了。
