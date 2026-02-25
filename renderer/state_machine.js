/**
 * 状态机：IDLE / TALKING / DRAGGING / MENU_OPEN
 * - IDLE 每 20 秒随机动作
 * - TALKING 禁止随机动作
 * - 结束对话恢复 IDLE
 */
(function (global) {
  const STATES = { IDLE: 'IDLE', TALKING: 'TALKING', DRAGGING: 'DRAGGING', MENU_OPEN: 'MENU_OPEN' };
  const IDLE_RANDOM_INTERVAL_MS = 20000;

  function StateMachine() {
    this.state = STATES.IDLE;
    this.idleTimer = null;
    this.onRandomMotion = null;
  }

  StateMachine.prototype.getState = function () {
    return this.state;
  };

  StateMachine.prototype.setState = function (s) {
    this.state = s;
    this._clearIdleTimer();
    if (s === STATES.IDLE) {
      this._startIdleTimer();
    }
  };

  StateMachine.prototype._clearIdleTimer = function () {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  };

  StateMachine.prototype._startIdleTimer = function () {
    var self = this;
    this._clearIdleTimer();
    this.idleTimer = setTimeout(function () {
      self.idleTimer = null;
      if (self.state === STATES.IDLE && typeof self.onRandomMotion === 'function') {
        self.onRandomMotion();
      }
      self._startIdleTimer();
    }, IDLE_RANDOM_INTERVAL_MS);
  };

  StateMachine.prototype.startTalking = function () {
    this.setState(STATES.TALKING);
  };

  StateMachine.prototype.stopTalking = function () {
    this.setState(STATES.IDLE);
  };

  StateMachine.prototype.startDragging = function () {
    this.state = STATES.DRAGGING;
    this._clearIdleTimer();
  };

  StateMachine.prototype.stopDragging = function () {
    this.state = STATES.IDLE;
    this._startIdleTimer();
  };

  StateMachine.prototype.openMenu = function () {
    this.state = STATES.MENU_OPEN;
    this._clearIdleTimer();
  };

  StateMachine.prototype.closeMenu = function () {
    this.state = STATES.IDLE;
    this._startIdleTimer();
  };

  StateMachine.prototype.destroy = function () {
    this._clearIdleTimer();
  };

  global.StateMachine = StateMachine;
  global.STATES = STATES;
})(typeof window !== 'undefined' ? window : this);
