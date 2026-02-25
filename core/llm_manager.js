/**
 * LLM 统一接口：setProvider(config) / chat(messages)
 * 请求通过主进程 llm-request 发出，不在 renderer 直接请求
 */
(function (global) {
  function LLMManager(api) {
    this.api = api || (typeof window !== 'undefined' && window.electronAPI);
    this.provider = null;
  }

  LLMManager.prototype.setProvider = function (config) {
    if (!config || !config.type) {
      this.provider = null;
      return;
    }
    if (config.type === 'ollama') {
      this.provider = new (global.OllamaProvider || function () {})(config, this.api);
    } else if (config.type === 'api') {
      this.provider = new (global.APIProvider || function () {})(config, this.api);
    } else {
      this.provider = null;
    }
  };

  LLMManager.prototype.chat = function (messages) {
    if (!this.provider) {
      return Promise.reject(new Error('未配置 LLM'));
    }
    if (!this.api || !this.api.llmRequest) {
      return Promise.reject(new Error('API 不可用'));
    }
    return this.provider.chat(messages);
  };

  LLMManager.prototype.chatStream = function (messages) {
    if (!this.provider) {
      return Promise.reject(new Error('未配置 LLM'));
    }
    if (!this.api || !this.api.llmRequestStream) {
      return Promise.reject(new Error('API 不支持流式'));
    }
    if (typeof this.provider.chatStream !== 'function') {
      return Promise.reject(new Error('当前提供者不支持流式'));
    }
    return this.provider.chatStream(messages);
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = LLMManager;
  } else {
    global.LLMManager = LLMManager;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
