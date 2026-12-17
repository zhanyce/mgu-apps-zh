'use strict';
/**
 * The drawing engine, shared by every app in this repository that draws through cluster-render
 * (robertnisipeanu/idrive-apps, native/cluster-render): it connects, builds the active layout's layers in
 * the active theme (one effect layer per shader widget, the image widgets packed into sheets, below), and
 * keeps live widgets updated from the kit's car.js.
 * Started by an app's main.js with the kit's ctx (settings, signals, log, spec, dataDir).
 * It lives in the repo's shared/ folder; app.json "shared" ships it with each app.
 *
 * Which display: app.json config.target, "hud" (800x480, the windshield HUD; the default) or
 * "panel" (1920x720, the whole instrument cluster, drawn over BMW's own gauges).
 * config.statusName names it on the status row ("HUD", "Cluster").
 * Which layout: with the "byMode" setting on and the car's drive mode known (FES
 * statusFESVehicleDynamicSwitchHMI), the "inComfort" / "inSport" / "inEco" setting; otherwise "hudLayout".
 * The layout name "off" draws nothing, so BMW's own HUD or cluster shows.
 * The colour theme is the layout's own "theme" when it has one (the cluster themes), else the "hudTheme"
 * setting (auto = Night after sunset).
 *
 * Effect shaders: cluster-render's v_uv has (0,0) at the TOP-left (PROTOCOL.md; confirmed on the car,
 * Nov 4 2026, when a box's header strip drew at the bottom). The bench draws the same way.
 *
 * Layer packing (Nov 5 2026): cluster-render draws at most 8 layers per client connection (its
 * CompositorLimits.per_client; 32 across all clients; a 9th is refused with "too many layers"), which the car
 * photos showed as a theme's shaders plus the first few text widgets. So the image widgets (text, scale, stripe, badge, gridlabels, icon, swatchimg) are
 * packed into SHEETS, one image layer per sheet, instead of one layer each. Widgets are grouped by
 * (class, z) and placed in file order: a widget goes into the first sheet of its group opened after every
 * earlier layer or widget its rect intersects (so an image widget never clobbers one it overlaps, and
 * file order still decides what is on top) AND whose union box with it stays within the sheet size limit,
 * else a new sheet is opened. A sheet's rect is the union box of its members (iw/ih that size). On create
 * every member is painted into a local buffer and the sheet is sent whole once (a 1920x720 RGBA whole write
 * is 5,529,600 bytes, under the 5,529,664 message limit; the client keeps its own whole copy); after that
 * every member update is a dirty rect of the sheet, translated by the sheet's offset (_blit; gridlabels
 * keeps its small-rects path). Effect widgets are one layer each, as before. An image widget with
 * "own": true gets its own layer as before (the calibration probes use it to count how many layers the car
 * draws).
 * Sheet size vs layer count: a rebuild re-sends every sheet whole, through the car's upload budget (floor
 * 2000 KB/s, ceiling 5500, the HUD gets at most half), so sheets are kept small: the limit starts at a
 * quarter of the target area (345,600 px on the panel, 96,000 on the HUD). If that needs more than
 * LAYER_BUDGET (16 since 0.39.0; 8 before) layers in all (effects + own + sheets), the limit is doubled and the layout re-planned,
 * up to unlimited; if even unlimited needs more than 8, a warning says so and the layout is drawn anyway.
 * The rebuild log line names the layout, widget and layer counts, the limit used and the bytes of the
 * whole-sheet writes; the status row names the layer count, not the widget count; and two seconds after a
 * rebuild cluster-render's own status text is asked for and logged.
 *
 * Widget types (hud/layouts/*.json, or <data>/layouts/ overrides, see layouts.js):
 *   text      image layer; template tokens below, a font from hud/fonts, colour role
 *   scale     image layer; the shift bar's rpm numbers (0 .. bar max / 1000), evenly spread
 *   stripe    image layer; the M tricolour stripe
 *   shiftbar  effect layer; shaders.js shiftbar, lit by rpm, zones from the redline
 *   arc       effect layer; shaders.js arc, lit by a signal between min and max
 *   revbar    effect layer; shaders.js revbar, the G20-style slanted rev bar (Redline layout):
 *             "barH" bar height, "top" room for the marks above it, "slant" px, "over" rpm past the
 *             redline's thousand the scale runs to (1000: a 7000 redline gives 0..8)
 *   lights    effect layer; shaders.js lights, shift lights filling from "from" rpm (3000) up to the shift point
 *   badge     image layer; a rounded tag with text: "tone" verdict (the last shift's grade colour) or cold
 *   fill      effect layer; a solid colour (role "color", default "bg") over the whole widget, with an
 *             optional see-through "hole": [x, y, w, h] in target px, cut only while the bool setting
 *             "holeWhen" is on (true: always; the cluster's map window), shrunk by "holeInset" px on every side (6) with
 *             "holeRadius" px corners (28), so BMW's own cluster doesn't peek out at the window's corners.
 *             Opaque fill hides BMW's gauges under it.
 *   box       effect layer; a framed box: "fill" and "line" roles, "border" px, "radius" px, and a
 *             header strip "head" px tall in role "headColor" (its label is a text widget on top)
 *   mdash     effect layer; the M theme's whole backdrop (shaders.js mdash): "card" [x, yBottom, rBottom, rTop] (the
 *             left card, traced off the M8 photo: outer edge x, bottom y, the big round at the bottom outer corner, the
 *             rounding where the top curve meets the outer edge; the right card is its mirror), "cardTop" [a, b, c] (the
 *             card's top edge, y = a x^2 + b x + c), "cardCutR" [cx, cy, r] (the right card's lower outer corner cut on
 *             that circle, in the mirrored left frame), "cardFill" 0..1 (grey level, 0 = black: outline only), "blade" { xm, ym,
 *             kTop, kBot, round } (the left rev blade's outer edge, as mtach; the card ends "bladeGap" px before it),
 *             "line" [x0, y, x1, cap], "tyres" [cx, cy, scale] (the tyre block's car glyph and dividers; the eight
 *             readouts are text widgets with {{tyreP:FL}} .. {{tyreT:RR}} and {{u:pressure}}), "gaugeL" / "gaugeR" { cx, cy, r, (a dial as the M8's: a thin glass bracket whose outer edge is the circle cx, cy, r, lit from the bottom up to the value, drawn over the card; the right one is the left one's mirror)
 *             signal, min, max }, "mark" [x, y, scale], "segbars" [{ x, y, w, h, max, signal } x up to 4] (the
 *             setup level bars, "segSlant" px; the segment at round(signal) is red). Positions in target px.
 *   mtach     effect layer; the M rev bar: "side" left|right, "max" rpm, and in target px for the LEFT bar
 *             "y0" (0 rpm), "y8" (max), "ym" (the bend), "xm" (outer edge x at the bend; the right bar gives
 *             its own, mirrored), "kTop" / "kBot" (x per y px above / below the bend), "round", "wBot" / "wTop" / "wBend"
 *   sdash     effect layer; the whole Sport theme (shaders.js sdash): "geo" [yTop, yBend, yBottom, xBend] and
 *             "k" [above, below, round] for the left bracket's outer line (the right one is mirrored), "band"
 *             width, "inner" (the inner line's distance from the outer one), "scale" [y of 0, y of the top mark],
 *             "ticks" [speed, rpm], "rpmMax" (speed follows SPEED_SCALE), "fuelSeg" / "oilSeg" [fullX, fullY,
 *             emptyX, emptyY], "strip" [left end x, y, h, slant], "topEnd" x; the middle is black, and the map
 *             window is cut see-through while "holeWhen" is on ("hole", "holeInset", "holeRadius" as fill)
 *   segbar    effect layer; "max" segments, the first round(signal) lit (e.g. "setupLevel:engine"), "slant" px
 *   icon      image layer; a line icon from icons.js ("icon": gauge, shock, wheel, cog, stack, therm, oilcan, fuel)
 *   arc also takes "start" and "sweep" in degrees (clockwise from 12 o'clock; negative = anticlockwise)
 *   grid      calibration: effect layer of lines every "step" px (brighter every "major" steps)
 *   gridlabels  calibration: image layer, "x/y" at every "step" px (only the labels are uploaded)
 *   swatch    calibration: effect layer (calibration.js SWATCH), "steps" (11) grey steps 0..1 over the top
 *             half, four dark test colours over the bottom half
 *   swatchimg calibration: image layer, the identical picture painted into pixels (calibration.js
 *             swatchImage), so a photo of the two strips shows how the effect and image paths differ
 *   atext     effect layer (shaders.js atext): text drawn by the GPU from a glyph atlas, the probe for the path
 *             that needs no pixel writes. The font's glyphs go up once per connection as an R8 asset (one byte a
 *             pixel, not a layer, shared by every atext widget on that font); the widget is "cells" equal cells
 *             across its width ("w" / cells wide each; the glyphs keep their shape when w = cells x the font's
 *             widest advance and h = its cell height, logged at creation), and a new value is one uniform
 *             message of glyph codes. "text" tokens as text, "font", "color" role, "align" left | right | center.
 *             Up to 32 cells; only the characters the font has.
 *   dial      effect layer (shaders.js dial): a classic round gauge, the Roadster's: "measure" speed | rpm | signal ("signal",
 *             "max", "ticks"); speed reads 0..160 mph / 0..240 km/h (DIAL_SPEED, labels {{dial:speed:<i>}}), rpm 0.."max"
 *             (8000) with the red band from the redline (_redMarks) and the ring in the shift red at the shift point;
 *             "start" / "sweep" degrees (225 / 270), "minor" ticks per step (4), "ringW" px (14), roles "ring" (line)
 *             fading to "ring2" (dim), "tick" (fg), "needle" (hot), "face" (bg). The numbers are text widgets.
 *   meter     effect layer (shaders.js meter): a segmented bar, "signal" between "min" and "max" (raw units: km/h, C,
 *             bar, rpm), "segments" (20), "gap" px (4), "vertical": true fills upward; "colors" [3 roles] lit below
 *             "at"[0] / up to "at"[1] / past it (fractions of the bar), "trackColor" (track); "peak": ms (true = 3 s)
 *             holds the highest segment lit in "peakColor" (fg). arc takes "peak" too: a dot on the stroke.
 *   gmeter    effect layer (shaders.js gmeter): a G-meter: a bezel, rings every 0.25 g (0.5 g past 1.2 g) out to the
 *             setting "gRange" (1.2 g; the layout's "max" only when the setting is missing), the grip envelope (the
 *             furthest g this drive in 48 directions, role "envColor", fg), a trail of the last "gTrail" seconds (2;
 *             0 = none) and the dot: role "dot" (fg) under 0.5 g, amber to 0.8 g, the shift red past it; roles "line"
 *             (dim), "lineAlpha" 0-255 (150; 255 on the HUD, where see-through is faint). The dot moves the way the
 *             car accelerates (into the turn, up when speeding up), as cauliflowermossgrape's G-Force draws it; the
 *             settings "gFlipLat" (the car's left / right the other way round) / "gFlipLong" (brake on top) swap the
 *             drawing, a layout's "flipX" / "flipY" swap again. g is averaged over 150 ms and a sample over 3 g is
 *             dropped (also for the tokens). The envelope and the bests (tokens, the page's G-meter tab) last until
 *             resetG(), the app's restart or the switch between demo and car data.
 *   revarc    effect layer (shaders.js revarc): a segmented rev arc, the Rally theme's: centre "center" [x, y] (layer px, may
 *             sit below the layer), outer radius "r", "band" px (40), "start" / "sweep" degrees clockwise from 12 o'clock,
 *             "segments" (30); colours, flash and scale as the shiftbar.
 *   tiles     effect layer (shaders.js tiles): the Dyno theme's readout tiles in ONE layer: the background (role "color",
 *             bg) and up to 14 rounded tiles "tiles": [{ id, x, y, w, h (target px), slot, bar (false: none), toggle }],
 *             each with a thin "accent" strip on top and a bar along the bottom for its slot's sensor (TILE_BAR; zoned
 *             ones run "colors" [bar1, bar2, hot] split at "at" [0.6, 0.85], the rest all bar1). A tile turns role
 *             "warn" while its oil / coolant / boost reading is over the warning limit (put "warnFlash": false on
 *             its texts). Roles "fill" (panel), "line", "trackColor" (track); "radius" (8), "border" (1.5), "strip"
 *             (3), "barH" (6) px. The labels and values are text widgets on top.
 *   picture   image layer of its own: a picture from hud/pictures (pictures.js) as it is, "picture" its name; the
 *             widget's w / h must be the picture's. A theme drawn in a design tool is a picture (the face) under the
 *             live widgets (added for the Speed Meter theme)
 *   needle    image layer of its own: a needle picture (drawn pointing straight up) turned about "pivot" [x, y] (layer
 *             px from its top-left; else the picture's own px, py) by "measure" (speed in km/h, rpm, fuel 0..1, oil,
 *             coolant, or any _raw() name) through "table": [[value, degrees clockwise from 12 o'clock], ...] in
 *             rising value order (straight between points, held at the ends; no data: the first point). "slide": true
 *             (Zeiger 0.79.0, Corsa's bars): the table's second numbers are px right of "x" and the layer moves there
 *             instead of turning (a pointer on a straight scale). "glide": ms
 *             has the renderer play each turn over that long (cluster-render animations; Concours, Zeiger 0.50.3: 50, a
 *             tick, so the needle moves on between ticks instead of in steps). "lag": ms of its filter (120); an rpm
 *             needle reads the rpm unfiltered (not the tach's 120 ms one), so "lag" is all it trails by. "spring":
 *             { "f": Hz, "z": damping } in place of the filter: a mechanical needle pulled to the value (z under 1 swings
 *             a little past and settles), turned 30 times a second (Concours, Zeiger 0.50.3; 60 until 0.50.8)
 *   segments  image layer of its own: a bar of segments that light one by one. "picture" is the bar with every
 *             segment lit (the widget's size); "segs" [[x, y, w, h], ...] each segment's box in it (widget px),
 *             first to light first; "steps" [v, ...] the value each segment lights at (segment i is lit while the
 *             value >= steps[i]); "measure" as a needle's (rpm, speed km/h, fuel 0..1, oil, coolant, any _raw()
 *             name). Unlit segments are see-through, so the face under it shows them dark. Only the segments that
 *             changed are sent (added for the Vintage theme). "one": true (Zeiger addition, VFD's
 *             coolant block and low-fuel pump) lights only the last segment reached, a marker riding along the scale.
 *             "zone": true (Zeiger addition, 0.27.0; rpm bars): the rev range's colours. Each segment is drawn in the
 *             colour of the zone its step is in: normal, yellow from the "yellowLine", red from the "redline" (both
 *             from the settings: engine, redFrom, yellowFrom; BMW's petrol 6000 / 6500, diesel 4500 / 5000), both
 *             lower while the cold guard holds (ShiftScore.zones: the red from 3500 petrol / 3000 diesel with the oil
 *             at 30 °C, back at 80 °C). The colours are the picture's own (its first normal, yellow / orange and red
 *             segments: red over 2.2x green and blue, yellow-orange red and green over 1.6x blue), else amber
 *             [255, 196, 40] and red [255, 64, 48]; a segment of another zone than drawn is recoloured, as bright as
 *             it was. Unlit yellow and red segments show in their colour at "dim" (0.3) opacity over the face; 0
 *             leaves them dark.
 *             "zoneSteps": [yellowAt, redAt] (Zeiger 0.30.0, Apex): the zone each segment is drawn in comes from its step,
 *             not its colour; "zoneColors": [normal, yellow, red], each an [r, g, b], a theme colour's name ("rev.to",
 *             "bar.low", "fg": a path in hud_themes.js, Zeiger 0.90.11) or null (the picture's own): a lit
 *             segment in a zone with a colour given is always drawn in it (Apex's orange 6000-6500 as the yellow zone's
 *             amber); "zoneTrack": [r, g, b], an unlit normal segment over a face drawn in a zone colour, and every
 *             unlit yellow or red one in its colour at "zoneDark" (0.25), opaque, so the face's own dark orange and red
 *             never show where the zones moved (the cold-engine guard); "zoneTrackShade": true (0.54.0) shades that
 *             colour as the lit picture is shaded there (Apex's glass). "zoneFaint": true (Zeiger 0.33.0, Peaks' hairline):
 *             every unlit yellow and red segment in its zone's colour at "dim" opacity, ahead of the rpm, always; a list
 *             ([1]: Vintage, 0.50.4) only those zones (its face has no yellow ghost dots: an unlit segment of the
 *             picture's own yellow showed the face's cyan, the cold engine's lower yellow a lone yellow strip before it).
 *             "above": true with measure "redFrom" (Zeiger addition, 0.27.0, VFD's red scale end): lit from where the
 *             red zone starts now (segment i lit while steps[i] >= it).
 *             Measures "econEco" / "econLoad" (Zeiger addition, Vintage's ECON bar): (0.82.0) the fuel used now against
 *             the trip computer's average as 0..1 each side, the green half filling left below the average (coasting
 *             fills it), the red half right above it (ECON_FULL times the average fills it); without the car's fuel rate,
 *             the engine's torque against its learned peak about ECON_MID; 0 while standing still
 * Any widget: "modes": ["sport", "comfort", "eco"] (Zeiger 0.66, Horizon) shows only in those drive modes (none known
 *   yet, or the demo: comfort); its layer is shown and hidden as the mode changes, no rebuild. Give a text or picture
 *   with "modes" "own": true, so it is not packed with others. A ringtint's "alphaBy": { mode: alpha } its strength
 *   per drive mode.
 *   glowbg    effect layer (shaders.js glowbg; Zeiger 0.68, Horizon's bordeaux): a dark background with a soft glow from
 *             both side edges, drawn by the cluster (no picture to upload). "glow": { base [r,g,b], stops: five [r,g,b,a]
 *             at 0 / 0.25 / 0.55 / 0.8 / 1 of "r" (1050) px from each edge's middle, "squash" (0.85) the glow's height,
 *             "shade" [from (0.55 of the height), black at the bottom (0.7)], "panel" ([1920, 720]) }. Cut round BMW's gear
 *             letter as a fill.
 *   ringtint  effect layer (shaders.js ringtint; Zeiger 0.66, Horizon): a rev counter's band as shift lights: the ring
 *             between "r0" and "r1" px from the layer's middle in yellow while the rpm is in the yellow zone, red in the
 *             red one (the zones as _zones: lower while the oil is cold), nothing under them; "alpha" (0.85) how much
 *             of the colour. Lies between the band's picture and its numbers'. In steps: yellow from the yellow zone,
 *             orange halfway to the red, red from the red, and flashing red 5 times a second from "flashOver" (250) rpm
 *             past the red zone's start. "mode": "glow": a red halo instead (r0 under the band, fading out to r1),
 *             its strength growing with the rpm from half the yellow zone's start to the red's.
 *   bandflash effect layer (shaders.js bandflash; Zeiger addition, Apex Sport): Apex's rev band (its blocks, the shape of
 *             its pictures) flashing in one colour toward the shift point: "stages" [[rpm from the shift point, colour
 *             role], ...] in rising order ([[-500, 'fg'], [-250, 'accent'], [0, 'hot']]: white, yellow, red), the last
 *             one the rpm has reached flashes "hz" (5) times a second; the shift point is the gear-shift one (redline
 *             less "shiftBefore", lower while the engine is cold). Geometry in the layout's px: "geo" [x0, block pitch,
 *             blocks, gap], "top" [level top y, end top y, x where the level starts, bend], "bandH". Usually with
 *             "toggle": "shiftFlash".
 * Text widgets: "zeros": n pads a whole-number value with leading zeros to n digits ("000" km/h; fork addition).
 * Picture "stretch": true (Zeiger addition): the picture's own image (any size) drawn over the widget's whole rect by
 *   the GPU, e.g. a 64x8 gradient as a 640x720 shade, for the memory of its 64x8; an own layer, never packed.
 * Any widget: "toggle" may be a list, on while every one is (Zeiger addition).
 * Any widget: "fixed": true stays where the panel has it when "Theme position" moves the rest (Zeiger addition: the
 *   black band over BMW's bottom strip). Layout: "ownStrip": true when it ends above BMW's own bottom strip itself
 *   (nothing below y 646 but a black band to 662, to 658 at x 1196-1424; Zeiger's Sunrise): BMW shows its strip and
 *   leaves out its black boxes, as Cluster Layouts (eroobeeroo) found on cars; "Leave BMW's bottom strip clear"
 *   doesn't squeeze it.
 * Start animation (Zeiger addition): a layout's "intro", else hud/intros/<layout name>.json, played when the layout
 *   is first shown (as "selfTest", which it replaces) with the setting "startAnim" on, unless the car moves (over
 *   INTRO_STILL_KMH; it also ends at once when the car moves off; the demo drive plays it anyway). It holds its first
 *   frame until cluster-render says every layer of the layout is shown (INTRO_WAIT_MS at most), then starts
 *   INTRO_LEAD_MS later ("lead": ms instead); t below is ms from then.
 *   { "ms": its length, "test": ms of the self-test (texts show their "test" string, segments are all lit, but those
 *     below), "values": { measure: [[t, v], ...] } (rpm, speed, fuel, oil, coolant, boost, brakeG, econEco, ... straight
 *     between the keys; "live": the car's own; "shift", "shift-250": the shift point, or that far from it),
 *     "texts": { widget id: [[t, "text"], ...] } (each from its t on; "test", "live"), "fade": { widget id or "*":
 *     [[t, opacity 0..1], ...] } (an image layer's opacity: "*" times the lowest curve of the widgets on it; effect
 *     layers keep theirs), "move": { widget id: { "from": [dx, dy], "at": t, "ms": length } } (the renderer slides
 *     that widget's layer from dx, dy to its place), "underlay": true or [x, y, w, h] (a black fill under everything,
 *     the rest one z up, so a fading or moving backdrop never shows BMW's own cluster) }
 *   Opacity and moves are cluster-render layer opacity and animations: seen on the bench, not yet on a car.
 * Any image widget: "own": true gives it its own image layer instead of a place in a packed sheet (above).
 *   Pictures and segments get their own layer anyway, unless "own": false (fork addition): then they pack like
 *   text, so a face cut into its drawn pieces costs a few small sheets instead of a 1920x720 layer (11 MiB).
 * Any widget: "conn": 0..3 puts its layer (or its sheet) on that connection to cluster-render. The 8-layer limit
 *   is per connection, so a second socket from the same app gets another 8 (DukeAPenguin saw 28 layers over four
 *   sockets on his car, Nov 5 2026; the calibration grids probe it here: L5..L16 on connections 2..4). 0 (the
 *   default) is the app's own connection; a layout never asks for more than it needs, each extra one is opened
 *   on first use and named <app id>_<n>. Sheets never span connections.
 * Pixel memory: cluster-render has 16 MiB for every app's images together and counts each image twice
 *   (Compositor::add_image; a layer past it is refused with "the service's pixel memory is full"), so every
 *   image layer costs w*h*8 bytes. The rebuild log and the status row say what a layout costs. The same 16 MiB
 *   holds waze-on-cluster's map (a 1088x480 video: about 3.2 MiB) while it runs, and the link to the cluster
 *   (2-5.5 MB/s for every app) carries that video too, so a layout that shows next to it keeps well under 12 MiB.
 * A rebuild keeps a sheet the new layout has again at the same place, size, connection and z (the only layer of
 *   its z group in both) when the client's copy of its pixels is the same: it stays on the cluster and isn't sent
 *   again (Zeiger 0.18.1: Vintage's switch to its map version keeps the face pieces both have). A layer refused for
 *   room (pixel memory, layer count) has the layout made again REFUSED_RETRY_MS later, up to REFUSED_RETRIES times.
 *   Only the shown layout's pictures stay decoded (pictures.js keepOnly).
 * Text and badge updates send only the one rectangle around the pixels that changed since the last paint
 *   (changes() below, after PenguinDukeYDAuto/idrive7-EVAHUD's eva_canvas.js, MIT): a 3-digit readout
 *   that goes 123 -> 124 sends its last digit, not the widget.
 *   boxes     effect layer; the GT3 dash's frame in ONE layer (shaders.js boxes; the car draws only a few effect
 *             layers): the background (role "color", default "bg") with the optional map "hole" as fill, and up to
 *             12 framed boxes "boxes": [{ id, x, y, w, h (target px), head (header strip px), border (2), radius
 *             (0), headColor "accent" (else the "head" role), toggle }]. Roles "fill" (panel), "line", "head",
 *             "accent" for all of them; the labels are text widgets on top. Sent as array uniforms (vec4 x 12).
 * Any widget: "toggle": "<bool setting>" hides it when that setting is off, "!<setting>" when it is on,
 * "<choice setting>=<value>" shows it only while that choice is picked (also with "!");
 * "mapUp" (toggle or holeWhen) is not a saved setting: on while the Waze map shows inside the theme (waze.js; the
 * "mapInTheme" setting); the map is a content z 0 layer, so a frame meant to sit over it is content z 1 or more.
 * "themes": [...] shows it only in those themes. Text "color2": a second role, the colour at the bottom
 * of the box (a top-to-bottom gradient, the chrome look). Text: "hotWhen": "now" turns it the shift red
 * at the shift point; "coldWhen": "cold" turns it blue while the cold guard lowers the shift point.
 * scale: "over" as revbar; "redFrom": true draws the numbers from the redline on in red.
 * lights: "count" (12), "from" rpm (3000) where the first light comes on, "tail" (0): the last "tail" lights are blue
 *   (the GT3 look); "round": true for dots;
 * "off" the alpha of an unlit light (0.14).
 * Text "warnFlash": false: no flash over the warning limit (a tile that turns red itself).
 * Text "tyreLow": "FL" (FR, RL, RR): the text in "tyreLowColor" (default "accent") while that tyre is under "warnTyre" bar.
 * "toggle": "key=a|b": shown while the setting is any of those values.
 * Layout "hostMap": { x, y, w, h, src_x, src_y, src_w, src_h } (Zeiger 0.60.0, Horizon): while the phone's Waze map
 * streams (waze-on-cluster's status file, state showing or frozen), the map is hosted there (cluster-render 0.8.2
 * "host" with "into", under this app's lowest layer over the rect), and widgets with "mapLive": true show while
 * "mapLive": false ones hide (own layers, switched with "visible", nothing rebuilt); without the map, the other way.
 * arc: "trackColor" (role or [r, g, b, a], else "track"); "spring" with "measure" (speed, rpm, ...) and "min" / "max"
 * moves it as the spring needles do (the Lab's Needle motion, every NEEDLE_FAST_MS; Zeiger 0.60.0, Horizon's sweeps).
 * Layout "nightSetting": "<setting>" (Zeiger 0.49.0, Concours): that setting at "day" or "night" holds "@night" there,
 * "auto" follows the sun (the Lighting row of the theme's Customise).
 * "toggle": "@night" (Zeiger 0.43.0): shown after sunset (where _sunPlace says), "!@night" by day: a photo theme's day and
 * night pictures. At sunrise and sunset the layout is made again, the old one held until the new shows (no curtain).
 * Text "colorBy": "verdict" colours it by the last shift's grade. Text "near": ["speed" | "rpm", i] turns it
 * "nearColor" (fg) while scale label i is the one nearest the value (BMW lights up the label by the needle).
 *
 * rpm is smoothed (a 120 ms filter, and the readout moves in 50 rpm steps only when it changes by 40 or
 * more), so idle wobble doesn't show, as on BMW's own tach. Shift scoring uses the raw rpm.
 * Boost: FES displayBoostPressure while it's valid, else (app.json config.dme) the engine unit over
 * read-only UDS, absolute pressure minus outside air pressure, as cauliflowermossgrape's car_vitals does.
 *
 * Text tokens: {{speed}} {{u:speed}} {{oil}} {{coolant}} {{boost}} {{u:boost}} {{rpm}}
 * {{gear}} (P / R / N, D3 / S3 / M3 by the shifter programme, or just 3 when the selector position is unknown), {{gearnum}} (3, or P / R / N)
 * {{speedLimit}} (Zeiger 0.50.0: the limit the front camera reads, km/h, '' with no sign; also a needle's / segments' "measure")
 * measures "noPassing" (Zeiger 0.50.6: 1 while the camera reads no overtaking), "noPassEnd" (1 a moment after it ends),
 * "nextLimitOn" (1 while a next limit differs from the present one), "signPlate" (the supplementary plate's code);
 * {{nextLimit}} (the next limit ahead, km/h, '' with none or the same); the cruise control (0.50.6, a first try):
 * measures "accOn" / "accRdy" (1 + the distance, ACC holding / ready), "accBars", "ccOn" / "ccRdy" (a plain cruise
 * control), tokens {{cruiseOn}} {{cruiseRdy}} (the set speed) {{cruiseLabelOn}} {{cruiseLabelRdy}} (ACC, CRUISE .. READY)
 * {{spd:<i>}} (speed scale label i of SPEED_SCALE: 0..200 mph, 0..320 km/h) {{range}} {{u:distLc}} (mi, km) {{u:dist}} (MI, KM) {{ambient}} (outside, signed: +75) {{u:speedLc}} (mph, km/h) {{ampmLc}} (am, pm) {{torque}} {{u:torque}} (lb-ft, Nm) {{torquePct}} {{powerPct}} (% of config.engine's peak) {{boostHi}} {{boostMid}}
 * (gauge labels for 1.4 / 0.7 bar in the display unit) {{stage}} (P R N, D / S / M by the shifter programme) {{gearInD}} (gear number while in D) {{stageOrGear}} (P R N, D / S, the gear number in manual) {{mode}} (COMFORT, SPORT, SPORT PLUS, SPORT INDIVIDUAL, ECO PRO, ...)
 * {{temp:<deg C>}} (that temperature in the display unit, °F rounded to 10, for gauge labels) {{setup:engine|chassis|steering|gearbox}} (what that part is set to in the drive mode now)
 * {{u:cons}} (mpg, l/100: {{consNow}} {{consTrip}} {{consAvg}} follow it) {{time}} {{ampm}} {{u:temp}} (°F / °C) {{gLat}} {{gLong}} (g, 2 decimals) {{brakeG}} (braking g, 0.00 while not slowing; {{accelG}} the same while speeding up;
 * also a needle's / segments' "measure") {{isnt:<token>:<value>[:<other>...]}} (the value unless the token shows it or
 * one of the others; {{is:...}}'s opposite) {{gSide}} ("0.42 L", "0.42 R")
 * {{gFwd}} ("0.31 ACC", "0.31 BRK") {{gBest}} (the most g this drive) {{gMax}} (the G-meter's range, "1.2") {{signal:<car.data() key>}} (raw, 1 decimal).
 * Redline (shift_score.js): {{rpm10}} (rpm to 10) {{shiftAt}} {{lastShift}} {{lastGears}} (4 > 5)
 * {{verdict}} {{shiftPrompt}} (SHIFT at the shift point) {{coldNote}} (only while the oil is cold).
 * Units follow the "units" setting: us = mph, °F, psi; metric = km/h, °C, bar.
 * {{intake}} (intake air, from the engine unit: app.json config.dme.intake) {{boostPeak}} (the highest boost since the last
 * 0-60 run started) {{avgSpeed}} (average moving speed this drive, from its first minute) {{run}} (the 0-60 clock running, else the last time, s) {{runBest}} {{runState}} (READY / GO / DONE)
 * Measures "clockH" (hours 0..12 with the minutes' share: 10:30 is 10.5), "clockM" (minutes with the seconds' share),
 * "clockS" (whole seconds, a quartz hand's step) (Zeiger 0.50.10, Concours's clock): the time of the timeZone setting;
 * a needle on one turns at once, no filter (it would sweep back round the dial from 59 to 0).
 * {{runLabel}} (0-60 MPH, 0-100 KM/H): runs.js. {{warm}}: WARMING UP while the oil is under 80 C, then ENGINE WARM.
 * {{badge}}: the model picked on the Badge tab (badges.js), "BMW X3 M40i" with the lettering on, '' for none.
 * Warnings: a text showing oil, coolant or boost (a {{oil}} / {{coolant}} / {{boost}} token, or a readout slot with that
 * sensor) flashes in the shift red while the value is over "warnOil" / "warnCoolant" (C) / "warnBoost" (bar); 0 = off.
 * Shift-light test (testShift(), the page's Alerts tab): for about 4 s the rpm every widget sees climbs from 1500 to just
 * past the shift point and holds there; only while the car stands. Shift scoring keeps the car's own rpm.
 * Night colours (Cluster Themes "nightDim" on Auto): after sunset (sun.js, at _sunPlace(): the time zone's middle) a layout's own theme is
 * built with its whites and greys at 60 %; the minute timer rebuilds at sunset and sunrise.
 *
 * Boost is a PUSH signal, not a diagnostic poll: tracing cauliflowermossgrape's
 * car_vitals showed its boost reading is de.bmw.infotainment.drivingexcitement.FES /
 * statusSwitchDriveDynamicSport2.displayBoostPressure, factor 0.01, offset 0,
 * invalid 255. car_vitals itself treats that field as unreliable on some cars, so
 * whether this X3 fills it is checked on the first drive. Reported here in bar.
 *
 * Never throws out of a timer or event: the kit turns an uncaught exception into an
 * app exit, and on the car a second unexpected exit uninstalls the app.
 */
const fs = require('fs');
const path = require('path');
const sensors = require('./sensors');
const { ClusterRender, DEFAULT_PATH } = require('./cluster_render_client.js');
const Layouts = require('./layouts');
const { THEMES, M_STRIPE, LIGHTS, VERDICT, color } = require('./hud_themes');
const ShiftScore = require('./shift_score');
const sun = require('./sun');
const textRaster = require('./hud_text');
const { paintIcon } = require('./icons');
const pictures = require('./pictures');
const hudData = require('./hud_data');
const shaders = require('./shaders');
const calibration = require('./calibration');
const Car = require('./kit/car');
const Waze = require('./waze');
const badges = require('./badges');
const Runs = require('./runs');
const tz = require('./tz');
// sharing the HUD with other kit apps (Redline, issue #4): kit/runtime/hud_claim.js, from cauliflowermossgrape's kit
// (MIT). HUD Widgets is a "standing" app, like Cluster functions: it gives way while another app holds a fresh
// claim, and says it is on so that app hands the HUD back at the car's switch-off.
const { HudClaim } = require('./kit/hud_claim');
const CLAIM_ID = 'idrive_hud_widgets';
const CLAIM_MS = 1000;

const BOOST_SCALE = { factor: 0.01, offset: 0, invalid: 255 }; // see header comment
// the widget types drawn as pixels (image layers, packed into sheets unless "own": true); the rest are shaders
const IMAGE_TYPES = { text: true, scale: true, stripe: true, badge: true, gridlabels: true, icon: true, swatchimg: true, picture: true, needle: true, segments: true };
// pictures (pictures.js) are image layers of their own, never packed into a sheet: a face is the size of a sheet
// already, and a needle turns about its pivot, which a sheet can't
const OWN_TYPES = { picture: true, needle: true, segments: true };
// ...unless "own": false: a still picture or a segments bar may share a sheet (a needle turns, so never); fork addition,
// a face cut into pieces packs into a few sheets instead of one full-screen layer (pixel memory)
const PACKABLE = { picture: true, segments: true };
const STATUS_ASK_MS = 2000;      // after a rebuild: ask cluster-render for its own status text
// the layers a connection's plan aims at: 8 was cluster-render's limit a client connection until its 0.4.2 (Nov 7 2026;
// confirmed on the car Nov 5 2026); since then 64 (96 in all). Zeiger 0.39.0 plans for 16: over 8 the planner used to
// merge sheets into big, mostly empty ones (pixel memory: Map Mist cut round BMW's gear letter needed 17.9 MiB)
const LAYER_BUDGET = 16;
const ASSETS_PER_CONN = 16, ASSETS_ALL = 32;   // cluster-render's CompositorLimits assets_per_client / assets
const CONN_LAYERS = 64;          // cluster-render's limit a client connection (0.4.2 on): only warned about
// the curtain (Zeiger 0.30.0): while the theme changes, a black fill over the whole panel on a connection no layout
// uses, so BMW's own cluster doesn't show between the old theme's layers going and the new one's arriving; it fades
// once every new layer is shown (CURTAIN_MAX_MS at most). An effect layer: no pixel memory. Since 0.37.0 a thin line in
// its middle fills as the new layers show (shaders.js CURTAIN): on the car the new pictures take a few seconds through
// cluster-render's upload budget (2000-5500 KB/s), and a plain black panel for that long looked like a fault. It also
// goes up when the same theme is made again and a layer of it has to go (a setting that moves something).
// Holding the old theme (Zeiger 0.37.0, the user's idea): when the old theme and the new one fit in cluster-render's
// pixel memory together (HOLD_PX_FRAC of it) and its layer limits (64 a connection, 96 in all since cluster-render
// 0.4.2), the new theme's layers are made above the old ones (z + HOLD_Z) while the old stay, and the old go once every
// new layer is shown (HOLD_MAX_MS at most); then the new ones go back to their own z. No black between themes. Else
// (the photo themes are big), or after cluster-render refused a layer once this run, the curtain as before.
// BMW's gear letter (P R N D) in its bottom strip (Zeiger 0.39.0, setting "gearLetter"): no layer's rect may reach over
// it. A car test showed that BMW draws its black gear box over a
// theme whenever something covers that letter, and that a layer's box counts even where its pixels are see-through;
// Zeiger 0.29.0 had only made the pixels see-through, which changed nothing. So every widget over it is cut in pieces
// that go round it (above, left, right; _gearCut), a sheet's box never reaches over it (_plan, _steadySheets), and the
// curtain is three pieces too. The window: x 1380-1460, y 660 down.
const GEAR_LETTER = [1380, 660, 80, 60];
// BMW's Auto Hold lamp, top right: 0.62.0 left it open as the gear letter (Lab "holdLamp"); the car (Nov 30 2026)
// then showed BMW's black box there bigger, and gone with the window shut. 0.65.1 removed the test: the corner stays covered.
const REBUILD_SOON_MS = 30;      // setting changes this close together make one rebuild (_rebuildSoon)
// (0.75) effect layers a Customise pick keeps when the same one is in the same place (_ownKey): their uniforms are sent
// again when the widget is made
const KEEP_EFFECTS = { glowbg: true, ringtint: true, shiftbar: true, arc: true, revbar: true, lights: true, box: true, grid: true, segbar: true,
    mdash: true, mtach: true, sdash: true, boxes: true, dial: true, meter: true, gmeter: true, revarc: true, tiles: true };
// (0.88.2, the user: Apex's white head faded in rectangles) the head's brightness in 12 steps (4 before: 16 px bands)
const HEAD_STEPS = 12;
const CURTAIN_PARTS = 6;           // (0.88.2) a partial curtain of more pieces than this covers the whole panel
const HOLD_Z = 200, HOLD_MAX_MS = 5000, HOLD_PX_FRAC = 0.96, HOLD_CONN_LAYERS = 64, HOLD_ALL_LAYERS = 90;
const CURTAIN_CONN = 3, CURTAIN_Z = 90, CURTAIN_MAX_MS = 4000, CURTAIN_FADE_MS = 350, CURTAIN_LINE = [960, 360, 240, 3];
const MAX_CONN = 4;              // connections a layout may ask for ("conn"): 32 layers service-wide / 8 per connection
const PIXEL_BYTES = 16 * 1024 * 1024;   // cluster-render's pixel memory for every app's images together (CompositorLimits.pixel_bytes)
const SHEET_AREA_FRAC = 4;       // the first sheet size limit: 1/4 of the target area (see the header)
const REFUSED_RETRY_MS = 2000;   // a layer refused for room (pixel memory, layers): the layout again after this
const REFUSED_RETRIES = 2;       // ... at most this many times until something else rebuilds
// Fail-safe (Zeiger 0.16.0, after G's Dash's failsafe.js): every layer of ours plays a renderer animation that holds
// its scale for FS_HOLD_MS and then takes it to 0, renewed (the same animation number: the service starts it over)
// every FS_REARM_MS while the app runs. The app hanging, cluster-render shrinks our layers away on its own clock and
// BMW's own cluster or HUD shows, never a frozen speed. Moving (FS_MOVING_KMH or more) with the speed signal older than
// FS_STALE_MS (live data only; a moving car's speed changes all the time): hidden at once, back after FS_RESHOW_MS of
// fresh speed. Only the speed: a hybrid's rpm stays 0, unchanged, while it drives on electricity. The hold is over 3
// renewals long, so a busy moment (the page decoding the theme gallery) doesn't blink the theme; the longest gap between
// two renewals is logged once a minute when it was over 2 of them (FS_LOG_MS), to tune this on the car.
// Zeiger 0.50.9: renewed every 600 ms, held 2 s (were 200 and 1200). cluster-render (0.6.9, graph_ramses19.cpp) makes
// every animation of the target anew whenever one is replaced, so renewing each of Concours's 21 layers 5 times a second
// rebuilt them all about 100 times a second, which likely kept the renderer busy and the needles late.
// Zeiger 0.50.14: held 3 s: the car's log showed the app standing still 2.1 s, over the 2 s hold (the theme blinked away).
// the start animation ("intro", Zeiger addition): it holds its first frame until cluster-render says every layer of the
// layout is shown on the display, then starts INTRO_LEAD_MS later. Started when the layout was made (0.21-0.22), it was
// hardly seen on the car (Nov 14 2026: nothing of Apex's, VFD's, Mist's and Dark Moon's, Vintage's yes), most likely
// played out before the theme showed: big pictures take seconds through the renderer's upload budget, and at power-on
// BMW holds the display a while first.
// Not shown INTRO_WAIT_MS after the layout was made: it plays if some layers are shown, else it's dropped. It ends at
// once when the car moves faster than INTRO_STILL_KMH (the demo drive plays it anyway, for the bench), redraws its texts
// every INTRO_TEXT_MS, and moves layers with the renderer's animation number INTRO_ANIM
// (0.85.0) a GPU zone bar's two assets only while its connection holds no more than this after them
const SEG_GPU_ASSETS = 14;
const INTRO_LEAD_MS = 300, INTRO_WAIT_MS = 15000, INTRO_STILL_KMH = 3, INTRO_TEXT_MS = 50, INTRO_ANIM = 98;
const NO_PASS_END_MS = 5000;
// the cruise control / ACC (0.50.6, a first try: the fields' names on a G20 are not known yet, see _cruiseIn): where
// the cluster's own display of it is, the instances tried (the catalog lists none), how often the fields are read
// (0.88.4) more sources, from the Lab's hunt on a G20 (Dec 14 2026): the cluster's assisted-driving view's input (an
// event), the driver-assistance settings (the urban cruise control's state, DCC) and HMIControlAD's speed lock. Each is
// read on the instances our own config lists (the car's catalog lists none; 0.88.3 tried 1-4, and 2 and 4 are refused)
// (0.88.6) none of those answered on a G20 (0.88.4/0.88.5): they stay in the Lab only. The themes read what BMW's own HUD
// and cluster draw the assistance from, DisplayDataServer's functionalLibraryData (two authors of cluster themes read the
// cruise control there, one on an F98 X4 M): DisplayDataServer2's ldmSetSpeed first, the older DisplayDataServer's ldm
// fields where the car has no 2. Both on the instances our config lists
const CRUISE_SOURCES = [
    { iface: 'de.bmw.infotainment.displaydata.DisplayDataServer2', names: ['functionalLibraryData'], key: 'dds2' },
    { iface: 'de.bmw.infotainment.displaydataserver.DisplayDataServer', names: ['functionalLibraryData'], key: 'dds' },
];
const CLOCK_RAW = { clockH: true, clockM: true, clockS: true };   // _raw()'s clock measures (Concours's clock)
const CRUISE_RAW = { accOn: true, accRdy: true, accBars: true, ccOn: true, ccRdy: true };   // _raw()'s cruise names
// (0.90.7, VFD car test Dec 16 2026) states, not amounts (0 / 1, 1 + ACC's distance): a segments bar on one lights at
// once. Eased as a bar is, 0 -> 1 crept up on a step of 1 and reached it only after ~10 s (VFD's ACC car)
const STATE_RAW = { accOn: true, accRdy: true, accBars: true, ccOn: true, ccRdy: true, noPassing: true, noPassEnd: true, nextLimitOn: true, leadOn: true, parkBrake: true, autoHold: true };
// a segments bar's measure eased toward the car's value (120 ms), states at once; near enough snaps (it never quite gets there)
function easeBar(x, raw, now, measure) {
    const dt = x.t ? Math.min(500, now - x.t) : 0;
    x.t = now;
    if (!isNum(raw)) x.value = null;
    else if (!isNum(x.value) || STATE_RAW[measure] === true) x.value = raw;
    else {
        const v = x.value + (raw - x.value) * (1 - Math.exp(-dt / 120));
        x.value = Math.abs(raw - v) <= Math.abs(raw) * 1e-4 + 1e-6 ? raw : v;
    }
    return x.value;
}
// the "spring" needles and bands: ~30 Hz (0.50.8; 60 Hz in the car outran cluster-render, which writes an image layer at
// most 30 times a second, and the head unit's CPU, so they trailed the engine), a late tick logged (once a minute at most)
const NEEDLE_MS = 33, NEEDLE_LATE_MS = 150, NEEDLE_LOG_MS = 60000;
// (0.50.12) every needle's angle sent again at least this often, moving or not: in the car Concours's needles stood
// crooked until the theme was applied again, as if a turn had been lost on the way; a lost one now heals within a second
const NEEDLE_RESYNC_MS = 1000;
// (0.50.12) a needle's shadow (a widget id ending "_sh") is sent only when it moves this far: it is blurred and offset
// anyway, and every turn sent costs the renderer a scene change (half of Concours's needle traffic was shadows)
const SHADOW_STEP_DEG = 0.5;
const GLIDE_ANIM = 97;            // a needle's "glide" turn (one per layer, replaced at every tick)
// (0.52.0) with cluster-render 0.8.5 or newer (hello "curves"), which on iDrive 7 no longer makes every animation of the
// target again when one is replaced: a "spring" needle is played by the cluster, at its own frame rate. Every
// NEEDLE_PLAY_MS the app works the spring out NEEDLE_PLAY_AHEAD_MS ahead and sends one turn from where the needle is
// now to there (the same animation number, so each replaces the last): a third of the messages of a turn every 33 ms,
// and the needle sweeps between them instead of standing. The turn runs a little past the next one, so a late message
// never leaves the needle standing. An older cluster-render: a turn every 33 ms, as before.
// (0.55.0) off: in the car (0.54.0) the needles played this way moved coarse and sharp, so every needle is sent
// a turn every 33 ms again, as before 0.52.0
const NEEDLE_PLAY = false;
const NEEDLE_PLAY_MS = 100, NEEDLE_PLAY_AHEAD_MS = 140;
// (0.59.0) the "spring" needles' and bands' motion (Lab, Needle motion; the user: still rough in the car). "glide"
// (the default), as cruzen991/Cluster (MIT) found best in a car: each new reading starts a straight turn from where
// the needle is now to it, over GLIDE_STRETCH x the time between readings (GLIDE_MIN_MS..GLIDE_MAX_MS), so it never
// stands still between readings and never runs ahead of the car; a jump of GLIDE_JUMP of the dial or more (a gear
// change) in GLIDE_MIN_MS. "raw": the newest reading as it is. "classic": 0.58's spring with the rpm drawn ahead, 30
// a second. Glide and raw every NEEDLE_FAST_MS; a tick's messages on each connection go in one socket write (cork).
const GLIDE_STRETCH = 1.15, GLIDE_MIN_MS = 50, GLIDE_MAX_MS = 400, GLIDE_JUMP = 0.1, NEEDLE_FAST_MS = 16;
// (0.59.0) the rpm also read with its getter this often, between the car's notifications (Lab, Rpm read every 40 ms since 0.83.5, 25 a second;
// samagotia/idrive7 reads it every 10 ms), one read waiting at a time; how often it changes logged (MOTION_LOG_MS)
const RPM_POLL_MS = 40, RPM_POLL_TIMEOUT_MS = 300, MOTION_LOG_MS = 600000, MOTION_FIRST_LOG_MS = 60000;
/** A needle's angle for value v from its table (value -> degrees clockwise from 12 o'clock, straight lines between, held at the ends). */
function needleDeg(table, v) {
    if (v <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) {
        if (v <= table[i][0]) return table[i - 1][1] + (table[i][1] - table[i - 1][1]) * (v - table[i - 1][0]) / (table[i][0] - table[i - 1][0]);
    }
    return table[table.length - 1][1];
}
// the rpm drawn ahead between the car's samples at most this long (Zeiger 0.51.1, as Redline's 150)
const RPM_AHEAD_MS = 150;
const FS_ANIM = 99, FS_REARM_MS = 600, FS_HOLD_MS = 3000, FS_STALE_MS = 1000, FS_RESHOW_MS = 500, FS_MOVING_KMH = 3, FS_LOG_MS = 60000;
const TICK_MS = 50;              // 20 Hz: shift bar and gauges
// (0.57.0) text layers (cluster-render 0.8.11, hello "text"): a "text" widget whose string changes (it has a {{token}}),
// plain (no glow, no colour2, no fit fonts), on a connection whose cluster-render takes them, is a text layer: its
// font goes up once a connection as an R8 atlas with its glyph table, and each change is the string alone (a few dozen
// bytes) instead of its box's pixels (Apex's speed: about 130 KB a change). The cluster lays the string out: each glyph
// on whole pixels at the font's own size, so it looks as the app's drawing does (an advance or offset rounded to a
// pixel). cluster-render takes 8 fonts a client; a theme uses at most TEXT_FONTS of them on a connection (those of its
// biggest readouts: the most pixels a change saves), so the old theme's and the new one's fit together while the old
// is held. The rest of its readouts stay pixels. TEXT_LAYERS false: every text as pixels, as before.
const TEXT_LAYERS = true, TEXT_FONTS = 4, TEXT_MAX_GLYPHS = 48;
// (0.58.0) Car data under test (_cdField): the fields, how many changes of each are logged, and the indicator's codes
// (activeFunctionIndicateDirection: these left, right, both; 0 none) as other community apps read them
const CD_KEYS = ['ind', 'ind2', 'low', 'lamp1', 'lamp2', 'hb', 'still', 'dsc', 'avg', 'trip', 'daynight', 'pedal', 'lead', 'front', 'stalk', 'bcsel'];
const CD_WORDS = { turnL: 'TURN LEFT', turnR: 'TURN RIGHT', low: 'LOW BEAM', dipped: 'DIPPED BEAM', high: 'HIGH BEAM', fog: 'REAR FOG',
    hb: 'HANDBRAKE', epb: 'PARK BRAKE', daynight: 'NIGHT' };
const CD_NAMES = { ind: 'turn', ind2: 'turn 2', low: 'low beam', lamp1: 'rear fog', lamp2: 'high/dipped', hb: 'handbrake', still: 'park brake', dsc: 'DSC', avg: 'avg', trip: 'trip', daynight: 'day/night', pedal: 'pedal',
    lead: 'car ahead', front: 'car ahead (fine)', stalk: 'BC button', bcsel: 'BC page' };
// (0.81.0) the car ahead, from the radar / camera (de.bmw.dass.GapVehicleAhead; field names as chyiz/idrive7-cluster-plus
// reads them, facts only): GapVehicleDrivingAhead gapVehicleDrivingAhead in m with statusMeasurementVehicleDrivingAhead
// 1-4 measured (0, 5+ none), DataFrontVehicle frontVehicleGapX in 1/16 m (0, 4090+ none, frontVehicleObjectID 250+
// none). Stale after LEAD_STALE_MS; the closing speed from the gap's change over LEAD_REL_MS, smoothed; the time gap
// only from LEAD_MIN_KMH
const LEAD_STALE_MS = 2500, LEAD_REL_MS = [250, 2200], LEAD_REL_KEEP = 0.6, LEAD_MIN_KMH = 12, LEAD_FINE_MS = 900;
// (0.81.0) the BC button on the left stalk: a short press is a change of de.bmw.body.Light IndicatorSteeringColumn
// operationColumnStalks (255 none) and back within BC_PRESS_MS, not while a turn signal moves (BC_TURN_MS), or a change of
// KombiIF statusKombiSelection (the cluster's BC page). Either, at most once per BC_GAP_MS, steps the layout's
// "bcCycle" setting to its next choice (Corsa: its right ring), with the setting "bcButton" on
const BC_PRESS_MS = [20, 1100], BC_TURN_MS = 320, BC_GAP_MS = 600, BC_HOLD_MS = 5000;
const BC_QUEUE_MS = 8000;   // (0.89) a BC press made while the layout was being made waits this long at most
const ICE_C = 3;                 // (0.90.2) outside temperature at or under this (°C): {{ambientIce}}, as BMW's ice warning
// (0.83.0, the user) a long press, 1.1 to 5 s, resets the average the page shows (VFD's BC window: the average speed,
// the average fuel use); past BC_HOLD_MS the lever is taken as left there
const BC_LONG_MS = [1100, BC_HOLD_MS];
const CD_LOG_CHANGES = 12, CD_LEFT = [7, 9, 18, 20, 22], CD_RIGHT = [8, 10, 19, 21, 23], CD_BOTH = [1, 5, 6, 11, 12, 13, 16, 17, 24, 25];
// enum names the binding may hand over instead of numbers (BMW's German names)
const CD_ENUM = { TAG: 1, NACHT: 2, HANDBREMSE_GELOEST: 1, HANDBREMSE_ANGEZOGEN: 2, DSC_EIN: 0, DSC_AUS: 1, ANFAHRHILFE_AKTIV: 2, TRAKTIONSMODUS_EIN: 4,
    LDM_OFF: 0, LDM_ACTIVE: 1, LDM_UEBERTRETEN: 2, LDM_STANDBY: 3, LDM_CRITICAL: 4, LDM_BRAKE_ONLY: 5, OFF: 0, ACTIVE_GREEN: 1, INACTIVE_GREY: 2,
    PARKBREMSE_MECHANISCH_NICHT_FESTGESTELLT: 0, PARKBREMSE_MECHANISCH_FESTGESTELLT: 1, PARKBREMSE_IM_STELLVORGANG_LOESEN: 2, PARKBREMSE_IM_STELLVORGANG_FESTSTELLEN: 4 };
/** A field's value as text for the log and the Car data layout (JSON, Buffers as hex). */
function cdRaw(v) {
    try { return JSON.stringify(v, (k, x) => (x && x.type === 'Buffer' && Array.isArray(x.data) ? 'hex ' + Buffer.from(x.data).toString('hex') : x)) || String(v); } catch (e) { return String(v); }
}
/** The raw value in the Car data font (letters, digits, / ° . - % : and spaces): its values only (the log has the names), short. */
function cdShort(raw) {
    return String(raw).replace(/"[A-Za-z0-9]+":/g, ' ').replace(/[^A-Za-z0-9/°.%: -]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 34);
}
const TEXT_MS = 200;             // text re-draws at most 5 times a second (what BMW's own readouts do)
const TARGET_SIZES = { hud: [800, 480], panel: [1920, 720] };
const MODE_KEY = { comfort: 'inComfort', sport: 'inSport', eco: 'inEco' };
const TYRE_CORNERS = ['FL', 'FR', 'RL', 'RR'];
// the Roadster's speed dial: 0..160 mph or 0..240 km/h in 8 steps (labels {{dial:speed:<i>}})
const DIAL_SPEED = { us: { max: 160, ticks: 8 }, metric: { max: 240, ticks: 8 } };
// the HUD's place (the page's Position tab): settings that move / scale the layers already there, no rebuild
const PLACE_KEYS = ['hudX', 'hudY', 'hudScale'];
// settings that change nothing on the cluster (the home-screen widget's, Zeiger's probe): no rebuild
// (0.71) fields the car only notifies on change, re-read this often; the fuel level's mean and its smallest step
const FIELD_REFRESH_MS = 60000, FUEL_MEAN_MS = 10000, FUEL_STEP_L = 0.6, FUEL_REFILL_L = 5;
// (0.73) the engine's peak power and torque, learned from the car: its sport display's % of the maximum against the crank
// torque at the same moment, from PEAK_MIN_PCT up (a small % magnifies the error), the median of the last PEAK_SAMPLES;
// saved in <data>/engine.json when it moves PEAK_SAVE_FRAC or more. Corsa's power and torque rings take the smallest
// scale end that holds the peak (the layout's "hzPowerMax=" / "hzTorqueMax=" toggles, one picture per end)
const CALM_PULSE_MS = 900;   // (0.73) a calm ringtint's breath in the red zone
const ZOOM_RED_SPAN = 750;   // (0.74) a zoom ringtint: rpm past the red zone's start where the red has filled the band
const PEAK_MIN_PCT = 40, PEAK_SAMPLES = 15, PEAK_SAVE_FRAC = 0.03;
// (0.74, the user: Corsa blinked now and then in the car) a learned peak near a scale end flipped the end back and forth,
// each flip a whole rebuild, and engine.json was written many times a second under load. Now: the end a scale shows is
// kept (engine.json "ends") and moves up only when the peak passes it by PEAK_END_OVER, down only when the peak is
// PEAK_END_UNDER below the end under it; the new end shows at the next stop (PEAK_STILL_KMH), never while driving;
// engine.json is written at most once every PEAK_SAVE_MS.
const PEAK_END_OVER = 0.03, PEAK_END_UNDER = 0.08, PEAK_STILL_KMH = 2, PEAK_SAVE_MS = 60000;
const PEAK_SCALES = { hzPowerMax: [200, 300, 400, 500, 600, 800, 1000], hzTorqueMax: [250, 300, 400, 500, 600, 800, 1000] };
const QUIET_KEYS = ['probe', 'labOn', 'logView', 'needleMotion', 'rpmPoll'];   // (labOn: the page's Lab group shown)
// "Leave BMW's bottom strip clear" (cluster, issues #5 / #1): BMW's own strip (range, clock, belt light, P) starts at
// y 662. Since Zeiger 0.32.0 the theme stays as it is and is cut there (it used to be squeezed to 662 / 720 of its
// height): every image layer's pixels in the strip see-through as they are sent (_punch), a fill over it given the
// strip as its hole (_cutLayout), and a widget that sits mostly in the strip left out. A change rebuilds the layout.
const STRIP_TOP = 662;
const STRIP_CUT = [0, STRIP_TOP, 1920, 720 - STRIP_TOP];
// themes saved under an older name, or removed (Nov 14 2026: Sunrise, Map, Map Underpass, Vintage Amber): the setting
// reads as the theme in its place now
const RENAMED = { sunrise: 'dark_moon', sunrise_hills: 'ember', peaks: 'ember', map: 'dark_moon', map_underpass: 'dark_moon', map_mist: 'dark_moon',
    mist: 'dark_moon', underpass: 'dark_moon', vintage_amber: 'vintage',
    vintage_green: 'vintage', vintage_cyan: 'vintage', apex_sport: 'apex',
    e39: 'concours' };   // (0.80.2: E39 removed, the user)
// Vintage Green and Vintage Cyan are one theme since Zeiger 0.50.4, its colour the setting vintageColor: a car that had
// Cyan saved (as its theme, or a drive mode's) keeps cyan until the colour is picked
const VINTAGE_COLOUR = { vintage_green: 'green', vintage_cyan: 'cyan' };
// ... and Sunrise and Peaks are photos of Ember since 0.50.4 (emberPhoto)
const EMBER_PHOTO = { sunrise_hills: 'sunrise', peaks: 'peaks' };
// ... and Mist and Underpass photos of Dark Moon since 0.51.0 (darkMoonPhoto; Map Mist and Map Underpass showed Mist)
const DARK_MOON_PHOTO = { mist: 'mist', underpass: 'underpass', map: 'mist', map_mist: 'mist', map_underpass: 'underpass' };
// a style setting that can follow the drive mode ("auto"): [its pick in SPORT, otherwise] (Apex, Zeiger 0.50.4)
const BY_MODE = { apexStyle: ['sport', 'clean'] };
// a "withMap" layout stays this long after the phone's map stops (a map pausing for a moment doesn't switch back and forth)
const MAP_VARIANT_OFF_MS = 8000;

/** An RGBA picture w x h moved dx px to the right (negative: left), its edge column repeated into the gap. */
function shiftPixels(rgba, w, h, dx) {
    dx = Math.max(-w + 1, Math.min(w - 1, Math.round(dx)));
    if (!dx) return rgba;
    const out = Buffer.alloc(w * h * 4), row = w * 4, n = Math.abs(dx) * 4;
    for (let y = 0; y < h; y++) {
        const r0 = y * row;
        if (dx > 0) {
            rgba.copy(out, r0 + n, r0, r0 + row - n);
            for (let i = 0; i < n; i += 4) rgba.copy(out, r0 + i, r0, r0 + 4);
        } else {
            rgba.copy(out, r0, r0 + n, r0 + row);
            for (let i = row - n; i < row; i += 4) rgba.copy(out, r0 + i, r0 + row - 4, r0 + row);
        }
    }
    return out;
}
// settings that only change what a text shows (the next tick paints it), no rebuild
const LIVE_KEYS = ['slotWatch', 'warnOil', 'warnCoolant', 'warnBoost', 'warnTyre', 'badge', 'badgeBMW', 'gFlipLat', 'gFlipLong', 'gRange', 'gTrail'];
// g (after cauliflowermossgrape's G-Force, MIT, idea only): a sample over G_BAD is a bad reading, not a corner;
// the rest are averaged over G_AVG_MS so kerbs and potholes don't throw the dot about
const G_BAD = 3;
const G_AVG_MS = 150;
// the G-meter's grip envelope: G_SECTORS directions, a reading also lifts the G_SPREAD sectors either side of it
// (by the cosine), so the outline closes up between nearby readings; the trail holds G_TRAIL points
const G_AMBER = [255, 176, 40];         // the dot between 0.5 and 0.8 g
const G_SECTORS = 48, G_SPREAD = 3, G_TRAIL = 16;
// warnings (page.js Alerts): a readout of oil / coolant / boost over its limit flashes in the shift red
const WARN = { oil: 'warnOil', coolant: 'warnCoolant', boost: 'warnBoost' };
const WARN_FLASH_MS = 300;
// a tile's bar (the Dyno theme's "tiles") per sensor (sensors.js id): the raw reading (hud _raw) between min and
// max, "z" for a zoned bar (blue, dark blue, red past u_at); a sensor not here has no bar. rpm runs to the bar max.
const TILE_BAR = {
    rpm: { raw: 'rpm', min: 0, max: 'rpm', z: 1 }, speed: { raw: 'speed', min: 0, max: 260 },
    boost: { raw: 'boost', min: 0, max: 1.6, z: 1 }, torque: { raw: 'torquePct', min: 0, max: 100, z: 1 },
    power: { raw: 'powerPct', min: 0, max: 100, z: 1 }, torquePct: { raw: 'torquePct', min: 0, max: 100, z: 1 },
    powerPct: { raw: 'powerPct', min: 0, max: 100, z: 1 }, oil: { raw: 'oil', min: 40, max: 150, z: 1 },
    coolant: { raw: 'coolant', min: 40, max: 130, z: 1 }, intake: { raw: 'intake', min: 0, max: 80, z: 1 },
    ambient: { raw: 'ambient', min: -20, max: 45 }, gLat: { raw: 'gLat', min: 0, max: 1.2, z: 1, abs: true },
    gLong: { raw: 'gLong', min: 0, max: 1.2, z: 1, abs: true }, fuel: { raw: 'fuel', min: 0, max: 1 },
    range: { raw: 'range', min: 0, max: 700 }, hvSoc: { raw: 'hvSoc', min: 0, max: 100 },
};
const TILE_MAX = 14;       // half a flash: red, then the normal colour
// the shift-light test (page.js Alerts): rpm climbs from TEST_FROM to just past the shift point, then holds
const TEST_FROM = 1500, TEST_CLIMB_MS = 2500, TEST_HOLD_MS = 1200;
// night colours (Cluster Themes "nightDim"): after sunset the theme's whites and greys go to this brightness
const NIGHT_DIM = 0.6;
// the car's display units (Vehicle statusNewCurrentUnitsStatusExt, as BMW's own x_call reads them; car_vitals, MIT)
const PRESS_UNITS = { 1: 'BAR', 2: 'KPA', 3: 'PSI' }, TEMP_UNITS = { 1: 'C', 2: 'F' };
const PRESS_TO_BAR = { BAR: 1, KPA: 0.01, PSI: 1 / 14.5038 };
const unitName = (map, v) => map[v] || (Object.values(map).indexOf(v) >= 0 ? v : null);
// MDrive dataDisplayGearbox.displayProgramGearbox: the programme the cluster shows next to the gear (car_vitals, MIT)
const PROGRAMS = { S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', 1: 'S', 2: 'M' };
const MODE_NAME = { comfort: 'Comfort', sport: 'Sport', eco: 'Eco Pro' };
const FRESH_MS = 3000;
// the sport display's boost (FES) counts as live while its last two values came within this of each other and the last
// one is this recent. Before, any value under FRESH_MS old was used alone, so one sent only now and then could stand for
// seconds; the likely reason Vintage Cyan's TURBO bar rarely got past half at full throttle on the car where Apex's boost
// bar looked right (Nov 14 2026; whether the car sends it less often outside Sport isn't known). While it isn't live the
// engine unit is asked too (every DME_TICK_MS at most) and its value, when fresh, wins.
const BOOST_LIVE_MS = 600, DME_TICK_MS = 250, BOOST_RETRY_MS = 60000;
// the ECON bar's middle (econEco / econLoad): the engine load, as a fraction of its peak torque, where neither side is
// lit; under it the eco side fills (coasting fills it), over it the load side (full throttle fills it)
const ECON_MID = 0.35;
// (0.82.0, the user: "full throttle should fill one side, letting go the other") the ECON bar from the fuel used now
// against the trip computer's average, as BMW's econometers of the 80s: the average is the middle, coasting (no fuel) fills
// the green side, ECON_FULL times the average fills the red one. While the car's fuel rate isn't coming (the bench, a car
// that doesn't send it), the engine's torque against its learned peak, about ECON_MID, as before
const ECON_FULL = 3;
const TZ_AUTO = -9999;           // the "timeZone" setting's Automatic: the head unit's own time zone
// A plug-in hybrid's high-voltage battery charge: read-only UDS 22 DDBC from its battery unit (SME, 0x07), 0.1 %.
// The read Redline 2.0 and eDrive use (cauliflowermossgrape/idrive7-apps, MIT; apps/redline/electrical.js).
// Asked every HV_EVERY_MS only while a shown readout uses it; a car that doesn't answer is asked once a minute.
// Not checked on a car by us (no hybrid here, Nov 10 2026).
const HV_SOC = { ecu: 0x07, did: 'DDBC', bytes: 2, at: 0, factor: 0.1, offset: 0, min: 0, max: 100, timeoutMs: 1000 };
// The fuel level as a % from the engine unit: standard OBD-II PID 2F ("fuel tank level input", A x 100 / 255), as
// cauliflowermossgrape's Live Data lists it (apps/live_data/std.js, MIT). A % needs no tank size; the car's own fuel
// signal is litres only. Whether BMW engine units answer it is not known yet (Nov 11 2026): without an answer the
// gauge falls back to litres / the "tankLitres" setting.
const FUEL_OBD = { obd: '2F', bytes: 1, at: 0, factor: 100 / 255, offset: 0, min: 0, max: 100, timeoutMs: 1000 };
const FUEL_EVERY_MS = 10000, FUEL_RETRY_MS = 300000, FUEL_STALE_MS = 60000;
// (0.76.1) The fuel rate from the engine unit, l/h, for the consumption now (Corsa's fuel ring): ResetLogic
// currentConsumption gave the needle nothing in the car (Dec 2 2026). The candidates and scales as Redline's fuel.js
// (UDS 5656 ml/s, OBD 5E, UDS 4521 kg/h over petrol's density), the first that answers wins; every second while shown.
const FUEL_RATE = [
    { did: '5656', bytes: 2, at: 0, factor: 0.00119209 * 3.6, offset: 0, min: 0, max: 150, timeoutMs: 800 },
    { obd: '5E', bytes: 2, at: 0, factor: 0.05, offset: 0, min: 0, max: 150, timeoutMs: 800 },
    { did: '4521', bytes: 2, at: 0, factor: 0.1 / 0.745, offset: 0, min: 0, max: 150, timeoutMs: 800 },
];
// (0.77.2, the user: the pointer stepped, "chopped", where the G-force one glides) read twice a second, smoothed less
// at the read (RATE_TAU_MS) and then glided every frame toward the value (CONS_GLIDE_MS) as the G pointer's average
// (0.77.4) back to these after 0.77.3 tried 1.5 s / 0.9 s: the user wants it real, without the lag
// (0.77.5, the user: tie it to the throttle) between two reads the rate is predicted from the engine's power, which the
// car sends many times a second: the last read plus CONS_KW_LPH l/h for each kW more (or less) than the power smoothed
// the same way as the read (a petrol engine burns about 0.3 l an hour per kW: 250 g/kWh at 0.745 kg/l); each read
// anchors it to the engine unit's own figure again, so only the short moves come from the guess; the glide shorter
const RATE_EVERY_MS = 500, RATE_RETRY_MS = 60000, RATE_STALE_MS = 3000, RATE_TAU_MS = 1000, CONS_GLIDE_MS = 200, CONS_KW_LPH = 0.3;
// (0.78.0) where the KOMBI draws its Check Control pop-ups on the panel: x, y, w, h (_ccmWindow)
const CCM_WINDOW = [697, 595, 525, 125];
const HV_EVERY_MS = 5000, HV_RETRY_MS = 60000, HV_STALE_MS = 20000;
// BMW's speed scale: even steps to 120 mph (180 km/h), then wider ones to 200 mph (320 km/h)
const SPEED_SCALE = { us: [0, 20, 40, 60, 80, 100, 120, 160, 200], metric: [0, 30, 60, 90, 120, 150, 180, 250, 320] };
/** speed (display unit) -> 0..1 along a scale of evenly spaced labels */
function scaleFrac(v, marks) {
    if (!(v > 0)) return 0;
    for (let i = 1; i < marks.length; i++) if (v <= marks[i]) return (i - 1 + (v - marks[i - 1]) / (marks[i] - marks[i - 1])) / (marks.length - 1);
    return 1;
}           // a boost reading older than this is not used

/**
 * The drive mode from FES statusFESVehicleDynamicSwitchHMI.actualValueModeDrivingExperience: names or wire
 * numbers (cauliflowermossgrape's live_data signals.js, MIT): 1 Sport, 2 Sport+, 3 Sport individual,
 * 4 Comfort, 5 Comfort+, 6 Comfort individual, 7 Eco Pro, 8 Eco Pro+, 9 Eco Pro individual, 10 Adaptive.
 */
/** The mode's variant: 'plus' (Sport+ / Comfort+ / Eco Pro+: wire 2, 5, 8, or PLUS / EXPERT in the name), 'individual'
 *  (wire 3, 6, 9, or INDIVID in the name), else null. */
function driveVariantOf(raw) {
    const v = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
    if (typeof v === 'number') return v === 2 || v === 5 || v === 8 ? 'plus' : v === 3 || v === 6 || v === 9 ? 'individual' : null;
    if (typeof v !== 'string') return null;
    return /PLUS|EXPERT/i.test(v) ? 'plus' : /INDIVID/i.test(v) ? 'individual' : null;
}

/** The M theme's setup rows: what each part is set to in a drive mode (they follow the mode buttons). */
const SETUP = {
    eco:       { engine: 'EFFICIENT', chassis: 'COMFORT', steering: 'COMFORT', gearbox: 'EFFICIENT' },
    comfort:   { engine: 'COMFORT', chassis: 'COMFORT', steering: 'COMFORT', gearbox: 'COMFORT' },
    sport:     { engine: 'SPORT', chassis: 'SPORT', steering: 'SPORT', gearbox: 'SPORT' },
    sportplus: { engine: 'SPORT PLUS', chassis: 'SPORT', steering: 'SPORT', gearbox: 'SPORT PLUS' },
    // the car reports only that an Individual setup is on, not what each part is set to (no signal found yet)
    individual: { engine: 'INDIVIDUAL', chassis: 'INDIVIDUAL', steering: 'INDIVIDUAL', gearbox: 'INDIVIDUAL' },
};
const SETUP_LEVEL = { EFFICIENT: 1, COMFORT: 1, SPORT: 2, 'SPORT PLUS': 3, INDIVIDUAL: 0 };

function driveModeOf(raw) {
    let v = raw;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    if (typeof v === 'number') {
        if (v >= 1 && v <= 3) return 'sport';
        if (v >= 7 && v <= 9) return 'eco';
        if ((v >= 4 && v <= 6) || v === 10) return 'comfort';
        return null;
    }
    if (typeof v !== 'string') return null;
    const u = v.trim().toUpperCase();
    if (u.indexOf('SPORT') === 0) return 'sport';
    if (u.indexOf('ECO') === 0 || u.indexOf('EFFICIEN') === 0) return 'eco';
    if (u.indexOf('COMFORT') === 0 || u.indexOf('ADAPTIVE') === 0) return 'comfort';
    return null;
}

/**
 * The panel's and the HUD's scene ids from cluster-render's status text ("target panel: slot 0x203 scene 0x10004f8
 * 1920x720: ..."), as numbers in hex; null when either line is missing (an older service, the bench).
 */
function sceneIdsOf(text) {
    const id = (t) => { const m = String(text).match(new RegExp('target ' + t + ':[^\\n]*?scene (0x[0-9a-fA-F]+)')); return m ? '0x' + parseInt(m[1], 16).toString(16) : null; };
    const panel = id('panel'), hud = id('hud');
    return panel && hud ? { panel, hud } : null;
}

// Zeiger, hunting the G20's black boxes (about x 796-1037 y 267-369 and x 1224-1395 y 300-375 over every theme, gone
// with the ignition off, never over Waze on BMW's own map): from cluster-render's status, the stock content each slot
// shows (map status 1 or 2), the map target's state and the guide hold's, so the page can show what goes away when
// the boxes do. Our own scenes by name; the HMI's by id (0x1000310 the CarPlay maneuver box, 0x1000314 the seat belt).
const OUR_SCENES = { '0x10004f0': 'our map', '0x10004f1': 'our hold', '0x10004f8': 'our panel' };
function boxesOf(text) {
    const shown = [], hold = [], guard = [];
    let map = null;
    String(text).split('\n').forEach((l) => {
        let m;
        if ((m = /^target (guide\S*): slot (0x[0-9a-fA-F]+)[^:]*: (\w+)/.exec(l))) hold.push(m[2] + ' ' + m[3]);
        else if ((m = /^target map: [^:]*: (\w+)/.exec(l))) map = m[1];
        else if ((m = /^slot (0x[0-9a-fA-F]+) status (\d+):(.*)$/.exec(l))) {
            const vis = m[3].split(',').map((r) => /0x([0-9a-fA-F]+) class \d+ map (\d+)/.exec(r))
                .filter((r) => r && (r[2] === '1' || r[2] === '2')).map((r) => OUR_SCENES['0x' + r[1].toLowerCase()] || '0x' + r[1].toLowerCase());
            if (vis.length) shown.push(m[1] + ' ' + vis.join('+'));
        } else if (/^guard: .*guide/.test(l)) guard.push(l.slice(7));
    });
    return 'BMW slots: ' + (shown.join(', ') || 'none shown') + ' | map ' + (map || '-') + ', hold ' + (hold.join(', ') || 'none') +
        (guard.length ? ' (' + guard.join(', ') + ')' : '');
}

function rgb(c) { return [c[0] / 255, c[1] / 255, c[2] / 255]; }

/**
 * The one rectangle around what differs between two RGBA images of the same size, with its pixels, or null
 * when they are the same (after idrive7-EVAHUD's eva_canvas.js, MIT). The link is what is short, not the CPU:
 * comparing a widget costs about a tenth of painting it.
 */
/** The parts of rect r [x, y, w, h] outside g: above it, left and right of it (in its rows), below it; none empty. */
function rectsOutside(r, g) {
    const [x, y, w, h] = r, x1 = x + w, y1 = y + h, gx1 = g[0] + g[2], gy1 = g[1] + g[3], out = [];
    if (y < g[1]) out.push([x, y, w, Math.min(y1, g[1]) - y]);
    const ya = Math.max(y, g[1]), yb = Math.min(y1, gy1);
    if (yb > ya) {
        if (x < g[0]) out.push([x, ya, Math.min(x1, g[0]) - x, yb - ya]);
        if (x1 > gx1) out.push([Math.max(x, gx1), ya, x1 - Math.max(x, gx1), yb - ya]);
    }
    if (y1 > gy1) out.push([x, Math.max(y, gy1), w, y1 - Math.max(y, gy1)]);
    return out.filter((q) => q[2] > 0 && q[3] > 0);
}
/** The rect c [x, y, w, h] of an RGBA image iw px wide. */
function cropRGBA(src, iw, c) {
    const out = Buffer.alloc(c[2] * c[3] * 4);
    for (let r = 0; r < c[3]; r++) src.copy(out, r * c[2] * 4, ((c[1] + r) * iw + c[0]) * 4, ((c[1] + r) * iw + c[0] + c[2]) * 4);
    return out;
}
/** A sheet's place in the plan: connection, class, z, rect (a sheet of the layout before with the same key may stay) */
function sheetKey(s) { return [s.conn, s.klass, s.z, s.x, s.y, s.w, s.h].join('|'); }

function changes(was, now, w, h) {
    const row = w * 4;
    const sameRow = (y) => now.compare(was, y * row, (y + 1) * row, y * row, (y + 1) * row) === 0;
    const samePx = (o) => now[o] === was[o] && now[o + 1] === was[o + 1] && now[o + 2] === was[o + 2] && now[o + 3] === was[o + 3];
    let top = 0;
    while (top < h && sameRow(top)) top++;
    if (top === h) return null;
    let bottom = h - 1;
    while (sameRow(bottom)) bottom--;
    let left = w, right = -1;
    for (let y = top; y <= bottom; y++) {
        if (sameRow(y)) continue;
        const o = y * row;
        for (let x = 0; x < left; x++) if (!samePx(o + x * 4)) { left = x; break; }
        for (let x = w - 1; x > right; x--) if (!samePx(o + x * 4)) { right = x; break; }
    }
    const rect = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
    const px = Buffer.allocUnsafe(rect.w * rect.h * 4);
    for (let y = 0; y < rect.h; y++) now.copy(px, y * rect.w * 4, (top + y) * row + left * 4, (top + y) * row + (right + 1) * 4);
    return { rect, px };
}
function rgba(c) { return [c[0] / 255, c[1] / 255, c[2] / 255, (c[3] === undefined ? 255 : c[3]) / 255]; }
function isNum(v) { return typeof v === 'number' && isFinite(v); }

class HudApp {
    constructor(ctx) {
        this.ctx = ctx;
        this.log = ctx.log;
        this.config = (ctx.spec && ctx.spec.config) || {};
        // HUD_CLUSTER_SOCKET: the Mac bench's fake cluster-render; never set on the car
        this.socketPath = process.env.HUD_CLUSTER_SOCKET || this.config.socketPath || DEFAULT_PATH;
        this.clients = [];               // the connections to cluster-render: [0] the app's own, more for "conn" widgets
        this.started = false;
        this.layerStates = new Map();    // "<conn>:<ref>" -> { state, reason } from cluster-render
        this.client = this._clientAt(0);
        this.target = TARGET_SIZES[this.config.target] ? this.config.target : 'hud';
        this.size = TARGET_SIZES[this.target];
        this.label = this.config.statusName || 'HUD';
        this.layoutTheme = null;         // the active layout's own theme, if it has one
        this.layouts = new Layouts(ctx.dataDir, this.log, this.size);
        this.widgets = new Map();        // widget.id -> { w, ref, sheet | null, last, lastPaint }
        this.sheets = [];                // the packed image layers: { ref, klass, z, x, y, w, h, members, buf }
        this.boostFes = null; this.boostFesAt = 0;    // bar, from the sport display signal
        this.boostFesGap = Infinity;     // ms between its last two values (BOOST_LIVE_MS)
        this.boostSrcs = new Set();      // the boost sources logged so far
        this.boostDme = null; this.boostDmeAt = 0;    // bar, from the engine unit (fallback)
        this.needsBoost = false;         // a shown widget uses boost (the engine unit is only asked then)
        this.widgetBoost = false;        // the home-screen widget shows boost (Zeiger widget.js, Engine)
        this.intakeDme = null; this.intakeDmeAt = 0;  // C, intake air from the engine unit (config.dme.intake)
        this.needsIntake = false;        // a shown widget uses the intake temperature
        this.hvSoc = null; this.hvSocAt = 0;  // %, a plug-in hybrid's battery charge (HV_SOC)
        this.needsHv = false;            // a shown widget uses it
        this.fuelObd = null; this.fuelObdAt = 0;  // %, the fuel level from the engine unit (FUEL_OBD)
        this.needsFuel = false;          // a shown widget uses the fuel level
        this.boostPeak = null;           // bar, the highest boost since the last 0-60 run started ({{boostPeak}})
        this.runs = new Runs(ctx.dataDir, this.log);   // the 0-60 timer (runs.js)
        this.runs.onStart = () => { this.boostPeak = null; };
        this.tripKm = 0;                 // this drive (since the app started with the car): km driven and
        this.tripMs = 0;                 // ms moving, for {{avgSpeed}}
        // (0.83.0) fuel burnt (l, from the engine unit's fuel rate) over km driven, for {{consTrip}}; fuelOwn once a
        // long BC press reset it (before that the car's own average shows until ours has 1 km)
        // (0.90.8) its own field: this.fuelL is the tank's level (KombiIF), which made the average 99.9 (Apex car test)
        this.tripFuelL = 0; this.fuelKm = 0; this.fuelOwn = false;
        this.tripT = 0;
        this.driveMode = null;           // 'comfort' | 'sport' | 'eco', once the car has said
        this.driveRaw = null;            // a drive mode value the car sent that we don't know (shown in the status)
        this.driveVariant = null;        // 'plus' (Sport+ / Comfort+ / Eco Pro+), 'individual', or null
        this.carUnits = { press: null, temp: null, psiSeen: false };   // the car's display units, for the TPMS values
        this.program = null;             // 'S' / 'M' from the MDrive gearbox display, else null (D)
        this.fuelL = null; this.rangeKm = null; this.ambient = null;   // KombiIF tank / range, outside temperature
        this.tyres = { p: {}, t: {} };                                  // TPMS pressure (bar) and temperature (C) per corner FL FR RL RR
        this.activeName = null;          // the layout shown now ('off' = nothing)
        this.pixelBytes = 0;             // what the layout's image layers and glyph atlases cost of cluster-render's pixel memory
        this.tfonts = new Map();         // (0.57.0) "<conn>:<font>" -> { ref, c, ci }: text layer fonts, dropped when no layer uses them
        this.atlases = new Map();        // "<conn>:<font>" -> { ref, c, ci, cols, rows, cellW, cellH, chars, bytes }: R8 assets, kept across rebuilds
        this.targetState = null;         // { state, holder, reason } of our target
        this.rpmF = null; this.rpmShown = null; this.lastTickT = 0;
        this.intro = null;               // the start animation playing now (_introSpec), else null
        this.introShown = new Set();     // the layouts whose start animation has played since the app started
        this.selfTestShown = new Set();  // (0.83.1) the layouts whose "selfTest" has played since the app started
        this.themeName = null;
        this.flash = false;
        this.problem = null;             // why nothing shows (a bad layout), for the status line
        this.statusListeners = [];
        this.slotTable = null;      // the KOMBI's slot table in cluster-render's last status (its "slot 0x..." lines)
        this.slotLog = [];          // its changes, newest last: { t, lines } (the slot watch, setting "slotWatch")
        this.lastStatus = null;

        this.slotsFile = path.join(ctx.dataDir || '.', 'slots.json');
        // (0.73) the engine's peaks as learned from the car (_learnPeaks): { kw, nm }
        this.peaksFile = path.join(ctx.dataDir || '.', 'engine.json');
        try { this.peaks = JSON.parse(fs.readFileSync(this.peaksFile, 'utf8')) || {}; } catch (e) { this.peaks = {}; }
        this.slotPicks = {};             // { layout: { slot id: sensor id } }: the readout slots' picks (page.js Readouts)
        try { this.slotPicks = JSON.parse(fs.readFileSync(this.slotsFile, 'utf8')) || {}; } catch (e) { /* none yet */ }
        this.layoutSlots = [];           // the active layout's "slots"
        this.placed = [];                // every layer made for the layout: { c, ref, x, y, w, h } (where the layout puts it)
        this.mapLayout = false;          // the active layout has a map window (a widget with holeWhen "mapUp")
        // the Waze map inside the theme (Cluster Themes, config.waze; waze.js): "mapUp" is on while it shows
        this.waze = this.config.waze ? new Waze(Object.assign({ dataDir: ctx.dataDir }, this.config.waze), this.log, () => this._guard('waze', () => {
            if (this._mapVariantCheck()) return;
            if (this.mapLayout && this.setting('mapUp') !== this.mapShown) this._rebuild(); else this._status();
        })) : null;
        this.mapShown = false;           // "mapUp" when the layout was built
        // the "withMap" layout in place of the chosen one (Vintage Map): on as soon as the phone's map streams, off once
        // it has been off MAP_VARIANT_OFF_MS (a phone's map pausing for a moment doesn't switch the dash back and forth)
        this.mapVariant = false;
        this.hasWithMap = false;         // the chosen layout has a "withMap"
        this.mapVariantT = null;
        this.noSelfTestOnce = false;
        // cluster-render 0.5.1+ gives the panel its own scene id, so the cluster and the HUD can show at once; null until
        // its status says (sceneIdsOf), false while they share one (older versions, or a panel fallen back after the guard)
        this.scenesApart = null;
        this.claimBy = null;             // the id of another kit app holding the HUD now (hud_claim), we step aside
        this.testAt = null;              // the shift-light test's start (Date.now()), while it runs
        this.nightOn = false;            // the layout was built with the night colours (nightDim)
        this.noDim = false;              // the layout asks for no night colours (noNightDim)
        this.ownStrip = false;           // the layout ends above BMW's bottom strip itself (ownStrip)

        this._vintageMigrate();
        this._setupVehicleData();
        this.layouts.onChange(() => this._rebuild());
        ctx.settings.onChange((key) => {
            if (PLACE_KEYS.indexOf(key) >= 0) this._guard('place', () => this._place());
            else if (LIVE_KEYS.indexOf(key) >= 0) this.widgets.forEach((x) => { x.last = null; });
            else if (QUIET_KEYS.indexOf(key) >= 0) { /* the home-screen widget's, the probe's: not the cluster's */ }
            else if (key === this.bcCycle && this.bcLive) this._guard('bc page', () => this._bcShow());
            else if (key !== 'demo') this._rebuildSoon(); else this._status();
        });
    }

    /** Once, after an update to 0.50.4: a theme or drive mode saved as Vintage Green or Cyan becomes Vintage, its colour
     *  the one it had (the first found: the theme, then Comfort, Sport, Eco). Only where this app has those settings. */
    _vintageMigrate() {
        const st = this.ctx.settings;
        const themes = ['hudLayout', 'inComfort', 'inSport', 'inEco'].filter((k) => st.item(k));
        const keys = st.item('vintageColor') ? themes.filter((k) => VINTAGE_COLOUR[st.get(k)]) : [];
        if (keys.length) this._guard('vintage migrate', () => {
            st.set('vintageColor', VINTAGE_COLOUR[st.get(keys[0])]);
            keys.forEach((k) => st.set(k, 'vintage'));
            this.log.info('Vintage Green / Cyan are one theme now: ' + keys.join(', ') + ' set to Vintage, ' + st.get('vintageColor'));
        });
        // Apex and Apex Sport too (0.50.4): Apex in the Sport style, with Sport's own Customise picks (apexSport*, still
        // in the saved settings) moved to Apex's
        const sk = st.item('apexStyle') ? themes.filter((k) => st.get(k) === 'apex_sport') : [];
        if (sk.length) this._guard('apex migrate', () => {
            st.set('apexStyle', 'sport');
            ['Mid', 'Big', 'Left'].forEach((e) => { const v = st.get('apexSport' + e); if (v !== undefined && st.item('apex' + e)) st.set('apex' + e, v); });
            sk.forEach((k) => st.set(k, 'apex'));
            this.log.info('Apex and Apex Sport are one theme now: ' + sk.join(', ') + ' set to Apex, style Sport');
        });
        const pk = st.item('emberPhoto') ? themes.filter((k) => EMBER_PHOTO[st.get(k)]) : [];
        if (pk.length) this._guard('ember migrate', () => {
            st.set('emberPhoto', EMBER_PHOTO[st.get(pk[0])]);
            pk.forEach((k) => st.set(k, 'ember'));
            this.log.info('Sunrise and Peaks are photos of Ember now: ' + pk.join(', ') + ' set to Ember, ' + st.get('emberPhoto'));
        });
        // (0.72) Ember's "Horizon" photo had no picture since Horizon became a theme of its own: Ember's own photo
        if (st.item('emberPhoto') && st.get('emberPhoto') === 'horizon') this._guard('ember horizon', () => { st.set('emberPhoto', 'ember'); this.log.info('Ember photo Horizon is gone: set to Ember'); });
        const dk = st.item('darkMoonPhoto') ? themes.filter((k) => DARK_MOON_PHOTO[st.get(k)]) : [];
        if (dk.length) this._guard('dark moon migrate', () => {
            st.set('darkMoonPhoto', DARK_MOON_PHOTO[st.get(dk[0])]);
            dk.forEach((k) => st.set(k, 'dark_moon'));
            this.log.info('Mist and Underpass are photos of Dark Moon now: ' + dk.join(', ') + ' set to Dark Moon, ' + st.get('darkMoonPhoto'));
        });
    }

    /* ---------------- readout slots ---------------- */

    /** The sensor (sensors.js) slot `id` of `layout` shows: the pick, else the layout's default. */
    slotSensor(layout, id, slots) {
        const pick = (this.slotPicks[layout] || {})[id];
        if (pick && sensors.get(pick)) return sensors.get(pick);
        const def = (slots || []).find((x) => x.id === id);
        return def ? sensors.get(def.default) : null;
    }
    /** The slots of `layout` ([{ id, where, default }]), [] when it has none or can't be read. */
    slotsOf(layout) {
        if (layout === this.activeName) return this.layoutSlots;
        try { return this.layouts.load(layout).slots || []; } catch (e) { return []; }
    }
    /** Show `sensorId` in slot `id` of `layout` (null: back to its default); saved in <data>/slots.json, shown at once. */
    setSlot(layout, id, sensorId) {
        const m = this.slotPicks[layout] || (this.slotPicks[layout] = {});
        if (sensorId) m[id] = sensorId; else delete m[id];
        if (!Object.keys(m).length) delete this.slotPicks[layout];
        try { fs.writeFileSync(this.slotsFile, JSON.stringify(this.slotPicks, null, 1)); } catch (e) { this.log.warn('slots: cannot save ' + this.slotsFile + ' (' + e.message + ')'); }
        this.widgets.forEach((x) => { x.last = null; });       // the slot texts paint again on the next tick
        if (layout === this.activeName && this.shownW) this._setNeeds(this.shownW);
    }
    /** needsBoost / needsIntake from the widgets shown: their own text and the sensors their readout slots show
     *  (before Nov 8 2026 only the text counted, so a slot picked to intake never asked the engine unit). */
    _setNeeds(shown) {
        this.shownW = shown;
        const ids = [];
        shown.forEach((w) => [w].concat(Array.isArray(w.tiles) ? w.tiles : []).forEach((b) => {
            const sn = b && b.slot ? this.slotSensor(this.activeName, b.slot, this.layoutSlots) : null;
            if (sn) ids.push(sn.id);
        }));
        // (0.83.5) a live BC page counts only while it shows, and a "pages" bar not by its picture names (VFD asked the
        // engine unit for boost 4 times a second from 0.83.2 on, its BC window on any page)
        const now = shown.filter((w) => !(this.bcLive && this._bcClause(w, true) && !this._toggleOn(w.toggle)));
        // (0.89) a "pages" bar by the page it shows now (its own measure: Apex's left block)
        const j = JSON.stringify(now.map((w) => (w.pages ? this._pageW(w) : w)), (k, v) => (k === 'pages' || k === 'picture' ? undefined : v)) + ' ' + ids.join(' ');
        this.needsBoost = /boost/.test(j);
        this.needsIntake = /intake/.test(j);
        this.needsHv = /hvSoc/.test(j);
        this.needsFuel = /fuel/i.test(j);
        // (0.82.1) the ECON bar too: without it Vintage's ECON never asked the engine unit for the fuel rate
        this.needsRate = /consNow|consTrip|econEco|econLoad/.test(j);
    }
    /** A sensor's value now, as its slot shows it ('--' without one). */
    sensorValue(sn) { return sn ? this._token(sn.tok) : '--'; }
    sensorUnit(sn) {
        if (!sn) return '';
        const us = this.setting('units') === 'us';
        return sn.unit ? sn.unit(us) : this._token('ampm');
    }

    /* ---------------- the HUD's place ---------------- */

    /**
     * Move (hudX, hudY px) and scale (hudScale %) every layer of the layout, kept on the target: the move is cut
     * so the layout's box stays inside it. The scale is cluster-render's layer sx / sy about the layout's centre.
     */
    _place() {
        const off = this._offset(), sc = this._scale(), st = this._stripSy();
        if (!this.placed.length) return;
        const b = this._placedBox(), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        this.placed.forEach((l) => {
            const o = { x: l.x + off.x, y: l.y + off.y };
            if (st !== 1) { o.sx = 1; o.sy = st; o.px = 0; o.py = -l.y; l.scaled = true; }      // about the panel's top, y 0
            else if (sc !== 1 || l.scaled) { o.sx = sc; o.sy = sc; o.px = cx - l.x; o.py = cy - l.y; l.scaled = sc !== 1; }
            l.c.set(l.ref, o);
        });
    }
    _placedBox() {
        const ls = this.placed;
        if (!ls.length) return { x: 0, y: 0, w: 0, h: 0 };
        const x0 = Math.min.apply(null, ls.map((l) => l.x)), y0 = Math.min.apply(null, ls.map((l) => l.y));
        const x1 = Math.max.apply(null, ls.map((l) => l.x + l.w)), y1 = Math.max.apply(null, ls.map((l) => l.y + l.h));
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    /** The cluster's squeeze: none since 0.32.0 ("Leave BMW's bottom strip clear" cuts the theme, see STRIP_CUT). */
    _stripSy() { return 1; }
    /** The strip to leave clear, [x, y, w, h], while "Leave BMW's bottom strip clear" is on (and the layout covers it), else null. */
    _stripCut() {
        if (this.target !== 'panel' || this.ownStrip || !this.ctx.settings.item('stripClear')) return null;
        return this.setting('stripClear') === true ? STRIP_CUT : null;
    }
    _scale() {
        if (!this.ctx.settings.item('hudScale')) return 1;
        const v = this.setting('hudScale');
        return isNum(v) && v >= 50 && v <= 150 ? v / 100 : 1;
    }
    /** The move asked for, cut so the layout (at its scale) stays on the target. */
    _offset() {
        if (!this.ctx.settings.item('hudX')) return { x: 0, y: 0 };
        const want = { x: this.setting('hudX') || 0, y: this.setting('hudY') || 0 };
        if (!this.placed.length) return want;
        const b = this._placedBox(), sc = this._scale();
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, hw = b.w * sc / 2, hh = b.h * sc / 2;
        const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
        return {
            x: Math.round(clamp(want.x, hw - cx, this.size[0] - hw - cx)),
            y: Math.round(clamp(want.y, hh - cy, this.size[1] - hh - cy)),
        };
    }
    /** Where the HUD sits now, for the page: { x, y, scale, box } (box: the layout's own, unmoved). */
    placeInfo() { return { x: this._offset().x, y: this._offset().y, scale: this._scale(), box: this._placedBox() }; }

    /** A setting's value, or its default when the saved value isn't one the schema allows. */
    setting(key) {
        // the rev range (Zeiger 0.27.0): "redline" is where the red zone starts (setting "redFrom", 0 = BMW's for the
        // "engine": petrol 6500, diesel 5000), "yellowLine" where the yellow one does ("yellowFrom", 0 = 500 under
        // the red), "rpmMax" the scale's end (petrol 8000, diesel 6000)
        if (key === 'redline' || key === 'yellowLine' || key === 'rpmMax') {
            const diesel = this.setting('engine') === 'diesel', max = diesel ? 6000 : 8000;
            if (key === 'rpmMax') return max;
            const rf = this.setting('redFrom'), red = Math.min(max, rf > 0 ? rf : diesel ? 5000 : 6500);
            if (key === 'redline') return red;
            const yf = this.setting('yellowFrom');
            return yf > 0 && yf < red ? yf : red - 500;
        }
        // "mapUp": not saved, the Waze map is showing inside the theme now (the setting on, waze.js says so)
        if (key === 'mapUp') return !!(this.waze && this.waze.up && (this.mapAlways || this.ctx.settings.get('mapInTheme') === true));
        const s = this.ctx.settings.item(key);
        const v = this.ctx.settings.get(key);
        if (!s) return v;
        const has = (x) => (s.options || []).some((o) => o[0] === x);
        const ok = s.type === 'bool' ? typeof v === 'boolean'
            : s.type === 'choice' ? has(v)
                : s.type === 'number' ? isNum(v) && (!s.steps || s.steps.indexOf(v) >= 0) : true;
        // a theme saved under the name it had before (Sunrise is Dark Moon since Zeiger 0.9.0)
        if (!ok && s.type === 'choice' && RENAMED[v] && has(RENAMED[v])) return RENAMED[v];
        return ok ? v : s.default;
    }

    /**
     * (0.58.0) Car data under test (the Lab's "Car test" layout, layouts/cardata.json): fields Zeiger does not use yet,
     * each kept as the car sent it (this.cdata[key] = { v, at, n }) and logged the first times it comes and changes, so
     * a drive shows what this car sends before a theme relies on it. Field names as BMW's interfaces have them (the
     * same ones other community apps read); the decoding of the {{cd:...}} tokens (_cdText) is a first guess to check.
     */
    /**
     * (0.78.0) A window for BMW's own pop-ups ("Press brake for drive-ready mode", Check Control): while the cluster's
     * message list (KombiIF statusMenuCCMessage) holds a message, none of the theme's layers draw over CCM_WINDOW, so the
     * pop-up the KOMBI draws there shows through (cluster-render 0.8.19 cutout; the rect and the signal from
     * james10424/idrive7-custom, seen on a G20: a pop-up's number stays in the list exactly while it shows; 0 none, 65534
     * an empty slot, 65535 not available). The panel target only; an older renderer or iDrive 8 never gets it.
     */
    _ccmWindow(msg) {
        if (this.target !== 'panel') return;
        const ids = [1, 2, 3].map((i) => msg && msg['numberCheckControlMessage' + i]).filter((n) => isNum(n) && n > 0 && n < 65534);
        const open = ids.length > 0;
        if (open === !!this.ccmOpen) return;
        this.ccmOpen = open;
        const [x, y, w, h] = CCM_WINDOW;
        this._clientAt(0).cutout('panel', open ? { x, y, w, h } : null);
        this.log.info('check control window ' + (open ? 'open (message ' + ids.join(', ') + ')' : 'closed'));
    }

    /** (0.81.0) GapVehicleDrivingAhead: the gap in m while measured (LEAD_*); the finer DataFrontVehicle wins while fresh. */
    _leadGap(v) {
        if (!v || typeof v !== 'object') return;
        const st = v.statusMeasurementVehicleDrivingAhead, g = v.gapVehicleDrivingAhead, now = Date.now();
        const none = st === 0 || (isNum(st) && st >= 5) || (typeof st === 'string' && /KEIN_ELEMENT|UNGUELTIG|FEHLER/.test(st));
        const seen = (isNum(st) && st >= 1 && st <= 4) || (typeof st === 'string' && /GEMESSEN|PRAEDIZIERT/.test(st) && !none);
        const fine = this.lead && this.lead.fineAt && now - this.lead.fineAt < LEAD_FINE_MS;
        if (none) { if (!fine) this.lead = null; return; }
        if (seen && !fine && isNum(g) && g > 0 && g < 250) this._leadAt(g, null, now, false);
    }

    /** (0.81.0) DataFrontVehicle: frontVehicleGapX in 1/16 m, its object's id (a new id: the closing speed starts over). */
    _leadFront(v) {
        if (!v || typeof v !== 'object') return;
        const gx = v.frontVehicleGapX, id = isNum(v.frontVehicleObjectID) ? v.frontVehicleObjectID : null, q = v.qualifierEventDataFunctionFrontVehicle;
        const bad = q === 2 || q === 15 || (typeof q === 'string' && /NOT_AVAILABLE|UNBEFUELLT|INVALID/.test(q));
        if (bad || (id !== null && id >= 250) || (isNum(gx) && (gx <= 0 || gx >= 4090))) { this.lead = null; return; }
        if (isNum(gx)) this._leadAt(gx / 16, id, Date.now(), true);
    }

    _leadAt(gap, id, now, fine) {
        if (!(gap >= 0.4 && gap <= 260)) return;
        const L = this.lead && (id === null || this.lead.id === null || this.lead.id === id) ? this.lead : { rel: null, refGap: gap, refAt: now, id };
        const dt = now - L.refAt;
        if (dt >= LEAD_REL_MS[0] && dt <= LEAD_REL_MS[1]) {
            const r = -(gap - L.refGap) / (dt / 1000) * 3.6;   // + while closing
            if (Math.abs(r) <= 140) L.rel = L.rel === null ? r : L.rel * LEAD_REL_KEEP + r * (1 - LEAD_REL_KEEP);
            L.refGap = gap; L.refAt = now;
        } else if (dt > LEAD_REL_MS[1] || dt < 0) { L.refGap = gap; L.refAt = now; }
        if (id !== null) L.id = id;
        L.gap = gap; L.at = now;
        if (fine) L.fineAt = now;
        this.lead = L;
    }

    /** (0.81.0) The car ahead now: { gap, rel } or null (none, stale); demo: 32 m, closing 4 km/h. */
    _leadNow() {
        const L = this.lead;
        if (L && Date.now() - L.at <= LEAD_STALE_MS) return { gap: L.gap, rel: L.rel };
        return !L && this.car.data().demo ? { gap: 32, rel: 4 } : null;
    }

    /** (0.81.0) The stalk's buttons (BC_*): a short change and back is a BC press. */
    _stalkIn(v) {
        const raw = v && typeof v === 'object' ? v.operationColumnStalks : v, now = Date.now();
        if (!isNum(raw) || raw === 255) return;
        if (this.stalkRest === undefined || this.stalkRest === null) { this.stalkRest = raw; return; }
        if (now - (this.turnAt || 0) < BC_TURN_MS) { this.stalkDown = null; this.stalkRest = raw; return; }
        if (raw !== this.stalkRest) {
            if (!this.stalkDown) this.stalkDown = { v: raw, at: now };
            else if (now - this.stalkDown.at > BC_HOLD_MS) { this.stalkRest = raw; this.stalkDown = null; }   // a lever left there
            return;
        }
        const d = this.stalkDown;
        this.stalkDown = null;
        if (d && now - d.at >= BC_PRESS_MS[0] && now - d.at <= BC_PRESS_MS[1]) this._bcPress('stalk ' + this.stalkRest + '>' + d.v);
        else if (d && now - d.at > BC_LONG_MS[0] && now - d.at <= BC_LONG_MS[1]) this._bcLong('stalk ' + this.stalkRest + '>' + d.v + ', ' + (now - d.at) + ' ms');
    }

    /** (0.83.0) A long BC press: the page the layout's "bcCycle" setting shows is reset, when it is an average of ours:
     *  "avgSpeed" (this drive's average speed) or "consAvg" (the average fuel use, {{consTrip}}); (0.89) Apex's left
     *  block "consumption" (instant and average fuel use) resets the same average. */
    _bcLong(why) {
        const key = this.bcCycle, st = this.ctx.settings;
        if (!key || this.setting('bcButton') === false || !st.item(key)) { this.log.info('BC long press (' + why + ')'); return; }
        const page = st.get(key);
        if (page === 'avgSpeed') { this.tripKm = 0; this.tripMs = 0; }
        else if (page === 'consAvg' || page === 'consumption') { this.tripFuelL = 0; this.fuelKm = 0; this.fuelOwn = true; }
        else { this.log.info('BC long press (' + why + '): nothing to reset on ' + page); return; }
        this.log.info('BC long press (' + why + '): ' + page + ' reset');
    }

    /** (0.81.0) KombiIF statusKombiSelection: the BC page changed (its first value is the start). */
    _bcSel(v) {
        if (!v || typeof v !== 'object') return;
        const a = v.statusActivationInstrumentPackContent, b = v.statusActivationInstrumentPackBC;
        const sig = (isNum(a) && a < 65535 ? a : '-') + ':' + (isNum(b) && b < 2147483647 ? b : '-');
        if (sig === '-:-') return;
        const was = this.bcSig;
        this.bcSig = sig;
        if (was !== undefined && was !== sig) this._bcPress('BC page ' + was + '>' + sig);
    }

    /** (0.81.0) A BC press: the layout's "bcCycle" setting to its next choice (setting "bcButton" on). */
    _bcPress(why) {
        const now = Date.now();
        if (now - (this.bcAt || 0) < BC_GAP_MS) return;
        this.bcAt = now;
        // (0.89, the Apex chat: a press while the layout was still being made sometimes stuck) while a layout is made (a
        // rebuild due, the old one held, the curtain up) the press waits and is done once it shows (_bcQueueTick)
        if (this._building()) {
            this.bcQueued = { why, at: now };
            this.log.info('BC button (' + why + '): the layout is being made, done once it shows');
            return;
        }
        const key = this.bcCycle, st = this.ctx.settings;
        if (!key || this.setting('bcButton') === false || !st.item(key) || typeof st.cycle !== 'function') { this.log.info('BC button (' + why + ')'); return; }
        st.cycle(key);
        this.log.info('BC button (' + why + '): ' + key + ' ' + st.get(key));
    }

    /** (0.89) A layout being made: a rebuild due, the old one held, or the curtain up. */
    _building() { return !!(this.rebuildT || this.held || this.curtain); }

    /** (0.89) A BC press that came while the layout was made: done once it shows (BC_QUEUE_MS at most, else let go). */
    _bcQueueTick(now) {
        const q = this.bcQueued;
        if (!q || this._building()) { if (q && now - q.at > BC_QUEUE_MS) { this.bcQueued = null; this.log.info('BC button (' + q.why + '): let go, the layout took too long'); } return; }
        this.bcQueued = null;
        this.bcAt = 0;
        this._bcPress(q.why + ', waited ' + (now - q.at) + ' ms');
    }

    /** (0.83.2) Whether toggle `t` (a widget's, with `w`: any of its clauses) is the layout's BC page ("<bcCycle>=..."). */
    _bcClause(t, w) {
        if (w === true) return !!t.toggle && [].concat(t.toggle).some((k) => this._bcClause(k));
        return typeof t === 'string' && !!this.bcCycle && t.replace(/^!/, '').indexOf(this.bcCycle + '=') === 0;
    }

    /** (0.83.2) A widget shown by the BC page, live (bcLive): one with a "<bcCycle>=<page>" toggle, or (0.83.3) a
     *  segments bar with "pages" { <page>: picture }, one place whose picture is the page's. */
    _bcWidget(x) {
        return !!this.bcLive && (this._bcClause(x.w, true) || ((x.w.type === 'segments' || x.w.type === 'text') && !!x.w.pages));
    }

    /** (0.83.3) A widget's picture now: with "pages", the BC page's (else its "picture"). (0.89) A page may be an object
     *  { picture, measure, steps, segs }: a bar of its own on that page (_pageW). */
    _pagePic(w) {
        const pg = w.pages && this.bcCycle ? w.pages[this._look(this.bcCycle)] : null;
        return typeof pg === 'string' ? pg : pg && typeof pg === 'object' && pg.picture ? pg.picture : w.picture;
    }

    /** (0.89, the Apex chat) A "pages" bar as the BC page now has it: a page given as an object { picture, measure, steps,
     *  segs } is merged over the widget, so the bar lights by that page's value (Apex's left block: boost, oil, water...);
     *  a page given as a picture name keeps the widget as it is (the page's picture all lit, 0.83.3). A text widget's
     *  pages are objects { text, color, ... } the same way, on one text layer (its font, place and size stay the widget's). */
    _pageW(w) {
        const pg = w && w.pages && this.bcCycle ? w.pages[this._look(this.bcCycle)] : null;
        if (!pg || typeof pg !== 'object') return w;
        // (a page never moves or resizes the widget, and a text layer keeps its font: its glyphs were sent with it)
        return Object.assign({}, w, pg, { picture: pg.picture || w.picture, pages: w.pages, x: w.x, y: w.y, w: w.w, h: w.h }, w.type === 'text' ? { font: w.font } : {});
    }
    /** (0.89) Whether a "pages" bar's page now is a measured bar of its own (an object with "measure"). */
    _pageMeasured(w) {
        const pg = w && w.pages && this.bcCycle ? w.pages[this._look(this.bcCycle)] : null;
        return !!(pg && typeof pg === 'object' && pg.measure);
    }

    /** (0.83.2) The BC page changed: its widgets painted, the other pages' cleared; nothing else made again. */
    _bcShow() {
        const now = Date.now();
        if (this.shownW) this._setNeeds(this.shownW);      // (0.83.5) the engine unit asked only for the page shown
        (this.widgets || []).forEach((x) => {
            if (!x || !x.w || !this._bcWidget(x)) return;
            if (x.w.type === 'segments') this._guard('bc page', () => {
                // (0.83.3) one place for every page: the new page's picture written into it
                if (x.w.pages) {
                    // (0.89) the page's own measure, steps and segments with its picture (_pageW), its value from nothing
                    x.baseW = x.baseW || x.w; x.w = this._pageW(x.baseW); x.value = null; x.t = 0;
                    const p = pictures.rgbaOf(this._pagePic(x.w)); if (p && p.w === x.w.w && p.h === x.w.h) { x.pic = p; x.plainCache = null; }
                }
                this._updateSegments(x, now, true);
            });
            else {
                // (0.89, the Apex chat) a text with "pages": the page's own text and colour on the same layer (_pageW)
                if (x.w.type === 'text' && (x.baseW || x.w).pages) { x.baseW = x.baseW || x.w; x.w = this._pageW(x.baseW); }
                x.last = null; x.lastPaint = 0; this._guard('bc page', () => this._update(x, now, true));
            }
        });
    }

    _cdField(key) {
        return (v) => {
            const now = Date.now(), was = this.cdata[key], raw = cdRaw(v);
            const changed = !was || was.raw !== raw;
            this.cdata[key] = { v, raw, at: changed ? now : was.at, seen: now, n: (was ? was.n : 0) + (changed ? 1 : 0) };
            if (changed && this.cdata[key].n <= CD_LOG_CHANGES) this.log.info('car data ' + key + ' #' + this.cdata[key].n + ': ' + raw.slice(0, 400));
        };
    }

    /**
     * (0.71) The tank's litres as shown: the mean of the last FUEL_MEAN_MS of readings, changed only once it moves
     * FUEL_STEP_L or more, so fuel sloshing in corners and on hills doesn't make the gauge twitch (after
     * barinOdUa/bmwcluster's tank.js, MIT). The first reading, a refill (a jump of FUEL_REFILL_L) or no value shows at once.
     */
    _fuelSmooth(l) {
        const now = Date.now();
        if (l === null) { this.fuelHist = []; return null; }
        const h = this.fuelHist || (this.fuelHist = []);
        if (this.fuelL !== null && this.fuelL !== undefined && Math.abs(l - this.fuelL) >= FUEL_REFILL_L) h.length = 0;
        h.push({ t: now, l });
        while (h.length > 1 && now - h[0].t > FUEL_MEAN_MS) h.shift();
        const mean = h.reduce((a, x) => a + x.l, 0) / h.length;
        if (this.fuelL === null || this.fuelL === undefined || h.length === 1 || Math.abs(mean - this.fuelL) >= FUEL_STEP_L) return Math.round(mean * 10) / 10;
        return this.fuelL;
    }

    _setupVehicleData() {
        if (!this.cdata) this.cdata = {};
        const cd = (k) => this._cdField(k);
        const extra = {
            // fuel and range (cauliflowermossgrape's live_data, MIT): litres (255 = none) and km (4095 = none)
            // (0.76) the consumption now (Corsa's fuel ring): ResetLogic currentConsumption, its scale not known yet (Redline
            // only logs it); its first readings logged (_cdField), read as KombiIF's average is (0.1 l/100 km): _raw consNow
            'de.bmw.infotainment.resetlogic.ResetLogic': { currentConsumption: cd('consNow') },
            'de.bmw.infotainment.KombiIF': {
                // (0.71) re-read every minute: the car notifies changes only, and one missed leaves a value stale
                // (after barinOdUa/bmwcluster's REFRESH_MS, MIT); its fields are readable ("rs")
                $pollMs: FIELD_REFRESH_MS,
                statusRangeTankStatus: (v) => {
                    const f = v && v.fluidLevelFuelTank, r = v && v.range;
                    this.fuelL = this._fuelSmooth(isNum(f) && f >= 0 && f < 255 ? f : null);
                    this.rangeKm = isNum(r) && r >= 0 && r < 4095 ? r : null;
                },
                statusBordcomputerAverage: cd('avg'),
                statusBordcomputerTravelData: cd('trip'),
                // (0.78.0) BMW's Check Control pop-ups show through the theme while the cluster lists one (_ccmWindow)
                statusMenuCCMessage: (v) => this._ccmWindow(v),
                // (0.81.0) the cluster's BC page: a change is a press of the BC button (_bcSel)
                statusKombiSelection: (v) => { cd('bcsel')(v); this._bcSel(v); },
            },
            // tyre pressure and temperature per corner, in the car's own display units (_tyreBar / _tyreC).
            // The car never notifies these (BMW's own x_call only ever reads them), so they are polled.
            'de.bmw.infotainment.vehicle.TPMS': {
                $pollMs: 10000,
                statusTyrePressure: (v) => TYRE_CORNERS.forEach((k) => { this.tyres.p[k] = this._tyreBar(v && v['actualValuePressureTyre' + k + 'H']); }),
                statusTyreTemperature: (v) => TYRE_CORNERS.forEach((k) => { this.tyres.t[k] = this._tyreC(v && v['actualValueTemperatureTyre' + k + 'H']); }),
            },
            // the car's display units: the TPMS reports pressure as 0.1 x raw in the car's pressure unit and temperature
            // as the car's degrees + 40 (car_vitals, MIT; a car set to psi / F showed 32 psi as 464 psi until this was read)
            'de.bmw.infotainment.vehicle.Vehicle': {
                statusNewCurrentUnitsStatusExt: (v) => {
                    const press = unitName(PRESS_UNITS, v && v.unitOfMeasurementAirPressure), temp = unitName(TEMP_UNITS, v && v.unitOfMeasurementTemperature);
                    if (press === this.carUnits.press && temp === this.carUnits.temp) return;
                    this.carUnits.press = press; this.carUnits.temp = temp;
                    this.log.info('car units: pressure ' + (press || '?') + ', temperature ' + (temp || '?'));
                },
                // (0.58.0) under test: the car's own day / night (dayNightChangeOver 1 day, 2 night)
                statusDayNightChangeOver: cd('daynight'),
            },
            // S / M next to the gear: the gearbox status carries no programme on some cars, the M drive display does
            'de.bmw.infotainment.misc.MDrive': {
                dataDisplayGearbox: (v) => { this.program = PROGRAMS[v && v.displayProgramGearbox] || null; },
            },
            // (0.58.0) under test (_cdField, the Lab's Car test): turn signals and lamps, the handbrake, the parking brake
            // (either indicator field may be the one a car fills: another app watches both)
            'de.bmw.body.Light': {
                StatusFunctionsIndicators: (v) => { cd('ind')(v); this.turnAt = Date.now(); },
                StatusFunctionsIndicators2: (v) => { cd('ind2')(v); this.turnAt = Date.now(); },
                LowBeam: cd('low'), LampExterior: cd('lamp1'), LampExterior2: cd('lamp2'),
                // (0.81.0) the left stalk's buttons: the BC button (_stalkIn)
                IndicatorSteeringColumn: (v) => { cd('stalk')(v); this._stalkIn(v); },
                IndicatorSteeringColumnComplete: (v) => this._stalkIn(v),
            },
            // (0.81.0) the car ahead (LEAD_*): {{leadGap}} {{leadTime}} {{leadRel}}
            'de.bmw.dass.GapVehicleAhead': {
                GapVehicleDrivingAhead: (v) => { cd('lead')(v); this._leadGap(v); },
                DataFrontVehicle: (v) => { cd('front')(v); this._leadFront(v); },
            },
            // the accelerator pedal, raw x 0.025 % (sent on change)
            'de.bmw.powertrain.AcceleratorPedal': { AngleAcceleratorPedal: cd('pedal') },
            'de.bmw.infotainment.vehicle.CDS': { $pollMs: FIELD_REFRESH_MS, statusHandBrake: cd('hb') },   // (0.71: the temperatures re-read every minute too)
            'de.bmw.infotainment.vehicle.Vehicle2': { statusStandstillFunctions: cd('still') },
            // the speed limit the front camera reads (Zeiger 0.50.0; found by the probe on a G20, Nov 17 2026):
            // presentClassLimitSpeed in 5 km/h steps (10 read at a 50 sign; to be checked at more signs), 0 / 254 / 255 none
            'de.bmw.dass.TrafficSignRecognition': {
                TrafficSignRecognition: (v) => {
                    const sp = v && v.presentClassLimitSpeed;
                    const lim = isNum(sp) && sp > 0 && sp < 254 ? sp * 5 : null;
                    if (lim !== this.speedLimit) this.log.info('speed limit ' + (lim === null ? 'none' : lim) + ' (raw ' + sp + ', unit ' + (v && v.unitOfMeasurementSpeedLimit) + ')');
                    this.speedLimit = lim;
                    // 0.50.6: the same event's no overtaking (recognitionNoPassing, 0 at no sign on the G20; any other
                    // value but 254 / 255 read as the sign) and its supplementary plate (displaySupplementalSign: rain,
                    // snow, a time.. by a code not known yet, every change logged so the codes can be learnt)
                    const np = v && v.recognitionNoPassing, noPass = isNum(np) && np > 0 && np < 254;
                    if (noPass !== this.noPassing) this.log.info('no overtaking ' + (noPass ? 'on' : 'off') + ' (raw ' + np + ')');
                    // its end (0.50.6): the restriction gone, the end sign a moment (NO_PASS_END_MS)
                    if (this.noPassing === true && !noPass) this.noPassEndAt = Date.now();
                    this.noPassing = noPass;
                    // the next limit, ahead (nextClassLimitSpeed, as the present one; 254 at none on the G20)
                    const ns = v && v.nextClassLimitSpeed, next = isNum(ns) && ns > 0 && ns < 254 ? ns * 5 : null;
                    if (next !== this.nextLimit) this.log.info('next speed limit ' + (next === null ? 'none' : next) + ' (raw ' + ns + ')');
                    this.nextLimit = next;
                    const ss = v && v.displaySupplementalSign, plate = isNum(ss) && ss > 0 && ss < 254 ? ss : null;
                    if (plate !== this.signPlate) this.log.info('supplementary sign ' + (plate === null ? 'none' : plate) + ' (raw ' + ss + ')');
                    this.signPlate = plate;
                },
            },
            // outside temperature: raw * 0.5 - 40 deg C, 255 = none (car_vitals, MIT)
            'de.bmw.infrastructure.EnvironmentalInformation': {
                ExteriorTemperature: (v) => {
                    const t = v && v.temperatureExterior;
                    this.ambient = isNum(t) && t !== 255 ? t * 0.5 - 40 : null;
                },
            },
            'de.bmw.infotainment.drivingexcitement.FES': {
                statusDSCSwitchHMI: cd('dsc'),
                statusSwitchDriveDynamicSport2: (v) => {
                    const raw = v && v.displayBoostPressure;
                    if (typeof raw !== 'number' || raw === BOOST_SCALE.invalid) return;
                    const t = Date.now();
                    this.boostFes = raw * BOOST_SCALE.factor + BOOST_SCALE.offset;
                    this.boostFesGap = this.boostFesAt ? t - this.boostFesAt : Infinity;
                    this.boostFesAt = t;
                },
                // the HMI's sport display: power and torque in % of the car's maximum (car_vitals, MIT); 255 = none
                statusVehicleDynamicEngine: (v) => {
                    const p = v && v.displaySportEnginePower, t = v && v.displaySportEngineTorque;
                    this.sportPower = isNum(p) && p >= 0 && p <= 150 ? p : null;
                    this.sportTorque = isNum(t) && t >= 0 && t <= 150 ? t : null;
                    this.sportAt = Date.now();
                    this._guard('engine peaks', () => this._learnPeaks());
                },
                statusFESVehicleDynamicSwitchHMI: (v) => {
                    const raw = v && v.actualValueModeDrivingExperience;
                    const m = driveModeOf(raw), variant = m ? driveVariantOf(raw) : null;
                    if (!m) {
                        // a value we don't know (M cars: Efficient / Sport / Sport+, issue #8): logged and shown on the
                        // Settings tab's status line, so a driver can tell us what the car sends
                        const t = String(JSON.stringify(raw)).slice(0, 60);
                        if (t !== this.driveRaw) { this.driveRaw = t; this.log.info('drive mode not recognised: ' + t); this._status(); }
                        return;
                    }
                    this.driveRaw = null;
                    if (m === this.driveMode && variant === this.driveVariant) return;
                    this.log.info('drive mode ' + MODE_NAME[m] + (variant ? ' ' + variant : '') + ' (' + raw + ')');
                    this.driveMode = m; this.driveVariant = variant;
                    const lk = this.modeLook ? Object.keys(BY_MODE).find((k) => this.setting(k) === 'auto') : null;
                    if (this._layoutName() !== this.activeName || (lk && this._look(lk) !== this.modeLook)) this._rebuild();
                    else { this._guard('drive mode widgets', () => this._modeLiveCheck(false)); this._status(); }
                },
            },
        };
        this.car = new Car(this.ctx, ['rpm', 'speed', 'temps', 'accel', 'gear', 'torque'], extra);
        // (0.59.0) the rpm read between the car's notifications too (RPM_POLL_MS), unless the Lab says off
        // (0.83.4) only while the theme has an rpm needle or a spring bar (rpmFast): 50 reads a second through vsomeipd cost
        // the head unit's CPU, Zeiger first in its list with every theme, for bars that step at 20 Hz anyway
        if (typeof this.car.pollField === 'function') this.car.pollField('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', RPM_POLL_MS, RPM_POLL_TIMEOUT_MS, () => !!this.rpmFast && this.setting('rpmPoll') !== 'off');
        this._cruiseWatch();
        this.car.setRedline(this.setting('redline'));
        this.gBuf = [];                  // [t, lat, long] of the last G_AVG_MS
        this.gSm = null;                 // { lat, long, at }: their average
        this.car.onSample((d, t) => this._gSample(d, t), () => { this.gBuf = []; this.gSm = null; this.resetG(); });
        this.resetG();
        this.score = new ShiftScore(this.car, () => ({
            redline: this.setting('redline'), shiftBefore: this.setting('shiftBefore'), coldGuard: this.setting('coldGuard'),
            yellow: this.setting('yellowLine'), coldStart: this.setting('engine') === 'diesel' ? 3000 : 3500,
        }), this.log);
    }

    /**
     * Connection i to cluster-render, made on first use: 0 is the app's own (named after the app); a widget's
     * "conn" asks for 1..3, named <app id>_2 .. _4, each with its own 8 layers. Layers made before a connection
     * is up are replayed by the client when it connects.
     */
    _clientAt(i) {
        while (this.clients.length <= i) {
            const ci = this.clients.length;
            const c = new ClusterRender(ci ? this.ctx.spec.id + '_' + (ci + 1) : this.ctx.spec.id, this.socketPath);
            this.clients.push(c);
            this._wireClientEvents(c, ci);
            if (this.started) { this.log.info('connection ' + (ci + 1) + ' to cluster-render'); c.connect(); }
        }
        return this.clients[i];
    }

    _wireClientEvents(c, ci) {
        const tag = ci ? ' [connection ' + (ci + 1) + ']' : '';
        c.on('ready', () => { this.log.info('cluster-render ready' + tag + ' (backend=' + c.backend + ')'); if (ci === 0) this._rebuild(); else { this._status(); this._textsReady(ci); } });
        c.on('disconnected', () => {
            // (0.90.10) counted for the Lab log's top line: the cluster went to BMW's own for a moment (a theme change?)
            const d = this.drops = this.drops || { n: 0 };
            d.n++; d.at = Date.now(); d.layout = this.activeName; d.lastChange = this.changedAt ? Math.round((Date.now() - this.changedAt) / 1000) : null;
            this.log.warn('cluster-render disconnected' + tag + ', client will retry (layout ' + this.activeName + (d.lastChange !== null ? ', ' + d.lastChange + ' s after the last layout change' : '') + ')');
            this._status();
        });
        // cluster-render 0.9.0: this app's layers kept restarting the cluster or the HUD; off them until the next ignition
        c.on('quarantine', (reason) => { this.log.warn('cluster-render quarantine' + tag + ': ' + reason + ' (off until the next ignition)'); this._status(); });
        c.on('layer', (ref, state, reason) => {
            const key = ci + ':' + ref;
            const old = this.layerStates.get(key);
            this.layerStates.set(key, { state, reason });
            if (state === 'error' && /etc2/.test(String(reason))) this._etcRefused(String(reason));
            if (state === 'error' || ((state === 'waiting' || state === 'stalled') && (!old || old.state !== state))) {
                const w = this._widgetOf(ci, ref);
                this.log.warn('layer ' + ref + tag + (w ? ' (' + w + ')' : '') + ' ' + state + (reason ? ': ' + reason : ''));
            }
            this._statusSoon();
        });
        c.on('target', (name, state, holder, reason) => {
            if (name !== this.target) return;
            this.targetState = { state, holder, reason };
            this.log.info('target ' + name + tag + ' ' + state + (holder ? ' (holder ' + holder + ')' : '') + (reason ? ': ' + reason : ''));
            this._statusSoon();
        });
        c.on('refused', (op, ref, reason) => {
            // a layer cluster-render refused never was: what is sent to it later (set, uniform, animate, drop) is refused
            // again with "no such layer", which says nothing new (0.38.1: no warnings, no fail-safe off for it)
            const rk = ci + ':' + ref;
            if (/no such (layer|asset)/.test(String(reason)) && this.refusedRefs && this.refusedRefs.has(rk)) return;
            if (op === 'layer' || op === 'asset') {
                if (!this.refusedRefs) this.refusedRefs = new Set();
                this.refusedRefs.add(rk);
                if (this.curtain && this.curtain.c === c && this.curtain.refs.indexOf(ref) >= 0) {                 // one piece less
                    this.curtain.refs = this.curtain.refs.filter((r) => r !== ref);
                    if (!this.curtain.refs.length) this.curtain = null;
                }
                if (this.guideRef && this.guideC === c && this.guideRef === ref) this.guideRef = 0;
            }
            // a cluster-render that refuses animations: the fail-safe off for this run, said once (not every renewal)
            if (op === 'animate') {
                if (/no such layer/.test(String(reason))) return;      // a layer gone meanwhile: not a refusal of animations
                if (!this.fsOff) this.log.warn('fail-safe: cluster-render refused its animation (' + reason + '): off until the app restarts');
                this.fsOff = true;
                return;
            }
            // (0.87.2) a refused font (its atlas found no room): forgotten here too, so the retry makes it again; before,
            // the dead ref stayed in tfonts and every text layer of that font was refused until the app restarted
            if (op === 'font') this.tfonts.forEach((f, k) => { if (f.c === c && f.ref === ref) { this.tfonts.delete(k); this._guard('font drop', () => c.drop(ref)); } });
            let w = this._widgetOf(ci, ref);
            if (!w && op === 'asset') this.widgets.forEach((x) => { if (!w && x.ci === ci && x.asset === ref) w = x.w.id; });   // a compressed picture's
            this.log.warn('refused ' + op + ' on ' + ref + tag + (w ? ' (' + w + ')' : '') + ': ' + reason);
            const room = /pixel memory|too many layers|too many assets/.test(String(reason));
            if ((op === 'asset' && /etc2|format/.test(String(reason))) || /etc2/.test(String(reason))) {
                // the refused asset was never made on the service; the client lets its copy go (else it keeps the blocks
                // and sends them again at every reconnect)
                if (op === 'asset') this.widgets.forEach((x) => { if (x.c === c && x.asset === ref) { x.asset = 0; this._guard('asset drop', () => c.drop(ref)); } });
                this._etcRefused(op + ': ' + reason);
            }
            if (!this.refused) this.refused = (w || op) + ': ' + reason;   // the first one, until the next rebuild
            if (this.held && room) {
                this.noHold = true;
                this.log.warn('hold: cluster-render had no room for both themes; the curtain from now on');
                this._holdEnd('refused');
                this._guard('curtain', () => this._curtainUp());
            }
            // a layer of this layout that found no room: the layout again a little later (not for the layout before's)
            // (0.87.0) a font's atlas too: its text layers are refused after it ("no such font"), not for room
            // (0.87.2) a font's atlas refused (an asset with no widget) or the font after it: a retry too
            if ((w || op === 'font' || op === 'asset') && room || op === 'font') this._refusedRetry();
            this._statusSoon();
        });
        c.on('budget', (capKb, maxKb, reason) => this.log.info('budget' + tag + ' ' + capKb + '/' + maxKb + ' kb/s (' + reason + ')'));
        c.on('status', (text) => {
            // the slot watch (Zeiger 0.28.0, setting "slotWatch"): asked every second, so only the changes are logged
            const slots = String(text).split('\n').filter((l) => /^slot 0x/.test(l)).join('\n');
            if (ci === 0 && slots !== this.slotTable) {
                this.slotTable = slots;
                this.slotLog.push({ t: Date.now(), lines: slots ? slots.split('\n') : [] });
                if (this.slotLog.length > 40) this.slotLog.shift();
                this.log.info('slot table: ' + (slots.replace(/\n/g, ' | ') || 'none'));
                this.statusListeners.forEach((fn) => { try { fn(this.lastStatus); } catch (e) { this.log.warn('status listener: ' + e); } });
            }
            if (this.setting('slotWatch') === true && this.slotWatchQuiet) return;
            this.log.info('cluster-render status: ' + text);
            // the slots' line on the page's Settings tab (the black boxes, above)
            if (this.target === 'panel') {
                const b = boxesOf(text);
                if (b !== this.boxesInfo) {
                    this.boxesInfo = b;
                    this.log.info(b);
                    this.statusListeners.forEach((fn) => { try { fn(this.lastStatus); } catch (e) { this.log.warn('status listener: ' + e); } });
                }
            }
            const ids = sceneIdsOf(text);
            if (!ids) return;
            const apart = ids.panel !== ids.hud;
            if (apart === this.scenesApart) return;
            this.scenesApart = apart;
            this.log.info(apart ? 'cluster and HUD on their own scenes (panel ' + ids.panel + ', hud ' + ids.hud + '): both apps can show at once'
                : 'cluster and HUD share scene ' + ids.panel + ': one app at a time');
        });
    }

    start() {
        this.log.info('connecting to cluster-render at ' + this.socketPath);
        this.started = true;
        if (this.target === 'panel') this._clientAt(CURTAIN_CONN);     // the curtain's connection, ready before a change
        this.clients.forEach((c) => c.connect());
        this.tickTimer = setInterval(() => this._guard('tick', () => this._tick()), TICK_MS);
        // needles with a "spring" move every NEEDLE_FAST_MS (the rest of the gauges at the tick's 20 Hz); (0.83.4) the timer
        // runs only while the theme has one (_fastSet, at each rebuild)
        this.needleTimer = null;
        // Auto theme: check for sunrise / sunset once a minute; the status line too
        this.themeTimer = setInterval(() => this._guard('theme check', () => {
            if (this._themeName() !== this.themeName || (this._nightDim() && !this.noDim) !== this.nightOn
                || (this.sunToggle && this._layoutNight() !== this.sunNight)) this._rebuild();
            this._status();
            if (this.client.ready) this.client.status();      // the scene ids (scenesApart) can change: guard, update
        }), 60000);
        this.statusTimer = setInterval(() => this._guard('status', () => {
            this._status();
            this._peakRebuildCheck();
            if (this.peakDirty && Date.now() - (this.peakSaveAt || 0) >= PEAK_SAVE_MS) this._peaksSave(Date.now());
        }), 5000);
        // the slot watch: cluster-render's status every second while it is on (the full text logged once a minute)
        this.watchTimer = setInterval(() => this._guard('slot watch', () => {
            if (this.setting('slotWatch') !== true || !this.client.ready) return;
            this.slotWatchN = (this.slotWatchN || 0) + 1;
            this.slotWatchQuiet = this.slotWatchN % 60 !== 0;
            this.client.status();
        }), 1000);
        if (this.target === 'hud') this.claimTimer = setInterval(() => this._guard('hud claim', () => this._hudClaim()), CLAIM_MS);
        this._status();
        this._startDme();
        if (this.waze) { this.waze.start(); this._wazeWant(); }
    }

    /** Waze's map on the panel only while the setting is on and the theme shown has a map window. */
    _wazeWant() {
        // a layout with "wantsMap" (the Map theme: the map is the theme) asks for it whatever the setting says
        if (this.waze) this.waze.want(this.started && this.mapLayout && (this.mapAlways || this.setting('mapInTheme') === true));
    }

    /** Boost, intake, fuel % and hybrid battery from the car's units (config.dme), over the read-only link. */
    _startDme() {
        const dme = this.config.dme;
        const hasBoost = !!(dme && Array.isArray(dme.boost) && dme.boost.length);
        const hasIntake = !!(dme && Array.isArray(dme.intake) && dme.intake.length);
        let rd = null, busy = false, baro = 101.3, baroAt = 0, intakeAsk = 0, hvAsk = 0, hvMiss = 0, fuelAsk = 0, fuelMiss = 0, rateAsk = 0, rateMiss = 0, boostAsk = 0, boostMiss = 0;
        try {
            // the kit's read-only link: anything but a read (22 / OBD 01) is refused before it leaves the head unit.
            // silentAfter Infinity: never skip a unit that stopped answering; the retry timers below pace that.
            const { ReadOnlyDiag } = require('./kit/readonly-diag');
            const { DidReader } = require('./kit/dids');
            const link = new ReadOnlyDiag(this.ctx.signals, this.log, { silentAfter: Infinity });
            Promise.resolve().then(() => link.init()).catch((e) => this.log.info('engine unit link not available: ' + (e && e.message || e)));
            rd = new DidReader(link, { ecu: (dme && dme.ecu) || 18 });
        } catch (e) { this.log.info('engine unit boost off: ' + (e && e.message || e)); return; }
        this.dmeTimer = setInterval(() => this._guard('engine unit boost', () => {
            const now = Date.now();
            // boost: for a widget of the theme shown, or for the home-screen widget (Zeiger's Engine: widgetBoost)
            // (0.83.5) the engine unit not asked while the engine is off (every read waits for its timeout; the hybrid
            // battery still is, for driving on electricity); boost, like the others, asked once a minute after 3 reads
            // without an answer (it was asked 4 times a second whatever happened)
            const rpmNow = this._raw('rpm'), engine = this.car.data().demo || (isNum(rpmNow) && rpmNow > 300);
            const wantBoost = engine && hasBoost && (this.needsBoost || this.widgetBoost) && !this._fesBoostLive(now) && now - boostAsk >= (boostMiss >= 3 ? BOOST_RETRY_MS : 0);
            const wantIntake = engine && hasIntake && this.needsIntake && now - intakeAsk >= 2000;   // a temperature: every 2 s is plenty
            const wantHv = this.needsHv && now - hvAsk >= (hvMiss >= 3 ? HV_RETRY_MS : HV_EVERY_MS);
            const wantFuel = engine && this.needsFuel && now - fuelAsk >= (fuelMiss >= 3 ? FUEL_RETRY_MS : FUEL_EVERY_MS);
            const wantRate = engine && this.needsRate && now - rateAsk >= (rateMiss >= 3 ? RATE_RETRY_MS : RATE_EVERY_MS);
            if (busy || this.car.data().demo || (!wantBoost && !wantIntake && !wantHv && !wantFuel && !wantRate)) return;
            busy = true;
            (async () => {
                if (wantRate) {
                    rateAsk = now;
                    const v = await rd.value('fuelRate', FUEL_RATE);
                    if (isNum(v)) {
                        const t = Date.now(), dt = t - (this.rateAt || 0);
                        if (rateMiss >= 3 || !isNum(this.rateLph)) this.log.info('fuel rate: ' + v.toFixed(2) + ' l/h from the engine unit');
                        // smoothed (about 2 s) so the needle doesn't twitch; a long gap starts again
                        const keep = isNum(this.rateLph) && dt < 5000, k = 1 - Math.exp(-dt / RATE_TAU_MS);
                        this.rateLph = keep ? this.rateLph + (v - this.rateLph) * k : v;
                        // (0.77.5) the power at the read, smoothed alike, for the prediction between reads
                        const kw = this._raw('powerKw');
                        this.rateKw = !isNum(kw) ? null : keep && isNum(this.rateKw) ? this.rateKw + (kw - this.rateKw) * k : kw;
                        this.rateAt = t; rateMiss = 0;
                    } else if (++rateMiss === 3) {
                        this.log.info('fuel rate: the engine unit gives none (5656, OBD 5E, 4521); asked once a minute');
                    }
                }
                if (wantFuel) {
                    fuelAsk = now;
                    const v = await rd.read(FUEL_OBD);
                    if (isNum(v)) {
                        if (fuelMiss >= 3 || !isNum(this.fuelObd)) this.log.info('fuel level: ' + v.toFixed(0) + ' % from the engine unit (OBD 2F)');
                        this.fuelObd = v; this.fuelObdAt = Date.now(); fuelMiss = 0;
                    } else if (++fuelMiss === 3) {
                        this.log.info('fuel level: the engine unit gives no OBD 2F (' + ((rd.raws[rd.key(FUEL_OBD)] || {}).why || '?') + '); litres / tank size, asked again every 5 min');
                    }
                }
                if (wantHv) {
                    hvAsk = now;
                    const v = await rd.read(HV_SOC);
                    if (isNum(v)) {
                        if (hvMiss >= 3 || !isNum(this.hvSoc)) this.log.info('hybrid battery: ' + v.toFixed(1) + ' % from the battery unit (SME 0x07, DDBC)');
                        this.hvSoc = v; this.hvSocAt = Date.now(); hvMiss = 0;
                    } else if (++hvMiss === 3) {
                        this.log.info('hybrid battery: no answer from the battery unit (' + ((rd.raws[rd.key(HV_SOC)] || {}).why || '?') + '); asked once a minute');
                    }
                }
                if (wantIntake) {
                    intakeAsk = now;
                    const t = await rd.value('intake', dme.intake);
                    if (isNum(t)) { this.intakeDme = t; this.intakeDmeAt = Date.now(); }
                }
                if (!wantBoost) return;
                if (now - baroAt > 60000 && Array.isArray(dme.baro)) {
                    baroAt = now;
                    const b = await rd.value('baro', dme.baro);
                    if (isNum(b)) baro = b;
                }
                boostAsk = now;
                const m = await rd.value('boost', dme.boost);
                if (isNum(m)) { this.boostDme = (m - baro) / 100; this.boostDmeAt = Date.now(); boostMiss = 0; }
                else if (++boostMiss === 3) this.log.info('boost: no answer from the engine unit; asked once a minute');
            })().catch((e) => this.log.info('engine unit boost: ' + (e && e.message || e))).then(() => { busy = false; });
        }), DME_TICK_MS);
    }

    stop() {
        clearTimeout(this.rebuildT); this.rebuildT = null;
        clearInterval(this.tickTimer);
        clearInterval(this.needleTimer); this.needleTimer = null;
        clearInterval(this.themeTimer);
        clearInterval(this.statusTimer);
        clearInterval(this.watchTimer);
        clearInterval(this.dmeTimer);
        clearInterval(this.claimTimer);
        clearTimeout(this.statusAskT);
        clearTimeout(this.mapVariantT); this.mapVariantT = null;
        if (this.waze) this._guard('waze stop', () => this.waze.stop());
        if (this.mapFeed) { clearInterval(this.mapFeed.timer); if (this.hosting) this._guard('unhost', () => this.client.unhost('map')); }
        this.clients.forEach((c) => c.close());
        this.atlases.clear();
        this.tfonts.clear();
    }

    /**
     * The glyph atlas of a font on a connection: an R8 asset of the font's characters in equal cells (cols x
     * rows), made on first use and kept while the connection lives (the client re-sends it by itself after a
     * reconnect). A widget's effect layer samples it; nothing is drawn by the asset itself.
     */
    _atlas(fontName, ci) {
        const key = ci + ':' + fontName;
        if (this.atlases.has(key)) return this.atlases.get(key);
        const font = textRaster.loadFont(fontName), glyphs = font.metrics.glyphs;
        const chars = Object.keys(glyphs).filter((ch) => ch.length === 1 && ch >= ' ' && ch <= '~').sort().slice(0, 64);
        if (!chars.length) throw new Error('font "' + fontName + '" has no printable glyphs for an atlas');
        const cellW = Math.max(1, Math.ceil(Math.max.apply(null, chars.map((ch) => glyphs[ch].advance)))) + 2;
        const cellH = font.metrics.cellHeight;
        const cols = Math.max(1, Math.min(16, Math.floor(2048 / cellW))), rows = Math.ceil(chars.length / cols);
        const w = cols * cellW, h = rows * cellH;
        const buf = Buffer.alloc(w * h, 0);
        chars.forEach((ch, i) => {
            const cell = textRaster.mask(cellW, cellH, ch, { font: fontName, align: 'center' });
            const cx = (i % cols) * cellW, cy = Math.floor(i / cols) * cellH;
            for (let y = 0; y < cellH; y++) cell.copy(buf, (cy + y) * w + cx, y * cellW, (y + 1) * cellW);
        });
        const c = this._clientAt(ci);
        const ref = c.asset({ target: this.target, format: 'r8', w, h, sampling: 'bilinear' });
        if (!ref) throw new Error('font "' + fontName + '": atlas asset refused (' + w + 'x' + h + ')');
        c.pixels(ref, null, buf);
        const a = { ref, c, ci, cols, rows, cellW, cellH, chars, bytes: w * h * 2 };
        this.atlases.set(key, a);
        this.log.info('glyph atlas "' + fontName + '"' + (ci ? ' on connection ' + (ci + 1) : '') + ': ' + chars.length + ' glyphs in ' +
            cellW + 'x' + cellH + ' cells, ' + w + 'x' + h + ' R8 asset, ' + mib(a.bytes) + ' of pixel memory');
        return a;
    }

    /**
     * (0.57.0) Whether a widget goes as a text layer (TEXT_LAYERS above): a "text" with a {{token}}, no glow, colour2 or
     * fit fonts, on a connection whose cluster-render takes text layers, its font one of the plan's there (fonts:
     * { conn: { font: true } }; null: any font).
     */
    _textable(w, conn, fonts) {
        if (!TEXT_LAYERS || w.type !== 'text' || w.glow || w.color2 || w.fit || isNum(w.spacing) && w.spacing !== Math.round(w.spacing)) return false;
        if (!/\{\{/.test(String(w.text || '')) || !w.font) return false;
        const c = this.clients[conn];
        if (!c || !c.ready || !c.texts) return false;
        return !fonts || !!(fonts[conn] && fonts[conn][w.font]);
    }

    /**
     * (0.57.0) A font for text layers on a connection: the font's own atlas (hud/fonts, its alpha) as an R8 asset and its
     * glyph table; each glyph's box as in the atlas, its offset and advance rounded to whole pixels, its top the
     * line's (the app draws a glyph's cell from the box's top). Made on first use, dropped when no layer uses it.
     */
    _tfont(fontName, ci) {
        const key = ci + ':' + fontName;
        if (this.tfonts.has(key)) return this.tfonts.get(key);
        const font = textRaster.loadFont(fontName), m = font.metrics;
        const glyphs = Object.keys(m.glyphs).filter((ch) => Array.from(ch).length === 1).map((ch) => {
            const g = m.glyphs[ch];
            return { code: ch.codePointAt(0), s: [g.x, g.y, g.w, g.h, Math.round(g.ox || 0), 0, Math.max(0, Math.round(g.advance))].join(',') };
        }).sort((a, b) => a.code - b.code).map((g) => g.code + ':' + g.s).join(' ');
        // (0.58.0) the atlas padded to a multiple of 8 px wide: another app's R8 atlases of widths not a multiple of 4
        // came out sheared on a car (each row's start off by the GPU's row alignment); the glyph boxes stay where they are
        const h = font.alpha.length / font.width, pw = Math.ceil(font.width / 8) * 8, c = this._clientAt(ci);
        let px = font.alpha;
        if (pw !== font.width) { px = Buffer.alloc(pw * h); for (let y = 0; y < h; y++) font.alpha.copy(px, y * pw, y * font.width, (y + 1) * font.width); }
        const ref = c.font({ target: this.target, w: pw, h, pixels: px, line: m.cellHeight, glyphs });
        if (!ref) throw new Error('font "' + fontName + '": refused (' + pw + 'x' + h + ')');
        const f = { ref, c, ci, bytes: pw * h * 2, size: m.cellHeight };
        this.tfonts.set(key, f);
        this.log.info('text font "' + fontName + '"' + (ci ? ' on connection ' + (ci + 1) : '') + ': ' + Object.keys(m.glyphs).length + ' glyphs, ' +
            pw + 'x' + h + ' R8 atlas');
        return f;
    }

    /** (0.57.0) A connection made for this layout said "text" only now: its readouts drawn as pixels go as text layers. */
    _textsReady(ci) {
        const c = this.clients[ci];
        if (!c || !c.texts) return;
        let waiting = false;
        this.widgets.forEach((x) => { if (x.ci === ci && !x.tl && this._textable(x.w, ci, null)) waiting = true; });
        if (waiting) { this.log.info('connection ' + (ci + 1) + ' takes text layers: the layout made again with them'); this._rebuildSoon(); }
    }

    /** (0.57.0) The text layer fonts no widget uses any more go (after the layers that drew from them). */
    _pruneFonts(alsoUsed) {
        const used = Object.assign({}, alsoUsed || {});
        this.widgets.forEach((x) => { if (x.tfont) used[x.ci + ':' + x.w.font] = true; });
        if (this.held) this.held.old.refs.forEach((r) => { if (r.tfont) used[r.tfont] = true; });
        this.tfonts.forEach((f, k) => { if (!used[k]) { this.tfonts.delete(k); this._guard('font drop', () => f.c.drop(f.ref)); } });
    }

    _atlasBytes() {
        let n = 0;
        this.atlases.forEach((a) => { n += a.bytes; });
        return n;
    }

    /** The glyph codes of a text in an atlas widget's cells, aligned; -1 is an empty cell. */
    _atlasCodes(x, s) {
        const a = x.atlas, n = x.cells, text = String(s).slice(0, n);
        const pad = n - text.length, w = x.w;
        const lead = w.align === 'right' ? pad : w.align === 'center' ? Math.floor(pad / 2) : 0;
        const codes = [];
        for (let i = 0; i < 32; i++) {
            const j = i - lead;
            const ch = j >= 0 && j < text.length ? text[j] : null;
            const k = ch === null ? -1 : a.chars.indexOf(ch);
            codes.push(i < n && ch !== null ? (k < 0 ? a.chars.indexOf(' ') : k) : -1);
        }
        return codes;
    }

    _guard(what, fn) {
        try { fn(); } catch (e) { this.log.error('hud ' + what + ': ' + (e && e.stack || e)); }
    }

    /* ---------------- status line (the center screen's first row) ---------------- */

    /** fn(text) whenever the status line changes. */
    onStatus(fn) { this.statusListeners.push(fn); if (this.lastStatus) fn(this.lastStatus); }

    /**
     * The "withMap" switch (Vintage Map): on as soon as waze-on-cluster streams the phone's map (showing or frozen, on
     * whatever target) with the setting "mapInTheme" on; off once the map has been off MAP_VARIANT_OFF_MS. Rebuilds
     * when the chosen layout has a "withMap", without its self-test. True when it rebuilt.
     */
    _mapVariantCheck() {
        const on = !!(this.waze && this.waze.streaming && this.setting('mapInTheme') !== false);
        if (!on) {
            if (!this.mapVariant || this.mapVariantT) return false;
            this.mapVariantT = setTimeout(() => this._guard('map variant', () => {
                this.mapVariantT = null;
                if (this.waze && this.waze.streaming && this.setting('mapInTheme') !== false) return;
                this.mapVariant = false;
                if (!this.hasWithMap) return;
                this.log.info('the phone\'s map is off: the plain layout again');
                this.noSelfTestOnce = true;
                this._rebuild();
            }), MAP_VARIANT_OFF_MS);
            return false;
        }
        clearTimeout(this.mapVariantT); this.mapVariantT = null;
        if (this.mapVariant) return false;
        this.mapVariant = true;
        if (!this.hasWithMap) return false;
        this.log.info('the phone\'s map is on: the layout with the map');
        this.noSelfTestOnce = true;
        this._rebuild();
        return true;
    }

    /** The layout name to show now: per drive mode when that's on and known, else the plain setting. */
    _layoutName() {
        if (this.claimBy) return 'off';
        return this._chosenName();
    }
    /** The layout the driver picked for now, before anything that makes us step aside. */
    _chosenName() {
        if (this.setting('byMode') === true && this.driveMode && MODE_KEY[this.driveMode]) {
            const v = this.setting(MODE_KEY[this.driveMode]);
            if (v) return v;
        }
        return this.setting('hudLayout');
    }

    /**
     * Another kit app (Redline) holding the HUD: step aside while its claim is fresh, come back when it lets go.
     * Every second; also tells the other apps whether we are on (HudClaim.standing).
     */
    _hudClaim() {
        const others = HudClaim.others(CLAIM_ID);
        const by = others.length ? others[0] : null;
        if (by !== this.claimBy) {
            this.claimBy = by;
            this.log.info(by ? 'HUD claim: ' + by + ' has the HUD, stepping aside' : 'HUD claim: the HUD is free again');
            this._rebuild();
        }
        const want = this._chosenName();
        HudClaim.standing(CLAIM_ID, !!(want && want !== 'off'));
    }

    _layoutLabel(name) {
        const lay = this.ctx.settings.item('hudLayout');
        const o = lay && (lay.options || []).find((x) => x[0] === name);
        return o ? o[1] : name;
    }

    /** The first widget on that layer, for the logs; a sheet is named by its first member plus how many more it holds. */
    _widgetOf(ci, ref) {
        let id = null, n = 0;
        this.widgets.forEach((x) => { if (x.ci === ci && x.ref === ref) { if (!id) id = x.w.id; n++; } });
        return n > 1 ? id + ' +' + (n - 1) : id;
    }

    /** Every layer of the layout now (effects, sheets and own image layers), each once: { c, ci, ref, key }. */
    /**
     * BMW's black boxes (cluster, Zeiger addition): BMW's KOMBI draws some of the stock HMI's own
     * slots over our panel as solid black boxes (on a G20 at about x 796-1037 y 267-369 and x 1224-1395 y 300-375).
     * cluster-render's guide hold hides the CarPlay maneuver box's slot, but only while its "map" target is shown,
     * which is why Waze on the map shows no boxes. So while a theme is up we keep a see-through 16x16 image on
     * "map" (contend, so it takes the slot from the stock map, which our panel covers anyway): the map target is
     * shown and the guide hold comes on. on false drops it.
     */
    _guideHold(on) {
        // on the curtain's connection, which no layout uses (0.37.0; before, on the second: Apex fills it with 8 layers,
        // so the hold was a 9th, never drawn, and BMW's boxes showed on Apex)
        if (this.guideRef) { const g = this.guideC, r = this.guideRef; this._guard('guide hold', () => g.drop(r)); this.guideRef = 0; }
        if (!on || this.target !== 'panel' || !this.client.ready) return;
        const c = this.guideC = this._clientAt(CURTAIN_CONN);
        const ref = c.image({ target: 'map', klass: 'ambient', z: 0, x: 0, y: 0, w: 16, h: 16, iw: 16, ih: 16, contend: 1 });
        if (!ref) { this.log.warn('guide hold: the map layer was refused'); return; }
        this.guideRef = ref;
        c.pixels(ref, null, Buffer.alloc(16 * 16 * 4, 0));
        this.log.info('guide hold: a see-through 16x16 layer on "map", so cluster-render hides BMW\'s maneuver box');
    }

    _layerRefs() {
        const refs = [], seen = {};
        this.widgets.forEach((x) => {
            const key = x.ci + ':' + x.ref;
            // (0.87.2) tfont: the text font it draws from, so a held layer's font is not dropped under it (_pruneFonts)
            if (!seen[key]) { seen[key] = true; refs.push({ c: x.c, ci: x.ci, ref: x.ref, key, tfont: x.tfont ? x.ci + ':' + x.w.font : null }); }
        });
        return refs;
    }

    /** How many connections the layout now uses. */
    _connCount() {
        const seen = {};
        this.widgets.forEach((x) => { seen[x.ci] = true; });
        return Object.keys(seen).length;
    }

    /** The connection a widget asks for ("conn", 0..3; 0 the app's own). */
    _connOf(w) {
        const n = isNum(w.conn) ? Math.floor(w.conn) : 0;
        return Math.max(0, Math.min(MAX_CONN - 1, n));
    }

    /** Layers per connection in a plan: [n on connection 1, n on 2, ...]. */
    _connCounts(plan) {
        const counts = [];
        plan.forEach((e) => { counts[e.conn] = (counts[e.conn] || 0) + 1; });
        for (let i = 0; i < counts.length; i++) counts[i] = counts[i] || 0;
        return counts;
    }

    _layerCount(n) { return n === 1 ? '1 layer' : n + ' layers'; }

    _statusSoon() {
        if (this._statusT) return;
        this._statusT = setTimeout(() => { this._statusT = null; this._guard('status', () => this._status()); }, 500);
    }

    /** ", 3 of 5 layers drawn (2 waiting: <reason>)" while some layers aren't shown; "" when all are. Counts layers, not widgets. */
    _drawnNote() {
        const ts = this.targetState;
        if (ts && (ts.state === 'waiting' || ts.state === 'parked') && ts.holder) {
            return ts.holder === 'foreign' ? ', waiting: another app has this display' : ', waiting: BMW is using this display';
        }
        const refused = this.refused ? ', refused ' + this.refused : '';
        const refs = this._layerRefs();
        if (!refs.length) return refused;
        let shown = 0, why = null, whyN = 0;
        refs.forEach((r) => {
            const st = this.layerStates.get(r.key);
            if (st && st.state === 'shown') shown++;
            else if (st) { whyN++; if (!why) why = st.state + (st.reason ? ': ' + st.reason : ''); }
        });
        if (shown === refs.length || (!why && !shown)) return refused;
        return ', ' + shown + ' of ' + this._layerCount(refs.length) + ' drawn' + (why ? ' (' + whyN + ' ' + why + ')' : '') + refused;
    }

    statusText() {
        const q = this.clients ? this.clients.find((c) => c && c.quarantined) : this.client.quarantined ? this.client : null;
        if (q) return this.label + ' off until the next ignition: the cluster renderer keeps it away, its layers kept restarting the ' + (this.target === 'panel' ? 'cluster' : 'HUD') + ' (' + q.quarantined + ')';
        if (!this.client.ready) {
            let there = false;
            try { there = fs.existsSync(this.socketPath); } catch (e) { /* treat as missing */ }
            return there ? this.label + ': connecting to cluster-render' : this.label + ' off: cluster-render is not installed or not running';
        }
        if (this.problem) return this.label + ': ' + this.problem;
        const byMode = this.setting('byMode') === true;
        const mode = byMode ? (this.driveRaw ? ' (drive mode not recognised: the car sends ' + this.driveRaw + ')'
            : this.driveMode ? ' (' + MODE_NAME[this.driveMode] + ')' : ' (drive mode not seen yet)') : '';
        const what = this.target === 'panel' ? 'cluster' : 'HUD';
        if (this.activeName === 'off' && this.claimBy) return this.label + ' off: ' + this.claimBy.charAt(0).toUpperCase() + this.claimBy.slice(1) + ' has the HUD; it comes back when that app lets go';
        if (this.activeName === 'off') return this.label + ' off' + mode + ": BMW's own " + what + ' shows';
        const name = this._layoutLabel(this.activeName);
        const d = this.car.data();
        const demo = d.demo ? ', demo data' : '';
        const drawn = this._drawnNote();
        const conns = this._connCount();
        const layers = ', ' + this._layerCount(this._layerRefs().length) + (conns > 1 ? ' on ' + conns + ' connections' : '')
            + (this.pixelBytes ? ', ' + mib(this.pixelBytes) + ' of 16 MiB pixels' : '');
        if (this.layoutTheme) return this.label + ' on' + mode + ': ' + name + ' theme' + layers + demo + drawn;
        const theme = THEMES[this.themeName] ? THEMES[this.themeName].name : this.themeName;
        const auto = this.setting('hudTheme') === 'auto' ? ' (Auto)' : '';
        return this.label + ' on' + mode + ': ' + name + ' layout, ' + theme + ' theme' + auto + layers + demo + drawn;
    }

    _status() {
        // the Waze map's state rides along while that setting is on (and redraws the page's Map tab when it changes)
        const s = this.statusText() + (this.waze && (this.mapAlways || this.setting('mapInTheme') === true) ? '; Waze: ' + this.waze.info().text : '') +
            (this.wx && this.wx.wanted ? '; Weather: ' + this.wx.info() : '');
        if (s === this.lastStatus) return;
        this.lastStatus = s;
        this.statusListeners.forEach((fn) => { try { fn(s); } catch (e) { this.log.warn('status listener: ' + e); } });
    }

/* ---------------- theme, units, values ---------------- */

    _themeName() {
        if (this.layoutTheme) return this.layoutTheme;
        const t = this.setting('hudTheme');
        if (t !== 'auto') return t;
        return sun.isNight(Date.now(), ...this._sunPlace()) ? 'night' : this.setting('dayTheme');
    }

    /** the sun down at the place _sunPlace() gives */
    _isNight() { return sun.isNight(Date.now(), ...this._sunPlace()); }

    /** "@night" for the layout now: a layout's "nightSetting" (Zeiger 0.49.0, Concours' Lighting) names a setting that
     *  holds it at "day" or "night"; "auto" (or none) follows the sun, as before. */
    _layoutNight() {
        const v = this.nightKey ? this.setting(this.nightKey) : null;
        return v === 'night' ? true : v === 'day' ? false : this._isNight();
    }

    /** Night colours now: Cluster Themes' "nightDim" on Auto, a theme of the layout's own, and the sun down. */
    _nightDim() {
        if (!this.ctx.settings.item('nightDim') || this.setting('nightDim') !== 'auto' || !this.layoutTheme) return false;
        return sun.isNight(Date.now(), ...this._sunPlace());
    }

    /** Start the shift-light test: the rpm the lights, bars and readouts see climbs to the shift point and holds there
     *  (about 4 s). Only while the car stands (or on demo data). Returns false when it can't run now. */
    testShift() {
        const d = this.car.data(), sp = d.speed;
        if (isNum(sp) && sp > 3 && !d.demo) return false;
        this.testAt = Date.now();
        this.log.info('shift-light test');
        return true;
    }
    shiftTesting() { return this.testAt !== null; }

    /** The test's rpm now, or null when no test runs (it ends by itself). */
    _testRpm(now) {
        if (this.testAt === null) return null;
        const t = now - this.testAt;
        if (t > TEST_CLIMB_MS + TEST_HOLD_MS || t < 0) { this.testAt = null; return null; }
        const top = this._shiftPointRaw() + 200;
        return TEST_FROM + (top - TEST_FROM) * Math.min(1, t / TEST_CLIMB_MS);
    }
    _shiftPointRaw() { return this.score.shiftPoint(this.car.data().oil).rpm; }

    /* ---------- the start animation ("intro", Zeiger addition; the header's "Start animation") ---------- */

    /** The start animation of layout `name`: its own "intro", else hud/intros/<name>.json; null without one. */
    _introSpec(name, layout) {
        let s = layout.intro;
        if (!s) { try { s = hudData.json('intros/' + name + '.json'); } catch (e) { s = null; } }
        return s && isNum(s.ms) && s.ms > 0 ? s : null;
    }

    _introMoving() { const v = this.car.data().speed; return isNum(v) && v > INTRO_STILL_KMH; }

    /** A black fill under the layout (every other widget one z up), so a fading or moving backdrop never shows BMW's own
     *  cluster through it: [x, y, w, h], or true for the whole display. An effect layer: no pixel memory. */
    _introUnderlay(layout, r) {
        const [x, y, w, h] = Array.isArray(r) ? r : [0, 0, this.size[0], this.size[1]];
        const under = { id: '_introUnder', type: 'fill', color: [1, 1, 1, 255], class: 'content', z: 0, x, y, w, h };
        return Object.assign({}, layout, { widgets: [under].concat(layout.widgets.map((wd) => Object.assign({}, wd, { z: (wd.z || 0) + 1 }))) });
    }

    /** Keyframes [[ms, value], ...] at ms t (from the animation's start): straight between them, held at the ends. */
    _introAt(keys, t, val) {
        if (t <= keys[0][0]) return val(keys[0]);
        let i = 0;
        while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
        if (i === keys.length - 1) return val(keys[i]);
        const a = val(keys[i]), b = val(keys[i + 1]);
        if (!isNum(a) || !isNum(b)) return isNum(a) ? a : b;
        return a + (b - a) * (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]);
    }

    /** The value the start animation gives `name` now (a measure: rpm, speed, fuel, oil, coolant, boost, brakeG, econEco,
     *  econLoad, ...), from its "values" keyframes ("live": the car's own, live(); "shift" / "shift-500": the shift point,
     *  or that far from it); undefined when it sets none, or past a last "live" key. */
    _introValue(name, live) {
        const I = this.intro, keys = I && I.spec.values && I.spec.values[name];
        if (!Array.isArray(keys) || !keys.length) return undefined;
        const t = Date.now() - I.at;
        if (t >= keys[keys.length - 1][0] && keys[keys.length - 1][1] === 'live') return undefined;
        return this._introAt(keys, t, (k) => {
            const v = k[1];
            if (v === 'live') return live();
            if (typeof v === 'string' && v.indexOf('shift') === 0) return this._shift().rpm + (Number(v.slice(5)) || 0);
            return v;
        });
    }

    _introScripted(name) { const I = this.intro; return !!(I && I.spec.values && I.spec.values[name]); }

    /** The text the start animation shows in widget w now ("test": its self-test string, "live": its own value), else
     *  undefined: steps [[ms, "text"], ...], each shown from its ms on (typewriter lines, counters). */
    _introText(w) {
        const I = this.intro, keys = I && I.spec.texts && I.spec.texts[w.id];
        if (!Array.isArray(keys) || !keys.length) return undefined;
        const t = Date.now() - I.at;
        let k = keys[0];
        keys.forEach((q) => { if (q[0] <= t) k = q; });
        if (k[1] === 'live') return undefined;
        if (k[1] === 'test') return typeof w.test === 'string' ? w.test : undefined;
        return String(k[1]);
    }

    /** Every layer the layout made: { c, ref, image, ids } (ids: the widgets on it). */
    _introLayers() {
        const out = [];
        this.widgets.forEach((x) => {
            if (!x.c || !x.ref) return;
            let L = out.find((q) => q.c === x.c && q.ref === x.ref);
            if (!L) { L = { c: x.c, ref: x.ref, image: !!IMAGE_TYPES[x.w.type] && !x.asset && !x.tl, tex: !!x.asset, text: x.tl ? x : null, ids: [] }; out.push(L); }
            L.ids.push(x.w.id);
            if (x.w.pieceOf && L.ids.indexOf(x.w.pieceOf) < 0) L.ids.push(x.w.pieceOf);
        });
        return out;
    }

    /** Each tick while it plays: its end (or the car moving off), the image layers' opacity ("fade": "*" for every image
     *  layer times the lowest curve of the widgets on it), and once the moves ("move": the renderer slides the layer in). */
    _introTick(now) {
        const I = this.intro;
        if (!I) return;
        if (!this.car.data().demo && this._introMoving()) { this._introStop(); return; }
        if (!I.ready) {
            // the first frame held until every layer is shown (INTRO_WAIT_MS at most: then with some shown, else dropped)
            const refs = this._layerRefs();
            const shown = refs.filter((r) => { const st = this.layerStates.get(r.key); return st && st.state === 'shown'; }).length;
            const waited = now - I.made;
            if ((refs.length && shown === refs.length) || waited >= INTRO_WAIT_MS) {
                if (!shown) { this.log.info('start animation dropped: no layer shown ' + waited + ' ms after the layout was made'); this._introStop(); return; }
                I.ready = true;
                this.log.info('start animation: ' + shown + ' of ' + refs.length + ' layers shown ' + waited + ' ms after the layout was made');
            }
            I.at = now + I.lead; I.end = I.at + I.spec.ms;
            if (isNum(I.spec.test) && I.spec.test > 0) this.testUntil = I.at + I.spec.test;
        }
        if (now >= I.end) { this._introStop(); return; }
        if (!I.layers) I.layers = this._introLayers();
        const t = now - I.at, fade = I.spec.fade || {}, num = (k) => Math.max(0, Math.min(1, Number(k[1]) || 0));
        I.layers.forEach((L) => {
            if (!L.image && !L.tex && !L.text) return;  // effect layers keep theirs: the black backdrop stays black (a compressed picture fades)
            let a = Array.isArray(fade['*']) ? this._introAt(fade['*'], t, num) : 1, own = 1;
            L.ids.forEach((id) => { if (Array.isArray(fade[id])) own = Math.min(own, this._introAt(fade[id], t, num)); });
            a = Math.round(a * own * 100) / 100;
            if (a !== L.alpha && (L.alpha === undefined || Math.abs(a - L.alpha) >= 0.03 || a === 0 || a === 1)) {
                L.alpha = a;
                this._guard('intro fade', () => (L.text ? this._textAlpha(L.text, a) : L.tex ? L.c.uniform(L.ref, 'u_alpha', [a]) : L.c.set(L.ref, { opacity: a })));
            }
        });
        if (I.ready && !I.started) {        // the renderer's own clock runs a move: sent once the layers are shown
            I.started = true;
            const mv = I.spec.move || {}, lead = Math.max(0, I.at - now);
            Object.keys(mv).forEach((id) => {
                const L = I.layers.find((q) => q.ids.indexOf(id) >= 0), m = mv[id];
                if (!L || !Array.isArray(m.from)) return;
                const s = Math.round(lead + (m.at || 0)), e = s + (m.ms || 1000), f = m.from[0] + ',' + m.from[1] + ',0';
                this._guard('intro move', () => L.c.animate(L.ref, { anim: INTRO_ANIM, property: 'translate', keys: '0:' + f + ' ' + s + ':' + f + ' ' + e + ':0,0,0', loop: false, interp: 'linear' }));
                L.moved = true;
            });
        }
    }

    /** (0.57.0) A text layer faded by the start animation: its colour's alpha times a (a text layer has no opacity). */
    _textAlpha(x, a) {
        x.alpha = a === 1 ? undefined : a;
        x.last = null;                   // its next _update sends the colour with the alpha
        this._update(x, Date.now(), true);
    }

    /** The end (or the car moving off): every faded layer opaque again, every moved one at its place, the values live. */
    _introStop() {
        const I = this.intro;
        this.intro = null;
        if (this.testUntil > Date.now()) this.testUntil = 0;
        if (!I || !I.layers) return;
        I.layers.forEach((L) => this._guard('intro end', () => {
            if (L.alpha !== undefined && L.alpha !== 1) { if (L.text) this._textAlpha(L.text, 1); else if (L.tex) L.c.uniform(L.ref, 'u_alpha', [1]); else L.c.set(L.ref, { opacity: 1 }); }
            // a held zero move rather than a stop: a stopped animation may leave the layer where it was on the way
            if (L.moved) L.c.animate(L.ref, { anim: INTRO_ANIM, property: 'translate', keys: '0:0,0,0', loop: false, interp: 'step' });
        }));
    }

    /** A readout over its warning limit ("warnOil" C, "warnCoolant" C, "warnBoost" bar; 0 = off): which sensor, else null. */
    _warning(w) {
        if (this.intro) return null;         // the start animation's values are made up: no warning flashes for them
        const t = String(w.text || '');
        let id = null;
        if (t.indexOf('{{slot:') >= 0 && w.slot) id = (this.slotSensor(this.activeName, w.slot, this.layoutSlots) || {}).id;
        else if (t.indexOf('{{oil}}') >= 0) id = 'oil';
        else if (t.indexOf('{{coolant}}') >= 0) id = 'coolant';
        else if (t.indexOf('{{boost}}') >= 0) id = 'boost';
        return this._overLimit(id);
    }
    /** `id` (oil / coolant / boost) if that reading is over its warning limit now, else null. */
    _overLimit(id) {
        if (!WARN[id]) return null;
        const lim = this.setting(WARN[id]), v = this._raw(id);
        return isNum(lim) && lim > 0 && isNum(v) && v > lim ? id : null;
    }

    _barMax(w) { return Math.ceil(this.setting('redline') / 1000) * 1000 + ((w && w.over) || 0); }

    /** The shift point now ({ rpm, cold }) and whether the rpm is at or past it. */
    _shift() {
        const d = this.car.data();
        const sp = this.score.shiftPoint(d.oil);
        const rpm = isNum(this.rpmF) ? this.rpmF : d.rpm;
        sp.now = isNum(rpm) && rpm >= sp.rpm;
        sp.oilCold = isNum(d.oil) && d.oil < 80;
        return sp;
    }

    /** The sport display sends boost often now (BOOST_LIVE_MS): its last two values close together, the last one recent. */
    _fesBoostLive(now) {
        return isNum(this.boostFes) && now - this.boostFesAt < BOOST_LIVE_MS && this.boostFesGap < BOOST_LIVE_MS;
    }

    /** Boost in bar: the sport display's value while it comes often, else the engine unit's while fresh, else the sport
     *  display's while fresh, else null. Each source is logged the first time it is used. */
    _boost() {
        const now = Date.now();
        let v = null, src = null;
        if (this._fesBoostLive(now)) { v = this.boostFes; src = 'the sport display'; }
        else if (isNum(this.boostDme) && now - this.boostDmeAt < FRESH_MS) { v = this.boostDme; src = 'the engine unit'; }
        else if (isNum(this.boostFes) && now - this.boostFesAt < FRESH_MS) { v = this.boostFes; src = 'the sport display (now and then)'; }
        // each source once a run (they may take turns); not the sport display's very first value, which has no gap yet
        if (src && !this.boostSrcs.has(src) && !(src === 'the sport display (now and then)' && this.boostFesGap === Infinity)) {
            this.boostSrcs.add(src);
            const gap = this.boostFesGap;
            this.log.info('boost from ' + src + (isNum(gap) && gap !== Infinity ? ' (sport display every ' + gap + ' ms)' : ''));
        }
        return v;
    }

    /** A tyre's pressure ('p', bar) or temperature ('t', C) at corner FL FR RL RR; steady made-up values on the demo drive. */
    /** A TPMS pressure raw (0.1 x the car's unit, 65532 and up = none) in bar: by the car's unit when known, else by the
     *  unit whose plausible tyre pressures the value falls in (bar 0.5-6, psi 7-60, kPa 60-600; psi also means F). */
    _tyreBar(raw) {
        if (!isNum(raw) || raw < 0 || raw >= 65532) return null;
        const v = raw / 10, k = PRESS_TO_BAR[this.carUnits.press];
        if (k) return v * k;
        if (v >= 0.5 && v <= 6) return v;
        if (v >= 7 && v < 60) { this.carUnits.psiSeen = true; return v / 14.5038; }
        if (v >= 60 && v <= 600) return v / 100;
        return v;
    }

    /** A TPMS temperature raw (the car's degrees + 40, 65535 = none) in C (the car sends F when set to F). */
    _tyreC(raw) {
        if (!isNum(raw) || raw < 0 || raw >= 65535) return null;
        const v = raw - 40, f = this.carUnits.temp ? this.carUnits.temp === 'F' : this.carUnits.psiSeen;
        return f ? (v - 32) * 5 / 9 : v;
    }

    /** The shifter programme letter next to the gear: S or M from the M drive display, else from the gearbox status, else D. */
    _program(d) {
        const p = this.program || d.program;
        return p === 'S' || p === 'M' ? p : 'D';
    }

    /** That corner's pressure is under the "warnTyre" setting (bar; 0 or unset: never), not during the start animation. */
    _tyreLow(corner) {
        const lim = this.setting('warnTyre'), v = this._tyre('p', corner);
        return !this.intro && isNum(lim) && lim > 0 && isNum(v) && v < lim;
    }
    _tyre(kind, corner) {
        const v = this.tyres[kind][corner];
        if (isNum(v)) return v;
        if (!this.car.data().demo) return null;
        const rear = corner === 'RL' || corner === 'RR';
        return kind === 'p' ? (rear ? 2.5 : 2.3) : (rear ? 27 : 24);
    }

    /** A dial's scale: { max, ticks } in display units (speed: DIAL_SPEED by the units setting; rpm: "max", 8000). */
    _dialScale(w) {
        if (w.measure === 'speed') return DIAL_SPEED[this.setting('units') === 'us' ? 'us' : 'metric'];
        if (w.measure === 'rpm') { const max = w.max || 8000; return { max, ticks: max / 1000 }; }
        return { max: w.max || 1, ticks: w.ticks || 8 };
    }

    /** Peak hold for a gauge: the highest value of the last `hold` ms (true: 3 s), as 0..1. */
    _peakHold(x, v, now, hold) {
        const ms = hold === true ? 3000 : hold;
        if (!isNum(x.peakV) || v >= x.peakV || now - x.peakAt > ms) { x.peakV = v; x.peakAt = now; }
        return x.peakV;
    }

    /** One car sample: the g average (G_BAD, G_AVG_MS). */
    _gSample(d, t) {
        if (!isNum(d.gLong) || Math.abs(d.gLong) > G_BAD || (isNum(d.gLat) && Math.abs(d.gLat) > G_BAD)) return;
        this.gBuf.push([t, isNum(d.gLat) ? d.gLat : 0, d.gLong]);
        while (this.gBuf.length && t - this.gBuf[0][0] > G_AVG_MS) this.gBuf.shift();
        const n = this.gBuf.length;
        this.gSm = { lat: this.gBuf.reduce((a, s) => a + s[1], 0) / n, long: this.gBuf.reduce((a, s) => a + s[2], 0) / n, at: Date.now() };
    }

    /** Forget the G-meter's envelope, trail and bests (the page's Reset button, the demo / car switch). */
    resetG() {
        this.gEnv = new Array(G_SECTORS).fill(0);    // car frame: sector n at n * 7.5 degrees, atan2(long, lat)
        this.gBest = { left: 0, right: 0, accel: 0, brake: 0, total: 0 };
        this.gTrail = [];                            // [t, lat, long], newest first
        this.gEnvAt = Date.now();                    // changes when the envelope does (widgets resend it)
    }

    /** The G-meter's range in g: the setting, else the layout's "max", else 1.2. */
    _gRange(w) {
        const v = Number(this.setting('gRange'));
        return v > 0 ? v : (w && w.max) || 1.2;
    }

    /** The g every tick (car frame, lat + = left, long + = speeding up): the envelope, bests and trail. */
    _gTick(now) {
        const lat = this._raw('gLat'), lon = this._raw('gLong');
        if (!isNum(lat) || !isNum(lon)) return;
        const r = Math.sqrt(lat * lat + lon * lon), B = this.gBest;
        if (lat > B.left) B.left = lat;
        if (-lat > B.right) B.right = -lat;
        if (lon > B.accel) B.accel = lon;
        if (-lon > B.brake) B.brake = -lon;
        if (r > B.total) B.total = r;
        if (r > 0.05) {
            const n = Math.round(Math.atan2(lon, lat) / (2 * Math.PI) * G_SECTORS);
            for (let o = -G_SPREAD; o <= G_SPREAD; o++) {
                const i = ((n + o) % G_SECTORS + G_SECTORS) % G_SECTORS;
                const v = Math.round(r * Math.cos(o * 2 * Math.PI / G_SECTORS) * 50) / 50;
                if (v > this.gEnv[i]) { this.gEnv[i] = v; this.gEnvAt = now; }
            }
        }
        const secs = Number(this.setting('gTrail')), step = secs > 0 ? secs * 1000 / (G_TRAIL - 1) : 0;
        if (!step) { this.gTrail = []; return; }
        if (!this.gTrail.length || now - this.gTrail[0][0] >= step) {
            this.gTrail.unshift([now, lat, lon]);
            if (this.gTrail.length > G_TRAIL - 1) this.gTrail.length = G_TRAIL - 1;
        }
    }

    /** Screen signs for the G-meter: [sx, sy], drawn x = sx * lat, drawn y (down) = sy * long. */
    _gSigns(w) {
        const fx = (this.setting('gFlipLat') === true) !== !!(w && w.flipX), fy = (this.setting('gFlipLong') === true) !== !!(w && w.flipY);
        return [fx ? 1 : -1, fy ? 1 : -1];
    }

    /** What the page's G-meter tab shows: the g now, the trail and envelope as drawn, the bests, the range. */
    gState() {
        const S = this._gSigns(null), lat = this._raw('gLat'), lon = this._raw('gLong');
        return {
            x: isNum(lat) ? S[0] * lat : null, y: isNum(lon) ? S[1] * lon : null,
            trail: this.gTrail.map((p) => [S[0] * p[1], S[1] * p[2]]), env: this._gEnvDrawn(S),
            best: this.gBest, max: this._gRange(null), live: isNum(lat) && isNum(lon),
        };
    }

    /** The envelope by drawn sector: sector m at m * 7.5 degrees counter-clockwise from + x, + y up. */
    _gEnvDrawn(S) {
        const out = new Array(G_SECTORS);
        for (let m = 0; m < G_SECTORS; m++) {
            const a = m * 2 * Math.PI / G_SECTORS;
            // drawn up vector u = (sx * lat, -sy * long), so the car's direction is (sx cos a, -sy sin a)
            const n = Math.round(Math.atan2(-S[1] * Math.sin(a), S[0] * Math.cos(a)) / (2 * Math.PI) * G_SECTORS);
            out[m] = this.gEnv[((n % G_SECTORS) + G_SECTORS) % G_SECTORS];
        }
        return out;
    }

    /** The cruise control's sources (CRUISE_SOURCES) on each instance our config lists; whatever comes goes to _cruiseIn. */
    _cruiseWatch() {
        const sig = this.ctx.signals;
        if (!sig || typeof sig.watch !== 'function') return;
        CRUISE_SOURCES.forEach((s) => {
            const short = s.iface.split('.').pop(), insts = typeof sig.instances === 'function' ? sig.instances(s.iface) : ['1'];
            insts.forEach((inst) => {
                const h = {};
                s.names.forEach((f) => { h[f] = (v) => this._guard('cruise', () => this._cruiseIn(s.key, v)); });
                Promise.resolve(sig.watch(s.iface, inst, h, this.log))
                    .then((res) => this.log.info('cruise: ' + short + ' instance ' + inst + ': ' + (res && res.error ? res.error : 'subscribed')))
                    .catch((e) => this.log.info('cruise: ' + short + ' instance ' + inst + ': ' + e));
            });
        });
    }

    /**
     * (0.88.6) DisplayDataServer's functionalLibraryData (key: dds2 / dds). Only its cruise part is read; the enums may
     * come as names or numbers. DisplayDataServer2: ldmSetSpeed.ldmSetSpeedColour (1 / ACTIVE_GREEN holding,
     * 2 / INACTIVE_GREY ready, 0 off) and ldmSetSpeedValue (1-399). DisplayDataServer: ldmSymColor (1 active, 2 overridden
     * by the throttle, 4 critical: holding; 3 standby, 5 brake only: ready; 0 off), cruiseCtrlSpeedHUD (65535: none),
     * ldmSym (the symbol: ACC / DCC / ..), activeCruiseControl.symbolACC and .bars (the ACC and its distance).
     */
    _cruiseIn(key, v) {
        if (!v || typeof v !== 'object') return;
        const get = (o, name) => {   // a member by name at any depth, case ignored (the struct's nesting is not known)
            if (!o || typeof o !== 'object' || Buffer.isBuffer(o)) return undefined;
            const want = name.toLowerCase();
            for (const k of Object.keys(o)) if (k.toLowerCase() === want) return o[k];
            for (const k of Object.keys(o)) { const r = get(o[k], name); if (r !== undefined) return r; }
            return undefined;
        };
        const en = (x, names) => {   // an enum: its number, or its name's index in names (by the name's end)
            if (typeof x === 'number') return x;
            if (typeof x === 'boolean') return +x;
            if (typeof x !== 'string') return null;
            if (/^\d+$/.test(x)) return +x;
            const u = x.toUpperCase(), i = names.findIndex((n) => n && (u === n || u.endsWith('_' + n) || u.endsWith(n)));
            return i >= 0 ? i : null;
        };
        const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && /^\d+(\.\d+)?$/.test(x) ? +x : null);
        let c = null;
        if (key === 'dds2') {
            const col = en(get(v, 'ldmSetSpeedColour'), ['OFF', 'ACTIVE_GREEN', 'INACTIVE_GREY']), val = num(get(v, 'ldmSetSpeedValue'));
            if (col === null && val === null) return;
            c = { state: col === 1 ? 'on' : col === 2 ? 'rdy' : 'off', set: val !== null && val >= 1 && val <= 399 ? Math.round(val) : null };
        } else {
            const col = en(get(v, 'ldmSymColor'), ['LDM_OFF', 'LDM_ACTIVE', 'LDM_UEBERTRETEN', 'LDM_STANDBY', 'LDM_CRITICAL', 'LDM_BRAKE_ONLY']);
            const val = num(get(v, 'cruiseCtrlSpeedHUD')), sym = get(v, 'ldmSym'), acc = get(v, 'activeCruiseControl');
            if (col === null && val === null) return;
            c = { state: col === 1 || col === 2 || col === 4 ? 'on' : col === 3 || col === 5 ? 'rdy' : 'off',
                set: val !== null && val >= 1 && val < 1000 ? Math.round(val) : null };
            const sa = acc && get(acc, 'symbolACC'), bars0 = acc && get(acc, 'bars'), bars = bars0 !== undefined && bars0 !== null ? bars0 : get(v, 'accBarsHUD');   // (0.90.6) the car's log names accBarsHUD (no ?? on the car's Node 8)
            const symAcc = typeof sa === 'string' && !/^\d+$/.test(sa) ? (/OFF$/i.test(sa) ? 0 : 1) : en(sa, ['LDM_CAR_OFF']);
            const nb = typeof bars === 'string' ? (/(\d)\D*$/.exec(bars) || [])[1] : bars;
            c.acc = (symAcc !== null && symAcc !== 0) || (typeof sym === 'string' && /ACC|DCC/i.test(sym));
            if (isNum(+nb) && +nb >= 1 && +nb <= 6) c.dist = Math.min(4, Math.round(+nb));
            c.sym = sym;
        }
        // (0.90.6, car log Dec 16 2026) after the brake the car says standby with cruiseCtrlSpeedHUD 65535: the set speed
        // is kept (BMW shows it grey); off forgets it
        if (!this.cruiseSet) this.cruiseSet = {};
        if (c.state === 'off') this.cruiseSet[key] = null;
        else if (isNum(c.set)) this.cruiseSet[key] = c.set;
        else if (c.state === 'rdy' && isNum(this.cruiseSet[key])) c.set = this.cruiseSet[key];
        if (!this.cruiseSrc) this.cruiseSrc = {};
        this.cruiseSrc[key] = { c, at: Date.now() };
        const text = key + ' ' + c.state + ' set ' + c.set + (key === 'dds' ? ' sym ' + c.sym + ' acc ' + c.acc + ' bars ' + c.dist : '');
        if (text !== (this.cruiseText || {})[key]) {
            (this.cruiseText = this.cruiseText || {})[key] = text;
            if ((this.cruiseLogs = (this.cruiseLogs || 0) + 1) <= 400) this.log.info('cruise: ' + text);
        }
    }

    /** The cruise control now: { on, active, set, dist (null: no ACC) } or null; ACC on at 130, distance 3 in demo. */
    _cruiseNow() {
        // DisplayDataServer2 while it answers (10 s), else the older one; on: a set speed and not off
        const src = this.cruiseSrc || {}, fresh = (k) => src[k] && Date.now() - src[k].at < 10000 ? src[k].c : null;
        const c = fresh('dds2') || fresh('dds'), old = fresh('dds');
        if (c && c.state !== 'off' && (isNum(c.set) || c.state === 'rdy'))   // ready: with no set speed known too
            return { on: true, active: c.state === 'on', set: c.set, acc: !!(old && old.acc), dist: old && isNum(old.dist) ? old.dist : null };
        if (!c && this.car.data().demo) return { on: true, active: true, set: 130, acc: true, dist: 3 };
        return null;
    }

    _raw(name) {
        // the start animation's value, if it sets one (rpm: already in rpmF); its "live" keys read on, past this
        if (this.intro && name !== 'rpm' && !this.introLive) {
            this.introLive = true;
            let v;
            try { v = this._introValue(name, () => this._raw(name)); } finally { this.introLive = false; }
            if (v !== undefined) return v;
        }
        // (0.66) where the yellow and red zones start now (rpm): the settings', lower while the oil is cold (_zones), for
        // widgets that draw the zones live (Horizon's rev counter: an arc from the scale's end back to the zone's start)
        if (name === 'zoneRed' || name === 'zoneYellow') return this._zones()[name === 'zoneRed' ? 'red' : 'yellow'];
        // the speed limit the camera reads (km/h; null: no sign), 80 in demo
        if (name === 'speedLimit') return isNum(this.speedLimit) ? this.speedLimit : this.car.data().demo ? 80 : null;
        // no overtaking (1 while the camera reads the sign, else 0; 1 in demo), the supplementary plate's code (null: none)
        if (name === 'noPassing') return this.noPassing === true || (this.noPassing === undefined && this.car.data().demo) ? 1 : 0;
        if (name === 'signPlate') return isNum(this.signPlate) ? this.signPlate : null;
        // (0.91) the parking brake (1 while on, else 0; null: the car sends neither field) from the reads the Car test
        // already makes (statusParkingBrake, statusContactHandBrake), and Auto Hold: null until its field is known
        if (name === 'parkBrake') { const e = this._cdRead('epb'), h = this._cdRead('hb'); return e.on === true || h.on === true ? 1 : e.on === false || h.on === false ? 0 : null; }
        if (name === 'autoHold') return null;
        // the next limit (km/h) while it differs from the present one (100 in demo), and 1 while it shows
        if (name === 'nextLimit') {
            const d = this.car.data().demo, now = isNum(this.speedLimit) ? this.speedLimit : d ? 80 : null;
            const n = isNum(this.nextLimit) ? this.nextLimit : this.nextLimit === undefined && d ? 100 : null;
            return isNum(n) && n !== now ? n : null;
        }
        if (name === 'nextLimitOn') return isNum(this._raw('nextLimit')) ? 1 : 0;
        // (0.81.0) the car ahead: its gap (m), the time gap (s, from LEAD_MIN_KMH), the closing speed (km/h, + closing), 1
        // while one is seen; demo: 32 m
        if (name === 'leadGap' || name === 'leadTime' || name === 'leadRel' || name === 'leadOn') {
            const L = this._leadNow();
            if (name === 'leadOn') return L ? 1 : 0;
            if (!L) return null;
            if (name === 'leadGap') return L.gap;
            if (name === 'leadRel') return L.rel;
            const kmh = this.car.data().speed;
            return isNum(kmh) && kmh >= LEAD_MIN_KMH ? Math.min(9.9, L.gap / (kmh / 3.6)) : null;
        }
        // the cruise control (0.50.6): ACC holding / ready (1 + the distance bars lit), a plain cruise control holding /
        // ready (1), ACC's unlit bars (1 while ACC shows)
        if (CRUISE_RAW[name] === true) {
            const c = this._cruiseNow(), acc = !!(c && (c.acc || isNum(c.dist)));
            if (!c) return 0;
            if (name === 'accOn') return acc && c.active ? 1 + (c.dist || 0) : 0;
            if (name === 'accRdy') return acc && !c.active ? 1 + (c.dist || 0) : 0;
            if (name === 'accBars') return acc ? 1 : 0;
            if (name === 'ccOn') return !acc && c.active ? 1 : 0;
            return !acc && !c.active ? 1 : 0;
        }
        // the end of no overtaking: 1 for NO_PASS_END_MS after the restriction ends
        if (name === 'noPassEnd') return this.noPassEndAt && Date.now() - this.noPassEndAt < NO_PASS_END_MS ? 1 : 0;
        if (name === 'boost') return this._boost();
        if (CLOCK_RAW[name] === true) {
            const t = this._now(), h = t.getHours(), m = t.getMinutes(), sec = typeof t.getSeconds === 'function' ? t.getSeconds() : 0;
            if (name === 'clockH') return (h % 12) + m / 60;
            if (name === 'clockM') return m + sec / 60;
            return sec;
        }
        if (name === 'gLat' || name === 'gLong') {
            // the 150 ms average while samples come in; else the car's last reading, unless it is a bad one
            if (this.gSm && Date.now() - this.gSm.at < 1000) return name === 'gLat' ? this.gSm.lat : this.gSm.long;
            const g = this.car.data()[name];
            return isNum(g) && Math.abs(g) <= G_BAD ? g : null;
        }
        // braking, g: the longitudinal g while it slows the car (as the G-meter's best braking), else 0 (Apex's BRAKE bar)
        if (name === 'brakeG') { const v = this._raw('gLong'); return isNum(v) ? Math.max(0, -v) : null; }
        // accelerating, g: the longitudinal g while it speeds the car up, else 0 (Apex's ACCEL bar, Zeiger 0.36.0)
        if (name === 'accelG') { const v = this._raw('gLong'); return isNum(v) ? Math.max(0, v) : null; }
        if (name === 'intake') {
            if (isNum(this.intakeDme) && Date.now() - this.intakeDmeAt < 10000) return this.intakeDme;
            return this.car.data().demo ? 31 : null;
        }
        if (name === 'rpm' && isNum(this.rpmF)) return this.rpmF;
        if (name === 'hvSoc') return isNum(this.hvSoc) && Date.now() - this.hvSocAt < HV_STALE_MS ? this.hvSoc : this.car.data().demo ? 64 : null;
        if (name === 'fuel' || name === 'range' || name === 'ambient') {
            // the kit's demo drive has none of these: made-up but steady values while it runs
            const demo = this.car.data().demo;
            if (name === 'fuel') {
                if (isNum(this.fuelObd) && Date.now() - this.fuelObdAt < FUEL_STALE_MS) return this.fuelObd / 100;
                return isNum(this.fuelL) ? Math.min(1, this.fuelL / this._tankLitres()) : demo ? 0.62 : null;
            }
            if (name === 'range') return isNum(this.rangeKm) ? this.rangeKm : demo ? 368 : null;
            return isNum(this.ambient) ? this.ambient : demo ? 24 : null;
        }
        // (0.73) power in kW and torque in Nm (Horizon's small rings): from the crank torque, else the sport display's %
        // of the engine's peak
        if (name === 'powerHp') { const kw = this._raw('powerKw'); return isNum(kw) ? kw * 1.341 : null; }   // (0.73: the power ring in hp)
        // (0.76, Corsa's right rings) the trip computer's average consumption (l/100 km; KombiIF statusBordcomputerAverage,
        // read in the 0.58 car test) and the average moving speed (km/h)
        if (name === 'consAvg') {
            const d = this.cdata && this.cdata.avg, x = d && d.v && typeof d.v === 'object' ? d.v.consumptionAverage1BC1 : null;
            if (isNum(x) && x < 65535) return x / 10;
            return this.car && this.car.data().demo ? 7.4 : null;
        }
        if (name === 'avgSpeed') return this._avgSpeed();
        // (0.83.0, VFD's BC window) the average fuel use, l/100 km; (0.91.1, the user: as the car shows it) the car's trip
        // computer's first, ours from the fuel rate (once it has 1 km) only while the car sends none
        if (name === 'consTrip') {
            const car = this._raw('consAvg');
            if (isNum(car)) return car;
            if (this.fuelKm >= 1) return Math.min(99.9, this.tripFuelL / this.fuelKm * 100);
            return null;
        }
        // the consumption now: a number, or the first number in the car's message; 0.1 l/100 km (a guess: KombiIF's
        // average's scale); past 99 l/100 km, or none: the average instead
        if (name === 'consNow') {
            // (0.76.1) first the engine unit's fuel rate: l/100 km while moving, the l/h itself under 5 km/h (idle)
            if (isNum(this.rateLph) && Date.now() - this.rateAt < RATE_STALE_MS) {
                const kw = this._raw('powerKw');
                const lph = isNum(kw) && isNum(this.rateKw) ? Math.max(0, this.rateLph + CONS_KW_LPH * (kw - this.rateKw)) : this.rateLph;
                const kmh = this._raw('speed'), v = Math.min(99, isNum(kmh) && kmh >= 5 ? lph / kmh * 100 : lph);
                // (0.77.2) glided toward it by the time since the last call, so the pointer moves every frame, not in steps
                const t = Date.now(), c = this.consGlide, dt = c ? t - c.at : Infinity;
                const out = c && dt < 1500 ? c.v + (v - c.v) * (1 - Math.exp(-dt / CONS_GLIDE_MS)) : v;
                this.consGlide = { v: out, at: t };
                return out;
            }
            const d = this.cdata && this.cdata.consNow, v = d ? d.v : null;
            const n = isNum(v) ? v : v && typeof v === 'object' ? Object.keys(v).map((k) => v[k]).find((x) => isNum(x)) : null;
            if (isNum(n) && n >= 0 && n / 10 <= 99) return n / 10;
            if (this.car && this.car.data().demo) return 9.5;
            return this._raw('consAvg');
        }
        if (name === 'powerKw' || name === 'torqueNm') {
            const d = this.car.data();
            if (isNum(d.torque)) {
                const t = Math.max(0, d.torque), r = this._raw('rpm');
                return name === 'torqueNm' ? t : isNum(r) ? t * r / 9549 : null;
            }
            const pct = this._raw(name === 'powerKw' ? 'powerPct' : 'torquePct');
            return isNum(pct) ? pct / 100 * this._peak(name === 'powerKw' ? 'kw' : 'nm') : null;
        }
        if (name === 'torquePct' || name === 'powerPct') {
            // the car's own sport display % while it sends one, else from the crank torque and app.json
            // config.engine's peaks (an M40i makes 500 Nm, 285 kW)
            if (Date.now() - (this.sportAt || 0) < FRESH_MS) {
                const v = name === 'powerPct' ? this.sportPower : this.sportTorque;
                if (isNum(v)) return v;
            }
            const e = this.config.engine || {}, d = this.car.data();
            if (!isNum(d.torque)) return null;
            if (name === 'torquePct') return Math.max(0, d.torque) / (e.torqueNm || 500) * 100;
            return isNum(d.rpm) ? Math.max(0, d.torque) * d.rpm / 9549 / (e.powerKw || 285) * 100 : null;
        }
        if (name === 'econEco' || name === 'econLoad') {
            // the ECON bar (Zeiger addition, Vintage Cyan; the econometers of 80s dashes): the engine's load (torquePct)
            // about ECON_MID. econEco: how far under it, 0..1 (coasting, torque 0, is 1); econLoad: how far over it,
            // 0..1 (full torque is 1). Standing still (under 5 km/h) both are 0: idling isn't economical driving.
            const v = this.car.data().speed;
            if (!isNum(v) || v < 5) return 0;
            // x: -1 all green .. 0 the middle .. 1 all red
            let x = null;
            // (0.82.1) only the engine unit's fuel rate: the car's own "consumption now" (ResetLogic) gives nothing usable
            // (Dec 2 2026), and taken as it was, the bar sat still in the car ("doesn't work at all")
            const rateLive = isNum(this.rateLph) && Date.now() - this.rateAt < RATE_STALE_MS;
            const avg = this._raw('consAvg');
            if (rateLive && isNum(avg) && avg > 0) {
                const c = this._raw('consNow');
                if (isNum(c)) x = c <= avg ? -(avg - c) / avg : (c - avg) / ((ECON_FULL - 1) * avg);
            }
            if (x === null) {
                const nm = this._raw('torqueNm'), peak = this._peak('nm');
                if (!isNum(nm) || !(peak > 0)) return null;
                const load = Math.min(1, Math.max(0, nm / peak));
                x = load <= ECON_MID ? -(ECON_MID - load) / ECON_MID : (load - ECON_MID) / (1 - ECON_MID);
            }
            x = Math.max(-1, Math.min(1, x));
            return name === 'econEco' ? Math.max(0, -x) : Math.max(0, x);
        }
        if (name.indexOf('setupLevel:') === 0) { const s = this._setup(); return s ? SETUP_LEVEL[s[name.slice(11)]] || 0 : 0; }
        const d = this.car.data();
        return Object.prototype.hasOwnProperty.call(d, name) ? d[name] : null;
    }

    /** Where the red and orange marks start on a rev scale that ends at `max` rpm, as fractions 0..1: red from the
     *  redline, but always covering at least the last 500 rpm (the M40i's scale ends right at its 7000 redline),
     *  orange over the 700 rpm before the red. */
    _redMarks(max) {
        const redFrom = Math.min(this.setting('redline'), max - 500) / max;
        return [redFrom, redFrom - 700 / max];
    }

    /** The scale label nearest the value now: 'speed' (SPEED_SCALE index) or 'rpm' (thousands); null without data. */
    _nearMark(kind) {
        if (kind === 'rpm') { const r = this._raw('rpm'); return isNum(r) ? Math.round(r / 1000) : null; }
        const v = this._raw('speed');
        if (!isNum(v)) return null;
        const us = this.setting('units') === 'us';
        return Math.round(scaleFrac(us ? v * 0.621371 : v, SPEED_SCALE[us ? 'us' : 'metric']) * 8);
    }

    /** The setup rows for the drive mode now, or null before the car has said. */
    _setup() {
        if (!this.driveMode) return null;
        if (this.driveVariant === 'individual') return SETUP.individual;
        return SETUP[this.driveMode === 'sport' && this.driveVariant === 'plus' ? 'sportplus' : this.driveMode];
    }

    /** {{token}} -> display text. */
    _token(tok) {
        if (tok.indexOf('cd:') === 0) return this._cdText(tok.slice(3));
        const us = this.setting('units') === 'us';
        const fix = (v, n) => (isNum(v) ? v.toFixed(n) : '--');
        // {{is:<token>:<value>[:<shown>]}}: the value (or <shown>) while the token shows it, else nothing (Vintage 2's
        // P R N D S M, one letter each; 0.91: its drive mode window, {{is:mode:SPORT+:SPORTp}} as a token can't hold '+')
        if (tok.indexOf('is:') === 0) { const p = tok.split(':'); return (p.length === 3 || p.length === 4) && this._token(p[1]) === p[2] ? (p.length === 4 ? p[3] : p[2]) : ''; }
        // {{isnt:<token>:<value>[:<other>...]}}: the value unless the token shows it or one of the others (Apex's dim
        // selector letters, under the lit one: {{isnt:stage:D:S}} is a dim D, gone in D and in S)
        if (tok.indexOf('isnt:') === 0) { const p = tok.split(':'); if (p.length < 3) return ''; const v = this._token(p[1]); return p.slice(2).indexOf(v) >= 0 ? '' : p[2]; }
        if (tok.indexOf('slot') === 0 && tok.indexOf(':') > 0) {
            const kind = tok.slice(0, tok.indexOf(':')), sn = this.slotSensor(this.activeName, tok.slice(kind.length + 1), this.layoutSlots);
            if (kind === 'slot') return this.sensorValue(sn);
            if (kind === 'slotHead') return sn ? sn.head : '';
            // the heading with the unit, for a slot with no unit of its own: "FUEL %" (a temperature's ° is on its value)
            if (kind === 'slotHeadU') { const u = sn && !sn.suffix ? this.sensorUnit(sn) : ''; return sn ? sn.head + (u ? ' ' + u : '') : ''; }
            if (kind === 'slotUnit') return this.sensorUnit(sn);
            if (kind === 'slotSuffix') return sn && sn.suffix ? sn.suffix : '';
        }
        if (tok.indexOf('wx') === 0) return this._wxToken(tok);
        if (tok.indexOf('tyreP:') === 0) { const v = this._tyre('p', tok.slice(6)); return isNum(v) ? (us ? fix(v * 14.5038, 0) : fix(v, 1)) : '--'; }
        if (tok.indexOf('tyreT:') === 0) { const v = this._tyre('t', tok.slice(6)); return isNum(v) ? String(Math.round(us ? v * 9 / 5 + 32 : v)) : '--'; }
        if (tok.indexOf('dial:speed:') === 0) {     // a speed dial's label i ({{dial:speed:<i>}}): DIAL_SPEED's steps
            const D = DIAL_SPEED[us ? 'us' : 'metric'];
            return String(Math.round(D.max / D.ticks * Number(tok.slice(11))));
        }
        switch (tok) {
            case 'u:pressure': return us ? 'psi' : 'bar';
            case 'intake': { const v = this._raw('intake'); return fix(isNum(v) ? (us ? v * 9 / 5 + 32 : v) : v, 0); }
            case 'boostPeak': { const v = this.boostPeak; return us ? fix(isNum(v) ? v * 14.5038 : v, 1) : fix(v, 2); }
            case 'run': { const v = this.runs.shown(Date.now()); return isNum(v) ? v.toFixed(this.runs.state === 'run' ? 1 : 2) : '0.00'; }
            case 'runBest': { const v = this.runs.best[us ? 'us' : 'metric']; return v > 0 ? v.toFixed(2) : '-.--'; }
            case 'runState': return this.runs.word();
            case 'runLabel': return us ? '0-60 MPH' : '0-100 KM/H';
            case 'warm': { const o = this._raw('oil'); return isNum(o) ? (o < 80 ? 'WARMING UP' : 'ENGINE WARM') : ''; }
            case 'badge': return badges.text(this.setting('badge'), this.setting('badgeBMW') === true);
            case 'speed': { const v = this._raw('speed'); return fix(isNum(v) ? (us ? v * 0.621371 : v) : v, 0); }
            case 'u:speed': return us ? 'MPH' : 'KM/H';
            case 'oil': case 'coolant': { const v = this._raw(tok); return fix(isNum(v) ? (us ? v * 9 / 5 + 32 : v) : v, 0); }
            case 'boost': { const v = this._raw('boost'); return us ? fix(isNum(v) ? v * 14.5038 : v, 1) : fix(v, 2); }
            case 'u:boost': return us ? 'PSI' : 'BAR';
            case 'u:temp': return us ? '°F' : '°C';
            case 'u:speedLc': return us ? 'mph' : 'km/h';
            case 'u:distLc': return us ? 'mi' : 'km';
            case 'u:dist': return us ? 'MI' : 'KM';
            case 'avgSpeed': { const v = this._avgSpeed(); return fix(isNum(v) ? (us ? v * 0.621371 : v) : v, 0); }
            case 'range': { const v = this._raw('range'); return fix(isNum(v) ? (us ? v * 0.621371 : v) : v, 0); }
            case 'ambient': {
                const v = this._raw('ambient');
                if (!isNum(v)) return '--';
                const n = Math.round(us ? v * 9 / 5 + 32 : v);
                return (n > 0 ? '+' : '') + n;
            }
            case 'u:torque': return us ? 'lb-ft' : 'Nm';
            case 'powerHp': { const v = this._raw('powerHp'); return isNum(v) ? String(Math.round(v)) : '--'; }   // (0.73) hp in any units
            // (0.76) l/100 km, as the car's trip computer; (0.83.0) ours and now. (0.90.8) mpg (US) in US units, {{u:cons}}
            // names it; standing still (consNow is l/h then) 0 mpg
            case 'consAvg': case 'consTrip': case 'consNow': {
                const v = this._raw(tok);
                if (!isNum(v)) return '--';
                if (!us) return v.toFixed(1);
                const kmh = this._raw('speed');
                if (tok === 'consNow' && !(isNum(kmh) && kmh >= 5)) return '0.0';
                return (v > 0.1 ? Math.min(99.9, 235.215 / v) : 99.9).toFixed(1);
            }
            case 'u:cons': return us ? 'mpg' : 'l/100';
            case 'power': {          // kW from the crank torque and rpm; hp in US units
                const d = this.car.data(), rpm = this._raw('rpm');
                if (!isNum(d.torque) || !isNum(rpm)) return '--';
                const kw = Math.max(0, d.torque) * rpm / 9549;
                return String(Math.round(us ? kw * 1.341 : kw));
            }
            case 'hvSoc': { const v = this._raw('hvSoc'); return isNum(v) ? String(Math.round(v)) : '--'; }
            case 'fuelPct': { const v = this._raw('fuel'); return isNum(v) ? String(Math.round(v * 100)) : '--'; }
            case 'ambientN': { const v = this._raw('ambient'); return isNum(v) ? String(Math.round(us ? v * 9 / 5 + 32 : v)) : '--'; }
            // (0.90.2) the outside temperature split at ICE_C (3 °C, the car's own ice warning): {{ambientIce}} its value at or
            // under it, else empty; {{ambientMild}} over it, else empty (Apex: blue with a snowflake when it may freeze)
            case 'ambientIce': case 'ambientMild': {
                const v = this._raw('ambient');
                if (!isNum(v)) return tok === 'ambientMild' ? '--' : '';
                return (v <= ICE_C) === (tok === 'ambientIce') ? String(Math.round(us ? v * 9 / 5 + 32 : v)) : '';
            }
            case 'torque': { const v = this._raw('torque'); return fix(isNum(v) ? (us ? v * 0.737562 : v) : v, 0); }
            case 'torquePct': case 'powerPct': { const v = this._raw(tok); return isNum(v) ? String(Math.min(100, Math.round(v))) : '--'; }
            case 'boostHi': return us ? '20' : '1.4';
            case 'boostMid': return us ? '10' : '0.7';
            case 'ampmLc': return this._token('ampm').toLowerCase();
            case 'gLat': case 'gLong': case 'brakeG': case 'accelG': { const v = this._raw(tok); return isNum(v) ? Math.abs(v).toFixed(2) : '--'; }
            case 'gSide': case 'gFwd': {
                // the car's left / right (gFlipLat: its sign the other way round); brake on top doesn't change the words
                const v = this._raw(tok === 'gSide' ? 'gLat' : 'gLong');
                if (!isNum(v)) return '--';
                const a = Math.abs(v).toFixed(2);
                if (a === '0.00') return a;
                if (tok === 'gFwd') return a + (v > 0 ? ' ACC' : ' BRK');
                return a + ((v > 0) !== (this.setting('gFlipLat') === true) ? ' L' : ' R');
            }
            case 'gBest': return this.gBest.total > 0 ? this.gBest.total.toFixed(2) : '--';
            // (0.76) the g now, any direction ("0.31 G": Corsa's G-force ring)
            case 'gNow': { const a = this._raw('gLat'), b = this._raw('gLong'); return isNum(a) && isNum(b) ? Math.hypot(a, b).toFixed(2) + ' G' : '--'; }
            case 'gMax': return this._gRange(null).toFixed(1);
            case 'rpm': case 'rpm10': return isNum(this.rpmShown) ? String(this.rpmShown) : (tok === 'rpm' ? '--' : '----');
            case 'shiftAt': return String(this._shift().rpm);
            case 'lastShift': return this.score.last ? String(this.score.last.rpm) : '--';
            case 'lastGears': { const l = this.score.last; return l && l.from !== '?' ? l.from + ' > ' + l.to : ''; }
            case 'verdict': return this.score.last ? this.score.last.verdict : '';
            case 'shiftPrompt': return this._shift().now ? 'SHIFT' : '';
            case 'coldNote': {
                const sp = this._shift();
                if (!sp.oilCold) return '';
                return sp.cold ? 'COLD · LIMIT ' + sp.rpm : 'OIL COLD · GO EASY';
            }
            case 'gearnum': {
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                return isNum(d.gear) && d.gear > 0 ? String(d.gear) : (d.gear === 0 ? 'N' : '-');
            }
            case 'stage': {          // the selector letter alone: P R N, or D / S / M by the shifter programme
                const d = this.car.data();
                return d.stage === 'D' || (!d.stage && isNum(d.gear) && d.gear > 0) ? this._program(d) : (d.stage || '-');
            }
            case 'stageOrGear': {    // one glyph (Zeiger 0.61.0, Horizon): P R N, D or S, and the gear's number in manual (M)
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                if (d.stage !== 'D' && !(!d.stage && isNum(d.gear) && d.gear > 0)) return d.stage || '-';
                const p = this._program(d);
                return p === 'M' ? (isNum(d.gear) && d.gear > 0 ? String(d.gear) : 'M') : p;
            }
            case 'gearInM': {        // (0.82.0, Vintage's selector) the gear number in manual (M) only, else nothing
                const d = this.car.data();
                return this._token('stage') === 'M' && isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
            }
            case 'gearInD': {        // the gear number while driving, else nothing (the M "2D")
                const d = this.car.data();
                return (d.stage === 'D' || (!d.stage && isNum(d.gear))) && isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
            }
            // the speed limit the camera reads, '' while there's no sign (Zeiger 0.50.0)
            case 'speedLimit': { const v = this._raw('speedLimit'); return isNum(v) ? String(v) : ''; }
            case 'nextLimit': { const v = this._raw('nextLimit'); return isNum(v) ? String(v) : ''; }
            // (0.81.0) the car ahead, '' while none: the gap in m, the time gap in s (one decimal), the closing speed in km/h
            case 'leadGap': { const v = this._raw('leadGap'); return isNum(v) ? String(Math.round(v)) : ''; }
            case 'leadTime': { const v = this._raw('leadTime'); return isNum(v) ? v.toFixed(1) : ''; }
            case 'leadRel': { const v = this._raw('leadRel'); return isNum(v) ? (v > 0.5 ? '+' : '') + Math.round(v) : ''; }
            // the cruise control's set speed and its word, holding (On) or ready (Rdy), '' otherwise
            case 'cruiseOn': case 'cruiseRdy': case 'cruiseLabelOn': case 'cruiseLabelRdy': {
                const c = this._cruiseNow(), on = /On$/.test(tok);
                if (!c || c.active !== on) return '';
                if (/^cruiseLabel/.test(tok)) return (c.acc || isNum(c.dist) ? 'ACC' : 'CRUISE') + (on ? '' : '  READY');
                if (!isNum(c.set)) return '';
                // (0.90.8) the set speed in the car's display unit (a guess from its temperature / tyre units, as the
                // TPMS values): shown in ours
                const ct = this.carUnits || {}, carMph = ct.temp ? ct.temp === 'F' : !!ct.psiSeen;
                return String(Math.round(us && !carMph ? c.set * 0.621371 : !us && carMph ? c.set / 0.621371 : c.set));
            }
            case 'mode': case 'modeShort': {
                // the demo drive sends no drive mode: COMFORT there, so a theme's mode line shows on the bench (Zeiger)
                const m = this.driveMode || (this.car.data().demo ? 'comfort' : null);
                if (!m) return '';
                const base = m === 'sport' ? 'SPORT' : m === 'eco' ? 'ECO PRO' : 'COMFORT';
                const v = this.driveMode ? this.driveVariant : null;
                // {{modeShort}} (Zeiger addition): SPORT+, ECO PRO+, INDIVIDUAL, for a narrow box (Dark Moon's, beside BMW's gear box)
                if (tok === 'modeShort') return v === 'plus' ? base + '+' : v === 'individual' ? 'INDIVIDUAL' : base;
                return base + (v === 'plus' ? ' PLUS' : v === 'individual' ? ' INDIVIDUAL' : '');
            }
            case 'gear': {
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                const g = isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
                return d.stage === 'D' ? this._program(d) + g : g;
            }
            case 'time': case 'ampm': {
                const now = this._now();
                const h = now.getHours(), m = now.getMinutes();
                if (tok === 'ampm') return this.setting('clock') === '12h' ? (h < 12 ? 'AM' : 'PM') : '';
                if (this.setting('clock') === '24h') return pad2(h) + ':' + pad2(m);
                return ((h % 12) || 12) + ':' + pad2(m);
            }
            default:
                if (tok.indexOf('spd:') === 0) { const v = SPEED_SCALE[us ? 'us' : 'metric'][Number(tok.slice(4))]; return v === undefined ? '' : String(v); }   // speed scale labels
                if (tok.indexOf('temp:') === 0) { const c = Number(tok.slice(5)); return isNum(c) ? String(us ? Math.round((c * 9 / 5 + 32) / 10) * 10 : Math.round(c)) : '--'; }   // gauge labels: °F to the 10
                if (tok.indexOf('setup:') === 0) { const s = this._setup(); return s ? s[tok.slice(6)] || '' : '--'; }
                if (tok.indexOf('signal:') === 0) { const v = this._raw(tok.slice(7)); return isNum(v) ? (Math.round(v * 10) / 10).toString() : '--'; }
                return '{{' + tok + '}}';
        }
    }

    /** The fuel tank's size in litres: the "tankLitres" setting, else config.tankLitres (the car sends litres only). */
    _tankLitres() {
        const s = this.ctx.settings.item('tankLitres') ? this.setting('tankLitres') : null;
        return isNum(s) && s > 0 ? s : (this.config.tankLitres || 65);
    }

    /**
     * Local time. The head unit's clock runs on UTC (issues #6, #8: the clock 5 to 7 hours ahead), so the "timeZone"
     * setting wins (minutes from UTC, or a named zone that follows its own daylight saving: shared/tz.js;
     * TZ_AUTO = the unit's own), then config.utcOffsetMinutes.
     */
    /** Minutes from UTC of the clock shown (the timeZone setting, else the head unit's), or null: the head unit's own
     *  local time. (0.90.10) Also the Lab log's times (its lines are written in UTC). */
    utcOffset() {
        const setting = this.ctx.settings.item('timeZone') ? this.setting('timeZone') : TZ_AUTO;
        const zoned = tz.offset(setting);            // a fixed offset, or a named zone with its daylight saving
        const off = isNum(zoned) ? zoned : this.config.utcOffsetMinutes;
        return isNum(off) ? off : null;
    }

    _now() {
        const off = this.utcOffset();
        if (!isNum(off)) return new Date();
        const d = new Date(Date.now() + off * 60000);
        return { getHours: () => d.getUTCHours(), getMinutes: () => d.getUTCMinutes(), getSeconds: () => d.getUTCSeconds() };
    }

    /**
     * Where sunrise and sunset are worked out (the Auto theme, Night colours): config.location if a layout author set
     * one, else the middle of the zone the "timeZone" setting names (shared/tz.js), else the middle of the US.
     */
    _sunPlace() {
        const c = this.config.location;
        if (c && isNum(c.lat) && isNum(c.lon)) return [c.lat, c.lon];
        const setting = this.ctx.settings.item('timeZone') ? this.setting('timeZone') : TZ_AUTO;
        const p = tz.place(isNum(setting) && setting !== TZ_AUTO ? setting : this.config.utcOffsetMinutes);
        return p ? [p.lat, p.lon] : [tz.FALLBACK.lat, tz.FALLBACK.lon];
    }

    /** Today's weather (shared/weather.js, Zeiger addition): {{wxIcon}} the icon font's letter, {{wxText}} the day's
     *  weather in a word or two (or why there is none), {{wxLine}} "H 18°  L 7°   RAIN 40%", {{wxHi}} {{wxLo}} {{wxNow}}
     *  (° in the units setting), {{wxRain}} (%). Empty or -- while there's no forecast for today. */
    _wxToken(tok) {
        const t = this.wx && this.wx.wants('layout') ? this.wx.today() : null, us = this.setting('units') === 'us';
        const deg = (v) => (isNum(v) ? String(Math.round(us ? v * 9 / 5 + 32 : v)) : '--');
        switch (tok) {
            case 'wxIcon': return t ? t.icon : '';
            case 'wxText':
                if (t) return t.word;
                if (!this.wx || !this.wx.wants('layout')) return '';
                return this.wx.state === 'offline' ? 'NO INTERNET' : this.wx.state === 'error' ? 'NO FORECAST' : '';
            case 'wxLine': return t ? 'H ' + deg(t.hi) + '°  L ' + deg(t.lo) + '°' + (isNum(t.rain) ? '   RAIN ' + Math.round(t.rain) + '%' : '') : '';
            case 'wxHi': return deg(t && t.hi);
            case 'wxLo': return deg(t && t.lo);
            case 'wxNow': return deg(t && t.now);
            case 'wxRain': return t && isNum(t.rain) ? String(Math.round(t.rain)) : '--';
            default: return '--';
        }
    }

    /**
     * (0.58.0) A field under test read (a first guess, see _cdField): { got: the car sent it, on: true / false / null
     * for a lamp or brake, text: a reading for a value }. Keys: turnL, turnR, low, high, dipped, fog, hb, epb, dsc, avg, trip.
     */
    _cdRead(key) {
        const src = { turnL: this.cdata && !this.cdata.ind && this.cdata.ind2 ? 'ind2' : 'ind', turnR: this.cdata && !this.cdata.ind && this.cdata.ind2 ? 'ind2' : 'ind', high: 'lamp2', dipped: 'lamp2', fog: 'lamp1', epb: 'still' }[key] || key;
        const d = this.cdata && this.cdata[src];
        // the demo drive (the bench, a car that sends nothing yet): made-up states, so the layout can be seen
        if (!d && this.car && this.car.data().demo) {
            const blink = Math.floor(Date.now() / 500) % 2 === 0, demo = { turnL: blink, turnR: false, low: true, dipped: true, high: false, fog: false,
                hb: false, epb: false, daynight: false, dsc: 'on', avg: '7.4 l/100km', trip: '352 km', pedal: '18 %' };
            return key in demo ? { got: true, on: typeof demo[key] === 'boolean' ? demo[key] : null, text: String(demo[key]) } : { got: false, on: null, text: '' };
        }
        if (!d) return { got: false, on: null, text: '' };
        const v = d.v, m = (o, k) => (o && typeof o === 'object' ? o[k] : undefined), n = (x) => (isNum(x) ? x : CD_ENUM[x]);
        const any = (x, yes, no) => (yes.indexOf(x) >= 0 ? true : no.indexOf(x) >= 0 ? false : null);
        if (key === 'turnL' || key === 'turnR') {
            // either indicator field: lit while one of them says so
            const side = (o) => { const x = n(m(o && o.v, 'activeFunctionIndicateDirection')); return isNum(x) ? CD_BOTH.indexOf(x) >= 0 || (key === 'turnL' ? CD_LEFT : CD_RIGHT).indexOf(x) >= 0 : null; };
            const a = side(this.cdata.ind), b = side(this.cdata.ind2);
            return { got: true, on: a === true || b === true ? true : a === null && b === null ? null : false, text: '' };
        }
        if (key === 'daynight') { const x = n(m(v, 'dayNightChangeOver')); return { got: true, on: x === 2, text: x === 1 ? 'day' : x === 2 ? 'night' : 'raw ' + cdShort(d.raw) }; }
        if (key === 'pedal') { const x = m(v, 'actualValueAngleAcceleratorPedal'); return { got: true, on: null, text: isNum(x) ? Math.round(x * 0.025) + ' %' : 'raw ' + cdShort(d.raw) }; }
        if (key === 'low') { const x = n(m(v, 'statusLowBeam')); return { got: true, on: any(x, [1], [0]), text: String(x) }; }
        if (key === 'high') { const x = n(m(v, 'controlFunctionMainBeam')); return { got: true, on: any(x, [2, 5, 6, 7], [1]), text: String(x) }; }
        if (key === 'dipped') { const x = n(m(v, 'controlFunctionDippedBeamLeftHand')); return { got: true, on: any(x, [2, 3, 4, 5, 6], [1]), text: String(x) }; }
        if (key === 'fog') { const x = n(m(v, 'controlFunctionRearFogLamp')); return { got: true, on: any(x, [2, 3, 8, 9], [1, 4]), text: String(x) }; }
        if (key === 'hb') { const x = n(m(v, 'statusContactHandBrake')); return { got: true, on: any(x, [2], [1]), text: String(x) }; }
        if (key === 'epb') { const x = n(m(v, 'statusParkingBrake')); return { got: true, on: any(x, [1, 4], [0, 2]), text: String(x) }; }
        if (key === 'dsc') { const x = n(m(v, 'displayStatusDSC2')); return { got: true, on: isNum(x) ? x !== 0 : null, text: ({ 0: 'on', 1: 'OFF', 2: 'DTC', 4: 'MDM' })[x] || 'raw ' + cdShort(d.raw) }; }
        if (key === 'avg') { const x = m(v, 'consumptionAverage1BC1'); return { got: true, on: null, text: isNum(x) && x < 65535 ? (x / 10).toFixed(1) + ' l/100km' : 'raw ' + cdShort(d.raw) }; }
        if (key === 'trip') { const x = m(v, 'wayPassed'); return { got: true, on: null, text: isNum(x) && x < 65535 ? x + ' km' : 'raw ' + cdShort(d.raw) }; }
        return { got: true, on: null, text: cdShort(d.raw) };
    }

    /**
     * (0.58.0) The Car test layout's tokens: cd:on:<key> its word (CD_WORDS) while it is on, cd:off:<key> the word while
     * the car sent it and it is not on, cd:val:<key> its reading ("-" before any), cd:count the fields seen so far,
     * cd:missing the new fields the car has not sent.
     */
    _cdText(tok) {
        const p = tok.split(':');
        if (p[0] === 'count') return Object.keys(this.cdata || {}).length + ' of ' + CD_KEYS.length + ' new fields seen';
        // the new fields the car has not sent yet, by name
        if (p[0] === 'missing' && !Object.keys(this.cdata || {}).length && this.car && this.car.data().demo) return 'demo data: the new fields are made up';
        if (p[0] === 'missing') { const ms = CD_KEYS.filter((k) => !(this.cdata || {})[k]).map((k) => CD_NAMES[k] || k); return ms.length ? 'no data yet: ' + ms.join('  ') : 'every new field came'; }
        const r = this._cdRead(p[1] || '');
        const word = CD_WORDS[p[1]] || p[1] || '';
        if (p[0] === 'on') return r.on === true ? word : '';
        if (p[0] === 'off') return r.got && r.on !== true ? word : '';
        if (p[0] === 'val') return r.got ? r.text : '-';
        return '';
    }

    /**
     * (0.90.0) The layout with US unit words in its texts: a theme's own words outside {{tokens}} (KM/H, km/h, KM, km,
     * °C) become MPH, mph, MI, mi, °F; the values already follow the units setting (_token). l/100 km stays (the
     * consumption is l/100 km in any units). A text whose font lacks a letter keeps its words (logged once per build).
     */
    _unitLayout(layout) {
        const swap = (str) => str
            .replace(/KM\/H/g, 'MPH').replace(/[Kk]m\/h/g, 'mph').replace(/°C/g, '°F')
            .replace(/(100 ?)?\b(KM|km|Km)\b/g, (m0, per, u) => (per ? m0 : u === 'KM' ? 'MI' : 'mi'));
        // a font without the letters: the unit word left out (a temperature keeps its °), never a metric word by a US value
        const bare = (str) => str
            .replace(/\s*(KM\/H|[Kk]m\/h)/g, '').replace(/°C/g, '°')
            .replace(/(100 ?)?\s*\b(KM|km|Km)\b/g, (m0, per) => (per ? m0 : ''));
        const lit = (t, f) => String(t).split(/(\{\{[^}]*\}\})/).map((part, i) => (i % 2 ? part : f(part))).join('');
        const fits = (text, glyphs) => !!glyphs && !text.replace(/\{\{[^}]*\}\}/g, '').split('').some((ch) => !glyphs[ch]);
        const bared = [], kept = [];
        let n = 0;
        const widgets = layout.widgets.map((w) => {
            if ((w.type !== 'text' && w.type !== 'atext') || typeof w.text !== 'string') return w;
            const text = lit(w.text, swap);
            if (text === w.text) return w;
            let font = null;
            try { font = w.font ? textRaster.loadFont(w.font) : null; } catch (e) { font = null; }
            const glyphs = font && font.metrics && font.metrics.glyphs;
            if (fits(text, glyphs)) { n++; return Object.assign({}, w, { text }); }
            const short = lit(w.text, bare).trim();
            if (fits(short, glyphs)) { bared.push(w.id || w.text); return Object.assign({}, w, { text: short }); }
            kept.push(w.id || w.text);
            return w;
        });
        if (n || bared.length || kept.length) {
            this.log.info('US units: ' + n + ' text(s) changed' + (bared.length ? ', unit left out (font without the letters): ' + bared.join(', ') : '') +
                (kept.length ? ', kept: ' + kept.join(', ') : ''));
        }
        return Object.assign({}, layout, { widgets });
    }
    _resolve(template) { return String(template).replace(/\{\{([a-zA-Z0-9: ]+)\}\}/g, (_, t) => this._token(t)); }

    /* ---------------- layers ---------------- */

    /** A rebuild REBUILD_SOON_MS from now (Zeiger 0.41.0): settings changed together (Customise's Apply) make one. */
    /** (0.73) The engine's peak: 'kw' or 'nm', as learned from the car (engine.json), else app.json config.engine. */
    _peak(k) {
        if (this.peaks && isNum(this.peaks[k]) && this.peaks[k] > 0) return this.peaks[k];
        const e = this.config.engine || {};
        return k === 'kw' ? (e.powerKw || 285) : (e.torqueNm || 500);
    }

    /**
     * (0.73) One sample of the engine's peaks, at each sport display message (PEAK_MIN_PCT, PEAK_SAMPLES): the crank torque
     * (and with the rpm, the power) over the display's %. A peak that moved saves engine.json; one whose scale end changed
     * rebuilds a layout that shows it.
     */
    _learnPeaks() {
        const d = this.car.data(), tq = d.torque, rpm = this._raw('rpm');
        if (!isNum(tq) || tq <= 0) return;
        const h = this.peakHist || (this.peakHist = { kw: [], nm: [] });
        if (isNum(this.sportTorque) && this.sportTorque >= PEAK_MIN_PCT) h.nm.push(tq * 100 / this.sportTorque);
        if (isNum(this.sportPower) && this.sportPower >= PEAK_MIN_PCT && isNum(rpm)) h.kw.push(tq * rpm / 9549 * 100 / this.sportPower);
        const before = Object.keys(PEAK_SCALES).map((k) => this._look(k)).join('|');
        let changed = false;
        ['kw', 'nm'].forEach((k) => {
            const a = h[k];
            while (a.length > PEAK_SAMPLES) a.shift();
            if (a.length < PEAK_SAMPLES) return;
            const m = a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)], was = this.peaks[k];
            if (isNum(was) && Math.abs(m - was) / was < PEAK_SAVE_FRAC) return;
            this.peaks[k] = Math.round(m);
            changed = true;
        });
        if (!changed) return;
        const ends = this.peaks.ends || (this.peaks.ends = {});
        Object.keys(PEAK_SCALES).forEach((k) => { ends[k] = this._peakEnd(k, ends[k]); });
        if (Object.keys(PEAK_SCALES).map((k) => this._look(k)).join('|') !== before) {
            this.log.info('engine peaks: scale ends now ' + ends.hzPowerMax + ' hp, ' + ends.hzTorqueMax + ' Nm (shown at the next stop)');
            if (/^corsa/.test(this.activeName || '')) this.peakRebuild = true;
            this.peakSaveAt = 0;
        }
        const t = Date.now();
        if (t - (this.peakSaveAt || 0) < PEAK_SAVE_MS) { this.peakDirty = true; return; }
        this._peaksSave(t);
    }

    /** (0.74) engine.json written (_learnPeaks), at most once every PEAK_SAVE_MS. */
    _peaksSave(t) {
        this.peakSaveAt = t; this.peakDirty = false;
        this.log.info('engine peaks learned: ' + this.peaks.kw + ' kW, ' + this.peaks.nm + ' Nm');
        try { fs.writeFileSync(this.peaksFile, JSON.stringify(this.peaks)); } catch (e) { this.log.warn('engine peaks: cannot save ' + this.peaksFile + ' (' + e.message + ')'); }
    }

    /** (0.74) A scale end for the learned peak, kept where it was unless the peak clearly left it (PEAK_END_*). */
    _peakEnd(key, was) {
        const l = PEAK_SCALES[key], pk = key === 'hzPowerMax' ? this._peak('kw') * 1.341 : this._peak('nm');
        const fit = l.find((v) => v >= pk) || l[l.length - 1];
        if (!isNum(was) || l.indexOf(was) < 0) return fit;
        if (pk > was * (1 + PEAK_END_OVER)) return fit;                      // the peak is past the end: up
        const below = l[l.indexOf(was) - 1];
        if (isNum(below) && pk < below * (1 - PEAK_END_UNDER)) return fit;   // well under the end below: down
        return was;
    }

    /** (0.74) A new scale end waiting (_learnPeaks): the layout made again once the car stands, not while it drives. */
    _peakRebuildCheck() {
        if (!this.peakRebuild) return;
        if (!/^corsa/.test(this.activeName || '')) { this.peakRebuild = false; return; }
        const v = this._raw('speed');
        if (!isNum(v) || v > PEAK_STILL_KMH) return;
        this.peakRebuild = false;
        this._rebuildSoon();
    }

    _rebuildSoon() {
        if (this.rebuildT) return;
        this.rebuildT = setTimeout(() => { this.rebuildT = null; this._rebuild(); }, REBUILD_SOON_MS);
    }

    _rebuild() {
        const t0 = Date.now();
        this._guard('rebuild', () => this._rebuildInner());
        this._slow('theme rebuild', Date.now() - t0);
        // a rebuild that failed half way: nothing of the layout before left on cluster-render
        if (this.oldPending) this._dropOld(this.oldPending, null);
        if (this.keep) { this.keep.forEach((s) => s.c.drop(s.ref)); this.keep = null; }
        this._status();
    }

    /** Whether the old theme can stay up while the new one is made (HOLD_* above): pixel memory and layer counts.
     *  (0.90.8) stay (ci:ref -> true): the same theme again, the layers kept are in the plan already, so of the old only
     *  the going count (Apex Clean -> Sport counted its GPU bars twice and put up the curtain, car test Dec 16 2026). */
    _canHold(old, plan, oldPx, stay) {
        if (this.noHold || this.target !== 'panel' || !old.refs.length || this.curtain) return false;
        if (stay) {
            oldPx = 0;
            old.sheets.forEach((x) => { if (x.ref && !stay[x.ci + ':' + x.ref]) oldPx += x.w * x.h * 8; });
            old.own.forEach((o) => { if (!stay[o.ci + ':' + o.ref] && IMAGE_TYPES[o.w.type] && !o.tl) oldPx += this._ownPx(o.w); });
            old = Object.assign({}, old, { refs: old.refs.filter((r) => !stay[r.key]), assets: (old.assets || []).filter((a) => !a.lk || !stay[a.lk]) });
        }
        let px = 0;
        plan.forEach((e) => {
            if (e.kind === 'sheet') px += e.w * e.h * 8;
            else if (IMAGE_TYPES[e.w.type] && !e.text) px += this._ownPx(e.w);
        });
        if ((oldPx || 0) + px + this._atlasBytes() > PIXEL_BYTES * HOLD_PX_FRAC) return false;
        const per = {};
        old.refs.forEach((r) => { per[r.ci] = (per[r.ci] || 0) + 1; });
        this._connCounts(plan).forEach((k, ci) => { per[ci] = (per[ci] || 0) + k; });
        const all = Object.keys(per).reduce((a, k) => a + per[k], 0) + 2;     // + the guide hold, the curtain's room
        if (!(all <= HOLD_ALL_LAYERS && Object.keys(per).every((k) => per[k] <= HOLD_CONN_LAYERS))) return false;
        // (0.52.0) the assets too: cluster-render takes 16 a connection and 32 in all (a patched picture makes three);
        // the glyph atlases are kept across the change, so they count once
        const as = {};
        (old.assets || []).forEach((a) => { as[a.ci] = (as[a.ci] || 0) + 1; });
        this.atlases.forEach((a) => { as[a.ci] = (as[a.ci] || 0) + 1; });
        // (0.57.0) text layer fonts: each an asset, the ones there now and the plan's new ones
        const fk = {};
        this.tfonts.forEach((f, k) => { fk[k] = true; });
        plan.forEach((e) => { if (e.text) fk[e.conn + ':' + e.w.font] = true; });
        Object.keys(fk).forEach((k) => { const ci = k.split(':')[0]; as[ci] = (as[ci] || 0) + 1; });
        plan.forEach((e) => { if (e.kind !== 'sheet') { const k = this._ownAssets(e.w); if (k) { const ci = this._connOf(e.w); as[ci] = (as[ci] || 0) + k; } } });
        const allA = Object.keys(as).reduce((a, k) => a + as[k], 0);
        return allA <= ASSETS_ALL && Object.keys(as).every((k) => as[k] <= ASSETS_PER_CONN);
    }

    /** The assets an own layer makes: a compressed picture's texture (its first piece only), and a patched one's index and
     *  atlas; (0.87.0) a GPU bar's picture and table (uncounted, a hold from Vintage to Apex ran out of assets: Apex's
     *  font refused, four of its readouts missing). */
    _ownAssets(w) {
        if (this._segGpuOk(w)) return 2;
        if (w.type !== 'picture' || this.noEtc) return 0;
        const p = pictures.get(w.picture);
        if (!p || !p.etc || (w.crop && w.crop[0] + w.crop[1] > 0)) return 0;
        return 1 + (p.patch && !w.stretch ? 2 : 0);
    }

    /**
     * While the old theme is held: once the new theme's lowest connection (its pictures) is shown, the old go (or
     * HOLD_MAX_MS). (0.55.0) A car test: the old theme's numbers stayed over the new picture a second or two, the old
     * picture gone at once. The car draws a connection's layers over every layer of a lower one whatever their z (the
     * bench by z alone), so the hold's z lift covers the old only on the same connection; the texts are on another
     * one in every theme. So the old go as soon as the new pictures cover them, not when the new texts are in too.
     */
    _holdTick(now) {
        const h = this.held, refs = this._layerRefs();
        const isShown = (r) => { const st = this.layerStates.get(r.key); return st && st.state === 'shown'; };
        // (0.82.1, the user: on Corsa a ring picked in Customise showed over the old one for seconds, "as if broken") the
        // same theme again: an old layer goes as soon as a new layer over it shows, or at once when nothing new comes there,
        // instead of every old one waiting for the whole new layout (up to HOLD_MAX_MS) under the new layers
        if (h.partial) {
            const fresh = [], seen = {}, W = this.size[0], H = this.size[1];
            this.widgets.forEach((x) => {
                if (!x.ref || !x.c) return;
                const k = x.ci + ':' + x.ref;
                if (seen[k] || h.stay[k]) return;
                seen[k] = true;
                const r = x.sheet ? [x.sheet.x, x.sheet.y, x.sheet.w, x.sheet.h] : [x.w.x || 0, x.w.y || 0, x.w.w || W, x.w.h || H];
                fresh.push({ r, shown: isShown({ key: k }) });
            });
            const over = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
            h.old.refs = h.old.refs.filter((r) => {
                const rect = h.rects[r.key];
                if (!rect) return true;
                const cov = fresh.filter((f) => over(f.r, rect));
                if (cov.length && !cov.some((f) => f.shown)) return true;
                this._guard('hold drop', () => r.c.drop(r.ref));
                return false;
            });
            if (!h.old.refs.length) { this._holdEnd('every going layer replaced ' + (now - h.at) + ' ms after the change'); return; }
        }
        const shown = refs.filter(isShown).length;
        const low = refs.length ? Math.min.apply(null, refs.map((r) => r.ci)) : 0;
        const base = refs.filter((r) => r.ci === low);
        if (refs.length && !base.every(isShown) && now - h.at < HOLD_MAX_MS) return;
        this._holdEnd(shown + ' of ' + refs.length + ' new layers shown (all ' + base.length + ' on connection ' + (low + 1) + ') ' + (now - h.at) + ' ms after the change');
    }

    /** The held old theme goes, and the new one's layers back to their own z. */
    _holdEnd(why) {
        const h = this.held;
        if (!h) return;
        this.held = null;
        this._dropOld(h.old, null);
        if (this.zLift) {
            this.zLift = 0;
            this.sheets.forEach((s) => { if (s.ref) this._guard('hold z', () => s.c.set(s.ref, { z: s.z })); });
            this.widgets.forEach((x) => { if (!x.sheet && x.ref && x.c) this._guard('hold z', () => x.c.set(x.ref, { z: x.w.z || 0 })); });
        }
        this.log.info('hold over: ' + why);
    }

    /** The curtain (CURTAIN_* above) up, or held up again while one is still there. */
    /**
     * (0.88.2) The rects of the layers that go in a change of the same theme (old: _rebuildInner's, stay: the keys kept),
     * merged where they touch: the curtain's area. Null (the whole panel) when they cover most of it or are too many.
     */
    _goingArea(old, stay) {
        const [W, H] = this.size, PAD = 6;
        let rs = [];
        old.sheets.forEach((s) => { if (s.ref && !stay[s.ci + ':' + s.ref]) rs.push([s.x, s.y, s.w, s.h]); });
        old.own.forEach((o) => { if (!stay[o.ci + ':' + o.ref]) rs.push([o.w.x || 0, o.w.y || 0, o.w.w || W, o.w.h || H]); });
        rs = rs.map(([x, y, w, h]) => [Math.max(0, Math.floor(x - PAD)), Math.max(0, Math.floor(y - PAD)), Math.min(W, Math.ceil(x + w + PAD)), Math.min(H, Math.ceil(y + h + PAD))])
            .filter((r) => r[2] > r[0] && r[3] > r[1]);
        if (!rs.length) return null;
        // merge any two that touch into their box, until none do
        for (let again = true; again;) {
            again = false;
            for (let i = 0; i < rs.length && !again; i++) {
                for (let j = i + 1; j < rs.length; j++) {
                    const a = rs[i], b = rs[j];
                    if (a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]) {
                        rs[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
                        rs.splice(j, 1); again = true; break;
                    }
                }
            }
        }
        const area = rs.reduce((a, r) => a + (r[2] - r[0]) * (r[3] - r[1]), 0);
        if (rs.length > CURTAIN_PARTS || area > W * H * 0.7) return null;
        return rs.map((r) => [r[0], r[1], r[2] - r[0], r[3] - r[1]]);
    }

    /** area: (0.88.2) [[x, y, w, h], ..] to cover only those, else the whole panel */
    _curtainUp(area) {
        if (this.target !== 'panel') return;
        const c = this._clientAt(CURTAIN_CONN), now = Date.now();
        if (!c.ready) return;
        const k = this.curtain;
        if (k) {
            k.at = now; k.fade = 0;
            if (k.alpha !== 1) { k.alpha = 1; k.refs.forEach((r) => c.uniform(r, 'u_alpha', [1])); }
            if (k.p !== 0) { k.p = 0; k.refs.forEach((r) => c.uniform(r, 'u_prog', [0])); }
            return;
        }
        const [w, h] = this.size;
        // round BMW's gear letter when it is left open (0.39.0): the pieces of the panel outside it
        const rects = (this.openWins || []).reduce((rs, g) => [].concat(...rs.map((r) => rectsOutside(r, g))), area && area.length ? area : [[0, 0, w, h]]), refs = [];
        rects.forEach(([x, y, rw, rh]) => {
            const ref = c.effect({ fs: shaders.curtain, target: this.target, klass: 'content', z: CURTAIN_Z, x, y, w: rw, h: rh });
            if (!ref) return;
            c.uniform(ref, 'u_size', [rw, rh]);
            c.uniform(ref, 'u_alpha', [1]);
            c.uniform(ref, 'u_prog', [0]);
            c.uniform(ref, 'u_line', [CURTAIN_LINE[0] - x, CURTAIN_LINE[1] - y, CURTAIN_LINE[2], CURTAIN_LINE[3]]);
            refs.push(ref);
        });
        if (!refs.length) { this.log.warn('curtain: layer refused'); return; }
        this.curtain = { c, ref: refs[0], refs, at: now, fade: 0, alpha: 1, p: 0 };
    }

    /** Each tick while the curtain is up: it fades once every layer of the new layout is shown (or none, or too long). */
    _curtainTick(now) {
        const k = this.curtain;
        if (!k.fade) {
            const refs = this._layerRefs();
            const shown = refs.filter((r) => { const st = this.layerStates.get(r.key); return st && st.state === 'shown'; }).length;
            const p = refs.length ? Math.round(shown / refs.length * 20) / 20 : 1;
            if (p !== k.p) { k.p = p; k.refs.forEach((r) => k.c.uniform(r, 'u_prog', [p])); }
            if (refs.length && shown < refs.length && now - k.at < CURTAIN_MAX_MS) return;
            k.fade = now;
            this.log.info('curtain: ' + shown + ' of ' + refs.length + ' layers shown ' + (now - k.at) + ' ms after the change');
        }
        const a = Math.round(Math.max(0, 1 - (now - k.fade) / CURTAIN_FADE_MS) * 20) / 20;
        if (a <= 0) { k.refs.forEach((r) => this._guard('curtain drop', () => k.c.drop(r))); this.curtain = null; return; }
        if (a !== k.alpha) { k.alpha = a; k.refs.forEach((r) => k.c.uniform(r, 'u_alpha', [a])); }
    }

    /** Drops the layers of the layout before (old: _rebuildInner's), all but the sheets in keep (a Map, or null). */
    _dropOld(old, keep, fontsLater) {
        const stay = {};
        if (keep) keep.forEach((s) => { stay[s.ci + ':' + s.ref] = true; });     // sheets and own layers that stay
        old.refs.forEach((r) => { if (!stay[r.key]) r.c.drop(r.ref); });
        // a compressed picture's asset after the layer that sampled it (cluster-render refuses to drop one in use)
        (old.assets || []).forEach((a) => a.c.drop(a.ref));
        old.assets = [];
        this.oldPending = null;
        // (0.87.2) a rebuild that has yet to make its layers: the fonts of the text layers kept from the layout before
        // stay (they still draw from them). Before, all went: cluster-render refused the drop ("font in use") while the
        // app forgot them, so each Apex colour change left four fonts on the cluster until "too many assets" refused the
        // new speed's, gear's and values' fonts, in other themes too. The others go now, before the new layers' assets.
        const used = {};
        if (fontsLater && keep) {
            const kept = {};
            keep.forEach((k) => { kept[k.ci + ':' + k.ref] = true; });
            (old.own || []).forEach((o) => { if (o.tl && kept[o.ci + ':' + o.ref]) used[o.ci + ':' + o.w.font] = true; });
        }
        this._pruneFonts(used);
    }

    /**
     * The sheets of the layout before that may stay for the new plan: key -> old sheet, for each new sheet with an
     * old one at the same place, size, connection, class and z, where that sheet is the only layer of its (connection,
     * class, z) group in both plans (so keeping it, older than the new layers, can't change what's on top). Whether
     * its pixels are the same too is seen when the new one is painted (_createSheet). Vintage's switch to its map
     * version keeps the face pieces both have, so they stay on the cluster and aren't sent again while the phone's
     * map takes most of the link to the cluster. None after a refusal (noKeepOnce).
     */
    _keepable(old, plan) {
        this.noKeepOwnOnce = !!this.noKeepOnce;      // after a refusal: nothing kept, own layers neither
        return this._keepableSheets(old, plan);
    }

    /**
     * A layer of its own (a still picture, a fill) that the new layout has again, the very same (_ownKey): key -> the
     * old one, kept when it is the only layer of its (connection, class, z) group in both plans, as for sheets. Apex's
     * glow (the whole background) then stays through a Customise pick instead of going and coming back.
     */
    /**
     * The (connection, class, z) groups that are the very same layers in the same order in both plans, every one of them
     * one that can stay (a sheet by its place, an own still picture, fill or band flash by _ownKey): keeping them all
     * keeps their stacking (0.41.0; the pieces round BMW's gear letter put three layers in Apex's glow group). group -> true.
     */
    _sameGroups(old, plan) {
        const grp = (e) => e.conn + '|' + e.klass + '|' + e.z;
        const sigs = (list, cut) => {
            const g = {};
            list.forEach((e) => {
                const ok = e.kind === 'sheet' ? null : this._ownKey(e.w, e.conn, cut, !!e.text);
                const k = grp(e), sig = e.kind === 'sheet' ? 'S' + sheetKey(e) : (ok ? 'L' + ok : null);
                if (!g[k]) g[k] = [];
                g[k].push(sig);
            });
            return g;
        };
        const a = sigs(old.plan || [], old.cut), b = sigs(plan, !!this.cut), out = {};
        Object.keys(b).forEach((k) => {
            const x = a[k], y = b[k];
            if (x && x.length === y.length && y.every((v, i) => v && v === x[i])) out[k] = true;
        });
        return out;
    }

    _keepableOwn(old, plan) {
        const keep = new Map();
        if (this.noKeepOwnOnce) { this.noKeepOwnOnce = false; return keep; }
        const grp = (e) => e.conn + '|' + e.klass + '|' + e.z;
        const tally = (list) => { const n = {}; list.forEach((e) => { n[grp(e)] = (n[grp(e)] || 0) + 1; }); return n; };
        const was = tally(old.plan), now = tally(plan), wanted = {}, same = this._sameGroups(old, plan);
        // (0.75) two layers with the same key (Corsa's yellow and red zones) told apart by their order: key#n
        const nth = (seen, k) => (k ? k + '#' + (seen[k] = (seen[k] || 0) + 1) : null), sn = {}, so = {};
        plan.forEach((e) => { if (e.kind === 'layer') { const k = nth(sn, this._ownKey(e.w, e.conn, !!this.cut, !!e.text)); if (k && (now[grp(e)] === 1 || same[grp(e)])) wanted[k] = true; } });
        old.own.forEach((o) => {
            const k = nth(so, this._ownKey(o.w, o.ci, old.cut, !!o.tl)), g = o.ci + '|' + (o.w.class || 'content') + '|' + (o.w.z || 0);
            if (!k || (was[g] !== 1 && !same[g]) || !wanted[k] || keep.has(k)) return;
            if (this._segGpuOk(o.w) && !o.seg) return;      // (0.88.2) a GPU bar that went as pixels after all: not kept
            keep.set(k, { c: o.c, ci: o.ci, ref: o.ref, state: old.states.get(o.ci + ':' + o.ref) || null, pic: o.w.picture || null, seg: o.seg || null });
        });
        return keep;
    }

    /** An own image layer's cost in cluster-render's pixel memory: twice its RGBA (a stretched picture's own size), or
     *  a compressed picture's blocks once. */
    _ownPx(w) {
        if (this._segGpuOk(w)) { const g = pictures.get(w.picture); return g.etc.length + (w.segs.length + w.w) * 4; }      // (its own, as an asset's)
        const p = w.type === 'picture' ? pictures.get(w.picture) : null;
        // counted once, by its first piece; a patched one's index and atlas (RGBA assets) twice, as an image's pixels
        if (p && p.etc && !this.noEtc) return w.crop && w.crop[0] + w.crop[1] > 0 ? 0 : p.etc.length + (p.patch ? 2 * (p.patch.index.length + p.patch.atlas.length) : 0);
        return (w.stretch && p ? (w.crop ? w.crop[2] * w.crop[3] : p.w * p.h) : w.w * w.h) * 8;
    }

    /** cluster-render refused a compressed picture (older than 0.5.8, or its renderer said no): from now on this run the
     *  pictures go decoded, as image layers, and the layout is made again. */
    _etcRefused(why) {
        if (this.noEtc) return;
        this.noEtc = true;
        this.log.warn('compressed pictures refused (' + why + '): sent decoded from now on');
        setTimeout(() => this._rebuild(), 0);
    }

    /** What makes an own layer the same layer: a still picture (its pixels), a fill or a band flash (their uniforms are
     *  all sent again in _create); else null. */
    _ownKey(w, conn, cut, text) {
        // (0.89, the Apex chat) "Leave BMW's bottom strip clear" changes only the layers that reach into the strip (y 662
        // down, the whole width: STRIP_CUT); the rest are the same layer with it on or off and stay
        const inStrip = !!cut && w.y + w.h > STRIP_TOP;
        const at = [conn, w.class || 'content', w.z || 0, w.x, w.y, w.w, w.h, w.type, inStrip ? 1 : 0];
        // (0.75) a text layer by its font, alignment and colour (its string is set again)
        // (0.89, the Apex chat: Sport / Regular loaded Apex again) its colour not in the key: _update sets it on a kept one
        if (text) return at.concat(['T', w.font, w.align || 'left', w.spacing || 0]).join('|');
        // (0.75, the user: a Customise pick loaded the whole theme again) an effect layer (its uniforms are all sent again
        // in _create) and a needle (its picture the same) stay too
        if (KEEP_EFFECTS[w.type]) return at.join('|');
        // a needle by its place and its picture's size (another picture of that size: its pixels written again)
        // (0.88.2, the user: a BC press on Apex blacked out the rev band too) a GPU bar by its picture and its table's size:
        // kept, its layer and both assets stay and only its tables and uniforms are sent again (_create, _segGpuSetup)
        if (this._segGpuOk(w)) return at.concat(['G', w.picture, w.segs.length]).join('|');
        if (w.type === 'needle' || w.type === 'segments') { const p = pictures.get(w.picture); return at.concat([p ? p.w + 'x' + p.h : w.picture, w.pixelShift || 0]).join('|'); }
        // (0.75) a readout drawn as pixels in a layer of its own (text, icon, badge...): its pixels are painted again
        if (IMAGE_TYPES[w.type] && w.type !== 'picture') return at.concat(['P']).join('|');
        if (w.type !== 'picture' && w.type !== 'fill' && w.type !== 'bandflash') return null;
        // a compressed one (0.72): kept with its asset (assetAdopt, _create); a patched one's assets still go with it
        if (w.type === 'picture') {
            const p = pictures.get(w.picture), etc = !!(p && p.etc && !this.noEtc);
            if (p && p.etc && (p.patch || this.noEtc)) return null;
            // (0.75) a plain picture by its place and size, not its name: another one there (a Customise pick) keeps the
            // layer and only its pixels are written again (shown in place, the old ones until then). A compressed one by its
            // name: cluster-render hides a layer while the asset it samples is not whole, so a new one is a new layer, the
            // old one held over it until it shows (its group's other compressed pictures keep their assets: assetAdopt)
            // (0.89: writing a compressed one's asset again in place was tried; cluster-render takes an ETC2 asset's blocks
            // once, "an etc2rgba asset is sent once", and the refusal sent every picture decoded from then on)
            return at.concat([etc ? 'E' + w.picture : 'I' + (p ? p.w + 'x' + p.h : w.picture), w.stretch ? 1 : 0, w.pixelShift || 0, w.crop ? w.crop.join(',') : '']).join('|');
        }
        return at.concat([w.picture || '', w.stretch ? 1 : 0, w.pixelShift || 0, w.crop ? w.crop.join(',') : '']).join('|');
    }

    /**
     * Each sheet that is the only one of its (connection, class, z) group grows to take in that group's widgets that
     * are toggled off now (the other Customise picks; layouts.js "toggle"), so its box is the same whichever pick is on
     * and a pick keeps the layer (_createSheet sends the pixels that changed). Within the target.
     */
    _steadySheets(plan, off) {
        if (!off.length) return;
        const grp = (k, z, conn) => conn + '|' + k + '|' + z, n = {};
        plan.forEach((e) => { const g = grp(e.klass, e.z, e.conn); n[g] = (n[g] || 0) + 1; });
        const [W, H] = this.size;
        plan.forEach((s) => {
            if (s.kind !== 'sheet' || n[grp(s.klass, s.z, s.conn)] !== 1) return;
            let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h, more = false;
            off.forEach((w) => {
                if (!IMAGE_TYPES[w.type] || w.own === true || (OWN_TYPES[w.type] && !(w.own === false && PACKABLE[w.type]))) return;
                if ((w.class || 'content') !== s.klass || (w.z || 0) !== s.z || this._connOf(w) !== s.conn) return;
                x0 = Math.min(x0, w.x); y0 = Math.min(y0, w.y); x1 = Math.max(x1, w.x + w.w); y1 = Math.max(y1, w.y + w.h); more = true;
            });
            if (!more) return;
            // the growth kept within the target, the sheet's own box never cut (a member past the edge stays whole)
            x0 = Math.min(s.x, Math.max(0, x0)); y0 = Math.min(s.y, Math.max(0, y0));
            x1 = Math.max(s.x + s.w, Math.min(W, x1)); y1 = Math.max(s.y + s.h, Math.min(H, y1));
            if ((this.openWins || []).some((gw) => x0 < gw[0] + gw[2] && gw[0] < x1 && y0 < gw[1] + gw[3] && gw[1] < y1)) return;     // never over BMW's open windows
            s.x = x0; s.y = y0; s.w = x1 - x0; s.h = y1 - y0;
        });
    }

    _keepableSheets(old, plan) {
        const keep = new Map();
        if (this.noKeepOnce) { this.noKeepOnce = false; return keep; }
        const grp = (e) => e.conn + '|' + e.klass + '|' + e.z;
        const tally = (list) => { const n = {}; list.forEach((e) => { n[grp(e)] = (n[grp(e)] || 0) + 1; }); return n; };
        const was = tally(old.plan), now = tally(plan), wanted = {}, same = this._sameGroups(old, plan);
        plan.forEach((e) => { if (e.kind === 'sheet' && (now[grp(e)] === 1 || same[grp(e)])) wanted[sheetKey(e)] = true; });
        old.sheets.forEach((s) => {
            if (!s.ref || !s.c || (was[grp(s)] !== 1 && !same[grp(s)]) || !wanted[sheetKey(s)]) return;
            s.keptState = old.states.get(s.ci + ':' + s.ref) || null;
            keep.set(sheetKey(s), s);
        });
        return keep;
    }

    /**
     * cluster-render refused a layer of this layout for room (its pixel memory or layer count: another app's layers,
     * or the layout before still counted while it went): the layout once more a little later, without keeping
     * anything, at most REFUSED_RETRIES times until something else rebuilds.
     */
    _refusedRetry() {
        if (this.retryT || (this.retries || 0) >= REFUSED_RETRIES) return;
        this.retries = (this.retries || 0) + 1;
        this.retryT = setTimeout(() => this._guard('retry', () => {
            this.retryT = null;
            this.log.info('cluster-render had no room for a layer: the layout once more (' + this.retries + ' of ' + REFUSED_RETRIES + ')');
            this.noKeepOnce = true;
            this.retrying = true;
            this._rebuild();
        }), REFUSED_RETRY_MS);
    }

    _rebuildInner() {
        if (!this.client.ready) return; // the 'ready' handler calls us again
        if (this.held) this._holdEnd('another change');
        this._guideHold(false);
        this.bcCycle = null;
        const oldPx = this.pixelBytes;
        // the layout shown until now: its layers are dropped before the new ones are made (cluster-render's pixel
        // memory), all but an image sheet the new layout has again, pixel for pixel (_keepable, _createSheet)
        const old = { refs: this._layerRefs(), sheets: this.sheets, plan: this.plan || [], states: this.layerStates, own: [], cut: !!this.cut, placed: this.placed || [] };
        old.assets = [];
        this.widgets.forEach((x) => {
            if (!x.sheet && x.ref && x.c) old.own.push({ w: x.w, c: x.c, ci: x.ci, ref: x.ref, tl: !!x.tl, tex: x.texRef || 0, seg: x.seg ? { ref: x.seg.ref, tex: x.seg.tex, tab: x.seg.tab } : null });
            // (0.87.2) seg: a GPU bar's own assets, sampled by its layer only (it goes in _dropOld, never kept: _ownKey)
            const lk = x.ref ? x.ci + ':' + x.ref : null;   // (0.90.8) the layer it goes with (_canHold's stay)
            if (x.asset && x.c) old.assets.push({ c: x.c, ci: x.ci, ref: x.asset, ak: x.ci + ':' + x.w.picture, patch: !!x.patchAssets, seg: !!x.seg, lk });
            if (x.patchAssets && x.c) x.patchAssets.forEach((r) => old.assets.push({ c: x.c, ci: x.ci, ref: r, seg: !!x.seg, lk }));
        });
        this.oldPending = old;
        if (!this.retrying) this.retries = 0;
        this.retrying = false;
        clearTimeout(this.retryT); this.retryT = null;
        this.plan = [];
        this.placed = [];
        this.widgets.clear();
        this.sheets = [];
        this.pixelBytes = 0;
        this.layerStates = new Map();
        this.refused = null;
        clearTimeout(this.statusAskT); this.statusAskT = null;
        this.car.setRedline(this.setting('redline'));
        const name = this._layoutName(), before = this.activeName;
        const change = !!(before && before !== name);
        // the same layout across sunset or sunrise with "@night" pictures (0.43.0): held as another theme would be, so the
        // day picture stays until the night one shows (sunToggle / sunNight: what the layout before was built with)
        const sunFlip = !!(before && before === name && this.sunToggle && this.sunNight !== this._layoutNight());
        // a change to "off" or to a layout that can't be made: the curtain as before (made or not below)
        if (change && name === 'off') this._guard('curtain', () => this._curtainUp());
        this.activeName = name;
        this.changedAt = Date.now();     // (0.90.10) a rebuild (another theme or a setting): the drops' log line says how long ago
        this.mapLayout = false;
        this.mapAlways = false;
        this.mapShown = this.setting('mapUp');
        if (this.wx) this.wx.want(false);    // the layout below asks again
        if (name === 'off') {
            this._dropOld(old, null);
            pictures.keepOnly([]);
            this._wazeWant();
            this.problem = null; this.layoutTheme = null; this.needsBoost = false; this.needsIntake = false; this.needsHv = false; this.needsFuel = false;
            this.log.info('off: nothing drawn, BMW\'s own ' + (this.target === 'panel' ? 'cluster' : 'HUD') + ' shows');
            return;
        }
        let layout;
        try { layout = this.layouts.load(name); } catch (e) {
            this.problem = e.message;
            this.log.warn('layout "' + name + '" unusable (' + e.message + '); showing nothing');
            if (change) this._guard('curtain', () => this._curtainUp());
            this._dropOld(old, null);
            this._wazeWant();
            return;
        }
        // the diesel version (Zeiger 0.27.0, setting "engine": diesel): "<name>_diesel" where a theme has one (its rev
        // scale to 6000); the theme keeps its name (start animation, previews), and a theme without one shows as it is
        if (this.setting('engine') === 'diesel') {
            try { layout = this.layouts.load(name + '_diesel'); } catch (e) { /* none: the theme as it is */ }
        }
        // "withMap" (Zeiger: Vintage Green / Amber): the layout to show in its place while the phone's map is on
        // (waze-on-cluster streaming, the setting "mapInTheme" on); back to this one when the map has been off a while
        this.hasWithMap = typeof layout.withMap === 'string' && layout.withMap.length > 0;
        if (this.mapVariant && this.setting('mapInTheme') === false) this.mapVariant = false;
        if (this.hasWithMap && this.mapVariant) {
            try { layout = this.layouts.load(layout.withMap); } catch (e) { this.log.warn('layout "' + layout.withMap + '" unusable (' + e.message + '); showing "' + name + '"'); }
        }
        this.problem = null;
        // "Theme position" (cluster, Zeiger addition): px to the right (negative: left) for every widget but a
        // full-width one (the black backdrop stays put, so BMW's own cluster never shows at an edge). A full-width
        // picture with "followsShift" (a scene whose middle has to stay under the readouts: Dark Moon's sun over the
        // speed, Map's window round the map) moves its pixels instead, the edge column repeated into the gap
        // A widget with "fixed": true stays where the panel has it (Sunrise's black band over BMW's strip, which doesn't move).
        // A layout's own "shiftX" (Zeiger 0.30.1: Vintage's -12) is added, so the setting's 0 is every theme where it belongs.
        const ownShift = this.target === 'panel' && isNum(layout.shiftX) ? layout.shiftX : 0;
        const shiftX = ownShift + (this.target === 'panel' && this.ctx.settings.item('shiftX') ? Number(this.setting('shiftX')) || 0 : 0);
        // A full-width fill's map window with "holeFollowsShift" moves too (Vintage Map: the window between its readouts;
        // waze-on-cluster's map stays put, so the window must stay inside the map's own rect)
        if (shiftX) {
            layout = Object.assign({}, layout, {
                widgets: layout.widgets.map((w) => (w.fixed === true ? w : w.w < this.size[0] ? Object.assign({}, w, { x: w.x + shiftX })
                    : w.followsShift === true ? Object.assign({}, w, { pixelShift: shiftX })
                        : w.holeFollowsShift === true && Array.isArray(w.hole) ? Object.assign({}, w, { hole: [w.hole[0] + shiftX, w.hole[1], w.hole[2], w.hole[3]] }) : w)),
            });
        }
        // "selfTest": ms the layout starts with every segment lit and every text showing its "test" string, as an 80s
        // dash did at power-on (Vintage 2); the values take over by themselves once it ends
        // (not when the rebuild is the switch to or from the "withMap" layout: the dash is already on)
        // "intro" (Zeiger addition): the start animation, the layout's own or hud/intros/<name>.json (the header's
        // "Start animation"), in place of "selfTest" (its "test" ms are the self-test's). Neither with the setting
        // "Start animation" off, nor (but in the demo drive, for the bench) while the car moves.
        if (this.intro) this._introStop();
        const fresh = !this.noSelfTestOnce && this.setting('startAnim') !== false;
        this.noSelfTestOnce = false;
        const introSpec = fresh ? this._introSpec(name, layout) : null;
        // once a theme per run of the app: when the car starts, or a theme first picked; not again at every change of
        // drive mode (Change with SPORT / COMFORT / ECO PRO) at a standstill
        if (introSpec && !this.introShown.has(name) && (this.car.data().demo || !this._introMoving())) {
            this.introShown.add(name);
            const lead = isNum(introSpec.lead) && introSpec.lead >= 0 ? introSpec.lead : INTRO_LEAD_MS, made = Date.now();
            // "at" and "end" move along with the clock until the layers are shown (_introTick), holding the first frame
            this.intro = { spec: introSpec, lead, made, at: made + lead, end: made + lead + introSpec.ms, layers: null, started: false, ready: false };
            if (introSpec.underlay) layout = this._introUnderlay(layout, introSpec.underlay);
        }
        // (0.83.1) the self-test too only once a layout per run of the app: not again when a setting makes the layout
        // anew (VFD: a BC press changes "vfdBc", and every segment lit for 2.5 s looked like the theme loading again)
        const firstTest = fresh && isNum(layout.selfTest) && layout.selfTest > 0 && !this.selfTestShown.has(name);
        if (firstTest) this.selfTestShown.add(name);
        this.testUntil = this.intro ? (isNum(introSpec.test) && introSpec.test > 0 ? this.intro.at + introSpec.test : 0)
            : firstTest ? Date.now() + layout.selfTest : 0;
        // a layout with a window onto the Waze map: a fill with a hole while it shows, or one that says so ("wantsMap":
        // Map, whose window is cut into its picture)
        this.mapLayout = layout.wantsMap === true || layout.widgets.some((w) => w.holeWhen === 'mapUp');
        this.mapAlways = layout.wantsMap === true;
        // "ownStrip": the layout is drawn to end above BMW's own bottom strip (Zeiger's Sunrise, Nov 14 2026): nothing
        // below y 646 but a black band to 662 (to 658 over the strip's drive mode and gear, x 1196-1424), so BMW shows
        // its strip and, as Cluster Layouts found on cars (thatgrayg22), leaves out its black boxes. The setting "Leave
        // BMW's bottom strip clear" doesn't squeeze it again.
        this.ownStrip = layout.ownStrip === true;
        this._wazeWant();
        // the layout's Lighting setting, if it has one ("nightSetting"): read by "@night" from here on
        this.nightKey = typeof layout.nightSetting === 'string' ? layout.nightSetting : null;
        if (this.wx) this.wx.want(layout.wantsWeather === true && this.setting('weather') !== false);
        this.layoutSlots = layout.slots || [];
        // "themeBy": { "setting", "themes": { value: theme } }: the palette by a setting (Vintage's colour, Zeiger 0.50.4);
        // "also" (0.84.0, Apex's colour with its style): a second setting, the theme then "<value>.<also's value>" if the
        // layout has one, else "<value>"
        const tby = layout.themeBy && layout.themeBy.themes ? layout.themeBy : null;
        const tbv = tby ? this._look(tby.setting) : null, tb2 = tby && tby.also ? tby.themes[tbv + '.' + this._look(tby.also)] : null;
        const tb = tby ? tb2 || tby.themes[tbv] : null;
        // a style by the drive mode: the look it was built with, so a change of mode rebuilds it (the mode handler)
        const mk = layout.themeBy && BY_MODE[layout.themeBy.setting] && this.setting(layout.themeBy.setting) === 'auto' ? layout.themeBy.setting : null;
        this.modeLook = mk ? this._look(mk) : '';
        const lt = tb || layout.theme;
        this.layoutTheme = lt && THEMES[lt] ? lt : null;
        this.themeName = this._themeName();
        // (0.81.0) the setting the BC button steps (_bcPress), if the layout names one
        this.bcCycle = typeof layout.bcCycle === 'string' ? layout.bcCycle : null;
        // (0.83.2) the BC pages shown live: when every widget a "bcCycle" page shows (toggle "<key>=<page>") is a text or a
        // segments bar, they are all made, and a BC press only lights one page and clears the rest (_bcShow): no rebuild
        this.bcLive = !!this.bcCycle && layout.widgets.every((w) => !this._bcClause(w, true) || w.type === 'text' || w.type === 'segments');
        // (0.83.3) a "pages" bar's other pages' pictures stay decoded (the page changes without a rebuild)
        // (0.89, the Apex chat) a page given as an object by its picture's name (else keepOnly let it go, decoded again at a BC press)
        this.pagePics = [].concat(...layout.widgets.filter((w) => w.type === 'segments' && w.pages).map((w) => Object.keys(w.pages).map((k) => {
            const pg = w.pages[k];
            return typeof pg === 'string' ? pg : pg && typeof pg === 'object' ? (pg.picture || w.picture) : null;
        }))).filter(Boolean);
        this.theme = THEMES[this.themeName] || THEMES.classic;
        // "noNightDim": a layout whose face is a picture (picture widgets keep their colours) stays as drawn at
        // night too, so its readouts don't turn darker than the face around them
        this.noDim = layout.noNightDim === true;
        this.nightOn = this._nightDim() && !this.noDim;
        if (this.nightOn) this.theme = dimTheme(this.theme, NIGHT_DIM);
        // "@night" toggles: _toggleOn sets sunToggle when the layout has one; sunNight is what it was built with
        this.sunToggle = layout.widgets.some((w) => [].concat(w.toggle || []).some((t) => /^!?@night$/.test(t)));
        this.sunNight = this._layoutNight();
        this.log.info('layout "' + layout.name + '", theme ' + this.theme.name + (this.layoutTheme ? '' : ' (' + this.setting('hudTheme') + ')'));
        // "Leave BMW's bottom strip clear": the theme cut at the strip (image pixels in _blit, fills and widgets here)
        this.cut = this._stripCut();
        if (this.cut) layout = this._cutLayout(layout, this.cut);
        // BMW's gear letter left open (0.39.0): every widget over it cut in pieces round it
        this.openWins = this.target !== 'panel' ? [] : [this.setting('gearLetter') !== false ? GEAR_LETTER : null].filter(Boolean);
        this.openWins.forEach((g) => { layout = this._gearCut(layout, g); });
        // (0.90.0) US units: the unit words a theme wrote into its texts (KM/H, km, °C) as mph, mi, °F where its font has the letters
        if (this.setting('units') === 'us') layout = this._unitLayout(layout);
        this.assetFor = new Map();       // a compressed picture's asset, shared by its pieces: connection:picture -> ref
        this.patchFor = new Map();       // ... and its patch assets (0.52.0): connection:picture -> { idx, atl }
        const shown = layout.widgets.filter((w) => !(w.toggle && !this._toggleOn(w.toggle, true)) && !(w.themes && w.themes.indexOf(this.themeName) < 0));
        this._setNeeds(shown);
        this._fastSet(shown);
        // plan the layers first (a sheet's size is only known once every member is placed), then make them
        // in that order: within a class and z, cluster-render puts the newer layer on top. Small sheets
        // first; a bigger limit only when the layer budget needs it (see the header).
        const area = this.size[0] * this.size[1];
        const over = (p) => this._connCounts(p).some((k) => k > LAYER_BUDGET);
        // a layout's "packWaste" (the Nov 7 2026 themes): a widget joins a sheet only while the sheet's box stays within
        // that many times its members' own area, so far-apart readouts don't share one mostly empty sheet (pixel
        // memory); relaxed along with the size limit when the layer budget needs it. Without it: the size limit only.
        let waste = isNum(layout.packWaste) ? layout.packWaste : Infinity;
        let maxPx = Math.floor(area / SHEET_AREA_FRAC), plan = this._plan(shown, maxPx, waste);
        while (over(plan) && (maxPx !== Infinity || waste !== Infinity)) {
            maxPx = maxPx * 2 >= area ? Infinity : maxPx * 2;
            waste = waste * 2 > 64 ? Infinity : waste * 2;
            plan = this._plan(shown, maxPx, waste);
        }
        // the sheets' boxes the same whatever the Customise picks (0.37.0), so a pick keeps every layer (_steadySheets)
        // (not the other look of a "themeBy" theme: Vintage's other colour, Apex's other style; a change there is rare and
        // may show the curtain, where keeping room for both cost Apex 4 MiB of pixel memory)
        const tks = layout.themeBy ? [layout.themeBy.setting, layout.themeBy.also].filter((k) => typeof k === 'string') : [];
        const otherLook = (w) => tks.length > 0 && [].concat(w.toggle).some((t) => typeof t === 'string' && tks.some((k) => t.indexOf(k + '=') === 0) && !this._toggleOn(t));
        this._steadySheets(plan, layout.widgets.filter((w) => w.toggle && !this._toggleOn(w.toggle, true) && !otherLook(w) && !(w.themes && w.themes.indexOf(this.themeName) < 0)));
        // another theme: the old one held until the new one shows, if both fit; else the curtain over the change
        let hold = (change || sunFlip) && this._canHold(old, plan, oldPx);
        if (change && !hold) this._guard('curtain', () => this._curtainUp());
        this.keep = hold ? new Map() : this._keepable(old, plan);
        this.keepOwn = hold ? new Map() : this._keepableOwn(old, plan);
        // (0.88.2) a kept GPU bar's assets stay with it: not dropped with the old layout's
        const segKept = {};
        this.keepOwn.forEach((o) => { if (o.seg) { segKept[o.ci + ':' + o.seg.tex] = true; segKept[o.ci + ':' + o.seg.tab] = true; } });
        old.assets = (old.assets || []).filter((a) => !segKept[a.ci + ':' + a.ref]);

        // the same theme again (a setting): a layer that goes without one in its place would show BMW's own cluster
        // through the gap until the new one comes. Held as another theme would be when both fit (0.45.0: Ember's font
        // moves every readout, and the background's pieces with them), else the curtain covers it
        let partial = false;
        const stay = {};
        if (before === name && !hold && old.refs.length) {
            this.keep.forEach((s) => { stay[s.ci + ':' + s.ref] = true; });
            this.keepOwn.forEach((o) => { stay[o.ci + ':' + o.ref] = true; });
            const going = old.refs.filter((r) => !stay[r.key]).length;
            if (going) {
                // which: a sheet by its first member, an own layer by its widget
                const names = old.sheets.filter((x) => x.ref && !stay[x.ci + ':' + x.ref]).map((x) => x.members[0].id)
                    .concat(old.own.filter((o) => !stay[o.ci + ':' + o.ref]).map((o) => o.w.id));
                // (0.75, the user: a Customise pick loaded everything again) the layers that stay stay; only the ones that
                // go are held (at their own z: the new ones, made later, go over them) until the new ones show
                partial = this._canHold(old, plan, oldPx, stay);
                // (0.88.2, the user: a change on Apex loaded the whole theme again) when the going can't be held (Apex's
                // GPU bars twice would take connection 2's 16 assets), the curtain covers only the part that changes:
                // the layers that stay show through the change
                const area = partial ? null : this._goingArea(old, stay);
                this.log.info('same theme again: ' + going + ' of ' + old.refs.length + ' layer(s) go (' + names.slice(0, 8).join(', ') + '), '
                    + (partial ? 'the rest stay, the going held until the new show' : area ? 'a curtain over the ' + area.length + ' part(s) that change' : 'the curtain over the change'));
                if (!partial) this._guard('curtain', () => this._curtainUp(area));
            }
        }
        this.zLift = hold ? HOLD_Z : 0;
        this.keepSeen = {};   // (0.75) _create's count of each keep key (key#n)
        // (0.72) a compressed picture the new layout shows again on the same connection: its asset stays on the cluster
        // and the new layer samples it, nothing sent again. A Customise pick (Horizon's background, Concours's face) then
        // only sends what changed; before, every ETC2 picture went with its layer and came back whole (_ownKey). The
        // first widget to use it owns it from then on (x.asset: dropped with it, or kept again the same way)
        this.assetAdopt = new Map();
        if (!this.noEtc) {
            const want = {};
            plan.forEach((e) => {
                if (e.kind !== 'layer' || e.w.type !== 'picture') return;
                const p = pictures.get(e.w.picture);
                if (p && p.etc && !p.patch) want[e.conn + ':' + e.w.picture] = true;
            });
            old.assets = (old.assets || []).filter((a) => {
                if (!a.ak || a.patch || !want[a.ak] || this.assetFor.has(a.ak) || a.c !== this.clients[a.ci]) return true;
                this.assetFor.set(a.ak, a.ref);
                this.assetAdopt.set(a.ak, a);
                return false;
            });
        }
        let lateAssets = null;
        if (hold) {
            this.held = { old, at: Date.now() };
            this.oldPending = null;
            this.log.info('holding "' + before + '" until "' + name + '" shows (' + old.refs.length + ' old layers, ' + mib(oldPx) + ' with the old)');
        } else if (partial) {
            // (0.82.1) each going layer's rect, so it can go as soon as a new layer over it shows (_holdTick)
            const rects = {};
            old.sheets.forEach((s) => { if (s.ref) rects[s.ci + ':' + s.ref] = [s.x, s.y, s.w, s.h]; });
            old.own.forEach((o) => { rects[o.ci + ':' + o.ref] = [o.w.x || 0, o.w.y || 0, o.w.w || this.size[0], o.w.h || this.size[1]]; });
            this.held = { old: Object.assign({}, old, { refs: old.refs.filter((r) => !stay[r.key]) }), at: Date.now(), partial: true, rects, stay };
            this.oldPending = null;
        } else {
            // (0.75) the old assets after the new layers: a kept layer may still sample one until its new one is bound
            // (0.87.2) a GPU bar's go with its layer, before the new layers: else Apex's new bars found their connection's
            // assets full (the old bars' ten still there) and went as pixels after every other colour change
            // (0.87.2) and so does any other no kept layer samples: only a kept layer's waits for its new one to be bound
            // (Vintage -> Apex under the curtain: Vintage's pictures' assets still there filled connection 2, Apex's font refused)
            const keptRefs = {}, keptTex = {};
            this.keep.forEach((k) => { keptRefs[k.ci + ':' + k.ref] = true; });
            this.keepOwn.forEach((k) => { keptRefs[k.ci + ':' + k.ref] = true; });
            old.own.forEach((o) => { if (o.tex && keptRefs[o.ci + ':' + o.ref]) keptTex[o.ci + ':' + o.tex] = true; });
            old.assets = old.assets || [];
            const late = (a) => !a.seg && !!keptTex[a.ci + ':' + a.ref];
            lateAssets = old.assets.filter(late); old.assets = old.assets.filter((a) => !late(a));
            this._dropOld(old, Array.from(this.keep.values()).concat(Array.from(this.keepOwn.values())), true);
        }
        this.kept = 0; this.keptBytes = 0;
        let effects = 0, own = 0, sheets = 0, bytes = 0, px = 0, texts = 0;
        plan.forEach((e) => {
            if (e.kind === 'sheet') { sheets++; bytes += e.w * e.h * 4; px += e.w * e.h * 8; this._guard('sheet ' + e.members[0].id, () => this._createSheet(e)); }
            else {
                if (e.text) texts++;
                else if (IMAGE_TYPES[e.w.type]) { own++; px += this._ownPx(e.w); } else effects++;
                this._guard('widget ' + e.w.id, () => this._create(e.w, null, !!e.text));
            }
        });
        this.keep.forEach((s) => s.c.drop(s.ref));      // one the new layout didn't take after all
        this.keep = null;
        this.keepOwn.forEach((o) => { o.c.drop(o.ref); if (o.seg) { o.c.drop(o.seg.tex); o.c.drop(o.seg.tab); } });
        this.keepOwn = null;
        this._guard('font prune', () => this._pruneFonts());      // (0.87.2) after the new layers took the fonts they keep
        if (lateAssets) lateAssets.forEach((a) => this._guard('asset drop', () => a.c.drop(a.ref)));
        // an asset kept for the new layout that no widget took after all (its layer refused): it goes now
        this.assetAdopt.forEach((a, ak) => { this.assetFor.delete(ak); this._guard('asset drop', () => a.c.drop(a.ref)); });
        this.assetAdopt = null;
        this.plan = plan;
        pictures.keepOnly(shown.filter((w) => w.picture).map((w) => w.picture).concat(this.pagePics || []));   // only this layout's stay decoded
        bytes -= this.keptBytes;
        if (this._offset().x || this._offset().y || this._scale() !== 1 || this._stripSy() !== 1) this._place();
        this._failsafe(Date.now(), true);
        // (0.60.0) the layout's window onto the Waze map ("hostMap", Horizon)
        this.hostSpec = layout.hostMap && isNum(layout.hostMap.w) ? layout.hostMap : null;
        this._guard('map host', () => this._mapLiveCheck(true));
        this._guard('drive mode widgets', () => this._modeLiveCheck(true));
        const atlasBytes = this._atlasBytes();
        px += atlasBytes;
        this.pixelBytes = px;
        const n = this._layerRefs().length, counts = this._connCounts(plan);
        this.log.info('layout "' + layout.name + '": ' + shown.length + ' widgets, ' + this._layerCount(n) + ' (' + effects + ' effects, ' +
            sheets + ' image sheets' + (own ? ', ' + own + ' own image layers' : '') + (texts ? ', ' + texts + ' text layers' : '') + ')' +
            (counts.length > 1 ? ' on ' + counts.length + ' connections (' + counts.join(' + ') + ')' : '') + ', sheet limit ' +
            (maxPx === Infinity ? 'unlimited' : maxPx + ' px') + ', whole-sheet writes ' + bytes + ' bytes' +
            (this.kept ? ' (' + this.kept + ' sheet' + (this.kept > 1 ? 's' : '') + ', ' + this.keptBytes + ' bytes, kept from the layout before)' : '') +
            ', pixel memory ' + mib(px) + ' of 16 MiB' +
            (atlasBytes ? ' (' + this.atlases.size + ' glyph atlas' + (this.atlases.size > 1 ? 'es' : '') + ' ' + mib(atlasBytes) + ')' : ''));
        counts.forEach((k, ci) => {
            if (k > CONN_LAYERS) this.log.warn('layout "' + layout.name + '" needs ' + k + ' layers on connection ' + (ci + 1) + ', cluster-render draws at most ' + CONN_LAYERS + ' per connection');
        });
        if (px > PIXEL_BYTES) this.log.warn('layout "' + layout.name + '" needs ' + mib(px) + ' of pixel memory; cluster-render has 16 MiB for every app together (each image counts twice)');
        // the app's own memory once a theme is built (0.50.8: a change to a big theme closed the app in the car once)
        { const m = process.memoryUsage(); this.log.info('memory: rss ' + mib(m.rss) + ', heap ' + mib(m.heapUsed) + ' of ' + mib(m.heapTotal) + ', buffers ' + mib(m.external || 0)); }
        this._guideHold(true);
        this.statusAskT = setTimeout(() => { this.statusAskT = null; this._guard('status request', () => this.client.status()); }, STATUS_ASK_MS);
    }

    /**
     * The layers of a layout, in the order to make them: { kind: 'layer', w } for an effect or an "own"
     * image widget, { kind: 'sheet', klass, z, x, y, w, h, members } for a packed image layer. Widgets are
     * taken in file order; an image widget joins the first sheet of its (class, z) group that was opened
     * after every earlier entry of that group its rect intersects (so what overlaps it stays under it, as
     * file order says) and whose union box with it stays within maxPx pixels, else a new sheet is opened
     * at the end.
     */
    _plan(widgets, maxPx, waste) {
        if (!isNum(waste)) waste = Infinity;
        const plan = [];
        const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        const union = (s, w) => {
            const x = Math.min(s.x, w.x), y = Math.min(s.y, w.y);
            return { x, y, w: Math.max(s.x + s.w, w.x + w.w) - x, h: Math.max(s.y + s.h, w.y + w.h) - y };
        };
        // the fonts of text layers on each connection: the TEXT_FONTS whose readouts cover the most pixels
        const fonts = {}, area = {};
        widgets.forEach((w) => { const ci = this._connOf(w); if (this._textable(w, ci, null)) { const k = ci + ':' + w.font; area[k] = (area[k] || 0) + w.w * w.h; } });
        Object.keys(area).sort((a, b) => area[b] - area[a]).forEach((k) => {
            const ci = k.split(':')[0], f = fonts[ci] = fonts[ci] || {};
            if (Object.keys(f).length < TEXT_FONTS) f[k.slice(ci.length + 1)] = true;
        });
        widgets.forEach((w) => {
            const klass = w.class || 'content', z = w.z || 0, conn = this._connOf(w);
            if (this._textable(w, conn, fonts)) { plan.push({ kind: 'layer', w, klass, z, conn, text: true }); return; }
            if (!IMAGE_TYPES[w.type] || w.own === true || (OWN_TYPES[w.type] && !(w.own === false && PACKABLE[w.type]))) { plan.push({ kind: 'layer', w, klass, z, conn }); return; }
            let after = -1;
            plan.forEach((e, i) => {
                if (e.klass !== klass || e.z !== z || e.conn !== conn) return;
                if (e.kind === 'layer' ? hit(e.w, w) : e.members.some((m) => hit(m, w))) after = i;
            });
            let sheet = null, box = null;
            for (let i = after + 1; i < plan.length && !sheet; i++) {
                const s = plan[i];
                if (s.kind !== 'sheet' || s.klass !== klass || s.z !== z || s.conn !== conn) continue;
                const u = union(s, w);
                if ((this.openWins || []).some((g) => hit(u, { x: g[0], y: g[1], w: g[2], h: g[3] }))) continue;
                const own = s.members.reduce((a, m) => a + m.w * m.h, 0) + w.w * w.h;
                if (u.w * u.h <= maxPx && u.w * u.h <= waste * own) { sheet = s; box = u; }
            }
            if (!sheet) { sheet = { kind: 'sheet', klass, z, conn, x: w.x, y: w.y, w: w.w, h: w.h, members: [], ref: 0, c: null, ci: conn, buf: null }; plan.push(sheet); }
            else { sheet.x = box.x; sheet.y = box.y; sheet.w = box.w; sheet.h = box.h; }
            sheet.members.push(w);
        });
        // (0.65.1) every sheet a multiple of 8 px wide, its new columns see-through: on a car Horizon's sheet of the limit and
        // the drive mode (1191 px wide) came up sheared, each row a pixel further left (the mode's text slanted, the limit's
        // "40" wrapped round to the sheet's right end), as R8 atlases did before 0.58.0. Padded to the right, else to the left,
        // never over the panel's edge or one of BMW's open windows
        const [pw0] = TARGET_SIZES[this.target] || TARGET_SIZES.panel;
        plan.forEach((s) => {
            if (s.kind !== 'sheet' || s.w % 8 === 0) return;
            const pw = Math.ceil(s.w / 8) * 8;
            const free = (x) => x >= 0 && x + pw <= pw0 && !(this.openWins || []).some((g) => hit({ x, y: s.y, w: pw, h: s.h }, { x: g[0], y: g[1], w: g[2], h: g[3] }));
            const x = free(s.x) ? s.x : free(s.x + s.w - pw) ? s.x + s.w - pw : null;
            if (x === null) return;
            s.x = x; s.w = pw;
        });
        return plan;
    }

    /**
     * One image layer for a sheet: every member painted into a local buffer, then sent whole once; or, when the layout
     * before had this sheet (this.keep, _keepable) and the client's copy of its pixels is the same, that layer as it is.
     */
    _createSheet(s) {
        const c = this._clientAt(s.conn);
        s.c = c; s.ci = s.conn; s.ref = 0;
        s.buf = Buffer.alloc(s.w * s.h * 4, 0);
        s.members.forEach((w) => this._guard('widget ' + w.id, () => this._create(w, s)));
        const buf = s.buf;
        s.buf = null;                    // from here on _blit sends dirty rects
        const k = sheetKey(s), was = this.keep ? this.keep.get(k) : null;
        let ref = 0;
        let diff = null;
        if (was) {
            this.keep.delete(k);
            const l = was.c === c && c.layers ? c.layers.get(was.ref) : null;
            if (l && l.image && l.image.length === buf.length) {
                // the same place: the layer stays; other pixels (a Customise pick) go up as the one rect that changed
                // (0.37.0; before, the layer was dropped and made again, and BMW's own cluster showed in the gap)
                ref = was.ref;
                diff = changes(l.image, buf, s.w, s.h);
            } else was.c.drop(was.ref);
        }
        const kept = ref !== 0;
        if (!kept) ref = c.image({ target: this.target, klass: s.klass, z: s.z + (this.zLift || 0), x: s.x, y: s.y, w: s.w, h: s.h, iw: s.w, ih: s.h });
        if (!ref) {
            this.log.warn('sheet ' + s.klass + '/' + s.z + ' at ' + s.x + ',' + s.y + ' ' + s.w + 'x' + s.h + ': layer refused');
            s.members.forEach((w) => { const x = this.widgets.get(w.id); if (x && x.sheet === s) this.widgets.delete(w.id); });
            return;
        }
        s.ref = ref;
        s.members.forEach((w) => { const x = this.widgets.get(w.id); if (x && x.sheet === s) x.ref = ref; });
        s.placed = kept && was.placed ? was.placed : { c, ref, x: s.x, y: s.y, w: s.w, h: s.h };
        this.placed.push(s.placed);
        this.sheets.push(s);
        if (kept) {
            this.kept++; this.keptBytes += buf.length - (diff ? diff.px.length : 0);
            if (was.keptState) this.layerStates.set(s.ci + ':' + ref, was.keptState);
            if (diff) c.pixels(ref, [diff.rect], diff.px);
        } else c.pixels(ref, null, buf);
    }

    /**
     * Every pixel painter goes through here: the widget's pixels (rects in the widget's own px, or null for
     * the whole widget) to its own layer, or into its sheet: the local buffer while the sheet is being
     * filled on create, else dirty rects translated by the sheet's offset.
     */
    /**
     * The layout with nothing over BMW's gear letter g [x, y, w, h] (0.39.0, GEAR_LETTER above): every widget whose rect
     * reaches over it is cut in pieces round it (rectsOutside: above, left, right, below), each a widget of its own with
     * the same z, so they pack and stack as it did. A fill keeps its colour and hole; a picture's piece shows its part
     * ("crop", in the picture's own px, a stretched one's scaled); a text or other image widget mostly in the window is
     * left out, else left as it is (logged). "pieceOf" names the widget a piece came from (the start animation's fades).
     */
    _gearCut(layout, g) {
        const over = (w) => w.x < g[0] + g[2] && g[0] < w.x + w.w && w.y < g[1] + g[3] && g[1] < w.y + w.h;
        const widgets = [];
        let cut = 0;
        layout.widgets.forEach((w) => {
            if (!over(w) || w.type === 'needle') { widgets.push(w); return; }
            if (w.type === 'fill' || w.type === 'picture' || w.type === 'glowbg') {
                const p = w.type === 'picture' ? pictures.get(w.picture) : null;
                // (0.89, the Apex chat: a stretched picture with a crop of its own threw "out of range index" in cropRGBA)
                // a stretched one's scale is its crop's (else its picture's) px per widget px, and a piece stays inside it
                const sw = w.crop ? w.crop[2] : p ? p.w : w.w, sh = w.crop ? w.crop[3] : p ? p.h : w.h;
                const kx = p && w.stretch ? sw / w.w : 1, ky = p && w.stretch ? sh / w.h : 1;
                const c0 = w.crop || [0, 0];
                rectsOutside([w.x, w.y, w.w, w.h], g).forEach(([x, y, rw, rh], i) => {
                    const q = Object.assign({}, w, { id: w.id + '_g' + i, pieceOf: w.pieceOf || w.id, x, y, w: rw, h: rh });
                    if (w.type === 'picture') {
                        q.crop = [c0[0] + Math.round((x - w.x) * kx), c0[1] + Math.round((y - w.y) * ky), Math.max(1, Math.round(rw * kx)), Math.max(1, Math.round(rh * ky))];
                        if (p && !w.stretch) { q.crop[2] = rw; q.crop[3] = rh; }
                        if (p) {   // rounding never past the crop's (or the picture's) right and bottom edge
                            const r = c0[0] + sw, b = c0[1] + sh;
                            q.crop[0] = Math.min(q.crop[0], r - 1); q.crop[1] = Math.min(q.crop[1], b - 1);
                            q.crop[2] = Math.max(1, Math.min(q.crop[2], r - q.crop[0])); q.crop[3] = Math.max(1, Math.min(q.crop[3], b - q.crop[1]));
                        }
                    }
                    widgets.push(q);
                });
                cut++;
                return;
            }
            const a = (Math.min(w.x + w.w, g[0] + g[2]) - Math.max(w.x, g[0])) * (Math.min(w.y + w.h, g[1] + g[3]) - Math.max(w.y, g[1]));
            if (a > 0.5 * w.w * w.h) { this.log.info('gear letter: widget "' + w.id + '" left out (mostly over BMW\'s gear letter)'); return; }
            this.log.warn('gear letter: widget "' + w.id + '" (' + w.type + ') reaches over BMW\'s gear letter');
            widgets.push(w);
        });
        if (cut) this.log.info('gear letter: ' + cut + ' widget(s) cut round BMW\'s gear letter');
        return Object.assign({}, layout, { widgets });
    }

    /**
     * The layout with the strip g [x, y, w, h] left clear: a fill over it gets it as its see-through hole (no inset,
     * square corners); one with a hole of its own (a map window) keeps that one above the strip, and the part beside
     * the strip becomes fills of their own. A widget that sits mostly in the strip (a readout of the bottom row) is
     * left out; the rest stay and their pixels in the strip are cut as they are sent (_punch).
     */
    _cutLayout(layout, g) {
        const over = (w) => Math.max(0, Math.min(w.x + w.w, g[0] + g[2]) - Math.max(w.x, g[0])) * Math.max(0, Math.min(w.y + w.h, g[1] + g[3]) - Math.max(w.y, g[1]));
        const widgets = [];
        let dropped = 0;
        layout.widgets.forEach((w) => {
            const a = over(w);
            if (!a) { widgets.push(w); return; }
            if (w.type !== 'fill') { if (a > 0.5 * w.w * w.h) dropped++; else widgets.push(w); return; }
            if (!Array.isArray(w.hole)) { widgets.push(Object.assign({}, w, { hole: g, holeWhen: true, holeInset: 0, holeRadius: 0 })); return; }
            if (g[1] > w.y) widgets.push(Object.assign({}, w, { h: g[1] - w.y }));
            const y = Math.max(w.y, g[1]), h = w.y + w.h - y;
            if (g[0] > w.x) widgets.push(Object.assign({}, w, { id: w.id + '_cl', hole: undefined, holeWhen: undefined, y, h, w: g[0] - w.x }));
            if (w.x + w.w > g[0] + g[2]) widgets.push(Object.assign({}, w, { id: w.id + '_cr', hole: undefined, holeWhen: undefined, x: g[0] + g[2], y, h, w: w.x + w.w - g[0] - g[2] }));
        });
        if (dropped) this.log.info('bottom strip clear: ' + dropped + ' widget(s) in the strip left out');
        return Object.assign({}, layout, { widgets });
    }

    /** buf (rects of widget x's image, in order) with the cut strip's pixels see-through: a copy when it has any. */
    _punch(x, rects, buf) {
        const w = x.w, g = this.cut;
        if (w.x >= g[0] + g[2] || w.x + w.w <= g[0] || w.y >= g[1] + g[3] || w.y + w.h <= g[1]) return buf;
        // a "stretch" picture's image is smaller than the widget: its px per screen px
        const p = w.stretch && w.type === 'picture' && !x.sheet ? pictures.get(w.picture) : null;
        const iw = p ? (w.crop ? w.crop[2] : p.w) : w.w, ih = p ? (w.crop ? w.crop[3] : p.h) : w.h, kx = iw / w.w, ky = ih / w.h;
        const rs = rects && rects.length ? rects : [{ x: 0, y: 0, w: iw, h: ih }];
        let off = 0, out = null;
        rs.forEach((r) => {
            const x0 = Math.max(0, Math.floor((g[0] - w.x) * kx) - r.x), x1 = Math.min(r.w, Math.ceil((g[0] + g[2] - w.x) * kx) - r.x);
            const y0 = Math.max(0, Math.floor((g[1] - w.y) * ky) - r.y), y1 = Math.min(r.h, Math.ceil((g[1] + g[3] - w.y) * ky) - r.y);
            if (x1 > x0 && y1 > y0) {
                if (!out) out = Buffer.from(buf);
                for (let yy = y0; yy < y1; yy++) out.fill(0, off + (yy * r.w + x0) * 4, off + (yy * r.w + x1) * 4);
            }
            off += r.w * r.h * 4;
        });
        return out || buf;
    }

    _blit(x, rects, buf) {
        if (this.cut) buf = this._punch(x, rects, buf);
        const w = x.w, s = x.sheet;
        if (!s) { x.c.pixels(x.ref, rects, buf); return; }
        const rs = rects && rects.length ? rects : [{ x: 0, y: 0, w: w.w, h: w.h }];
        const dx = w.x - s.x, dy = w.y - s.y;
        const moved = rs.map((r) => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h }));
        if (!s.buf) { s.c.pixels(s.ref, moved, buf); return; }
        let off = 0;
        moved.forEach((r) => {
            for (let y = 0; y < r.h; y++) {
                buf.copy(s.buf, ((r.y + y) * s.w + r.x) * 4, off, off + r.w * 4);
                off += r.w * 4;
            }
        });
    }

    /**
     * A whole repaint of an image widget: the first time (or while its sheet is being filled) the whole widget
     * goes up; after that only the one rectangle around the pixels that changed, or nothing at all.
     */
    _blitDiff(x, buf) {
        const w = x.w, was = x.px;
        x.px = buf;
        if (!was || (x.sheet && x.sheet.buf)) { this._blit(x, null, buf); return; }
        const c = changes(was, buf, w.w, w.h);
        if (c) this._blit(x, [c.rect], c.px);
    }

    /** "key" is on while that bool setting is on; "!key" while it is off. "build" (0.83.2): whether the widget is made,
     *  where a live BC page's clause counts as on (shown or cleared later, _bcShow). */
    _toggleOn(t, build) {
        if (Array.isArray(t)) return t.every((k) => this._toggleOn(k, build));      // a list: every one on (Zeiger addition)
        if (build && this.bcLive && this._bcClause(t)) return true;
        const not = t.charAt(0) === '!';
        const k = not ? t.slice(1) : t, eq = k.indexOf('=');
        // "@night": the sun is down (Zeiger 0.43.0: a photo theme's day and night pictures); the theme check rebuilds when it flips
        if (k === '@night') { this.sunToggle = true; const n = this._layoutNight(); return not ? !n : n; }
        // "key=a|b": the setting is one of those (Zeiger 0.36.0)
        const on = eq > 0 ? k.slice(eq + 1).split('|').indexOf(String(this._look(k.slice(0, eq)))) >= 0 : this.setting(k) !== false;
        return not ? !on : on;
    }

    /** A setting as the theme reads it: a style on "auto" (BY_MODE, Apex's) is the drive mode's (Sport in SPORT and
     *  SPORT+, the other otherwise; the car's mode not seen yet: the other). The rest as they are. */
    _look(key) {
        // (0.73) the scale end for the engine's peak (PEAK_SCALES; power in hp): the smallest that holds it
        if (PEAK_SCALES[key]) { const e = this.peaks.ends && this.peaks.ends[key]; return String(isNum(e) ? e : this._peakEnd(key, null)); }
        const v = this.setting(key), m = BY_MODE[key];
        return m && v === 'auto' ? (this.driveMode === 'sport' ? m[0] : m[1]) : v;
    }

    /** A widget: on its own layer (sheet null: an effect, or an image widget with "own": true), or a member of a sheet. */
    _create(w, sheet, asText) {
        let segGpu = null, swapped = false, ref, c, keptOwn = false, tfont = null, etc = null, assetRef = 0, usedAsset = 0, usedPatch = null, madePatch = null, decoded = false, adopted = false, ak = null;
        if (sheet) { ref = sheet.ref; c = sheet.c; }
        else {
            c = this._clientAt(this._connOf(w));
            const base = { target: this.target, klass: w.class || 'content', z: (w.z || 0) + (this.zLift || 0), x: w.x, y: w.y, w: w.w, h: w.h };
            // a stretched picture: its own image size, drawn over the widget's rect
            const sp = w.type === 'picture' && w.stretch ? pictures.get(w.picture) : null;
            // a compressed picture (0.38.0): an ETC2 asset, drawn by an effect layer that samples it (shaders.js TEXPIC)
            const ep = w.type === 'picture' && !this.noEtc ? pictures.get(w.picture) : null;
            etc = ep && ep.etc ? ep : null;
            ak = etc ? this._connOf(w) + ':' + w.picture : null;
            const shared = ak && this.assetFor ? this.assetFor.get(ak) : 0;
            // the layout before had this very layer (_keepableOwn): it stays, a picture's pixels with it
            const ok0 = this.keepOwn ? this._ownKey(w, this._connOf(w), !!this.cut, !!asText) : null;
            const ok = ok0 ? ok0 + '#' + (this.keepSeen[ok0] = (this.keepSeen[ok0] || 0) + 1) : null, was = ok ? this.keepOwn.get(ok) : null;
            if (asText) {
                // (0.57.0) a text layer: its font's glyphs at their own size, its string set by _update
                tfont = this._tfont(w.font, this._connOf(w));
                if (was && was.c === c) {   // (0.75) the same text layer in the layout before: it stays, its string set again
                    this.keepOwn.delete(ok); ref = was.ref; keptOwn = true;
                    if (was.state) this.layerStates.set(was.ci + ':' + ref, was.state);
                } else ref = c.text(Object.assign({ font: tfont.ref, max: TEXT_MAX_GLYPHS, align: w.align || 'left', spacing: w.spacing || 0,
                    size: tfont.size, color: rgba(color(this.theme, w.color || 'fg')), text: '' }, base));
            } else if (was && was.c === c && (!etc || shared)) {
                this.keepOwn.delete(ok); ref = was.ref; keptOwn = true;
                if (was.state) this.layerStates.set(was.ci + ':' + ref, was.state);
                // (0.75) the layer kept with another picture in it (a Customise pick): its pixels or its asset change
                swapped = !!w.picture && was.pic !== w.picture;
                // (0.72) a compressed picture's layer kept: its asset (kept too, assetAdopt) stays bound to it
                if (etc) { usedAsset = shared; if (this.assetAdopt && this.assetAdopt.has(ak)) { adopted = true; this.assetAdopt.delete(ak); } }
                // (0.88.2) a GPU bar kept: its layer, picture and table assets as they were (its tables set again below)
                if (was.seg) { segGpu = was.seg; usedAsset = was.seg.tex; adopted = true; }
            } else if (etc) {
                // the pieces of one picture (round BMW's gear letter) sample one asset, made by the first
                if (shared) {
                    usedAsset = shared; usedPatch = this.patchFor && this.patchFor.get(ak) || null;
                    // (0.72) the layout before's asset, kept (assetAdopt): this widget owns it now
                    if (this.assetAdopt && this.assetAdopt.has(ak)) { adopted = true; this.assetAdopt.delete(ak); }
                }
                else {
                    assetRef = c.asset({ target: this.target, format: etc.format, w: etc.tw || etc.w, h: etc.th || etc.h, sampling: w.stretch ? 'bilinear' : 'nearest' });
                    usedAsset = assetRef;
                    // (0.52.0) its exact tiles: the index and the atlas, two RGBA assets (tools/patch_picture.js)
                    const q = etc.patch;
                    if (assetRef && q && !w.stretch) {
                        const idx = c.asset({ target: this.target, format: 'rgba8', w: q.iw, h: q.ih, sampling: 'nearest' });
                        const atl = idx ? c.asset({ target: this.target, format: 'rgba8', w: q.aw, h: q.ah, sampling: 'nearest' }) : 0;
                        if (idx && atl) usedPatch = madePatch = { idx, atl };
                        else { if (idx) c.drop(idx); c.drop(assetRef); assetRef = 0; usedAsset = 0; this.log.warn('widget "' + w.id + '": its patch assets were refused; sent decoded'); }
                    }
                }
                ref = usedAsset ? c.effect(Object.assign({ fs: usedPatch ? shaders.texpatch : shaders.texpic }, base)) : 0;
                if (!ref && assetRef) { c.drop(assetRef); if (madePatch) { c.drop(madePatch.idx); c.drop(madePatch.atl); } assetRef = 0; usedAsset = 0; usedPatch = madePatch = null; }
                if (assetRef && this.assetFor) { this.assetFor.set(ak, assetRef); if (madePatch && this.patchFor) this.patchFor.set(ak, madePatch); }
                // a patched picture whose assets were refused: an image layer of its pixels decoded, as without ETC2
                if (!ref && etc.patch && !shared) {
                    etc = null; decoded = true;
                    ref = c.image(Object.assign({ iw: w.w, ih: w.h }, base));
                }
            } else if (this._segGpuOk(w) && (segGpu = this._segGpuMake(w, c, base))) {
                // (0.85.0) a "gpu" segments bar: drawn by the cluster's GPU from its lit picture (ETC2) and two small
                // tables, each change of the value one uniform instead of the segments' pixels (shaders.js SEGFX)
                ref = segGpu.ref; assetRef = segGpu.tex; usedAsset = segGpu.tex; etc = pictures.get(w.picture);
            } else if (IMAGE_TYPES[w.type]) ref = c.image(Object.assign({ iw: sp ? (w.crop ? w.crop[2] : sp.w) : w.w, ih: sp ? (w.crop ? w.crop[3] : sp.h) : w.h },
                base, w.type === 'needle' ? { sampling: 'bilinear' } : {}));      // a needle turned: filtered, not stair-stepped (0.50.8)
            else ref = c.effect(Object.assign({ fs: w.type === 'swatch' ? calibration.SWATCH : shaders[w.type] }, base));
            if (!ref) { this.log.warn('widget "' + w.id + '": layer refused'); return; }
            this.placed.push({ c, ref, x: w.x, y: w.y, w: w.w, h: w.h });
        }
        const x = { w, ref, c, ci: sheet ? sheet.ci : this._connOf(w), sheet: sheet || null, last: null, lastPaint: 0, px: null };
        // (0.89, the Apex chat) a text with "pages" { <page>: { text, color, ... } }: one layer, the page's text in it
        if (w.type === 'text' && w.pages) { x.baseW = w; x.w = this._pageW(w); }
        if (tfont) { x.tfont = tfont; x.tl = true; }
        this.widgets.set(w.id, x);
        // x.asset: the asset this widget made (dropped with it); a piece using another's has x.texRef only
        if (assetRef) { x.asset = assetRef; c.pixels(assetRef, null, etc.etc); }
        if (madePatch) { x.patchAssets = [madePatch.idx, madePatch.atl]; c.pixels(madePatch.idx, null, etc.patch.index); c.pixels(madePatch.atl, null, etc.patch.atlas); }
        if (segGpu) { x.seg = segGpu; x.patchAssets = [segGpu.tab]; c.bind(ref, 'u_tab', segGpu.tab); }
        if (adopted) x.asset = usedAsset;
        if (usedAsset) { x.texRef = usedAsset; if (!keptOwn || swapped) c.bind(ref, 'u_tex', usedAsset); }
        if (usedPatch) { x.patch = usedPatch; c.bind(ref, 'u_idx', usedPatch.idx); c.bind(ref, 'u_atl', usedPatch.atl); }
        if (decoded) x.decoded = true;
        const t = this.theme;
        if (w.type === 'atext') {
            const a = this._atlas(w.font, x.ci);
            x.atlas = a;
            x.cells = Math.max(1, Math.min(32, isNum(w.cells) ? Math.floor(w.cells) : Math.floor(w.w / a.cellW)));
            c.bind(ref, 'u_font', a.ref);
            c.uniform(ref, 'u_cells', [x.cells]);
            c.uniform(ref, 'u_grid', [a.cols, a.rows]);
            c.uniform(ref, 'u_color', rgba(color(t, w.color || 'fg')));
            c.uniform(ref, 'u_text', this._atlasCodes(x, ''), { type: 'vec4' });
            if (w.w !== x.cells * a.cellW || w.h !== a.cellH) {
                this.log.info('widget "' + w.id + '": ' + x.cells + ' cells of ' + (w.w / x.cells).toFixed(1) + 'x' + w.h +
                    ' px; the glyphs keep their shape at w ' + x.cells * a.cellW + ', h ' + a.cellH);
            }
        } else if (w.type === 'picture' || w.type === 'needle' || w.type === 'segments') {
            // a compressed picture in a sheet, or with compressed pictures refused: its pixels decoded
            let p = x.texRef ? pictures.get(w.picture) : pictures.rgbaOf(w.type === 'segments' ? this._pagePic(w) : w.picture);
            if (!p) { this.log.warn('widget "' + w.id + '": no picture "' + w.picture + '" in hud/pictures'); return; }
            // (0.85.0) a GPU zone bar drawn as pixels after all (its assets refused): its picture without the ETC2 padding
            // (rows on top, columns on the right)
            if (w.gpu && !x.seg && p.rgba && p.w >= w.w && p.h >= w.h && (p.w !== w.w || p.h !== w.h)) {
                const pad = p.h - w.h, rgba = Buffer.alloc(w.w * w.h * 4);
                for (let y = 0; y < w.h; y++) p.rgba.copy(rgba, y * w.w * 4, ((y + pad) * p.w) * 4, ((y + pad) * p.w + w.w) * 4);
                p = { w: w.w, h: w.h, px: p.px, py: p.py, rgba };
            }
            // a piece of a picture (round BMW's gear letter): crop [x, y, w, h] in the picture's px
            const cw = w.crop ? w.crop[2] : p.w, chh = w.crop ? w.crop[3] : p.h;
            if (!x.seg && !(w.stretch && w.type === 'picture' && !sheet) && (cw !== w.w || chh !== w.h)) { this.log.warn('widget "' + w.id + '": picture "' + w.picture + '" is ' + cw + 'x' + chh + ', the widget ' + w.w + 'x' + w.h); return; }
            if (x.seg) this._segGpuSetup(x, p);
            else if (x.texRef) {
                const g = this.cut;
                c.uniform(ref, 'u_size', [w.w, w.h]);
                c.uniform(ref, 'u_shift', [w.pixelShift || 0]);
                c.uniform(ref, 'u_alpha', [1]);
                c.uniform(ref, 'u_cut', g ? [g[0] - w.x, g[1] - w.y, g[2], g[3]] : [0, 0, 0, 0]);
                const tw = p.tw || p.w, th = p.th || p.h;      // the texture's size (padded to whole 4x4 blocks)
                c.uniform(ref, 'u_src', w.crop ? [w.crop[0], w.crop[1], tw, th] : [0, 0, tw, th]);
                if (x.patch && p.patch) {
                    c.uniform(ref, 'u_patch', [p.patch.t, p.patch.aw / p.patch.t]);
                    c.uniform(ref, 'u_isz', [p.patch.iw, p.patch.ih, p.patch.aw, p.patch.ah]);
                }
            } else if (w.type === 'segments') {
                // starts with nothing lit; _update lights what the value says
                x.pic = p; x.lit = 0; x.value = null; x.t = 0; x.zoneSt = null; x.zoneInfo = null; x.segCache = null; x.plainCache = null;
                if (w.pages) { x.baseW = w; x.w = this._pageW(w); }      // (0.89) the page's own measure and steps
                this._blit(x, null, Buffer.alloc(w.w * w.h * 4, 0));
            } else if (!keptOwn || swapped) {
                const full = w.pixelShift ? shiftPixels(p.rgba, p.w, p.h, w.pixelShift) : p.rgba;
                this._blit(x, null, w.crop ? cropRGBA(full, p.w, w.crop) : full);
            }
            if (w.type === 'needle') {
                // the pivot, in px from the layer's top-left (the layout's, else the picture's own); the turn follows in _update
                const pv = Array.isArray(w.pivot) ? w.pivot : [p.px, p.py];
                c.set(ref, { px: pv[0], py: pv[1] });
                x.value = null; x.angle = null; x.t = 0;
            }
        } else if (w.type === 'gridlabels') this._paintGridLabels(x);
        else if (w.type === 'icon') this._blit(x, null, paintIcon(w.icon, w.w, w.h, color(t, w.color || 'fg')));
        else if (w.type === 'sdash') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_geo', w.geo);
            c.uniform(ref, 'u_k', w.k);
            c.uniform(ref, 'u_w', [w.band]);
            c.uniform(ref, 'u_inner', [w.inner || w.band + 18]);
            c.uniform(ref, 'u_scale', w.scale || [w.geo[2], w.geo[0]]);
            c.uniform(ref, 'u_ticks', w.ticks);
            const [redFrom, orange] = this._redMarks(w.rpmMax || 8000);
            c.uniform(ref, 'u_redFrom', [redFrom]);
            c.uniform(ref, 'u_orange', [orange]);
            c.uniform(ref, 'u_fuelSeg', w.fuelSeg);
            c.uniform(ref, 'u_oilSeg', w.oilSeg);
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            c.uniform(ref, 'u_strip', w.strip);
            c.uniform(ref, 'u_topEnd', [w.topEnd]);
        } else if (w.type === 'mdash') {
            const ty = w.tyres || [0, 0, 0], L = w.gaugeL || {}, R = w.gaugeR || {}, b = w.blade || {};
            const bars = Array.isArray(w.segbars) ? w.segbars.slice(0, 4) : [];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_card', w.card || [0, 0, 0, 0]);
            c.uniform(ref, 'u_cardTop', w.cardTop || [0, 0, -99999]);
            c.uniform(ref, 'u_cardCutR', w.cardCutR || [0, 0, 0]);
            c.uniform(ref, 'u_cardFill', [isNum(w.cardFill) ? w.cardFill : 0]);
            c.uniform(ref, 'u_blade', [isNum(b.xm) ? b.xm - w.x : 99999, (b.ym || 0) - w.y, b.kTop || 0, b.kBot || 0]);
            c.uniform(ref, 'u_bladeB', [b.round || 40, isNum(w.bladeGap) ? w.bladeGap : 14]);
            c.uniform(ref, 'u_line', w.line || [0, -99, 0, 1]);
            c.uniform(ref, 'u_tyre', [ty[0] - w.x, ty[1] - w.y, ty[2] || 0]);
            c.uniform(ref, 'u_mark', w.mark || [0, 0, 0]);
            c.uniform(ref, 'u_red', rgb(t.hot));
            [0, 1, 2, 3].forEach((i) => {
                const s = bars[i];
                c.uniform(ref, 'u_seg' + i, s ? [s.x - w.x, s.y - w.y, s.w, s.h] : [0, 0, 0, 0]);
            });
            c.uniform(ref, 'u_segMax', [0, 1, 2, 3].map((i) => (bars[i] && bars[i].max) || 1));
            c.uniform(ref, 'u_segSlant', [isNum(w.segSlant) ? w.segSlant : 9]);
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            x.gauges = [['u_gaugeL', L], ['u_gaugeR', R]];
            x.bars = bars;
        } else if (w.type === 'mtach') {
            const max = w.max || 8000, [redFrom, orange] = this._redMarks(max);
            const right = w.side === 'right';
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_side', [right ? 1 : -1]);
            c.uniform(ref, 'u_geoA', [w.y0 - w.y, w.y8 - w.y, w.ym - w.y, right ? w.x + w.w - w.xm : w.xm - w.x]);
            c.uniform(ref, 'u_geoB', [w.kTop, w.kBot, w.round || 40]);
            c.uniform(ref, 'u_wid', [w.wBot, w.wTop, w.wBend || 0]);
            c.uniform(ref, 'u_ticks', [max / 1000]);
            c.uniform(ref, 'u_orange', [orange]);
            c.uniform(ref, 'u_redFrom', [redFrom]);
            c.uniform(ref, 'u_red', rgb(t.hot));
        }
        else if (w.type === 'grid') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_step', [w.step || 50]);
            c.uniform(ref, 'u_major', [w.major || 2]);
            c.uniform(ref, 'u_minor', rgba([255, 255, 255, 90]));
            c.uniform(ref, 'u_majorC', rgba([0, 255, 140, 255]));
        } else if (w.type === 'stripe') this._paintStripe(x);
        else if (w.type === 'scale') this._paintScale(x);
        else if (w.type === 'shiftbar') {
            const max = this._barMax(), red = this.setting('redline');
            const midAt = t.bar.midAt === 'shift' ? (red - 1500) / max : t.bar.midAt;
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_segs', [w.segments || 40]);
            c.uniform(ref, 'u_low', rgb(t.bar.low));
            c.uniform(ref, 'u_mid', rgb(t.bar.mid));
            c.uniform(ref, 'u_high', rgb(t.bar.high));
            c.uniform(ref, 'u_midAt', [midAt]);
            c.uniform(ref, 'u_highAt', [(red - 500) / max]);
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_flash', [0]);
        } else if (w.type === 'dial') {
            const D = this._dialScale(w);
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_start', [(w.start === undefined ? 225 : w.start) * Math.PI / 180]);
            c.uniform(ref, 'u_sweep', [(w.sweep === undefined ? 270 : w.sweep) * Math.PI / 180]);
            c.uniform(ref, 'u_ticks', [D.ticks]);
            c.uniform(ref, 'u_minor', [w.minor || 4]);
            c.uniform(ref, 'u_redFrom', [w.measure === 'rpm' ? this._redMarks(D.max)[0] : (isNum(w.redFrom) ? w.redFrom : 2)]);
            c.uniform(ref, 'u_ringW', [w.ringW || 14]);
            c.uniform(ref, 'u_ring', rgb(color(t, w.ring || 'line')));
            c.uniform(ref, 'u_ring2', rgb(color(t, w.ring2 || 'dim')));
            c.uniform(ref, 'u_tick', rgb(color(t, w.tick || 'fg')));
            c.uniform(ref, 'u_needle', rgb(color(t, w.needle || 'hot')));
            c.uniform(ref, 'u_red', rgb(t.hot));
            c.uniform(ref, 'u_face', rgb(color(t, w.face || 'bg')));
            c.uniform(ref, 'u_hot', [0]);
        } else if (w.type === 'gmeter') {
            const L = color(t, w.line || 'dim');
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_line', rgba([L[0], L[1], L[2], isNum(w.lineAlpha) ? w.lineAlpha : 150]));
            c.uniform(ref, 'u_c1', rgb(color(t, w.dot || 'fg')));
            c.uniform(ref, 'u_c2', rgb(G_AMBER));
            c.uniform(ref, 'u_c3', rgb(t.hot));
            c.uniform(ref, 'u_at', [0.5, 0.8]);
            c.uniform(ref, 'u_envC', rgb(color(t, w.envColor || 'fg')));
            c.uniform(ref, 'u_envOn', [w.envelope === false ? 0 : 1]);
            c.uniform(ref, 'u_g', [0, 0]);
            c.uniform(ref, 'u_trailN', [0]);
            c.uniform(ref, 'u_trail', new Array(32).fill(0), { type: 'vec4' });
            c.uniform(ref, 'u_env', new Array(G_SECTORS).fill(0), { type: 'vec4' });
        } else if (w.type === 'revarc') {
            const max = this._barMax(), red = this.setting('redline');
            const midAt = t.bar.midAt === 'shift' ? (red - 1500) / max : t.bar.midAt;
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_center', w.center);
            c.uniform(ref, 'u_r', [w.r]);
            c.uniform(ref, 'u_w', [w.band || 40]);
            c.uniform(ref, 'u_start', [w.start * Math.PI / 180]);
            c.uniform(ref, 'u_sweep', [w.sweep * Math.PI / 180]);
            c.uniform(ref, 'u_segs', [w.segments || 30]);
            c.uniform(ref, 'u_low', rgb(t.bar.low));
            c.uniform(ref, 'u_mid', rgb(t.bar.mid));
            c.uniform(ref, 'u_high', rgb(t.bar.high));
            c.uniform(ref, 'u_midAt', [midAt]);
            c.uniform(ref, 'u_highAt', [(red - 500) / max]);
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_flash', [0]);
            c.uniform(ref, 'u_value', [0]);
        } else if (w.type === 'meter') {
            const cs = w.colors || ['fg', 'fg', 'hot'];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_segs', [w.segments || 20]);
            c.uniform(ref, 'u_gap', [isNum(w.gap) ? w.gap : 4]);
            c.uniform(ref, 'u_vertical', [w.vertical ? 1 : 0]);
            c.uniform(ref, 'u_c1', rgb(color(t, cs[0])));
            c.uniform(ref, 'u_c2', rgb(color(t, cs[1] || cs[0])));
            c.uniform(ref, 'u_c3', rgb(color(t, cs[2] || cs[1] || cs[0])));
            c.uniform(ref, 'u_at', w.at || [1, 1]);
            c.uniform(ref, 'u_track', rgba(color(t, w.trackColor || 'track')));
            c.uniform(ref, 'u_peak', [-1]);
            c.uniform(ref, 'u_peakC', rgb(color(t, w.peakColor || 'fg')));
        } else if (w.type === 'arc') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_peak', [-1]);
            c.uniform(ref, 'u_peakC', rgb(color(t, w.peakColor || 'fg')));
            c.uniform(ref, 'u_color', rgb(color(t, w.color || 'arc')));
            c.uniform(ref, 'u_track', rgba(color(t, w.trackColor || 'track')));
            c.uniform(ref, 'u_width', [w.width || 7]);
            c.uniform(ref, 'u_butt', [w.cap === 'butt' ? 1 : 0]);   // "cap": "butt" flat ends (default round)
            c.uniform(ref, 'u_alpha', [isNum(w.alpha) ? w.alpha : 1]);   // (0.73) "alpha": the lit arc see-through
            c.uniform(ref, 'u_start', [(w.start === undefined ? 225 : w.start) * Math.PI / 180]);
            c.uniform(ref, 'u_sweep', [(w.sweep === undefined ? 270 : w.sweep) * Math.PI / 180]);
        } else if (w.type === 'segbar') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_segs', [w.max]);
            c.uniform(ref, 'u_on', rgba(color(t, w.color || 'hot')));
            c.uniform(ref, 'u_offC', rgba(color(t, 'track')));
            c.uniform(ref, 'u_slant', [w.slant || 0]);
        } else if (w.type === 'revbar') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_top', [w.top || 8]);
            c.uniform(ref, 'u_barH', [w.barH]);
            c.uniform(ref, 'u_slant', [w.slant || 12]);
            c.uniform(ref, 'u_max', [this._barMax(w)]);
            c.uniform(ref, 'u_red', [this.setting('redline')]);
            c.uniform(ref, 'u_from', rgb(t.rev.from));
            c.uniform(ref, 'u_to', rgb(t.rev.to));
            c.uniform(ref, 'u_hot', rgb(t.hot));
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_tick', rgba(t.dim));
            c.uniform(ref, 'u_fg', rgba(t.fg));
        } else if (w.type === 'glowbg') {
            const gl = w.glow, c4 = (v) => [v[0] / 255, v[1] / 255, v[2] / 255, isNum(v[3]) ? v[3] : 1];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_org', [w.x, w.y]);
            c.uniform(ref, 'u_panel', gl.panel || [1920, 720]);
            c.uniform(ref, 'u_base', c4(gl.base).slice(0, 3));
            c.uniform(ref, 'u_shape', [gl.r || 1050, gl.squash || 0.85]);
            [0, 1, 2, 3, 4].forEach((i) => c.uniform(ref, 'u_g' + i, c4(gl.stops[i])));
            c.uniform(ref, 'u_shade', gl.shade || [0.55, 0.7]);
        } else if (w.type === 'ringtint') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_r', [w.r0, w.r1]);
            c.uniform(ref, 'u_color', [1, 1, 1]);
            c.uniform(ref, 'u_alpha', [0]);
            c.uniform(ref, 'u_fade', [w.mode === 'glow' ? 1 : 0]);
            c.uniform(ref, 'u_fill', [w.r1 + 8, 0]);
            c.uniform(ref, 'u_color2', [1, 1, 1]);
        } else if (w.type === 'lights') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_n', [w.count || 12]);
            c.uniform(ref, 'u_tail', [w.tail || 0]);
            c.uniform(ref, 'u_round', [w.round ? 1 : 0]);
            c.uniform(ref, 'u_green', rgb(LIGHTS.green));
            c.uniform(ref, 'u_yellow', rgb(LIGHTS.yellow));
            c.uniform(ref, 'u_red', rgb(LIGHTS.red));
            c.uniform(ref, 'u_blue', rgb(LIGHTS.blue));
            c.uniform(ref, 'u_off', [w.off === undefined ? 0.14 : w.off]);
        } else if (w.type === 'bandflash') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_org', [w.x, w.y]);
            c.uniform(ref, 'u_geo', w.geo);
            c.uniform(ref, 'u_top', w.top);
            c.uniform(ref, 'u_h', [w.bandH]);
            c.uniform(ref, 'u_color', [1, 1, 1]);
            c.uniform(ref, 'u_on', [0]);
        } else if (w.type === 'fill') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_color', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
        } else if (w.type === 'box') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_fill', rgba(color(t, w.fill || 'panel')));
            c.uniform(ref, 'u_line', rgba(color(t, w.line || 'line')));
            c.uniform(ref, 'u_head', rgba(color(t, w.headColor || 'head')));
            c.uniform(ref, 'u_headH', [w.head || 0]);
            c.uniform(ref, 'u_border', [w.border === undefined ? 2 : w.border]);
            c.uniform(ref, 'u_radius', [w.radius || 0]);
        } else if (w.type === 'swatch') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_n', [w.steps || 11]);
        } else if (w.type === 'swatchimg') this._blit(x, null, calibration.swatchImage(w.w, w.h, w.steps || 11));
        else if (w.type === 'boxes') {
            // the box list goes up as two vec4 arrays (x, y, w, h and headH, border, radius, headKind), 12 slots
            const list = (Array.isArray(w.boxes) ? w.boxes : []).filter((b) => b && isNum(b.x) && isNum(b.y) && isNum(b.w) && isNum(b.h)
                && !(b.toggle && !this._toggleOn(b.toggle))).slice(0, 12);
            const rects = [], styles = [];
            for (let i = 0; i < 12; i++) {
                const b = list[i];
                rects.push(b ? b.x - w.x : 0, b ? b.y - w.y : 0, b ? b.w : 0, b ? b.h : 0);
                styles.push(b ? b.head || 0 : 0, b ? (b.border === undefined ? 2 : b.border) : 0, b ? b.radius || 0 : 0, b && b.headColor === 'accent' ? 1 : 0);
            }
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_bg', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            c.uniform(ref, 'u_n', [list.length]);
            c.uniform(ref, 'u_box', rects, { type: 'vec4' });
            c.uniform(ref, 'u_boxStyle', styles, { type: 'vec4' });
            c.uniform(ref, 'u_fill', rgba(color(t, w.fill || 'panel')));
            c.uniform(ref, 'u_line', rgba(color(t, w.line || 'line')));
            c.uniform(ref, 'u_head', rgba(color(t, w.head || 'head')));
            c.uniform(ref, 'u_accent', rgba(color(t, w.accent || 'accent')));
        } else if (w.type === 'tiles') {
            const list = this._tiles(w), rects = [];
            for (let i = 0; i < TILE_MAX; i++) {
                const b = list[i];
                rects.push(b ? b.x - w.x : 0, b ? b.y - w.y : 0, b ? b.w : 0, b ? b.h : 0);
            }
            const zc = w.colors || ['bar1', 'bar2', 'hot'];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_bg', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_n', [list.length]);
            c.uniform(ref, 'u_tile', rects, { type: 'vec4' });
            c.uniform(ref, 'u_geo', [isNum(w.radius) ? w.radius : 8, isNum(w.border) ? w.border : 1.5, isNum(w.strip) ? w.strip : 3, w.barH || 6]);
            c.uniform(ref, 'u_fill', rgba(color(t, w.fill || 'panel')));
            c.uniform(ref, 'u_warn', rgba(color(t, w.warn || 'warn')));
            c.uniform(ref, 'u_line', rgba(color(t, w.line || 'line')));
            c.uniform(ref, 'u_track', rgba(color(t, w.trackColor || 'track')));
            c.uniform(ref, 'u_accent', rgb(color(t, w.accent || 'accent')));
            c.uniform(ref, 'u_c1', rgb(color(t, zc[0])));
            c.uniform(ref, 'u_c2', rgb(color(t, zc[1] || zc[0])));
            c.uniform(ref, 'u_c3', rgb(color(t, zc[2] || zc[1] || zc[0])));
            c.uniform(ref, 'u_at', w.at || [0.6, 0.85]);
        }
        this._update(x, Date.now(), true);
    }

    /** A tiles widget's tiles in use: [{ x, y, w, h, slot, bar }], the ones with a valid rect, toggles on, TILE_MAX at most. */
    _tiles(w) {
        return (Array.isArray(w.tiles) ? w.tiles : []).filter((b) => b && isNum(b.x) && isNum(b.y) && isNum(b.w) && isNum(b.h)
            && !(b.toggle && !this._toggleOn(b.toggle))).slice(0, TILE_MAX);
    }

    /** A widget's map hole in layer px, inset by "holeInset" (6) a side, while "holeWhen" is on; else no hole. */
    _hole(w) {
        const on = w.holeWhen === true || (w.holeWhen && this.setting(w.holeWhen) === true);   // true: always cut
        const h = w.hole && on ? w.hole : null;
        if (!h) return [0, 0, 0, 0];
        const inset = isNum(w.holeInset) ? w.holeInset : 6;
        return [h[0] + inset - w.x, h[1] + inset - w.y, Math.max(0, h[2] - 2 * inset), Math.max(0, h[3] - 2 * inset)];
    }

    _holeRadius(w) { return isNum(w.holeRadius) ? w.holeRadius : 28; }

    _tick() {
        const now = Date.now();
        this._cork();
        try { this._tickInner(now); } finally { this._uncork(); this._slow('cluster tick', Date.now() - now); }
    }

    /** (0.59.0) Every connection's messages held until _uncork(): one socket write for a tick (cluster_render_client cork). */
    _cork() { this.clients.forEach((c) => { if (typeof c.cork === 'function') c.cork(); }); }
    _uncork() { this.clients.forEach((c) => { if (typeof c.uncork === 'function') c.uncork(); }); }

    /** (0.59.0) The needles' motion, the Lab's Needle motion: 'glide' (the default), 'raw' or 'classic' (0.58). */
    _motion() { const m = this.setting('needleMotion'); return m === 'raw' || m === 'classic' ? m : 'glide'; }

    /** a piece of work that took ms: named in the log's stall lines (kit/runtime/mgu.js, 0.50.14) */
    _slow(name, ms) { if (this.ctx && typeof this.ctx.slow === 'function') this.ctx.slow(name, ms); }

    _tickInner(now) {
        this._smoothRpm(now);
        // the 0-60 timer only on the car's own data (the demo drive would set a best time)
        if (!this.car.data().demo) this.runs.update(this.car.data().speed, now, this.setting('units') === 'us' ? 'us' : 'metric');
        this._trip(now);
        this._gTick(now);
        const b = this._boost();
        if (isNum(b) && (!isNum(this.boostPeak) || b > this.boostPeak)) this.boostPeak = b;
        if (!this.client.ready) return;
        // shift light: blink the whole bar at 8 Hz once the rpm reaches the redline
        const rpm = this._raw('rpm');
        const flashing = !this.intro && isNum(rpm) && rpm >= this.setting('redline') - 150;
        this.flash = flashing ? Math.floor(now / 62.5) % 2 === 0 : false;
        this._guard('intro', () => this._introTick(now));
        if (this.curtain) this._guard('curtain', () => this._curtainTick(now));
        if (this.held) this._guard('hold', () => this._holdTick(now));
        if (this.bcQueued) this._guard('bc queue', () => this._bcQueueTick(now));
        // (no closure or label per widget and tick: Apex's 113 widgets at 20 Hz made thousands a second; a widget whose
        // connection to cluster-render is full waits for the next tick, as the needles do, instead of queueing behind it)
        this.widgets.forEach((x) => {
            if (x.w.spring || (x.c && x.c.blocked)) return;
            try { this._update(x, now, false); } catch (e) { this._widgetError(x, e); }
        });
        this._failsafe(now, false);
    }

    /** (0.83.4) The fast work only for a theme that uses it: the needle timer (every NEEDLE_FAST_MS) while a widget has a
     *  "spring", the rpm read between the car's notifications (rpmFast) while an rpm needle or spring bar shows it. */
    _fastSet(shown) {
        const springs = shown.some((w) => !!w.spring);
        this.rpmFast = shown.some((w) => w.measure === 'rpm' && (w.type === 'needle' || !!w.spring));
        if (springs && !this.needleTimer && this.started) this.needleTimer = setInterval(() => this._guard('needles', () => this._needleTick()), NEEDLE_FAST_MS);
        else if (!springs && this.needleTimer) { clearInterval(this.needleTimer); this.needleTimer = null; }
    }

    /** A widget's update failed: logged as _guard() logs it. */
    _widgetError(x, e) { this.log.error('hud widget ' + x.w.id + ': ' + (e && e.stack || e)); }

    /**
     * The "spring" needles, so they sweep instead of stepping at the tick's 20: every NEEDLE_FAST_MS (0.59.0, glide
     * and raw), 30 times a second (NEEDLE_MS) in classic; all of a tick's turns in one write.
     */
    _needleTick() {
        if (!this.client.ready || !this.widgets.size) return;
        const now = Date.now();
        if (this._motion() === 'classic' && now - (this.needleRunAt || 0) < NEEDLE_MS - 4) return;
        this.needleRunAt = now;
        const gap = this.needleT ? now - this.needleT : 0;
        this.needleT = now;
        if (gap > NEEDLE_LATE_MS) {
            this.needleLate = Math.max(this.needleLate || 0, gap);
            if (now - (this.needleLogAt || 0) >= NEEDLE_LOG_MS) {
                this.needleLogAt = now;
                this.log.info('needles: a tick came ' + this.needleLate + ' ms after the one before (every ' + (this._motion() === 'classic' ? NEEDLE_MS : NEEDLE_FAST_MS) + ' ms asked); the app is busy');
                this.needleLate = 0;
            }
        }
        // a theme coming in (the old one held): its pictures are being sent, the needles wait for it
        if (this.held) return;
        const t0 = Date.now();
        this._cork();
        try { this._springs(now); } finally { this._uncork(); }
        this._slow('needles', Date.now() - t0);
    }

    _springs(now) {
        this.widgets.forEach((x) => {
            if (!x.w.spring) return;
            // the socket to cluster-render full: nothing more queued behind it (the spring keeps the time, the next tick catches up)
            if (x.c && x.c.blocked) return;
            try {
                if (x.w.type === 'needle') this._updateNeedle(x, now, false);
                else if (x.w.type === 'segments') this._updateSegments(x, now, false);
                else if (x.w.type === 'arc') this._updateArcMove(x, now, false);
            } catch (e) { this._widgetError(x, e); }
        });
    }

    /**
     * The fail-safe (FS_* above): renew every layer's hold-then-vanish animation, or vanish now while the speed is
     * stale. force: at once (a rebuild, a change of state), else every FS_REARM_MS. Each layer's hold value is its own
     * scale ("Leave BMW's bottom strip clear" squeezes the panel's), about the pivot _place() set.
     */
    _failsafe(now, force) {
        if (!this.placed.length || this.fsOff) { this.fsAt = 0; return; }
        const age = this._speedAge();
        if (age !== null) this.fsFresh = 0; else if (!this.fsFresh) this.fsFresh = now;
        const hide = age !== null || (this.fsHidden === true && now - this.fsFresh < FS_RESHOW_MS);
        if (hide !== (this.fsHidden === true)) {
            this.fsHidden = hide; force = true;
            if (hide) this.log.warn('fail-safe: moving and no new speed for ' + age + ' ms: our layers hidden, the car\'s own show');
            else this.log.info('fail-safe: fresh speed again: our layers back');
        }
        if (!force && now - (this.fsAt || 0) < FS_REARM_MS) return;
        if (this.fsAt) this.fsGap = Math.max(this.fsGap || 0, now - this.fsAt);
        if (now - (this.fsLogAt || 0) >= FS_LOG_MS) {
            if (this.fsGap > 2 * FS_REARM_MS) this.log.info('fail-safe: longest gap between renewals ' + this.fsGap + ' ms (layers vanish after ' + FS_HOLD_MS + ')');
            this.fsLogAt = now; this.fsGap = 0;
        }
        this.fsAt = now;
        const st = this._stripSy(), sc = this._scale(), s = st !== 1 ? [1, st] : [sc, sc];
        const keys = hide ? '0:0,0,0' : '0:' + s[0] + ',' + s[1] + ',1 ' + FS_HOLD_MS + ':0,0,0';
        // (a theme held while the next one comes, too: its fail-safe would take it away after FS_HOLD_MS)
        const all = this.held ? this.placed.concat(this.held.old.placed || []) : this.placed;
        all.forEach((l) => this._guard('fail-safe', () => l.c.animate(l.ref, { anim: FS_ANIM, property: 'scale', keys, loop: false, interp: 'step' })));
    }
    /** ms since the car last sent the speed while it was FS_MOVING_KMH or more and that is over FS_STALE_MS ago, else null */
    _speedAge() {
        const d = this.car.data();
        if (d.demo || typeof this.car.ageOf !== 'function' || !isNum(d.speed) || d.speed < FS_MOVING_KMH) return null;
        const a = this.car.ageOf('speed');
        return isNum(a) && a > FS_STALE_MS ? a : null;
    }

    /** This drive's distance and moving time (the car's own data only; standing still doesn't count). */
    _trip(now) {
        const d = this.car.data(), dt = this.tripT ? Math.min(1000, now - this.tripT) : 0;
        this.tripT = now;
        // (0.83.0) the fuel, standing still too (the idle counts in an average, as BMW's), while the rate is fresh
        if (!d.demo && isNum(this.rateLph) && now - this.rateAt < RATE_STALE_MS) {
            this.tripFuelL += this.rateLph * dt / 3600000;
            if (isNum(d.speed) && d.speed >= 2) this.fuelKm += d.speed * dt / 3600000;
        }
        if (d.demo || !isNum(d.speed) || d.speed < 2) return;
        this.tripKm += d.speed * dt / 3600000;
        this.tripMs += dt;
    }

    /** km/h: the average moving speed this drive, from the first minute on (null before it, 54 on the demo). */
    _avgSpeed() {
        if (this.car.data().demo) return 54;
        return this.tripMs >= 60000 ? this.tripKm / (this.tripMs / 3600000) : null;
    }

    /** BMW-like tach: a 120 ms filter, and a readout that moves in 50 rpm steps, only by 40 rpm or more. */
    _smoothRpm(now) {
        const test = this._testRpm(now);
        const intro = this.intro ? this._introValue('rpm', () => this.car.data().rpm) : undefined;
        const raw = isNum(intro) ? intro : isNum(test) ? test : this.car.data().rpm;
        const dt = this.lastTickT ? Math.min(500, now - this.lastTickT) : 0;
        this.lastTickT = now;
        this.rpmIn = isNum(raw) ? raw : null;       // unfiltered, for an rpm needle (its own filter is the only one)
        if (!isNum(raw)) { this.rpmF = null; this.rpmShown = null; return; }
        // (0.51.1) the car's rpm drawn ahead between its samples (_rpmAhead), so the bars (Vintage, VFD, Ember) climb
        // evenly instead of in steps; the start animation's and the shift test's values as they are
        const ahead = isNum(intro) || isNum(test) ? raw : this._rpmAhead(raw, now);
        this.rpmF = isNum(this.rpmF) ? this.rpmF + (ahead - this.rpmF) * (1 - Math.exp(-dt / 120)) : ahead;
        if (!isNum(this.rpmShown) || Math.abs(this.rpmF - this.rpmShown) >= 40) this.rpmShown = Math.max(0, Math.round(this.rpmF / 50) * 50);
    }

    /** A needle's value now, in the units of its "table": speed km/h, rpm, fuel 0..1, oil / coolant C, or any _raw() name. */
    _needleValue(measure) {
        const d = this.car.data();
        if (this.intro && (measure === 'speed' || measure === 'oil' || measure === 'coolant')) {
            const v = this._introValue(measure, () => d[measure]);
            if (v !== undefined) return v;
        }
        if (measure === 'speed') return d.speed;
        if (measure === 'oil' || measure === 'coolant') return d[measure];
        // rpm: as the car (or the start animation, the shift test) gives it; filtered twice it trailed a shift by half a second
        // (0.59.0) drawn ahead only in the classic motion: a glide goes to the car's own reading
        if (measure === 'rpm') return this.intro || this.testAt !== null ? this.rpmIn : this._motion() === 'classic' ? this._rpmAhead(d.rpm, Date.now()) : d.rpm;
        return this._raw(measure);
    }

    /**
     * The rpm between two of the car's samples (Zeiger 0.51.1, as Redline's HUD does it: cauliflowermossgrape/idrive7-apps
     * apps/redline/hud.js smooth()). The car sends the rpm only 10-20 times a second, so a needle on a quick spring
     * reached each sample and stood until the next: it stepped. Between samples the value now goes on along the last
     * climb or fall, for at most 1.2 sample intervals and RPM_AHEAD_MS; a new sample replaces the estimate. No estimate
     * after a gap over 300 ms, for a jump over 8000 rpm/s (a glitch) or under 200 rpm/s; a climb's estimate stops at the
     * redline. How often samples come is logged (the first time after 200, then every 10 minutes).
     */
    _rpmAhead(rpm, now) {
        const sm = this.rpmSm || (this.rpmSm = { r: null, t: 0, rate: 0, dt: 0, n: 0, logged: 0, sent: 0 });
        if (!isNum(rpm)) { sm.r = null; return rpm; }
        if (rpm !== sm.r || now - sm.t >= 500) {
            const dt = now - sm.t, ok = sm.r !== null && dt > 15 && dt < 300;
            sm.rate = ok ? (rpm - sm.r) * 1000 / dt : 0;
            if (Math.abs(sm.rate) > 8000) sm.rate = 0;
            if (ok) { sm.dt = sm.dt ? sm.dt * 0.95 + dt * 0.05 : dt; sm.n++; }
            sm.r = rpm; sm.t = now;
            if (sm.n >= 200 && now - sm.logged > 600000) {
                const secs = sm.logged ? (now - sm.logged) / 1000 : 0;
                this.log.info('rpm: the car sends it every ' + Math.round(sm.dt) + ' ms (' + Math.round(1000 / sm.dt) + ' a second)' +
                    (secs ? ', rpm needle angles sent ' + Math.round(sm.sent / secs) + ' a second' : '') + ', drawn ahead between samples');
                sm.logged = now; sm.sent = 0;
            }
            return rpm;
        }
        const win = Math.min(sm.dt ? sm.dt * 1.2 : 100, RPM_AHEAD_MS);
        if (Math.abs(sm.rate) < 200 || now - sm.t > win) return rpm;
        const red = this.setting('redline'), top = isNum(red) && red > 0 ? red : 9000;
        const est = Math.max(0, Math.round(rpm + sm.rate * (now - sm.t) / 1000));
        return sm.rate > 0 ? Math.max(rpm, Math.min(est, top)) : est;
    }

    /**
     * A needle: its value through a 120 ms filter (the car sends speed and temperatures a few times a second),
     * then the angle from its table (value -> degrees clockwise from 12 o'clock, straight lines between the
     * points, held at the ends), sent only when it moves a tenth of a degree. "glide": ms also has the renderer
     * play the turn over that long instead of jumping (cluster-render animations; not drawn by the bench).
     * No value (no data): the needle rests at the table's first point.
     */
    /**
     * x.value following raw: through the widget's filter ("lag" ms, 120), or on its "spring" { f: Hz, z: damping }, as
     * a mechanical gauge (pulled to the value; z under 1 swings a little past and settles), in 4 ms steps. null: none.
     */
    _follow(x, raw, now) {
        const w = x.w, dt = x.t ? Math.min(500, now - x.t) : 0;
        x.t = now;
        const lag = isNum(w.lag) && w.lag > 0 ? w.lag : 120, sp = w.spring;
        if (!isNum(raw)) { x.value = null; x.vel = 0; }
        else if (!isNum(x.value)) { x.value = raw; x.vel = 0; }
        else if (sp) {
            const om = 2 * Math.PI * (sp.f || 6), z = isNum(sp.z) ? sp.z : 0.7;
            for (let t = dt / 1000; t > 0; t -= 0.004) {
                const h = Math.min(t, 0.004), a = om * om * (raw - x.value) - 2 * z * om * (x.vel || 0);
                x.vel = (x.vel || 0) + a * h; x.value += x.vel * h;
            }
        } else x.value = x.value + (raw - x.value) * (1 - Math.exp(-dt / lag));
        return x.value;
    }

    /**
     * (0.59.0) x.value following raw by the Lab's Needle motion (GLIDE_* above): a "spring" widget glides (a straight
     * turn from where it is to each new reading, over a little more than the time between readings) or takes the
     * reading as it is; classic, and every widget without a spring, as _follow().
     */
    _move(x, raw, now) {
        const mode = this._motion();
        if (!x.w.spring || mode === 'classic') return this._follow(x, raw, now);
        // (a new turn starts at the last frame, where x.value is: started now, this frame would repeat the last one)
        const prev = isNum(x.t) && x.t < now ? x.t : now;
        x.t = now; x.vel = 0;
        if (!isNum(raw)) { x.value = null; x.g = null; return null; }
        const g = x.g || (x.g = { from: raw, to: raw, t0: now, ms: 0, at: 0, every: 0 });
        if (raw !== g.to) {
            const gap = g.at ? now - g.at : 0;
            if (gap > 0 && gap < GLIDE_MAX_MS) g.every = g.every ? g.every * 0.8 + gap * 0.2 : gap;
            g.at = now;
            this._motionCount(x, now);
            const from = isNum(x.value) ? x.value : raw, span = this._span(x.w);
            const jump = span > 0 && Math.abs(raw - from) >= span * GLIDE_JUMP;
            g.from = from; g.to = raw; g.t0 = prev;
            g.ms = mode === 'raw' ? 0 : jump ? GLIDE_MIN_MS : Math.round(Math.max(GLIDE_MIN_MS, Math.min(GLIDE_MAX_MS, g.every || 100)) * GLIDE_STRETCH);
        }
        const f = g.ms > 0 ? Math.min(1, (now - g.t0) / g.ms) : 1;
        x.value = g.from + (g.to - g.from) * f;
        return x.value;
    }

    /**
     * (0.60.0) A layout with "hostMap" (Horizon): Waze's map in the theme while it streams. Its status is waze-on-cluster's
     * own file (waze.js, read once a second, nothing sent to it); while it streams the map is hosted at the layout's rect
     * and the "mapLive" widgets swap (the picture with the window shows, the plain one hides). force: apply even unchanged
     * (a new layout's layers).
     */
    /** (0.66) The drive mode now for "modes" widgets: 'sport', 'comfort' or 'eco' (comfort before the car has said). */
    _modeNow() { return this.driveMode || 'comfort'; }

    /** (0.66) "modes" widgets shown in their drive modes only (force: apply even unchanged, a new layout's layers). */
    _modeLiveCheck(force) {
        const m = this._modeNow();
        if (!force && m === this.modeShown) return;
        this.modeShown = m;
        this.widgets.forEach((x) => {
            if (!Array.isArray(x.w.modes) || !x.c || !x.ref) return;
            x.c.set(x.ref, { visible: x.w.modes.indexOf(m) >= 0 });
        });
    }

    _mapLiveCheck(force) {
        if (this.hostSpec && !this.mapFeed) {
            this.mapFeed = new Waze({}, this.log, () => this._guard('map feed', () => this._mapLiveCheck(false)));
            this.mapFeed.start();
        }
        const live = !!(this.hostSpec && this.mapFeed && this.mapFeed.streaming);
        if (!force && live === this.mapLive) return;
        if (live !== !!this.mapLive && (live || this.hosting)) this.log.info('Waze map ' + (live ? 'streams: shown in the theme' : 'gone: the photo again'));
        this.mapLive = live;
        this.widgets.forEach((x) => {
            if (typeof x.w.mapLive !== 'boolean' || !x.c || !x.ref) return;
            x.c.set(x.ref, { visible: x.w.mapLive === live });
        });
        const c = this.client, s = this.hostSpec;
        if (live) {
            c.host(this.target, { target: 'map', x: s.x, y: s.y, w: s.w, h: s.h, src_x: s.src_x, src_y: s.src_y, src_w: s.src_w, src_h: s.src_h });
            this.hosting = true;
            if (!this.hostLogOn) {
                this.hostLogOn = true;
                c.on('hosting', (t, ev) => { if (t === 'map') this.log.info('map host ' + ev.state + (ev.reason ? ': ' + ev.reason : '')); });
            }
        } else if (this.hosting) { c.unhost('map'); this.hosting = false; }
    }

    /** (0.60.0) An arc with a "spring": its measure moved as the spring needles move (_move), its "min" .. "max". */
    _updateArcMove(x, now, force) {
        const w = x.w, v = this._move(x, this._needleValue(w.measure), now);
        const mn = isNum(w.min) ? w.min : 0, mx = isNum(w.max) ? w.max : 1;
        const q = isNum(v) && mx !== mn ? Math.round(Math.min(1, Math.max(0, (v - mn) / (mx - mn))) * 4000) / 4000 : 0;
        if (!force && q === x.last) return;
        x.last = q;
        x.c.uniform(x.ref, 'u_value', [q]);
    }

    /** A widget's range in its value's units: a needle's table, a bar's steps (0: not known). */
    _span(w) {
        const t = w.table, s = w.steps;
        if (Array.isArray(t) && t.length > 1) return Math.abs(t[t.length - 1][0] - t[0][0]);
        if (Array.isArray(s) && s.length > 1) return Math.abs(s[s.length - 1] - s[0]);
        return isNum(w.max) && isNum(w.min) ? Math.abs(w.max - w.min) : 0;
    }

    /** (0.59.0) An rpm widget's new reading counted; once a minute, then every 10, the motion and its rates logged. */
    _motionCount(x, now) {
        if (x.w.measure !== 'rpm' || /_sh$/.test(String(x.w.id))) return;
        const st = this.motionStat || (this.motionStat = { at: now, n: 0, sets: 0, logged: false });
        st.n++;
        if (now - st.at < (st.logged ? MOTION_LOG_MS : MOTION_FIRST_LOG_MS)) return;
        const s = (now - st.at) / 1000, poll = typeof this.car.pollStats === 'function' ? this.car.pollStats('statusEngineSpeed2') : null;
        this.log.info('needles: ' + this._motion() + ', the rpm changed ' + (st.n / s).toFixed(1) + ' times a second, rpm needle turns sent ' +
            (st.sets / s).toFixed(1) + ' a second' + (poll ? ', rpm read ' + poll : '') + (this.setting('rpmPoll') === 'off' ? ' (reading off)' : ''));
        st.at = now; st.n = 0; st.sets = 0; st.logged = true;
    }

    _updateNeedle(x, now, force) {
        const w = x.w, table = w.table;
        if (!Array.isArray(table) || !table.length) return;
        // a clock hand: the time as it is (a filter would sweep it back round the dial from 59 to 0)
        const target = CLOCK_RAW[w.measure] === true ? null : this._needleValue(w.measure);
        if (CLOCK_RAW[w.measure] === true) x.value = this._needleValue(w.measure);
        else this._move(x, target, now);
        const deg = needleDeg(table, isNum(x.value) ? x.value : table[0][0]);
        // (0.79.0, Corsa's bars) "slide": true: the table gives px to the right of the layout's x, the layer moved there
        // (a pointer gliding along a straight scale; the spring smooths it as a needle's turn)
        if (w.slide) {
            const px = Math.round(deg);
            if (!force && now - (x.sentAt || 0) < NEEDLE_RESYNC_MS && px === x.angle) return;
            x.angle = px; x.sentAt = now;
            x.c.set(x.ref, { x: w.x + px });
            return;
        }
        if (x.shadow === undefined) x.shadow = /_sh$/.test(String(w.id));
        if (NEEDLE_PLAY && w.spring && x.c.curves && CLOCK_RAW[w.measure] !== true) { this._playNeedle(x, now, force, deg, target); return; }
        const stale = now - (x.sentAt || 0) >= NEEDLE_RESYNC_MS;
        if (!force && !stale && isNum(x.angle) && Math.abs(deg - x.angle) < (x.shadow ? SHADOW_STEP_DEG : 0.1)) return;
        const from = x.angle;
        x.angle = deg;
        if (w.measure === 'rpm' && !x.shadow && this.rpmSm) this.rpmSm.sent++;
        if (w.measure === 'rpm' && !x.shadow && this.motionStat) this.motionStat.sets++;
        x.sentAt = now;
        x.c.set(x.ref, { rotate: deg });
        if (isNum(w.glide) && w.glide > 0 && isNum(from)) {
            // one animation, always the same number: each turn replaces the last (a layer plays at most 16)
            x.c.animate(x.ref, { anim: GLIDE_ANIM, property: 'rotate', keys: '0:' + from.toFixed(2) + ' ' + Math.round(w.glide) + ':' + deg.toFixed(2), loop: false, interp: 'linear' });
        }
    }

    /**
     * A "spring" needle played by the cluster (NEEDLE_PLAY_* above): every NEEDLE_PLAY_MS one turn from where the
     * last one has it now to where the spring will be NEEDLE_PLAY_AHEAD_MS from now (its value pulled to target all
     * that time). deg: the spring's angle now. Still (the turn's both ends within the step) it sends nothing but the
     * resync once a second.
     */
    _playNeedle(x, now, force, deg, target) {
        const p = x.play;
        if (!force && p && now - p.at < NEEDLE_PLAY_MS) return;
        // where the cluster has the needle now: along the last turn, else the spring's angle
        const from = p ? p.a0 + (p.a1 - p.a0) * Math.min(1, (now - p.at) / NEEDLE_PLAY_AHEAD_MS) : deg;
        const ahead = { w: x.w, value: x.value, vel: x.vel, t: now };
        if (isNum(x.value)) this._follow(ahead, target, now + NEEDLE_PLAY_AHEAD_MS);
        const to = needleDeg(x.w.table, isNum(ahead.value) ? ahead.value : x.w.table[0][0]);
        const step = x.shadow ? SHADOW_STEP_DEG : 0.1;
        const stale = now - (x.sentAt || 0) >= NEEDLE_RESYNC_MS;
        if (!force && !stale && p && Math.abs(to - from) < step && Math.abs(p.a1 - from) < step) return;
        x.play = { at: now, a0: from, a1: to };
        x.angle = to;
        x.sentAt = now;
        if (x.w.measure === 'rpm' && !x.shadow && this.rpmSm) this.rpmSm.sent++;
        // the layer's own rotation too, for a reconnect (an animation is played again from its start) and the bench
        if (force || !p) x.c.set(x.ref, { rotate: from });
        x.c.animate(x.ref, { anim: GLIDE_ANIM, property: 'rotate', keys: '0:' + from.toFixed(2) + ' ' + NEEDLE_PLAY_AHEAD_MS + ':' + to.toFixed(2), loop: false, interp: 'linear' });
    }

    /**
     * A segment bar: the value (rpm as the engine filters it; others through the needles' 120 ms filter), the
     * number of segments whose step it has reached, and only the segments that changed sent up: lit ones as the
     * picture's pixels, unlit ones cleared.
     */
    _updateSegments(x, now, force) {
        if (x.seg) { this._updateSegGpu(x, now, force); return; }
        const w = x.w, segs = w.segs, steps = w.steps, p = x.pic;
        if (!p || !Array.isArray(segs) || !Array.isArray(steps)) return;
        // (0.83.2) a live BC page's picture: all lit on its page, else cleared (not lit by the self-test: the pages overlap);
        // (0.89) a page of its own measure lights by its value as any bar
        const page = this._bcWidget(x) && !this._pageMeasured(x.w);
        if (!page && w.zone && w.one !== true) { this._updateZone(x, now, force); return; }
        if (!page && w.above) { this._updateAbove(x, now, force); return; }
        let v;
        if (page) v = !w.toggle || this._toggleOn(w.toggle) ? Number.MAX_VALUE : null;
        else if (w.measure === 'rpm') v = this.rpmF;
        else {
            v = easeBar(x, this._needleValue(w.measure), now, w.measure);
        }
        // the power-on self-test lights every segment (but those the start animation moves itself)
        if (!page && this.testUntil > now && !this._introScripted(w.measure)) v = Number.MAX_VALUE;
        let n = 0;
        if (isNum(v)) while (n < segs.length && n < steps.length && v >= steps[n]) n++;
        if (!force && n === x.lit) return;
        // "one": only the last segment reached is lit (a marker riding along a scale): the old one cleared, the new one drawn
        const one = w.one === true;
        const lo = force ? 0 : one ? Math.max(0, Math.min(x.lit, n) - 1) : Math.min(x.lit, n), hi = force ? segs.length : Math.max(x.lit, n);
        x.lit = n;
        const rects = [], parts = [];
        for (let i = lo; i < hi; i++) {
            if (one && !force && i !== lo && i !== hi - 1) continue;      // the old marker and the new one
            const [sx, sy, sw, sh] = segs[i];
            rects.push({ x: sx, y: sy, w: sw, h: sh });
            parts.push(this._segPixels(x, i, one ? i === n - 1 : i < n));
        }
        if (rects.length) this._blit(x, rects, Buffer.concat(parts));
    }

    /**
     * (0.85.0) A "gpu" zone bar can be drawn by the GPU: its picture ETC2, its segments upright strips the bar's height
     * side by side (each column one segment at most), a step for each, at most 1023 (and with the bar's width 2048,
     * the table's); not a BC page, "one" or "above" bar. (0.87.0) A plain bar (no "zone") too: its segments lit as the
     * picture has them, unlit clear (the shader with no zones: none of its own, none recoloured, no track).
     */
    _segGpuOk(w) {
        if (!w || w.type !== 'segments' || !w.gpu || this.noEtc || w.one === true || w.above || w.pages || (!w.zone && !w.measure)) return false;
        const g = pictures.get(w.picture), segs = w.segs, steps = w.steps;
        if (!g || !g.etc || g.patch || !Array.isArray(segs) || !Array.isArray(steps) || steps.length !== segs.length || !segs.length || segs.length > 1023 || segs.length + w.w > 2048) return false;
        if (!steps.every((v) => isNum(v) && v >= 0 && v <= 16383)) return false;
        if (g.w < w.w || g.h < w.h) return false;
        let end = 0;
        return segs.every((r) => { const ok = r[1] === 0 && r[3] === w.h && r[0] >= end && r[2] > 0; end = r[0] + r[2]; return ok; }) && end <= w.w;
    }

    /** The GPU bar's layer and assets (null if any is refused: the bar goes as pixels). */
    _segGpuMake(w, c, base) {
        const g = pictures.get(w.picture);
        // cluster-render takes at most 16 assets a connection (fonts' atlases, compressed pictures, the layout before's
        // while it is held): two more only with room for two after them
        let assets = 0;
        c.layers.forEach((l) => { if (l.kind === 'asset') assets++; });
        if (assets + 2 > SEG_GPU_ASSETS) { this.log.info('widget "' + w.id + '": ' + assets + ' assets on its connection; drawn as pixels'); return null; }
        const tex = c.asset({ target: this.target, format: g.format, w: g.tw || g.w, h: g.th || g.h, sampling: 'nearest' });
        const tab = tex ? c.asset({ target: this.target, format: 'rgba8', w: w.segs.length + w.w, h: 1, sampling: 'nearest' }) : 0;
        const ref = tab ? c.effect(Object.assign({ fs: shaders.segfx }, base)) : 0;
        if (ref) return { ref, tex, tab };
        [tab, tex].forEach((a) => { if (a) c.drop(a); });
        this.log.warn('widget "' + w.id + '": its GPU assets were refused; drawn as pixels');
        return null;
    }

    /**
     * The GPU bar's table, made once from its picture decoded: one texel a segment (R + 256 (G % 64) its step in rpm,
     * up to 16383, G / 64 its own zone, B its mean brightness, zoneTrackShade's), then one a column of the bar (R: its
     * segment + 1 as R + 256 G, 0 none), every texel's A 255; and
     * its uniforms but the value (_updateSegGpu).
     */
    _segGpuSetup(x, g) {
        const w = x.w, c = x.c, ref = x.ref, segs = w.segs;
        const full = pictures.decodedOnce(w.picture), pad = g.h - w.h;
        const rgba = Buffer.alloc(w.w * w.h * 4);
        for (let y = 0; y < w.h; y++) full.copy(rgba, y * w.w * 4, ((y + pad) * g.w) * 4, ((y + pad) * g.w + w.w) * 4);
        x.pic = { w: w.w, h: w.h, rgba };
        const z = w.zone ? this._zoneInfo(x)
            : { own: segs.map(() => 0), col: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], given: [false, false, false], track: null, dark: 0, dim: 0 };
        // a plain bar's steps in fixed point: times the largest power of ten keeping them under 16384 (fuel 0-1: 10000)
        let sc = 1;
        if (!w.zone) { const top = Math.max(1e-6, ...w.steps); while (top * sc * 10 <= 16383 && sc < 1e6) sc *= 10; }
        x.seg.sc = sc;
        const tab = Buffer.alloc((segs.length + w.w) * 4), mo = segs.length * 4;
        for (let q = 0; q < w.w; q++) tab[mo + q * 4 + 3] = 255;      // every texel opaque (a canvas would lose the rest)
        segs.forEach(([sx, , sw, sh], i) => {
            let sum = 0, cnt = 0;
            for (let r = 0; r < sh; r++) for (let q = 0; q < sw; q++) {
                const k = (r * w.w + sx + q) * 4;
                if (rgba[k + 3] < 200) continue;
                sum += Math.max(rgba[k], rgba[k + 1], rgba[k + 2]); cnt++;
            }
            const st = Math.max(0, Math.min(16383, Math.round(w.steps[i] * sc)));
            tab[i * 4] = st & 255; tab[i * 4 + 1] = (st >> 8) | (z.own[i] << 6); tab[i * 4 + 2] = cnt ? Math.round(sum / cnt) : 0; tab[i * 4 + 3] = 255;
            for (let q = 0; q < sw; q++) { tab[mo + (sx + q) * 4] = (i + 1) & 255; tab[mo + (sx + q) * 4 + 1] = (i + 1) >> 8; tab[mo + (sx + q) * 4 + 3] = 255; }
        });
        x.pic = null;      // the tables hold what the bar needs; the decoded picture goes
        c.pixels(x.seg.tab, null, tab);
        const n1 = (v) => v.map((k) => k / 255);
        c.uniform(ref, 'u_size', [w.w, w.h]);
        c.uniform(ref, 'u_src', [0, pad, g.tw || g.w, g.th || g.h]);
        c.uniform(ref, 'u_n', [segs.length]);
        c.uniform(ref, 'u_c0', n1(z.col[0])); c.uniform(ref, 'u_c1', n1(z.col[1])); c.uniform(ref, 'u_c2', n1(z.col[2]));
        c.uniform(ref, 'u_given', z.given.map((b) => (b ? 1 : 0)));
        c.uniform(ref, 'u_track', z.track ? n1(z.track).concat([1]) : [0, 0, 0, 0]);
        const faint = (k) => (w.zoneFaint === true || (Array.isArray(w.zoneFaint) && w.zoneFaint.indexOf(k) >= 0) ? 1 : 0);
        c.uniform(ref, 'u_look', [z.dark, z.dim, w.zoneTrackShade ? 1 : 0, faint(1) + 2 * faint(2)]);
        x.segSig = null; x.lit = 0; x.t = 0;
    }

    /** The GPU bar's value: u_vz (the rpm, where yellow and red start now, the head's length) sent only when what it
     *  shows changes (the segments lit, the zones, the head's steps), as _updateZone's pixels would be. */
    _updateSegGpu(x, now, force) {
        const w = x.w, steps = w.steps, zn = w.zone ? this._zones() : {};
        let sv;
        if (!w.zone) {      // a plain bar: its measure eased as _updateSegments does
            if (w.measure === 'rpm') sv = this.rpmF;
            else {
                sv = easeBar(x, this._needleValue(w.measure), now, w.measure);
            }
        } else sv = w.spring ? this._move(x, this._needleValue('rpm'), now) : this.rpmF;
        const test = this.testUntil > now && (w.zone || !this._introScripted(w.measure)), BIG = 60000;
        const v = test ? BIG : isNum(sv) ? sv : -1;
        const hd = w.zone && !test && isNum(w.head) && w.head > 0 && isNum(sv) ? w.head : 0;
        let n = 0;
        while (n < steps.length && v >= steps[n]) n++;
        const zy = isNum(zn.yellow) ? Math.min(BIG, zn.yellow) : BIG, zr = isNum(zn.red) ? Math.min(BIG, zn.red) : BIG;
        let sig = n + '|' + zy + '|' + zr + '|' + hd;
        if (hd) for (let i = n - 1; i >= 0 && v - steps[i] < hd; i--) sig += ',' + Math.min(HEAD_STEPS - 1, Math.floor((1 - (v - steps[i]) / hd) * HEAD_STEPS));
        if (!force && sig === x.segSig) return;
        x.segSig = sig; x.lit = n;
        x.c.uniform(x.ref, 'u_vz', [v < 0 || v >= BIG ? v : v * (x.seg.sc || 1), zy, zr, hd]);
    }

    /**
     * Segment i's pixels: lit, as the picture has it; unlit, clear. Made once per segment and state (Zeiger 0.50.9;
     * made anew at every change they were garbage for the head unit, as the zone bars' were before 0.50.8). The
     * buffers are only read: _blit copies them, and _punch copies before it clears the gear letter's box.
     */
    _segPixels(x, i, lit) {
        const cache = x.plainCache || (x.plainCache = new Map()), key = i * 2 + (lit ? 1 : 0);
        let b = cache.get(key);
        if (b) return b;
        const w = x.w, p = x.pic, [sx, sy, sw, sh] = w.segs[i];
        b = Buffer.alloc(sw * sh * 4, 0);
        if (lit) for (let r = 0; r < sh; r++) p.rgba.copy(b, r * sw * 4, ((sy + r) * w.w + sx) * 4, ((sy + r) * w.w + sx + sw) * 4);
        cache.set(key, b);
        return b;
    }

    /** Where the yellow and red zones start now (rpm): the settings', lower while the oil is cold (ShiftScore.zones). */
    _zones() {
        const warm = { yellow: this.setting('yellowLine'), red: this.setting('redline') };
        if (this.intro || this.testUntil > Date.now()) return warm;      // the start animation's values are made up
        const z = this.score.zones(this.car.data().oil);
        return isNum(z.red) && isNum(z.yellow) ? z : warm;
    }

    /** A "zone" bar's segments' own zones (0 normal, 1 yellow, 2 red) and its three colours, from the picture (once). */
    _zoneInfo(x) {
        if (x.zoneInfo) return x.zoneInfo;
        const w = x.w, p = x.pic, segs = w.segs, own = [], col = [null, null, null];
        const zs = Array.isArray(w.zoneSteps) && w.zoneSteps.length === 2 ? w.zoneSteps : null;
        segs.forEach(([sx, sy, sw, sh], i) => {
            let r = 0, g = 0, b = 0, n = 0;
            for (let yy = 0; yy < sh; yy++) for (let xx = 0; xx < sw; xx++) {
                const o = ((sy + yy) * w.w + sx + xx) * 4;
                if (p.rgba[o + 3] < 128) continue;
                r += p.rgba[o]; g += p.rgba[o + 1]; b += p.rgba[o + 2]; n++;
            }
            if (!n) { own.push(0); return; }
            r /= n; g /= n; b /= n;
            const st = w.steps[i];
            const k = zs ? (isNum(st) && st >= zs[1] ? 2 : isNum(st) && st >= zs[0] ? 1 : 0)
                : r > 2.2 * g && r > 2.2 * b ? 2 : r > 1.6 * b && g > 1.6 * b && r > 120 ? 1 : 0;
            own.push(k);
            if (!col[k]) col[k] = [Math.round(r), Math.round(g), Math.round(b)];
        });
        // (0.90.11, the Apex chat) a colour may name one of the theme's: "rev.to", "bar.low", "fg" (a path in hud_themes.js),
        // so one grey picture serves every colour of a theme and a colour change keeps the bar (only its uniforms go again)
        const themed = (c) => {
            if (typeof c !== 'string') return c;
            const v = c.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), this.theme);
            return Array.isArray(v) && v.length >= 3 ? v.slice(0, 3) : null;
        };
        const given = Array.isArray(w.zoneColors) ? w.zoneColors.map(themed).map((c) => (Array.isArray(c) && c.length >= 3 ? c : null)) : [null, null, null];
        // a given colour the picture's own differs from: its lit segments recoloured too (Apex's orange as amber)
        const recolor = given.map((g, k) => !!g && (!col[k] || col[k].some((v, j) => Math.abs(v - g[j]) > 12)));
        x.zoneInfo = {
            own, given: recolor, track: Array.isArray(w.zoneTrack) ? w.zoneTrack : null, dark: isNum(w.zoneDark) ? w.zoneDark : 0.25,
            col: [given[0] || col[0] || [255, 255, 255], given[1] || col[1] || [255, 196, 40], given[2] || col[2] || [255, 64, 48]], dim: isNum(w.dim) ? w.dim : 0.3,
        };
        return x.zoneInfo;
    }

    /**
     * A "zone" rpm bar: each segment's state (lit or not, and its zone now), and only the segments whose state changed
     * sent: in its own zone as the picture has it (unlit: clear, the face shows it dark), in another zone recoloured
     * (unlit: in yellow or red at "dim" opacity, normal: clear).
     */
    _updateZone(x, now, force) {
        const w = x.w, segs = w.segs, steps = w.steps, p = x.pic, z = this._zoneInfo(x), zn = this._zones();
        // "spring" (Apex, Zeiger 0.50.4): the band follows the rpm as the car sends it on a spring, 30 times a second
        // (_needleTick), not the tach's 120 ms filter at the tick's 20
        const sv = w.spring ? this._move(x, this._needleValue('rpm'), now) : this.rpmF;
        const test = this.testUntil > now, v = test ? Number.MAX_VALUE : sv;
        let n = 0;
        if (isNum(v)) while (n < segs.length && n < steps.length && v >= steps[n]) n++;
        const zoneOf = (i) => (i >= steps.length ? z.own[i] : steps[i] >= zn.red ? 2 : steps[i] >= zn.yellow ? 1 : 0);
        // "head": rpm: the lit segments that close behind the front burn brighter, whitest at the front (four steps)
        const hd = !test && isNum(w.head) && w.head > 0 && isNum(v) ? w.head : 0;
        const headOf = (i) => (hd && i < n && i < steps.length && v - steps[i] < hd ? 1 + Math.min(HEAD_STEPS - 1, Math.floor((1 - (v - steps[i]) / hd) * HEAD_STEPS)) : 0);
        const st = segs.map((s, i) => (i < n ? 1 : 0) + 2 * zoneOf(i) + 8 * headOf(i));
        const old = x.zoneSt || [];
        const rects = [], parts = [];
        // each segment's pixels per state, made once (0.50.8: made anew at every tick they cost the head unit's CPU)
        const cache = x.segCache || (x.segCache = new Map());
        st.forEach((s, i) => {
            if (!force && old[i] === s) return;
            const [sx, sy, sw, sh] = segs[i], lit = s & 1, k = (s >> 1) & 3, hot = s >> 3;
            const ck = i * 256 + s;
            if (cache.has(ck)) { rects.push({ x: sx, y: sy, w: sw, h: sh }); parts.push(cache.get(ck)); return; }
            const b = Buffer.alloc(sw * sh * 4, 0);
            // "zoneTrack": unlit, an opaque dark segment in its zone's colour (normal: the track), over the face's own
            if (z.track && !lit && (k > 0 || z.own[i] !== 0)) {
                const c = k > 0 ? z.col[k].map((v) => Math.round(v * z.dark)) : z.track;
                // "zoneTrackShade" (Zeiger 0.54.0, Apex's glass band): the dark colour shaded as the lit picture is
                // there (each pixel's brightness against the segment's mean), so the glass's light and shade stay
                let mean = 0;
                if (w.zoneTrackShade) {
                    let sum = 0, cnt = 0;
                    for (let r = 0; r < sh; r++) {
                        const o = ((sy + r) * w.w + sx) * 4;
                        for (let q = 0; q < sw; q++) { const kk = o + q * 4; if (p.rgba[kk + 3] < 200) continue; sum += Math.max(p.rgba[kk], p.rgba[kk + 1], p.rgba[kk + 2]); cnt++; }
                    }
                    mean = cnt ? sum / cnt : 0;
                }
                for (let r = 0; r < sh; r++) {
                    const o = ((sy + r) * w.w + sx) * 4;
                    for (let q = 0; q < sw; q++) {
                        const kk = o + q * 4;
                        if (p.rgba[kk + 3] < 200) continue;          // the band itself, not its glow
                        const d = (r * sw + q) * 4;
                        const f = mean > 0 ? Math.max(0.35, Math.min(1.8, Math.max(p.rgba[kk], p.rgba[kk + 1], p.rgba[kk + 2]) / mean)) : 1;
                        b[d] = Math.min(255, Math.round(c[0] * f)); b[d + 1] = Math.min(255, Math.round(c[1] * f)); b[d + 2] = Math.min(255, Math.round(c[2] * f)); b[d + 3] = 255;
                    }
                }
            } else if (lit && k === z.own[i] && !z.given[k]) {
                for (let r = 0; r < sh; r++) p.rgba.copy(b, r * sw * 4, ((sy + r) * w.w + sx) * 4, ((sy + r) * w.w + sx + sw) * 4);
            } else if (lit || (k > 0 && (k !== z.own[i] || w.zoneFaint === true || (Array.isArray(w.zoneFaint) && w.zoneFaint.indexOf(k) >= 0)) && z.dim > 0)) {
                const c = z.col[k], alpha = lit ? 1 : z.dim;
                for (let r = 0; r < sh; r++) {
                    const o = ((sy + r) * w.w + sx) * 4;
                    for (let q = 0; q < sw; q++) {
                        const kk = o + q * 4, d = (r * sw + q) * 4, a = p.rgba[kk + 3];
                        if (!a) continue;
                        const lum = Math.max(p.rgba[kk], p.rgba[kk + 1], p.rgba[kk + 2]) / 255;
                        b[d] = Math.round(c[0] * lum); b[d + 1] = Math.round(c[1] * lum); b[d + 2] = Math.round(c[2] * lum);
                        b[d + 3] = Math.round(a * alpha);
                    }
                }
            }
            // the head: toward white, by its step (the front 85 %)
            if (lit && hot) {
                const f = (1 + 3 * (hot - 1) / (HEAD_STEPS - 1)) * 0.2125;
                for (let d = 0; d < b.length; d += 4) {
                    if (!b[d + 3]) continue;
                    b[d] += Math.round((255 - b[d]) * f); b[d + 1] += Math.round((255 - b[d + 1]) * f); b[d + 2] += Math.round((255 - b[d + 2]) * f);
                }
            }
            cache.set(ck, b);
            rects.push({ x: sx, y: sy, w: sw, h: sh });
            parts.push(b);
        });
        x.zoneSt = st; x.lit = n;
        if (rects.length) this._blit(x, rects, Buffer.concat(parts));
    }

    /** An "above" bar (measure "redFrom"): the segments from where the red zone starts now up lit, the rest clear. */
    _updateAbove(x, now, force) {
        const w = x.w, segs = w.segs, steps = w.steps, p = x.pic;
        const from = this._zones().red;
        const st = segs.map((s, i) => (i < steps.length && steps[i] >= from ? 1 : 0));
        const old = x.zoneSt || [];
        const rects = [], parts = [];
        st.forEach((s, i) => {
            if (!force && old[i] === s) return;
            const [sx, sy, sw, sh] = segs[i];
            rects.push({ x: sx, y: sy, w: sw, h: sh });
            parts.push(this._segPixels(x, i, s === 1));
        });
        x.zoneSt = st;
        if (rects.length) this._blit(x, rects, Buffer.concat(parts));
    }

    _update(x, now, force) {
        const w = x.w;
        if (w.type === 'needle') { this._updateNeedle(x, now, force); return; }
        if (w.type === 'segments') { this._updateSegments(x, now, force); return; }
        if (w.type === 'picture') return;
        if (w.type === 'atext') {
            if (!force && now - x.lastPaint < (w.rate || TEXT_MS)) return;
            const s = this._resolve(w.text);
            if (!force && s === x.last) return;
            x.last = s; x.lastPaint = now;
            x.c.uniform(x.ref, 'u_text', this._atlasCodes(x, s), { type: 'vec4' });
        } else if (w.type === 'text') {
            if (!force && now - x.lastPaint < (this.intro ? INTRO_TEXT_MS : (w.rate || TEXT_MS))) return;
            let s = this._resolve(w.text);
            if (isNum(w.zeros) && /^\d+$/.test(s)) s = s.padStart(w.zeros, '0');
            // the start animation's text, else the power-on self-test (a layout's "selfTest" ms, or the start
            // animation's "test"): the text's "test" string ("888") instead of its value
            const intro = this.intro ? this._introText(w) : undefined;
            if (intro !== undefined) s = intro;
            else if (this.testUntil > now && typeof w.test === 'string') s = w.test;
            if (this._bcWidget(x) && !this._toggleOn(w.toggle)) s = '';      // (0.83.2) another BC page's
            let role = w.color || 'fg';
            if (w.colorBy === 'verdict' && this.score.last) role = VERDICT[this.score.last.verdict] || role;
            if (w.near && this._nearMark(w.near[0]) === w.near[1]) role = w.nearColor || 'fg';
            // a readout slot goes red / blue at the shift point only while it shows engine speed or the shift point
            const shiftish = !w.slot || ['rpm', 'shiftAt'].indexOf((this.slotSensor(this.activeName, w.slot, this.layoutSlots) || {}).id) >= 0;
            if ((w.hotWhen || w.coldWhen) && shiftish) {
                const sp = this._shift();
                if (w.coldWhen && sp[w.coldWhen]) role = VERDICT.COLD;
                if (w.hotWhen && sp[w.hotWhen]) role = 'hot';
            }
            // over its warning limit: the value flashes in the shift red
            // ("warnFlash": false: not on a tile that turns red itself, the Dyno theme's)
            if (w.warnFlash !== false && this._warning(w) && Math.floor(now / WARN_FLASH_MS) % 2 === 0) role = 'hot';
            // a tyre under "warnTyre" (bar; 0 = off): its pressure in the theme's accent, steady (Zeiger 0.36.0)
            if (w.tyreLow && this._tyreLow(w.tyreLow)) role = w.tyreLowColor || 'accent';
            const key = s + '|' + role;
            if (!force && key === x.last) return;
            x.last = key; x.lastPaint = now;
            if (x.tl) {
                // (0.57.0) a text layer: the string, and its colour when the role changes (or the start animation fades it)
                const col = rgba(color(this.theme, role));
                if (isNum(x.alpha)) col[3] *= x.alpha;
                const ck = col.map((v) => v.toFixed(3)).join(',');
                if (force || ck !== x.colKey) { x.colKey = ck; x.c.textStyle(x.ref, { color: col }); }
                x.c.setText(x.ref, s);
                return;
            }
            // "fit": smaller fonts to fall back on when the text is wider than the box (a readout slot showing a
            // longer value than its default) or has a character the font lacks (Retro's seven-segment digits have no
            // letters, + or °), on the same baseline
            let font = w.font, offsetY = 0;
            const has = (n) => { const g = textRaster.loadFont(n).metrics.glyphs; return s.split('').every((ch) => ch === ' ' || g[ch]); };
            if (w.fit && (textRaster.measure(s, font, w.spacing) > w.w || !has(font))) {
                const f = w.fit.find((n) => has(n) && textRaster.measure(s, n, w.spacing) <= w.w) || w.fit[w.fit.length - 1];
                offsetY = textRaster.loadFont(w.font).metrics.baseline - textRaster.loadFont(f).metrics.baseline;
                font = f;
            }
            const buf = textRaster.drawText(w.w, w.h, s, {
                font, offsetY, color: color(this.theme, role), align: w.align, spacing: w.spacing,
                color2: w.color2 && role !== 'hot' ? color(this.theme, w.color2) : null,
                glow: w.glow ? this.theme.glow : 0,
            });
            this._blitDiff(x, buf);
        } else if (w.type === 'badge') {
            if (!force && now - x.lastPaint < TEXT_MS) return;
            const s = this._resolve(w.text);
            let tone = VERDICT.COLD, fresh = false;
            if (w.tone === 'verdict' && this.score.last) {
                tone = VERDICT[this.score.last.verdict] || this.theme.fg;
                fresh = now - this.score.last.at < 2500;
            }
            const key = s + '|' + tone + '|' + fresh;
            if (!force && key === x.last) return;
            x.last = key; x.lastPaint = now;
            this._blitDiff(x, this._paintBadge(w, s, tone, fresh));
        } else if (w.type === 'tiles') {
            // per tile: its bar (the slot's sensor, TILE_BAR) and whether that reading is over its warning limit
            const list = this._tiles(w), vals = [];
            let key = '';
            for (let i = 0; i < TILE_MAX; i++) {
                const b = list[i];
                let v = -1, warn = 0, z = 0;
                if (b) {
                    const sn = b.slot ? this.slotSensor(this.activeName, b.slot, this.layoutSlots) : null;
                    const bar = sn && b.bar !== false ? TILE_BAR[sn.id] : null;
                    if (bar) {
                        let raw = this._raw(bar.raw);
                        if (bar.abs && isNum(raw)) raw = Math.abs(raw);
                        const max = bar.max === 'rpm' ? this._barMax() : bar.max;
                        v = isNum(raw) ? Math.round(Math.min(1, Math.max(0, (raw - bar.min) / (max - bar.min))) * 200) / 200 : 0;
                        z = bar.z ? 1 : 0;
                    }
                    warn = sn && this._overLimit(sn.id) ? 1 : 0;
                }
                vals.push(v, warn, z, 0);
                key += v + ',' + warn + ',' + z + ';';
            }
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_tileV', vals, { type: 'vec4' });
        } else if (w.type === 'gmeter') {
            // the car's lateral g is + turning left, longitudinal + speeding up (G-Force's labels). Drawn as G-Force
            // draws it: the dot moves the way the car accelerates, into the turn and up when speeding up (the shader
            // draws + x right, + y down). The settings "gFlipLat" / "gFlipLong" swap left / right and accel / brake;
            // a layout's "flipX" / "flipY" swap again on top
            // range and envelope go only when they change; the trail with every move of the dot (its first point)
            const S = this._gSigns(w), gx = this._raw('gLat'), gy = this._raw('gLong');
            const q = (v) => Math.round(v * 50) / 50;
            const qx = isNum(gx) ? q(S[0] * gx) : 0, qy = isNum(gy) ? q(S[1] * gy) : 0;
            const max = this._gRange(w), step = max > 1.2 ? 0.5 : 0.25;
            const envKey = this.gEnvAt + '|' + S.join(',');
            const tr = this.gTrail, trKey = tr.length ? qx + ',' + qy + '|' + tr[0][0] + '|' + tr.length + '|' + S.join(',') : 'none';
            const key = qx + '|' + qy + '|' + max + '|' + envKey + '|' + trKey;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_g', [qx, qy]);
            if (force || x.gMax !== max) { x.gMax = max; x.c.uniform(x.ref, 'u_max', [max]); x.c.uniform(x.ref, 'u_step', [step]); }
            if (force || x.gEnvKey !== envKey) {
                x.gEnvKey = envKey;
                x.c.uniform(x.ref, 'u_env', this._gEnvDrawn(S), { type: 'vec4' });
            }
            if (force || x.gTrKey !== trKey) {
                // point 0 is the dot itself, so the trail joins it; then the samples, newest first
                x.gTrKey = trKey;
                const pts = [qx, qy];
                tr.forEach((p) => pts.push(q(S[0] * p[1]), q(S[1] * p[2])));
                const n = tr.length ? pts.length / 2 : 0;
                while (pts.length < 32) pts.push(0);
                x.c.uniform(x.ref, 'u_trail', pts, { type: 'vec4' });
                x.c.uniform(x.ref, 'u_trailN', [n]);
            }
        } else if (w.type === 'shiftbar' || w.type === 'revarc') {
            const rpm = this._raw('rpm');
            const segs = w.segments || (w.type === 'revarc' ? 30 : 40);
            const v = isNum(rpm) ? Math.min(1, Math.max(0, rpm / this._barMax())) : 0;
            const q = Math.round(v * segs * 2) / (segs * 2);        // only resend on half-segment steps
            const key = q + (this.flash ? 'f' : '');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [q]);
            x.c.uniform(x.ref, 'u_flash', [this.flash ? 1 : 0]);
        } else if (w.type === 'arc' && w.spring) {
            this._updateArcMove(x, now, force);
        } else if (w.type === 'arc' || w.type === 'meter') {
            // a meter with a "slot" (Dyno) shows the bar of whatever sensor that readout slot shows (TILE_BAR)
            let sig = w.signal, mn = w.min, mx = w.max, ab = false;
            if (w.slot) {
                const sn = this.slotSensor(this.activeName, w.slot, this.layoutSlots);
                const bar = sn ? TILE_BAR[sn.id] : null;
                sig = bar ? bar.raw : null; mn = bar ? bar.min : 0; mx = bar ? (bar.max === 'rpm' ? this._barMax() : bar.max) : 1; ab = !!(bar && bar.abs);
            }
            let raw = sig ? this._raw(sig) : null;
            if (ab && isNum(raw)) raw = Math.abs(raw);
            const v = isNum(raw) && mx !== mn ? Math.min(1, Math.max(0, (raw - mn) / (mx - mn))) : 0;
            const q = Math.round(v * 200) / 200;
            // (0.73) a meter's "warm": { from, to, cold: [r, g, b] }: its colours in the cold one below "from" (raw units),
            // turning into their own by "to" (the coolant's bar: blue while the engine is cold, white once warm)
            if (w.type === 'meter' && w.warm && isNum(raw)) {
                const k = Math.round(Math.max(0, Math.min(1, (raw - w.warm.from) / (w.warm.to - w.warm.from))) * 20) / 20;
                if (x.warmK !== k) {
                    x.warmK = k;
                    const cs = w.colors || ['fg', 'fg', 'hot'], cold = w.warm.cold;
                    const mix = (role) => { const c = color(this.theme, role); return [0, 1, 2].map((i) => Math.round(cold[i] + (c[i] - cold[i]) * k)); };
                    x.c.uniform(x.ref, 'u_c1', rgb(mix(cs[0])));
                    x.c.uniform(x.ref, 'u_c2', rgb(mix(cs[1] || cs[0])));
                    x.c.uniform(x.ref, 'u_c3', rgb(mix(cs[2] || cs[1] || cs[0])));
                }
            }
            const pk = w.peak ? this._peakHold(x, q, now, w.peak) : -1;
            const key = q + '|' + pk;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [q]);
            if (w.peak) x.c.uniform(x.ref, 'u_peak', [pk > q ? pk : -1]);
        } else if (w.type === 'dial') {
            const D = this._dialScale(w), us = this.setting('units') === 'us';
            let raw = this._raw(w.measure === 'rpm' ? 'rpm' : w.measure === 'speed' ? 'speed' : w.signal);
            if (w.measure === 'speed' && isNum(raw) && us) raw *= 0.621371;
            const v = isNum(raw) ? Math.min(1, Math.max(0, raw / D.max)) : 0;
            const q = Math.round(v * 1000) / 1000;
            const hot = w.measure === 'rpm' && this._shift().now ? 1 : 0;
            const key = q + '|' + hot;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [q]);
            x.c.uniform(x.ref, 'u_hot', [hot]);
        } else if (w.type === 'sdash') {
            const us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil');
            const q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 500) / 500;
            const vals = [
                q(isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0),
                q(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0),
                q(isNum(fuel) ? fuel : 0),
                q(isNum(oil) ? (oil - 50) / 100 : 0),
            ];
            const key = vals.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_speed', [vals[0]]);
            x.c.uniform(x.ref, 'u_rpm', [vals[1]]);
            x.c.uniform(x.ref, 'u_fuel', [vals[2]]);
            x.c.uniform(x.ref, 'u_oil', [vals[3]]);
        } else if (w.type === 'mdash') {
            const vals = x.gauges.map(([u, G]) => {
                const v = G.signal ? this._raw(G.signal) : null;
                return [u, G, isNum(v) ? Math.round(Math.min(1, Math.max(0, (v - G.min) / (G.max - G.min))) * 200) / 200 : 0];
            });
            // the setup level bars: the segment at round(signal) is lit (1-based; 0 = none)
            const lit = [0, 1, 2, 3].map((i) => {
                const s = x.bars[i], v = s && s.signal ? this._raw(s.signal) : null;
                return s && isNum(v) ? Math.max(0, Math.min(s.max || 1, Math.round(v))) : 0;
            });
            const key = vals.map((v) => v[2]).join('|') + '|' + lit.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            vals.forEach(([u, G, v]) => x.c.uniform(x.ref, u, [G.cx || 0, G.cy || 0, G.r || 0, v]));
            x.c.uniform(x.ref, 'u_segLit', lit);
        } else if (w.type === 'mtach') {
            const rpm = this._raw('rpm'), sp = this._shift();
            const v = isNum(rpm) ? Math.min(1, Math.max(0, rpm / (w.max || 8000))) : 0;
            const key = Math.round(v * 600) + '|' + sp.now;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [v]);
            x.c.uniform(x.ref, 'u_shiftNow', [sp.now ? 1 : 0]);
        } else if (w.type === 'segbar') {
            const v = this._raw(w.signal);
            const lit = isNum(v) ? Math.max(0, Math.min(w.max, Math.round(v))) : 0;
            if (!force && lit === x.last) return;
            x.last = lit;
            x.c.uniform(x.ref, 'u_lit', [lit]);
        } else if (w.type === 'revbar') {
            const rpm = this._raw('rpm'), sp = this._shift();
            const v = isNum(rpm) ? Math.round(Math.max(0, rpm) / 10) * 10 : 0;
            const peak = Math.round(this.score.peak / 10) * 10;
            const key = v + '|' + sp.rpm + '|' + peak + '|' + sp.now;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [v]);
            x.c.uniform(x.ref, 'u_shift', [sp.rpm]);
            x.c.uniform(x.ref, 'u_peak', [peak]);
            x.c.uniform(x.ref, 'u_shiftNow', [sp.now ? 1 : 0]);
        } else if (w.type === 'ringtint') {
            if (Array.isArray(w.solid)) {   // (0.66) one colour, always: SPORT's red face over the band's picture
                if (!force && x.last === 'solid') return;
                x.last = 'solid';
                x.c.uniform(x.ref, 'u_color', rgb(w.solid));
                x.c.uniform(x.ref, 'u_alpha', [isNum(w.alpha) ? w.alpha : 1]);
                return;
            }
            const rpm = this._raw('rpm'), z = this._zones(), ab = w.alphaBy && w.alphaBy[this._modeNow()];
            const a0 = isNum(ab) ? ab : isNum(w.alpha) ? w.alpha : 0.85;
            if (w.mode === 'glow') {
                // (0.66) a red halo growing with the rpm
                const lo = z.yellow / 2, f = isNum(rpm) && z.red > lo ? Math.min(1, Math.max(0, (rpm - lo) / (z.red - lo))) : 0;
                const q = Math.round(f * 20) / 20 * a0, k = q.toFixed(3);
                if (!force && k === x.last) return;
                x.last = k;
                x.c.uniform(x.ref, 'u_color', rgb([225, 34, 42]));
                x.c.uniform(x.ref, 'u_alpha', [q]);
                return;
            }
            // (0.74) "zoom": true (Corsa, the user: the calm tint went pink, not sporty): the band fills with solid colour
            // from its inner edge out to the bezel, yellow (through orange) over the yellow zone, then red over it from the
            // red zone's start to ZOOM_RED_SPAN rpm past it; "alpha" its strength (0.95)
            if (w.zoom) {
                const cs = Array.isArray(w.colors) && w.colors.length === 3 ? w.colors : [[255, 190, 0], [255, 120, 0], [225, 34, 42]];
                const cl = (v) => Math.min(1, Math.max(0, v)), span = w.r1 - w.r0 + 8;
                const f1 = isNum(rpm) && z.red > z.yellow ? cl((rpm - z.yellow) / (z.red - z.yellow)) : 0;
                const f2 = isNum(rpm) ? cl((rpm - z.red) / (isNum(w.redSpan) ? w.redSpan : ZOOM_RED_SPAN)) : 0;
                const q = (f) => Math.round(f * span / 2) * 2, e1 = f1 > 0 ? w.r0 + q(f1) : 0, e2 = f2 > 0 ? w.r0 + q(f2) : 0;
                const col = [0, 1, 2].map((i) => Math.round(cs[0][i] + (cs[1][i] - cs[0][i]) * f1));
                const ck = 'z' + e1 + '|' + e2 + '|' + col.join(',') + '|' + a0;
                if (!force && ck === x.last) return;
                x.last = ck;
                x.c.uniform(x.ref, 'u_color', rgb(col));
                x.c.uniform(x.ref, 'u_color2', rgb(cs[2]));
                x.c.uniform(x.ref, 'u_fill', [e1, e2]);
                x.c.uniform(x.ref, 'u_alpha', [e1 > 0 || e2 > 0 ? a0 : 0]);
                return;
            }
            // (0.73) "calm": true (the user: the steps and the flashing too aggressive): the colour flows in from the yellow
            // zone's start, yellow through orange to red, its strength rising with it to "alpha" at the red zone; in the red
            // zone a slow breath (CALM_PULSE_MS) between 60 % and full instead of the flashing
            if (w.calm) {
                const cs = Array.isArray(w.colors) && w.colors.length === 3 ? w.colors : [[255, 190, 0], [255, 120, 0], [225, 34, 42]];
                const f = isNum(rpm) && z.red > z.yellow ? (rpm - z.yellow) / (z.red - z.yellow) : -1;
                let a = 0, col = cs[0];
                if (f >= 1) {
                    const ph = (Date.now() % CALM_PULSE_MS) / CALM_PULSE_MS;
                    a = a0 * (0.8 + 0.2 * Math.cos(ph * Math.PI * 2)); col = cs[2];
                } else if (f > 0) {
                    a = a0 * (0.25 + 0.75 * f);
                    const k = f < 0.5 ? f * 2 : (f - 0.5) * 2, c0 = f < 0.5 ? cs[0] : cs[1], c1 = f < 0.5 ? cs[1] : cs[2];
                    col = [0, 1, 2].map((i) => Math.round(c0[i] + (c1[i] - c0[i]) * k));
                }
                a = Math.round(a * 20) / 20;
                const ck = 'c' + a + '|' + col.join(',');
                if (!force && ck === x.last) return;
                x.last = ck;
                x.c.uniform(x.ref, 'u_color', rgb(col));
                x.c.uniform(x.ref, 'u_alpha', [a]);
                return;
            }
            // (0.66) shift lights: yellow in the yellow zone, orange halfway to the red, red in the red one, flashing past it
            const mid = (z.yellow + z.red) / 2, over = z.red + (isNum(w.flashOver) ? w.flashOver : 250);
            let st = !isNum(rpm) ? 0 : rpm >= over ? 4 : rpm >= z.red ? 3 : rpm >= mid ? 2 : rpm >= z.yellow ? 1 : 0;
            if (st === 4) st = Math.floor(Date.now() / 100) % 2 ? 3 : 5;      // 5 times a second: red, then off
            const key = st + '|' + a0;
            if (!force && key === x.last) return;
            x.last = key;
            const cs = Array.isArray(w.colors) && w.colors.length === 3 ? w.colors : [[255, 190, 0], [255, 120, 0], [225, 34, 42]];   // "colors": yellow, orange, red steps
            const col = [null, cs[0], cs[1], cs[2], null, null][st];
            if (col) x.c.uniform(x.ref, 'u_color', rgb(col));
            x.c.uniform(x.ref, 'u_alpha', [col && a0 > 0 ? a0 : 0]);
        } else if (w.type === 'lights') {
            const rpm = this._raw('rpm'), sp = this._shift(), n = w.count || 12;
            // the lights fill from "from" rpm (3000) up to the shift point; a "from" at or past it means the last 500 rpm
            const from = Math.min(isNum(w.from) ? w.from : 3000, sp.rpm - 500);
            const lit = isNum(rpm) ? Math.floor(Math.min(1, Math.max(0, (rpm - from) / (sp.rpm - from))) * n) : 0;
            const key = lit + '|' + sp.now;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_lit', [lit]);
            x.c.uniform(x.ref, 'u_strobe', [sp.now ? 1 : 0]);
        } else if (w.type === 'bandflash') {
            // the last stage the rpm has reached (its "at" is rpm from the shift point: -500, -250, 0), its colour on and
            // off "hz" times a second (5: a 100 ms half, two of the 50 ms ticks, so every flash is the same length)
            const rpm = this._raw('rpm'), sp = this._shift(), st = w.stages || [];
            let k = -1;
            if (isNum(rpm)) st.forEach((s, i) => { if (rpm >= sp.rpm + s[0]) k = i; });
            const half = 500 / (w.hz || 5), on = !this.intro && k >= 0 && Math.floor(now / half) % 2 === 0;
            const key = on ? k : -1;
            if (!force && key === x.last) return;
            x.last = key;
            if (on) x.c.uniform(x.ref, 'u_color', rgb(color(this.theme, st[k][1])));
            x.c.uniform(x.ref, 'u_on', [on ? 1 : 0]);
        }
    }

    /** A rounded tag: fill in the tone colour (bright for a fresh grade), text centred on it. Empty text: nothing. */
    _paintBadge(w, s, tone, fresh) {
        const W = w.w, H = w.h, buf = Buffer.alloc(W * H * 4, 0);
        if (!s) return buf;
        const r = Math.min(6, H / 2), fillA = fresh ? 0.45 : 0.2;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                // rounded-rect coverage, 1 px soft edge
                const qx = Math.max(Math.abs(x + 0.5 - W / 2) - (W / 2 - r), 0), qy = Math.max(Math.abs(y + 0.5 - H / 2) - (H / 2 - r), 0);
                const cov = Math.min(1, Math.max(0, r + 0.5 - Math.sqrt(qx * qx + qy * qy)));
                if (cov <= 0) continue;
                const o = (y * W + x) * 4;
                buf[o] = tone[0]; buf[o + 1] = tone[1]; buf[o + 2] = tone[2]; buf[o + 3] = Math.round(255 * fillA * cov);
            }
        }
        const font = textRaster.loadFont(w.font);
        const ty = Math.round((H - font.metrics.cellHeight) / 2);
        const m = textRaster.mask(W, H, s, { font: w.font, align: 'center', spacing: w.spacing, offsetY: ty });
        const tc = fresh ? this.theme.fg : tone;
        for (let i = 0; i < m.length; i++) {
            if (!m[i]) continue;
            const a = m[i] / 255, o = i * 4, ba = buf[o + 3] / 255;
            const outA = a + ba * (1 - a);
            for (let c = 0; c < 3; c++) buf[o + c] = Math.round((tc[c] * a + buf[o + c] * ba * (1 - a)) / outA);
            buf[o + 3] = Math.round(outA * 255);
        }
        return buf;
    }

    /** "x/y" at every step, uploaded as small rects (not the whole, mostly empty, image). */
    _paintGridLabels(x) {
        const w = x.w, W = w.w, H = w.h, step = w.step || 100, font = w.font;
        const cell = textRaster.loadFont(font).metrics.cellHeight;
        const rects = [], parts = [];
        for (let gy = 0; gy < H; gy += step) {
            for (let gx = 0; gx < W; gx += step) {
                const label = (w.x + gx) + '/' + (w.y + gy);
                const lw = Math.min(W - gx - 2, textRaster.measure(label, font, 0) + 2);
                const lh = Math.min(H - gy - 2, cell);
                if (lw <= 0 || lh <= 0) continue;
                const buf = textRaster.drawText(lw, lh, label, { font, color: [255, 230, 0, 255] });
                rects.push({ x: gx + 2, y: gy + 2, w: lw, h: lh });
                parts.push(buf);
            }
        }
        this._blit(x, rects, Buffer.concat(parts));
    }

    _paintStripe(x) {
        const w = x.w, buf = Buffer.alloc(w.w * w.h * 4, 0);
        for (let px = 0; px < w.w; px++) {
            const c = M_STRIPE[Math.min(2, Math.floor(px * 3 / w.w))];
            for (let py = 0; py < w.h; py++) c.forEach((v, i) => { buf[(py * w.w + px) * 4 + i] = v; });
        }
        this._blit(x, null, buf);
    }

    _paintScale(x) {
        const w = x.w, n = this._barMax(w) / 1000 + 1, red = this.setting('redline');
        const m = Buffer.alloc(w.w * w.h, 0), hot = Buffer.alloc(w.w * w.h, 0);
        for (let i = 0; i < n; i++) {
            const label = String(i);
            const lw = textRaster.measure(label, w.font, 0);
            const cx = i / (n - 1) * w.w;
            const left = Math.round(Math.max(0, Math.min(w.w - lw, cx - lw / 2)));
            const one = textRaster.mask(w.w, w.h, label, { font: w.font, x: left });
            const into = w.redFrom && i * 1000 >= red ? hot : m;
            for (let k = 0; k < m.length; k++) if (one[k] > into[k]) into[k] = one[k];
        }
        const buf = textRaster.tint(m, w.w, w.h, { color: color(this.theme, w.color || 'dim'), font: w.font });
        if (w.redFrom) {
            const hb = textRaster.tint(hot, w.w, w.h, { color: this.theme.hot, font: w.font });
            for (let k = 0; k < hot.length; k++) if (hot[k]) hb.copy(buf, k * 4, k * 4, k * 4 + 4);
        }
        this._blit(x, null, buf);
    }
}

/** A theme with its whites and greys (any colour with little tint) at k brightness; colours keep theirs. */
function dimTheme(theme, k) {
    const out = {};
    Object.keys(theme).forEach((key) => {
        const c = theme[key];
        const grey = Array.isArray(c) && c.length >= 3 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 40;
        out[key] = grey ? [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)].concat(c.length > 3 ? [c[3]] : []) : c;
    });
    out.name = theme.name;
    return out;
}

function pad2(n) { return n < 10 ? '0' + n : String(n); }
function mib(bytes) { return (bytes / 1048576).toFixed(1) + ' MiB'; }

module.exports = HudApp;
