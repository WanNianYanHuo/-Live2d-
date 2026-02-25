/**
 * 部件可见性管理（Cubism 4）
 * - getAllParts(model) → [{ id, index, visible }]
 * - setPartOpacityById(model, id, 0|1)
 */
(function (global) {
  function PartManager() {}

  /**
   * @param {PIXI.Live2DModel} model - 已加载的 Live2D 模型
   * @returns {Array<{id: string, index: number, visible: boolean}>}
   */
  PartManager.getAllParts = function (model) {
    if (!model || !model.internalModel || !model.internalModel.coreModel) return [];
    var core = model.internalModel.coreModel;
    if (typeof core.getPartCount !== 'function') return [];
    var count = core.getPartCount();
    var list = [];
    for (var i = 0; i < count; i++) {
      var id = '';
      try {
        if (core.getPartId) id = core.getPartId(i);
        else if (core._partIds && core._partIds[i] !== undefined) id = core._partIds[i];
      } catch (e) {}
      if (id == null || id === '') id = 'Part' + i;
      id = String(id);
      var opacity = 1;
      try {
        if (core.getPartOpacityById) opacity = core.getPartOpacityById(id);
        else if (core.getPartOpacityByIndex) opacity = core.getPartOpacityByIndex(i);
      } catch (e2) {}
      list.push({ id: id, index: i, visible: opacity > 0 });
    }
    return list;
  };

  /**
   * @param {PIXI.Live2DModel} model
   * @param {string} id - 部件 id
   * @param {number} opacity - 0 或 1
   */
  PartManager.setPartOpacityById = function (model, id, opacity) {
    if (!model) return;
    try {
      if (typeof model.setPartOpacityById === 'function') {
        model.setPartOpacityById(id, opacity);
      } else if (model.internalModel && model.internalModel.coreModel && model.internalModel.coreModel.setPartOpacityById) {
        model.internalModel.coreModel.setPartOpacityById(id, opacity);
      }
    } catch (e) {
      console.warn('PartManager.setPartOpacityById:', e);
    }
  };

  /**
   * 批量应用可见性配置
   * @param {PIXI.Live2DModel} model
   * @param {Object.<string, boolean>} partsVisibility - { PartId: true/false }
   */
  PartManager.applyVisibility = function (model, partsVisibility) {
    if (!model || !partsVisibility || typeof partsVisibility !== 'object') return;
    var ids = Object.keys(partsVisibility);
    for (var i = 0; i < ids.length; i++) {
      PartManager.setPartOpacityById(model, ids[i], partsVisibility[ids[i]] ? 1 : 0);
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PartManager;
  } else {
    global.PartManager = PartManager;
  }
})(typeof window !== 'undefined' ? window : this);
