/**
 * 预加载脚本：向渲染进程暴露安全的 electronAPI（仅限白名单 IPC）
 * 主窗口与设置窗口共用此 preload
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // 路径与模型
  getPaths: () => ipcRenderer.invoke('get-paths'),
  resolveModelPath: (rolePath) => ipcRenderer.invoke('resolve-model-path', rolePath),
  discoverFirstModel: () => ipcRenderer.invoke('discover-first-model'),
  openSettings: () => ipcRenderer.invoke('open-settings'),
  quitApp: () => ipcRenderer.invoke('quit-app'),
  // 存储
  storageRead: (filename) => ipcRenderer.invoke('storage-read', filename),
  storageWrite: (filename, data) => ipcRenderer.invoke('storage-write', filename, data),
  // 角色导入
  dialogSelectModelJson: () => ipcRenderer.invoke('dialog-select-model-json'),
  importModelFolder: (modelJsonPath) => ipcRenderer.invoke('import-model-folder', modelJsonPath),
  dialogSelectUnpackerExe: () => ipcRenderer.invoke('dialog-select-unpacker-exe'),
  dialogSelectFileForUnpack: () => ipcRenderer.invoke('dialog-select-file-for-unpack'),
  getUnpackTempDir: () => ipcRenderer.invoke('get-unpack-temp-dir'),
  unpackWithExternal: (opts) => ipcRenderer.invoke('unpack-with-external', opts),
  importFromFolder: (folderPath) => ipcRenderer.invoke('import-from-folder', folderPath),
  // LLM
  llmRequest: (url, options) => ipcRenderer.invoke('llm-request', { url, options }),
  llmRequestStream: (url, options) => ipcRenderer.invoke('llm-request-stream', { url, options }),
  onLlmStreamChunk: (cb) => { ipcRenderer.on('llm-stream-chunk', (_e, chunk) => cb(chunk)); },
  onLlmStreamEnd: (cb) => { ipcRenderer.on('llm-stream-end', () => cb()); },
  notifyRoleChanged: () => ipcRenderer.invoke('notify-role-changed'),
  notifyLlmChanged: () => ipcRenderer.invoke('notify-llm-changed'),
  onRoleChanged: (cb) => ipcRenderer.on('role-changed', cb),
  onLlmChanged: (cb) => ipcRenderer.on('llm-changed', cb),
  // 主窗口：加载模型、右键菜单、显示设置
  onLoadModel: (cb) => ipcRenderer.on('load-model', (_e, path) => cb(path)),
  sendSelectModel: (modelPath) => ipcRenderer.send('select-model', modelPath),
  onShowContextMenu: (cb) => ipcRenderer.on('show-context-menu', (_e, x, y) => cb(x, y)),
  suppressNextNativeContextMenu: () => ipcRenderer.send('suppress-next-native-context-menu'),
  notifyMenuOpened: () => ipcRenderer.send('menu-opened'),
  notifyMenuClosed: () => ipcRenderer.send('menu-closed'),
  setWindowSize: (width, height) => ipcRenderer.invoke('set-window-size', width, height),
  getWindowBounds: () => ipcRenderer.invoke('get-window-bounds'),
  setWindowPosition: (x, y) => ipcRenderer.invoke('set-window-position', x, y),
  setWindowBounds: (x, y, width, height) => ipcRenderer.invoke('set-window-bounds', x, y, width, height),
  notifyWindowConfigChanged: () => ipcRenderer.invoke('notify-window-config-changed'),
  notifyConfigChanged: () => ipcRenderer.invoke('notify-config-changed'),
  onConfigChanged: (cb) => ipcRenderer.on('config-changed', () => cb()),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.invoke('set-ignore-mouse-events', ignore),
  setEditMode: (enabled) => ipcRenderer.invoke('set-edit-mode', enabled),
  onEditModeChanged: (cb) => {
    const fn = (_e, enabled) => cb(enabled);
    ipcRenderer.on('edit-mode-changed', fn);
    return () => ipcRenderer.removeListener('edit-mode-changed', fn);
  },
  onWindowConfigChanged: (cb) => ipcRenderer.on('window-config-changed', cb),
  onPierceChanged: (cb) => ipcRenderer.on('pierce-changed', (_e, enabled) => cb(enabled)),
  applyPierceOffShortcut: (accelerator) => ipcRenderer.invoke('apply-pierce-off-shortcut', accelerator),
  // v0.2 用户配置（部件/动作/气泡）
  userConfigRead: () => ipcRenderer.invoke('user-config-read'),
  userConfigWrite: (data) => ipcRenderer.invoke('user-config-write', data),
  userConfigReset: () => ipcRenderer.invoke('user-config-reset'),
  userConfigExportDialog: () => ipcRenderer.invoke('user-config-export-dialog'),
  userConfigWriteToPath: (filePath, data) => ipcRenderer.invoke('user-config-write-to-path', filePath, data),
  userConfigImportDialog: () => ipcRenderer.invoke('user-config-import-dialog'),
  getModelParts: () => ipcRenderer.invoke('get-model-parts'),
  setPartVisibility: (partId, visible) => ipcRenderer.invoke('set-part-visibility', partId, visible),
  getModelMotions: () => ipcRenderer.invoke('get-model-motions'),
  notifyUserConfigChanged: () => ipcRenderer.invoke('notify-user-config-changed'),
  onUserConfigChanged: (cb) => ipcRenderer.on('user-config-changed', cb),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),
});
