/**
 * 角色管理：getAllRoles / getCurrentRole / setCurrentRole / addRole / removeRole
 * 通过 electronAPI.storageRead/Write 访问，供 renderer 与 settings 使用
 */
(function (global) {
  function RoleManager(api) {
    this.api = api || (typeof window !== 'undefined' && window.electronAPI);
  }

  RoleManager.prototype.getAllRoles = function () {
    if (!this.api || !this.api.storageRead) return Promise.resolve([]);
    return this.api.storageRead('roles.json').then(function (data) {
      return Array.isArray(data) ? data : [];
    });
  };

  RoleManager.prototype.getCurrentRole = function () {
    var self = this;
    return Promise.all([
      self.api ? self.api.storageRead('config.json') : Promise.resolve(null),
      self.getAllRoles(),
    ]).then(function (results) {
      var config = results[0];
      var roles = results[1];
      var id = (config && config.current_role) || null;
      return (id ? roles.find(function (r) { return r.id === id; }) : null) || null;
    });
  };

  RoleManager.prototype.setCurrentRole = function (roleId) {
    var self = this;
    if (!this.api || !this.api.storageRead || !this.api.storageWrite) {
      return Promise.reject(new Error('API 不可用'));
    }
    return this.api.storageRead('config.json').then(function (config) {
      if (!config) config = {};
      config.current_role = roleId;
      return self.api.storageWrite('config.json', config);
    });
  };

  RoleManager.prototype.addRole = function (roleData) {
    var self = this;
    return this.getAllRoles().then(function (roles) {
      if (roles.some(function (r) { return r.id === roleData.id; })) {
        return Promise.reject(new Error('角色 id 已存在'));
      }
      roles.push(roleData);
      return self.api.storageWrite('roles.json', roles);
    });
  };

  RoleManager.prototype.removeRole = function (roleId) {
    var self = this;
    return this.getAllRoles().then(function (roles) {
      var next = roles.filter(function (r) { return r.id !== roleId; });
      if (next.length === roles.length) return Promise.reject(new Error('角色不存在'));
      return self.api.storageWrite('roles.json', next);
    });
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = RoleManager;
  } else {
    global.RoleManager = RoleManager;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
