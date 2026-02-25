/**
 * 语音框架占位：speak(text) / stop()
 * 当前仅 console.log，预留接口
 */
(function (global) {
  function TTSManager() {
    this.enabled = false;
    this._active = false;
  }

  TTSManager.prototype.speak = function (text) {
    this._active = true;
    console.log('[TTS 占位] speak:', text);
    return Promise.resolve();
  };

  TTSManager.prototype.stop = function () {
    this._active = false;
    console.log('[TTS 占位] stop');
    return Promise.resolve();
  };

  TTSManager.prototype.setEnabled = function (enabled) {
    this.enabled = !!enabled;
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TTSManager;
  } else {
    global.TTSManager = TTSManager;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
