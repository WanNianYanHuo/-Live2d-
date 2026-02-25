/**
 * 动作管理（Cubism 4）
 * - 从 model.internalModel.motionManager.definitions 获取动作组与索引
 * - 支持默认动作、自动随机动作（setTimeout 间隔 10～30s）
 */
(function (global) {
  function MotionManager() {
    this._autoTimer = null;
    this._intervalMin = 10000;
    this._intervalMax = 30000;
  }

  /**
   * 获取所有动作组与每组动作数量
   * @param {PIXI.Live2DModel} model
   * @returns {{ groupNames: string[], motionsByGroup: Object.<string, number> }} 每组为索引数量
   */
  MotionManager.getAllMotions = function (model) {
    if (!model || !model.internalModel || !model.internalModel.motionManager) {
      return { groupNames: [], motionsByGroup: {} };
    }
    var defs = model.internalModel.motionManager.definitions || {};
    var groupNames = Object.keys(defs);
    var motionsByGroup = {};
    for (var g = 0; g < groupNames.length; g++) {
      var name = groupNames[g];
      var motions = defs[name];
      var list = Array.isArray(motions) ? motions : (motions && motions.motions) ? motions.motions : [];
      motionsByGroup[name] = list.length;
    }
    return { groupNames: groupNames, motionsByGroup: motionsByGroup };
  };

  /**
   * 播放指定组与索引的动作
   * @param {PIXI.Live2DModel} model
   * @param {string} groupName - 如 "Idle"
   * @param {number} index - 动作索引
   */
  MotionManager.playMotion = function (model, groupName, index) {
    if (!model || typeof model.motion !== 'function') return;
    try {
      model.motion(groupName, index);
    } catch (e) {
      console.warn('MotionManager.playMotion:', e);
    }
  };

  /**
   * 解析 model3.json 的 FileReferences.Motions 得到组名与动作文件名（用于下拉显示）
   * @param {Object} modelJson - 已解析的 model3.json
   * @returns {Object.<string, string[]>} 如 { "Idle": ["idle", "idle1", "idle2", ...] }
   */
  MotionManager.getMotionNamesFromModelJson = function (modelJson) {
    var out = {};
    if (!modelJson || !modelJson.FileReferences || !modelJson.FileReferences.Motions) return out;
    var motions = modelJson.FileReferences.Motions;
    var groups = Object.keys(motions);
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      var arr = motions[group];
      if (!Array.isArray(arr)) continue;
      out[group] = arr.map(function (m) {
        var f = (m && m.File) ? m.File : '';
        var base = f.replace(/\.motion3\.json$/i, '').split('/').pop() || f;
        return base;
      });
    }
    return out;
  };

  MotionManager.prototype.startAutoMotions = function (model, options) {
    this.stopAutoMotions();
    if (!model) return;
    var self = this;
    var intervalMin = (options && options.intervalMin != null) ? options.intervalMin : 10000;
    var intervalMax = (options && options.intervalMax != null) ? options.intervalMax : 30000;
    var groups = (options && options.autoMotions) ? options.autoMotions : [];
    if (groups.length === 0) {
      var info = MotionManager.getAllMotions(model);
      if (info.groupNames.indexOf('Idle') >= 0) groups = ['Idle'];
      else if (info.groupNames.length > 0) groups = [info.groupNames[0]];
    }

    function scheduleNext() {
      self._autoTimer = setTimeout(function () {
        if (!model || !model.internalModel) return;
        var info = MotionManager.getAllMotions(model);
        for (var g = 0; g < groups.length; g++) {
          var groupName = groups[g];
          var count = info.motionsByGroup[groupName];
          if (count > 0) {
            var idx = Math.floor(Math.random() * count);
            MotionManager.playMotion(model, groupName, idx);
            break;
          }
        }
        scheduleNext();
      }, intervalMin + Math.random() * (intervalMax - intervalMin));
    }
    scheduleNext();
  };

  MotionManager.prototype.stopAutoMotions = function () {
    if (this._autoTimer) {
      clearTimeout(this._autoTimer);
      this._autoTimer = null;
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MotionManager;
  } else {
    global.MotionManager = MotionManager;
  }
})(typeof window !== 'undefined' ? window : this);
