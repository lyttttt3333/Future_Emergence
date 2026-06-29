# 小搭：少儿 Vibe Coding Agent Frame

一个用图形化节点工作流教授 Vibe Coding 的交互式工作台。它不是“输入一句话自动代做”的聊天窗口：左侧始终显示真实项目目录，中间把 Prompt 拆成可执行节点，右侧负责检查节点和查看刚落盘的源码。它不展示终端，也不开放任意 Shell 或 Tool Call；Agent 只能写入三个白名单文件。

## 使用的技术

- 前端：React + vinext
- Web 后端：FastAPI + SSE
- Agent 框架：AgentScope `DialogAgent`
- 模型接口：DeepSeek 官方 OpenAI 兼容 API
- 默认模型：`deepseek-v4-flash`

API Key 只保存在 Python 后端，不会发送到浏览器。

## 快速启动

需要 Node.js 22.13+ 和 Python 3.10+。

```bash
./scripts/setup.sh
```

打开 `backend/.env`，填写自己的 DeepSeek API Key：

```dotenv
DEEPSEEK_API_KEY=你的真实_Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
```

然后同时启动前后端：

```bash
./scripts/start.sh
```

浏览器访问 `http://localhost:3000`。没有填写 API Key 时，网页仍可打开，并会显示配置提醒。

如果电脑上有多个 Python，可指定版本：

```bash
PYTHON_BIN=/path/to/python3.12 ./scripts/setup.sh
```

## 交互流程

1. 在中间输入作品 Prompt，也可以在右侧选择最多 5 个象征性材料文件。
2. 点击“分析并拆解”只生成构建路线，不写任何代码。
3. 路线覆盖页面结构、视觉样式、互动逻辑和运行检查，标题与说明会结合当前作品。
4. 点击节点后，可以在右侧修改本步目标；只有主动点击“运行节点”才会写文件。
5. 每次只生成一个文件：`index.html`、`style.css`、`script.js` 会依次真实落盘并出现在左侧目录。
6. 文件写入后，右侧自动打开只读源码；也可以随时从左侧文件树重新打开。
7. 三个文件都完成后，最后的预览节点才会解锁，并生成 `/p/{作品编号}` 链接。
8. 重新分析同一个项目时，Agent 会读取当前文件并在原作品上逐节点继续迭代。

当前生成的是本机链接，只要前后端服务正在运行，就能在同一台电脑上点击打开。若要把链接分享给其他设备，需要再增加公网部署流程。

材料会保存到 `backend/uploads/`。当前按需求只把文件名象征性地告诉 Agent，不解析文件内容。

核心接口分成两个阶段：`/api/workflow/plan` 只分析节点，`/api/workflow/step` 每次只生成并写入一个白名单文件。后端会检查前置文件，避免跳过页面结构直接生成互动逻辑。

## 主要目录

```text
app/                    网页界面
backend/app.py          FastAPI 与 SSE 桥接
backend/agent_service.py AgentScope + DeepSeek
backend/uploads/        本地材料目录
backend/generated_projects/ AI 生成的真实作品文件
scripts/setup.sh        安装依赖
scripts/start.sh        同时启动前后端
```

## 可调整配置

后端配置位于 `backend/.env`：

- `DEEPSEEK_API_KEY`：必填
- `DEEPSEEK_BASE_URL`：默认 `https://api.deepseek.com`
- `DEEPSEEK_MODEL`：默认 `deepseek-v4-flash`
- `FRONTEND_ORIGIN`：默认 `http://localhost:3000`
- `MAX_UPLOAD_MB`：单个材料大小限制，默认 10 MB

如需修改后端地址，可把根目录 `.env.example` 复制成 `.env.local`，再设置 `NEXT_PUBLIC_AGENT_API_URL`。
