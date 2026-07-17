# 给真人看的部署与使用说明：小搭网页 Vibe Coding 平台

这份 README 是给第一次接手这个项目的人看的。它不假设你熟悉这个代码库，也不假设你知道 Claude Code、WSL、FastAPI 或 vinext 是什么。照着做，你应该能在一台新的 Windows 电脑上把“制作网页”的本地平台跑起来。

## 0. 这个项目是什么？

这是一个给少儿 / 初学者使用的网页 Vibe Coding 工作台。

它不是一个普通聊天窗口，也不是一次性自动生成完整网站的工具。它的工作方式是：

1. 用户输入一个网页想法。
2. 平台先把想法拆成几个可执行节点。
3. 用户逐个点击节点运行。
4. Agent 每次只写一个目标文件。
5. 最后得到一个完整网页项目。

生成网页固定由三个文件组成：

```text
index.html
style.css
script.js
```

平台界面本身是 React / vinext；真正执行代码生成的是后端里的 Claude Code worker。

## 1. 运行后你会看到什么？

默认本地地址：

```text
http://localhost:3000
```

页面里大致有三块：

- 左侧：当前作品文件树，显示 `index.html`、`style.css`、`script.js`。
- 中间：工作流节点，用户逐个运行。
- 右侧：当前节点说明、生成源码、预览链接、Agent 活动记录。

如果页面顶部显示：

```text
Agent 后端未启动
```

通常不是前端坏了，而是 Python 后端没有运行，或者前端找不到后端。

## 2. 项目整体架构

```text
浏览器页面
  ↓
React / vinext 前端，默认 http://localhost:3000
  ↓
FastAPI 后端，默认 http://127.0.0.1:8000
  ↓
tmux 常驻 Claude Code worker
  ↓
Claude Code 读取任务并写入生成项目目录
  ↓
backend/generated_projects/{project_id}/
```

关键目录：

```text
app/                         前端界面
backend/app.py               FastAPI 接口
backend/agent_service.py     调 Claude Code 的主要逻辑
backend/claude_worker.py     tmux 中常驻 worker
backend/generated_projects/  当前生成的网页项目
backend/project_versions/    已归档的不可变版本
backend/.env.example         后端配置模板
scripts/setup.sh             初始化依赖
scripts/start.sh             同时启动前端和后端
```

## 3. Windows 新电脑推荐部署方式

推荐结构：

- Windows 侧：浏览器、文件解压、普通查看。
- WSL2 / Ubuntu 侧：Node.js、Python、tmux、Claude Code、后端服务。

为什么需要 WSL2？

因为后端依赖 `tmux` 来常驻 Claude Code worker。原生 Windows PowerShell 没有这个 Unix 风格 tmux 环境。直接在 WSL2 里跑最稳。

## 4. Windows 侧准备

### 4.1 安装 WSL2

用管理员 PowerShell 执行：

```powershell
wsl --install -d Ubuntu-24.04
wsl --update
```

安装完成后打开 Ubuntu，设置用户名和密码。

### 4.2 准备项目目录

建议把项目放到：

```text
C:\kid-vibe\web
```

然后在 WSL 里进入：

```bash
cd /mnt/c/kid-vibe/web
```

如果你希望文件读写更快，可以放在 WSL 自己的 home 目录：

```bash
mkdir -p ~/kid-vibe
cd ~/kid-vibe
```

然后把项目复制到这里。

## 5. WSL2 / Ubuntu 侧安装基础依赖

进入 Ubuntu 后执行：

```bash
sudo apt update
sudo apt install -y git curl build-essential tmux python3 python3-venv python3-pip
```

检查版本：

```bash
python3 --version
tmux -V
```

Python 需要 3.10 或更高版本。

## 6. 安装 Node.js 22

推荐用 nvm：

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22
```

检查：

```bash
node -v
npm -v
```

`node -v` 应该是 `v22.x`。

## 7. 安装 Claude Code

Claude Code 必须装在 WSL 里，因为后端是在 WSL 中调用 `claude` 命令。

```bash
npm install -g @anthropic-ai/claude-code
claude --version
```

如果 `claude --version` 报找不到命令，先解决 PATH 问题，不要继续往下跑。

## 8. 安装项目依赖

进入项目根目录：

```bash
cd /mnt/c/kid-vibe/web
```

安装前端依赖：

```bash
npm ci
```

创建 Python 虚拟环境：

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
```

以后每次新开终端，如果要手动启动后端，都要先进入项目并激活虚拟环境：

```bash
cd /mnt/c/kid-vibe/web
source .venv/bin/activate
```

## 9. 配置后端 API Key

项目不会自带真实 API Key。第一次部署时复制模板：

```bash
cp backend/.env.example backend/.env
```

编辑配置：

```bash
nano backend/.env
```

也可以用 Windows 记事本打开：

```bash
notepad.exe backend/.env
```

### 9.1 DeepSeek 推荐配置

把 `replace-with-your-deepseek-api-key` 换成真实 key。

```dotenv
CLAUDE_CLI=claude
CLAUDE_MODEL=deepseek-v4-pro[1m]
CLAUDE_TIMEOUT_SECONDS=300
CLAUDE_MAX_TURNS=100
CLAUDE_EFFORT=low

ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=replace-with-your-deepseek-api-key
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max

KID_VIBE_TMUX_SOCKET=kid-vibe-frame
FRONTEND_ORIGIN=http://localhost:3000
MAX_UPLOAD_MB=10
```

这些配置的含义：

- `CLAUDE_CLI=claude`：后端调用的命令名。
- `CLAUDE_MODEL`：主模型。
- `ANTHROPIC_BASE_URL`：Anthropic 兼容 API 地址。
- `ANTHROPIC_AUTH_TOKEN`：DeepSeek API Key。
- `ANTHROPIC_DEFAULT_HAIKU_MODEL`：轻量 / 子任务模型。
- `KID_VIBE_TMUX_SOCKET`：tmux socket 名；web 项目默认是 `kid-vibe-frame`。
- `FRONTEND_ORIGIN`：允许访问后端的前端地址。

### 9.2 Kimi Code 可选配置

如果使用 Kimi Code 会员 Key，可以改成：

```dotenv
ANTHROPIC_BASE_URL=https://api.kimi.com/coding/
ANTHROPIC_API_KEY=replace-with-your-kimi-code-api-key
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

注意：

- DeepSeek 和 Kimi 的 Key、Base URL 不要混用。
- 换供应商后要重启后端。
- 如果 tmux worker 已经启动过，建议杀掉旧 socket 再重启。

```bash
tmux -L kid-vibe-frame kill-server
```

## 10. 配置前端后端地址

默认前端会请求：

```text
http://127.0.0.1:8000
```

默认不需要额外配置。

如果你改了后端端口，需要在项目根目录创建 `.env.local`：

```bash
cp .env.example .env.local
```

然后写：

```dotenv
NEXT_PUBLIC_AGENT_API_URL=http://127.0.0.1:8000
```

如果改成别的端口，也要同步修改 `backend/.env` 里的：

```dotenv
FRONTEND_ORIGIN=http://localhost:3000
```

例如前端开在 `3500`，就要写：

```dotenv
FRONTEND_ORIGIN=http://localhost:3500
```

## 11. 启动项目

### 方式 A：脚本启动

项目根目录执行：

```bash
./scripts/start.sh
```

它会同时启动：

```text
后端：http://127.0.0.1:8000
前端：http://localhost:3000
```

然后在 Windows 浏览器打开：

```text
http://localhost:3000
```

### 方式 B：手动两个终端启动

如果你想更容易看日志，推荐两个终端分开启动。

终端 A：后端。

```bash
cd /mnt/c/kid-vibe/web
source .venv/bin/activate
uvicorn backend.app:app --reload --host 127.0.0.1 --port 8000
```

终端 B：前端。

```bash
cd /mnt/c/kid-vibe/web
npm run dev -- --port 3000
```

浏览器打开：

```text
http://localhost:3000
```

## 12. 验证部署是否成功

### 12.1 验证前端

在浏览器打开：

```text
http://localhost:3000
```

能看到工作台界面，就说明前端启动了。

### 12.2 验证后端

在 WSL 中执行：

```bash
curl http://127.0.0.1:8000/api/health
```

正常结果类似：

```json
{
  "ok": true,
  "agent": "Claude Code",
  "provider": "DeepSeek API",
  "configured": true,
  "persistent": true
}
```

重点看：

- `ok: true`
- `configured: true`
- `persistent: true`

如果 `configured` 是 `false`，一般是 API Key 或模型配置不完整。

如果 `persistent` 是 `false`，一般是 `tmux` 没装好。

### 12.3 验证 Claude Code

```bash
claude --version
tmux -V
```

运行节点后，可以查看是否有 worker session：

```bash
tmux -L kid-vibe-frame ls
```

没有运行任务之前，没有 session 是正常的。

## 13. 正常使用流程

1. 打开 `http://localhost:3000`。
2. 输入网页需求 Prompt。
3. 可以上传素材图片或需求文档。
4. 点击“分析并拆解”。
5. 平台会生成几个节点。
6. 逐个运行节点。
7. Agent 会依次写：
   - `index.html`
   - `style.css`
   - `script.js`
8. 最后运行预览节点。
9. 得到 `/p/{project_id}` 形式的本地预览链接。
10. 如果要继续修改，输入修改要求，再开始下一轮。

生成项目会放在：

```text
backend/generated_projects/{project_id}/
```

正式版本会归档在：

```text
backend/project_versions/{project_id}/v000/
backend/project_versions/{project_id}/v001/
```

## 14. 生成作品的文件结构

一个生成后的网页项目大概是：

```text
backend/generated_projects/studio-xxxx/
  index.html
  style.css
  script.js
  materials/
  .kid-vibe/
```

如果有素材上传，素材会在：

```text
backend/generated_projects/{project_id}/materials/
```

如果已归档版本，版本目录会包含当时的网页文件和素材快照：

```text
backend/project_versions/{project_id}/v000/
  index.html
  style.css
  script.js
  materials/
  manifest.json
```

## 15. 常见问题

### 问题 1：页面显示 Agent 后端未启动

先在 WSL 里查：

```bash
curl http://127.0.0.1:8000/api/health
```

如果 curl 不通，说明后端没开。

启动后端：

```bash
source .venv/bin/activate
uvicorn backend.app:app --reload --host 127.0.0.1 --port 8000
```

如果 curl 通，但页面还是显示未启动，检查：

- 前端是不是跑在 `http://localhost:3000`
- `backend/.env` 的 `FRONTEND_ORIGIN` 是否也是 `http://localhost:3000`
- 前端 `.env.local` 的 `NEXT_PUBLIC_AGENT_API_URL` 是否指向 `http://127.0.0.1:8000`

修改 `.env` 后要重启对应服务。

### 问题 2：后端 health 里 configured 是 false

通常是 API 配置不完整。

检查：

```bash
cat backend/.env
```

确认至少有：

```dotenv
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的真实Key
CLAUDE_MODEL=deepseek-v4-pro[1m]
```

不要把 `replace-with-your-deepseek-api-key` 留在文件里。

### 问题 3：运行节点时报找不到 tmux

安装 tmux：

```bash
sudo apt install -y tmux
```

然后重启后端。

### 问题 4：运行节点时报找不到 claude

Claude Code 没装在 WSL 里，或 PATH 不对。

```bash
npm install -g @anthropic-ai/claude-code
claude --version
```

如果 npm global bin 不在 PATH，把它加入 `~/.bashrc`。

### 问题 5：改了 API Key 但好像还是旧配置

先重启后端。

如果还不行，清掉旧 tmux worker：

```bash
tmux -L kid-vibe-frame kill-server
```

然后重新启动后端。

### 问题 6：Windows 浏览器打不开 localhost

Windows 11 通常可以直接访问 WSL 的 localhost。

如果不行，在 WSL 查 IP：

```bash
hostname -I
```

然后在 Windows 浏览器尝试：

```text
http://WSL_IP:3000
```

如果用了 WSL IP，`backend/.env` 的 `FRONTEND_ORIGIN` 也要跟着改。

### 问题 7：生成很慢

正常。每个节点会让 Claude Code 真实读写文件，还可能包含模型思考、检查和后台收尾。

建议：

- 一次只运行一个节点。
- Prompt 说清楚需求。
- 不要同时开很多作品任务。
- 复杂页面拆成多轮修改。

## 16. 什么文件不能发给别人？

不要分享：

```text
backend/.env
.env.local
任意 .claude/settings.local.json
node_modules/
.venv/
.wrangler/
.vinext/
dist/
build/
```

原因：

- `backend/.env` 里有真实 API Key。
- `.claude/settings.local.json` 可能包含模型供应商和本地配置。
- `node_modules` 和 `.venv` 很大，新电脑应该重新安装。
- 构建缓存不需要交付。

可以分享：

```text
app/
backend/
public/
scripts/
package.json
package-lock.json
README.md
README_FOR_HUMANS.md
backend/.env.example
.env.example
```

如果希望对方看到已有生成作品，也可以分享：

```text
backend/generated_projects/
backend/project_versions/
```

但打包前要确认里面没有真实私密素材。

## 17. 最小可用检查清单

部署完成后，按这个清单确认：

- [ ] `node -v` 是 22.x
- [ ] `python3 --version` 是 3.10+
- [ ] `tmux -V` 正常
- [ ] `claude --version` 正常
- [ ] `backend/.env` 已填真实 API Key
- [ ] `npm ci` 成功
- [ ] `.venv` 已创建
- [ ] `python -m pip install -r backend/requirements.txt` 成功
- [ ] `curl http://127.0.0.1:8000/api/health` 返回 `configured: true`
- [ ] 浏览器能打开 `http://localhost:3000`
- [ ] 页面顶部不再显示“Agent 后端未启动”
- [ ] 能完成一次“分析并拆解”
- [ ] 至少能运行一个节点并看到文件落盘

## 18. 一句话总结

这个项目的核心不是“部署到公网”，而是在新电脑上搭起一个本地 Agent 工作台：

```text
Windows 浏览器打开前端
WSL 跑 Node / Python / tmux / Claude Code
DeepSeek 或 Kimi 提供模型 API
Agent 把网页文件写入 backend/generated_projects
```

只要前端 `3000`、后端 `8000`、Claude Code、tmux 和 API Key 都通了，平台就能正常工作。
