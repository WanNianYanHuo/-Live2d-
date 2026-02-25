/**
 * Live2D 模型加载与管理（Cubism 4 / .model3.json）
 * - 不锁帧，由 PIXI.Application 默认 ticker + VSync 驱动
 * - loadModel / unloadModel / setModelScale / playRandomMotion
 */
(function (global) {
  function Live2DManager() {
    this.app = null;
    this.currentModel = null;
    this.modelContainer = null;
    this.roles = [];
    this.currentRoleId = null;
    this.modelScale = 0.35;
    this.modelOffset = { x: 0, y: 0 };
    this._modelDragListeners = null;
  }

  Live2DManager.prototype.init = function (containerEl) {
    if (typeof PIXI === 'undefined' || !PIXI.live2d) {
      if (typeof console !== 'undefined') console.warn('Live2DManager: PIXI 或 PIXI.live2d 未加载');
      return Promise.resolve();
    }
    const PIXI_ = PIXI;
    if (PIXI_.settings && typeof PIXI_.settings.ROUND_PIXELS !== 'undefined') {
      PIXI_.settings.ROUND_PIXELS = true;
    }
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    this.app = new PIXI_.Application({
      resizeTo: containerEl,
      backgroundAlpha: 0,
      backgroundColor: 0x00000000,
      autoStart: true,
      antialias: true,
      autoDensity: true,
      resolution: dpr,
    });
    if (this.app.ticker && this.app.ticker.maxFPS !== undefined) {
      this.app.ticker.maxFPS = 0;
    }
    this.app.renderer.view.style.display = 'block';
    this.app.renderer.view.style.width = '100%';
    this.app.renderer.view.style.height = '100%';
    containerEl.appendChild(this.app.view);
    this.modelContainer = new PIXI_.Container();
    this.app.stage.addChild(this.modelContainer);
    return Promise.resolve();
  };

  Live2DManager.prototype.loadModel = function (modelPath) {
    const self = this;
    if (typeof console !== 'undefined') console.log('[Live2D] 正在加载模型:', modelPath);
    if (typeof PIXI === 'undefined' || !PIXI.live2d) {
      return Promise.reject(new Error('PIXI.live2d 未就绪'));
    }
    if (!this.app || !this.modelContainer) {
      return Promise.reject(new Error('Live2D 画布未初始化，请稍后再试'));
    }
    return this.unloadModel().then(function () {
      const PIXI_ = PIXI;
      return PIXI_.live2d.Live2DModel.from(modelPath).then(function (model) {
        self.currentModel = model;
        self.modelContainer.removeChildren();
        self.modelContainer.addChild(model);
        self._centerModel();
        if (typeof console !== 'undefined') console.log('Live2D model loaded');
        return model;
      }).catch(function (err) {
        if (typeof console !== 'undefined') console.error('Live2D 加载失败:', err);
        throw err;
      });
    });
  };

  Live2DManager.prototype._centerModel = function () {
    if (!this.app || !this.currentModel) return;
    const model = this.currentModel;
    const width = this.app.screen.width;
    const height = this.app.screen.height;
    const ox = (this.modelOffset && this.modelOffset.x) || 0;
    const oy = (this.modelOffset && this.modelOffset.y) || 0;
    model.anchor.set(0.5, 0.5);
    model.x = width / 2 + ox;
    model.y = height / 2 + oy;
    const scale = typeof this.modelScale === 'number' && this.modelScale > 0 ? this.modelScale : 0.35;
    model.scale.set(scale);
  };

  Live2DManager.prototype.setModelOffset = function (offset) {
    if (offset && typeof offset.x === 'number' && typeof offset.y === 'number') {
      this.modelOffset = { x: offset.x, y: offset.y };
    } else {
      this.modelOffset = { x: 0, y: 0 };
    }
    if (this.currentModel) this._centerModel();
  };

  Live2DManager.prototype.getModelOffset = function () {
    return { x: this.modelOffset.x, y: this.modelOffset.y };
  };

  /** 判断全局坐标是否点在当前模型上（用于区分拖动模型 vs 拖动窗口） */
  Live2DManager.prototype.hitTestModel = function (globalPoint) {
    if (!this.currentModel) return false;
    if (typeof this.currentModel.containsPoint === 'function') {
      return this.currentModel.containsPoint(globalPoint);
    }
    return false;
  };

  Live2DManager.prototype.enableModelDrag = function (onDragEnd) {
    this.disableModelDrag();
    if (!this.app || !this.currentModel) return;
    const model = this.currentModel;
    if (model.eventMode !== undefined) model.eventMode = 'static';
    else model.interactive = true;
    if (model.cursor !== undefined) model.cursor = 'move';
    var startClientX = 0, startClientY = 0, startModelX = 0, startModelY = 0;
    function onDown(e) {
      var oe = (e.data && e.data.originalEvent) ? e.data.originalEvent : e;
      if (oe.button !== 0) return;
      startClientX = oe.clientX;
      startClientY = oe.clientY;
      startModelX = model.x;
      startModelY = model.y;
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    }
    function onMove(e) {
      model.x = startModelX + (e.clientX - startClientX);
      model.y = startModelY + (e.clientY - startClientY);
    }
    function onUp() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      var w = self.app.screen.width;
      var h = self.app.screen.height;
      var offset = { x: model.x - w / 2, y: model.y - h / 2 };
      self.modelOffset = offset;
      if (typeof onDragEnd === 'function') onDragEnd(offset);
    }
    var self = this;
    model.on('pointerdown', onDown);
    this._modelDragListeners = { onDown: onDown, onMove: onMove, onUp: onUp };
  };

  Live2DManager.prototype.disableModelDrag = function () {
    if (!this.currentModel) return;
    var model = this.currentModel;
    model.removeAllListeners('pointerdown');
    if (model.eventMode !== undefined) model.eventMode = 'auto';
    else model.interactive = false;
    if (model.cursor !== undefined) model.cursor = 'default';
    document.removeEventListener('pointermove', this._modelDragListeners && this._modelDragListeners.onMove);
    document.removeEventListener('pointerup', this._modelDragListeners && this._modelDragListeners.onUp);
    document.removeEventListener('pointercancel', this._modelDragListeners && this._modelDragListeners.onUp);
    this._modelDragListeners = null;
  };

  /** 设置全局模型缩放（0.1～2），立即作用于当前模型 */
  Live2DManager.prototype.setModelScale = function (scale) {
    this.modelScale = typeof scale === 'number' && scale > 0 ? scale : 0.35;
    if (this.currentModel) this._centerModel();
  };

  Live2DManager.prototype.unloadModel = function () {
    if (this.currentModel) {
      this.modelContainer.removeChild(this.currentModel);
      this.currentModel.destroy({ children: true });
      this.currentModel = null;
    }
    return Promise.resolve();
  };

  Live2DManager.prototype.setRoles = function (roles) {
    this.roles = roles || [];
  };

  Live2DManager.prototype.setCurrentRoleId = function (roleId) {
    this.currentRoleId = roleId;
  };

  Live2DManager.prototype.switchModel = function (roleId) {
    const role = this.roles.find(function (r) { return r.id === roleId; });
    if (!role) return Promise.reject(new Error('角色不存在: ' + roleId));
    this.currentRoleId = roleId;
    const path = role.path;
    return this.loadModel(path).then(function () {
      return role;
    });
  };

  Live2DManager.prototype.playRandomMotion = function (group) {
    if (!this.currentModel || !this.currentModel.internalModel) return;
    group = group || 'Idle'; // Cubism 4 空闲动作为 Idle
    try {
      const motionManager = this.currentModel.internalModel.motionManager;
      if (motionManager && motionManager.definitions && motionManager.definitions[group]) {
        const motions = motionManager.definitions[group];
        const list = Array.isArray(motions) ? motions : (motions.motions || []);
        if (list.length > 0) {
          const idx = Math.floor(Math.random() * list.length);
          const motion = list[idx];
          if (motion.File) {
            this.currentModel.motion(group, idx);
          }
        }
      }
    } catch (e) {
      console.warn('playRandomMotion:', e);
    }
  };

  Live2DManager.prototype.destroy = function () {
    this.unloadModel();
    if (this.app) {
      this.app.destroy(true, { removeView: true });
      this.app = null;
    }
  };

  global.Live2DManager = Live2DManager;
})(typeof window !== 'undefined' ? window : this);
