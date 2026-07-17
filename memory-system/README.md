# 联想记忆教练

这是一个本地运行的小软件。你粘贴学习材料后，它会自动识别材料类型，选择合适的记忆策略，并输出简洁的“怎么记”和“拓展”。

当前支持的策略路由：

- 英语单词/外语词汇：词根词缀、同根词族、同主题/同类词、同学段/同难度词、发音联想、易混词对比。
- 化学元素/周期表：先限定学习范围；中小学默认前20号元素，用顺口溜、4组分段和符号核对。
- 数字/日期/编号：数字分组、形象钩子、故事链、校验回忆。
- 古文/课文背诵：句意画面、关键词锚点、首字提示、节奏朗读、遮挡回忆。
- 理论概念/论文笔记：层级结构、因果链、对比表、例子锚点。
- 列表/流程/分类：组块化、地点桩、首字串联、流程复述。

## 使用方法

1. 打开 `config.json`，把 `api_key` 改成你的 DeepSeek API Key。

```json
{
  "provider": "deepseek",
  "api_key": "YOUR_DEEPSEEK_API_KEY",
  "base_url": "https://api.deepseek.com/chat/completions",
  "model": "deepseek-chat",
  "agent_mode": "pipeline",
  "temperature": 0.35,
  "max_tokens": 2200
}
```

2. 启动软件：

```powershell
python .\app.py
```

3. 在浏览器打开：

```text
http://127.0.0.1:8765
```

## 不配置 API Key 时

软件也能运行，但会使用本地规则生成一个基础版记忆方案。配置 DeepSeek 后，输出会更智能、更贴合材料。

## 历史记录

每次生成后，材料和方案会保存到本地 `history.json`，页面左侧会按识别出的科目自动分组，并显示材料类型。历史栏支持进入删除模式，选择多条记录后确认删除。这个文件已加入 `.gitignore`。

## 内容索引库

首页会读取 `knowledge_index.json`，以“年级/学科/主题树”和“知识图谱”两种方式展示内容索引。点击任意知识点会自动进入记忆工作台，把标准材料填入输入框，再点击“生成记忆方法”即可得到记忆策略。

当前索引已由 HuggingFace 数据集 `lhpku20010120/K12-KGraph` 转换生成，源文件保存在 `knowledge_source/k12_kgraph`。转换器是 `import_k12_kgraph.py`，重新生成索引时运行：

```powershell
python .\import_k12_kgraph.py
```

索引字段结构：`grade`、`grade_label`、`subject`、`theme_path`、`title`、`summary`、`content`、`keywords`、`related`。其中 `content` 是真正送入记忆 Agent 的材料正文。

## 复习提醒

每条历史记录都会按遗忘曲线显示下次复习时间。默认间隔为：5分钟、30分钟、1天、2天、4天、7天、15天、30天。点击历史记录里的“完成复习”后，会自动推进到下一次复习时间。

## 调整模型

如果你想使用 DeepSeek 其他兼容模型，修改 `config.json` 里的 `model` 即可。

## Agent 模式

`agent_mode` 默认为 `pipeline`，后台会按“知识属性识别 -> 掌握水平判定 -> 策略规划 -> 联想设计 -> 质量检验 -> 必要时修正 -> 审校输出”多阶段生成。  
如果你想省 token 或提高速度，可以改成 `single`，后台会退回单次提示词生成。
