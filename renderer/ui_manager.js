/**
 * UI 控制：对话栏、状态栏显示隐藏；右键菜单；切换点击穿透
 */
(function (global) {
  var DEBUG = typeof location !== 'undefined' && location.search.indexOf('debug=1') >= 0;

  function UIManager() {
    this.chatPanel = null;
    this.statusPanel = null;
    this.pierce = false;
    this.editMode = false;
    this.onMenuOpen = null;
    this.onMenuClose = null;
  }

  UIManager.prototype.setEditModeState = function (isEditMode) {
    this.editMode = !!isEditMode;
  };

  UIManager.prototype.init = function () {
    this.chatPanel = document.getElementById('chat-bar');
    this.statusPanel = document.getElementById('status-panel');
    if (!this.chatPanel || !this.statusPanel) return;
    this.chatPanel.classList.add('hidden');
    this.statusPanel.classList.add('hidden');
    this._bindContextMenu();
    this._bindChatHide();
  };

  UIManager.prototype._bindChatHide = function () {
    var btn = document.getElementById('chat-hide');
    var panel = this.chatPanel;
    if (!btn || !panel) return;
    btn.addEventListener('click', function () {
      panel.classList.add('hidden');
    });
  };

  UIManager.prototype._bindContextMenu = function () {
    var self = this;
    if (DEBUG) console.log('[renderer] 已绑定 document contextmenu 监听');
    // 在 mousedown 阶段统一检测右键，以便在 WM_INITMENU 之前抑制原生菜单
    document.addEventListener('mousedown', function (e) {
      if (e.button !== 2) return;
      if (DEBUG) console.log('[renderer] mousedown 右键，准备 suppress 原生菜单，当前是否有自定义菜单=', !!self._menuEl);
      if (window.electronAPI && window.electronAPI.suppressNextNativeContextMenu) {
        window.electronAPI.suppressNextNativeContextMenu();
      }
    });
    document.addEventListener('contextmenu', function (e) {
      if (DEBUG) console.log('[renderer] contextmenu 触发', {
        x: e.clientX,
        y: e.clientY,
        target: (e.target && e.target.id) || (e.target && e.target.className),
        hasMenuEl: !!self._menuEl,
      });
      // 始终阻止默认，禁止 Windows 原生菜单出现；然后根据当前状态切换自定义菜单
      e.preventDefault();
      if (self._menuEl) {
        if (DEBUG) console.log('[renderer] contextmenu 时菜单已存在 -> hideContextMenu()');
        self.hideContextMenu();
        return;
      }
      if (DEBUG) console.log('[renderer] contextmenu 时菜单不存在 -> showContextMenu()');
      self.showContextMenu(e.clientX, e.clientY);
    });
    document.addEventListener('click', function () {
      self.hideContextMenu();
    });
  };

  UIManager.prototype._menuEl = null;

  UIManager.prototype.showContextMenu = function (x, y) {
    if (DEBUG) console.log('[renderer] showContextMenu 调用', x, y, '当前 _menuEl=', !!this._menuEl);
    var wasOpen = !!this._menuEl;
    this.hideContextMenu();
    if (!wasOpen) {
      if (typeof this.onMenuOpen === 'function') this.onMenuOpen();
      if (window.electronAPI && window.electronAPI.notifyMenuOpened) window.electronAPI.notifyMenuOpened();
    }
    var menu = document.createElement('div');
    menu.id = 'context-menu';
    menu.className = 'context-menu';
    menu.style.cssText = 'position:fixed;left:' + x + 'px;top:' + y + 'px;z-index:9999;background:rgba(30,30,35,0.98);border-radius:8px;padding:6px 0;min-width:160px;box-shadow:0 4px 20px rgba(0,0,0,0.4);-webkit-app-region:no-drag;';
    var items = [
      { label: '打开对话栏', action: 'chat' },
      { label: '打开状态栏', action: 'status' },
      { label: '打开设置', action: 'settings' },
      { label: this.editMode ? '退出编辑模式' : '编辑模式', action: 'editMode' },
      { label: '切换点击穿透（仅鼠标穿透，键盘有效）', action: 'pierce' },
      { label: '退出程序', action: 'quit' },
    ];
    var self = this;
    items.forEach(function (item) {
      var div = document.createElement('div');
      div.className = 'context-menu-item';
      div.textContent = item.label;
      div.style.cssText = 'padding:8px 14px;cursor:pointer;color:#e0e0e0;font-size:13px;';
      div.addEventListener('mouseenter', function () { div.style.background = 'rgba(255,255,255,0.1)'; });
      div.addEventListener('mouseleave', function () { div.style.background = 'transparent'; });
      div.addEventListener('click', function (e) {
        e.stopPropagation();
        self._onMenuAction(item.action);
        self.hideContextMenu();
      });
      menu.appendChild(div);
    });
    document.body.appendChild(menu);
    this._menuEl = menu;
  };

  UIManager.prototype._onMenuAction = function (action) {
    // onMenuClose will be triggered by hideContextMenu()
    switch (action) {
      case 'chat':
        this.toggleChatPanel();
        break;
      case 'status':
        this.toggleStatusPanel();
        break;
      case 'settings':
        if (window.electronAPI && window.electronAPI.openSettings) {
          window.electronAPI.openSettings();
        }
        break;
      case 'editMode':
        if (window.electronAPI && window.electronAPI.setEditMode) {
          window.electronAPI.setEditMode(!this.editMode);
        }
        break;
      case 'pierce':
        this.togglePierce();
        break;
      case 'quit':
        if (window.electronAPI && window.electronAPI.quitApp) {
          window.electronAPI.quitApp();
        }
        break;
      default:
        break;
    }
  };

  UIManager.prototype.hideContextMenu = function () {
    if (this._menuEl && this._menuEl.parentNode) {
      if (DEBUG) console.log('[renderer] hideContextMenu 调用, 即将移除菜单 DOM');
      this._menuEl.parentNode.removeChild(this._menuEl);
      this._menuEl = null;
      if (typeof this.onMenuClose === 'function') this.onMenuClose();
      if (window.electronAPI && window.electronAPI.notifyMenuClosed) window.electronAPI.notifyMenuClosed();
    }
  };

  UIManager.prototype.toggleContextMenu = function (x, y) {
    if (this._menuEl) this.hideContextMenu();
    else this.showContextMenu(x, y);
  };

  UIManager.prototype.toggleChatPanel = function () {
    if (!this.chatPanel) return;
    this.chatPanel.classList.toggle('hidden');
  };

  UIManager.prototype.toggleStatusPanel = function () {
    if (!this.statusPanel) return;
    this.statusPanel.classList.toggle('hidden');
  };

  UIManager.prototype.showChatPanel = function () {
    if (this.chatPanel) this.chatPanel.classList.remove('hidden');
  };

  UIManager.prototype.hideChatPanel = function () {
    if (this.chatPanel) this.chatPanel.classList.add('hidden');
  };

  UIManager.prototype.showStatusPanel = function () {
    if (this.statusPanel) this.statusPanel.classList.remove('hidden');
  };

  UIManager.prototype.hideStatusPanel = function () {
    if (this.statusPanel) this.statusPanel.classList.add('hidden');
  };

  UIManager.prototype.togglePierce = function () {
    this.pierce = !this.pierce;
    document.body.classList.toggle('pierce', this.pierce);
    if (window.electronAPI && window.electronAPI.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(this.pierce);
    }
  };

  UIManager.prototype.setStatusRoleName = function (name) {
    var el = document.getElementById('status-role-name');
    if (el) el.textContent = name || '-';
  };

  UIManager.prototype.destroy = function () {
    this.hideContextMenu();
  };

  global.UIManager = UIManager;
})(typeof window !== 'undefined' ? window : this);
