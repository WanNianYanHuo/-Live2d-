/**
 * Ollama 提供者：POST {base_url}/api/chat，按 messages 数组发送完整对话
 */
(function (global) {
  function OllamaProvider(config, api) {
    this.baseUrl = (config.base_url || 'http://127.0.0.1:11434').replace(/\/$/, '');
    this.model = config.model || 'qwen2.5';
    this.api = api;
  }

  OllamaProvider.prototype.chat = function (messages) {
    var url = this.baseUrl + '/api/chat';
    var list = (messages || []).map(function (m) {
      var content = typeof m === 'string' ? m : (m.content || m.text || '');
      var role = typeof m === 'string' ? 'user' : (m.role === 'assistant' ? 'assistant' : 'user');
      return { role: role, content: content };
    });
    var body = { model: this.model, stream: false, messages: list };
    return this.api.llmRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(function (res) {
      if (!res.ok) {
        throw new Error('Ollama 请求失败: ' + res.status);
      }
      var data = JSON.parse(res.body || '{}');
      var msg = data.message;
      if (msg && typeof msg.content === 'string') return msg.content.trim();
      return (data.response || data.message || data.content || '').trim();
    });
  };

  /** 流式请求：主进程通过 llm-stream-chunk / llm-stream-end 推送，渲染进程需先注册 onLlmStreamChunk / onLlmStreamEnd */
  OllamaProvider.prototype.chatStream = function (messages) {
    var url = this.baseUrl + '/api/chat';
    var list = (messages || []).map(function (m) {
      var content = typeof m === 'string' ? m : (m.content || m.text || '');
      var role = typeof m === 'string' ? 'user' : (m.role === 'assistant' ? 'assistant' : 'user');
      return { role: role, content: content };
    });
    var body = { model: this.model, stream: true, messages: list };
    return this.api.llmRequestStream(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = OllamaProvider;
  } else {
    global.OllamaProvider = OllamaProvider;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
