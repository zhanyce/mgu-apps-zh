'use strict';

/*
 * Kit-shaped entry point for the idrive7-apps emulator.
 *
 * `idrive7-apps` runs an app as `apps/<id>/main.js` under a stubbed head unit
 * (`kit/tools/hu-stub.js`), which provides `./kit/mgu` and the emulator's
 * renderer socket. This file is the glue: it boots the wrapper from `src/`
 * and tells it the HMI has its screen open.
 *
 * Park To Play is not an HMI-widget app: it paints its own surface with
 * mgu-render draw ops (`src/render.js`). So the shell leaves the drawing to
 * the app and only drives its lifecycle:
 *
 *   - `setVisible(true)` is what a tap on the tile does on the car (the SDK's
 *     `entryPointExecute`); the app then PLACEs itself, uploads its glyph
 *     atlas and draws a frame per tick from the emulator's daemon.
 *   - the kit's own renderer client must not open the same socket, so run
 *     the emulator with `MGU_RENDERER=software` (one app, one client).
 *
 * `oap/tools/kit.mjs` copies this file, `app.json` and the modules of `src/`
 * into a checkout of the kit; nothing else here touches the kit's code.
 */

const mgu = require('./kit/mgu');
/* `src/app.js` instances the app at load and connects the renderer. */
const { app } = require('./parktoplay.js');

mgu.run({
  start(ctx) {
    const { log } = ctx;
    log.info('parktoplay_console: the kit shell is up; the app draws itself');
    app.setVisible(true);
    /* Popups and the settings sheet take the screen away and give it back. */
    if (ctx.ui && typeof ctx.ui.onFocus === 'function') {
      ctx.ui.onFocus(() => app.setVisible(true));
    }
  }
});
