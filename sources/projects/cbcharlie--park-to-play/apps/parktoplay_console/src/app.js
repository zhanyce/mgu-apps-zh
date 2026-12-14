'use strict';

/*
 * Park To Play for the head unit: an OAP app that owns the screen through
 * mgu-render instead of HMI widgets.
 *
 * The module is the app's entry point (the head unit links it to
 * `javascript/app.js`). It follows the lifecycle the Store's own app uses:
 * extend `OnlineApp`, do the work on `initialized`, answer with
 * `this.initialized()` once ready, and stop on `shutdown`.
 */

const { OnlineApp, logging } = require('./sdk.js');
const { Renderer, Ops, MODE_LAYER } = require('./render.js');
const font = require('./font.js');
const screen = require('./screen.js');
const theme = require('./theme.js');
const Console = require('./nes.js');
const Pad = require('./pad.js');
const roms = require('./roms.js');
const Audio = require('./audio.js');
const Library = require('./library.js');

const APP_ID = 'parktoplay_console';
/* The HMI state the tile opens: the one state of the page in
 * `tree/rhmiData/uiDescriptions/ID7/`, generated from `oap/kit/app.json`
 * (oap/README.md, "The HMI page"). `npm run oap:build` fails if it is not
 * there. */
const ROOT_STATE = 'MAIN';
const FPS = 30;
/* A game runs on the renderer's ticks, one emulated frame each. */
const GAME_FPS = 60;
/* The pixmap the NES picture is uploaded into: one per app, reused. */
const PIXMAP_ID = 1;
/* An app shown that says nothing for 3 s is taken for hung and hidden. */
const KEEPALIVE_MS = 1500;

const logger = logging.getSDKLogger();

class ParkToPlay extends OnlineApp {
  constructor() {
    super();
    this._atlas = font.buildAtlas();
    this._renderer = null;
    this._area = null;
    this._visible = false;
    this._inFront = false;
    this._parked = true;
    this._controller = 'NO CONTROLLER';
    this._fps = 0;
    this._frames = 0;
    this._fpsWindowStart = Date.now();
    this._lastFrameAt = 0;
    this._keepalive = null;
    /* The demo cartridge ships with the browser build; on the car the drive
     * is scanned by the updater's mount, which is not wired up yet. */
    this._cartridges = [];
    /* 'library' (the browser) or 'game' (a cartridge running). */
    this._mode = 'library';
    /* Sound: the APU's samples go to whichever output the unit has
     * (audio.js); with none the game is silent and the screen says so. */
    this._audio = new Audio({ log: (message) => logger.info(message) });
    this._nes = new Console({ log: (message) => logger.info(message), audio: this._audio });
    /* What is on the drive, which row is picked and the search filter. */
    this._library = new Library({ rows: 5 });
    this._pad = new Pad({
      nes: this._nes,
      log: (message) => logger.info(message),
      onPress: () => this._onPress(),
      onNavigate: (direction) => this._onNavigate(direction),
      onKnob: (step) => this._onKnob(step),
      onLongPress: () => this._onLongPress()
    });
    this._pixmapReady = false;
    this._paletteVersion = 0;
    this._uploaded = null;
    this._tickAt = 0;
    this._shutdownPromise = null;
    /* The tile's entry point uuid, once the manager has handed it over. */
    this._entryUuid = null;

    this.on('initialized', () => {
      this._onInitialized().catch((error) => {
        logger.error(`startup failed: ${error && error.message}`);
      });
    });
    this.on('shutdown', (reason) => this._onShutdown(reason));
    /* OnlineApp is an EventEmitter: an 'error' with no listener throws. */
    this.on('error', (error) => logger.warn(`app error: ${error && error.message}`));
    this.on('entryPointExecute', (uuid) => this._onEntryPointExecute(uuid));
    this.on('changeVisibility', (data) => {
      if (data && data.visible === false) this._show(false);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle (oap-sdk)                                               */
  /* ---------------------------------------------------------------- */

  _onInitialized() {
    const pkg = this._packageJson || this.packageJson;
    const version = (pkg && pkg.version) || '0.1.0';
    logger.info(`parktoplay_console v${version} starting (${this._startReason()})`);
    this._scanCartridges();

    /* Connect first: a tap can arrive while the tile is being registered. */
    this._connectRenderer();
    return Promise.resolve()
      .then(() => this._registerEntryPoint())
      .catch((error) => logger.warn(`entry point: ${error && error.message}`))
      /* MainApp stops an app that never reports itself active right after the
       * start, and a stopped app has no tile: nothing happens on a tap. */
      .then(() => this._registerActive())
      .then(() => this.initialized())
      /* A tap that starts the app is not an 'entryPointExecute' event: the
       * manager records it instead, and opening it here is what gets the
       * screen up on the first tap. Without it the app runs, hidden. */
      .then(() => this._openLastEntry())
      .catch((error) => logger.error(`startup failed: ${error && error.message}`));
  }

  /** How the manager started this process: ENTRY_POINT is the tile's tap. */
  _startReason() {
    let data = null;
    try {
      data = typeof this.getVisibilityData === 'function' ? this.getVisibilityData() : null;
    } catch (error) {
      data = null;
    }
    return (data && data.reason) || this.startReason || 'unknown';
  }

  /** The app manager inserts the tile from application.json and hands it over
   * at start; a tap runs its state, which is what shows the screen. */
  _registerEntryPoint() {
    if (!this.rhmiApplication || typeof this.getEntryPoints !== 'function') {
      logger.info('no RhmiApplication for this start reason; rendering only');
      return Promise.resolve();
    }
    const entry = this.getEntryPoints()[0];
    if (!entry) {
      logger.info('no entry point handed over by the manager');
      return Promise.resolve();
    }
    const description = this._entryDescription(entry);
    const uuid = description && description.uuid;
    if (!uuid) {
      logger.warn('the entry point handed over has no uuid; not mapping a state');
      return Promise.resolve();
    }
    this._entryUuid = uuid;
    return Promise.resolve(typeof entry.init === 'function' ? entry.init() : undefined)
      .then(() => this.rhmiApplication.mapEntryState(uuid, ROOT_STATE))
      .then(() => entry.setAvailability && entry.setAvailability('ENABLED'))
      .then(() => logger.info(`entry point ${APP_ID} ENABLED (opens ${ROOT_STATE})`));
  }

  /** The tile's own description: its uuid is the state key `mapEntryState` wants. */
  _entryDescription(entry) {
    const app = this.appDescription && this.appDescription.application;
    const described = (app && app.entryPoints) || [];
    const ours = described.filter((d) => d && d.name === APP_ID)[0] || described[0];
    if (ours) return ours;
    return typeof entry.getDescription === 'function' ? entry.getDescription() : null;
  }

  _onShutdown(reason) {
    if (this._shutdownPromise) return this._shutdownPromise;
    logger.info(`shutting down (${reason})`);
    clearInterval(this._keepalive);
    this._audio.stop();
    if (this._renderer) this._renderer.close();
    this._shutdownPromise = Promise.resolve().then(() => {
      /* The manager restarts the app next time; the Store's own app exits too. */
      if (typeof process.exit === 'function') process.exit(0);
    });
    return this._shutdownPromise;
  }

  /**
   * The AppStatus report MainApp wants from a started app. Without it the
   * manager stops the app right after the start (idrive7-apps, `mgu.js`),
   * and a tap on its tile then does nothing at all.
   */
  _registerActive() {
    if (typeof this.registerActive !== 'function') return Promise.resolve();
    return Promise.resolve()
      .then(() => this.registerActive())
      .catch((error) => logger.warn(`registerActive: ${error && error.message}`));
  }

  /** A tap on the tile: open the page it maps to, and show it. */
  _onEntryPointExecute(uuid) {
    if (this._shutdownPromise) return Promise.resolve();
    this._show(true);
    const entry = uuid || this._entryUuid;
    if (!entry || !this.rhmiApplication || typeof this.rhmiApplication.openEntryState !== 'function') {
      return Promise.resolve();
    }
    return this._openEntryState(entry, 1);
  }

  /**
   * `openEntryState` for the tile. A tap that just started the app can arrive
   * before the HMI knows the state, so it is retried for ~5 s (the kit's apps
   * retry 6 x 0.8 s for the same reason).
   */
  _openEntryState(uuid, attempt) {
    return Promise.resolve(this.rhmiApplication.openEntryState(uuid)).catch((error) => {
      if (attempt >= 6) {
        logger.warn(`openEntryState ${uuid}: ${error && error.message}`);
        return undefined;
      }
      return new Promise((resolve) => setTimeout(resolve, 800)).then(() =>
        this._openEntryState(uuid, attempt + 1)
      );
    });
  }

  /** The tap the manager started this process with, if there was one. */
  _openLastEntry() {
    const last =
      typeof this.getLastExecutedEntryPointUuid === 'function'
        ? this.getLastExecutedEntryPointUuid()
        : null;
    if (!last) return Promise.resolve();
    logger.info(`this start ran the entry point ${last}`);
    return this._onEntryPointExecute(last);
  }

  /* ---------------------------------------------------------------- */
  /* Rendering (mgu-render)                                            */
  /* ---------------------------------------------------------------- */

  _connectRenderer() {
    this._renderer = new Renderer({
      appId: APP_ID,
      log: (message) => logger.info(message)
    });

    this._renderer.on('ready', (info) => this._onRendererReady(info));
    this._renderer.on('tick', () => this._onTick());
    this._renderer.on('closed', () => this._onClosed());
    this._renderer.on('state', (state) => this._onState(state));
    this._renderer.on('controller', (payload) => this._pad.handleCcu(payload));
    this._renderer.on('touch', (payload) => this._pad.handleTouch(payload));
    this._renderer.on('disconnect', () => logger.warn('renderer went away; reconnecting'));
    this._renderer.on('unavailable', (error) => {
      /* Without a renderer the app still runs; a fuller build would fall
       * back to its RHMI widgets here. */
      logger.warn(`no renderer: ${error && error.message}`);
    });
    this._renderer.on('rendererror', (text) => logger.warn(`renderer: ${text}`));

    this._renderer.connect();

    /* While shown, say something at least once a second even if no tick came
     * (an identical frame can hold the tick back). */
    clearInterval(this._keepalive);
    this._keepalive = setInterval(() => {
      const idle = Date.now() - this._lastFrameAt;
      if (this._renderer && this._renderer.connected && this._visible && idle > KEEPALIVE_MS) {
        this._renderer.alive();
      }
    }, KEEPALIVE_MS);
    if (this._keepalive.unref) this._keepalive.unref();

    return Promise.resolve();
  }

  /**
   * Runs after every READY, so it also re-sends everything after a reconnect:
   * the renderer keeps no state for an app whose connection dropped.
   */
  _onRendererReady(info) {
    this._area = info.area;
    /* A renderer without a foreground gate (the idrive7-apps emulator, an
     * older daemon) never sends X_STATE: shown is then in front, and waiting
     * for a state that will not come would leave the screen dark. */
    if (!info.caps.frontGate) this._inFront = true;
    const placement = theme.fit(info.area);
    logger.info(
      `renderer ${info.dialect} · area ${info.area.w}x${info.area.h} · ` +
        `scale ${placement.scale.toFixed(3)} · pixmaps ${info.caps.pixmaps ? 'yes' : 'no'}`
    );
    if (info.dialect === 'native' && info.modes.layer) {
      this._renderer.mode(MODE_LAYER);
    }
    this._renderer.place(
      placement.x, placement.y, placement.w, placement.h,
      placement.scale, placement.ox, placement.oy
    );
    this._renderer.atlas(screen.ATLAS_ID, this._atlas.width, this._atlas.height, this._atlas.alpha);
    this._renderer.fps(this._mode === 'game' ? GAME_FPS : FPS);
    this._renderer.grab(this._visible && this._mode === 'game');
    /* the renderer keeps no resources for a connection that dropped */
    this._pixmapReady = false;
    this._renderer.show(this._visible);
    if (this._visible) this._draw();
  }

  /** `front` is the HMI showing this app's screen; nothing is drawn off it. */
  _onState(state) {
    const was = this._inFront;
    this._inFront = Boolean(state.front || state.onScreen);
    if (this._inFront && !was) this._draw();
  }

  _show(on) {
    this._visible = Boolean(on);
    /* Leaving the screen ends the game: the HMI's back, a popup, a call. */
    if (!this._visible && this._mode === 'game') this._leaveGame(true);
    if (!this._renderer || !this._renderer.connected) return;
    this._renderer.show(this._visible);
    if (this._visible) {
      this._registerActive();
      this._draw();
    }
  }

  /** The HMI hid the app (a tap outside, the app picker): stop and go back. */
  _onClosed() {
    if (this._mode === 'game') this._leaveGame(true);
    this._show(false);
  }

  /**
   * One renderer tick: advance the game by the frames that are due, then draw.
   * The tick rate is the renderer's (GAME_FPS while playing), so the game's
   * clock is the display's; a slow frame catches up by at most three frames,
   * so a stalled page cannot spiral.
   */
  _onTick() {
    if (this._mode === 'game' && this._nes.loaded) {
      const now = Date.now();
      const elapsed = this._tickAt ? Math.min(50, now - this._tickAt) : 16.7;
      this._tickAt = now;
      const steps = Math.max(1, Math.min(3, Math.round(elapsed / 16.7)));
      for (let i = 0; i < steps; i += 1) this._nes.frame();
    }
    this._draw();
  }

  _draw() {
    if (!this._renderer || !this._renderer.connected || !this._visible || !this._inFront) return;
    const ops = new Ops();
    /* Always the design size: PLACE scales and centres it on the real area. */
    if (this._mode === 'game' && this._nes.loaded) {
      this._uploadFrame();
      screen.drawGame(ops, {
        width: theme.SCREEN.width,
        height: theme.SCREEN.height,
        atlas: this._atlas,
        imageId: PIXMAP_ID,
        title: this._nes.title,
        buttons: this._pad.buttons(),
        fps: this._fps,
        audio: this._audio.label()
      });
    } else {
      screen.draw(ops, {
        width: theme.SCREEN.width,
        height: theme.SCREEN.height,
        atlas: this._atlas,
        parked: this._parked,
        library: this._library.view(),
        controller: this._controller,
        fps: this._fps,
        audio: this._audio.label()
      });
    }
    this._renderer.frame(ops);
    this._lastFrameAt = Date.now();
    this._countFrame();
  }

  /** What a row shows under the title: how big it is, and its mapper. */
  _rows(cartridges) {
    return cartridges.map((cartridge) => {
      const size = cartridge.size ? `${Math.round(cartridge.size / 1024)} KB` : 'CARTRIDGE';
      const mapper = cartridge.mapperName || (cartridge.mapper == null ? '' : `MAPPER ${cartridge.mapper}`);
      return {
        title: cartridge.title,
        file: cartridge.file,
        meta: mapper ? `${size} · ${mapper}` : size
      };
    });
  }

  /* ---------------------------------------------------------------- */
  /* Cartridges                                                        */
  /* ---------------------------------------------------------------- */

  _scanCartridges() {
    try {
      this._cartridges = roms.scan((message) => logger.warn(message));
    } catch (error) {
      logger.error(`cartridges: ${error && error.message}`);
      this._cartridges = [];
    }
    this._library.setItems(this._rows(this._cartridges));
    const titles = this._cartridges.map((cartridge) => cartridge.title).join(', ') || 'none';
    logger.info(`cartridges: ${this._cartridges.length} (${titles})`);
    logger.info(`library: ${this._library.count} rows, search ${this._library.keyboard ? 'open' : 'closed'}`);
    return this._cartridges;
  }

  /* ---------------------------------------------------------------- */
  /* Browsing and search                                               */
  /* ---------------------------------------------------------------- */

  /** A tilt: the list scrolls, or the keyboard's focus moves. */
  _onNavigate(direction) {
    if (!this._visible || this._mode !== 'library') return;
    const library = this._library;
    if (library.keyboard) {
      if (direction === 'UP') library.moveFocus(0, -1);
      else if (direction === 'DOWN') library.moveFocus(0, 1);
      else if (direction === 'LEFT') library.moveFocus(-1, 0);
      else if (direction === 'RIGHT') library.moveFocus(1, 0);
    } else if (direction === 'UP') library.move(-1);
    else if (direction === 'DOWN') library.move(1);
    this._draw();
  }

  /** A knob turn: one row, or one key across the keyboard. */
  _onKnob(step) {
    if (!this._visible || this._mode !== 'library') return;
    if (this._library.keyboard) this._library.moveFocus(step, 0);
    else this._library.move(step);
    this._draw();
  }

  /** A long press opens the search keyboard, and closes it again. */
  _onLongPress() {
    if (!this._visible || this._mode !== 'library') return;
    this._library.toggleKeyboard();
    logger.info(this._library.keyboard ? 'library: search open' : 'library: search closed');
    this._draw();
  }

  /** Types into the filter (the keyboard, a test, a future voice/phone search). */
  search(query) {
    this._library.setQuery(query);
    if (this._visible) this._draw();
    return this;
  }

  /** A press on the controller (or a tap): a key, or the picked cartridge. */
  _onPress() {
    if (!this._visible || this._mode !== 'library') return;
    if (this._library.keyboard) {
      this._library.pressKey();
      this._draw();
      return;
    }
    const cartridge = this._library.current();
    if (!cartridge) {
      logger.info('nothing to play: the filter matches no cartridge');
      return;
    }
    this.play(cartridge);
  }

  /** Starts a cartridge: the row's object, or its index in the scan. */
  play(target) {
    const cartridge = target && typeof target === 'object' ? target : this._cartridges[target || 0];
    if (!cartridge) {
      logger.warn('play: no cartridge to play');
      return false;
    }
    try {
      /* Nothing held on the launcher may leak into the game. */
      this._pad.releaseAll();
      this._nes.load(roms.read(cartridge.file), cartridge.title);
    } catch (error) {
      logger.error(`cartridge ${cartridge.title}: ${error && error.message}`);
      return false;
    }
    this._mode = 'game';
    this._pixmapReady = false;
    this._paletteVersion = 0;
    this._uploaded = null;
    this._tickAt = 0;
    /* The APU starts with the first frame; this opens its output. */
    this._audio.start();
    logger.info(`playing ${cartridge.title} (${cartridge.file}), sound ${this._audio.label()}`);
    if (this._renderer && this._renderer.connected) {
      this._renderer.fps(GAME_FPS);
      this._renderer.grab(true);
    }
    this._draw();
    return true;
  }

  /** Ends the game and goes back to the launcher. */
  _leaveGame(hidden) {
    if (this._mode !== 'game') return;
    this._mode = 'library';
    this._pad.releaseAll();
    this._nes.releaseAll();
    this._audio.stop();
    this._tickAt = 0;
    if (this._renderer && this._renderer.connected) {
      this._renderer.fps(FPS);
      this._renderer.grab(false);
    }
    logger.info('back to the library');
    if (!hidden) this._draw();
  }

  /**
   * Uploads the frame: an opaque RGBA pixmap in 256x240, written in bands of
   * changed rows (X_PIXMAP once per connection, X_PIXELS per frame). A whole
   * NES frame is 240 KB, so sending only what moved keeps a 60 fps game off
   * the socket's back.
   */
  _uploadFrame() {
    const renderer = this._renderer;
    const pixels = this._nes.indices;
    if (!renderer || !pixels) return;
    if (!this._pixmapReady) {
      /* INDEX8: one byte a pixel, the palette beside it. An NES frame is 16
       * colours, and 61 KB travels further than 240 KB at 60 fps. */
      renderer.pixmap(PIXMAP_ID, Console.WIDTH, Console.HEIGHT, 3, 0);
      this._pixmapReady = true;
      this._paletteVersion = 0;
      this._uploaded = null;
    }
    if (this._paletteVersion !== this._nes.paletteVersion) {
      renderer.palette(PIXMAP_ID, this._nes.palette);
      this._paletteVersion = this._nes.paletteVersion;
      /* the palette is new, so every pixel that uses it is too */
      this._uploaded = null;
    }
    const stride = Console.WIDTH;
    const bands = [];
    let start = -1;
    for (let y = 0; y <= Console.HEIGHT; y += 1) {
      const changed =
        y < Console.HEIGHT &&
        (!this._uploaded ||
          !this._uploaded.subarray(y * stride, (y + 1) * stride).equals(pixels.subarray(y * stride, (y + 1) * stride)));
      if (changed && start < 0) start = y;
      else if (!changed && start >= 0) {
        bands.push({ y: start, h: y - start });
        start = -1;
      }
    }
    /* X_PIXELS takes at most 64 rects: one band for the lot if a frame is */
    /* that ragged (a game scrolling over the whole screen does). */
    const rects = bands.length > 64
      ? [{ y: bands[0].y, h: bands[bands.length - 1].y + bands[bands.length - 1].h - bands[0].y }]
      : bands;
    const uploads = rects.map((rect) => ({
      x: 0,
      y: rect.y,
      w: Console.WIDTH,
      h: rect.h,
      pixels: pixels.subarray(rect.y * stride, (rect.y + rect.h) * stride)
    }));
    if (uploads.length) renderer.pixels(PIXMAP_ID, uploads);
    this._uploaded = Buffer.from(pixels);
  }

  _countFrame() {
    this._frames += 1;
    const elapsed = Date.now() - this._fpsWindowStart;
    if (elapsed >= 1000) {
      this._fps = (this._frames * 1000) / elapsed;
      this._frames = 0;
      this._fpsWindowStart = Date.now();
    }
  }

  /* ---------------------------------------------------------------- */
  /* State the vehicle would drive                                     */
  /* ---------------------------------------------------------------- */

  /**
   * The parked interlock. Until the gear signal is read over SOME/IP, the
   * app trusts the HMI: it is only ever shown in front while the car's HMI
   * shows it, which BMW already gates on the gear. `setParked(false)` is the
   * hook a vehicle-bus source drives once it exists.
   */
  /**
   * Shows or hides the screen without an HMI event: the emulator's kit shell
   * (`kit/main.js`) opens the app itself, and the tests drive it this way.
   */
  setVisible(on) {
    this._show(on);
    return this;
  }

  /** 'library' (the launcher) or 'game' (a cartridge running). */
  get mode() {
    return this._mode;
  }

  /** The pad's buttons held right now. */
  buttons() {
    return this._pad.buttons();
  }

  /** The library model and the audio sink, for the kit shell and the tests. */
  get library() {
    return this._library;
  }

  get audio() {
    return this._audio;
  }

  /** Ends the game and goes back to the launcher. */
  stop() {
    this._leaveGame(false);
    return this;
  }

  setParked(parked) {
    this._parked = Boolean(parked);
    if (this._visible) this._draw();
    return this;
  }

  setController(name) {
    this._controller = name || 'NO CONTROLLER';
    if (this._visible) this._draw();
    return this;
  }

  setCartridges(list) {
    this._cartridges = Array.isArray(list) ? list : [];
    this._library.setItems(this._rows(this._cartridges));
    if (this._visible) this._draw();
    return this;
  }
}

/* A rendering bug must not take the process down silently: log it, and let
 * the app manager restart the app if it becomes fatal. */
if (typeof process.on === 'function') {
  process.on('uncaughtException', (error) => {
    logger.error(`uncaught: ${error && error.stack ? error.stack : error}`);
  });
}

const app = new ParkToPlay();
if (typeof app.start === 'function') {
  app.start().catch((error) => logger.error(`start: ${error && error.message}`));
}

module.exports = { ParkToPlay, APP_ID, ROOT_STATE, app };
