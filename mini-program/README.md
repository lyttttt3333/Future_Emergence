# 小程序 Vibe Studio

从 Kid Vibe 母版复制出的独立小程序工作台。平台界面本身是 React/HTML，但每个作品都是可直接导入微信开发者工具的真实小程序工程。左侧展示 `app.json`、`project.config.json`、WXML、WXSS 与 Page JS，中间把 Prompt 拆成可执行节点，最右侧固定显示 390 × 844 本地兼容预览。

本副本使用独立目录、端口和 tmux socket，不修改原 Kid Vibe 平台，也不占用之前网页预览的 `3000` 端口。

## 后端架构兼容性

- tmux 常驻 Claude Code worker 的实现保持不变。
- Prompt 问卷、任务队列、结果文件与 ACK 的 file-as-communication 协议保持不变。
- 项目磁盘存储、活动日志、不可变版本归档和素材目录保持不变。
- AI 只编辑 `pages/index/index.wxml`、`index.wxss` 和 `index.js`；工程配置由后端确定性生成。
- 本地预览直接解释这些真实文件；桌面官方预览通过 CLI 打开同一个项目，不上传、不发布代码。

## 使用的技术

- 前端：React + vinext
- Web 后端：FastAPI + SSE
- Agent Harness：tmux 中常驻的 Claude Code stream-json 进程（Full Access 文件任务模式）
- 模型接口：DeepSeek 官方 Anthropic 兼容接口
- 主模型：`deepseek-v4-pro[1m]`；轻量与子 Agent 模型：`deepseek-v4-flash`

DeepSeek API Key 只保存在被 Git 忽略的 `backend/.env`，不会发送到浏览器或提交到仓库。每个 worker 启动时会生成同样被忽略的项目本地 `.claude/settings.local.json`，确保框架配置优先于用户级 Claude 设置。

## 快速启动

需要 Node.js 22.13+、Python 3.10+、tmux，并且已经安装、配置好 Claude Code。

```bash
./scripts/setup.sh
```

后端通过下面的本机配置调用 Claude Code：

```dotenv
CLAUDE_CLI=claude
CLAUDE_MODEL=deepseek-v4-pro[1m]
CLAUDE_TIMEOUT_SECONDS=300
CLAUDE_MAX_TURNS=100
CLAUDE_EFFORT=low
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的-DeepSeek-API-Key
```

然后同时启动前后端：

```bash
./scripts/start.sh
```

浏览器访问 `http://localhost:3100`，Agent 后端位于 `http://127.0.0.1:8100`。Claude Code 未安装时，网页和内置手机预览仍可打开，并会显示配置提醒。

### 切换到 Kimi

框架同时识别 Kimi Code 和 Kimi 开放平台；更适合当前 Claude Code Harness 的是 Kimi Code 会员 Key：

```dotenv
ANTHROPIC_BASE_URL=https://api.kimi.com/coding/
ANTHROPIC_API_KEY=你的-Kimi-Code-Key
CLAUDE_MODEL=kimi-for-coding
ANTHROPIC_MODEL=kimi-for-coding
ANTHROPIC_DEFAULT_OPUS_MODEL=kimi-for-coding
ANTHROPIC_DEFAULT_SONNET_MODEL=kimi-for-coding
ANTHROPIC_DEFAULT_HAIKU_MODEL=kimi-for-coding
CLAUDE_CODE_SUBAGENT_MODEL=kimi-for-coding
CLAUDE_EFFORT=high
CLAUDE_CODE_EFFORT_LEVEL=max
CLAUDE_CODE_AUTO_COMPACT_WINDOW=262144
ENABLE_TOOL_SEARCH=false
```

`kimi-for-coding` 是 Kimi Code 第三方工具的稳定模型 ID，会自动跟随最新 Coding 模型。若使用按量计费的 Kimi 开放平台 Key，则使用 `https://api.moonshot.cn/anthropic`，并显式选择 `kimi-k2.7-code`（编码、仅思考模式）或 `kimi-k2.6`（通用、多模态、支持思考与非思考）。两类 Key 与 Base URL 不能混用。

修改 `backend/.env` 后重启服务即可；worker 会依据供应商、模型和密钥指纹自动重建，不需要修改业务代码。

本项目定位为本机个人实验界面。不要部署成多人服务或共享 Coding Plan 凭据。

如果电脑上有多个 Python，可指定版本：

```bash
PYTHON_BIN=/path/to/python3.12 ./scripts/setup.sh
```

## 交互流程

1. 每次新打开工作台都会创建一个新的空白项目，不自动载入以前生成的作品。
2. 在中间输入作品 Prompt，或点击“标准测试 Prompt”标签一键填入已验证的少儿单词闯关需求；也可以上传最多 12 个角色图、草图或需求文档。
3. 点击“分析并拆解”只生成构建路线，不写任何代码。
4. 路线覆盖页面结构、视觉样式、互动逻辑和运行检查，标题与说明会结合当前作品。
5. 点击节点后，可以在右侧修改本步目标；只有主动点击“运行节点”才会写文件。
6. 左侧始终显示完整的小程序工程文件；三个页面文件在节点运行并真实落盘后变为实色和绿色对号。
7. 右侧实时列出后端固定步骤与 Claude Thinking、Read、Write、Edit、Bash 等真实阶段，不显示不可预测的百分比。
8. 目标文件稳定落盘 500ms 后立即返回源码；Claude 的最终回复和越界检查继续在后台完成。
9. 三个页面文件都完成后，最后的预览节点才会解锁，并生成 `/p/{作品编号}` 本地解释预览链接。
10. 完成预览检查时，Python 后端将完整作品原子归档为 `v000`；它不依赖模型执行复制。
11. 作品完成后，可以点击“开始第 1 轮修改”；也可以直接在上方输入修改意见，提交时会自动识别为下一轮修改。
12. 修改规划会先审阅三个现有文件；需要修改的文件显示红框与红色叹号，无需修改的文件会直接审阅通过。
13. 只有逐个运行需要修改的节点时，对应旧文件才会被新版本覆盖；完成后红色警告恢复成绿色对号。
14. 修改完成并通过预览后归档为 `v001`、`v002`；左侧“小程序版本”中的每个不可变版本都可单独打开。

修改轮次保存在当前工作台会话中。刷新或重新打开工作台会主动开始另一个空白项目，避免旧作品意外出现在首次界面。工作台采用整页纵向滚动，顶部栏保持可见；文件树、节点图和检查器会随内容自然增高。

右侧浏览器画面是受限的 WXML/WXSS/Page JS 兼容解释器，适合快速查看布局、数据绑定、`setData` 和常见事件，不等价于完整微信运行时。最终效果以微信开发者工具或真机为准。

### 双预览（不发布）

1. 右侧兼容预览直接读取真实 WXML、WXSS 和 Page JS，快速展示布局、数据与常见事件。
2. 安装并登录[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)，在工具设置里开启服务端口。
3. 完成三个页面节点和预览节点后，点击“在微信开发者工具打开”；平台调用官方 CLI 打开同一个本地项目，不要求扫码，也不执行上传或发布。
4. 两边使用同一份源码，但浏览器解释器不是完整微信运行时，组件细节和部分 wx API 可能不同；最终以开发者工具为准。

材料会保存在当前作品的 `backend/generated_projects/{作品编号}/materials/`，清单位于 `.kid-vibe/materials.json`。Agent 收到的是真实本机路径和小程序根路径，用户可在 Prompt 中点名素材。素材在重新规划和后续修改轮次中持续保留，归档正式版本时也会复制到对应 `vNNN/materials/`。

核心接口分成三个阶段：`/api/workflow/plan` 创建隐藏问卷；`/api/workflow/step` 让 Claude Code 直接创建或修改目标文件；`/api/workflow/finalize` 校验并原子归档完整版本。代码不经过终端 JSON。worker 会在后台恢复任何非目标站点文件的越界修改。

每个作品目录都有 `.kid-vibe/`：其中保存项目元数据、模板、当前请求、历史问卷、所有任务单、运行队列和简短结果。FastAPI 会为每个项目启动一个 `kid-vibe-*` tmux session，里面的 Claude Code 使用 `stream-json` 持续接收多轮任务；同一项目复用相同 PID 和 `session_id`，FastAPI 重载后 tmux 仍继续运行。磁盘文件仍是最终真实状态。

tmux 只消除 CLI 重复启动和重复建会话的开销。实际生成速度仍受 GLM 推理与 Read/Write 工具回合影响；复杂节点可能需要几十秒。后端会以目标文件是否真实落盘为成功标准，缺失文件时自动把同一任务续跑一次。

正式版本保存在 Claude 当前工作目录之外的 `backend/project_versions/{作品编号}/vNNN/`。每个版本包含完整小程序源码、该版本使用的素材快照与 `manifest.json`，记录父版本、需求、SHA-256 和文件大小。相同内容和素材不会重复归档；只重新审阅不会增加版本号。

执行阶段可通过 `GET /api/projects/{作品编号}/activity` 查看，历史版本列表通过 `GET /api/projects/{作品编号}/versions` 查看，历史预览地址为 `/api/projects/{作品编号}/versions/{版本号}/preview`。

后端会把每次“分析 Prompt”和“运行文件节点”的 latency 追加到对应项目的 `.kid-vibe/latency.jsonl`。前端会传入真实点击时间，记录中包含点击到首次确认落盘的 `to_disk_ms`、完整请求的 `total_ms`，以及 tmux 队列等待、模型执行、worker 总耗时和工具回合数。可访问 `GET /api/projects/{作品编号}/latency?limit=100` 查看明细。

## 主要目录

```text
app/                    网页界面
backend/app.py          FastAPI 桥接、工作流接口与 latency 查询
backend/agent_service.py Claude Code CLI Harness + GLM
backend/claude_worker.py tmux 内的常驻 stream-json worker
backend/generated_projects/ AI 生成的真实作品文件
  └── {project}/.kid-vibe/ 任务模板、问卷、执行历史与 latency.jsonl
  └── {project}/materials/ 当前作品跨轮次保留的本地素材
backend/project_versions/ 后端原子归档的不可变小程序源码版本
scripts/setup.sh        安装依赖
scripts/start.sh        同时启动前后端
```

## 可调整配置

后端配置位于 `backend/.env`：

- `CLAUDE_CLI`：Claude Code 命令，默认 `claude`
- `CLAUDE_MODEL`：Claude Code 使用的模型，当前为 `deepseek-v4-pro[1m]`
- `ANTHROPIC_BASE_URL`：DeepSeek 的 Anthropic 兼容入口
- `ANTHROPIC_AUTH_TOKEN`：DeepSeek API Key，仅保存在被 Git 忽略的本机 `.env`
- `CLAUDE_TIMEOUT_SECONDS`：单次模型调用超时，默认 300 秒
- `CLAUDE_MAX_TURNS`：单个任务最多工具回合，默认 100（完成后会提前退出）
- `CLAUDE_EFFORT`：模型工作强度，默认 `low` 以降低教学节点延迟
- `FRONTEND_ORIGIN`：默认 `http://localhost:3100`
- `MAX_UPLOAD_MB`：单个材料大小限制，默认 10 MB
- `WECHAT_APP_ID`：微信小程序 AppID；扫码真机预览需要
- `WECHAT_DEVTOOLS_CLI`：可选，自定义微信开发者工具 CLI 路径
- `WECHAT_DEVTOOLS_PORT`：微信开发者工具本地服务端口，默认 9420

如需修改后端地址，可把根目录 `.env.example` 复制成 `.env.local`，再设置 `NEXT_PUBLIC_AGENT_API_URL`。
