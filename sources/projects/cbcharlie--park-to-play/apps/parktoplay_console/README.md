# Park To Play — head-unit app (OAP)

This folder is the app an iDrive 7 head unit can actually start. It is not the
browser build: a car has no browser engine. It is a Node service in the OAP
shape MGU Store installs, and it paints its own screen through the Store's
`mgu-render` socket instead of describing RHMI widgets.

![The launcher screen](../artifacts/oap-wrapper.png)

## Layout

```
mgu-app.json                 source-package manifest (schema 1): id, version,
                             modules, tree, sdk
src/app.js                   OnlineApp lifecycle, tile entry point, draw loop,
                             the game screen and the pixel upload
src/render.js                mgu-render/1 client + draw-op builder
src/screen.js                the launcher and the game screen, as draw ops
src/font.js                  5x7 glyph atlas (the protocol ships none)
src/theme.js                 palette and 1440x540 metrics
src/nes.js                   the jsnes console: cartridge, frame, buttons
src/jsnes.js                 jsnes 2.1.0 itself, bundled for Node 8 (generated)
src/pad.js                   X_CCU / touch input to NES buttons, and the
                             library's scroll/search intents
src/roms.js                  finds and checks `.nes` files on the unit
src/library.js               the rows, the filter and the search keyboard
src/audio.js                 the APU's samples as PCM for the audio output
src/sdk.js                   oap-sdk (or the desktop stand-in)
src/online_app_fallback.js   the stand-in used when oap-sdk is absent
tree/                        what the Store stages under /var/opt/<id>/
  package.json               name, version, main, mguHmi, window settings
  config/base.json           rhmiLoadingEnabled and entryPointLoadingEnabled:
                             a newer donor oap-sdk builds the screens and the
                             entry point only when both are on
  LICENSE, NOTICE, licenses/  the licence texts the app carries on the unit
  roms/parked-proto.nes      the demo cartridge, there for a first play
  rhmiData/application.json  app + entry point uuids, ID7 UI description
  rhmiData/uiDescriptions/ID7/  the ID7 page (state MAIN) and UI description,
                             generated from kit/app.json ("The HMI page")
kit/app.json                 the same app as the idrive7-apps kit reads it
kit/main.js                  the emulator's entry point: boots src/app.js
                             and shows its screen
tools/build.mjs              manifest checks, then the source package
tools/licences.mjs           copies LICENSE, NOTICE and licenses/ into tree/
tools/kit.mjs                stages kit/ + src/ as apps/<id>/ in a kit checkout
tools/vendor.mjs             rebuilds src/jsnes.js from jsnes 2.1.0
tools/preview.mjs            offline rasteriser for the screenshots above
```

## Installing it on a car

1. In MGU Store: **Settings → Add source**, enter `cbcharlie/park-to-play` and
   pick **Releases** — the Store reads the repository's `catalog` release,
   which lists **Park To Play** as a source package — or the default branch
   (`branch`) or a tag (`v0.4.2`), which is the Store's **repo-tree** layout:
   it reads [`mgu-repo.json`](../mgu-repo.json) at the repository root. The
   browser download on the version release is not an installable OAP package:
   the unit's package verifier requires `oapAppSettings`, and there is no
   browser engine in the car.
2. The Store lists **Park To Play** — from `catalog.json` on Releases, or from
   `mgu-repo.json` for the repo tree (title, description, `mguHmi: ["ID7"]`),
   with the icon `oap/tree/rhmiData/application.json` gives the entry point —
   and installs it on request.
3. The head unit builds it: it copies `oap/tree/` into
   `/var/opt/parktoplay_console/`, takes the oap-sdk modules from a stock BMW
   app on the unit (a *donor* — no SDK is in this repository), links the modules
   of `mgu-app.json` into `javascript/app.js` behind the donor's entry point
   (`tree/package.json` `main` stays `javascript/runner.js`), and registers the
   app. Nothing is compiled on the PC; `npm run oap:build` only checks the same
   manifests and packs the folder for a USB stick.

Then open the tile: the HMI page's state `MAIN` is what `mapEntryState` maps the
entry point to, and the app paints over it through the Store's `mgu-render`.

Two things the Store will refuse, so they have to be right: the app id must be
one BMW does not use (`parktoplay_console` is ours), and every interface in
`tree/manifest.json` must exist in the firmware's
`/etc/oap/someip/someip-interfaces.json` — which is why the manifest only names
`RemoteHmiApplication`, `EntryPointManager` and the platform proxies.

`npm run oap:build` checks the same manifests the linker reads — ids and
versions agree across `mgu-app.json`, `tree/package.json` and
`tree/rhmiData/application.json`; every module exists; every `require` is a
local file, a listed SDK name or a Node builtin — and then writes
`dist/store/parktoplay_console@<version>.tgz` (the source package, its
`mgu-app.json` at the archive root) and `dist/store/catalog.json`, which points
the Store's Releases layout at that package and has the unit build it.

The tree also carries `LICENSE`, `NOTICE` and `licenses/`: the app links
Apache-2.0 code (`src/jsnes.js`), and only `tree/` is staged on the unit, so
the licence has to be inside it. `npm run licences:sync` refreshes those copies
from the repository root, and the build fails if they are missing or stale.

## How it draws

`src/render.js` speaks `mgu-render/1` over `/run/mgu-render/render.sock`:
length-prefixed messages, a native HELLO carrying the app id, then `X_MODE`,
`PLACE`, `ATLAS`, `SHOW` and a `FRAME` of draw ops for every TICK the daemon
sends. Text uses the atlas built in `src/font.js`, because op 11 needs one and
nothing supplies it.

The design is laid out for 1440×540; whatever area the renderer reports is
fitted and centred with PLACE's `scale`, `ox` and `oy`, so a smaller app area
or an embed box letterboxes instead of cropping.

`npm run oap:test` imports the app itself and drives it against a fake daemon:
the daemon answers HELLO with X_READY **then** READY (the order mgu-render
uses), sends TICKs, reports X_STATE, then drops the socket. The test fails if
the HELLO does not ask for `proto=mgu-render/1`, if anything is sent before
READY, if PLACE does not fit and centre the design, if SHOW/frames arrive
before the tile is opened, if frames draw no panels or text, if the keepalive
stops, or if a dropped socket is not rebuilt with PLACE and frames again.

`npm test` also runs `tools/smoke-oap-nes.mjs`, which is the same daemon with
a cartridge in it: a controller press, the real jsnes core stepping at the
daemon's 60 Hz, the INDEX8 pixmap and its palette, the pixel bands rebuilt into
a picture (saved as a PNG when `SMOKE_PNG` names one), tilt → d-pad, tilt +
press → B, and CLOSED going back to the launcher.

## Running it in the emulator

[idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT) has
the community's app kit and an emulator: a browser page that draws through the
car's own GPU draw engine (`kit/renderd/src/gfx.c` as WebAssembly) and stands
in for the head unit with `kit/tools/hu-stub.js`. Its renderer daemon speaks
the same `mgu-render/1` the app writes, so the wrapper runs there unmodified:

```sh
git clone --depth 1 https://github.com/cauliflowermossgrape/idrive7-apps.git
node oap/tools/kit.mjs ../idrive7-apps      # writes apps/parktoplay_console/
cd ../idrive7-apps
node kit/tools/extract_sdk.js <your unit's x_call app.js>   # emu's build wants an oap-sdk
MGU_RENDERER=software node kit/tools/emu.js parktoplay_console   # :8077
```

What `kit/` adds is only the shell: an `app.json` with one `canvas` screen
(no chrome, as Doom's game screen) and a `main.js` that boots `src/app.js` and
calls `setVisible(true)`, which is what a tap on the tile does on the car.
`npm run oap:kit` copies it with the modules of `src/`, flat, because the kit's
`build.py` installs `main.js` as `javascript/app.js` and packs subfolders.

Two things in `src/` exist for that emulator and are right for the car too:
`render.js` accepts the socket name the emulator passes
(`MGU_RENDERD_SOCKET`) as well as `MGU_RENDER_SOCKET`, and a renderer that
reports no foreground gate (the emulator's) is taken as in front once shown,
so nothing waits for an `X_STATE` that will never come.

Start it with `MGU_RENDERER=software` (as the staging tool prints) so the kit's
own renderer client stays off the socket: Park To Play is the only client,
exactly as on the car, where it writes to the Store's `mgu-render`.

## The HMI page

BMW publishes no widget schema, so `tree/rhmiData/uiDescriptions/ID7/` is
generated rather than written: `kit/app.json` says the app has one `canvas`
screen with no chrome, and the community kit composes the page from widget
templates BMW's own apps use on this firmware (`LT_State_Laptimer` for a
full-screen canvas, `LT_Label_1Graphic_Scalable` for the image area).

```sh
git clone --depth 1 https://github.com/cauliflowermossgrape/idrive7-apps.git
npm run oap:kit -- ../idrive7-apps                 # apps/parktoplay_console/
cd ../idrive7-apps && python3 kit/tools/build.py parktoplay_console
# then copy, from dist/parktoplay_console/source/rhmiData/ into this tree:
#   application.json, uiDescriptions/ID7/*, variantGroups/Common/texts/en_GB.json
```

The build step wants an `oap-sdk` to exist — the page is generated before the
SDK is copied, so a placeholder `oap-sdk/{index.js,package.json}` is enough for
this, and only this; the generated `node_modules/oap-sdk` is never shipped.
`application.json` is edited afterwards to keep the `ID7` page only (the tree
declares `mguHmi: ["ID7"]`) and to point the entry point at the icon already in
`variantGroups/Common/images/`.

`ROOT_STATE` in `src/app.js` is the state the tile opens — `MAIN`, the page's
only state. `npm run oap:build` reads the page and fails if that state is not in
it, and if `application.json` declares a head unit `tree/package.json` does not.

## What is fixed for the car

Found by checking the code against `docs/PUBLISHING.md` and
`native/mgu-render/PROTOCOL.md`, and fixed here:

- **The module list was incomplete.** The linker resolves an app module as
  `./<file name>` and refuses anything it cannot resolve, so `src/sdk.js` and
  `src/online_app_fallback.js` missing from `mgu-app.json` would have failed the
  install on the car. `npm run oap:build` now checks require names against the
  module list, which is what would have caught it.
- **The handshake was early.** mgu-render answers X_READY first and READY
  second; the app now sends X_MODE, PLACE, ATLAS, FPS and SHOW only after
  READY, and sends them again after a reconnect.
- **No reconnect.** A renderer restart left the app dark. It now retries every
  3 s, starting again from the first socket path.
- **No SOME/IP manifest.** The tile is registered through
  `RemoteHmiApplication` and `EntryPointManager`; `tree/manifest.json` declares
  them and `oapAppSettings.someipManifest` points at it. `permissions.json` and
  `npm-shrinkwrap.json` travel with it, as in the Store's own app.
- **No strings or icon for the tile.** `variantGroups/Common/texts/en_GB.json`
  now carries `SID_PARKTOPLAY_TITLE` and the images folder the entry point's
  icon, so the tile has a label and a picture.
- **The tile opened nothing.** Three things the SDK's own app does and this
  one did not, together enough to make a tap do nothing at all with no error:
  the app never reported itself active (`registerActive()`), so MainApp could
  stop it right after the start; it only showed a screen on a later
  `entryPointExecute`, never opening the entry point that *started* it
  (`getLastExecutedEntryPointUuid()` → `openEntryState()`, now retried for
  5 s); and the tree carried no `config/base.json`, which a newer donor
  `oap-sdk` (27.x) needs (`rhmiLoadingEnabled`, `entryPointLoadingEnabled`) to
  build the screens and the entry point at all. `npm run oap:build` now
  checks that file too.
- **Entry point mapped to state `0`.** `mapEntryState` takes the tile's uuid and
  a state name; it now uses the uuid from `application.json` and the state
  `MAIN`, and `npm run oap:build` checks the page defines it.
- **Letterboxing, keepalive, short messages.** The design is fitted to the
  reported area; a visible app sends GRAB once every 1.5 s without a tick, so
  the 3 s silence rule cannot hide it; malformed payloads are logged instead of
  throwing, and an uncaught exception is logged before the process dies.
- **Node 8.** The car parses these modules with Node 8.16; `npm run oap:build`
  now parses every module with `--target=node8` and fails on anything newer.

## Browsing and search

The launcher is a list the controller drives; nothing on it needs a keyboard.

- **The pick.** Tilt down or up (or turn the knob) to move it; the list keeps
the pick in view as it scrolls. A press opens the picked cartridge.
- **Search.** A long press of the controller opens an on-screen keyboard over
the list: tilt or the knob moves across seven columns, a press types the
focused key, `DEL` deletes the last letter, `CLEAR` empties the filter and
`DONE` returns to the list keeping it. A long press closes the keyboard too.
- **The filter.** Case-insensitive, and every word has to appear in the
cartridge's title or its path, so `super bros` and `usb0` both work. The rows,
the count (`2 OF 11`) and the selected cartridge's size, mapper and file are
drawn from the same model (`src/library.js`), so the picture cannot disagree
with what a press will do.
- **What is not there.** No sort or filter menus, no favourites, no per-app
storage: the list is the drive, in title order. A cartridge that cannot be
read reports and leaves the list up instead of dropping into a black screen.

`src/app.js` receives the controller through `src/pad.js`'s `onNavigate`,
`onKnob`, `onPress` and `onLongPress`; a game keeps the old mapping (tilt is
the d-pad, a press is A, tilt + press is B, a long press is START).

## Sound

The NES APU runs in `src/jsnes.js` and hands over one stereo sample at a time.
`src/audio.js` turns them into raw 44.1 kHz S16LE PCM and writes them to the
first output that exists:

| `PARKTOPLAY_AUDIO` | Output |
| --- | --- |
| unset, or `auto` | `aplay`, then `gst-launch-1.0`, then `paplay`, whichever is on `PATH` |
| a command, e.g. `aplay -q -t raw -f S16_LE -r 44100 -c 2` | that command, with the PCM on its stdin |
| `pcm:/path/to/fifo` | a file or FIFO opened for writing — what a native bridge (a mixer, SmartXbar, a small C reader) would consume |
| `off` | nothing: the game is silent on purpose |

Nothing about this is verified on a car: this project has no head unit, and
which player (if any) the unit ships is exactly what the unit tarball from
`tools/grab-unit-files.sh` would answer. What *is* verified is the whole path
up to the operating system — `tools/smoke-oap-audio.mjs` writes a sine and the
demo cartridge's APU through the sink and checks the bytes, and
`tools/smoke-oap-nes.mjs` plays a cartridge in the app and checks that the
stream arrives and stops with the game.

Two honest limits:

- **The clock is the renderer's.** Samples are produced as the emulator runs,
  and the emulator runs on `mgu-render` ticks. A daemon that ticks late makes
the sound late with it; the sink drops samples rather than queueing more than
  two seconds of them.
- **The volume is the app's.** It is fixed in `audio.js` (0.7 of the APU
  output) and the car's own volume control still applies to whatever
  channel the player lands on.

## Playing a cartridge on the car

A press on the launcher opens the picked cartridge, and the console runs it:

- **Which cartridge.** `PARKTOPLAY_ROMS` if set, else the `roms/` folder the
  Store staged beside the app (`tree/roms/`, so the demo is there on a fresh
  install), else `/media/usb0/NES`, `/media/usb0/roms` and the USB mount
  itself. Only `.nes` files are considered, the 16-byte header is checked
  (`NES\x1a`) and anything over 8 MB is skipped, because the unit has 2 GB of
  RAM and the core cannot hold a savestate of it. If nothing is found the
  launcher says so — the app does not invent a game.
- **The picture.** jsnes draws into a frame buffer; each frame is turned into
  8-bit palette indices (an NES frame is a dozen colours, so RGBA would be
  240 KB a frame where INDEX8 is 61 KB) and uploaded through the renderer's
  pixmap: `X_PIXMAP` with format 3 and the palette as `X_PALETTE`, then only
  the rows that changed as `X_PIXELS` bands. A scrolling game changes every
  row and costs a full 61 KB a frame, about 3.6 MB/s over a unix socket; a
  still screen costs almost nothing. The game screen draws title, cartridge
  name, the held buttons and the frame rate around the picture.
- **The controller.** The iDrive controller arrives as `X_CCU` (knob, press,
  tilt) and the screen as `X_TOUCH`. Tilt holds a direction for as long as it
  is held; a press is A, a press while tilting is B, the controller's own long
  press (`press = 2`) is START, and one direction of the knob is START, the
  other SELECT; touching the picture is A. Each button is pulsed (140 ms) so
  the core sees a press and a release, and everything is released after 2 s
  without a controller message, so a dropped connection cannot leave a
  direction held down.
- **Audio.** The APU's samples go to `src/audio.js` and out through the
  unit's own player or a PCM FIFO ("Sound" above). `mgu-render` carries a
  picture, not a stream, so the sound is not part of that protocol.
- **Cartridges that wait for START.** Some boot screens sit until START is
  pressed: a long press of the controller, or a turn of the knob, does it.

## What still blocks a first test

- **No hardware verification.** There is no head unit, no `oap-sdk` (it is not
  on npm) and no `mgu-render` daemon in this project's environment. The client
  was tested against the fake socket in `tools/smoke-oap.mjs` (which plays the
  demo cartridge end to end) and against the kit emulator, not against a car.
- **The page is generated, and still unverified on a unit.** BMW does not
  publish the widget schema, so the page is not hand-written: it comes from
  [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps)'s
  `kit/tools/build.py`, which composes only widget templates that project's
  author checked against BMW's own apps on this firmware (see "The HMI page").
  That is the best evidence available without a head unit, not proof: a state
  the HMI refuses, or a resource the SDK fails to load, still ends in a tile
  that opens nothing.
- **Sound has never been heard on a car.** The PCM path is tested up to the
  operating system (a player's stdin, or a PCM file standing in for a FIFO),
  not on a head unit's audio hardware. Which player the unit has, and whether
  an app's child process may open it, is unknown here; without one the game is
  silent and the screen says `NO SOUND`.
- **The library is the drive.** There is no per-app storage yet, so the pick
  and the search are not remembered across starts, and the list has no sort or
  filter menus. A cartridge that cannot be read is reported and skipped.
- **The frame rate is the daemon's.** The app asks for 60 fps while a game runs
  and steps jsnes once per tick (catching up to three frames if a tick is
  late), but an mgu-render that ticks at 30 or drops frames slows the game
  down rather than skipping.
- **The parked interlock is inherited, not read.** The app is only painted in
  front while the car's HMI shows it, and BMW gates that on the gear.
  `setParked(false)` is the hook a vehicle-bus source drives once one exists.

## Licence

Apache-2.0, copyright 2026 Park To Play contributors — see
[`../LICENSE`](../LICENSE) and [`../NOTICE`](../NOTICE). `mgu-render`'s
protocol and MGU Store's publishing format were read as published
documentation; no GPL code from MGU Store is included.
