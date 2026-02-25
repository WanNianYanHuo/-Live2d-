/**
 * 气泡视图（PIXI）：BubbleState 状态机、无文本完全隐藏、统一尺寸计算、lockedWidth 防抖、跟随宠物、alpha+y 动画
 */
(function (global) {
  var MIN_CONTENT_W = 80;
  var TAIL_H = 10;
  var MAX_BUBBLE_HEIGHT = 240;
  var WHEEL_SCROLL_STEP = 24;
  var AUTO_HIDE_MS = 8000;
  var ANIMATE_DURATION_MS = 200;

  function defaultConfig() {
    return {
      fontSize: 12,
      fontColor: '#333333',
      maxWidth: 320,
      padding: 20,
      borderWidth: 1,
      borderColor: '#e5e5e5',
      backgroundColor: '#fffafa',
      alpha: 0.98,
      radius: 12,
      maxBubbleHeight: MAX_BUBBLE_HEIGHT,
    };
  }

  function BubbleUI(app, parentContainer) {
    this.app = app;
    this.parentContainer = parentContainer || (app && app.stage);
    this.container = null;
    this.background = null;
    this.contentContainer = null;
    this.maskGraphics = null;
    this.text = null;
    this.model = null;
    this.state = 'hidden';
    this.bubbleOffset = { x: 0, y: -64 };
    this.config = defaultConfig();
    this._bubbleW = 0;
    this._bubbleH = 0;
    this._tickerBound = null;
    this._bubbleDragListeners = null;
    this._bubbleDragging = false;
    this._scrollOffset = 0;
    this._maxScrollOffset = 0;
    this.lockedWidth = null;
    this.streamer = null;
    this._wheelBound = null;
    this._autoHideTimer = null;
    this._animateStart = null;
    this._animateFromY = null;
    this._noModelPositionSet = false;
  }

  BubbleUI.prototype._ensure = function () {
    if (this.container) return;
    if (typeof PIXI === 'undefined') return;
    var P = PIXI;
    var c = this.config;
    var maxW = c.maxWidth || 320;
    var style = P.TextStyle
      ? new P.TextStyle({ fontFamily: 'Microsoft YaHei, sans-serif', fontSize: c.fontSize, fill: c.fontColor, wordWrap: true, wordWrapWidth: maxW, lineHeight: c.fontSize * 1.4 })
      : { fontFamily: 'Microsoft YaHei, sans-serif', fontSize: c.fontSize, fill: c.fontColor, wordWrap: true, wordWrapWidth: maxW, lineHeight: c.fontSize * 1.4 };
    this.container = new P.Container();
    this.container.visible = false;
    if (this.container.roundPixels !== undefined) this.container.roundPixels = true;
    if (this.parentContainer && this.parentContainer.sortableChildren !== undefined) this.parentContainer.sortableChildren = true;
    this.container.zIndex = 1000;
    this.background = new P.Graphics();
    this.maskGraphics = new P.Graphics();
    this.contentContainer = new P.Container();
    this.text = new P.Text('', style);
    this.text.anchor.set(0, 0);
    this.container.addChild(this.background);
    this.container.addChild(this.maskGraphics);
    this.contentContainer.addChild(this.text);
    this.contentContainer.mask = this.maskGraphics;
    this.container.addChild(this.contentContainer);
    if (this.parentContainer) this.parentContainer.addChild(this.container);
    if (typeof global.TextStreamer !== 'undefined') {
      var self = this;
      this.streamer = new global.TextStreamer(function (text) {
        self.updateText(text);
      });
    }
    this._bindWheel();
  };

  BubbleUI.prototype._bindWheel = function () {
    if (!this.app || !this.app.renderer || !this.app.renderer.view || this._wheelBound) return;
    var self = this;
    var view = this.app.renderer.view;
    this._wheelBound = function (e) {
      if (!self.container || !self.container.visible || self.state === 'hidden' || self._maxScrollOffset <= 0) return;
      var rect = view.getBoundingClientRect();
      var scaleX = self.app.screen.width / rect.width;
      var scaleY = self.app.screen.height / rect.height;
      var stageX = (e.clientX - rect.left) * scaleX;
      var stageY = (e.clientY - rect.top) * scaleY;
      var w = self._bubbleW || 0;
      var totalH = (self._bubbleH || 0) + TAIL_H;
      var cx = self.container.x;
      var cy = self.container.y;
      if (stageX >= cx - w / 2 && stageX <= cx + w / 2 && stageY >= cy - totalH && stageY <= cy) {
        var delta = e.deltaY > 0 ? WHEEL_SCROLL_STEP : -WHEEL_SCROLL_STEP;
        self._scrollOffset = Math.max(0, Math.min(self._maxScrollOffset, self._scrollOffset + delta));
        self.contentContainer.y = -self._scrollOffset;
        e.preventDefault();
      }
    };
    view.addEventListener('wheel', this._wheelBound, { passive: false });
  };

  BubbleUI.prototype._unbindWheel = function () {
    if (!this.app || !this.app.renderer || !this.app.renderer.view || !this._wheelBound) return;
    this.app.renderer.view.removeEventListener('wheel', this._wheelBound);
    this._wheelBound = null;
  };

  BubbleUI.prototype.setModel = function (model) {
    this.model = model;
  };

  BubbleUI.prototype.setBubbleOffset = function (offset) {
    if (offset && typeof offset.x === 'number' && typeof offset.y === 'number') {
      this.bubbleOffset = { x: offset.x, y: offset.y };
      if (!this.model) this._noModelPositionSet = true;
    } else {
      this.bubbleOffset = { x: 0, y: -64 };
      if (!this.model) this._noModelPositionSet = false;
    }
    if (this.container && this.container.visible) this._updatePosition();
  };

  BubbleUI.prototype.getBubbleOffset = function () {
    return { x: this.bubbleOffset.x, y: this.bubbleOffset.y };
  };

  BubbleUI.prototype.drawBackground = function (w, h) {
    if (!this.background) return;
    this.background.clear();
    var c = this.config;
    var borderHex = (PIXI.utils && PIXI.utils.string2hex) ? PIXI.utils.string2hex(c.borderColor) : 0xe5e5e5;
    var fillHex = (PIXI.utils && PIXI.utils.string2hex) ? PIXI.utils.string2hex(c.backgroundColor) : 0xfffafa;
    this.background.lineStyle(c.borderWidth, borderHex, 0.5);
    this.background.beginFill(fillHex, c.alpha);
    this.background.drawRoundedRect(0, 0, w, h, c.radius);
    this.background.endFill();
  };

  BubbleUI.prototype.updateText = function (content) {
    this._ensure();
    if (!this.text || !this.background) return;
    var padding = this.config.padding;
    var maxWidth = this.config.maxWidth || 320;
    if (this.text.style) this.text.style.wordWrapWidth = maxWidth;
    this.text.text = String(content == null ? '' : content).replace(/\n{2,}/g, '\n').trim();
    if (typeof this.text.updateText === 'function') this.text.updateText(true);
    var tw = this.text.width;
    var th = this.text.height;
    var textWidth = this.lockedWidth != null ? this.lockedWidth : Math.min(Math.max(tw, 1), maxWidth);
    var bgWidth = Math.max(MIN_CONTENT_W + padding * 2, textWidth + padding * 2);
    var maxH = this.config.maxBubbleHeight || MAX_BUBBLE_HEIGHT;
    var contentH = th + padding * 2;
    var bgHeight = contentH > maxH ? maxH : Math.max(24, contentH);
    this._bubbleW = bgWidth;
    this._bubbleH = bgHeight;
    this._maxScrollOffset = Math.max(0, contentH - (bgHeight - padding * 2));
    if (this._scrollOffset > this._maxScrollOffset) this._scrollOffset = this._maxScrollOffset;
    this.drawBackground(bgWidth, bgHeight);
    var visibleH = bgHeight - padding * 2;
    this.maskGraphics.clear();
    this.maskGraphics.beginFill(0xffffff, 1);
    this.maskGraphics.drawRect(padding, padding, bgWidth - padding * 2, visibleH);
    this.maskGraphics.endFill();
    this.text.x = padding;
    this.text.y = padding;
    this.contentContainer.y = -this._scrollOffset;
    if (this.container) {
      var totalH = bgHeight + TAIL_H;
      this.container.pivot.set(bgWidth / 2, totalH);
      if (this.container.hitArea && this.container.hitArea instanceof PIXI.Rectangle) {
        this.container.hitArea.x = -bgWidth / 2;
        this.container.hitArea.y = -totalH;
        this.container.hitArea.width = bgWidth;
        this.container.hitArea.height = totalH;
      }
      this._updatePosition();
    }
  };

  BubbleUI.prototype._animateIn = function () {
    if (!this.container) return;
    this.container.alpha = 1;
  };

  BubbleUI.prototype.show = function (text) {
    var str = text != null ? String(text).replace(/\n{2,}/g, '\n').trim() : '';
    if (!str) {
      this.hide();
      return;
    }
    this._ensure();
    if (!this.container) return;
    this._clearAutoHide();
    if (this.streamer) {
      this.lockedWidth = null;
      var maxWidth = this.config.maxWidth || 320;
      if (this.text.style) this.text.style.wordWrapWidth = maxWidth;
      this.text.text = str;
      if (typeof this.text.updateText === 'function') this.text.updateText(true);
      this.lockedWidth = Math.min(Math.max(this.text.width, 1), maxWidth);
      this.text.text = '';
    }
    this.state = 'typing';
    this.container.visible = true;
    this._animateIn();
    this._startTicker();
    if (this.streamer) {
      var self = this;
      this.streamer.start(str, function () {
        self.state = 'showing';
        self._scheduleAutoHide();
      });
    } else {
      this.updateText(str);
      this.state = 'showing';
      this._scheduleAutoHide();
    }
    this._updatePosition();
  };

  BubbleUI.prototype._scheduleAutoHide = function () {
    this._clearAutoHide();
    var self = this;
    this._autoHideTimer = setTimeout(function () {
      self._autoHideTimer = null;
      self.hide();
    }, AUTO_HIDE_MS);
  };

  BubbleUI.prototype._clearAutoHide = function () {
    if (this._autoHideTimer) {
      clearTimeout(this._autoHideTimer);
      this._autoHideTimer = null;
    }
  };

  BubbleUI.prototype.hide = function () {
    this.state = 'hidden';
    this._clearAutoHide();
    this.lockedWidth = null;
    if (this.container) {
      this.container.visible = false;
      this.container.alpha = 1;
    }
    if (this.text) this.text.text = '';
    if (this.background) this.background.clear();
    this._bubbleW = 0;
    this._bubbleH = 0;
    this._scrollOffset = 0;
    this._maxScrollOffset = 0;
    this._stopTicker();
  };

  BubbleUI.prototype.skipStream = function () {
    if (this.streamer && typeof this.streamer.skip === 'function') this.streamer.skip();
  };

  BubbleUI.prototype.setText = function (text) {
    var str = String(text == null ? '' : text).replace(/\n{2,}/g, '\n').trim();
    this.lockedWidth = null;
    this.updateText(str);
    if (str && this.container) {
      this.state = 'showing';
      this.container.visible = true;
      this._startTicker();
      this._scheduleAutoHide();
    }
  };

  BubbleUI.prototype.appendStream = function (chunk) {
    if (chunk == null) return;
    this._ensure();
    if (!this.text) return;
    var cur = (this.text.text != null ? this.text.text : '') || '';
    this.text.text = cur + String(chunk);
    if (typeof this.text.updateText === 'function') this.text.updateText(true);
    var padding = this.config.padding;
    var maxWidth = this.config.maxWidth || 320;
    var tw = this.text.width;
    var th = this.text.height;
    var textWidth = this.lockedWidth != null ? this.lockedWidth : Math.min(Math.max(tw, 1), maxWidth);
    var bgWidth = Math.max(MIN_CONTENT_W + padding * 2, textWidth + padding * 2);
    var maxH = this.config.maxBubbleHeight || MAX_BUBBLE_HEIGHT;
    var contentH = th + padding * 2;
    var bgHeight = contentH > maxH ? maxH : Math.max(24, contentH);
    this._bubbleW = bgWidth;
    this._bubbleH = bgHeight;
    this._maxScrollOffset = Math.max(0, contentH - (bgHeight - padding * 2));
    if (this._scrollOffset > this._maxScrollOffset) this._scrollOffset = this._maxScrollOffset;
    this.drawBackground(bgWidth, bgHeight);
    var visibleH = bgHeight - padding * 2;
    this.maskGraphics.clear();
    this.maskGraphics.beginFill(0xffffff, 1);
    this.maskGraphics.drawRect(padding, padding, bgWidth - padding * 2, visibleH);
    this.maskGraphics.endFill();
    this.text.x = padding;
    this.text.y = padding;
    this.contentContainer.y = -this._scrollOffset;
    if (this.container) {
      var totalH = bgHeight + TAIL_H;
      this.container.pivot.set(bgWidth / 2, totalH);
      if (this.container.hitArea && this.container.hitArea instanceof PIXI.Rectangle) {
        this.container.hitArea.x = -bgWidth / 2;
        this.container.hitArea.y = -totalH;
        this.container.hitArea.width = bgWidth;
        this.container.hitArea.height = totalH;
      }
      this._updatePosition();
    }
    this.container.visible = true;
    this.state = 'showing';
    this._startTicker();
  };

  BubbleUI.prototype.streamEnd = function () {
    this.state = 'showing';
    this._scheduleAutoHide();
  };

  BubbleUI.prototype.clearStream = function () {
    this.lockedWidth = null;
    if (this.text) this.text.text = '';
    this.updateText('');
  };

  BubbleUI.prototype.showText = function (text, options) {
    var opts = options || {};
    if (opts.fontSize != null) this.config.fontSize = opts.fontSize;
    if (opts.maxWidth != null) this.config.maxWidth = opts.maxWidth;
    if (opts.opacity != null) this.config.alpha = opts.opacity;
    if (this.text && this.text.style) {
      this.text.style.fontSize = this.config.fontSize;
      this.text.style.wordWrapWidth = this.config.maxWidth || 320;
      this.text.style.lineHeight = this.config.fontSize * 1.4;
    }
    this.show(text != null ? text : '');
  };

  BubbleUI.prototype.enableBubbleDrag = function (onDragEnd) {
    this.disableBubbleDrag();
    this._ensure();
    if (!this.container) return;
    var c = this.container;
    if (c.eventMode !== undefined) c.eventMode = 'static';
    else c.interactive = true;
    if (c.cursor !== undefined) c.cursor = 'move';
    var w = this._bubbleW || 200;
    var h = (this._bubbleH || 60) + TAIL_H;
    c.hitArea = new PIXI.Rectangle(-w / 2, -h, w, h);
    var self = this;
    var startX = 0, startY = 0, startCX = 0, startCY = 0;
    function onDown(e) {
      self._bubbleDragging = true;
      startCX = c.x;
      startCY = c.y;
      startX = e.global.x;
      startY = e.global.y;
      self.app.stage.on('pointermove', onMove);
      self.app.stage.on('pointerup', onUp);
      self.app.stage.on('pointerupoutside', onUp);
    }
    function onMove(e) {
      c.x = startCX + (e.global.x - startX);
      c.y = startCY + (e.global.y - startY);
    }
    function onUp() {
      self._bubbleDragging = false;
      self.app.stage.off('pointermove', onMove);
      self.app.stage.off('pointerup', onUp);
      self.app.stage.off('pointerupoutside', onUp);
      var m = self.model;
      if (m) {
        var ox = c.x - m.x;
        var oy = c.y - m.y;
        self.bubbleOffset = { x: ox, y: oy };
      } else {
        self.bubbleOffset = { x: c.x, y: c.y };
        self._noModelPositionSet = true;
      }
      if (typeof onDragEnd === 'function') onDragEnd(self.bubbleOffset);
    }
    c.on('pointerdown', onDown);
    this._bubbleDragListeners = { onDown: onDown, onMove: onMove, onUp: onUp };
  };

  BubbleUI.prototype.disableBubbleDrag = function () {
    if (!this.container) return;
    var c = this.container;
    c.off('pointerdown', this._bubbleDragListeners && this._bubbleDragListeners.onDown);
    if (this.app && this.app.stage) {
      this.app.stage.off('pointermove', this._bubbleDragListeners && this._bubbleDragListeners.onMove);
      this.app.stage.off('pointerup', this._bubbleDragListeners && this._bubbleDragListeners.onUp);
      this.app.stage.off('pointerupoutside', this._bubbleDragListeners && this._bubbleDragListeners.onUp);
    }
    if (c.eventMode !== undefined) c.eventMode = 'auto';
    else c.interactive = false;
    if (c.cursor !== undefined) c.cursor = 'default';
    c.hitArea = null;
    this._bubbleDragListeners = null;
  };

  BubbleUI.prototype.getPosition = function () {
    if (!this.container) return { x: 0, y: 0, w: 0, h: 0, visible: false };
    var x = this.container.x;
    var y = this.container.y;
    if (typeof this.container.getGlobalPosition === 'function') {
      try {
        var p = this.container.getGlobalPosition();
        if (p && typeof p.x === 'number') x = p.x;
        if (p && typeof p.y === 'number') y = p.y;
      } catch (e) {}
    }
    var w = this._bubbleW || 0;
    var h = (this._bubbleH || 0) + TAIL_H;
    return { x: Math.round(x), y: Math.round(y), w: w, h: h, visible: this.container.visible };
  };

  BubbleUI.prototype._updatePosition = function () {
    if (!this.container) return;
    if (this._bubbleDragging) return;
    var w = this._bubbleW || 0;
    var h = this._bubbleH || 0;
    var totalH = h + TAIL_H;
    this.container.pivot.set(w / 2, totalH);
    if (this.model) {
      var m = this.model;
      var offsetY = this.bubbleOffset.y;
      if (typeof m.height === 'number' && offsetY === -64) offsetY = -m.height - 20;
      this.container.x = m.x + (this.bubbleOffset.x || 0);
      this.container.y = m.y + (offsetY != null ? offsetY : 0);
    } else if (this.app && this.app.screen) {
      if (this._noModelPositionSet && typeof this.bubbleOffset.x === 'number' && typeof this.bubbleOffset.y === 'number') {
        this.container.x = this.bubbleOffset.x;
        this.container.y = this.bubbleOffset.y;
      } else {
        this.container.x = this.app.screen.width / 2;
        this.container.y = this.app.screen.height / 2;
      }
    }
    if (this.container.hitArea && this.container.hitArea instanceof PIXI.Rectangle) {
      this.container.hitArea.x = -w / 2;
      this.container.hitArea.y = -totalH;
      this.container.hitArea.width = w;
      this.container.hitArea.height = totalH;
    }
  };

  BubbleUI.prototype._startTicker = function () {
    var self = this;
    if (this._tickerBound || !this.app || !this.app.ticker) return;
    this._tickerBound = function () {
      if (!self.container) return;
      if (self.state === 'hidden') return;
      self._updatePosition();
    };
    this.app.ticker.add(this._tickerBound);
  };

  BubbleUI.prototype._stopTicker = function () {
    if (this._tickerBound && this.app && this.app.ticker) {
      this.app.ticker.remove(this._tickerBound);
      this._tickerBound = null;
    }
  };

  BubbleUI.prototype.destroy = function () {
    this._unbindWheel();
    this.hide();
    if (this.streamer && this.streamer.skip) this.streamer.skip();
    if (this.container && this.parentContainer) {
      this.parentContainer.removeChild(this.container);
      this.container.destroy({ children: true });
    }
    this.container = null;
    this.background = null;
    this.contentContainer = null;
    this.maskGraphics = null;
    this.text = null;
  };

  global.BubbleUI = BubbleUI;
})(typeof window !== 'undefined' ? window : this);
