# Ski Adventure Demo

原创滑雪主题 Demo。玩法参考“雪崩追逐、动物助力、单键跳跃翻转”的设计模式，但素材和实现均为 KIDVIBE 原创。

## 启动

请从 KIDVIBE 根目录启动静态服务，这样 Demo 才能用相对路径读取相邻的素材包：

```bash
cd /Users/yitongli/Documents/kid_vibe
python3 -m http.server 4000
```

打开：

```text
http://localhost:4000/Ski_Adventure_Demo/
```

素材包：

```text
http://localhost:4000/Ski_Adventure_Assets/
```

## 操作

- 空格 / ↑ / W / 点击：跳跃
- 长按：空中翻转
- 收集星星金币加分
- 碰到企鹅、雪怪、老鹰、雪地摩托获得短时能力
- 躲开岩石、树桩、冰刺，不要被雪崩追上
