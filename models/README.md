# Live2D 模型目录

将 Live2D 模型放在此目录下使用。

## 使用方式

1. 准备一个 **Cubism 4** 格式的 Live2D 模型（包含 **`.model3.json`** 及同目录下的 `.moc3`、贴图等文件）。
2. 在项目根目录运行桌面宠物后，**右键 → 打开设置**。
3. 在设置里 **添加角色**，选择该模型文件夹中的 **`.model3.json`**，或把整个模型文件夹复制到本目录后，在设置里选择 `models/你的文件夹名/xxx.model3.json`。

## 示例结构

```
models/
  ankeleiqi_4/
    ankeleiqi_4.model3.json
    ankeleiqi_4.moc3
    texture_00.png
    motions/
      ...
```

本程序使用 **pixi-live2d-display**，仅支持 **Cubism 4**（含 Cubism 3 兼容）模型。

## 免费模型来源

可从官方示例或允许二次分发的资源获取 Cubism 4 模型，放入上述结构后即可在设置中添加角色。
