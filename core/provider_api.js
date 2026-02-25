/**
 * 通用 API 提供者：POST base_url，Header Authorization: Bearer api_key
 * 兼容 OpenAI 格式 /v1/chat/completions
 */
(function (global) {
  function APIProvider(config, api) {
    this.baseUrl = (config.base_url || '').replace(/\/$/, '');
    this.apiKey = config.api_key || '';
    this.model = config.model || 'gpt-3.5-turbo';
    this.api = api;
  }

  APIProvider.prototype.chat = function (messages) {
    var url = this.baseUrl + '/chat/completions';
    if (this.baseUrl.indexOf('/v1') === -1) {
      url = this.baseUrl + '/v1/chat/completions';
    }
    var headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers['Authorization'] = 'Bearer ' + this.apiKey;
    }
    var body = {
      model: this.model,
      messages: messages.map(function (m) {
        if (typeof m === 'string') return { role: 'user', content: m };
        return { role: m.role || 'user', content: m.content || m.text || '' };
      }),
    };
    return this.api.llmRequest(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
    }).then(function (res) {
      if (!res.ok) {
        throw new Error('API 请求失败: ' + res.status);
      }
      var data = JSON.parse(res.body || '{}');
      var choice = data.choices && data.choices[0];
      return (choice && (choice.message && choice.message.content || choice.text)) ? choice.message.content.trim() : '';
    });
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = APIProvider;
  } else {
    global.APIProvider = APIProvider;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
