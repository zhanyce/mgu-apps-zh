# Zeiger

<img src="icon.png" width="72" align="left" alt="Zeiger icon">

Redraws the whole instrument cluster with a hand-drawn theme. Open **Zeiger** from the apps menu on the center screen: its page shows the themes, the warnings and the settings.

<p align="center"><img src="../../docs/images/zeiger-vintage-green.png" width="900" alt="Vintage Green"></p>

## Vintage Green and Vintage Cyan (and Ice, White)

**One theme since 0.50.4: Vintage**, the colour a Customise switch (`vintageColor`: green, cyan; 0.82.0 adds ice, white). `cluster-design/vintage2/merge.js` merges the builds of every colour (`COLS`) into `vintage.json` / `vintage_diesel.json`: a widget the same in both colours once, one that differs per colour (toggle `vintageColor=<colour>`), the palette by the layout's `"themeBy"` (shared/hud.js). A car that had Cyan keeps cyan (hud.js `_vintageMigrate`). The rev band's yellow zone is drawn faint while unlit (`"zoneFaint": [1]`): the face has no yellow ghost dots, so with a cold engine's lower yellow zone a lone yellow strip showed before 6000.

An LCD from 1985, drawn in code by `cluster-design/vintage2/build.html` (`?v=green`, `?v=cyan`), one layout in two colourings: Green cream readouts on dark green windows, Cyan cyan fluorescent readouts on dark teal windows. Slanted digits over ghost 8s, P R N D S M and the gear, oil / water / fuel bars under pixel icons, scanlines, and a 2.5 s self-test at power-on.

- **Rpm:** a dot-matrix band (286 dot columns, ghost dots unlit, orange from 5200, red from about 6750) over a tick scale with dot-matrix numbers.
- **TURBO** (left of the speed): a lamp over a boost bar of 16 rising segments, 0.1 bar each.
- **ECON** (right of the speed): two halves of 8 segments growing from the middle outward.
  - Green: `econEco`, the engine load under 35 % of its peak torque; coasting fills it.
  - Red: `econLoad`, the load over it; full torque fills it.
- **Bottom:** three dot-matrix strips: the outside temperature, the range and average speed, the clock.
- **Roundel:** drawn in code in the theme's colours (BMW's white quadrants lit, its blue ones the windows' ghost colour).
- **Size:** 6.7 MiB in 23 layers on 3 connections, each.
- **Layers:** each face piece holds only its own pixels (a piece's box may take in the end of another, which was then drawn twice).

## VFD

A fluorescent display in the manner of the late-80s Japanese digital dashes, drawn in code by `cluster-design/vfd/build.html` (the design picture: `design.html`). The phosphor with a soft bloom on black, in five colours since 0.83.0 (Customise › Colour, `vfdColor`): Mint, Ice, Blue, White, Green. `build.html?c=<colour>` builds each, `cluster-design/vfd/merge.js` joins them as Vintage's (a widget the same in every colour once, the palette by `themeBy`).

- **Top:** the fuel band (dot columns, E to F, the pump orange under 15 %), the speed in slanted segment digits with SPEED and km/h, and the coolant band (C to H, red from 120 °C). Since 0.83.0 the fuel and coolant bands are the same, mirrored round the middle, with the rpm scale's ticks and lettering under them (the coolant was a line with a dot block riding on it).
- **Middle:** the rpm band (red from 7000) over a straight scale 0-8 with a red dashed end, wider and lower since 0.83.0, and the drive mode in a green lamp on the left.
- **Bottom:** three filter windows near the bottom edge, clear of BMW's gear letter window and the belt light: SHIFT POSITION with the selector's letter and the gear number; the clock with OIL and OUT in dot matrix; and (0.83.0) a trip computer the BC button on the stalk steps (`bcCycle`: `vfdBc`): RANGE, FUEL AVG, FUEL NOW, SPEED AVG, BOOST, POWER, with BC and a dot per page. A long press (1.1-5 s) resets the average the page shows: the average speed, or the average fuel use, which from then on is Zeiger's own from the engine unit's fuel rate (`{{consTrip}}`; before any reset the car's trip computer's until Zeiger's has 1 km).
- **Self-test:** 2.5 s with everything lit at power-on. No roundel: the dashes it follows had none.
- **Engine:** the orange pump is `segments` with `"one": true` (only the last segment reached is lit). The bloom is drawn into the fonts and pictures, so the colour theme's glow stays 0. The face is cut into 8 regions, each a z group of its own.

## Apex and Apex Sport

**Glass since 0.54.0:** the rev band a glass tube the blocks glow inside (cylinder shading, a reflection on the lit blocks), the coolant and fuel bars thin glass tubes (0.55.0: no lines on the unlit parts); the unlit orange and red blocks keep the glass's shading (`zoneTrackShade`). `cluster-design/apex/draw.js` `GLASS`.

**One theme since 0.50.4: Apex**, the style a Customise switch (`apexStyle`: clean, sport, or auto: Sport in the car's SPORT and SPORT+, Clean otherwise; hud.js `BY_MODE`, `_look`). Both styles share the Customise picks (`apexBig`, `apexLeft`, `apexMid`; Sport's `apexSport*` moved over once) and the band's height (Sport's was thicker). `cluster-design/apex/merge.js` merges the builds as Vintage's. The rev band follows the rpm on a spring at 60 Hz (`"spring"`), the last 300 rpm of the lit band burning toward white (`"head"`), and the shift flash is on both styles. The other style's widgets keep no room in the sheets, so a style change may show the curtain (keeping it cost 4 MiB of pixel memory).

A racing cluster, drawn in code by `cluster-design/apex/build.html` (`?v=sport` for Apex Sport) from the same drawing as its design pictures (`draw.js`).

- **Rpm:** a band of 32 blocks (up to 1500, level to 6500, down to 8000) that fills in one continuous line through the blocks: 4 px strips of a `segments` widget, lit white (Sport: yellow), the yellow zone amber, the red zone red.
- **Zones (0.30.0):** the pictures still have the band orange from 6000 and its track dark orange and dark red, but the layout's `zoneSteps`, `zoneColors` and `zoneTrack` (shared/hud.js) take over: each strip's zone comes from its rpm, a lit strip in the yellow zone is the app's amber (no orange), and every unlit strip is drawn opaque over the track, dark amber or dark red in the yellow and red zones and the plain track elsewhere. So when the cold-engine guard moves the zones down, no orange is left between the reds.
- **Middle:** the speed, the gear (`{{gearnum}}`) and P R N D M. The letter in use is bigger and white (`{{is:stage:X}}`); the others are dim (`{{isnt:stage:X}}`), and the fourth place shows D, or S in the sport programme.
- **Bars:** boost (0-1.6 bar) and braking (`brakeG`, 0-1.2 g), one segment at a time.
- **Bottom row:** coolant (40-130 °C) and fuel in 2 px strips, and the clock (`{{time}}`, white, Michroma 38 px) between them, where the design had a logo.
- **Apex Sport:** a red glow over a red tray line, the band thicker.
- **Shift flash (Apex Sport):** a `bandflash` effect layer (shaders.js) draws the whole band in one colour and flashes it 5 times a second. It is white from 500 rpm before the shift point, yellow from 250 before, and red at it. Only a colour and an on / off go to the car, never pixels. The setting **Shift flash** turns it off. It doesn't flash during the start animation (0.30.0), nor does any theme's shift light.

- **Customise (0.34.0):** a **CUSTOMISE** button on Apex's and Apex Sport's gallery card opens a list of places and what each shows (page.js `CUSTOM`; the settings `apexMid` / `apexBig`, `apexSportMid` / `apexSportBig`, the diesel versions sharing their petrol one's). **Bottom middle:** the clock, BMW's M badge (`apex_mbadge`, drawn by build.html from the user's picture), or empty. **Big number:** the speed, the rpm (four digits in the speed's font, "rpm" under them), or empty. **Left block** (0.36.0; `apexLeft` / `apexSportLeft`, replacing 0.35.0's separate upper and lower bar): a pair of bars, upper and lower: boost and braking (the default), oil and water, intake air and boost, accelerating and braking g, torque and power %; or the **tyres**; or empty (build.html `PAIRS`). The scales: boost 0-1.6 bar, braking and accelerating 0-1.2 g (braking red), oil 40-150 °C, coolant 40-130 °C, intake air 0-80 °C, torque and power 0-100 %; orange from a high mark (1.2 bar, 130 / 115 / 60 °C, 90 %). The tyres: a car from above between the bars' two rows, each tyre's pressure beside its wheel, the same distance from the car on both sides (measured at the slanted digits' mid-height), "TYRES bar" centred under the car; a pressure under **Warnings, Tyre pressure** (`warnTyre`, default 2.0 bar, 0 = off) turns the theme's accent, steady (text `"tyreLow": "FL"`). A widget for several pairs has the toggle `"apexLeft=boostBrake|gForce"` (any of those values, shared/hud.js and shared/layouts.js). Each pick has its own label, value, unit and lit bar (build.html `PICKS`); the unlit tracks are widgets too (16 segments, or 12 for braking), on a layer of their own under the bars, so the connection stays at 8 layers. Each layout widget shows for its pick only (`"toggle": "apexMid=clock"`, shared/hud.js), so a pick rebuilds the theme. The bottom corners and the gear are next.
- **Customise with a preview (0.41.0):** the page shows the theme as big as it fits, as it will look with the picks being tried. Every part that can change is live at once, with a quiet frame and small arrows: the left block and the big number go up and down, the bottom middle left and right; a swipe that starts on a part in its direction, a tap on it or on its arrows goes through its picks, the new one fading in from the side it came from (no name over it: the preview shows what it is) (the kit's swipes, kit/runtime/display.js, also go up and down and say where they started while `display.swipeV` is on). Nothing goes to the cluster until **Apply**; then every pick goes at once (one rebuild: hud.js `_rebuildSoon` gathers setting changes 30 ms apart). Reset goes back to what is set; Back leaves without applying. The preview is the theme's pieces laid together: build.html ("Customise previews") draws the theme with its defaults and, for each Customise setting, the rect its widgets take once per pick (`hud/previews/<theme>_custom.json`, 0.6 of the panel's size); the rects don't overlap, so any mix of picks shows as the cluster draws it. A pick keeps every layer of the theme on the cluster: a (connection, class, z) group that has the same layers in the same order before and after stays as it is (`_sameGroups`; the pieces round BMW's gear letter put three layers in one group), and only the pixels that changed go up.
- **Customise's picks in the panel (0.71.0, the user: the arrows on the preview overlapped):** the preview only shows how it will look, with no arrows or frames on it (a swipe over a part still changes it, the smallest part under the finger). The panel on its left lists every part with its options side by side, one tap picks one; a part with more than three (Ember's photos) shows its pick between back and next with a dot per option; with many parts (Apex's four) each part's name stands left of its options on one line. Apply, Reset and Back as before.

The glows are one quarter-size picture stretched by the GPU. The rest of the face is 6-7 pieces. Every sheet is chosen by its z group, so the theme takes about 8-9 MiB of pixel memory and 15-16 layers on two connections.

## Dark Moon

A sunrise seen from orbit, drawn in code by `cluster-design/darkmoon/build.html`: the speed in a dark moon's disc under the sun, the selector and drive mode on the right, today's weather on the left (Open-Meteo, through the Store's Internet uplink), range and coolant at the bottom with a small clock between them (`{{time}}` in the second line's grey), everything mirrored about the middle.

## Corsa (0.73.0)

**0.79.1**: Corsa without the intake bar (the cowl cut it); oil and water lower.

**0.79.0**: Corsa's new layout: speedometer right, analogue bars for oil, water, intake and fuel, two left rings (clock and outside temperature added), BMW's gear letters framed, the drive mode tab coloured by mode.

**0.78.0**: BMW's Check Control pop-ups show through every theme (a cut-out at the bottom middle while one shows; cluster-render 0.8.19+).

**0.77.5**: the consumption pointer predicted from the engine's power between fuel readings, so it follows the throttle at once.

**0.77.4**: the consumption pointer answers without delay again (0.77.2's timing).

**0.77.3**: the consumption pointer glides more slowly and smoothly.

**0.77.2**: the consumption pointer glides (the fuel rate every 500 ms, glided each frame: hud.js `CONS_GLIDE_MS`).

**0.77.1**: Customise fits five parts (a tight layout), so Corsa shows both right rings and the speedometer.

**0.77.0**: Corsa's classic look: a long pointer on a metal hub, the drive mode in a tab under it, the gear (or the speed, Customise `corsaSpeedo`) in the speedometer; the bottom line above the gear letter; silver ticks on the red face.

**0.76.1**: the fuel pointer (`consNow`) from the engine unit's fuel rate (hud.js `FUEL_RATE`, read every second while shown): l/100 km while moving, l/h standing.

**0.76.0**: the two right rings are each a Customise pick (`corsaRing1`, `corsaRing2`; build.html RING_SLOTS, RING_KINDS): power, torque, average speed, fuel (`consNow` pointer, `consAvg` number), G-force (`gLong` pointer from -1 to 1 g, a `gmeter` in the middle), tyres (`{{tyreP:..}}` on the band) or boost; each kind's face one ETC2 picture (`corsa_ring_<kind>`, power and torque one per scale end) placed at either ring.

**0.74.0** (after the first car test): the speed back in the rev counter's middle (with its red line and KM/H), the gear and the drive mode in the speedometer's (build.html SPEED_MID). the shift light is a `ringtint` `"zoom": true`: solid colour fills the band from its inner edge out to the bezel, yellow through orange over the yellow zone, then red over it from the red zone's start to ZOOM_RED_SPAN (750) rpm past it (the calm tint read pink). The bottom line is 42 px lower (BOT_Y 662), in two pieces (bottom_l, bottom_r) with BMW's gear letter window between them. A diesel layout `corsa_diesel` (to 6000, red numbers from 5000; pictures `corsa_d_ring_t_*`). The power and torque scale ends are kept in engine.json `ends`, move only when the learned peak clearly leaves them, and show at the next stop: in 0.73 a peak near a scale end flipped it back and forth, each flip a rebuild (the blinking in the car).

The Sport group's second theme, made from Horizon with the user (cluster-design/corsa/build.html; Horizon stays as it was). **Middle:** a big rev counter (960, 310, r 284): Horizon's white band in a brushed metal bezel lit from above, a chrome lip down into the carbon middle, Krona One numbers flat (7 and 8 red), the yellow (from 500 under the red) and red zones on its edge as wide as the long ticks, one piece, the ticks over them; the gear big in the middle with a red line and the drive mode under it. **Shift light** (`ringtint` `"calm": true`, hud.js): the band's colour flows in from the yellow zone, yellow through orange to red, at half strength, and breathes slowly in the red zone (CALM_PULSE_MS) instead of Horizon's flashing; no red halo. **Left:** the speedometer (0-300) with the speed, KM/H and the limit sign. **Right:** two small rings, power in hp and torque in Nm, needles `powerHp` / `torqueNm`; each has a picture per scale end (power 200-1000 hp, torque 250-1000 Nm) and the app shows the smallest that holds the engine's peak (`hzPowerMax` / `hzTorqueMax` toggles): the peak is learned from the car, its sport display's % against the crank torque at 40 % and over, the median of 15 readings, saved in <data>/engine.json (hud.js `_learnPeaks`), else app.json config.engine. **Bottom:** a thick metal line across, a slim plate under each end with a groove that the coolant (left; a `meter` with `"warm"`: blue while cold, white by 80 C) and fuel (right, red under 12 %) bars fill, the coolant's value, the clock and outside temperature in the middle, the range between E and F. **Customise:** background (`corsaPhoto`: black, bordeaux, peaks) and rev counter face (`corsaTach`: white, black, red). Fonts `cs_*`, pictures `corsa_*`, rings ETC2 (install.js --etc2); `make_svg.js` writes the rev counter as an SVG (out/corsa_tach.svg).

## Concours (0.49.0)

Three classic round gauges set in a leather dash, drawn in code by `cluster-design/concours/build.html` (no photo, nobody's artwork), after reference pictures of a restored sports car's dash the user sent. **Dash** (`concours_dash`, full panel, ETC2): one plain black leather panel, each dial in a leather cup. **Bezels:** a polished rounded ring and inside it a deep tube down to a narrower face (rev counter R 276 in a 46 px bezel, side dials R 194 in 38 px); gold on the rev counter, dark green lacquer, near black, on the side dials. **Middle:** the rev counter (676 px) on a pearl face (champagne, a fine sunburst, a mother-of-pearl sheen), applied gold batons, raised British racing green numerals (Krona One, a tight drop shadow), printed small ticks and the red band; petrol to 8000 with the red from 6500, `concours_diesel.json` to 6000 with the red from 5000. "x1000 r/min" is printed small on the face (Michroma 9 px), the drive mode a text widget in the same size; under the hub, BMW's M badge pressed into the dial, metal only (`concours_badge_*`, always there: no clock or range on the dial for now). **Left** (dark green, after the user's picture of a classic oil gauge): boost 0-2 bar, oil 60-150 °C and fuel through three windows in the face, their scales on plates behind it; all three needles turn about the centre behind the face, under `concours_cover_*` (the face with the windows cut out), so only their tips show. **Right** (dark green): the speedometer 0-300 km/h, numbers every 60 (Krona One 28 px) and 30, 90 .. 270 smaller between them (`concours_right_*`, or `concours_rightp_*` without), gold batons at every 20, the selector and gear (`{{stage}}{{gearInD}}`) in a small digital screen: dark glass with the unlit 88 faintly there, `concours_gearglass` over the text for the lines and the sheen. The dark green faces carry a fine turned (guilloche) print; their markings are cyan-green paint. **Needles:** an orange lance, 20 px at the pivot on the rev counter and 15 on the speedometer, narrowing to a point, a lit and a shaded facet and a ridge, reaching the foot of the batons, with a tail; drop shadows by day; polished domed caps (brass, chrome) without a collar. **Light:** a day and a night picture of each dial (`!@night` / `@night`). By day polished metal and paint. At night the lamps sit behind the bezels: their light falls in over each face, brightest at its edge (no line of light); the side dials' markings are translucent and glow (a three-step halo), the left dial only through its windows (the plates lit from their outer edge), the speedometer's face lit as those plates; the pearl is lit from its rim in, warm, its sheen showing, and its numerals, ticks, batons and red band are laid on after the light in their full colour (applied, not lit from behind); the bezels catch the dial's light up their tube, over the ring's inner slope and along its lower half (the gold one most); the hubs catch it on the lower side of the dome; the needles glow orange on their own (5 % darker on the rev counter and speedometer than the hidden ones). **Lighting** (`concoursLight`): auto follows the sun, day or night holds it; the layout's `"nightSetting": "concoursLight"` makes `@night` read that setting (shared/hud.js `_layoutNight`). **Customise:** Middle dial (`concoursFace`: pearl, or black, dark green and lit as the others), Small speed numbers (`concoursMids`), Lighting (`concoursLight`). Numbers in Krona One, words in Michroma (OFL, tools/fonts-src); no maker's name on the dials. The start animation (`hud/intros/concours.json`) fades the dash and dials up and sweeps every needle. Its dials go as plain ETC2 pictures since 0.72.0 (2.3 MB in all, the dash `etc2rgb`; see Load speed): the ETC2 with exact patches of 0.52.0 came up torn in the car and is off since 0.55.0 (`cluster-design/concours/deploy.js` `PATCH_ON`, `tools/patch_picture.js` kept for a later try). `make_svg.js` writes a vector SVG of an earlier version.

## Ember (0.42.0)

**Sunrise and Peaks are Ember's photos since 0.50.4, Road since 0.53.0** (0.71.0: the leftover photo Horizon, with no picture since Horizon became a theme, is gone; a car set to it shows Ember's own): Customise's Photo switch (`emberPhoto`: ember, sunrise, peaks, road; Road: a road curving into a misty valley at dawn, palette `road`) shows Ember's readouts over Sunrise's sky and hills or Peaks' night and day pictures (their installed, compressed pictures), each in its own palette (`"themeBy"`: ember, dark_moon, peaks). A car that had Sunrise or Peaks gets Ember with that photo. Sunrise's weather readouts went with its layout.

A photo theme (`cluster-design/ember/build.html`, built on Peaks' builder): an old BMW saloon at night in a field of tall grass, its cabin lit red (a photo the user sent). The band of the photo shown puts the car in the lower middle (rows 362-586); above it, in the dark, the speed with km/h and a hairline rev line (amber, then the cabin's red from the rev range), the selector letter with the gear and the drive mode on the left, range and the clock with the outside temperature on the right, in a warm white (242, 228, 216, a little dimmer than Peaks' for the night) and a warm grey. The photo goes up ETC2-compressed, its bottom faded to black from row 600 (2.3 MiB), and it starts with the photo themes' soft fade (`cluster-design/intro/make_intros.js`). Shaped with the design skill's critique (dimmer white, red kept for the rev line's top end).

### Customise (0.45.0, a beta)

The first photo theme with Customise, as Apex's (preview, Apply). **Font** (`emberFont`): the big readouts (speed, gear letter and number, range) in Barlow Medium (Classic, as before), Inter Tight SemiBold (Clean), Jost Light (Retro, Futura-like) or Saira Condensed SemiBold (Motor), from Google Fonts (OFL, sources in tools/fonts-src); the labels (km/h, drive mode, clock) stay Barlow Semi Condensed. **Bottom middle** (`emberMid`): BMW's M badge under the car, or empty (the default). The photo is framed so the car's body is in the panel's middle, under the speed and over the badge. Every font's widgets are in the layout with a toggle `emberFont=<pick>`; the start animation fades them all (install.js copies the Barlow ones' fade). The previews come from `cluster-design/ember/build.html` (custom_ember.json). A change rebuilds the theme with the old one held until the new shows (no curtain; see shared/hud.js "same theme again"). The page marks it CUSTOMISE · BETA.

### Speed limit (0.50.0)

The limit the front camera reads (`de.bmw.dass.TrafficSignRecognition`, broadcast TrafficSignRecognition, instance 1; found by the probe on a G20): `presentClassLimitSpeed` in 5 km/h steps (10 at a 50 sign, the one checked so far), 0 / 254 / 255 no sign. shared/hud.js keeps it as `speedLimit` (logged on each change with the raw value) for `{{speedLimit}}` and a segments' or needle's `measure`. Ember shows it right of the speed (`ember_limit`: a thin warm white ring round a dark middle, a one-segment bar with `measure: speedLimit` so it shows only with a limit; the number in Barlow Semi Condensed SemiBold 25 px, `p_lim`).

## Peaks (0.33.0)

Since 0.50.4 a photo of Ember (above), no longer a theme of its own; its pictures stay.

A minimal theme (`cluster-design/peaks/build.html`, drafted in `design.html`) on a photo of sunlit ridges under a deep blue sky (since 0.33.1; 0.33.0 had a peak against a pale evening sky in a dark ink), darkened a little toward the top, over the whole panel. The photo came from a friend of the author. Little on it, in white and a soft grey (colour theme `peaks`): the speed (Barlow Medium 150, font `p_speed`) with km/h and a hairline rev line under it, the selector letter with the gear (`{{gearInD}}`) and the drive mode on the left, range and the clock with the outside temperature on the right. The rev line is a `segments` bar drawn white and coloured by the engine (`zoneColors`: the ink, the yellow and the red zone); `"zoneFaint"` (new) shows the yellow and red zones faintly ahead of the rpm all the time, and they move with the cold-engine guard. Its start animation is the soft fade of the photo themes.

**Day and night (0.43.0):** two pictures of the same photo, `peaks_bg_day` (the sky shaded 0.32 and the photo 6% brighter) by day and `peaks_bg` (shaded 0.5, as before) after sunset, by the toggles `!@night` and `@night`. Sunrise and sunset come from the time zone setting (`_sunPlace`); at each the theme is made again with the old picture held until the new one shows, so no curtain. Only one picture is on the cluster at a time (2.3 MiB).

### Compressed background (0.38.0, a test)

Peaks' photo goes to the cluster ETC2-compressed: 1.32 MiB of cluster-render's pixel memory instead of 10.5 (an RGBA image layer counts twice its 5.5 MB, a compressed asset its blocks once), and a quarter of the upload. The whole theme is 2.3 MiB instead of 11.5, so it is held like the others when the theme changes (no curtain).
- **How:** `tools/etc2_picture.js zeiger peaks_bg` turns the picture into `etc2rgba` blocks in place (`"format"` in the picture file; `cluster-design/peaks/install.js` runs it). `shared/etc2.js` is the encoder and decoder, written for this repo: ETC1's individual and differential modes and ETC2's planar mode for smooth skies, EAC alpha. It decodes bit for bit as SwiftShader does (Chrome `--use-angle=swiftshader`, `WEBGL_compressed_texture_etc`), checked on Peaks and Dark Moon. Peaks: 46.0 dB against the original.
- **On the cluster:** an `etc2rgba` asset (cluster-render 0.5.8 or later; the car has 0.6.0) drawn by an effect layer that samples it (shaders.js `TEXPIC`: the theme position as a shift, the start animation's fade, BMW's strip cut as a see-through rect). The asset is dropped after its layer.
- **Older renderer:** if cluster-render refuses the format or the texture, the app decodes the picture itself (`pictures.rgbaOf`, Node 8 has no BigInt, so etc2.js does without) and sends it as an image layer, as before, for the rest of the run. The bench imitates that with `BENCH_NO_ETC2=1`.
- **Watermark:** the pixel mark does not survive the compression; a compressed picture keeps only its `author` and `copyright` fields (the watermark tool leaves its blocks alone).
- **Since 0.40.0 every photo theme:** Dark Moon, Mist, Underpass, Map Mist and Sunrise's hills too (each theme now 2.3-3.1 MiB instead of 6-12.4), so every change between themes can hold the old one. Their bottoms fade to black from row 560 to 716 (`--fade 560,716,0.95`), so the photo meets BMW's black strip and the small window left open over its gear letter without an edge. Sunrise's hills got two see-through rows on top (ETC2 is 4x4 blocks), their widget starts at 428. The themes' installers in cluster-design run the tool with the same fade.
- **Not yet:** `etc2rgb` (0.5 byte a pixel, opaque) is not checked on an iDrive 7 cluster upstream.

## Dark Moon's photos: Mist and Underpass

Since 0.51.0 Mist and Underpass are photos of Dark Moon (Customise: Photo, `darkMoonPhoto`), each in its own palette (the layout's `themeBy`). Their pictures were made by `cluster-design/mist` and `cluster-design/underpass` (`cluster-design/photo/photo_theme.js`): soft scrims behind the readouts so they read on it, and black wherever BMW's gear box lands. `cluster-design/dmphotos/build.html` makes the merged layout from Dark Moon's: the speed and the selector letter in four fonts (`darkMoonFont`, as Ember's), the bottom middle the clock or the M badge (`darkMoonMid`), and the speed limit, the next limit and no overtaking right of the speed, as Ember shows them.

## Removed themes

A car set to a removed theme shows the nearest one left (shared/hud.js `RENAMED`): Sunrise shows Dark Moon; Map, Map Underpass and Map Mist (removed in 0.50.4) show Dark Moon with the Mist or Underpass photo; Mist and Underpass (0.51.0) show Dark Moon with their photo; Vintage Amber, Vintage Green and Vintage Cyan show Vintage, Apex Sport shows Apex (0.50.4: one theme each, the colour or style a Customise pick). The engine features only they used stay in `shared/hud.js`: `"ownStrip"`, `"fixed"`, `"withMap"`.

## Home-screen widget (left out in 0.71.0)

Zeiger had a home-screen widget (engine temperatures and boost, the weather in Mist's or Sunrise's look, or the cluster's theme; 0.25.0-0.70.0). It did not work well enough, so 0.71.0 leaves it out: no `startWidget` in app.json, no widget settings, `widget.js` and its two background pictures removed. They are in git up to 0.70.0 (commit 0b3cde1) for when it comes back.

## Load speed (0.68.0, 0.72.0)

cluster-render keeps nothing between theme loads, so a theme loads as fast as its pictures go through the upload budget (2000-5500 KB/s on the car). The big still pictures therefore go ETC2-compressed: `etc2rgba` (1 byte a pixel, a quarter of RGBA) or, for an opaque one, `etc2rgb` (half a byte). Measured on the bench at 3500 KB/s:

| Theme | Before | 0.72.0 |
|---|---|---|
| Concours | 6.5 MB, 2.1 s | 2.3 MB, 0.9 s |
| Apex | 4.7 MB, 1.6 s | 2.5-2.8 MB, 0.9 s |
| Vintage | 3.3 MB, 1.1 s | 1.9 MB, 0.7 s |
| Horizon (0.68.0) | 5.9 MB, 1.9 s | 1.8 MB, 0.7 s |
| Dark Moon, Ember, Mist, Underpass | 1.7-1.9 MB | 0.7 MB less each |

- **Concours:** its dials, cover and glass plain `etc2rgba`, the dash `etc2rgb` (`cluster-design/concours/deploy.js`). The exact patches of 0.52.0 stay off (they came up torn in the car); plain ETC2 is what the dash and Horizon's rings have shown right since.
- **Apex and Vintage:** their big face pieces (Apex's seven and its glow, Vintage's rev band face, middle and right dial) go ETC2 on a layer of their own instead of packed RGBA in a sheet; each had a z of its own, a sheet of its own already, so the layer count stays (`tools/etc2_layout.js`, run by `cluster-design/apex/merge.js` and `cluster-design/vintage2/merge.js`). The small pieces stay RGBA (ETC2 blurs their few sharp pixels for a few KB), so do the rev bands and bars, whose pixels the app lights one by one.
- **Photo backgrounds:** opaque, so `etc2rgb`: the same colour blocks without the alpha halves, the very same pixels (`tools/etc2_drop_alpha.js`; the photo themes' installers now make `etc2rgb` straight away).
- **Customise:** a compressed picture the new look shows again keeps its asset on the cluster; only what changed is sent (shared/hud.js `assetAdopt`). Horizon's background black to bordeaux: 0.3 MB instead of 1.8; Concours's face: 1.0 MB (the new dial and the needles) instead of 2.3.
- **A size not in whole 4x4 blocks** gets see-through rows on top and columns on the right, its widget moved up and widened to match (`tools/etc2_picture.js`).
- **The watermark:** ETC2 is lossy, so a compressed picture keeps its author fields but not the mark in its pixels (as the photos since 0.38.0).
- **What is left:** the live readouts. Apex's rev band sheets (430x210 RGBA) are sent whole on a change of revs, and every theme's needles go again with a Customise change.

## Changing themes: the curtain (0.30.0)

A new theme's layers are made after the old one's are gone (cluster-render's 16 MiB of pixel memory), and its big pictures take a moment through the upload budget. In between, BMW's own cluster showed, and the change looked like a glitch. Now a black fill over the whole panel goes up when the theme changes, on a fourth connection no layout uses (an effect layer: no pixel memory), and fades out in 0.35 s once cluster-render says every layer of the new theme is shown (4 s at most). To BMW's own cluster it fades out at once. The log says how long it stood (`curtain: ...`).

**Since 0.37.0** (and 0.38.0: Peaks compressed, 2.3 MiB, so it is held too):
- **The old theme is held** while the new one is made, when both fit in cluster-render's pixel memory together (96 % of the 16 MiB) and its layer limits (64 a connection, 96 in all since cluster-render 0.4.2): the new theme's layers are made 200 z above the old ones, the old go once every new layer is shown (5 s at most), and the new ones go back to their own z (shared/hud.js `HOLD_*`, `_canHold`, `_holdEnd`). No black at all, e.g. Apex and Sunrise. The photo themes (Peaks 11.5 MiB, Dark Moon 12.4 MiB) don't fit with another theme, so they still change under the curtain. If cluster-render refuses a layer while holding, the old theme goes, the curtain comes up and the curtain is used for the rest of the drive. The log says `holding ...` and `hold over: ...`.
- **The curtain has a loading line** in its middle (240 x 3 px) that fills as the new theme's layers show (shaders.js `CURTAIN`), so the wait reads as loading and not as a fault. On the car the wait is mostly the new pictures going through cluster-render's upload budget (2000-5500 KB/s).
- **The same theme made again** (a Customise pick, a setting) keeps its layers: a sheet whose box stays the same gets only the rectangle that changed (`_createSheet`), every sheet takes in the box of the widgets toggled off now so its box is the same whichever pick is on (`_steadySheets`), and an own still picture, fill or band flash that is the same stays (`_keepableOwn`). Before, the changed layers were dropped and made again, and BMW's own cluster showed through for a moment. Where a layer still has to go, the curtain covers it.

## Fail-safe

Every layer of the theme plays a cluster-render animation: it holds its scale for 1.2 s and then shrinks to nothing. The engine (shared/hud.js `_failsafe`) starts it over every 200 ms, with the same animation number, so the service replaces it. If Zeiger hangs, the renewals stop and cluster-render takes the theme away on its own clock, so BMW's own cluster shows.

While the car moves, if the speed signal is over a second old, the theme hides at once and comes back half a second after the speed returns. Only the speed is checked, because a hybrid's rpm stays at 0, unchanged, while it drives on electricity. The log notes the longest gap between renewals once a minute when it is over 400 ms.

The bench shows both (bench/README.md): the hang button (`POST /hang`) and `stall: ["speed"]` in manual signals.

## Start animation

`shared/hud.js` plays a theme's start animation ("intro") once per run of the app: when the car starts, or when the theme is first picked. The animations are written to `hud/intros/<layout>.json` by `cluster-design/intro/make_intros.js`, which also describes each theme's scenario.

- **Not while moving:** it doesn't play while the car moves faster than 3 km/h, and it ends at once when the car moves off. The bench's demo drive plays it anyway.
- **Timing:** it holds its first frame until cluster-render says every layer of the theme is shown on the display (its `layer` events), then starts 0.3 s later (the photo themes too, since 0.25.1): big pictures take seconds through the renderer's upload budget, and at power-on BMW holds the display a while first. If some layers aren't shown 15 s after the layout was made, it plays anyway; if none are, it's dropped. The log says how long it waited (`start animation: ...`).
- **Values:** keyframes for rpm, speed, fuel, oil, coolant, boost, braking or ECON, straight between keys. `live` is the car's own value; `shift` and `shift-250` are relative to the shift point.
- **Texts:** a text per step, for typed-out lines and counters. `test` shows the widget's self-test string.
- **Self-test:** for a stretch it can be on too (`"test"` ms).
- **Layers:** a layer's opacity can follow a curve (`fade`), and the renderer can slide a layer into place (`move`).
- **Apex Sport (0.30.0):** the same rev band sweep as Apex. It used to step through the shift flash's stages, and on the car that flashed too hard.
- **Dark Moon, Mist, Underpass:** since 0.25.1 only a soft fade up out of black: the picture over 1.4 s, eased in and out, the readouts 0.3 s after it. The picture no longer slides in (on the car the slide looked like shaking).
- **Black underlay:** the photo themes get a black underlay (an effect layer, no pixel memory), so a fading picture never shows BMW's own cluster through it. An intro's `"underlay"` can be a rect, for a theme that leaves BMW's own strip showing.
- **Warnings:** no warning flashes during the animation, as its values are made up.
- **Cluster-render features:** the opacity and moves use cluster-render layer opacity and animations. Seen on the bench, not yet on a car. Where the car ignores them, the values and texts still play.
- **The setting:** **Start animation** turns it off, and with it the 2.5 s self-test of themes without an animation.

## The page

`page.js`, Zeiger's own page on the centre screen (since 0.24.0, written new; the design is `cluster-design/app_ui/mock.html` next to this repo). Two tabs in the header (since 0.26.0 without the kit's **All settings** list: everything is on the page):

- **Themes:** a gallery. The theme looked at is big in the middle, with its neighbours beside it, and under it the groups (0.44.0: VINTAGE, SPORT, PHOTO, `THEME_GROUPS` in page.js; a theme in none goes to MORE): a chip each with a dot per theme, the one looked at lit. A tap on a group goes to the theme last looked at in it (else the one in use, else its first); going through the themes runs on from a group's end into the next. A tap left or right of the big card, a finger swiped sideways (the kit's `ctx.onSwipe`, a Zeiger addition) or the iDrive controller go through them; the arrows at the screen's edges only show the way. Since 0.30.0 those taps don't light up (the kit's quiet targets), and **a tap on the big card puts that theme on the cluster**: the card lights up in orange with ON THE CLUSTER for a moment. The big pictures of the last 4 themes looked at are kept, and the neighbours' are sent ahead, so swiping no longer waits for a 2 MB picture. **BMW's own cluster** is not a card but a switch in the bottom right corner: on, BMW's own cluster shows (for the drive mode being set, while the theme changes with it); off, the theme from before comes back. Looking changes nothing on the cluster: **Use this theme** (or **Use for COMFORT / SPORT / ECO PRO**) does. Under it, **Change with the drive mode**, and with it on, the theme of each drive mode: tap one to give it another theme. The car's drive mode now is marked NOW.
- **About (0.31.0):** the credits, and on the right the author's card: a photo (`hud/pictures/author_photo.json`, baked by `cluster-design/author/bake.html`) and the Instagram, @vucko.adv / instagram.com/vucko.adv.
- **Settings:** groups on the left, each with what it is set to now; the open group's rows on the right: a switch for on / off, segments for a choice of two or three (0.50.5), `- value +` for numbers and longer lists. The groups:
  - **Cluster:** start animation, today's weather, theme position (px to the right, 0 by default since 0.30.1; Vintage Green and Cyan carry their own -12 in the layout, `"shiftX"`, so at 0 every theme sits where it should). **Night colours** left in 0.31.1: every Zeiger theme's face is a picture (`"noNightDim"`), so it changed nothing.
  - **Cluster** (0.50.5) also holds leave BMW's bottom strip clear (the theme cut above it, not squeezed, since 0.32.0); the BMW's cluster group went.
  - **Lab** (0.50.5): demo data, leave BMW's gear letter open, hide BMW's black boxes, calibration, watch BMW's slots, look for cruise control. Hidden until About is tapped 10 times in a row (again to hide it; the setting `labOn`).
  - **Warnings:** oil and coolant temperature and boost; over its limit, the value flashes red on the cluster.
  - **Rev range:** engine (petrol or diesel), where the red and the yellow zones start, the shift point before the red, shift flash, cold-engine rev guard.

## Rev range: petrol, diesel, yellow and red (0.27.0)

- **Engine** (Settings, Rev range): **Petrol**, BMW's: the scale to 8000, yellow from 6000, red from 6500; **Diesel**: the scale to 6000, yellow from 4500, red from 5000. **Red zone from** and **Yellow zone from** set them by hand (Auto: the engine's; yellow Auto is 500 under the red). The red zone's start is also the "redline" everything else uses (the shift point is "Shift point" before it, the Engine widget, Apex Sport's flash).
- **The bars:** every rpm bar is drawn in the zones the settings say, whatever its picture has: a segment in another zone than its picture's is recoloured (shared/hud.js `_updateZone`; the yellow and red are the picture's own where it has them). Unlit yellow and red segments show dim (Vintage, Apex) or dark (VFD).
- **Diesel scales:** Vintage Green, Vintage Cyan, VFD, Apex and Apex Sport have a diesel version, `<theme>_diesel` (its scale 0-6, built with `build.html?d=1` in `cluster-design/vintage2`, `vfd`, `apex`), which the app shows in place of the theme with Engine: Diesel. Only the pictures that differ are in the app twice (`cluster-design/dedupe_diesel.js` points the rest at the petrol ones; run it after `watermark.js mark`). The photo themes have no rev scale and look the same for both.

## Cold engine: the zones move (0.27.0)

With **Cold-engine rev guard** on (the default), the rev bars of Vintage Green, Vintage Cyan, VFD, Apex and Apex Sport start their red zone lower while the oil is cold: at 3500 rpm (diesel 3000) with the oil at 30 °C or under, then straight up with the oil temperature (100 rpm steps) back to the red zone's setting at 80 °C. The yellow zone keeps its distance under it. In the zone the bar's segments are drawn red: dim while the rpm is under them, bright red once it reaches them; the bar's own red end keeps its colour. The shift point follows: "Shift point" under the zone's start (3200 rpm cold with the default 300), so the Engine widget's COLD · SHIFT BY and Apex Sport's flash say the same.

- **How:** a segments widget with `"zone": true` (the layouts' rpm bars; the builders in `cluster-design/vintage2`, `vfd` and `apex` set it). shared/hud.js `_updateZone` redraws the segments whose state changed, the picture's own pixels recoloured, so no theme needed new pictures. The zone's start is `ShiftScore.coldRed(oil)` (shared/shift_score.js).
- **VFD** does it its own way: the scale's red end (the red ticks and the red dashed line, from 7000) is not on the face but a bar of its own (`red_scale`, `"above": true`, measure `redFrom`) that starts at the zone's start, so the red end moves down while cold. The rpm band's columns in the zone light red as over 7000, and stay dark under the rpm (`"dim": 0`).
- **Not during** the start animation or the self-test (their values are made up).
  - **Units and time:** units (metric: km/h and °C are part of the drawing), clock, time zone, fuel tank size.
  - **Home-screen widget:** Weather, Mist (default), Weather, Sunrise, or The cluster's theme.
  - **About:** what Zeiger is (the same text as app.json `description`; it says Zeiger is in beta), demo data, the version and the credits. The header shows BETA (page.js `BETA`) while Zeiger is in beta.
- **Install text (0.44.0):** what the head unit shows when Zeiger is installed: "New in <version>: " and app.json `whatsNew`, then `description`. `whatsNew` is written new for every release (kit/tools/build.py).
- **Pictures:** the gallery's big card uses `hero` (1152x432) from `hud/previews/<layout>.json`, made from the bench captures in `docs/images` by `cluster-design/app_ui/make_hero.js`; the rest `big` and `small`. One big picture is kept in memory at a time.
- **Fonts:** Barlow Semi Condensed (SemiBold `zsb`, Medium `zsm`) and Michroma (`zmi`) in the kit's atlas format (`kit/runtime/fonts/`), baked by `cluster-design/app_ui/bake_fonts.html`.
- **Steppers:** a list of choices (the widget, units, clock, ...) goes round: past the last, the first again. Numbers (redline, limits, position) stop at their ends.
- **Calibration** (BMW's cluster group): Off, Grid or Map frame on the cluster, to measure what BMW hides on your car's cluster; Off puts the themes from before back.

## Black boxes

- **In the middle, with the engine running, on a car that is not a real M:** the cluster is coded to BMW's M layout (often done with BimmerCode on cars with the M Sport or M Performance package). Code it back to the car's own layout (M Sport or M Performance) and restart the head unit; the boxes go away (checked on a G20, November 2026).
- **Just left of the gear letter:** BMW draws it behind its gear display on every car, over any theme. It can't be seen on any of Zeiger's themes (black background there).
- **A small one at the right edge** (about x 1840-1900, y 230-270): seen on a G20 over the Sunrise theme's sky. Zeiger's themes are black or nearly black there.
- **BMW's own bottom strip showing** under a theme doesn't take them away on a G20.

### Sunrise (back in 0.29.0)

`sunrise_hills`. In 0.29.0-0.31.1 it ended above BMW's own bottom strip (`"ownStrip"`), so BMW showed its strip. Since 0.32.0 it covers the whole panel again, as the first Sunrise did (0.8.2, `cluster-design/sunrise/full_sunrise.js`): the hills and trees to the bottom edge, the range and coolant where they were. BMW's strip shows only with **Leave BMW's bottom strip clear** on. Its start animation is the soft fade over the whole panel (`cluster-design/intro/make_intros.js`).

### Leave BMW's bottom strip clear (0.32.0: cut, not squeezed)

With the switch on, BMW's own strip (from y 662) shows under the theme. Up to 0.31.1 every layer was squeezed to 662 / 720 of its height, so the whole theme moved up and got flatter. Since 0.32.0 the theme stays exactly as it is and is only cut at the strip (`STRIP_CUT` in shared/hud.js): every image layer's pixels in the strip are made see-through as they are sent (`_punch`), a fill over it gets the strip as its hole (`_cutLayout`), and a readout that sits mostly in the strip is left out. Turning it on or off rebuilds the layout.

### Leave BMW's gear letter open (0.39.0, on by default)

A car test showed that BMW draws its black gear box over a theme whenever anything covers its gear letter (P R N D) in its bottom strip, and that a layer's rectangle counts even where its pixels are see-through. Zeiger 0.29.0 had only made the pixels see-through (a hole in the fills, the pictures' pixels cut), which changed nothing on the user's car. Since 0.39.0 no layer's rectangle reaches over the letter (x 1380-1460, y 660 down; `GEAR_LETTER` in shared/hud.js):
- every widget over it is cut in pieces that go round it (`_gearCut`): above it, left and right of it; a fill keeps its colour and hole, a picture's piece shows its part (`crop`, a stretched one's scaled), a compressed one's pieces sample one texture (`u_src`);
- a sheet's box never reaches over it (`_plan`, `_steadySheets`), and the curtain between themes is three pieces;
- on the car BMW's strip shows in that small window, with its gear letter. **Confirmed on the user's G20 (Nov 16 2026): no black box.**

The cut adds a layer or two to the themes with a full-panel background, so the planner now aims at 16 layers a connection (`LAYER_BUDGET`; cluster-render takes 64 a connection since its 0.4.2). Turn it off in Settings, BMW's cluster, Leave BMW's gear letter open.

### When BMW's gear box shows (car test, Nov 15 2026)

On the user's G20 BMW draws its black gear box when a theme starts (the car started, or another theme picked) and takes it away at the first gear change (P to D, or N), on every theme: Sunrise, which leaves BMW's strip open, and themes that cover it alike. Once gone it stays gone until a theme starts again; settings changes don't bring it back. 0.29.0's **Leave BMW's gear letter open** made no difference, so 0.29.1 took it out again: on the other test car too the box most likely went with the gear change, not with the open strip.

### The gear box, and the slot watch (0.28.0, a test)

BMW's KOMBI draws its gear box (about x 1406-1597, y 342-419) over every theme. With one of the on-board computer's views picked (the song, the consumption, through the stalk's button) it moves the gear down into the bottom line and the box goes. The KOMBI shows the head unit's content in numbered slots (cluster-render's README, "Arbitration": 0x100 the map, 0x203 our panel, 0x103 / 0x105 the guidance box, 0x323 the HUD) and lays itself out round what they show. If such a view is the head unit's content in a slot of its own, cluster-render could hold that slot with an empty scene of ours, as it already does for the guidance box (its "guide hold", `guide_slots`): the KOMBI would lay itself out as for the view, the gear down and no box, with nothing of BMW's to see. If the view is the KOMBI's own drawing, no slot changes and that way is closed.

**Watch BMW's slots** (Settings, BMW's cluster) finds out: while it is on, the app asks cluster-render for its status every second and keeps the changes of the KOMBI's slot table (its `slot 0x...` lines, the last 40). The group then shows only its switch and the watch: on the left every slot now (`0x105 [2] 1000310 shown, 1000314 parked`: the slot, its status, each content in it, shown or parked), on the right the changes, newest first, each slot that changed with what it had before and after (since 0.29.1; 0.29.0 showed only the first four slots and the times). The changes are also in the app's log (`slot table: ...`).

The first car test (0.29.0) saw the table change for three seconds right about when the gear box went at the gear change, in a slot the page didn't show then. The test for 0.29.1: start a theme in P (the box shows), shift to D (it goes), and photograph the watch; the same with the parking brake or Auto Hold for the small box at the right edge. If the box is a content in a slot, an empty scene of ours can hold that slot from the start, as for the guidance box; if no slot changes, the KOMBI draws it itself and it can't be kept away from here.

## Cruise control: the probe (0.46.0, a test; 0.69.0 cruise only)

Can a theme show the cruise control? Only if the car offers it to apps. **Settings, Lab, "Look for cruise control"**
reads the head unit's SOME/IP catalog (`/etc/oap/someip/someip-interfaces.json`, the interfaces an app may ask for in
app.json "signals") and lists, on the page, every interface and field whose name says cruise control (cruise, tempomat,
FGR, ACC, DCC, limiter, set speed, speed control, distance control), then the driver-assistance interfaces by name. A
tap on the list shows the next page; the log and `data/probe.txt` have it all. Nothing is sent to the car, and nothing
on the cluster changes (probe.js). `ZEIGER_PROBE_CATALOG` names another catalog file, for the emulator.

**Live.** While the test is on, Zeiger reads the likely sources live and shows each one's state (waiting, connected,
error, or how many values and when) with its last value as key=value pairs and what changed before it:
`dass.HMIControlAD` (controlSpeedLock), `StatusDisplayXADAndSpeed` (statusDisplaySpeed, statusDisplayXAD) and
`StatusDriverAssistanceFunctions` (statusForesight), then every field of the last two, where the cruise control's
state and set speed should be. Each is optional: a car without them still installs Zeiger. The themes also log every
change of StatusDisplayXADAndSpeed as `cruise raw:` lines. To find the fields: turn it on, drive, and take the cruise
control through off, ready, set, faster, slower, cancel and resume, photographing the page after each step.

**The speed limit is done** (0.50.0): the front camera's traffic sign recognition (`de.bmw.dass.TrafficSignRecognition`)
gives it live, and the themes show it as `{{speedLimit}}`. The probe no longer looks for it (0.69.0).

## Boost

Boost (Apex's and Apex Sport's bar and readout, Vintage Green's and Cyan's TURBO bar) comes from two places:

- **The sport display's signal** (FES `displayBoostPressure`): used while it comes several times a second (two values under 600 ms apart, the last one under 600 ms old).
- **The engine unit** (read-only UDS 0x22, `config.dme.boost`): asked up to 4 times a second whenever the sport display's value doesn't come that often, and then its value wins.

The log says which source is used (`boost from ...`).

## How a theme is made

1. Draw the cluster at 1920x720 (Illustrator, export SVG).
2. A build page turns the drawing into a face picture, segment bars and fonts (`cluster-design/<theme>/build.html` next to this repo).
3. The layout (`hud/layouts/<name>.json`) places the live parts. Widget types are documented in `shared/hud.js`.

Building, the bench and the engine: [docs/DEVELOPING.md](../../docs/DEVELOPING.md).
