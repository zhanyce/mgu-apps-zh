'use strict';

/*
 * Loads the two oap-sdk modules the wrapper links against. On the head unit
 * the Store generates them from its donor package, so the names below must
 * match `sdk` in `../mgu-app.json` exactly.
 *
 * The fallbacks only exist so the package can be read, linted and tested on a
 * desktop without BMW's SDK (which is not redistributable).
 */

let OnlineApp;
let logging;

try {
  OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
} catch (error) {
  OnlineApp = require('./online_app_fallback.js');
}

try {
  logging = require('oap-sdk/src/logging/logging');
} catch (error) {
  const stamp = () => new Date().toISOString();
  const line = (level) => (message) => console.log(`${stamp()} ${level} parktoplay: ${message}`);
  logging = {
    getSDKLogger: () => ({
      info: line('INFO'),
      debug: line('DEBUG'),
      warn: line('WARN'),
      error: line('ERROR')
    })
  };
}

module.exports = { OnlineApp, logging };
