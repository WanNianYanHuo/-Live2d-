/**
 * 桌面宠物 - 主进程
 * - 创建无边框透明主窗口、设置窗口
 * - 注册 pet:// 协议供 Live2D 资源加载
 * - IPC：存储、角色导入、窗口尺寸、右键菜单坐标转发（Windows）
 */
const { app, BrowserWindow, ipcMain, dialog, protocol, screen, globalShortcut, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// 自定义协议 pet 声明为 privileged，否则 XHR/fetch 会被阻止（Status 0）—— 必须在 app ready 之前
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pet',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// 将 userData 设到本地目录，避免缓存移动时的「拒绝访问」错误（须在 app.ready 之前）
if (process.platform === 'win32') {
  const base = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  app.setPath('userData', path.join(base, 'desktop-pet-clean'));
}

const isDev = process.argv.includes('--enable-logging');
const isDebug = process.argv.includes('--pet-debug');
if (isDebug) console.log('[main] 调试模式已开启 (--pet-debug)');
let mainWindow = null;
let settingsWindow = null;
// flag used to skip next WM_INITMENU send when renderer requests suppression
let _skipNextNativeMenu = false;
// track whether renderer的自定义菜单当前是否打开（供 WM_RBUTTONDOWN 判断）
let _menuOpen = false;

const getStoragePath = (filename) => path.join(app.getPath('userData'), 'storage', filename);
const getUserConfigPath = () => path.join(app.getPath('userData'), 'user_config.json');
const getRendererPath = () => path.join(__dirname, 'renderer', 'index.html');
const getSettingsPath = () => path.join(__dirname, 'settings', 'settings.html');
const getModelsPath = () => path.join(__dirname, 'models');

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.json':
      return 'application/json';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.moc':
    case '.moc3':
      return 'application/octet-stream';
    default:
      return 'application/octet-stream';
  }
}

function createMainWindow(initialWidth, initialHeight, initialX, initialY) {
  const w = initialWidth || 320;
  const h = initialHeight || 480;
  const opts = {
    width: w,
    height: h,
    transparent: true,
    frame: false,
    resizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev || isDebug,
      webSecurity: true,
    },
    show: false,
  };
  if (typeof initialX === 'number' && typeof initialY === 'number') {
    opts.x = initialX;
    opts.y = initialY;
  }
  mainWindow = new BrowserWindow(opts);

  if (isDebug) {
    mainWindow.loadFile(getRendererPath(), { query: { debug: '1' } });
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
      if (isDebug) console.log('[main] 已打开开发者工具');
    });
  } else {
    mainWindow.loadFile(getRendererPath());
  }
  mainWindow.once('ready-to-show', () => {
    // 默认进入非穿透状态（可点击）
    try {
      mainWindow.setIgnoreMouseEvents(false, { forward: true });
    } catch (e) {}
    mainWindow.show();
    if (isDebug) console.log('[main] 主窗口已显示');
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  // 禁用浏览器右键菜单（如“检查”等）
  mainWindow.webContents.on('context-menu', (e) => {
    if (isDebug) console.log('[main] webContents context-menu 触发，已 preventDefault');
    e.preventDefault();
  });
  // Windows 无边框窗口：拦截系统菜单，并在 WM_INITMENU 时转发当前光标坐标给 renderer 显示自定义菜单
  if (process.platform === 'win32') {
    const WM_INITMENU = 0x0116;
    const WM_RBUTTONDOWN = 0x0204;
    // intercept right-button-down: if menu currently open, mark skip flag so native won't show
    mainWindow.hookWindowMessage(WM_RBUTTONDOWN, () => {
      if (isDebug) console.log('[main] WM_RBUTTONDOWN 收到, menuOpen =', _menuOpen, ' skipFlag =', _skipNextNativeMenu);
      if (_menuOpen) {
        _skipNextNativeMenu = true;
        if (isDebug) console.log('[main] WM_RBUTTONDOWN: menu open -> 将在下次 WM_INITMENU 抑制系统菜单');
      }
    });
    mainWindow.hookWindowMessage(WM_INITMENU, () => {
      if (isDebug) console.log('[main] WM_INITMENU 收到, skipFlag =', _skipNextNativeMenu, ' menuOpen =', _menuOpen);
      // 利用 setEnabled(false/true) 吃掉原生系统菜单，仅保留自定义菜单（参见 Electron + WM_INITMENU 方案）
      try {
        mainWindow.setEnabled(false);
        mainWindow.setEnabled(true);
      } catch (e) {
        if (isDebug) console.warn('[main] WM_INITMENU setEnabled 切换失败:', e && e.message);
      }
      if (isDebug) console.log('[main] WM_INITMENU 触发，转发坐标给渲染进程显示自定义菜单');
      setImmediate(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
          const point = screen.getCursorScreenPoint();
          const bounds = mainWindow.getBounds();
          const clientX = point.x - bounds.x;
          const clientY = point.y - bounds.y;
          mainWindow.webContents.send('show-context-menu', clientX, clientY);
        }
      });
    });
    if (isDebug) console.log('[main] 已注册 WM_INITMENU hook (Windows)');
  }
  // 无边框窗口在 Windows 上此事件可能不触发，仅作调试
  mainWindow.on('system-context-menu', (event, point) => {
    if (isDebug) console.log('[main] system-context-menu 触发', point);
    event.preventDefault();
  });
  if (isDebug) console.log('[main] createMainWindow 完成');
}

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 600,
    height: 700,
    alwaysOnTop: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  });
  settingsWindow.loadFile(getSettingsPath());
  settingsWindow.on('closed', () => { settingsWindow = null; });
}

app.whenReady().then(() => {
  protocol.handle('pet', async (request) => {
    const url = request.url.replace(/^pet:\/\/(?:localhost\/)?/, '');
    const filePath = path.join(__dirname, url);
    if (isDebug) console.log('[main] pet request:', request.url);
    try {
      const data = await fs.promises.readFile(filePath);
      return new Response(data, {
        headers: { 'Content-Type': getMimeType(filePath) },
      });
    } catch (err) {
      console.error('pet protocol error:', err);
      return new Response('Not found', { status: 404 });
    }
  });

  const { ensureStorage, getStoragePath: getPath } = require('./core/storage_manager');

  // handle suppression requests from renderer
  ipcMain.on('suppress-next-native-context-menu', () => {
    _skipNextNativeMenu = true;
    if (isDebug) console.log('[main] 收到 suppress-next-native-context-menu, 设置 skipFlag = true');
  });
  // track custom menu open state from renderer
  ipcMain.on('menu-opened', () => {
    _menuOpen = true;
    if (isDebug) console.log('[main] [menu-opened] 自定义菜单标记为已打开');
  });
  ipcMain.on('menu-closed', () => {
    _menuOpen = false;
    if (isDebug) console.log('[main] [menu-closed] 自定义菜单标记为已关闭');
  });
  ensureStorage();
  const configPath = getPath('config.json');
  let config = null;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {}
  const ws = (config && config.windowSize) || {};
  const wp = (config && config.windowPosition) || {};
  const winW = ws.width || 320;
  const winH = ws.height || 480;
  const winX = wp.x;
  const winY = wp.y;
  createMainWindow(winW, winH, winX, winY);

  let pierceOffAccelerator = (config && config.pierceOffShortcut) || 'CommandOrControl+P';
  function registerPierceOffShortcut() {
    try {
      globalShortcut.register(pierceOffAccelerator, () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setIgnoreMouseEvents(false);
          mainWindow.webContents.send('pierce-changed', false);
        }
      });
    } catch (e) {
      if (isDebug) console.warn('[main] 关闭穿透快捷键注册失败:', pierceOffAccelerator, e);
    }
  }
  registerPierceOffShortcut();

  ipcMain.handle('apply-pierce-off-shortcut', (_e, accelerator) => {
    if (accelerator == null || typeof accelerator !== 'string' || !accelerator.trim()) return;
    try {
      globalShortcut.unregister(pierceOffAccelerator);
    } catch (e) {}
    pierceOffAccelerator = accelerator.trim();
    registerPierceOffShortcut();
  });

  ipcMain.handle('get-paths', () => {
    const modelsDir = getModelsPath();
    return {
      storage: path.join(app.getPath('userData'), 'storage'),
      models: modelsDir,
      userData: app.getPath('userData'),
      appPath: 'pet://',
    };
  });

  ipcMain.handle('resolve-model-path', (_e, rolePath) => {
    if (!rolePath || typeof rolePath !== 'string') return null;
    const normalized = rolePath.replace(/\\/g, '/');
    return 'pet://' + normalized;
  });

  ipcMain.handle('discover-first-model', async () => {
    const fs = require('fs').promises;
    const modelsDir = getModelsPath();
    try {
      const entries = await fs.readdir(modelsDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const subPath = path.join(modelsDir, ent.name);
        const files = await fs.readdir(subPath).catch(() => []);
        const modelJson = files.find((f) => f.toLowerCase().endsWith('.model3.json'));
        if (modelJson) {
          const relative = path.join('models', ent.name, modelJson).replace(/\\/g, '/');
          return relative;
        }
      }
    } catch (e) {
      console.warn('[main] discover-first-model:', e.message);
    }
    return null;
  });

  ipcMain.handle('open-settings', () => createSettingsWindow());
  ipcMain.handle('quit-app', () => app.quit());

  ipcMain.handle('storage-read', (_e, filename) => {
    const fs = require('fs');
    const p = getPath(filename);
    return fs.promises.readFile(p, 'utf8').then(JSON.parse).catch(() => null);
  });

  ipcMain.handle('storage-write', (_e, filename, data) => {
    const fs = require('fs');
    const p = getPath(filename);
    return fs.promises.writeFile(p, JSON.stringify(data, null, 2), 'utf8');
  });

  ipcMain.handle('dialog-select-model-json', async () => {
    const result = await dialog.showOpenDialog(mainWindow || settingsWindow, {
      title: '选择模型文件 (.model3.json)',
      filters: [{ name: 'Cubism 4 模型', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('import-model-folder', async (_e, modelJsonPath) => {
    const fs = require('fs').promises;
    const dir = path.dirname(modelJsonPath);
    const folderName = path.basename(dir);
    const id = (folderName.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') || 'model_' + Date.now());
    const modelsDir = getModelsPath();
    const destDir = path.join(modelsDir, id);
    if (!path.resolve(destDir).startsWith(path.resolve(modelsDir))) {
      throw new Error('无效路径');
    }
    await fs.mkdir(destDir, { recursive: true });
    async function copyRecursive(src, dest) {
      const st = await fs.stat(src);
      if (st.isDirectory()) {
        await fs.mkdir(dest, { recursive: true });
        const entries = await fs.readdir(src, { withFileTypes: true });
        for (const ent of entries) {
          await copyRecursive(path.join(src, ent.name), path.join(dest, ent.name));
        }
      } else {
        await fs.copyFile(src, dest);
      }
    }
    await copyRecursive(dir, destDir);
    const modelFileName = path.basename(modelJsonPath);
    const relativePath = path.join('models', id, modelFileName).replace(/\\/g, '/');
    return { id, path: relativePath, name: folderName };
  });

  /** 在文件夹内递归查找 .model3.json 或 model.json，返回首个找到的绝对路径 */
  async function findModelJsonInDir(dir) {
    const fp = require('fs').promises;
    const entries = await fp.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isFile()) {
        const lower = e.name.toLowerCase();
        if (lower === 'model3.json' || lower === 'model.json') return full;
      } else if (e.isDirectory()) {
        const found = await findModelJsonInDir(full);
        if (found) return found;
      }
    }
    return null;
  }

  /** 从解包输出目录导入：查找模型 json，复制整目录到 models 并返回角色信息 */
  ipcMain.handle('import-from-folder', async (_e, folderPath) => {
    const fp = require('fs').promises;
    const resolved = path.resolve(folderPath);
    const modelJsonPath = await findModelJsonInDir(resolved);
    if (!modelJsonPath) throw new Error('该文件夹内未找到 .model3.json 或 model.json');
    const dir = path.dirname(modelJsonPath);
    const folderName = path.basename(dir);
    const id = (folderName.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') || 'model_' + Date.now());
    const modelsDir = getModelsPath();
    const destDir = path.join(modelsDir, id);
    if (!path.resolve(destDir).startsWith(path.resolve(modelsDir))) throw new Error('无效路径');
    await fp.mkdir(destDir, { recursive: true });
    async function copyRecursive(src, dest) {
      const st = await fp.stat(src);
      if (st.isDirectory()) {
        await fp.mkdir(dest, { recursive: true });
        const entries = await fp.readdir(src, { withFileTypes: true });
        for (const ent of entries) {
          await copyRecursive(path.join(src, ent.name), path.join(dest, ent.name));
        }
      } else {
        await fp.copyFile(src, dest);
      }
    }
    await copyRecursive(dir, destDir);
    const modelFileName = path.basename(modelJsonPath);
    const relativePath = path.join('models', id, modelFileName).replace(/\\/g, '/');
    return { id, path: relativePath, name: folderName };
  });

  ipcMain.handle('dialog-select-unpacker-exe', async () => {
    const result = await dialog.showOpenDialog(mainWindow || settingsWindow, {
      title: '选择解包程序 (exe)',
      filters: [{ name: '可执行文件', extensions: ['exe'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog-select-file-for-unpack', async () => {
    const result = await dialog.showOpenDialog(mainWindow || settingsWindow, {
      title: '选择待解包文件',
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  });

  /** 创建并返回本次解包用的临时输出目录（主进程创建，渲染进程传入 unpack 的 outputDir） */
  ipcMain.handle('get-unpack-temp-dir', async () => {
    const tempBase = app.getPath('temp');
    const dir = path.join(tempBase, 'desktop-pet-unpack-' + Date.now());
    await fs.promises.mkdir(dir, { recursive: true });
    return dir;
  });

  /** 调用外部 exe 解包：argsTemplate 中 {input}、{output} 会被替换，输出目录需已存在 */
  ipcMain.handle('unpack-with-external', async (_e, { exePath, argsTemplate, inputFile, outputDir }) => {
    if (!exePath || !inputFile || !outputDir) {
      return { success: false, error: '缺少 exe 路径、输入文件或输出目录' };
    }
    const argsStr = (argsTemplate || '"{input}" "{output}"')
      .replace(/\{input\}/g, inputFile)
      .replace(/\{output\}/g, outputDir);
    const args = [];
    const re = /("([^"]*)"|'([^']*)'|\S+)/g;
    let m;
    while ((m = re.exec(argsStr)) !== null) {
      args.push(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[1]);
    }
    await fs.promises.mkdir(outputDir, { recursive: true }).catch(() => {});
    return new Promise((resolve) => {
      const child = spawn(exePath, args, {
        cwd: path.dirname(exePath),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      child.stdout && child.stdout.on('data', (c) => { stdout += c.toString(); });
      child.stderr && child.stderr.on('data', (c) => { stderr += c.toString(); });
      child.on('error', (err) => resolve({ success: false, error: err.message, code: null, stdout, stderr }));
      child.on('close', (code) => resolve({ success: code === 0, code, stdout, stderr }));
    });
  });

  ipcMain.handle('llm-request', async (_e, { url, options }) => {
    const { request } = require(url.startsWith('https') ? 'https' : 'http');
    const method = (options && options.method) || 'GET';
    let body = options && options.body;
    const headers = Object.assign({}, options && options.headers);
    if (body != null && body !== '') {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
      headers['Content-Length'] = buf.length;
      body = buf;
    }
    return new Promise((resolve) => {
      const req = request(url, { method, headers }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.on('error', (err) => resolve({ ok: false, status: 0, body: '', error: err.message || 'Failed to fetch' }));
      req.setTimeout(60000, () => { req.destroy(); resolve({ ok: false, status: 0, body: '', error: '请求超时' }); });
      if (body) req.write(body);
      req.end();
    });
  });

  ipcMain.handle('llm-request-stream', async (_e, { url, options }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: '窗口已关闭' };
    const { request } = require(url.startsWith('https') ? 'https' : 'http');
    const method = (options && options.method) || 'POST';
    let body = options && options.body;
    const headers = Object.assign({}, options && options.headers);
    if (body != null && body !== '') {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
      headers['Content-Length'] = buf.length;
      body = buf;
    }
    return new Promise((resolve) => {
      const req = request(url, { method, headers }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          let buf = '';
          res.on('data', (c) => { buf += c.toString(); });
          res.on('end', () => resolve({ ok: false, status: res.statusCode, error: buf.slice(0, 200) }));
          return;
        }
        let buffer = '';
        res.on('data', (chunk) => {
          buffer += chunk.toString('utf8');
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const s = line.trim();
            if (!s) continue;
            try {
              const obj = JSON.parse(s);
              const content = obj.message && obj.message.content;
              if (typeof content === 'string' && content) {
                mainWindow.webContents.send('llm-stream-chunk', content);
              }
              if (obj.done) {
                mainWindow.webContents.send('llm-stream-end');
              }
            } catch (_) {}
          }
        });
        res.on('end', () => {
          if (buffer.trim()) {
            try {
              const obj = JSON.parse(buffer.trim());
              const content = obj.message && obj.message.content;
              if (typeof content === 'string' && content) mainWindow.webContents.send('llm-stream-chunk', content);
            } catch (_) {}
          }
          mainWindow.webContents.send('llm-stream-end');
          resolve({ ok: true, status: res.statusCode });
        });
      });
      req.on('error', (err) => {
        mainWindow.webContents.send('llm-stream-end');
        resolve({ ok: false, status: 0, error: err.message || 'Failed to fetch' });
      });
      req.setTimeout(120000, () => {
        req.destroy();
        mainWindow.webContents.send('llm-stream-end');
        resolve({ ok: false, status: 0, error: '请求超时' });
      });
      if (body) req.write(body);
      req.end();
    });
  });

  ipcMain.handle('notify-role-changed', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('role-changed');
    }
  });

  ipcMain.handle('notify-llm-changed', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('llm-changed');
    }
  });

  ipcMain.on('select-model', (_event, modelPath) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('load-model', modelPath);
    }
  });

  ipcMain.handle('set-window-size', (_e, width, height) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const w = Math.max(200, Math.min(800, width || 320));
      const h = Math.max(200, Math.min(900, height || 480));
      mainWindow.setSize(w, h);
    }
  });

  ipcMain.handle('get-window-bounds', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    return mainWindow.getBounds();
  });

  ipcMain.handle('set-window-position', (_e, x, y) => {
    if (mainWindow && !mainWindow.isDestroyed() && typeof x === 'number' && typeof y === 'number') {
      mainWindow.setPosition(Math.round(x), Math.round(y));
    }
  });

  ipcMain.handle('set-window-bounds', (_e, x, y, width, height) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const w = Math.max(200, Math.min(800, Number(width) || 320));
    const h = Math.max(200, Math.min(900, Number(height) || 480));
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      mainWindow.setBounds({ x: Math.round(nx), y: Math.round(ny), width: w, height: h });
    } else {
      mainWindow.setSize(w, h);
    }
  });

  ipcMain.handle('notify-window-config-changed', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-config-changed');
    }
  });

  ipcMain.handle('notify-config-changed', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('config-changed');
    }
  });

  // 点击穿透：仅忽略鼠标事件（键盘仍有效），关闭穿透用 Ctrl+Shift+P
  ipcMain.handle('set-ignore-mouse-events', (_e, ignore) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setIgnoreMouseEvents(!!ignore, { forward: true });
    }
  });

  ipcMain.handle('set-edit-mode', async (_e, enabled) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setResizable(!!enabled);
    if (!enabled) {
      const bounds = mainWindow.getBounds();
      const configPath = getPath('config.json');
      let cfg = null;
      try {
        cfg = JSON.parse(await fs.promises.readFile(configPath, 'utf8'));
      } catch (err) {}
      if (!cfg) cfg = {};
      cfg.windowPosition = { x: bounds.x, y: bounds.y };
      cfg.windowSize = { width: bounds.width, height: bounds.height };
      await fs.promises.writeFile(configPath, JSON.stringify(cfg, null, 2), 'utf8');
    }
    mainWindow.webContents.send('edit-mode-changed', !!enabled);
  });

  // 各角色部件可见性与动作列表分开存于 roles.json 对应角色上
  const ROLE_CONFIG_KEYS = [
    'partsVisibility', 'partsSortOrder', 'partsLastModified',
    'defaultMotionGroup', 'defaultMotionIndex', 'autoMotions',
    'autoMotionIntervalMin', 'autoMotionIntervalMax',
    'motionsSortOrder', 'motionsLastModified',
    'bubbleStyle', 'modelOffset', 'chatBarOffset', 'bubbleOffset',
  ];

  function pickRoleConfig(role) {
    if (!role || typeof role !== 'object') return {};
    const out = {};
    ROLE_CONFIG_KEYS.forEach((k) => {
      if (role[k] !== undefined) out[k] = role[k];
    });
    return out;
  }

  function mergeRoleConfig(role, data) {
    if (!role || !data || typeof data !== 'object') return;
    ROLE_CONFIG_KEYS.forEach((k) => {
      if (data[k] !== undefined) role[k] = data[k];
    });
  }

  function clearRoleConfig(role) {
    if (!role) return;
    ROLE_CONFIG_KEYS.forEach((k) => {
      delete role[k];
    });
  }

  ipcMain.handle('user-config-read', async () => {
    const configPath = getStoragePath('config.json');
    const rolesPath = getStoragePath('roles.json');
    let config = {};
    let roles = [];
    try {
      const configRaw = await fs.promises.readFile(configPath, 'utf8');
      config = JSON.parse(configRaw);
    } catch (e) {}
    try {
      const rolesRaw = await fs.promises.readFile(rolesPath, 'utf8');
      roles = JSON.parse(rolesRaw);
      if (!Array.isArray(roles)) roles = [];
    } catch (e) {}
    const currentRoleId = config.current_role || null;
    const role = currentRoleId ? roles.find((r) => r.id === currentRoleId) : null;
    if (!role) return null;
    let cfg = pickRoleConfig(role);
    // 迁移：仅当角色从未迁移过且尚无配置时，从旧版 user_config.json 合并一次（避免重置后再次被合并）
    const legacyPath = getUserConfigPath();
    try {
      const legacyRaw = await fs.promises.readFile(legacyPath, 'utf8');
      const legacy = JSON.parse(legacyRaw);
      const notMigrated = role._migratedFromLegacy !== true;
      const noConfig = Object.keys(pickRoleConfig(role)).length === 0;
      if (legacy && typeof legacy === 'object' && noConfig && notMigrated) {
        role._migratedFromLegacy = true;
        mergeRoleConfig(role, legacy);
        await fs.promises.writeFile(rolesPath, JSON.stringify(roles, null, 2), 'utf8');
        cfg = pickRoleConfig(role);
      }
    } catch (e) {}
    return Object.keys(cfg).length ? cfg : null;
  });

  ipcMain.handle('user-config-write', async (_e, data) => {
    const configPath = getStoragePath('config.json');
    const rolesPath = getStoragePath('roles.json');
    let config = {};
    let roles = [];
    try {
      const configRaw = await fs.promises.readFile(configPath, 'utf8');
      config = JSON.parse(configRaw);
    } catch (e) {}
    try {
      const rolesRaw = await fs.promises.readFile(rolesPath, 'utf8');
      roles = JSON.parse(rolesRaw);
      if (!Array.isArray(roles)) roles = [];
    } catch (e) {}
    const currentRoleId = config.current_role || null;
    const role = currentRoleId ? roles.find((r) => r.id === currentRoleId) : null;
    if (!role) return;
    mergeRoleConfig(role, data);
    await fs.promises.writeFile(rolesPath, JSON.stringify(roles, null, 2), 'utf8');
  });

  ipcMain.handle('user-config-reset', async () => {
    const configPath = getStoragePath('config.json');
    const rolesPath = getStoragePath('roles.json');
    let config = {};
    let roles = [];
    try {
      const configRaw = await fs.promises.readFile(configPath, 'utf8');
      config = JSON.parse(configRaw);
    } catch (e) {}
    try {
      const rolesRaw = await fs.promises.readFile(rolesPath, 'utf8');
      roles = JSON.parse(rolesRaw);
      if (!Array.isArray(roles)) roles = [];
    } catch (e) {}
    const currentRoleId = config.current_role || null;
    const role = currentRoleId ? roles.find((r) => r.id === currentRoleId) : null;
    if (!role) return;
    clearRoleConfig(role);
    role._migratedFromLegacy = true;
    await fs.promises.writeFile(rolesPath, JSON.stringify(roles, null, 2), 'utf8');
  });

  ipcMain.handle('user-config-export-dialog', async () => {
    const { filePath } = await dialog.showSaveDialog(mainWindow || settingsWindow, {
      title: '导出当前角色配置（部件与动作）',
      defaultPath: 'role-config.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    return filePath || null;
  });

  ipcMain.handle('user-config-write-to-path', async (_e, filePath, data) => {
    if (!filePath || !data) return;
    await fs.promises.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  });

  ipcMain.handle('user-config-import-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow || settingsWindow, {
      title: '导入配置到当前角色',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const data = await fs.promises.readFile(result.filePaths[0], 'utf8');
    return JSON.parse(data);
  });

  // 主窗口渲染进程提供 getModelParts / setPartVisibility，主进程通过 executeJavaScript 调用
  ipcMain.handle('get-model-parts', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return [];
    try {
      return await mainWindow.webContents.executeJavaScript('typeof window.getModelParts === "function" ? window.getModelParts() : []');
    } catch (e) {
      return [];
    }
  });

  ipcMain.handle('set-part-visibility', async (_e, partId, visible) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      await mainWindow.webContents.executeJavaScript(
        'typeof window.setPartVisibility === "function" && window.setPartVisibility(' + JSON.stringify(partId) + ',' + (visible ? 'true' : 'false') + ')'
      );
    } catch (e) {}
  });

  ipcMain.handle('get-model-motions', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { groupNames: [], motionsByGroup: {} };
    try {
      return await mainWindow.webContents.executeJavaScript('typeof window.getModelMotions === "function" ? window.getModelMotions() : { groupNames: [], motionsByGroup: {} }');
    } catch (e) {
      return { groupNames: [], motionsByGroup: {} };
    }
  });

  ipcMain.handle('notify-user-config-changed', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('user-config-changed');
    }
  });

  ipcMain.handle('open-external-url', async (_e, url) => {
    if (url && typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
      await shell.openExternal(url);
    }
  });
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch (e) {}
});
