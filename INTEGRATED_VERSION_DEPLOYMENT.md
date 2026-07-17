# KIDVIBE Integrated Version 部署手册

这份文档是给“新电脑第一次部署”的人看的。重点不是解释所有代码，而是让人能把 KIDVIBE 的 Home 入口、网页制作平台、小程序制作平台、知识图谱、Agent Workflow 和马里奥 Demo 跑起来。

## 0. Windows 裸机一键部署入口（推荐给普通使用者）

如果部署者是 Windows 电脑，默认假设他什么都没有：

- 没有 Node
- 没有 npm
- 没有 Python
- 没有 tmux
- 没有 Claude Code CLI / Harness
- 没有 WSL Ubuntu

请让他先下载或解压整个 KIDVIBE 项目，然后在项目根目录打开 PowerShell，执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows-one-click-install-cn.ps1
```

这条命令会做这些事：

1. 检查 Windows 是否安装 WSL。
2. 如果没有 WSL，会安装 Ubuntu，并提示重启和初始化用户名密码。
3. 进入 Ubuntu 后安装 `git`、`curl`、`Python`、`tmux`。
4. 从国内镜像下载 Linux 版 Node.js 22，因此不要求 Windows 预装 npm。
5. 配置 npm 镜像：`https://registry.npmmirror.com`。
6. 通过 npm 镜像安装 Claude Code CLI / Harness。
7. 配置 pip 镜像。
8. 安装 `home`、`web`、`mini-program`、`knowledge-graph`、`agent-workflow` 的 npm 依赖；`memory-system` 是 Python 标准库服务，不需要 npm 依赖。
9. 安装 Web / Mini 的 Python 后端依赖。
10. 创建 `.env` 模板。
11. 启动所有本地服务。

如果第一次运行时 Windows 提示需要重启，重启后：

1. 从开始菜单打开一次 Ubuntu。
2. 设置 Ubuntu 用户名和密码。
3. 回到 KIDVIBE 项目根目录，再执行同一条命令：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows-one-click-install-cn.ps1
```

### 0.1 一键部署时顺便注入 DeepSeek API Key

如果已经有 DeepSeek Key，可以在同一个 PowerShell 窗口执行：

```powershell
$env:DEEPSEEK_API_KEY="你的DeepSeekKey"; powershell -ExecutionPolicy Bypass -File .\scripts\windows-one-click-install-cn.ps1
```

脚本会自动把 Key 写入：

```text
web/backend/.env
mini-program/backend/.env
agent-workflow/.env.local
```

### 0.2 一键部署时顺便注入 Kimi API Key

如果使用 Kimi Code：

```powershell
$env:KIMI_API_KEY="你的KimiKey"; powershell -ExecutionPolicy Bypass -File .\scripts\windows-one-click-install-cn.ps1
```

### 0.3 日常启动和停止

第一次部署完成后，日常启动不需要再安装依赖。进入 Ubuntu，在项目目录执行：

```bash
bash scripts/start-all.sh
```

停止全部服务：

```bash
bash scripts/stop-all.sh
```

如果部署在服务器上，或者要让同一局域网 / ZeroTier 里的其它电脑访问，可以指定公开访问地址：

```bash
PUBLIC_HOST=你的服务器IP或域名 bash scripts/start-all.sh
```

例如：

```bash
PUBLIC_HOST=192.168.31.248 bash scripts/start-all.sh
```

### 0.4 中国大陆网络环境说明

本项目使用 Claude Code CLI 作为本地 Agent Harness。它负责本地读写文件、执行命令、组织 coding workflow；模型请求通过 `.env` 指向 DeepSeek / Kimi 等 Anthropic-compatible API，并不要求使用 Anthropic 官方模型。

中国大陆网络环境下，不推荐使用：

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

推荐使用 npm 镜像安装 Harness：

```bash
npm config set registry https://registry.npmmirror.com
npm install -g @anthropic-ai/claude-code
```

上面的一键脚本已经内置这套逻辑。

> 最重要的两个点：
>
> 1. `tmux` 是网页制作 / 小程序制作平台运行 Claude Code 的核心依赖。
> 2. API Key 不要写进代码，要写进各项目的 `.env` / `.env.local` 文件里。

## 1. Integrated Version 包含什么

当前仓库是一个集合体，不是单个前端页面。`home/` 是统一入口页，后面的功能页仍然是各自独立的服务。

| 目录 | 作用 | 本地端口 |
| --- | --- | --- |
| `home/` | 统一 Home 入口页 | `3400` |
| `web/` | 小搭 Studio，网页 / Vibe Coding 制作平台 | 前端 `3500`，后端 `8000` |
| `mini-program/` | 小程序制作平台 | 前端 `3100`，后端 `8100` |
| `knowledge-graph/` | 知识图谱页面 | `3300` |
| `agent-workflow/` | Agent Workflow / 知识卡片案例展示 | `3600` |
| `memory-system/` | 个人知识库 / 联想记忆教练 | `8765` |
| `Mario_Game_Demo/` | 原本的马里奥 Demo 静态网页 | `3900` |
| `Ski_Adventure_Assets/` | 原创滑雪主题透明 SVG 素材包 | `4000/Ski_Adventure_Assets/` |
| `Ski_Adventure_Demo/` | 使用原创素材搭建的滑雪逃脱 Demo | `4000/Ski_Adventure_Demo/` |
| `FPS_Room_Shooter_Demo/` | 第一视角房间射击训练 Demo | `4000/FPS_Room_Shooter_Demo/` |

所以本地完整预览时，通常要开多个终端，把这些服务分别启动。Home 只是把它们组织到一个入口里。

## 2. Claude Code、tmux、API 的关系

网页制作和小程序制作不是直接在浏览器里调用模型。实际链路是：

```text
浏览器页面
  -> Python FastAPI 后端
  -> tmux 持久会话
  -> Claude Code CLI
  -> DeepSeek / Kimi / Anthropic-compatible API
```

这里的 `tmux` 作用很关键：它让 Claude Code 在一个可复用的后台会话里持续工作。没有 `tmux` 时，后端健康检查里会显示 `persistent: false`，生成任务也容易失败。

## 3. Mac OS 部署

### 3.1 安装系统依赖

先安装 Homebrew。如果已经有了，可以跳过：

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

安装 Node、Python、tmux：

```bash
brew install node@22 python tmux
```

确认版本：

```bash
node -v
python3 --version
tmux -V
```

Node 建议使用 22 或更高版本。

### 3.2 安装 Claude Code

推荐使用 Claude Code 官方安装脚本：

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

如果你更习惯 npm，也可以：

```bash
npm install -g @anthropic-ai/claude-code
```

安装后确认命令可用：

```bash
claude --version
which claude
```

如果 `which claude` 没有输出，通常是 shell 的 `PATH` 没刷新。可以重开终端，或执行：

```bash
source ~/.zshrc
```

### 3.3 克隆项目

```bash
git clone https://github.com/lyttttt3333/Future_Emergence.git
cd Future_Emergence
git checkout integrated-version
```

如果分支名还没有拉下来：

```bash
git fetch origin
git checkout -b integrated-version origin/integrated-version
```

### 3.4 安装前端依赖

分别进入这些目录安装依赖：

```bash
cd home && npm install && cd ..
cd web && npm install && cd ..
cd mini-program && npm install && cd ..
cd knowledge-graph && npm install && cd ..
cd agent-workflow && npm install && cd ..
```

滑雪素材包、滑雪 Demo 和 FPS Demo 是静态目录，不需要 `npm install`。

### 3.5 安装 Python 后端依赖

网页制作平台：

```bash
cd web
python3 -m venv .venv
./.venv/bin/pip install -r backend/requirements.txt
cd ..
```

小程序制作平台：

```bash
cd mini-program
python3 -m venv .venv
./.venv/bin/pip install -r backend/requirements.txt
cd ..
```

## 4. Windows 部署

### 4.1 推荐路线：Windows + WSL2 Ubuntu

这个项目强烈建议在 Windows 上通过 WSL2 Ubuntu 跑。原因很简单：`tmux` 是 Linux / Unix 工具，而网页制作和小程序制作平台依赖它来维持 Claude Code 后台会话。

普通 Windows PowerShell 里不是不能跑前端，但这条链路里的 `tmux + Claude Code + Python 后端` 会更容易出问题。所以救急和稳定使用都推荐 WSL2。

### 4.2 安装 WSL2 Ubuntu

用管理员权限打开 PowerShell。也就是开始菜单搜索 “PowerShell”，右键，选择“以管理员身份运行”。

执行：

```powershell
wsl --install -d Ubuntu
```

如果提示“请求的操作需要提升”，说明你没有用管理员权限打开 PowerShell。

如果提示“无效的分布列表”，先查看可用系统：

```powershell
wsl --list --online
```

然后选择列表里存在的 Ubuntu，例如：

```powershell
wsl --install -d Ubuntu-24.04
```

安装后重启电脑，打开 Ubuntu，设置 Linux 用户名和密码。

### 4.3 在 Ubuntu 里安装依赖

下面命令都在 Ubuntu 终端里执行，不是在 Windows PowerShell 里执行。

```bash
sudo apt update
sudo apt install -y git curl build-essential python3 python3-venv python3-pip tmux
```

安装 Node 22，推荐用 nvm：

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22
node -v
```

安装 Claude Code：

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

确认：

```bash
claude --version
tmux -V
```

然后按 Mac OS 的 `3.3` 到 `3.5` 步骤 clone 项目、安装 npm 依赖和 Python 依赖。

### 4.4 Windows 浏览器怎么访问 WSL 服务

多数情况下，Windows 浏览器可以直接打开：

```text
http://localhost:3400
```

如果打不开，再在 Ubuntu 里查看 IP：

```bash
hostname -I
```

假设输出里有 `172.20.10.2`，可以在 Windows 浏览器里打开：

```text
http://172.20.10.2:3400
```

如果仍然打不开，通常是 Windows 防火墙或端口监听地址问题。启动前端时建议使用：

```bash
npm run dev -- --host 0.0.0.0 --port 3400
```

## 5. API 注入：最重要的配置

不要把 API Key 写到代码里，也不要提交 `.env`。正确做法是复制 `.env.example`，然后填自己的 Key。

### 5.1 网页制作平台 API 配置

创建 Web 后端配置：

```bash
cp web/backend/.env.example web/backend/.env
```

如果用 DeepSeek Anthropic-compatible endpoint，编辑 `web/backend/.env`：

```dotenv
CLAUDE_CLI=claude
CLAUDE_MODEL=deepseek-v4-pro[1m]
CLAUDE_TIMEOUT_SECONDS=300
CLAUDE_MAX_TURNS=100
CLAUDE_EFFORT=low

ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的-deepseek-api-key
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max

KID_VIBE_TMUX_SOCKET=kid-vibe-frame
FRONTEND_ORIGIN=http://localhost:3500
MAX_UPLOAD_MB=10
```

注意：`FRONTEND_ORIGIN` 要写网页制作平台前端地址。本集成版默认是 `http://localhost:3500`。

如果用 Kimi Code，则把 DeepSeek 那组换成：

```dotenv
ANTHROPIC_BASE_URL=https://api.kimi.com/coding/
ANTHROPIC_API_KEY=你的-kimi-code-api-key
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

### 5.2 小程序制作平台 API 配置

创建 Mini 后端配置：

```bash
cp mini-program/backend/.env.example mini-program/backend/.env
```

DeepSeek 示例：

```dotenv
CLAUDE_CLI=claude
CLAUDE_MODEL=deepseek-v4-pro[1m]
CLAUDE_TIMEOUT_SECONDS=300
CLAUDE_MAX_TURNS=100
CLAUDE_EFFORT=low

ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的-deepseek-api-key
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max

KID_VIBE_TMUX_SOCKET=mini-vibe-frame
FRONTEND_ORIGIN=http://localhost:3100
MAX_UPLOAD_MB=10

WECHAT_APP_ID=
WECHAT_DEVTOOLS_PORT=9420
```

小程序平台和网页平台要用不同的 `KID_VIBE_TMUX_SOCKET`：

- Web：`kid-vibe-frame`
- Mini：`mini-vibe-frame`

这样两个平台的 Claude Code 后台会话不会撞在一起。

### 5.3 前端 API 地址配置

Web 前端：

```bash
cp web/.env.example web/.env
```

确认 `web/.env` 是：

```dotenv
NEXT_PUBLIC_AGENT_API_URL=http://127.0.0.1:8000
```

Mini 前端：

```bash
cp mini-program/.env.example mini-program/.env
```

确认 `mini-program/.env` 是：

```dotenv
NEXT_PUBLIC_AGENT_API_URL=http://127.0.0.1:8100
```

### 5.4 Agent Workflow API 配置

Agent Workflow 可以复用 `mini-program/backend/.env` 里的 DeepSeek / Kimi Key。它的启动脚本会自动读取。

如果想单独配置，就创建：

```bash
cp agent-workflow/.env.example agent-workflow/.env.local
```

DeepSeek 示例：

```dotenv
DEEPSEEK_API_KEY=你的-deepseek-api-key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
```

## 6. 启动顺序

建议每个服务开一个终端。先后顺序不是绝对的，但后端最好先启动。

### 6.1 启动 Web 后端

```bash
cd web
./.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

### 6.2 启动 Web 前端

```bash
cd web
npm run dev -- --host localhost --port 3500
```

### 6.3 启动 Mini 后端

```bash
cd mini-program
./.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8100
```

### 6.4 启动 Mini 前端

```bash
cd mini-program
npm run dev -- --host localhost --port 3100
```

### 6.5 启动知识图谱

```bash
cd knowledge-graph
npm run dev -- --host localhost --port 3300
```

### 6.6 启动 Agent Workflow

```bash
cd agent-workflow
npm run dev -- --host localhost --port 3600
```

### 6.7 启动个人知识库 / 联想记忆教练

```bash
cd memory-system
python3 app.py 8765
```

打开：

```text
http://localhost:8765
```

如果要让同一局域网或临时公网 tunnel 访问，可以这样启动：

```bash
cd memory-system
MEMORY_SYSTEM_HOST=0.0.0.0 python3 app.py 8765
```

### 6.8 启动马里奥 Demo

```bash
cd Mario_Game_Demo
python3 -m http.server 3900
```

### 6.9 启动滑雪素材包、滑雪 Demo 和 FPS Demo

滑雪素材包、滑雪 Demo 和 FPS Demo 都可以从 KIDVIBE 仓库根目录启动一个静态服务：

```bash
cd /Users/yitongli/Documents/kid_vibe
python3 -m http.server 4000
```

打开：

```text
http://localhost:4000/Ski_Adventure_Assets/
http://localhost:4000/Ski_Adventure_Demo/
http://localhost:4000/FPS_Room_Shooter_Demo/
```

### 6.10 启动 Home 入口

```bash
cd home
npm run dev -- --host localhost --port 3400
```

最后打开：

```text
http://localhost:3400
```

## 7. tmux 检查和排错

### 7.1 检查 tmux 是否安装

```bash
tmux -V
```

如果 Mac 上没有：

```bash
brew install tmux
```

如果 Ubuntu / WSL 上没有：

```bash
sudo apt install -y tmux
```

### 7.2 看后台会话

普通查看：

```bash
tmux ls
```

查看 Web 平台专用 socket：

```bash
tmux -L kid-vibe-frame ls
```

查看 Mini 平台专用 socket：

```bash
tmux -L mini-vibe-frame ls
```

如果平台正在生成内容，你一般会看到类似 `kid-vibe-xxx` 或 `mini-vibe-xxx` 的会话。

### 7.3 清理卡住的后台会话

只有在确认没有任务正在跑的时候再清理。

清理 Web：

```bash
tmux -L kid-vibe-frame kill-server
```

清理 Mini：

```bash
tmux -L mini-vibe-frame kill-server
```

然后重启对应 Python 后端。

### 7.4 后端健康检查

Web 后端：

```bash
curl http://127.0.0.1:8000/api/health
```

Mini 后端：

```bash
curl http://127.0.0.1:8100/api/health
```

理想状态里要看到：

```json
{
  "ok": true,
  "configured": true,
  "persistent": true
}
```

含义：

- `ok: true`：后端活着。
- `configured: true`：API Key / 模型配置读到了。
- `persistent: true`：tmux 可用，Claude Code 可以放进持久会话。

如果 `configured: false`，优先检查 `.env` 里的 API Key。

如果 `persistent: false`，优先检查 `tmux -V`。

## 8. Cloudflare 临时公网访问

如果只是救急展示，可以用 Cloudflare Quick Tunnel。它不需要提前买域名，但临时 URL 会变，不适合长期稳定教学。

安装 cloudflared：

```bash
brew install cloudflared
```

Home 临时公网：

```bash
cloudflared tunnel --url http://localhost:3400 --no-autoupdate
```

如果要让外网访问网页制作平台，还要分别给前端和后端开 tunnel。例子：

```bash
cloudflared tunnel --url http://127.0.0.1:8000 --no-autoupdate
cloudflared tunnel --url http://localhost:3500 --no-autoupdate
```

然后启动 Web 前端时，把后端公网 URL 注入进去：

```bash
cd web
NEXT_PUBLIC_AGENT_API_URL=https://你的-web-backend.trycloudflare.com npm run dev -- --host localhost --port 3500
```

Mini 同理：

```bash
cloudflared tunnel --url http://127.0.0.1:8100 --no-autoupdate
cloudflared tunnel --url http://localhost:3100 --no-autoupdate

cd mini-program
NEXT_PUBLIC_AGENT_API_URL=https://你的-mini-backend.trycloudflare.com npm run dev -- --host localhost --port 3100
```

注意：Quick Tunnel 在多人同时访问时可能卡顿或偶发 `fetch failed`。如果要 5 台以上电脑稳定使用，建议用本地局域网、正式域名 + 固定服务器，或者至少减少实时轮询频率。

## 9. 常见问题

### Q1：Windows 可以不装 WSL 吗？

如果只看 Home 或静态页面，理论上可以不用。但如果要运行网页制作 / 小程序制作里的 Claude Code Agent，建议必须用 WSL2 或一台 Linux 服务器，因为 `tmux` 是核心依赖。

### Q2：一定要本地跑 Claude Code 吗？

当前这套代码的设计是本地 Python 后端调用本地 `claude` CLI，再通过 API Key 连接模型服务。所以需要本地或服务器上安装 Claude Code CLI。

如果以后要改成“纯远程 Agent 服务”，可以把 Python 后端和 Claude Code 放到服务器上，本地浏览器只访问网页。那时用户电脑不需要 tmux 和 Claude Code，但服务器需要。

### Q3：API Key 应该放在哪里？

至少放这两个文件：

```text
web/backend/.env
mini-program/backend/.env
```

如果 Agent Workflow 不想复用 Mini 配置，再放：

```text
agent-workflow/.env.local
```

不要提交这些文件。

### Q4：网页显示“API 没有启动”怎么办？

按顺序查：

1. Python 后端有没有开：`curl http://127.0.0.1:8000/api/health`
2. 前端 `.env` 的 `NEXT_PUBLIC_AGENT_API_URL` 有没有指向正确后端。
3. 后端 `.env` 的 `FRONTEND_ORIGIN` 有没有写正确前端地址。
4. `configured` 是否为 `true`。
5. `persistent` 是否为 `true`。

### Q5：tmux 会不会吃很多 CPU？

`tmux` 本身很轻。真正吃 CPU / 内存的是多个 Claude Code 任务同时运行、文件读写、构建预览和轮询。20 个真实并发时，主要压力一般来自 Claude Code 进程和前后端轮询，不是 tmux。

## 10. 给维护者的 Git 提交建议

这个 Integrated Version 分支建议只提交：

```bash
git add home memory-system scripts INTEGRATED_VERSION_DEPLOYMENT.md
git commit -m "Integrated Version"
git push -u origin integrated-version
```

如果工作区里还有其它修改，不要使用：

```bash
git add -A
```

因为这样会把所有临时实验、生成文件和未确认改动一起推上去。

## 11. 参考

- Claude Code 官方安装文档：<https://docs.anthropic.com/en/docs/claude-code/setup>
