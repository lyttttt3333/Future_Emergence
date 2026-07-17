param(
  [string]$Distro = "Ubuntu-24.04",
  [switch]$NoStart
)

$ErrorActionPreference = "Stop"

function Write-Step($Message) {
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Test-Admin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function ConvertTo-BashLiteral([string]$Value) {
  if ($null -eq $Value) { return "''" }
  return "'" + ($Value -replace "'", "'\''") + "'"
}

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

Write-Host "KIDVIBE Windows 一键部署脚本（中国大陆网络优化版）" -ForegroundColor Green
Write-Host "项目目录：$repoRoot"
Write-Host "说明：Windows 裸机不需要预装 Node/npm/Python/tmux；这些会在 WSL Ubuntu 中自动安装。"

Write-Step "检查 WSL"
$wslExists = $false
try {
  & wsl.exe --status *> $null
  $wslExists = $true
} catch {
  $wslExists = $false
}

if (-not $wslExists) {
  if (-not (Test-Admin)) {
    Write-Host "没有检测到 WSL。请右键 PowerShell，选择“以管理员身份运行”，然后重新执行本脚本。" -ForegroundColor Yellow
    exit 1
  }

  Write-Step "安装 WSL 和 $Distro"
  try {
    & wsl.exe --install -d $Distro
  } catch {
    Write-Host "$Distro 安装失败，尝试安装 Ubuntu。" -ForegroundColor Yellow
    & wsl.exe --install -d Ubuntu
  }

  Write-Host ""
  Write-Host "WSL 安装命令已执行。Windows 可能需要重启。" -ForegroundColor Yellow
  Write-Host "重启后请打开一次 Ubuntu，完成用户名和密码初始化，然后回到本目录重新运行：" -ForegroundColor Yellow
  Write-Host "powershell -ExecutionPolicy Bypass -File .\scripts\windows-one-click-install-cn.ps1" -ForegroundColor White
  exit 0
}

Write-Step "检查 Ubuntu 是否已初始化"
try {
  & wsl.exe -e bash -lc "echo WSL_READY" | Out-Null
} catch {
  Write-Host "WSL 已安装，但 Ubuntu 还没有完成初始化。" -ForegroundColor Yellow
  Write-Host "请从开始菜单打开 Ubuntu，设置 Linux 用户名和密码，然后重新运行本脚本。" -ForegroundColor Yellow
  exit 1
}

Write-Step "转换项目路径"
$wslRepo = (& wsl.exe wslpath -a "$repoRoot").Trim()
if (-not $wslRepo) {
  Write-Host "无法把 Windows 路径转换为 WSL 路径。请确认项目目录在本机磁盘中。" -ForegroundColor Red
  exit 1
}
Write-Host "WSL 项目路径：$wslRepo"

$bashRepo = ConvertTo-BashLiteral $wslRepo
$envPrefix = ""

if ($env:DEEPSEEK_API_KEY) {
  $envPrefix += "DEEPSEEK_API_KEY=$(ConvertTo-BashLiteral $env:DEEPSEEK_API_KEY) "
}
if ($env:KIMI_API_KEY) {
  $envPrefix += "KIMI_API_KEY=$(ConvertTo-BashLiteral $env:KIMI_API_KEY) "
}
if ($env:PUBLIC_HOST) {
  $envPrefix += "PUBLIC_HOST=$(ConvertTo-BashLiteral $env:PUBLIC_HOST) "
}

Write-Step "在 Ubuntu 中安装运行环境和项目依赖"
$bootstrapCommand = "cd $bashRepo && ${envPrefix}bash scripts/bootstrap-cn.sh --install-deps --create-env"
& wsl.exe -e bash -lc $bootstrapCommand
if ($LASTEXITCODE -ne 0) {
  Write-Host "部署失败。请把上方错误截图发给维护者。" -ForegroundColor Red
  exit $LASTEXITCODE
}

if (-not $NoStart) {
  Write-Step "一键启动 KIDVIBE"
  $startCommand = "cd $bashRepo && ${envPrefix}bash scripts/start-all.sh"
  & wsl.exe -e bash -lc $startCommand
  if ($LASTEXITCODE -ne 0) {
    Write-Host "启动失败。请把上方错误截图发给维护者。" -ForegroundColor Red
    exit $LASTEXITCODE
  }
}

Write-Host ""
Write-Host "完成。请在 Windows 浏览器打开：" -ForegroundColor Green
Write-Host "http://localhost:3400" -ForegroundColor White
Write-Host ""
Write-Host "如果要停止全部服务：" -ForegroundColor Cyan
Write-Host "wsl -e bash -lc `"cd $wslRepo && bash scripts/stop-all.sh`"" -ForegroundColor White
