# Ski Adventure Assets 使用说明

这是 KIDVIBE 的原创滑雪主题素材包。它参考的是“滑雪逃脱 / 雪崩追逐 / 动物助力 / 单键跳跃翻转”这一类玩法元素，但没有直接复制《Ski Safari / 滑雪大冒险》的截图、角色、商标或原始美术。

## 目录

```text
characters/   滑雪主角姿态
helpers/      企鹅、雪怪、老鹰、雪地摩托等助力元素
items/        星星金币、热可可等收集物
obstacles/    岩石、树桩、冰刺
scenery/      雪坡、小屋、松树、山脉、雪崩、云
ui/           操作提示图标
reference/    设计提炼记录
```

全部素材都是 SVG，天然透明背景，可以直接用于 HTML、Canvas、React、小游戏预览或后续转 PNG。

## Demo 中的相对路径引用方式

`Ski_Adventure_Demo` 会从相邻素材包读取文件，例如：

```text
../Ski_Adventure_Assets/characters/skier_idle.svg
../Ski_Adventure_Assets/helpers/penguin_slide.svg
../Ski_Adventure_Assets/items/star_coin.svg
```

因此推荐从 KIDVIBE 根目录启动静态服务：

```bash
cd /Users/yitongli/Documents/kid_vibe
python3 -m http.server 4000
```

然后打开：

```text
http://localhost:4000/Ski_Adventure_Assets/
http://localhost:4000/Ski_Adventure_Demo/
```

## 版权边界

- 可以用：原创角色、原创企鹅/雪怪/老鹰/雪地摩托、原创雪坡场景。
- 不建议用：原版截图抠图、原版角色 Sven、原版 UI、原版 logo、原版精确关卡画面。
- 推荐表述：`Ski Adventure`、`Snow Rush`、`Avalanche Glide` 这类自有名称。
