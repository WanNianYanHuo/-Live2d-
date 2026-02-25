# 桌面宠物系统 V1.0

基于 Electron + PixiJS + pixi-live2d-display 的低占用桌面宠物程序。

## 功能

- Live2D 模型加载与 30FPS 渲染
- 多角色管理、模型热切换（无需重启）
- 用户导入 Live2D 模型（选择 model.json，自动复制整包到 `models/`）
- 右键菜单：打开对话栏、状态栏、设置、切换点击穿透、退出
- 独立设置窗口：角色管理、LLM 配置（Ollama / 通用 API）
- LLM 热切换
- 本地 JSON 存储（config、roles、chat_history，聊天记录最近 10 条）
- 语音接口预留（TTS 占位）

## 技术栈

- Electron、原生 HTML/CSS/JS（无 React/Vue）
- PixiJS、pixi-live2d-display
- 本地 JSON 存储，Node 原生 fetch

## 使用

```bash
npm install
npm start
```

- **首次运行**：若 `models/default/` 下无 `model.json`，需在「设置」中导入角色（选择你的 Live2D 模型的 model.json）。
- **Ollama**：在设置中配置 Base URL 与 Model，保存后即可在对话栏与宠物对话。
- **API**：选择 API 模式，填写 Base URL、API Key、Model（兼容 OpenAI 格式）。

## 项目结构

见说明书中的目录结构。配置与角色数据存放在 Electron `userData/storage/` 下。

## 性能

- PixiJS 限制 30FPS
- 不开启 DevTools（开发时可加 `--enable-logging`）
- 聊天历史仅保留最近 10 条

