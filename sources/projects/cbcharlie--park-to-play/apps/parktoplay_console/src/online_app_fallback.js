'use strict';

/*
 * A stand-in for `oap-sdk/src/core/OnlineApp.js`, used only when the SDK is
 * absent (a desktop, the tests). It implements the small surface the wrapper
 * touches — the EventEmitter lifecycle, `start`, `initialized`, `getAppId`,
 * `registerActive` — so the app can be exercised without a head unit.
 */

const { EventEmitter } = require('events');

class OnlineApp extends EventEmitter {
  constructor() {
    super();
    this.rhmiApplication = null;
    this.appDescription = null;
    this._packageJson = null;
    this._started = false;
    this._initialized = false;
  }

  getAppId() {
    return (this._packageJson && this._packageJson.name) || 'parktoplay_console';
  }

  getEntryPoints() {
    return [];
  }

  registerActive() {
    this.emit('active');
  }

  start() {
    this._started = true;
    setImmediate(() => this.emit('initialized'));
    return Promise.resolve();
  }

  initialized() {
    this._initialized = true;
    this.emit('ready');
    return Promise.resolve();
  }
}

module.exports = OnlineApp;
