# Changelog

## 1.1.4

- **Layout B**: the turn card now reserves a 96 px arrow slot (centered), keeps a 360 px minimum
  auto-fit plate, starts text after a 18 px gap, and caps the arrow scale (0.92 x card scale) so a
  left/U-turn arrow no longer leaves the plate or touches the distance text. Lane mode keeps the
  full 400 px plate. No API/settings change.
- **Tests**: assert the plate minimum width, left-arrow containment and >=12 px arrow/text gap in
  both lane and no-lane modes. 35 core + 9 companion tests pass.

## 1.1.3

- **Fix**: `DIAG_NAV` now starts with `Lanes:<n>/<on|off>@<dtd>` instead of appending it after the
  summary and DCSM slots. On a 960px display the row is single-line and clipped; the lane field was
  off-screen, which made the lane race impossible to diagnose even though the row was present.
- **Tests**: assert `DIAG_NAV.Text2ndRow` begins with `Lanes:` in the hu-stub DIAG screen. 35 core +
  9 companion tests pass.

## 1.1.2

- **Fix**: turn-change lane clearing now uses a content-change timestamp (`lanesChangedAt`) instead
  of `lanesAt`. The 3 s `Guidance.currentLaneGuiding` poll refreshes `lanesAt` even when it re-reads
  the same old lane row; 1.1.1 could therefore carry that old row across the next turn. The new
  signature excludes `dtd`/distance, so a poll with only a new distance no longer counts as new
  content, while a real lane/direction/uid change does.
- **Tests**: drive the turn through the real 1 s `GuidanceEventList` reply path instead of the
  phone's `conclusiveDart`; cover early lanes at 50/150/250/500/900 ms and a 3 s poll re-read of the
  old row with a changed dtd. Old lanes clear; new lanes survive. 35 core + 9 companion tests pass.
- **Docs**: do not claim the fork's 1.1.x lane fix is real-vehicle verified; only the upstream
  v0.9.21 base is. Correct the fork baseline wording.

## 1.1.1

- **Fix**: new-turn lane rows are no longer deleted when they arrive more than 200 ms before the 1 s
  `GuidanceEventList` poll discovers the turn. `nav_tracker` now clears lanes against the previous
  turn's last confirmation time, matching Redline's `nav.js` logic, instead of a fixed 200 ms
  lookback. This is the race that could show lanes at the first intersection and lose them at later
  ones when the phone (notably AMAP) pushes a new lane row only once.
- **Tests**: cover lane rows arriving 50/150/250/500/900 ms before the new turn; all must survive,
  while a lane row from before the old turn's last confirmation is still cleared. 35 core + 9
  companion tests pass.

## 1.1.0

- **Port upstream v0.9.21**: merged `Hyperionism/idrive7-cockpit-plus` v0.9.21 (2026-11-29) into
  the fork. BC detection now uses the hardware `0x40` bit (turn signals, flash-to-pass, steady high
  beam, HBA and long-press trip reset are excluded), Kombi selection prefers c2, both Light channels
  dedupe at 650 ms, and `media.everActive` plus the 5 s HMI/cover hold keep the media page from
  jumping when CarPlay briefly drops metadata.
- **Port upstream FullView/UI**: cluster-render 2.9.8 alpha-feather shader labels, native `0x100`
  center map, GPU speedometer with font/size/offset settings, scalable/alignable turn card with
  plate styles, BEV/PHEV/ICE anti-blackbox handling, zh-TW and the new upstream settings.
- **Fork-only behaviour kept**: 400x150 turn card with six-lane row (`turnCardLanes`), the
  `Lanes:n/on|off@dtd` DIAG line, the `wazeOn` guard for the auto frameless speed overlay, and the
  OFF-page transparent-frame upload that prevents stale TPMS flashing on OFF -> Media.
- **Tests**: 34 core + 9 companion tests pass; the lane test checks the 150 px card and lane pixels,
  and the fork regression test covers OFF clearing and no-map auto-speed hiding.

## 1.0.3

- **Fix**: the right-wing widget's OFF page now clears and uploads a transparent frame before hiding
  the `right_widget` layer. cluster-render keeps a hidden layer's last image; showing the next page
  (OFF -> Media) used to flash the stale TPMS frame for ~100-150 ms until the new image arrived.
  The OFF page now leaves a transparent layer, so the next page cannot flash the previous TPMS card.
- **Lane diagnostics**: DIAG → HUD Navigation now prints `Lanes:<n>/<on|off>@<dtd>`, so a missing
  lane row is distinguishable from a data / gate / layout problem. The turn-card lane gate no
  longer rejects a row whose `distanceToDestination` differs from the BMW event; it draws whatever
  lane row the maneuver carries, matching the HUD. CarPlay/AMAP providers can expose different dtd
  semantics, and hiding a valid row was worse than drawing it.
- **Fix**: the `auto` frameless speed overlay now requires a live CarPlay/AA map (`wazeOn` as well
  as `fullview_dials`). With CarPlay disconnected the stock KOMBI4 speed digits are still visible,
  so the overlay used to draw a second speed on top of them.
- **Tests**: render a TPMS page, switch to OFF, assert the hidden right_widget canvas is fully
  transparent, and assert the auto speed overlay hides without a live map and shows with one.

## 1.0.2

- **Feature**: the top-center 5AU turn card now shows the current maneuver's 6-lane guidance
  inside a 400x150 card (`turnCardLanes`, default on). It reuses `drawLaneRow()` from the HUD
  renderer, highlights the recommended lane, and only draws a row that belongs to the maneuver
  (`lanes.dtd` vs `guide.dtd` within 350 m; a `next_int` row without a matching destination
  distance is rejected). The card is kept above the ETA capsule (max Y 474).
- **Fix**: the left-stalk BC button is `operationColumnStalks = 0x40` (64) on G20/G30. Only that
  value may start a click; turn-signal / high-beam / wiper stalk positions (1, 4, ...) are adopted
  as the new rest instead of being counted. This stops signaling and other stalk movements from
  cycling the right widget.
- **Fix**: one physical BC press reaches both `Light` channels (`IndicatorSteeringColumn` /
  `IndicatorSteeringColumnComplete`). A shared 500 ms stalk window now dedupes them, so one press
  can no longer advance two pages (e.g. TPMS -> OFF -> Media). The window is independent of the
  existing 420 ms cross-source (Kombi) dedupe.
- **Tests**: BC cases now use 64 (not 4), assert that a 1/4 turn-signal pulse is ignored, and assert
  that both stalk channels within 200 ms count once. The turn-card test checks the 150 px card and
  its lane pixels.

## 1.0.1

- **Perf**: `inspectClusterSlotConfig()` caches the parsed `cluster-render.conf` /
  `cluster-render.local.conf` against both files' mtime and size. The render path ran two
  `readFileSync` calls on every tick (4 Hz, 20 Hz during a lane animation); it now runs two `stat()`
  calls, and an edited config is still picked up on the next tick.
- **Perf**: animation frames pass `hudOnly` to `OverlayRenderer.render()`; the 50 ms lane-arrow timer
  now redraws the HUD alone instead of re-drawing and re-diffing every cluster widget.
- **Docs**: the README and `docs/GITHUB_SETUP_ZH.md` point at this fork
  (`hiawind/idrive7-cockpit-plus`) instead of the upstream feed; versions in the component table
  follow the fork's `1.0.x` line. `package.json` names the repository, and the test suite now fails
  when the docs drift away from it.

## 1.0.0

- Fork baseline: namespaced ids (`id7_cockpit_plus_fork`, `cockpit-fullview-fork`), real sha256 for
  the companion tool, `__pycache__` removed, version line restarted at 1.0.0.
