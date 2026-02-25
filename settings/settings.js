/**
 * 设置页逻辑：角色列表/导入/删除、显示（窗口大小与模型缩放）、LLM 配置
 */
(function () {
  var api = window.electronAPI;
  if (!api) return;
  var roleManager = new window.RoleManager(api);

  var isDebug = typeof location !== 'undefined' && location.search.indexOf('debug=1') >= 0;

  var bugBtn = document.getElementById('settings-bug-btn');
  if (bugBtn && api.openExternalUrl) {
    bugBtn.addEventListener('click', function () {
      api.openExternalUrl('https://www.bilibili.com/opus/1172599721909288992?spm_id_from=333.1365.0.0');
    });
  }

  function renderRoleList() {
    var listEl = document.getElementById('role-list');
    var currentNameEl = document.getElementById('current-role-name');
    if (!listEl) return;
    Promise.all([roleManager.getAllRoles(), roleManager.getCurrentRole()]).then(function (results) {
      var roles = results[0];
      var current = results[1];
      listEl.innerHTML = '';
      roles.forEach(function (r) {
        var div = document.createElement('div');
        div.className = 'role-item' + (current && current.id === r.id ? ' current' : '');
        div.innerHTML =
          '<span><span class="name">' + escapeHtml(r.name) + '</span><span class="id">' + r.id + '</span></span>' +
          '<div class="actions">' +
          '<button type="button" data-action="use" data-id="' + escapeHtml(r.id) + '" data-path="' + escapeHtml(r.path || '') + '">切换</button>' +
          (roles.length > 1 ? '<button type="button" class="delete" data-action="delete" data-id="' + escapeHtml(r.id) + '">删除</button>' : '') +
          '</div>';
        listEl.appendChild(div);
      });
      listEl.querySelectorAll('[data-action="use"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-id');
          var modelPath = btn.getAttribute('data-path') || '';
          roleManager.setCurrentRole(id).then(function () {
            api.notifyRoleChanged();
            if (modelPath && api.sendSelectModel) api.sendSelectModel(modelPath);
            renderRoleList();
            renderPartsVisibility();
            renderMotions();
          });
        });
      });
      listEl.querySelectorAll('[data-action="delete"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-id');
          if (!confirm('确定删除角色 "' + id + '"？')) return;
          roleManager.removeRole(id).then(function () {
            api.notifyRoleChanged();
            renderRoleList();
          }).catch(function (e) {
            alert(e.message || '删除失败');
          });
        });
      });
      if (currentNameEl) currentNameEl.textContent = current ? current.name : '-';
    });
  }

  function escapeHtml(s) {
    if (!s) return '';
    var div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  document.getElementById('btn-import-role').addEventListener('click', function () {
    api.dialogSelectModelJson().then(function (filePath) {
      if (!filePath) return;
      api.importModelFolder(filePath).then(function (result) {
        var roleData = {
          id: result.id,
          name: result.name,
          path: result.path,
          scale: 0.5,
          position: { x: 0, y: 0 },
        };
        return roleManager.addRole(roleData).then(function () {
          return roleManager.setCurrentRole(result.id);
        }).then(function () {
          api.notifyRoleChanged();
          if (result.path && api.sendSelectModel) api.sendSelectModel(result.path);
          renderRoleList();
          alert('导入成功，已切换至该角色');
        });
      }).catch(function (e) {
        alert(e.message || '导入失败');
      });
    });
  });

  function loadDisplayConfig() {
    api.storageRead('config.json').then(function (config) {
      if (!config) return;
      var ws = config.windowSize || {};
      var wEl = document.getElementById('window-width');
      var hEl = document.getElementById('window-height');
      var sEl = document.getElementById('model-scale');
      if (wEl) wEl.value = ws.width || 320;
      if (hEl) hEl.value = ws.height || 480;
      if (sEl) sEl.value = config.modelScale != null ? config.modelScale : 0.35;
      var pierceEl = document.getElementById('pierce-off-shortcut');
      if (pierceEl && config.pierceOffShortcut && pierceEl.querySelector('option[value="' + config.pierceOffShortcut + '"]')) {
        pierceEl.value = config.pierceOffShortcut;
      } else if (pierceEl) {
        pierceEl.value = 'CommandOrControl+P';
      }
      var bubbleEl = document.getElementById('bubble-enabled');
      if (bubbleEl) bubbleEl.checked = config.bubbleEnabled !== false;
      if (isDebug) {
        var unpackerExeEl = document.getElementById('unpacker-exe-path');
        var unpackerArgsEl = document.getElementById('unpacker-args-template');
        if (unpackerExeEl) unpackerExeEl.value = (config.unpackerExePath || '').trim();
        if (unpackerArgsEl) unpackerArgsEl.value = (config.unpackerArgsTemplate != null ? config.unpackerArgsTemplate : '"{input}" "{output}"').trim();
      }
    });
  }

  if (isDebug) {
    var secUnpack = document.querySelector('.section-unpack-debug');
    if (secUnpack) secUnpack.style.display = 'block';

    var btnBrowseUnpacker = document.getElementById('btn-browse-unpacker-exe');
    if (btnBrowseUnpacker) {
      btnBrowseUnpacker.addEventListener('click', function () {
        api.dialogSelectUnpackerExe().then(function (p) {
          if (!p) return;
          var el = document.getElementById('unpacker-exe-path');
          if (el) el.value = p;
          return api.storageRead('config.json').then(function (config) {
            if (!config) config = {};
            config.unpackerExePath = p;
            return api.storageWrite('config.json', config);
          });
        });
      });
    }

    var btnUnpackAndImport = document.getElementById('btn-unpack-and-import');
    if (btnUnpackAndImport) {
      btnUnpackAndImport.addEventListener('click', function () {
        var exeEl = document.getElementById('unpacker-exe-path');
        var argsEl = document.getElementById('unpacker-args-template');
        var exePath = (exeEl && exeEl.value || '').trim();
        var argsTemplate = (argsEl && argsEl.value || '').trim() || '"{input}" "{output}"';
        if (!exePath) {
          api.dialogSelectUnpackerExe().then(function (p) {
            if (!p) { alert('请选择解包程序 (exe)'); return; }
            if (exeEl) exeEl.value = p;
            api.storageRead('config.json').then(function (config) {
              if (!config) config = {};
              config.unpackerExePath = p;
              return api.storageWrite('config.json', config);
            }).then(function () { doUnpackAndImport(p, argsTemplate); });
          });
          return;
        }
        doUnpackAndImport(exePath, argsTemplate);
      });
    }

    function doUnpackAndImport(exePath, argsTemplate) {
      api.dialogSelectFileForUnpack().then(function (inputFile) {
        if (!inputFile) return;
        api.getUnpackTempDir().then(function (outputDir) {
          return api.unpackWithExternal({
            exePath: exePath,
            argsTemplate: argsTemplate,
            inputFile: inputFile,
            outputDir: outputDir,
          }).then(function (res) {
            if (!res.success) {
              var msg = res.error || ('退出码 ' + res.code);
              if (res.stderr) msg += '\n' + res.stderr.slice(0, 500);
              throw new Error(msg);
            }
            return api.importFromFolder(outputDir);
          });
        }).then(function (result) {
          var roleData = {
            id: result.id,
            name: result.name,
            path: result.path,
            scale: 0.5,
            position: { x: 0, y: 0 },
          };
          return roleManager.addRole(roleData).then(function () {
            return roleManager.setCurrentRole(result.id);
          }).then(function () {
            api.notifyRoleChanged();
            if (result.path && api.sendSelectModel) api.sendSelectModel(result.path);
            renderRoleList();
            var argsEl = document.getElementById('unpacker-args-template');
            if (argsEl) {
              api.storageRead('config.json').then(function (config) {
                if (!config) config = {};
                config.unpackerArgsTemplate = argsEl.value.trim() || '"{input}" "{output}"';
                return api.storageWrite('config.json', config);
              });
            }
            alert('解包并导入成功，已切换至该角色');
          });
        }).catch(function (e) {
          alert('解包或导入失败：' + (e.message || e));
        });
      });
    }
  }

  document.getElementById('btn-save-display').addEventListener('click', function () {
    var w = parseInt(document.getElementById('window-width').value, 10) || 320;
    var h = parseInt(document.getElementById('window-height').value, 10) || 480;
    var s = parseFloat(document.getElementById('model-scale').value);
    if (isNaN(s) || s < 0.05) s = 0.35;
    if (s > 2) s = 2;
    api.storageRead('config.json').then(function (config) {
      if (!config) config = {};
      config.windowSize = { width: w, height: h };
      config.modelScale = s;
      return api.storageWrite('config.json', config);
    }).then(function () {
      if (api.setWindowSize) api.setWindowSize(w, h);
      if (api.notifyWindowConfigChanged) api.notifyWindowConfigChanged();
      alert('已保存');
    });
  });

  document.getElementById('btn-save-pierce').addEventListener('click', function () {
    var pierceEl = document.getElementById('pierce-off-shortcut');
    var bubbleEl = document.getElementById('bubble-enabled');
    var acc = pierceEl ? pierceEl.value : 'CommandOrControl+P';
    var bubbleEnabled = bubbleEl ? bubbleEl.checked : true;
    api.storageRead('config.json').then(function (config) {
      if (!config) config = {};
      config.pierceOffShortcut = acc;
      config.bubbleEnabled = bubbleEnabled;
      return api.storageWrite('config.json', config);
    }).then(function () {
      if (api.applyPierceOffShortcut) api.applyPierceOffShortcut(acc);
      if (api.notifyConfigChanged) api.notifyConfigChanged();
      alert('已保存');
    });
  });

  function loadLlmConfig() {
    api.storageRead('config.json').then(function (config) {
      if (!config || !config.llm) return;
      var llm = config.llm;
      var type = llm.type || 'ollama';
      document.querySelector('input[name="llm-type"][value="' + type + '"]').checked = true;
      toggleLlmPanels(type);
      if (type === 'ollama') {
        document.getElementById('ollama-base-url').value = llm.base_url || '';
        document.getElementById('ollama-model').value = llm.model || '';
      } else {
        document.getElementById('api-base-url').value = llm.base_url || '';
        document.getElementById('api-key').value = llm.api_key || '';
        document.getElementById('api-model').value = llm.model || '';
      }
    });
  }

  function toggleLlmPanels(type) {
    document.getElementById('llm-ollama').classList.toggle('hidden', type !== 'ollama');
    document.getElementById('llm-api').classList.toggle('hidden', type !== 'api');
  }

  document.querySelectorAll('input[name="llm-type"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      toggleLlmPanels(this.value);
    });
  });

  function refreshOllamaModels() {
    var baseUrl = (document.getElementById('ollama-base-url').value || 'http://127.0.0.1:11434').trim().replace(/\/$/, '');
    var url = baseUrl + '/api/tags';
    var listEl = document.getElementById('ollama-model-list');
    var btn = document.getElementById('btn-refresh-ollama-models');
    var inputEl = document.getElementById('ollama-model');
    if (!listEl || !api.llmRequest) return;
    listEl.innerHTML = '';
    if (btn) { btn.disabled = true; btn.textContent = '刷新中...'; }
    api.llmRequest(url, { method: 'GET' }).then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = '刷新模型列表'; }
      var errMsg = res.error || (!res.ok && res.body ? ('HTTP ' + res.status) : null);
      if (errMsg || !res.ok) {
        alert('获取模型列表失败: ' + (errMsg || res.status || '请检查 Base URL，并确认 Ollama 已启动'));
        if (inputEl) inputEl.placeholder = 'qwen2.5 或输入新模型名将自动下载';
        return;
      }
      var data;
      try {
        data = JSON.parse(res.body || '{}');
      } catch (e) {
        alert('解析响应失败: ' + (e.message || ''));
        return;
      }
      var models = (data.models || []).map(function (m) { return m.name || m.model || ''; }).filter(Boolean);
      models.forEach(function (name) {
        var opt = document.createElement('option');
        opt.value = name;
        listEl.appendChild(opt);
      });
      if (inputEl) inputEl.placeholder = models.length ? '已识别 ' + models.length + ' 个模型，也可输入新模型名' : '未检测到模型，可输入模型名（如 qwen2.5）';
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = '刷新模型列表'; }
      alert('获取模型列表失败: ' + (e.message || '请检查 Base URL 与 Ollama 是否运行'));
      if (inputEl) inputEl.placeholder = 'qwen2.5 或输入新模型名将自动下载';
    });
  }

  var btnRefresh = document.getElementById('btn-refresh-ollama-models');
  if (btnRefresh) btnRefresh.addEventListener('click', refreshOllamaModels);

  document.getElementById('btn-save-llm').addEventListener('click', function () {
    var type = document.querySelector('input[name="llm-type"]:checked').value;
    var llm = { type: type };
    if (type === 'ollama') {
      llm.base_url = document.getElementById('ollama-base-url').value.trim() || 'http://127.0.0.1:11434';
      llm.model = document.getElementById('ollama-model').value.trim() || 'qwen2.5';
    } else {
      llm.base_url = document.getElementById('api-base-url').value.trim();
      llm.api_key = document.getElementById('api-key').value.trim();
      llm.model = document.getElementById('api-model').value.trim();
    }
    api.storageRead('config.json').then(function (config) {
      if (!config) config = {};
      config.llm = llm;
      return api.storageWrite('config.json', config);
    }).then(function () {
      api.notifyLlmChanged();
      alert('已保存');
    });
  });

  function renderPartsVisibility() {
    var listEl = document.getElementById('parts-visibility-list');
    if (!listEl) return;
    api.getModelParts().then(function (parts) {
      listEl.innerHTML = '';
      if (!parts || parts.length === 0) {
        listEl.innerHTML = '<p class="hint">暂无模型或未加载，请先切换/导入角色。</p>';
        return;
      }
      api.userConfigRead().then(function (cfg) {
        var vis = (cfg && cfg.partsVisibility) ? cfg.partsVisibility : {};
        var sortOrder = (cfg && cfg.partsSortOrder) ? cfg.partsSortOrder : 'name';
        var lastMod = (cfg && cfg.partsLastModified) ? cfg.partsLastModified : {};
        var sorted = parts.slice();
        if (sortOrder === 'time') {
          sorted.sort(function (a, b) {
            var ta = lastMod[a.id] || 0;
            var tb = lastMod[b.id] || 0;
            return tb - ta;
          });
        } else {
          sorted.sort(function (a, b) {
            return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
          });
        }
        var radio = document.querySelector('input[name="parts-sort"][value="' + sortOrder + '"]');
        if (radio) radio.checked = true;
        sorted.forEach(function (p) {
          var label = document.createElement('label');
          label.className = 'parts-checkbox';
          var checked = vis[p.id] !== false;
          label.innerHTML = '<input type="checkbox" data-part-id="' + escapeHtml(p.id) + '" ' + (checked ? 'checked' : '') + '> ' + escapeHtml(p.id);
          listEl.appendChild(label);
          label.querySelector('input').addEventListener('change', function () {
            var id = this.getAttribute('data-part-id');
            var visible = this.checked;
            if (api.setPartVisibility) api.setPartVisibility(id, visible);
            api.userConfigRead().then(function (c) {
              if (!c) c = {};
              if (!c.partsVisibility) c.partsVisibility = {};
              if (!c.partsLastModified) c.partsLastModified = {};
              c.partsVisibility[id] = visible;
              c.partsLastModified[id] = Date.now();
              return api.userConfigWrite(c);
            }).then(function () {
              if (api.notifyUserConfigChanged) api.notifyUserConfigChanged();
            });
          });
        });
      });
    });
  }

  document.querySelectorAll('input[name="parts-sort"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      var value = this.value;
      api.userConfigRead().then(function (cfg) {
        if (!cfg) cfg = {};
        cfg.partsSortOrder = value;
        return api.userConfigWrite(cfg);
      }).then(function () {
        renderPartsVisibility();
      });
    });
  });

  function renderMotions() {
    var defaultSel = document.getElementById('default-motion-select');
    var autoList = document.getElementById('auto-motions-list');
    if (!defaultSel || !autoList) return;
    api.getModelMotions().then(function (info) {
      var groupNames = info.groupNames || [];
      var motionsByGroup = info.motionsByGroup || {};
      defaultSel.innerHTML = '';
      var options = [];
      groupNames.forEach(function (g) {
        var n = motionsByGroup[g] || 0;
        for (var i = 0; i < n; i++) {
          options.push({ group: g, index: i, value: g + ':' + i, text: g + ' - ' + i });
        }
      });
      options.sort(function (a, b) {
        return a.text.localeCompare(b.text, undefined, { numeric: true });
      });
      options.forEach(function (o) {
        var opt = document.createElement('option');
        opt.value = o.value;
        opt.textContent = o.text;
        defaultSel.appendChild(opt);
      });
      if (options.length === 0) defaultSel.innerHTML = '<option value="">无动作</option>';
      api.userConfigRead().then(function (cfg) {
        var sortOrder = (cfg && cfg.motionsSortOrder) ? cfg.motionsSortOrder : 'name';
        var lastMod = (cfg && cfg.motionsLastModified) ? cfg.motionsLastModified : {};
        var sortedGroups = groupNames.slice();
        if (sortOrder === 'time') {
          sortedGroups.sort(function (a, b) {
            var ta = lastMod[a] || 0;
            var tb = lastMod[b] || 0;
            return tb - ta;
          });
        } else {
          sortedGroups.sort(function (a, b) {
            return String(a).localeCompare(String(b), undefined, { numeric: true });
          });
        }
        var radio = document.querySelector('input[name="motions-sort"][value="' + sortOrder + '"]');
        if (radio) radio.checked = true;
        autoList.innerHTML = '';
        sortedGroups.forEach(function (g) {
          var label = document.createElement('label');
          label.className = 'parts-checkbox';
          label.innerHTML = '<input type="checkbox" data-motion-group="' + escapeHtml(g) + '"> ' + escapeHtml(g);
          autoList.appendChild(label);
          label.querySelector('input').addEventListener('change', function () {
            var group = this.getAttribute('data-motion-group');
            api.userConfigRead().then(function (c) {
              if (!c) c = {};
              if (!c.motionsLastModified) c.motionsLastModified = {};
              c.motionsLastModified[group] = Date.now();
              var auto = [];
              autoList.querySelectorAll('input:checked').forEach(function (cb) {
                auto.push(cb.getAttribute('data-motion-group'));
              });
              c.autoMotions = auto.length ? auto : ['Idle'];
              return api.userConfigWrite(c);
            }).then(function () {
              if (api.notifyUserConfigChanged) api.notifyUserConfigChanged();
            });
          });
        });
        if (cfg && cfg.defaultMotionGroup != null) {
          var v = cfg.defaultMotionGroup + ':' + (typeof cfg.defaultMotionIndex === 'number' ? cfg.defaultMotionIndex : 0);
          if (defaultSel.querySelector('option[value="' + v + '"]')) defaultSel.value = v;
        }
        var auto = (cfg && cfg.autoMotions) ? cfg.autoMotions : ['Idle'];
        autoList.querySelectorAll('input').forEach(function (cb) {
          cb.checked = auto.indexOf(cb.getAttribute('data-motion-group')) >= 0;
        });
      });
    });
  }

  document.querySelectorAll('input[name="motions-sort"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      var value = this.value;
      api.userConfigRead().then(function (cfg) {
        if (!cfg) cfg = {};
        cfg.motionsSortOrder = value;
        return api.userConfigWrite(cfg);
      }).then(function () {
        renderMotions();
      });
    });
  });

  document.getElementById('btn-save-motions').addEventListener('click', function () {
    var defaultSel = document.getElementById('default-motion-select');
    var val = defaultSel && defaultSel.value ? defaultSel.value : '';
    var parts = val.split(':');
    var group = parts[0] || 'Idle';
    var idx = parseInt(parts[1], 10) || 0;
    var auto = [];
    document.querySelectorAll('#auto-motions-list input:checked').forEach(function (cb) {
      auto.push(cb.getAttribute('data-motion-group'));
    });
    if (auto.length === 0) auto = ['Idle'];
    var now = Date.now();
    api.userConfigRead().then(function (cfg) {
      if (!cfg) cfg = {};
      cfg.defaultMotionGroup = group;
      cfg.defaultMotionIndex = idx;
      cfg.autoMotions = auto;
      if (!cfg.motionsLastModified) cfg.motionsLastModified = {};
      auto.forEach(function (g) {
        cfg.motionsLastModified[g] = now;
      });
      return api.userConfigWrite(cfg);
    }).then(function () {
      api.notifyUserConfigChanged();
      alert('已保存');
    });
  });

  document.getElementById('btn-reset-config').addEventListener('click', function () {
    if (!confirm('确定重置？将恢复全部部件显示与默认动作。')) return;
    api.userConfigReset().then(function () {
      api.notifyUserConfigChanged();
      renderPartsVisibility();
      renderMotions();
      alert('已重置');
    });
  });

  document.getElementById('btn-export-config').addEventListener('click', function () {
    Promise.all([roleManager.getCurrentRole(), api.userConfigRead()]).then(function (results) {
      var role = results[0];
      var cfg = results[1] || {};
      var data = { roleId: role ? role.id : null, roleName: role ? role.name : null };
      Object.keys(cfg).forEach(function (k) { data[k] = cfg[k]; });
      return api.userConfigExportDialog().then(function (path) {
        if (path && api.userConfigWriteToPath) return api.userConfigWriteToPath(path, data);
      });
    }).then(function () {
      alert('已导出当前角色的部件与动作配置');
    }).catch(function () {
      alert('导出失败或已取消');
    });
  });

  document.getElementById('btn-import-config').addEventListener('click', function () {
    api.userConfigImportDialog().then(function (data) {
      if (!data) return;
      var cfg = {};
      ['partsVisibility', 'partsSortOrder', 'partsLastModified', 'defaultMotionGroup', 'defaultMotionIndex',
        'autoMotions', 'autoMotionIntervalMin', 'autoMotionIntervalMax', 'motionsSortOrder', 'motionsLastModified',
        'bubbleStyle', 'modelOffset', 'chatBarOffset', 'bubbleOffset'].forEach(function (k) {
        if (data[k] !== undefined) cfg[k] = data[k];
      });
      return api.userConfigWrite(cfg).then(function () {
        api.notifyUserConfigChanged();
        renderPartsVisibility();
        renderMotions();
        alert('已导入到当前角色并应用');
      });
    }).catch(function (e) {
      alert('导入失败或已取消');
    });
  });

  renderRoleList();
  loadDisplayConfig();
  loadLlmConfig();
  renderPartsVisibility();
  renderMotions();
})();
