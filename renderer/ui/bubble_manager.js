/**
 * 气泡 V3：DOM 层，智能边界避让 + 自动尾巴方向，支持 Markdown 显示与流式打字效果
 * - getRect: () => DOMRect 锚点区域（如画布或模型）
 * - onDragEnd: (config) => void 可选，拖完回写配置
 */
(function (global) {
  var DEFAULT_OFFSET_X = -140;
  var DEFAULT_OFFSET_Y = -220;
  var DEFAULT_WIDTH = 260;
  var DEFAULT_HEIGHT = 160;
  /** 内容少时气泡最小高度（约 2 行 + 内边距），字数增加时气泡随之增高直至 max */
  var MIN_CONTENT_HEIGHT = 72;
  var MAX_CONTENT_HEIGHT = 300;
  /** 全部显示结束后再过多久隐藏气泡（毫秒），默认 1 分钟 */
  var AUTO_HIDE_MS = 60000;
  /** 流式打字速度：每秒显示字符数 */
  var TYPING_CHARS_PER_SECOND = 24;
  var TYPING_INTERVAL_MS = Math.max(50, Math.floor(1000 / TYPING_CHARS_PER_SECOND));
  /** 打字时 DOM 更新节流（毫秒），减少对输入法切换的干扰 */
  var TYPING_DOM_UPDATE_THROTTLE_MS = 100;
  /** 位置更新节流（毫秒），减轻滑动时气泡抽动 */
  var POSITION_UPDATE_THROTTLE_MS = 80;

  function escapeHtml(s) {
    if (s == null) return '';
    var str = String(s);
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** 简单 Markdown 转 HTML（先转义再转换常见语法） */
  function markdownToHtml(text) {
    if (text == null || text === '') return '';
    var s = escapeHtml(String(text));
    if (!s) return '';
    var out = [];
    var inCodeBlock = false;
    var codeBlockBuf = [];
    var inList = false;
    var lines = s.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('```') === 0) {
        if (inList) { out.push('</ul>'); inList = false; }
        if (inCodeBlock) {
          out.push('<pre><code>' + codeBlockBuf.join('\n') + '</code></pre>');
          codeBlockBuf = [];
        }
        inCodeBlock = !inCodeBlock;
        continue;
      }
      if (inCodeBlock) {
        codeBlockBuf.push(line);
        continue;
      }
      var rest = line.replace(/^\s+/, '');
      if (rest.indexOf('### ') === 0) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push('<h3>' + rest.slice(4) + '</h3>');
      } else if (rest.indexOf('## ') === 0) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push('<h2>' + rest.slice(3) + '</h2>');
      } else if (rest.indexOf('# ') === 0) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push('<h1>' + rest.slice(2) + '</h1>');
      } else if (rest.indexOf('- ') === 0 || rest.indexOf('* ') === 0) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push('<li>' + rest.slice(2) + '</li>');
      } else {
        if (inList) { out.push('</ul>'); inList = false; }
        var inline = rest
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(/\*([^*]+)\*/g, '<em>$1</em>')
          .replace(/`([^`]+)`/g, '<code>$1</code>')
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
        out.push(inline ? '<p>' + inline + '</p>' : '<p><br/></p>');
      }
    }
    if (inList) out.push('</ul>');
    if (inCodeBlock && codeBlockBuf.length) {
      out.push('<pre><code>' + codeBlockBuf.join('\n') + '</code></pre>');
    }
    var html = out.join('');
    if (!html) html = '<p>' + s.replace(/\n/g, '<br/>') + '</p>';
    return html;
  }

  function BubbleManager(options) {
    options = options || {};
    this.getRect = typeof options.getRect === 'function' ? options.getRect : function () { return { left: 0, top: 0, right: 0, bottom: 0 }; };
    this.onDragEnd = typeof options.onDragEnd === 'function' ? options.onDragEnd : null;

    this.root = null;
    this.container = null;
    this.content = null;
    this._ensureElements();

    this.offsetX = options.offsetX != null ? Number(options.offsetX) : DEFAULT_OFFSET_X;
    this.offsetY = options.offsetY != null ? Number(options.offsetY) : DEFAULT_OFFSET_Y;
    this.width = options.width != null ? Math.max(220, Math.min(420, Number(options.width))) : DEFAULT_WIDTH;
    this.height = options.height != null ? Math.max(140, Math.min(300, Number(options.height))) : DEFAULT_HEIGHT;

    this.dragging = false;
    this._autoHideTimer = null;
    this._dragInited = false;
    this._streamBuffer = '';
    this._displayedLength = 0;
    this._typingTimerId = null;
    this._lastTypingDomUpdate = 0;
    this._lastPositionTime = null;
    /** 仅编辑模式下允许拖拽移动气泡；编辑模式下用右键拖拽气泡，左键留给模型 */
    this._dragEnabled = false;
    /** 右键拖拽发生了移动时置为 true，用于在 onShowContextMenu 时阻止弹出菜单 */
    this._rightDragMoved = false;

    if (this.container && this.content) {
      this.applySize();
      this.initDrag();
      this._dragInited = true;
    }
  }

  BubbleManager.prototype._ensureElements = function () {
    if (typeof document === 'undefined') return;
    if (!this.root) this.root = document.getElementById('bubble-root');
    if (!this.container) this.container = document.getElementById('bubble-container');
    if (!this.content) this.content = document.getElementById('bubble-content');
    if (this.root && this.container && this.content) {
      if (this.content && !this.content.classList.contains('bubble-markdown')) this.content.classList.add('bubble-markdown');
      if (this.content && !this.content.hasAttribute('tabindex')) this.content.setAttribute('tabindex', '-1');
      if (this.content && !this.content.hasAttribute('contenteditable')) this.content.setAttribute('contenteditable', 'false');
      if (!this._dragInited) {
        this._dragInited = true;
        this.applySize();
        this.initDrag();
      }
      return;
    }
    this._createBubbleDOM();
  };

  BubbleManager.prototype._createBubbleDOM = function () {
    if (typeof document === 'undefined' || !document.body) return;
    if (this.root && this.container && this.content) return;
    var root = document.getElementById('bubble-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'bubble-root';
      root.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:9990;';
      document.body.appendChild(root);
    }
    var container = document.getElementById('bubble-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'bubble-container';
      container.setAttribute('data-side', 'left');
      container.style.cssText = 'position:absolute;left:0;top:0;min-width:220px;min-height:140px;max-width:420px;max-height:300px;background:rgba(255,255,255,0.96);border-radius:18px;box-shadow:0 10px 30px rgba(0,0,0,0.18);overflow:hidden;display:none;pointer-events:auto;-webkit-app-region:no-drag;';
      root.appendChild(container);
    }
    var content = document.getElementById('bubble-content');
    if (!content) {
      var tail = document.createElement('div');
      tail.className = 'bubble-tail';
      tail.style.cssText = 'position:absolute;width:16px;height:16px;background:rgba(255,255,255,0.96);transform:rotate(45deg);left:-8px;top:40px;';
      container.appendChild(tail);
      content = document.createElement('div');
      content.id = 'bubble-content';
      content.className = 'bubble-markdown';
      content.setAttribute('tabindex', '-1');
      content.setAttribute('contenteditable', 'false');
      content.style.cssText = 'padding:18px;font-size:14px;line-height:1.6;word-break:break-word;color:#333;';
      container.appendChild(content);
    }
    this.root = root;
    this.container = container;
    this.content = content;
    if (!this._dragInited) {
      this._dragInited = true;
      this.applySize();
      this.initDrag();
    }
  };

  BubbleManager.prototype.applySize = function () {
    if (!this.container) {
      this._ensureElements();
      if (!this.container) return;
    }
    this.container.style.width = (this.width != null ? this.width : DEFAULT_WIDTH) + 'px';
    this.container.style.minHeight = MIN_CONTENT_HEIGHT + 'px';
    this.container.style.maxHeight = MAX_CONTENT_HEIGHT + 'px';
    this.container.style.height = 'auto';
    this.container.style.overflowY = 'auto';
  };

  BubbleManager.prototype.show = function () {
    this._ensureElements();
    if (!this.container) return;
    this.container.style.display = 'block';
    this.container.style.opacity = '1';
    this.container.classList.add('bubble-visible');
  };

  BubbleManager.prototype._stopTypingEffect = function () {
    if (this._typingTimerId != null) {
      clearInterval(this._typingTimerId);
      this._typingTimerId = null;
    }
  };

  BubbleManager.prototype._typingTick = function () {
    this._ensureElements();
    if (!this.content || !this.container) return;
    var len = this._streamBuffer.length;
    var now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    if (this._displayedLength >= len) {
      this._stopTypingEffect();
      var visible = this._streamBuffer.slice(0, this._displayedLength);
      this.content.innerHTML = markdownToHtml(visible);
      this.content.scrollTop = this.content.scrollHeight;
      this.scheduleAutoHide(AUTO_HIDE_MS);
      return;
    }
    this._displayedLength = Math.min(this._displayedLength + 1, len);
    var visible = this._streamBuffer.slice(0, this._displayedLength);
    var throttleOk = (now - this._lastTypingDomUpdate) >= TYPING_DOM_UPDATE_THROTTLE_MS;
    if (throttleOk || this._displayedLength >= len) {
      this.content.innerHTML = markdownToHtml(visible);
      var el = this.content;
      var nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      if (nearBottom) el.scrollTop = el.scrollHeight;
      this._lastTypingDomUpdate = now;
      this._lastPositionTime = null;
      this.updatePosition();
    }
  };

  BubbleManager.prototype.hide = function () {
    this._clearAutoHide();
    this._stopTypingEffect();
    this._streamBuffer = '';
    this._displayedLength = 0;
    this._ensureElements();
    if (!this.container || !this.content) return;
    this.container.classList.remove('bubble-visible');
    this.container.style.display = 'none';
    this.content.innerHTML = '';
  };

  BubbleManager.prototype._clearAutoHide = function () {
    if (this._autoHideTimer) {
      clearTimeout(this._autoHideTimer);
      this._autoHideTimer = null;
    }
  };

  BubbleManager.prototype.scheduleAutoHide = function (ms) {
    var self = this;
    this._clearAutoHide();
    this._autoHideTimer = setTimeout(function () {
      self._autoHideTimer = null;
      self.hide();
    }, ms == null ? AUTO_HIDE_MS : ms);
  };

  BubbleManager.prototype.clearStream = function () {
    this._stopTypingEffect();
    this._streamBuffer = '';
    this._displayedLength = 0;
    this._ensureElements();
    if (this.content) this.content.innerHTML = '';
  };

  BubbleManager.prototype.streamAppend = function (text) {
    this._ensureElements();
    if (!this.content || !this.container) {
      if (typeof console !== 'undefined') console.warn('[BubbleManager] streamAppend: 无 container/content, 跳过');
      return;
    }
    this._streamBuffer += String(text == null ? '' : text);
    this.show();
    if (this._typingTimerId == null) {
      var self = this;
      this._typingTimerId = setInterval(function () { self._typingTick(); }, TYPING_INTERVAL_MS);
    }
  };

  BubbleManager.prototype.setText = function (text) {
    this._ensureElements();
    if (!this.content || !this.container) return;
    this._stopTypingEffect();
    var str = String(text == null ? '' : text);
    this._streamBuffer = str;
    this._displayedLength = str.length;
    this.content.innerHTML = markdownToHtml(str);
    this.content.scrollTop = 0;
    if (str) {
      this.show();
      this._lastPositionTime = null;
      this.updatePosition();
    } else {
      this.hide();
    }
  };

    if (this.dragging) return;
  BubbleManager.prototype.updatePosition = function () {
    this._ensureElements();
    if (!this.container) return;
    var visible = this.container.style.display !== 'none' && this.container.classList.contains('bubble-visible');
    if (visible && !this.dragging && this._lastPositionTime != null && (Date.now() - this._lastPositionTime) < POSITION_UPDATE_THROTTLE_MS) return;

    var rect = this.getRect();
    var screenW = typeof window !== 'undefined' ? window.innerWidth : 800;
    var screenH = typeof window !== 'undefined' ? window.innerHeight : 600;

    var left = rect.left != null ? rect.left : rect.x;
    var top = rect.top != null ? rect.top : rect.y;
    var right = rect.right != null ? rect.right : left + (rect.width || 0);
    var bottom = rect.bottom != null ? rect.bottom : top + (rect.height || 0);
    var centerX = (left + right) / 2;
    var centerY = (top + bottom) / 2;

    var x = centerX + this.offsetX;
    var y = centerY + this.offsetY;

    var bubbleW = this.container.offsetWidth || this.width;
    var bubbleH = this.container.offsetHeight || this.height;

    var side = 'left';

    if (this.dragging) {
      x = Math.max(10, Math.min(screenW - bubbleW - 10, x));
      y = Math.max(10, Math.min(screenH - bubbleH - 10, y));
      this.offsetX = x - centerX;
      this.offsetY = y - centerY;
    } else {
      if (x + bubbleW > screenW) {
        x = right + 20;
        side = 'right';
      }
      if (x < 0) {
        x = left + 20;
        side = 'right';
      }
      if (y < 0) {
        y = bottom + 20;
        side = 'top';
      }
      if (y + bubbleH > screenH) {
        y = screenH - bubbleH - 10;
      }
      if (x < 0) x = 10;
      if (x + bubbleW > screenW) x = screenW - bubbleW - 10;
    }

    this.container.dataset.side = side;
    this.container.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
    this._lastPositionTime = Date.now();
  };

  BubbleManager.prototype.initDrag = function () {
    var self = this;
    var startX = 0;
    var startY = 0;

    if (!this.container) return;

    this.container.addEventListener('mousedown', function (e) {
      if (e.button !== 2) return;
      if (!self._dragEnabled) return;
      self._rightDragMoved = false;
      self.dragging = true;
      if (self.container) self.container.classList.add('bubble-dragging');
      startX = e.clientX;
      startY = e.clientY;
    });

    window.addEventListener('mousemove', function (e) {
      if (!self.dragging) return;
      self._rightDragMoved = true;
      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      self.offsetX += dx;
      self.offsetY += dy;
      startX = e.clientX;
      startY = e.clientY;
      self.updatePosition();
    });

    window.addEventListener('mouseup', function (e) {
      if (!self.dragging) return;
      if (e.button === 2) {
        self.dragging = false;
        if (self.container) self.container.classList.remove('bubble-dragging');
        if (self.onDragEnd) {
          self.onDragEnd({
            offsetX: self.offsetX,
            offsetY: self.offsetY,
            width: self.width,
            height: self.height,
          });
        }
      }
    });
    this.container.addEventListener('contextmenu', function (e) {
      if (self._rightDragMoved) {
        e.preventDefault();
        e.stopPropagation();
        self.consumeRightDrag();
      }
      if (self.dragging) self.dragging = false;
    });
    window.addEventListener('contextmenu', function () {
      if (self.dragging) self.dragging = false;
    }, true);
  };

  BubbleManager.prototype.consumeRightDrag = function () {
    var v = this._rightDragMoved;
    this._rightDragMoved = false;
    return v;
  };

  BubbleManager.prototype.setDragEnabled = function (enabled) {
    this._dragEnabled = !!enabled;
  };

  BubbleManager.prototype.setOffset = function (offsetX, offsetY) {
    if (offsetX != null) this.offsetX = Number(offsetX);
    if (offsetY != null) this.offsetY = Number(offsetY);
  };

  BubbleManager.prototype.setSize = function (width, height) {
    if (width != null) this.width = Math.max(220, Math.min(420, Number(width)));
    if (height != null) this.height = Math.max(140, Math.min(300, Number(height)));
    this.applySize();
  };

  BubbleManager.prototype.getConfig = function () {
    return {
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      width: this.width,
      height: this.height,
    };
  };

  BubbleManager.prototype.isVisible = function () {
    return this.container && this.container.style.display !== 'none';
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BubbleManager;
  } else {
    global.BubbleManager = BubbleManager;
  }
})(typeof window !== 'undefined' ? window : this);
