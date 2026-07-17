# FPS Room Shooter Demo

一个简单的第一视角房间射击 Demo。为了适合教学展示，敌人设计成训练机器人 / 靶机，没有血腥表现。

## 启动

从 KIDVIBE 根目录启动静态服务：

```bash
cd /Users/yitongli/Documents/kid_vibe
python3 -m http.server 4000
```

打开：

```text
http://localhost:4000/FPS_Room_Shooter_Demo/
```

## 操作

- 点击画面：进入鼠标控制
- 鼠标移动：转向
- WASD：移动
- Shift：冲刺
- 鼠标左键 / 空格：射击
- R：重新开始
- Esc：退出鼠标锁定

## 说明

这是 Canvas 2.5D raycasting Demo：房间墙面、敌人投影、遮挡、准星命中、机器人巡逻、玩家血量和弹药都在前端完成。
