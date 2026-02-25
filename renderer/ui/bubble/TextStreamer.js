/**
 * 文本流式输出：requestAnimationFrame 驱动，可调速度、可跳过，输出过程中由 updateCallback 重排气泡尺寸
 */
(function (global) {
  function TextStreamer(updateCallback) {
    this.updateCallback = updateCallback;
    this.fullText = '';
    this.currentIndex = 0;
    this.speed = 12;
    this.isRunning = false;
    this._lastTime = 0;
    this._rafId = null;
  }

  TextStreamer.prototype.start = function (text, onComplete) {
    this.fullText = String(text == null ? '' : text);
    this.currentIndex = 0;
    this._onComplete = typeof onComplete === 'function' ? onComplete : null;
    this.isRunning = true;
    this._lastTime = performance.now();
    this.updateCallback('');
    this._rafId = requestAnimationFrame(this.loop.bind(this));
  };

  TextStreamer.prototype.loop = function (now) {
    if (!this.isRunning) return;
    var delta = now - this._lastTime;
    var charsToAdd = Math.floor(delta / (1000 / this.speed));
    if (charsToAdd > 0) {
      this.currentIndex += charsToAdd;
      this._lastTime = now;
      if (this.currentIndex >= this.fullText.length) {
        this.currentIndex = this.fullText.length;
        this.isRunning = false;
        if (this._onComplete) {
          var fn = this._onComplete;
          this._onComplete = null;
          fn();
        }
      }
      this.updateCallback(this.fullText.slice(0, this.currentIndex));
    }
    if (this.isRunning) {
      this._rafId = requestAnimationFrame(this.loop.bind(this));
    }
  };

  TextStreamer.prototype.skip = function () {
    this.isRunning = false;
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this.updateCallback(this.fullText);
  };

  TextStreamer.prototype.setSpeed = function (charsPerSecond) {
    this.speed = Math.max(1, Number(charsPerSecond) || 12);
  };

  global.TextStreamer = TextStreamer;
})(typeof window !== 'undefined' ? window : this);
