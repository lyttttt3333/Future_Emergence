# Claude Code Entry

Claude Code 在修改本项目之前必须依次读取：

1. README.md
2. CONTRIBUTING.md
3. AGENTS.md
4. app/knowledge/README.md
5. 当前目标知识点的 README.md

单个知识点任务只允许修改 app/knowledge/<target-id>/。新增知识点使用 knowledge:new 生成器，不要修改 page.tsx 或维护中央列表。

完整命令、文件职责、禁止事项和验证流程以 CONTRIBUTING.md 与 AGENTS.md 为准。
