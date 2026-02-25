# 更新说明

## [0.2.0] - 2025-02-23

### 渲染与性能

- **取消帧率锁定**：移除 30FPS 节流，由 PIXI.Application 默认 ticker + VSync 驱动，不设置 maxFPS/minFPS。

### 部件可见性

- **PartManager**（`model/part_manager.js`）：从当前模型读取部件列表（`getPartCount`/`getPartId`/opacity），支持 `setPartOpacityById` 与批量 `applyVisibility`。
- **设置页「部件可见性」**：列出所有 Part，勾选=显示、取消=隐藏，修改后写回 `user_config.json` 并通知主窗口应用。
- **永久保存**：配置存于 `userData/user_config.json`（`partsVisibility` 等）。

### 动作系统

- **MotionManager**（`model/motion_manager.js`）：从 `model.internalModel.motionManager.definitions` 获取动作组与索引，支持 `playMotion(group, index)`、`startAutoMotions`（setTimeout 10～30s 随机）、`stopAutoMotions`。
- **设置页「动作管理」**：默认动作下拉框（组:索引）、自动动作多选，保存后写 user_config 并应用。

### 气泡对话 UI

- **BubbleUI**（`renderer/ui/bubble_ui.js`）：PIXI Container + Graphics（圆角矩形+三角）+ Text，固定在模型上方，最大宽度与自动换行，约 3 秒后自动淡出；仅在显示时通过 ticker 更新位置。
- 对话回复时在模型右上角显示气泡内容（替代/补充原对话栏）。

### 统一配置与导入导出

- **ConfigManager**（`config/config_manager.js`）：读写 `user_config.json`（partsVisibility、defaultMotionGroup/Index、autoMotions、bubbleStyle 等）。
- **设置页「用户配置」**：重置（删除 user_config、恢复全部部件显示与默认动作）、导出（另存 JSON）、导入（选择 JSON 并应用）。

### 技术说明

- 主进程新增 IPC：`user-config-read/write/reset`、`user-config-export-dialog`、`user-config-write-to-path`、`user-config-import-dialog`、`get-model-parts`、`set-part-visibility`、`get-model-motions`、`notify-user-config-changed`。
- 主窗口通过 `window.getModelParts` / `window.setPartVisibility` / `window.getModelMotions` 供设置页（主进程 executeJavaScript）获取/设置部件与动作。
- 模型加载完成后执行 `applyUserConfigAfterLoad`：应用部件可见性、默认动作、自动动作；切换/卸载模型前调用 `clearModelHelpers` 并停止自动动作。

---

## [0.1.0] - 2025-02-23

首个可用版本，实现桌面宠物基础展示与设置。

### 功能

- **主窗口**
  - 无边框、透明、置顶小窗口，默认 320×480，可拖拽移动
  - 使用 PixiJS + pixi-live2d-display 渲染 **Cubism 4** 模型（仅支持 `.model3.json`）
  - 默认模型缩放 0.35，可在设置中调整（v0.2 起取消帧率锁定）

- **模型与角色**
  - 支持在设置页「导入角色」：选择 `.model3.json` 后自动复制整目录到 `models/<id>/` 并加入角色列表
  - 若未配置角色，启动时自动扫描 `models/` 下首个 `.model3.json` 并加载
  - 占位提示：「暂无模型」时显示说明，右键 → 打开设置 → 添加角色

- **右键菜单（Windows）**
  - 通过 WM_INITMENU 拦截系统菜单，转发光标坐标到渲染进程，显示自定义菜单
  - 菜单项：打开对话栏、打开状态栏、打开设置、切换点击穿透、退出程序

- **设置页**
  - **显示**：窗口宽度（200～800）、窗口高度（200～900）、模型缩放（0.1～2），保存后主窗口立即生效
  - **角色管理**：角色列表、切换、删除、导入（选择 .model3.json）
  - **LLM 配置**：Ollama / 自定义 API，Base URL、Model 等（为后续对话预留）

- **存储**
  - 数据目录：`%LOCALAPPDATA%\desktop-pet-clean\storage\`
  - 含 `config.json`（LLM、当前角色、窗口大小、模型缩放）、`roles.json`、`chat_history.json`

### 技术说明

- **pet:// 协议**：主进程注册 `pet` 协议，将 `pet://models/...` 映射到项目 `models/` 目录，供 Live2D 加载 json/moc3/纹理等
- **安全**：contextIsolation + preload 白名单 API，CSP 含 `unsafe-eval`（PixiJS 需要）
- **平台**：当前主要在 Windows 下测试；无边框下右键依赖 WM_INITMENU hook

### 已知限制

- 仅支持 Cubism 4（.model3.json），不支持 Cubism 2/3 的 .model.json
- 对话/LLM 调用、TTS 为预留配置，尚未在界面完整打通

---

版本号约定：主版本.次版本.修订号。0.1.x 为初期功能迭代。
