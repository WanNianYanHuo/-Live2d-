/**
 * 用户配置管理（按角色存于 roles.json）
 * - 部件可见性、默认动作、自动动作、气泡样式等按当前角色分别保存
 * - 依赖 electronAPI.userConfigRead/Write/Reset（主进程读写 storage/roles.json 中当前角色的配置）
 */
(function (global) {
  function ConfigManager(api) {
    this.api = api || (typeof window !== 'undefined' && window.electronAPI);
  }

  ConfigManager.prototype.read = function () {
    if (!this.api || !this.api.userConfigRead) return Promise.resolve(null);
    return this.api.userConfigRead();
  };

  ConfigManager.prototype.write = function (data) {
    if (!this.api || !this.api.userConfigWrite) return Promise.reject(new Error('API 不可用'));
    return this.api.userConfigWrite(data);
  };

  ConfigManager.prototype.reset = function () {
    if (!this.api || !this.api.userConfigReset) return Promise.reject(new Error('API 不可用'));
    return this.api.userConfigReset();
  };

  ConfigManager.prototype.exportDialog = function () {
    if (!this.api || !this.api.userConfigExportDialog) return Promise.resolve(null);
    return this.api.userConfigExportDialog();
  };

  ConfigManager.prototype.importDialog = function () {
    if (!this.api || !this.api.userConfigImportDialog) return Promise.resolve(null);
    return this.api.userConfigImportDialog();
  };

  /** 默认配置结构 */
  ConfigManager.getDefaultConfig = function () {
    return {
      modelName: '',
      partsVisibility: {},
      defaultMotionGroup: 'Idle',
      defaultMotionIndex: 0,
      autoMotions: ['Idle'],
      autoMotionIntervalMin: 10000,
      autoMotionIntervalMax: 30000,
      bubbleStyle: { opacity: 0.9, fontSize: 18, maxWidth: 280 },
    };
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ConfigManager;
  } else {
    global.ConfigManager = ConfigManager;
  }
})(typeof window !== 'undefined' ? window : this);
