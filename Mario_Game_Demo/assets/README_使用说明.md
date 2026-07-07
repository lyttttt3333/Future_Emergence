# 超级玛丽 NES 像素游戏素材包

这套是游戏运行时像素素材，不是宣传渲染图。主体按经典 NES《Super Mario Bros.》风格整理，保留原始像素尺寸与透明通道。

## 目录

- `characters/`：小马里奥站立、走路、跳跃、死亡；超级马里奥站立、跳跃、下蹲；火焰马里奥
- `enemies/`：板栗仔、慢慢龟、食人花、炮弹刺客、库巴、锤子兄弟、刺刺龟、泡泡鱼
- `items/`：金币、问号块、砖块、硬砖、超级蘑菇、火焰花、无敌星、1-Up 蘑菇
- `tiles_and_scenery/`：地面砖、水管、终点旗杆、城堡
- `npc/`：像素公主、像素 Toad
- `reference/`：完整 World 1-1 横向地图，可用于参考关卡布局、背景与元素间距
- `supplemental_smm_style/`：来自《Super Mario Maker》的 SMB 风格补充灌木与城堡素材

其中 `.gif` 文件保留了原始逐帧动画，例如走路、敌人移动、金币闪烁、问号块闪烁和道具变色。

## 在小游戏中使用

这些文件很小是正常的：原始基础网格通常是 `16×16 px`。建议只按 2、3、4、6、8 等整数倍放大，并关闭平滑插值。

网页 CSS：

```css
img,
canvas {
  image-rendering: pixelated;
}
```

Canvas：

```js
ctx.imageSmoothingEnabled = false;
```

游戏引擎中请选择 `Nearest / Point` 纹理过滤，不要使用 Bilinear 或 Bicubic。

## 透明背景检查

- 角色、敌人、金币、道具、NPC、水管、旗杆和城堡均为透明 PNG/GIF。
- 砖块、地面砖等文件本身正好填满整个瓦片，因此不需要透明边缘。
- `reference/world_1-1_full_map.png` 是完整实机场景地图，按用途保留天空和地面背景。

## 来源

- [Super Mario Wiki：Super Mario Bros. 图库](https://www.mariowiki.com/Gallery:Super_Mario_Bros.)
- [Super Mario Wiki：World 1-1 完整地图](https://www.mariowiki.com/File:SMB_NES_World_1-1_Map.png)
- [The Spriters Resource：Super Mario Bros. NES 完整素材页](https://www.spriters-resource.com/nes/supermariobros/)
- [角色完整 Sprite Sheet](https://www.spriters-resource.com/nes/supermariobros/asset/50365/)
- [敌人与 Boss 完整 Sprite Sheet](https://www.spriters-resource.com/nes/supermariobros/asset/52570/)
- [物品、机关与 NPC 完整 Sprite Sheet](https://www.spriters-resource.com/nes/supermariobros/asset/52569/)
- [Tileset 完整图块表](https://www.spriters-resource.com/nes/supermariobros/asset/52571/)

## 版权提醒

这些角色、关卡、像素美术及商标的权利通常归 Nintendo 等权利方所有。适合个人学习、原型、课堂演示和非商业粉丝项目；用于广告、付费游戏、商品或其他商业发行前，请取得相应授权。若要正式发布游戏，更稳妥的做法是以这些素材为功能参考，重新设计一套原创角色和图块。
