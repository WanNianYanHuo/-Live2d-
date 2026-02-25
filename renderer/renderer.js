/**
 * 主窗口渲染进程入口
 * - 初始化 Live2D、UI、状态机
 * - 鼠标拖动窗口、右键菜单
 * - 监听角色/LLM 热切换
 */
(function () {
  var pathsPromise = null;
  var live2dManager = null;
  var uiManager = null;
  var stateMachine = null;
  var configManager = null;
  var motionManagerInstance = null;
  var bubbleUI = null;
  var bubbleManager = null;
  var chatBarOffset = { x: 0, y: 120 };
  window.bubbleEnabled = true;
  var _chatBarDragging = false;
  var _chatBarTickerBound = null;

  function getPaths() {
    if (!pathsPromise && window.electronAPI && window.electronAPI.getPaths) {
      pathsPromise = window.electronAPI.getPaths();
    }
    return pathsPromise || Promise.resolve({});
  }

  /** 将相对路径（如 models/xxx/model.model3.json）转为 pet:// 绝对 URL */
  function resolveModelPath(relativePath) {
    if (!relativePath) return Promise.resolve(null);
    if (relativePath.indexOf('pet://') === 0) return Promise.resolve(relativePath);
    if (window.electronAPI && window.electronAPI.resolveModelPath) {
      return window.electronAPI.resolveModelPath(relativePath);
    }
    return getPaths().then(function (p) {
      if (!p.appPath) return null;
      var seg = relativePath.replace(/\\/g, '/');
      return p.appPath + (p.appPath.endsWith('/') ? '' : '/') + seg;
    });
  }

  function initDrag() {
    document.body.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (e.target.closest && e.target.closest('#context-menu')) return;
      if (e.target.closest && e.target.closest('.panel')) return;
    });
  }

  var _editModeWindowDragCleanup = null;

  function enableWindowDragInEditMode() {
    if (!live2dManager || !live2dManager.app || !window.electronAPI || !window.electronAPI.getWindowBounds || !window.electronAPI.setWindowPosition) return;
    disableWindowDragInEditMode();
    var app = live2dManager.app;
    var stage = app.stage;
    if (stage.eventMode !== undefined) stage.eventMode = 'static';
    else stage.interactive = true;
    if (stage.hitArea === undefined || stage.hitArea === null) {
      stage.hitArea = new PIXI.Rectangle(0, 0, app.screen.width, app.screen.height);
    } else {
      stage.hitArea.x = 0;
      stage.hitArea.y = 0;
      stage.hitArea.width = app.screen.width;
      stage.hitArea.height = app.screen.height;
    }
    var startClientX, startClientY, startBounds;
    function onStagePointerDown(e) {
      if (e.button !== 0) return;
      if (live2dManager.hitTestModel(e.global)) return;
      window.electronAPI.getWindowBounds().then(function (bounds) {
        if (!bounds) return;
        var oe = (e.data && e.data.originalEvent) ? e.data.originalEvent : e;
        startClientX = oe.clientX;
        startClientY = oe.clientY;
        startBounds = bounds;
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
      });
    }
    function onMove(e) {
      if (startBounds == null) return;
      var dx = e.clientX - startClientX;
      var dy = e.clientY - startClientY;
      window.electronAPI.setWindowPosition(startBounds.x + dx, startBounds.y + dy);
    }
    function onUp() {
      startBounds = null;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    }
    stage.on('pointerdown', onStagePointerDown);
    _editModeWindowDragCleanup = function () {
      stage.removeListener('pointerdown', onStagePointerDown);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      if (stage.eventMode !== undefined) stage.eventMode = 'auto';
      else stage.interactive = false;
      stage.hitArea = null;
      _editModeWindowDragCleanup = null;
    };
  }

  function disableWindowDragInEditMode() {
    if (typeof _editModeWindowDragCleanup === 'function') {
      _editModeWindowDragCleanup();
    }
  }

  var _editModeResizeCleanup = null;
  var _editModeWheelCleanup = null;
  var MIN_W = 200;
  var MAX_W = 800;
  var MIN_H = 200;
  var MAX_H = 900;
  var MIN_MODEL_SCALE = 0.05;
  var MAX_MODEL_SCALE = 1.5;

  function enableEditModeResizeHandles() {
    disableEditModeResizeHandles();
    if (!window.electronAPI || !window.electronAPI.getWindowBounds || !window.electronAPI.setWindowBounds) return;
    var wrap = document.createElement('div');
    wrap.id = 'edit-mode-resize-wrap';
    wrap.className = 'edit-mode-resize-handles';
    wrap.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9996;';
    var edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
    edges.forEach(function (edge) {
      var el = document.createElement('div');
      el.className = 'edit-mode-resize-handle';
      el.setAttribute('data-edge', edge);
      el.style.pointerEvents = 'auto';
      wrap.appendChild(el);
    });
    document.body.appendChild(wrap);

    var startBounds = null;
    var startClientX = 0;
    var startClientY = 0;
    var currentEdge = null;

    function computeBounds(e) {
      if (!startBounds || !currentEdge) return null;
      var dx = e.clientX - startClientX;
      var dy = e.clientY - startClientY;
      var x = Number(startBounds.x);
      var y = Number(startBounds.y);
      var w = Number(startBounds.width) || 320;
      var h = Number(startBounds.height) || 480;
      if (isNaN(x)) x = 0;
      if (isNaN(y)) y = 0;
      if (currentEdge.indexOf('e') >= 0) w = Math.min(MAX_W, Math.max(MIN_W, w + dx));
      if (currentEdge.indexOf('w') >= 0) {
        w = Math.min(MAX_W, Math.max(MIN_W, w - dx));
        x = Number(startBounds.x) + (Number(startBounds.width) || 320) - w;
        if (isNaN(x)) x = 0;
      }
      if (currentEdge.indexOf('s') >= 0) h = Math.min(MAX_H, Math.max(MIN_H, h + dy));
      if (currentEdge.indexOf('n') >= 0) {
        h = Math.min(MAX_H, Math.max(MIN_H, h - dy));
        y = Number(startBounds.y) + (Number(startBounds.height) || 480) - h;
        if (isNaN(y)) y = 0;
      }
      return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
    }

    function onMove(e) {
      var b = computeBounds(e);
      if (!b) return;
      var x = Number(b.x);
      var y = Number(b.y);
      var w = Number(b.width);
      var h = Number(b.height);
      if (isNaN(x) || isNaN(y)) return;
      if (isNaN(w) || w <= 0) w = startBounds ? startBounds.width : 320;
      if (isNaN(h) || h <= 0) h = startBounds ? startBounds.height : 480;
      window.electronAPI.setWindowBounds(x, y, w, h);
    }
    function onUp() {
      currentEdge = null;
      startBounds = null;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    }

    wrap.querySelectorAll('.edit-mode-resize-handle').forEach(function (el) {
      el.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        currentEdge = el.getAttribute('data-edge');
        startClientX = e.clientX;
        startClientY = e.clientY;
        window.electronAPI.getWindowBounds().then(function (b) {
          startBounds = b;
          document.addEventListener('pointermove', onMove);
          document.addEventListener('pointerup', onUp);
          document.addEventListener('pointercancel', onUp);
        });
      });
    });

    _editModeResizeCleanup = function () {
      var w = document.getElementById('edit-mode-resize-wrap');
      if (w && w.parentNode) w.parentNode.removeChild(w);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      _editModeResizeCleanup = null;
    };
  }

  function disableEditModeResizeHandles() {
    if (typeof _editModeResizeCleanup === 'function') _editModeResizeCleanup();
  }

  function enableEditModeWheelScale() {
    disableEditModeWheelScale();
    var container = document.getElementById('canvas-container');
    if (!container || !live2dManager || !window.electronAPI || !window.electronAPI.storageRead || !window.electronAPI.storageWrite) return;
    function onWheel(e) {
      e.preventDefault();
      var delta = e.deltaY > 0 ? -0.05 : 0.05;
      var next = (live2dManager.modelScale || 0.35) + delta;
      next = Math.max(MIN_MODEL_SCALE, Math.min(MAX_MODEL_SCALE, next));
      live2dManager.setModelScale(next);
      window.electronAPI.storageRead('config.json').then(function (config) {
        config = config || {};
        config.modelScale = next;
        return window.electronAPI.storageWrite('config.json', config);
      }).catch(function () {});
    }
    container.addEventListener('wheel', onWheel, { passive: false });
    _editModeWheelCleanup = function () {
      container.removeEventListener('wheel', onWheel);
      _editModeWheelCleanup = null;
    };
  }

  function disableEditModeWheelScale() {
    if (typeof _editModeWheelCleanup === 'function') _editModeWheelCleanup();
  }

  var _chatBarDragCleanup = null;
  function enableChatBarDragInEditMode() {
    disableChatBarDragInEditMode();
    var bar = document.getElementById('chat-bar');
    if (!bar || !configManager) return;
    var startX = 0, startY = 0, startLeft = 0, startTop = 0;
    function onMove(e) {
      bar.style.left = e.clientX + 'px';
      bar.style.top = e.clientY + 'px';
    }
    function onUp(e) {
      _chatBarDragging = false;
      bar.classList.remove('chat-bar-dragging');
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      var m = live2dManager && live2dManager.currentModel;
      if (m) {
        chatBarOffset.x = e.clientX - m.x;
        chatBarOffset.y = e.clientY - m.y;
        configManager.read().then(function (cfg) {
          cfg = cfg || {};
          cfg.chatBarOffset = { x: chatBarOffset.x, y: chatBarOffset.y };
          return configManager.write(cfg);
        }).then(function () {
          if (window.electronAPI && window.electronAPI.notifyUserConfigChanged) window.electronAPI.notifyUserConfigChanged();
        });
      }
    }
    function onDown(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      _chatBarDragging = true;
      bar.classList.add('chat-bar-dragging');
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    }
    bar.addEventListener('pointerdown', onDown, { capture: true });
    _chatBarDragCleanup = function () {
      _chatBarDragging = false;
      bar.classList.remove('chat-bar-dragging');
      bar.removeEventListener('pointerdown', onDown, { capture: true });
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      _chatBarDragCleanup = null;
    };
  }
  function disableChatBarDragInEditMode() {
    if (typeof _chatBarDragCleanup === 'function') _chatBarDragCleanup();
  }

  var _bubbleDragCleanup = null;
  /** 气泡始终可拖拽：创建时或退出编辑模式后启用，拖完写入配置（有 configManager 时） */
  function enableBubbleDragAlways() {
    if (!bubbleUI) return;
    bubbleUI.setModel(live2dManager && live2dManager.currentModel);
    bubbleUI.enableBubbleDrag(function (offset) {
      if (configManager) {
        configManager.read().then(function (cfg) {
          cfg = cfg || {};
          cfg.bubbleOffset = { x: offset.x, y: offset.y };
          return configManager.write(cfg);
        }).then(function () {
          if (window.electronAPI && window.electronAPI.notifyUserConfigChanged) window.electronAPI.notifyUserConfigChanged();
        });
      }
    });
  }
  function enableBubbleDragInEditMode() {
    disableBubbleDragInEditMode();
    if (!bubbleUI) return;
    bubbleUI.setModel(live2dManager && live2dManager.currentModel);
    bubbleUI.enableBubbleDrag(function (offset) {
      configManager.read().then(function (cfg) {
        cfg = cfg || {};
        cfg.bubbleOffset = { x: offset.x, y: offset.y };
        return configManager.write(cfg);
      }).then(function () {
        if (window.electronAPI && window.electronAPI.notifyUserConfigChanged) window.electronAPI.notifyUserConfigChanged();
      });
      enableBubbleDragAlways();
    });
    _bubbleDragCleanup = function () {
      if (bubbleUI && bubbleUI.disableBubbleDrag) bubbleUI.disableBubbleDrag();
      _bubbleDragCleanup = null;
    };
  }
  function disableBubbleDragInEditMode() {
    if (typeof _bubbleDragCleanup === 'function') {
      _bubbleDragCleanup();
    } else if (bubbleUI && bubbleUI.disableBubbleDrag) {
      bubbleUI.disableBubbleDrag();
    }
    if (bubbleManager && bubbleManager.setDragEnabled) bubbleManager.setDragEnabled(false);
  }

  var isDebug = typeof location !== 'undefined' && location.search.indexOf('debug=1') >= 0;
  function init() {
    if (isDebug) console.log('[renderer] init 开始');
    live2dManager = new window.Live2DManager();
    /** 发送前确保 DOM 气泡可用，不依赖 live2d init 的 .then()，无 app 时用 RAF 驱动位置 */
    window.ensureBubbleManager = function () {
      if (window.bubbleEnabled === false) return null;
      if (bubbleManager) return bubbleManager;
      if (!live2dManager || !window.BubbleManager) return null;
      try {
        function getRect() {
          try {
            var canvas = document.getElementById('canvas-container');
            if (!canvas) return { left: 0, top: 0, right: 100, bottom: 100 };
            var rect = canvas.getBoundingClientRect();
            var m = live2dManager.currentModel;
            if (!live2dManager.app || !m) return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
            var scaleX = rect.width / live2dManager.app.screen.width;
            var scaleY = rect.height / live2dManager.app.screen.height;
            var mx = rect.left + m.x * scaleX;
            var my = rect.top + m.y * scaleY;
            var w = (typeof m.width === 'number' ? m.width : 100) * scaleX;
            var h = (typeof m.height === 'number' ? m.height : 200) * scaleY;
            return { left: mx - w / 2, top: my - h, right: mx + w / 2, bottom: my };
          } catch (e) {
            return { left: 0, top: 0, right: 100, bottom: 100 };
          }
        }
        bubbleManager = new window.BubbleManager({
          getRect: getRect,
          onDragEnd: function (c) {
            if (window.electronAPI && window.electronAPI.storageWrite) {
              window.electronAPI.storageWrite('bubble_config.json', c);
            }
          },
        });
        bubbleManager.setDragEnabled(document.body.classList.contains('edit-mode'));
        if (live2dManager.app && live2dManager.app.ticker) {
          live2dManager.app.ticker.add(function () {
            if (bubbleManager && bubbleManager.updatePosition) bubbleManager.updatePosition();
          });
        } else {
          (function raf() {
            if (bubbleManager && bubbleManager.updatePosition) bubbleManager.updatePosition();
            requestAnimationFrame(raf);
          })();
        }
        if (window.electronAPI && window.electronAPI.storageRead) {
          window.electronAPI.storageRead('bubble_config.json').then(function (raw) {
            var cfg = {};
            if (raw != null) {
              try { cfg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) {}
            }
            if (bubbleManager) {
              if (cfg.offsetX != null || cfg.offsetY != null) bubbleManager.setOffset(cfg.offsetX, cfg.offsetY);
              if (cfg.width != null || cfg.height != null) bubbleManager.setSize(cfg.width, cfg.height);
            }
          }).catch(function () {});
        }
      } catch (e) {
        if (isDebug) console.warn('[renderer] ensureBubbleManager:', e);
      }
      return bubbleManager;
    };
    uiManager = new window.UIManager();
    stateMachine = new window.StateMachine();
    configManager = window.ConfigManager ? new window.ConfigManager(window.electronAPI) : null;
    motionManagerInstance = window.MotionManager ? new window.MotionManager() : null;

    stateMachine.onRandomMotion = function () {
      if (live2dManager) live2dManager.playRandomMotion('idle');
      if (bubbleUI && live2dManager && live2dManager.currentModel) {
        bubbleUI.setModel(live2dManager.currentModel);
        var opts = { maxDuration: 2200, fontSize: 18 };
        if (isDebug) opts.debug = true;
        bubbleUI.showText('…', opts);
      }
    };

    uiManager.onMenuOpen = function () {
      stateMachine.openMenu();
    };
    uiManager.onMenuClose = function () {
      stateMachine.closeMenu();
    };

    uiManager.init();
    var footerBug = document.getElementById('app-footer-bug');
    if (footerBug && window.electronAPI && window.electronAPI.openExternalUrl) {
      footerBug.addEventListener('click', function () {
        window.electronAPI.openExternalUrl('https://www.bilibili.com/opus/1172599721909288992?spm_id_from=333.1365.0.0');
      });
    }

    stateMachine.setState(window.STATES.IDLE);
    if (isDebug) console.log('[renderer] init 完成，UIManager 已初始化');

    var container = document.getElementById('canvas-container');
    if (!container) return;

    var live2dInitPromise = live2dManager.init(container).then(function () {
      if (window.BubbleUI && live2dManager.app) {
        bubbleUI = new window.BubbleUI(live2dManager.app, live2dManager.app.stage);
        if (document.body.classList.contains('edit-mode')) enableBubbleDragInEditMode();
      }
      function getBubbleAnchorRect() {
        try {
          var canvas = document.getElementById('canvas-container');
          if (!canvas) return { left: 0, top: 0, right: 100, bottom: 100 };
          var rect = canvas.getBoundingClientRect();
          var m = live2dManager.currentModel;
          if (!live2dManager.app || !m) return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
          var scaleX = rect.width / live2dManager.app.screen.width;
          var scaleY = rect.height / live2dManager.app.screen.height;
          var mx = rect.left + m.x * scaleX;
          var my = rect.top + m.y * scaleY;
          var w = (typeof m.width === 'number' ? m.width : 100) * scaleX;
          var h = (typeof m.height === 'number' ? m.height : 200) * scaleY;
          return { left: mx - w / 2, top: my - h, right: mx + w / 2, bottom: my };
        } catch (e) {
          return { left: 0, top: 0, right: 100, bottom: 100 };
        }
      }
      try {
        if (window.BubbleManager && live2dManager.app) {
          bubbleManager = new window.BubbleManager({
            getRect: getBubbleAnchorRect,
            onDragEnd: function (c) {
              if (window.electronAPI && window.electronAPI.storageWrite) {
                window.electronAPI.storageWrite('bubble_config.json', c);
              }
            },
          });
          bubbleManager.setDragEnabled(document.body.classList.contains('edit-mode'));
          if (live2dManager.app.ticker) {
            live2dManager.app.ticker.add(function () {
              if (bubbleManager && bubbleManager.updatePosition) bubbleManager.updatePosition();
            });
          }
          if (window.electronAPI && window.electronAPI.storageRead) {
            window.electronAPI.storageRead('bubble_config.json').then(function (raw) {
              var cfg = {};
              if (raw != null) {
                try { cfg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) {}
              }
              if (bubbleManager) {
                if (cfg.offsetX != null || cfg.offsetY != null) bubbleManager.setOffset(cfg.offsetX, cfg.offsetY);
                if (cfg.width != null || cfg.height != null) bubbleManager.setSize(cfg.width, cfg.height);
              }
            }).catch(function () {});
            window.electronAPI.storageRead('bubble_content.json').then(function (raw) {
              var content = {};
              if (raw != null) {
                try { content = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) {}
              }
              var greeting = (content && content.greeting) ? String(content.greeting).trim() : '';
              if (!greeting) greeting = '你好呀，我是桌面宠物～';
              if (window.bubbleEnabled && bubbleManager && greeting) {
                setTimeout(function () {
                  try {
                    if (window.bubbleEnabled && bubbleManager) {
                      bubbleManager.setText(greeting);
                      bubbleManager.show();
                      bubbleManager.scheduleAutoHide(60000);
                    }
                  } catch (e) {}
                }, 600);
              }
      /** 发送消息前确保气泡可用（DOM 气泡优先，未创建则补建） */
      window.ensureBubbleManager = function () {
        if (bubbleManager) return bubbleManager;
        if (!live2dManager || !live2dManager.app || !window.BubbleManager) return null;
        try {
          bubbleManager = new window.BubbleManager({
            getRect: getBubbleAnchorRect,
            onDragEnd: function (c) {
              if (window.electronAPI && window.electronAPI.storageWrite) {
                window.electronAPI.storageWrite('bubble_config.json', c);
              }
            },
          });
          if (live2dManager.app.ticker) {
            live2dManager.app.ticker.add(function () {
              if (bubbleManager && bubbleManager.updatePosition) bubbleManager.updatePosition();
            });
          }
          if (window.electronAPI && window.electronAPI.storageRead) {
            window.electronAPI.storageRead('bubble_config.json').then(function (raw) {
              var cfg = {};
              if (raw != null) {
                try { cfg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) {}
              }
              if (bubbleManager) {
                if (cfg.offsetX != null || cfg.offsetY != null) bubbleManager.setOffset(cfg.offsetX, cfg.offsetY);
                if (cfg.width != null || cfg.height != null) bubbleManager.setSize(cfg.width, cfg.height);
              }
            }).catch(function () {});
          }
        } catch (e) {
          if (isDebug) console.warn('[renderer] ensureBubbleManager:', e);
        }
        return bubbleManager;
      };
            }).catch(function () {
              if (window.bubbleEnabled && bubbleManager) {
                setTimeout(function () {
                  try {
                    if (window.bubbleEnabled && bubbleManager) {
                      bubbleManager.setText('你好呀，我是桌面宠物～');
                      bubbleManager.show();
                      bubbleManager.scheduleAutoHide(60000);
                    }
                  } catch (e) {}
                }, 600);
              }
            });
          }
        }
      } catch (e) {
        if (isDebug) console.warn('[renderer] BubbleManager init:', e);
      }
      /** 供动作/待机等显示字幕，与 AI 回复共用同一气泡（V3 DOM 优先）。options: maxDuration(ms) */
      window.showBubbleSubtitle = function (text, options) {
        if (!window.bubbleEnabled) return;
        var str = (text != null ? String(text) : '').trim() || '…';
        var ms = (options && options.maxDuration) || 2200;
        if (bubbleManager) {
          bubbleManager.setText(str);
          if (str) {
            bubbleManager.show();
            bubbleManager.scheduleAutoHide(ms);
          }
        } else if (bubbleUI && live2dManager && live2dManager.currentModel) {
          bubbleUI.setModel(live2dManager.currentModel);
          var opts = options || {};
          if (isDebug) opts.debug = true;
          bubbleUI.showText(str, opts);
        }
      };
      if (isDebug) {
        var debugEl = document.createElement('div');
        debugEl.id = 'bubble-debug-info';
        debugEl.style.cssText = 'position:fixed;top:8px;left:8px;z-index:10000;padding:8px 12px;background:rgba(0,0,0,0.85);color:#0f0;font-size:12px;font-family:monospace;border-radius:6px;pointer-events:none;-webkit-app-region:no-drag;';
        debugEl.innerHTML = '气泡: --';
        document.body.appendChild(debugEl);
        if (live2dManager.app && live2dManager.app.ticker) {
          live2dManager.app.ticker.add(function () {
            if (!debugEl.parentNode || !bubbleUI) return;
            var pos = bubbleUI.getPosition();
            debugEl.textContent = '气泡 x=' + pos.x + ' y=' + pos.y + ' w=' + pos.w + ' h=' + pos.h + ' visible=' + pos.visible;
          });
        }
        setTimeout(function () {
          if (live2dManager.currentModel && bubbleUI) window.showBubbleSubtitle('气泡测试', { maxDuration: 60000 });
        }, 2000);
      }
      var chatBarEl = document.getElementById('chat-bar');
      if (live2dManager.app && live2dManager.app.ticker && chatBarEl) {
        _chatBarTickerBound = function () {
          if (_chatBarDragging) return;
          if (!chatBarEl || chatBarEl.classList.contains('hidden')) return;
          var m = live2dManager.currentModel;
          var cx = chatBarOffset.x;
          var cy = chatBarOffset.y;
          if (m) {
            chatBarEl.style.left = (m.x + cx) + 'px';
            chatBarEl.style.top = (m.y + cy) + 'px';
          } else {
            var W = live2dManager.app.screen.width;
            var H = live2dManager.app.screen.height;
            chatBarEl.style.left = (W / 2) + 'px';
            chatBarEl.style.top = (H - 44) + 'px';
          }
        };
        live2dManager.app.ticker.add(_chatBarTickerBound);
      }
      showNoModelPlaceholder();
      loadConfigAndModel().then(function () {
        // 若仍无模型（无角色或角色路径无效），尝试从 models/ 发现首个 .model3.json 并加载
        var ph = document.getElementById('no-model-placeholder');
        if (ph && !ph.classList.contains('hidden') && window.electronAPI && window.electronAPI.discoverFirstModel) {
          window.electronAPI.discoverFirstModel().then(function (relativePath) {
            if (!relativePath || isInvalidModelPath(relativePath)) return;
            return resolveModelPath(relativePath).then(function (fullPath) {
              if (!fullPath || !live2dManager) return;
              clearModelHelpers();
            return live2dManager.loadModel(fullPath).then(function () {
              hideNoModelPlaceholder();
              applyUserConfigAfterLoad(live2dManager.currentModel, fullPath);
            });
            });
          }).catch(function () {});
        }
      }).catch(function () {});
    }).catch(function (err) {
      console.warn('Live2D init failed:', err);
    });
    live2dManager._initPromise = live2dInitPromise;

    window.llmManager = new window.LLMManager(window.electronAPI);
    if (window.electronAPI) {
      window.electronAPI.onRoleChanged(function () {
        loadConfigAndModel();
      });
      window.electronAPI.onLlmChanged(function () {
        window.electronAPI.storageRead('config.json').then(function (config) {
          if (config && config.llm) window.llmManager.setProvider(config.llm);
        });
      });
      window.electronAPI.onLoadModel(function (modelPath) {
        if (isInvalidModelPath(modelPath)) {
          showNoModelPlaceholder();
          return;
        }
        var initDone = live2dInitPromise || Promise.resolve();
        initDone.then(function () {
          return resolveModelPath(modelPath);
        }).then(function (fullPath) {
          if (!fullPath || !live2dManager) return;
          if (isDebug) console.log('[renderer] onLoadModel 开始加载:', fullPath);
          clearModelHelpers();
        return live2dManager.loadModel(fullPath).then(function () {
            hideNoModelPlaceholder();
            applyUserConfigAfterLoad(live2dManager.currentModel, fullPath);
            if (isDebug) console.log('[renderer] 模型已显示');
          }).catch(function (e) {
            if (isDebug) console.warn('[renderer] 模型加载失败:', e);
            showNoModelPlaceholder();
          });
        }).catch(function (e) {
          if (isDebug) console.warn('[renderer] resolveModelPath 失败:', e);
          showNoModelPlaceholder();
        });
      });
      // Windows 下右键由主进程 WM_INITMENU 转发：
      // - 首次右键：打开软件菜单（UIManager 的自定义菜单）
      // - 当软件菜单已打开时：再次右键关闭软件菜单（并顺便隐藏气泡），不再触发系统菜单
      window.electronAPI.onShowContextMenu(function (x, y) {
        if (bubbleManager && bubbleManager.consumeRightDrag && bubbleManager.consumeRightDrag()) return;
        if (!uiManager) {
          console.log('[renderer:onShowContextMenu] uiManager 不存在，忽略此次事件');
          return;
        }
        var menuOpen = !!uiManager._menuEl;
        console.log('[renderer:onShowContextMenu] 收到 show-context-menu, x=', x, 'y=', y, 'menuOpen=', menuOpen,
          'bubbleManagerVisible=', !!(bubbleManager && bubbleManager.isVisible && bubbleManager.isVisible()),
          'hasBubbleUI=', !!bubbleUI);
        if (!menuOpen) {
          console.log('[renderer:onShowContextMenu] 菜单当前关闭 -> 打开菜单');
          if (uiManager.toggleContextMenu) uiManager.toggleContextMenu(x, y);
          else if (uiManager.showContextMenu) uiManager.showContextMenu(x, y);
        } else {
          console.log('[renderer:onShowContextMenu] 菜单当前已打开 -> 先关闭软件菜单，再隐藏气泡');
          // 先关闭软件菜单（会通过 UIManager 内部触发 menu-closed，通知主进程更新 _menuOpen=false）
          if (uiManager.hideContextMenu) uiManager.hideContextMenu();
          // 顺便把气泡也收起来
          if (bubbleManager && bubbleManager.isVisible && bubbleManager.isVisible() && bubbleManager.hide) {
            console.log('[renderer:onShowContextMenu] 调用 bubbleManager.hide() 隐藏 DOM 气泡');
            bubbleManager.hide();
          } else if (bubbleUI && bubbleUI.hide) {
            console.log('[renderer:onShowContextMenu] bubbleManager 不可用，调用 bubbleUI.hide() 隐藏旧版 Pixi 气泡');
            bubbleUI.hide();
          } else {
            console.log('[renderer:onShowContextMenu] 未找到可关闭的气泡（bubbleManager/bubbleUI 均不存在或不可见）');
          }
        }
      });
      if (window.electronAPI.onPierceChanged) {
        window.electronAPI.onPierceChanged(function (enabled) {
          if (uiManager) uiManager.pierce = !!enabled;
          document.body.classList.toggle('pierce', !!enabled);
        });
      }
      window.electronAPI.onWindowConfigChanged(function () {
        window.electronAPI.storageRead('config.json').then(function (config) {
          if (config && config.modelScale != null && live2dManager.setModelScale) live2dManager.setModelScale(config.modelScale);
        });
      });
      if (window.electronAPI.onConfigChanged) {
        window.electronAPI.onConfigChanged(function () {
          window.electronAPI.storageRead('config.json').then(function (config) {
            window.bubbleEnabled = config && config.bubbleEnabled !== false;
            if (bubbleManager && !window.bubbleEnabled && bubbleManager.hide) bubbleManager.hide();
          });
        });
      }
      window.electronAPI.onEditModeChanged(function (enabled) {
        if (uiManager) uiManager.setEditModeState(enabled);
        if (enabled) document.body.classList.add('edit-mode');
        else document.body.classList.remove('edit-mode');
        var container = document.getElementById('canvas-container');
        if (container) container.style.webkitAppRegion = enabled ? 'no-drag' : 'drag';
        if (live2dManager) {
          if (enabled) {
            live2dManager.enableModelDrag(function (offset) {
              if (!configManager) return;
              configManager.read().then(function (cfg) {
                cfg = cfg || {};
                cfg.modelOffset = { x: offset.x, y: offset.y };
                return configManager.write(cfg);
              }).then(function () {
                if (window.electronAPI && window.electronAPI.notifyUserConfigChanged) window.electronAPI.notifyUserConfigChanged();
              });
            });
            enableWindowDragInEditMode();
            enableEditModeResizeHandles();
            enableEditModeWheelScale();
            enableChatBarDragInEditMode();
            enableBubbleDragInEditMode();
            if (bubbleManager && bubbleManager.setDragEnabled) bubbleManager.setDragEnabled(true);
          } else {
            live2dManager.disableModelDrag();
            disableWindowDragInEditMode();
            disableEditModeResizeHandles();
            disableEditModeWheelScale();
            disableChatBarDragInEditMode();
            disableBubbleDragInEditMode();
          }
        }
        var hint = document.getElementById('edit-mode-hint');
        if (enabled) {
          if (!hint) {
            hint = document.createElement('div');
            hint.id = 'edit-mode-hint';
            hint.style.cssText = 'position:fixed;bottom:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.7);color:#fff;padding:6px 12px;border-radius:6px;font-size:12px;z-index:9998;-webkit-app-region:no-drag;pointer-events:none;';
            document.body.appendChild(hint);
          }
          hint.textContent = '编辑模式：拖动模型/对话栏/气泡 | 拖动空白移动窗口 | 边角改窗口 | 滚轮改模型';
          hint.classList.remove('hidden');
        } else if (hint) {
          hint.classList.add('hidden');
        }
      });
      window.electronAPI.onUserConfigChanged(function () {
        if (!live2dManager || !live2dManager.currentModel) return;
        if (!configManager) return;
        configManager.read().then(function (cfg) {
          var model = live2dManager.currentModel;
          if (window.PartManager) {
            var vis = cfg && cfg.partsVisibility && typeof cfg.partsVisibility === 'object' && Object.keys(cfg.partsVisibility).length > 0;
            if (vis) {
              window.PartManager.applyVisibility(model, cfg.partsVisibility);
            } else {
              var parts = window.PartManager.getAllParts(model);
              for (var i = 0; i < parts.length; i++) {
                window.PartManager.setPartOpacityById(model, parts[i].id, 1);
              }
            }
          }
          if (window.MotionManager && motionManagerInstance) {
            motionManagerInstance.stopAutoMotions();
            if (cfg && cfg.defaultMotionGroup != null) {
              window.MotionManager.playMotion(model, cfg.defaultMotionGroup || 'Idle', typeof cfg.defaultMotionIndex === 'number' ? cfg.defaultMotionIndex : 0);
            } else {
              window.MotionManager.playMotion(model, 'Idle', 0);
            }
            if (cfg && cfg.autoMotions && cfg.autoMotions.length) {
              motionManagerInstance.startAutoMotions(model, { autoMotions: cfg.autoMotions, intervalMin: cfg.autoMotionIntervalMin, intervalMax: cfg.autoMotionIntervalMax });
            } else {
              motionManagerInstance.startAutoMotions(model, { autoMotions: ['Idle'] });
            }
          }
        });
      });
    }
    bindChatPanel();

    initDrag();
  }

  function showNoModelPlaceholder() {
    var el = document.getElementById('no-model-placeholder');
    if (el) el.classList.remove('hidden');
  }
  function hideNoModelPlaceholder() {
    var el = document.getElementById('no-model-placeholder');
    if (el) el.classList.add('hidden');
  }

  /** 模型加载完成后应用 user_config（部件可见性、默认动作、自动动作），并注册 getModelParts/setPartVisibility 供设置页调用 */
  function applyUserConfigAfterLoad(model, modelPath) {
    if (!model) return;
    if (motionManagerInstance) motionManagerInstance.stopAutoMotions();
    window.getModelParts = function () {
      return window.PartManager ? window.PartManager.getAllParts(live2dManager && live2dManager.currentModel) : [];
    };
    window.setPartVisibility = function (partId, visible) {
      if (window.PartManager && live2dManager && live2dManager.currentModel) {
        window.PartManager.setPartOpacityById(live2dManager.currentModel, partId, visible ? 1 : 0);
      }
    };
    window.getModelMotions = function () {
      return window.MotionManager ? window.MotionManager.getAllMotions(live2dManager && live2dManager.currentModel) : { groupNames: [], motionsByGroup: {} };
    };
    if (bubbleUI) bubbleUI.setModel(model);
    if (!configManager) return;
    configManager.read().then(function (cfg) {
      if (!cfg) cfg = { defaultMotionGroup: 'Idle', defaultMotionIndex: 0, autoMotions: ['Idle'] };
      if (cfg.modelOffset && live2dManager.setModelOffset) live2dManager.setModelOffset(cfg.modelOffset);
      if (cfg.chatBarOffset && typeof cfg.chatBarOffset.x === 'number' && typeof cfg.chatBarOffset.y === 'number') {
        chatBarOffset.x = cfg.chatBarOffset.x;
        chatBarOffset.y = cfg.chatBarOffset.y;
      }
      if (cfg.bubbleOffset && typeof cfg.bubbleOffset.x === 'number' && typeof cfg.bubbleOffset.y === 'number') {
        if (bubbleManager) bubbleManager.setOffset(cfg.bubbleOffset.x, cfg.bubbleOffset.y);
        if (bubbleUI && bubbleUI.setBubbleOffset) bubbleUI.setBubbleOffset(cfg.bubbleOffset);
      }
      if (bubbleUI && bubbleUI.show) bubbleUI.show();
      if (cfg.partsVisibility && window.PartManager) {
        window.PartManager.applyVisibility(model, cfg.partsVisibility);
      }
      var group = cfg.defaultMotionGroup || 'Idle';
      var idx = typeof cfg.defaultMotionIndex === 'number' ? cfg.defaultMotionIndex : 0;
      if (window.MotionManager) window.MotionManager.playMotion(model, group, idx);
      if (motionManagerInstance) {
        motionManagerInstance.startAutoMotions(model, {
          autoMotions: cfg.autoMotions,
          intervalMin: cfg.autoMotionIntervalMin,
          intervalMax: cfg.autoMotionIntervalMax,
        });
      }
    });
  }

  function clearModelHelpers() {
    if (motionManagerInstance) motionManagerInstance.stopAutoMotions();
    window.getModelParts = function () { return []; };
    window.setPartVisibility = function () {};
    if (bubbleManager && bubbleManager.hide) bubbleManager.hide();
    if (bubbleUI) {
      bubbleUI.setModel(null);
      bubbleUI.hide();
    }
  }

  /** 仅拦截旧版不存在的路径 models/default/model.json，允许 models/default/xxx.model3.json */
  function isInvalidModelPath(p) {
    if (!p || typeof p !== 'string') return true;
    var n = p.replace(/\\/g, '/');
    if (n === 'models/default/model.json') return true;
    if (p === 'model.json') return true;
    return false;
  }

  /** 从 config/roles 读取当前角色并加载对应模型；同时应用 modelScale；无有效角色时显示占位 */
  function loadConfigAndModel() {
    if (!window.electronAPI || !window.electronAPI.storageRead) return Promise.resolve();
    return Promise.all([
      window.electronAPI.storageRead('config.json'),
      window.electronAPI.storageRead('roles.json'),
    ]).then(function (results) {
      var config = results[0];
      var roles = results[1] || [];
      window.bubbleEnabled = config && config.bubbleEnabled !== false;
      var currentRoleId = (config && config.current_role) || null;
      live2dManager.setRoles(roles);
      live2dManager.setCurrentRoleId(currentRoleId);
      if (live2dManager.setModelScale && config && config.modelScale != null) live2dManager.setModelScale(config.modelScale);
      var role = currentRoleId ? roles.find(function (r) { return r.id === currentRoleId; }) : null;
      if (uiManager) uiManager.setStatusRoleName(role ? role.name : '-');
      if (window.llmManager && config && config.llm) window.llmManager.setProvider(config.llm);
      if (!role || !role.path || isInvalidModelPath(role.path)) {
        if (currentRoleId === 'default' && role && isInvalidModelPath(role.path) && window.electronAPI.storageWrite) {
          var next = (config && typeof config === 'object') ? Object.assign({}, config) : {};
          next.current_role = null;
          return window.electronAPI.storageWrite('config.json', next).then(function () { showNoModelPlaceholder(); });
        }
        showNoModelPlaceholder();
        return;
      }
      var initPromise = (live2dManager && live2dManager._initPromise) || Promise.resolve();
      return initPromise.then(function () {
        return resolveModelPath(role.path);
      }).then(function (fullPath) {
        if (!fullPath) {
          showNoModelPlaceholder();
          return;
        }
        clearModelHelpers();
        return live2dManager.loadModel(fullPath).then(function () {
          hideNoModelPlaceholder();
          applyUserConfigAfterLoad(live2dManager.currentModel, fullPath);
        }).catch(function (e) {
          showNoModelPlaceholder();
        });
      });
    }).catch(function () {
      showNoModelPlaceholder();
    });
  }

  var MAX_CHAT_HISTORY = 10;

  /** 若尚未创建气泡且 PIXI 画布已就绪，则创建气泡（解决 init 顺序或未创建导致的 null） */
  function ensureBubbleUI() {
    if (bubbleUI) return bubbleUI;
    if (live2dManager && live2dManager.app && window.BubbleUI) {
      bubbleUI = new window.BubbleUI(live2dManager.app, live2dManager.app.stage);
      if (document.body.classList.contains('edit-mode')) enableBubbleDragInEditMode();
    }
    return bubbleUI;
  }

  function bindChatPanel() {
    var input = document.getElementById('chat-input');
    var sendBtn = document.getElementById('chat-send');
    var messagesEl = document.getElementById('chat-messages');
    var toggleHistoryBtn = document.getElementById('chat-toggle-history');
    var historyPanel = document.getElementById('chat-history-panel');
    var historyCloseBtn = document.getElementById('chat-history-close');
    if (!input || !sendBtn || !messagesEl) return;

    var _streamChunkCount = 0;
    if (window.electronAPI && window.electronAPI.onLlmStreamChunk && window.electronAPI.onLlmStreamEnd) {
      window.electronAPI.onLlmStreamChunk(function (chunk) {
        _streamChunkCount++;
        if (_streamChunkCount === 1) console.log('[bubble] 收到首 chunk, 长度:', (chunk && chunk.length) || 0);
        if (typeof window._streamChunkCb === 'function') window._streamChunkCb(chunk);
      });
      window.electronAPI.onLlmStreamEnd(function () {
        console.log('[bubble] 流结束, 总 chunk 数:', _streamChunkCount);
        _streamChunkCount = 0;
        if (typeof window._streamEndCb === 'function') window._streamEndCb();
      });
    }

    function appendMessage(role, text) {
      var div = document.createElement('div');
      div.className = 'chat-msg';
      div.textContent = (role === 'user' ? '你: ' : '宠物: ') + text;
      div.style.marginBottom = '6px';
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function renderHistory(history) {
      messagesEl.innerHTML = '';
      (history || []).forEach(function (m) {
        appendMessage(m.role === 'user' ? 'user' : 'assistant', m.content || '');
      });
    }

    function saveChatHistory(history) {
      var list = history.slice(-MAX_CHAT_HISTORY);
      window.electronAPI.storageWrite('chat_history.json', list);
    }

    function loadChatHistory() {
      return window.electronAPI.storageRead('chat_history.json').then(function (list) {
        return Array.isArray(list) ? list : [];
      });
    }

    function showHistoryPanel() {
      loadChatHistory().then(renderHistory);
      if (historyPanel) historyPanel.classList.remove('hidden');
    }
    function hideHistoryPanel() {
      if (historyPanel) historyPanel.classList.add('hidden');
    }

    if (toggleHistoryBtn) {
      toggleHistoryBtn.addEventListener('click', function () {
        if (historyPanel && historyPanel.classList.contains('hidden')) showHistoryPanel();
        else hideHistoryPanel();
      });
    }
    if (historyCloseBtn) historyCloseBtn.addEventListener('click', hideHistoryPanel);

    sendBtn.addEventListener('click', function () {
      var text = (input.value || '').trim();
      if (!text) return;
      input.value = '';
      appendMessage('user', text);
      stateMachine.startTalking();
      console.log('[bubble] 发送:', text.slice(0, 30) + (text.length > 30 ? '...' : ''));
      loadChatHistory().then(function (history) {
        history.push({ role: 'user', content: text });
        ensureBubbleUI();
        if (typeof window.ensureBubbleManager === 'function') window.ensureBubbleManager();
        console.log('[bubble] ensureBubbleManager 后: bubbleManager=', !!bubbleManager, ', bubbleUI=', !!bubbleUI);
        var messages = history.map(function (m) { return { role: m.role, content: m.content }; });
        var ensureProvider = function () {
          if (window.llmManager && window.llmManager.provider) return Promise.resolve();
          if (!window.llmManager || !window.llmManager.setProvider) {
            console.warn('[bubble] ensureProvider: 缺少 llmManager.setProvider');
            return Promise.resolve();
          }
          var applyConfig = function (llmConfig) {
            if (!llmConfig || !llmConfig.type) return;
            try {
              window.llmManager.setProvider(llmConfig);
            } catch (e) {
              console.warn('[bubble] ensureProvider: setProvider 异常', e);
            }
          };
          if (!window.electronAPI || !window.electronAPI.storageRead) {
            applyConfig({ type: 'ollama', base_url: 'http://127.0.0.1:11434', model: 'qwen2.5' });
            return Promise.resolve();
          }
          return window.electronAPI.storageRead('config.json').then(function (cfg) {
            var llm = (cfg && cfg.llm) || null;
            if (llm && llm.type) {
              applyConfig(llm);
            } else {
              applyConfig({ type: 'ollama', base_url: 'http://127.0.0.1:11434', model: 'qwen2.5' });
            }
          }).catch(function (e) {
            console.warn('[bubble] ensureProvider: 读取 config 失败，使用默认 Ollama', e);
            applyConfig({ type: 'ollama', base_url: 'http://127.0.0.1:11434', model: 'qwen2.5' });
          });
        };
        return ensureProvider().then(function () {
          var hasProvider = !!(window.llmManager && window.llmManager.provider);
          var useStream = hasProvider && typeof window.llmManager.provider.chatStream === 'function';
          console.log('[bubble] provider=', hasProvider, ', useStream=', useStream, ', 进入流式=', !!(useStream && window.bubbleEnabled && (bubbleManager || bubbleUI)));
          if (useStream && window.bubbleEnabled && (bubbleManager || bubbleUI)) {
          var streamAccumulated = '';
          if (bubbleManager) {
            bubbleManager.clearStream();
            console.log('[bubble] 流式: 使用 bubbleManager.clearStream');
          } else {
            bubbleUI.setModel(live2dManager && live2dManager.currentModel);
            bubbleUI.clearStream();
            console.log('[bubble] 流式: 使用 bubbleUI.clearStream');
          }
          window._streamChunkCb = function (chunk) {
            streamAccumulated += chunk;
            if (!window.bubbleEnabled) return;
            if (bubbleManager) {
              try {
                bubbleManager.streamAppend(chunk);
              } catch (e) {
                console.warn('[bubble] streamAppend 异常:', e);
              }
              if (!bubbleManager.content && bubbleUI) bubbleUI.appendStream(chunk);
            } else if (bubbleUI) {
              bubbleUI.appendStream(chunk);
            }
          };
          window._streamEndCb = function () {
            window._streamChunkCb = null;
            window._streamEndCb = null;
            appendMessage('assistant', streamAccumulated.trim());
            history.push({ role: 'assistant', content: streamAccumulated.trim() });
            saveChatHistory(history);
            if (window.bubbleEnabled) {
              if (bubbleManager) {
                /* 不在此处 scheduleAutoHide：BubbleManager 在打字全部显示结束后会自己调 scheduleAutoHide(60s) */
                console.log('[bubble] 流结束: 内容长度=', streamAccumulated.length);
              } else if (bubbleUI && bubbleUI.streamEnd) bubbleUI.streamEnd();
            }
            stateMachine.stopTalking();
          };
          window.llmManager.chatStream(messages).then(function (res) {
            if (res && !res.ok) {
              window._streamChunkCb = null;
              window._streamEndCb = null;
              appendMessage('assistant', '[错误] ' + (res.error || res.status || '请求失败'));
              stateMachine.stopTalking();
            }
          }).catch(function (e) {
            window._streamChunkCb = null;
            window._streamEndCb = null;
            appendMessage('assistant', '[错误] ' + (e.message || '请求失败'));
            stateMachine.stopTalking();
          });
          return;
          }
          console.log('[bubble] 非流式: 调用 chat(messages)');
          return window.llmManager.chat(messages).then(function (reply) {
          var replyStr = reply != null ? String(reply) : '';
          appendMessage('assistant', replyStr);
          history.push({ role: 'assistant', content: replyStr });
          saveChatHistory(history);
          ensureBubbleUI();
          if (typeof window.ensureBubbleManager === 'function') window.ensureBubbleManager();
          console.log('[bubble] 非流式 reply 收到: 长度=', replyStr.length, ', bubbleManager=', !!bubbleManager, ', bubbleUI=', !!bubbleUI);
          if (window.bubbleEnabled) {
            if (bubbleManager) {
              try {
                bubbleManager.setText(replyStr);
                bubbleManager.show();
                bubbleManager.scheduleAutoHide(60000);
                 console.log('[bubble] 非流式: 已 bubbleManager.setText/show');
              } catch (e) {
                console.warn('[bubble] 非流式 bubbleManager 异常:', e);
              }
              if (!bubbleManager.content && bubbleUI) {
                bubbleUI.setModel(live2dManager && live2dManager.currentModel);
                bubbleUI.show(replyStr);
                console.log('[bubble] 非流式: 回退到 bubbleUI.show');
              }
            } else if (bubbleUI) {
              bubbleUI.setModel(live2dManager && live2dManager.currentModel);
              bubbleUI.show(replyStr);
              console.log('[bubble] 非流式: 使用 bubbleUI.show');
            } else {
              console.warn('[bubble] 非流式: 无 bubbleManager 且无 bubbleUI，气泡不显示');
            }
          }
        }).catch(function (e) {
          appendMessage('assistant', '[错误] ' + (e.message || '请求失败'));
        }).finally(function () {
          stateMachine.stopTalking();
        });
        });
      });
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') sendBtn.click();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
