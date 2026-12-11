# CristmasCluster

Standalone MGU Store app source for animated holiday lights on the instrument cluster. Icons are decorative only — they are NOT real vehicle warning telltales. The full show replaces the cluster while parked; a thin garland strip runs along the top edge while driving.

## What was broken in 1.0.x and how 1.1.0 fixes it

On-device report (G05, ID7): `Renderer refused the cluster layer: the service's pixel memory is full` — the app tried to upload one full-screen 1920×720 RGBA layer (5.5 MB) and `cluster-render` refused it before anything was drawn, so the app did nothing at all — neither parked nor driving.

Fixes in 1.1.0:

1. **Fallback ladder for the panel layer.** On refusal the app retries at reduced sizes: 1920×720 → 1440×540 → 1152×432 → 960×360 → 768×288 (box-downsampled, aspect preserved, centered). Smaller layer = less renderer pixel memory. If even the smallest is refused, the app falls back to the garland strip instead of giving up silently.
2. **Works while driving now.** Previously the display refused to run anywhere except a fresh parked state, so it did nothing in normal driving. Now a dedicated "While driving" setting (Settings → While driving) draws a **thin, transparent garland of twinkling bulbs along the top edge** (1920×110, ~0.9 MB, BMW cluster stays fully visible underneath). Default: `garland`. Set to `off` to keep the parked-only behavior.
3. **Better diagnostics.** The status screen now shows the renderer backend, its pixel budget (from the service's `budget` event), the current layer state, and the scale the panel layer fell back to. The refuse event now triggers a retry at a smaller size instead of killing the show.
4. **Updates are partial.** Parked mode updates only the changed icon tiles (16 rects per tick, as before). Garland mode redraws its small strip every ~180 ms.

## Safety model

- **Parked (full show):** requires a fresh speed sample of exactly 0 km/h AND selector `P`. Any other state tears the layer down within one tick (~100 ms). Replaces the whole cluster — do not use while driving.
- **Driving (garland):** a top-edge decorative strip only; speed, rpm, warnings and the MGU's own telltales stay fully visible. Simply decorative — never a warning substitute.
- Switching off (button or settings change) destroys the layer immediately.

## Add to an MGU apps repository

1. Copy this directory to `apps/cristmas_cluster/` in your MGU source repository.
2. Merge the component object in `mgu-repo.snippet.json` into the root `mgu-repo.json` `components` array.
3. Build with `python3 tools/build_store_app.py cristmas_cluster`.
4. Upload the generated package to the repository's normal app release/store workflow.

Requires the repository's `cluster-render` app at version 0.4.0 or later and an ID7-compatible MGU with the renderer service. The app checks for the service and the `panel` target before showing anything. If it is unavailable, the app offers installation steps: in MGU Store, add source `robertnisipeanu/idrive-apps`, find **Cluster renderer**, and install it. The package manifest also declares the renderer dependency, so an MGU Store installation can resolve it as a dependency. The app starts in the background but never takes over the cluster automatically. Tap **Lights: Off** to request the display.

## Install order (important)

1. `cluster-render` must be installed and **running** first (MGU Store → `robertnisipeanu/idrive-apps` → Cluster renderer).
2. If another cluster app (e.g. Cluster Themes) holds the full panel, CristmasCluster's full-screen layer may be refused with "pixel memory is full" — the app now reports this and falls back to the smaller ladder, then to the garland strip, and tells you to close the other app.

## Safety and behavior

- Read-only speed and selector signals; nothing is written to the car.
- While active, the app re-checks speed/selector every 100 ms. Stale (>5 s) or non-park states release the layer.
- Decorative icons and garland are not warnings. Do not use while driving except the garland mode, which occludes nothing.
- The full-panel show intentionally cannot start while the car is in motion.

## Maps on cluster (Waze / Maps on cluster app)

If you run **Maps on cluster** (`robertnisipeanu/idrive-apps`) together with CristmasCluster, both draw on the same cluster and share the renderer's ~5.5 MB/s upload budget. CristmasCluster therefore **pauses the map on the cluster while its lights are on** and turns it back on when the lights go off (the **Pause Maps on cluster while lights on** setting, on by default). Only the cluster slot is touched; a HUD map, if any, is left alone. If the app crashes while the lights are on, the map is restored automatically on the next start.

## 1.4.0 - the whole panel is the show: a "wall of telltales"

The 1.3.x layout left most of the panel empty black. 1.4.0 redraws the park-mode screen as a dense field of ISO-style warning telltales:

1. **~80 recognizable telltales** across the whole 1920x720 panel: two dial faces (three rings of icons each), a centre stack with a big fuel-pump symbol, two icon rows and a bottom strip across the full width. Brake, battery, oil, engine, TPMS (horseshoe), coolant thermometer, headlamp, seatbelt, airbag, glow plug, fog lamp, hybrid battery, parking brake, fuel.
2. **Four colour groups** (red / green / gold / blue) like the garland: the groups **rotate hue together every 5 seconds** and pulse in sequence, so the whole panel ripples in colour waves. Per-icon halo glow included.
3. Icons are **transparent backdrop artwork** over the fullscreen shader from 1.3.0 — the opaque navy/arcs layer still covers BMW's gauges.
4. **Updates are partial** (icons redraw in small batches, ~100 ms), so the ~5.5 MB/s renderer budget is untouched.
5. The icon glyph drawing was rewritten (thick stroked vector glyphs, 12+ symbols) — the old 24 px sprites are gone.

## 1.3.1 - fullscreen like the cluster-themes apps, at a fraction of the memory

On-device report after 1.2.0: with every other app off the cluster (Maps on cluster correctly paused), the full-panel show still ended in **"Not enough cluster graphics memory"**, the panel never filled the screen, and the lights were later stopped with **"lights stopped by renderer stalled"**. Two structural fixes, modelled on how the cluster-themes app draws the whole panel:

1. **Fullscreen opaque backdrop as a shader layer.** `cr.effect` layers cost **no pixel memory at all** (they are evaluated on the GPU), so the park show now opens with a fullscreen `effect` layer (`panel_bg.js`): deep navy panel, two gauge arcs, faint twinkling star field. BMW's gauges are fully covered and the show can never degrade into a small centred rectangle.
2. **The icon layer is always displayed fullscreen.** The upload (`iw`/`ih`) shrinks down the fallback ladder (0.75 → 0.6 → 0.5 → 0.4 → 0.3, bilinear-upscaled to 1920×720), but the on-screen rect is always the whole panel — this is exactly what the image layer's separate `sampling: 'bilinear'` (a rect of another size than the image) and `w`/`h` vs `iw`/`ih` fields are for. Memory charged is only the small upload (e.g. 576×216 ≈ 0.5 MB instead of 11 MB for 1920×720), and it never shrinks on screen.

Also in 1.3.1:

3. **Garland strip is 64 px tall** (was 110) — the bulbs only occupy the top ~54 rows. **~0.5 MB** instead of ~0.85 MB per frame.
4. **A stalled garland gets one automatic rebuild** before the app gives up (previously the first stall stopped the lights).
5. The "Not enough cluster graphics memory" message now tells you to close other cluster apps **or set While driving → garland**, which is the mode that needs the least memory.

Note: BMW's own cluster content goes through the same renderer and its ~5.5 MB/s budget — no other app being installed does **not** guarantee a free budget. Check **Renderer status** in the app: the `budget` line shows what the service reports (e.g. `budget 512/1024 KB/s`), and the `Layer:` line shows the live layer state. If even the garland stalls there, the car's budget is smaller than the strip; nothing more can be uploaded safely.

## 1.1.0 and 1.2.0 fixes

**1.1.0** — **fallback ladder** (1920×720 refused → 1440×540 → 1152×432 → 960×360 → 768×288), a **garland strip** mode for driving (thin transparent 1920×110 band on the top edge), better diagnostics (renderer budget, layer state), and a fix for the app never turning the lights off again (`stopAll` never reset `requested`).

**1.2.0** — **Maps on cluster cooperation** (`waze.js`): pauses the map on the cluster while lights are on, restores it on lights-off / next start (tracks its own marker file `map-paused.json`). Setting: **Pause Maps on cluster while lights on** (on by default). No HUD changes. Also: **budget-aware defaults** — the full-panel show now starts at 1440×540 (never 1920×720, which is ~5.3 MB of the ~5.5 MB/s budget — the reason the renderer stalled the layer). Garland frames send **only the changed bulbs** (a few KB instead of ~845 KB), at 4 fps. A layer that the renderer **stalls** now falls back down the ladder (smaller, then garland) instead of stopping everything.

## Reference and attribution

The implementation follows the public `cluster-render` image-layer API used by the `Cluster Themes` app. The bundled Node client is copied from the MGU `custom_cluster` app and retains its MPL-2.0 license and copyright notice. The artwork and animation code in `show.js` / `garland.js` is original to this app.
