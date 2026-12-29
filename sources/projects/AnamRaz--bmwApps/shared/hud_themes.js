'use strict';
/**
 * HUD colour themes. Layouts name colour *roles* ("fg", "dim", "arc", ...) and
 * the active theme fills them in, so every layout works in every theme.
 *
 * HUD rule (Nov 7 2026, from road photos: greys were hard to see even at night): the HUD is a projector, so a dim or
 * see-through colour comes out faint on the glass. Every HUD role is opaque and no lit colour is darker than
 * about 70 % brightness; only "track" (the unlit part of a bar) stays partly see-through, at 96..110 of 255.
 *
 * Colours are [r, g, b, a] 0-255. On the HUD, black is see-through glass, so a
 * theme only ever adds light. Dark blue is the weakest colour on a HUD in sun;
 * M's mid blue is kept brighter than the paint-chip M blue for that reason.
 *
 * bar: the shift bar's three zones. lowColor up to midAt, midColor up to the
 * red zone, highColor from there. midAt: 'shift' = where the shift zone starts
 * (redline - 1500), or a fraction of the bar (M climbs light blue -> blue at 50%).
 */
const THEMES = {
    classic: {
        name: 'Classic',
        fg: [243, 246, 250, 255], dim: [200, 208, 220, 255], track: [243, 246, 250, 96], arc: [243, 246, 250, 255],
        glow: 0.35, stripe: false,
        bar: { low: [243, 246, 250], mid: [255, 154, 60], high: [255, 75, 62], midAt: 'shift' },
        rev: { from: [185, 192, 204], to: [243, 246, 250] },
    },
    m: {
        name: 'M',
        fg: [243, 246, 250, 255], dim: [170, 205, 255, 255], track: [80, 150, 255, 110], arc: [79, 180, 255, 255],
        glow: 0.4, stripe: true,
        bar: { low: [79, 180, 255], mid: [51, 102, 255], high: [232, 38, 45], midAt: 0.5 },
        rev: { from: [51, 102, 255], to: [110, 170, 255] },
    },
    night: {
        name: 'Night',
        fg: [255, 179, 71, 255], dim: [235, 165, 70, 255], track: [255, 179, 71, 96], arc: [255, 179, 71, 255],
        glow: 0.3, stripe: false,
        bar: { low: [255, 179, 71], mid: [255, 179, 71], high: [255, 75, 62], midAt: 'shift' },
        rev: { from: [205, 135, 55], to: [255, 179, 71] },
    },
    // Cluster theme (a layout's own "theme"). The cluster is an LCD, not glass: black is solid black there,
    // and it covers BMW's gauges under it. Extra roles: bg (the screen), panel (box inside), line (box
    // frame), head (box header strip), ink (text on a header), accent (a highlighted header).
    // The car brightens dark tints (Nov 5 2026: a navy backdrop came out light steel blue), so until that curve
    // is measured every large area (bg, panel, well) is pure black in all the cluster themes.
    gt3: {
        name: 'GT3',
        fg: [244, 244, 244, 255], dim: [150, 154, 160, 255], track: [255, 255, 255, 26], arc: [244, 244, 244, 255],
        glow: 0, stripe: false,
        bar: { low: [57, 222, 72], mid: [255, 196, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [57, 222, 72], to: [57, 222, 72] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 208, 214, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [255, 196, 0, 255], well: [0, 0, 0, 255], wellLine: [70, 74, 80, 255],
    },
    // Sport (layout sport.json): BMW's Live Cockpit Sport view, blue speed and red revs round the map.
    // Extra roles: sblue / spink (the speed and rpm scale numbers), sred (the rpm caption).
    sportdash: {
        name: 'Sport',
        fg: [244, 247, 252, 255], dim: [150, 170, 205, 255], track: [70, 80, 100, 255], arc: [60, 215, 255, 255],
        glow: 0, stripe: false,
        bar: { low: [60, 215, 255], mid: [60, 215, 255], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [224, 26, 56], to: [224, 26, 56] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [60, 215, 255, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [60, 215, 255, 255], well: [0, 0, 0, 255], faint: [96, 110, 135, 255],
        sblue: [120, 170, 245, 255], spink: [236, 140, 140, 255], sred: [235, 60, 70, 255],
    },
    // M cluster look (layout m.json, after design/photos/ref-m8-cluster.png): black, white numbers with a chrome
    // fade, M red needles and setup bars. Extra roles: redTrack, chrome (bottom of a chrome fade), grey / grey2
    // (the dim gear number's fade), faint.
    mdash: {
        name: 'M',
        fg: [238, 241, 246, 255], dim: [132, 140, 152, 255], track: [104, 110, 120, 255], arc: [226, 36, 44, 255],
        glow: 0, stripe: false,
        bar: { low: [226, 36, 44], mid: [226, 36, 44], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [226, 36, 44], to: [226, 36, 44] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [196, 202, 212, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [226, 36, 44, 255], well: [0, 0, 0, 255], redTrack: [90, 16, 20, 255],
        chrome: [182, 188, 198, 255], grey: [160, 166, 176, 255], grey2: [104, 110, 122, 255], faint: [96, 104, 118, 255],
    },
    // Vector (layout vector.json, design/gen_vector.py): black with grey bracket lines, white numbers, coloured rings.
    vector: {
        name: 'Vector',
        fg: [238, 241, 246, 255], dim: [140, 148, 160, 255], track: [40, 43, 50, 255], arc: [238, 241, 246, 255],
        glow: 0, stripe: false,
        bar: { low: [238, 241, 246], mid: [238, 241, 246], high: [242, 31, 36], midAt: 'shift' },
        rev: { from: [242, 31, 36], to: [242, 31, 36] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 135, 148, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [242, 31, 36, 255], well: [0, 0, 0, 255], faint: [96, 104, 118, 255],
    },
    // Supercar (layout supercar.json): a virtual-cockpit look, white numbers on black, red drive mode and fuel / oil rings.
    supercar: {
        name: 'Supercar',
        fg: [240, 242, 246, 255], dim: [150, 156, 166, 255], track: [44, 46, 52, 255], arc: [240, 242, 246, 255],
        glow: 0, stripe: false,
        bar: { low: [240, 242, 246], mid: [240, 242, 246], high: [230, 24, 32], midAt: 'shift' },
        rev: { from: [230, 24, 32], to: [230, 24, 32] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [120, 126, 138, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [230, 24, 32, 255], well: [0, 0, 0, 255], faint: [96, 104, 118, 255],
    },
    // Apex (layout apex.json, tools/gen_apex.py): a needle dash, red-glow side panels on carbon, orange-red labels.
    apex: {
        name: 'Apex',
        fg: [242, 243, 246, 255], dim: [150, 152, 160, 255], track: [44, 44, 50, 255], arc: [242, 243, 246, 255],
        glow: 0, stripe: false,
        bar: { low: [242, 243, 246], mid: [242, 243, 246], high: [238, 24, 26], midAt: 'shift' },
        rev: { from: [238, 24, 26], to: [238, 24, 26] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 130, 138, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [255, 92, 58, 255], well: [0, 0, 0, 255], faint: [96, 100, 110, 255],
        hot: [238, 24, 26, 255],
    },
    // Aero (layout aero.json, tools/gen_aero.py): a British hypercar style, a silver rev rail on deep navy, orange accents.
    aero: {
        name: 'Aero',
        fg: [240, 241, 244, 255], dim: [240, 241, 244, 255], track: [44, 44, 50, 255], arc: [240, 241, 244, 255],
        glow: 0, stripe: false,
        bar: { low: [240, 241, 244], mid: [240, 241, 244], high: [235, 40, 38], midAt: 'shift' },
        rev: { from: [235, 40, 38], to: [235, 40, 38] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 130, 138, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [255, 122, 26, 255], well: [0, 0, 0, 255], faint: [96, 100, 110, 255],
        hot: [235, 42, 40, 255], cool: [70, 150, 255, 255], num: [214, 218, 226, 255], numRed: [235, 52, 48, 255],
        sub: [240, 241, 244, 255], shade: [0, 0, 0, 200],
    },
    // Circuit (layout circuit.json, tools/gen_circuit.py): a German track-car style, round dials with red number bands
    // on carbon, white type, blue tyre temperatures.
    circuit: {
        name: 'Circuit',
        fg: [242, 243, 246, 255], dim: [170, 172, 180, 255], track: [44, 44, 50, 255], arc: [242, 243, 246, 255],
        glow: 0, stripe: false,
        bar: { low: [242, 243, 246], mid: [242, 243, 246], high: [238, 24, 26], midAt: 'shift' },
        rev: { from: [238, 24, 26], to: [238, 24, 26] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 130, 138, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [255, 92, 58, 255], well: [0, 0, 0, 255], faint: [96, 100, 110, 255],
        hot: [235, 40, 45, 255], cool: [70, 170, 245, 255],
    },
    // Vetro (layout vetro.json, tools/gen_vetro.py): an Italian GT style, a round dial under glass on a perforated floor,
    // blue glass panels round it; off-white type (no pure white), silver numbers, amber fuel and drive mode.
    vetro: {
        name: 'Vetro',
        fg: [240, 241, 244, 255], dim: [200, 206, 216, 255], track: [44, 44, 50, 255], arc: [240, 241, 244, 255],
        glow: 0.85, stripe: false,
        bar: { low: [240, 241, 244], mid: [240, 241, 244], high: [235, 36, 30], midAt: 'shift' },
        rev: { from: [235, 36, 30], to: [235, 36, 30] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 130, 138, 255], head: [225, 230, 238, 255],
        ink: [12, 12, 14, 255], accent: [255, 176, 44, 255], well: [0, 0, 0, 255], faint: [96, 100, 110, 255],
        hot: [240, 60, 50, 255], cool: [120, 180, 255, 255],
        num: [246, 247, 250, 255], numLow: [158, 162, 172, 255],          // the silver numbers, light to dark down
        numRed: [240, 44, 36, 255], numRedLow: [175, 26, 22, 255],
        numDark: [108, 120, 142, 255], numDarkLow: [52, 58, 72, 255],     // on the yellow face: blue-grey metal
        numBlack: [30, 30, 34, 255], numBlackLow: [8, 8, 10, 255],         // the red face's redline number
        shade: [0, 0, 0, 210],
    },
    // Giallo (layout giallo.json, tools/gen_giallo.py): a hooded rev counter (its face yellow, red, silver or gunmetal) between
    // two round pods; white type, gold accents. The numbers per face: ink (dark) or white, the redline's red or ink.
    giallo: {
        name: 'Giallo',
        fg: [240, 240, 244, 255], dim: [200, 200, 206, 255], track: [38, 38, 42, 255], arc: [240, 240, 244, 255],
        glow: 0.85, stripe: false,
        bar: { low: [255, 188, 22], mid: [255, 188, 22], high: [230, 34, 28], midAt: 'shift' },
        rev: { from: [230, 34, 28], to: [230, 34, 28] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [255, 188, 22, 255], head: [236, 236, 240, 255],
        ink: [22, 18, 10, 255], accent: [255, 188, 22, 255], well: [0, 0, 0, 255], faint: [150, 150, 156, 255],
        hot: [230, 34, 28, 255], cool: [255, 188, 22, 255],
        gold: [255, 228, 130, 255], goldDeep: [240, 164, 12, 255],
        numRed: [150, 20, 14, 255], numRedB: [215, 26, 18, 255], numWhite: [240, 240, 244, 255],
    },
    // Viaggio (layout viaggio.json, tools/gen_viaggio.py): Waze's map over the whole panel, a small rev counter in a glass
    // housing (its face white, yellow, silver, red or black: "viaggioFace"), a glass gauge bar, the next turn's card.
    viaggio: {
        name: 'Viaggio',
        fg: [240, 240, 244, 255], dim: [170, 170, 176, 255], track: [38, 38, 42, 255], arc: [240, 240, 244, 255],
        glow: 0.85, stripe: false,
        bar: { low: [255, 188, 22], mid: [255, 188, 22], high: [230, 34, 28], midAt: 'shift' },
        rev: { from: [230, 34, 28], to: [230, 34, 28] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [255, 188, 22, 255], head: [240, 240, 244, 255],
        ink: [22, 18, 10, 255], accent: [255, 188, 22, 255], well: [0, 0, 0, 255], faint: [150, 150, 156, 255],
        hot: [230, 34, 28, 255], cool: [200, 200, 206, 255], icon: [236, 236, 238, 255],
        numRed: [150, 20, 14, 255], numRedB: [215, 26, 18, 255], numWhite: [245, 245, 248, 255],
    },
    // Pista (layout pista.json, tools/gen_pista.py): a race-car rev band with shift lights; white type on black, red-lit
    // panels
    pista: {
        name: 'Pista',
        fg: [244, 246, 250, 255], dim: [190, 196, 208, 255], track: [38, 42, 52, 255], arc: [244, 246, 250, 255],
        glow: 0.85, stripe: false,
        bar: { low: [30, 120, 250], mid: [90, 200, 255], high: [240, 40, 60], midAt: 'shift' },
        rev: { from: [240, 40, 60], to: [240, 40, 60] },
        bg: [2, 2, 3, 255], panel: [7, 14, 22, 255], line: [80, 160, 255, 255], head: [242, 245, 250, 255],
        ink: [12, 14, 19, 255], accent: [120, 200, 255, 255], well: [3, 4, 6, 255], faint: [130, 140, 156, 255],
        soft: [244, 246, 250, 255], label: [244, 246, 250, 255], muted: [244, 246, 250, 255], times: [244, 246, 250, 255],   // all type white (Dec 6 2026)
        hot: [240, 24, 34, 255], red8: [255, 86, 72, 255], cool: [200, 206, 218, 255], icon: [240, 244, 250, 255],
        numWhite: [244, 246, 250, 255],
    },
    // Polare (Cluster Themes Pro, layout polare.json, tools/gen_polare.py): the owner's artwork as the plate, blue on the
    // left and red on the right, white type.
    polare: {
        name: 'Polare',
        fg: [245, 248, 252, 255], dim: [150, 200, 255, 255], track: [26, 29, 35, 255], arc: [70, 215, 255, 255],
        glow: 0.85, stripe: false,
        bar: { low: [70, 215, 255], mid: [70, 215, 255], high: [240, 30, 24], midAt: 'shift' },
        rev: { from: [240, 30, 24], to: [240, 30, 24] },
        bg: [0, 0, 0, 255], panel: [3, 4, 7, 255], line: [150, 160, 176, 255], head: [245, 248, 252, 255],
        soft: [245, 248, 252, 255], label: [245, 248, 252, 255], muted: [150, 200, 255, 255], times: [245, 248, 252, 255],
        hot: [255, 48, 40, 255], red8: [255, 48, 40, 255], cool: [200, 206, 218, 255], icon: [245, 248, 252, 255],
        numWhite: [245, 248, 252, 255],
    },
    // Corsa (Cluster Themes Pro, layout corsa.json, tools/gen_corsa.py): the owner's artwork as the plate, an arched blue
    // rev band with a red zone, a big red-ringed gear, white type.
    corsa: {
        name: 'Corsa',
        fg: [246, 248, 252, 255], dim: [150, 200, 255, 255], track: [20, 40, 60, 255], arc: [10, 180, 248, 255],
        glow: 0.9, stripe: false,
        bar: { low: [10, 180, 248], mid: [10, 180, 248], high: [253, 34, 40], midAt: 'shift' },
        rev: { from: [253, 34, 40], to: [253, 34, 40] },
        bg: [0, 0, 0, 255], panel: [3, 8, 16, 255], line: [120, 190, 240, 255], head: [246, 248, 252, 255],
        ink: [3, 5, 9, 255], soft: [246, 248, 252, 255], label: [246, 248, 252, 255], muted: [150, 200, 255, 255],
        times: [246, 248, 252, 255], hot: [255, 38, 36, 255], red8: [255, 38, 36, 255], cool: [200, 206, 218, 255],
        icon: [246, 248, 252, 255], numWhite: [246, 248, 252, 255],
        amber: [255, 170, 30, 255], odoDim: [70, 98, 130, 255],   // low fuel; the odometer's leading zeros
    },
    // Sportivo (Cluster Themes Pro, layout sportivo.json, tools/gen_sportivo.py): the owner's mockup as the plate, an arched
    // blue rev band with a red zone, the Sport displays' torque and power, white type with ice-blue units, the drive mode in red.
    sportivo: {
        name: 'Sportivo',
        fg: [246, 248, 252, 255], dim: [150, 200, 255, 255], track: [20, 40, 60, 255], arc: [10, 180, 248, 255],
        glow: 0.9, stripe: false,
        bar: { low: [10, 180, 248], mid: [10, 180, 248], high: [253, 34, 40], midAt: 'shift' },
        rev: { from: [253, 34, 40], to: [253, 34, 40] },
        bg: [0, 0, 0, 255], panel: [3, 8, 16, 255], line: [120, 190, 240, 255], head: [246, 248, 252, 255],
        ink: [3, 5, 9, 255], soft: [246, 248, 252, 255], label: [246, 248, 252, 255], muted: [150, 200, 255, 255],
        times: [246, 248, 252, 255], hot: [255, 30, 44, 255], red8: [255, 30, 44, 255], cool: [200, 206, 218, 255],
        icon: [246, 248, 252, 255], numWhite: [246, 248, 252, 255], amber: [255, 170, 30, 255],
    },
    // Rotondo (Cluster Themes Pro, layout rotondo.json, tools/gen_rotondo.py): the owner's mockup as the plate, a round blue
    // tach with a red zone, the Waze map (or now playing) left, the car with its gauges right; white type, the drive mode red.
    rotondo: {
        name: 'Rotondo',
        fg: [246, 248, 252, 255], dim: [150, 200, 255, 255], track: [20, 40, 60, 255], arc: [10, 180, 248, 255],
        glow: 0.9, stripe: false,
        bar: { low: [10, 180, 248], mid: [10, 180, 248], high: [253, 34, 40], midAt: 'shift' },
        rev: { from: [253, 34, 40], to: [253, 34, 40] },
        bg: [0, 0, 0, 255], panel: [4, 14, 28, 255], line: [120, 190, 240, 255], head: [246, 248, 252, 255],
        ink: [3, 5, 9, 255], soft: [200, 225, 250, 255], label: [246, 248, 252, 255], muted: [120, 200, 255, 255],
        times: [170, 210, 245, 255], hot: [255, 30, 44, 255], red8: [255, 30, 44, 255], cool: [200, 206, 218, 255],
        icon: [246, 248, 252, 255], numWhite: [246, 248, 252, 255], amber: [255, 170, 30, 255],
    },
    // Arco (Cluster Themes Pro, layout arco.json, tools/gen_arco.py): the owner's mockup as the plate, an arched blue rev band
    // with a red zone, a white M4, the tyre diagram and the info panel; white italic type.
    arco: {
        name: 'Arco',
        fg: [246, 248, 252, 255], dim: [150, 200, 255, 255], track: [20, 40, 60, 255], arc: [10, 180, 248, 255],
        glow: 0.9, stripe: false,
        bar: { low: [10, 180, 248], mid: [10, 180, 248], high: [253, 34, 40], midAt: 'shift' },
        rev: { from: [253, 34, 40], to: [253, 34, 40] },
        bg: [0, 0, 0, 255], panel: [4, 20, 40, 255], line: [120, 190, 240, 255], head: [246, 248, 252, 255],
        ink: [3, 5, 9, 255], soft: [200, 225, 250, 255], label: [246, 248, 252, 255], muted: [150, 200, 245, 255],
        times: [180, 210, 240, 255], hot: [255, 30, 44, 255], red8: [255, 30, 44, 255], cool: [200, 206, 218, 255],
        icon: [246, 248, 252, 255], numWhite: [246, 248, 252, 255], amber: [255, 170, 30, 255],
        odoDim: [110, 135, 165, 255],   // the odometer's leading zeros
    },
    // Cinque (Cluster Themes Pro, layout cinque.json, tools/gen_cinque.py): the owner's mockup of five round gauges as the
    // plate, white needles with a blue glow, the Waze map (or HV charge, or now playing) in the speedometer's middle; black
    // wherever the plate has no picture, white type.
    cinque: {
        name: 'Cinque',
        fg: [246, 248, 252, 255], dim: [150, 200, 255, 255], track: [20, 40, 60, 255], arc: [10, 180, 248, 255],
        glow: 0.9, stripe: false,
        bar: { low: [10, 180, 248], mid: [10, 180, 248], high: [253, 34, 40], midAt: 'shift' },
        rev: { from: [253, 34, 40], to: [253, 34, 40] },
        bg: [0, 0, 0, 255], panel: [2, 6, 12, 255], line: [120, 190, 240, 255], head: [246, 248, 252, 255],
        ink: [3, 5, 9, 255], soft: [200, 225, 250, 255], label: [246, 248, 252, 255], muted: [110, 195, 255, 255],
        times: [170, 210, 245, 255], hot: [255, 30, 44, 255], red8: [255, 30, 44, 255], cool: [200, 206, 218, 255],
        icon: [246, 248, 252, 255], numWhite: [246, 248, 252, 255], amber: [255, 170, 30, 255],
    },
    // Rettilineo (Cluster Themes Pro, layout rettilineo.json, tools/gen_rettilineo.py): the owner's mockup as the plate, a
    // straight blue rev bar with a red zone, the Waze map (or now playing) left, the speed, gear and gauges right; black
    // wherever the plate has no picture, white type.
    rettilineo: {
        name: 'Rettilineo',
        fg: [246, 248, 252, 255], dim: [150, 200, 255, 255], track: [20, 40, 60, 255], arc: [10, 180, 248, 255],
        glow: 0.9, stripe: false,
        bar: { low: [10, 180, 248], mid: [10, 180, 248], high: [253, 34, 40], midAt: 'shift' },
        rev: { from: [253, 34, 40], to: [253, 34, 40] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [120, 190, 240, 255], head: [246, 248, 252, 255],
        ink: [3, 5, 9, 255], soft: [200, 225, 250, 255], label: [246, 248, 252, 255], muted: [110, 195, 255, 255],
        times: [170, 210, 245, 255], hot: [255, 30, 44, 255], red8: [255, 30, 44, 255], cool: [200, 206, 218, 255],
        icon: [246, 248, 252, 255], numWhite: [246, 248, 252, 255], amber: [255, 170, 30, 255],
    },
    // Cromo (Cluster Themes Pro, layout cromo.json, tools/gen_cromo.py): five dials in polished dark chrome, a yellow needle,
    // yellow accents, white type.
    cromo: {
        name: 'Cromo',
        fg: [244, 246, 250, 255], dim: [150, 154, 164, 255], track: [38, 42, 52, 255], arc: [255, 210, 0, 255],
        glow: 0.85, stripe: false,
        bar: { low: [255, 210, 0], mid: [255, 210, 0], high: [240, 30, 24], midAt: 'shift' },
        rev: { from: [240, 30, 24], to: [240, 30, 24] },
        bg: [12, 12, 14, 255], panel: [10, 10, 12, 255], line: [160, 164, 176, 255], head: [244, 246, 250, 255],
        ink: [12, 14, 19, 255], accent: [255, 210, 0, 255], well: [4, 4, 6, 255], faint: [130, 136, 148, 255],
        soft: [214, 216, 222, 255], label: [244, 246, 250, 255], muted: [190, 192, 200, 255], times: [244, 246, 250, 255],
        hot: [240, 30, 24, 255], red8: [255, 70, 60, 255], cool: [200, 206, 218, 255], icon: [240, 244, 250, 255],
        numWhite: [244, 246, 250, 255], yellow: [255, 210, 0, 255],
    },
    // Notte (layout notte.json, tools/gen_notte.py): a chrome-ringed rev counter between a map panel and a now playing
    // panel, temperature pods at the sides, the fuel and two gauges along the bottom; deep navy, blue edge light, white type.
    notte: {
        name: 'Notte',
        fg: [244, 246, 250, 255], dim: [190, 196, 208, 255], track: [38, 42, 52, 255], arc: [244, 246, 250, 255],
        glow: 0.85, stripe: false,
        bar: { low: [30, 120, 250], mid: [90, 200, 255], high: [240, 40, 60], midAt: 'shift' },
        rev: { from: [240, 40, 60], to: [240, 40, 60] },
        bg: [4, 5, 7, 255], panel: [7, 14, 22, 255], line: [80, 160, 255, 255], head: [242, 245, 250, 255],
        ink: [12, 14, 19, 255], accent: [120, 200, 255, 255], well: [3, 4, 6, 255], faint: [130, 140, 156, 255],
        soft: [244, 246, 250, 255], label: [244, 246, 250, 255], muted: [244, 246, 250, 255], times: [244, 246, 250, 255],   // all type white (Dec 6 2026)
        hot: [240, 24, 34, 255], red8: [255, 86, 72, 255], cool: [200, 206, 218, 255], icon: [240, 244, 250, 255],
        numWhite: [244, 246, 250, 255],
    },
    // Rosso (layout rosso.json, tools/gen_rosso.py): a round rev counter with the gear in its middle and a glow from under
    // it to the revs, between two lens-shaped panels on red carbon; white type, grey labels, red accents.
    rosso: {
        name: 'Rosso',
        fg: [246, 246, 248, 255], dim: [150, 148, 150, 255], track: [122, 64, 62, 255], arc: [246, 246, 248, 255],
        glow: 0.85, stripe: false,
        bar: { low: [230, 34, 30], mid: [230, 34, 30], high: [255, 60, 44], midAt: 'shift' },
        rev: { from: [230, 34, 30], to: [230, 34, 30] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 205, 208, 255], head: [246, 246, 248, 255],
        ink: [14, 13, 13, 255], accent: [230, 34, 30, 255], well: [0, 0, 0, 255], faint: [150, 148, 150, 255],
        hot: [255, 60, 44, 255], cool: [200, 200, 206, 255], icon: [236, 236, 238, 255],
    },
    // Hexa (layout hexa.json, tools/gen_hexa.py): a glass rev arc over a floor of lit hex tiles, cyan-framed glass gauges
    // either side; white type, cyan icons and units, a red gear.
    hexa: {
        name: 'Hexa',
        fg: [240, 244, 250, 255], dim: [225, 232, 242, 255], track: [44, 62, 88, 255], arc: [240, 244, 250, 255],
        glow: 0.85, stripe: false,
        bar: { low: [70, 185, 255], mid: [240, 244, 250], high: [240, 40, 40], midAt: 'shift' },
        rev: { from: [240, 40, 40], to: [240, 40, 40] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [70, 175, 255, 255], head: [240, 244, 250, 255],
        ink: [10, 4, 6, 255], accent: [70, 185, 255, 255], well: [0, 0, 0, 255], faint: [96, 110, 130, 255],
        hot: [240, 34, 40, 255], cool: [70, 185, 255, 255], numRed: [240, 40, 40, 255],
    },
    // Veloce (layout veloce.json, tools/gen_veloce.py): an Italian supercar style, silver arc blocks on hex cells, red accents.
    veloce: {
        name: 'Veloce',
        fg: [240, 241, 244, 255], dim: [150, 152, 160, 255], track: [44, 44, 50, 255], arc: [240, 241, 244, 255],
        glow: 0, stripe: false,
        bar: { low: [240, 241, 244], mid: [240, 241, 244], high: [242, 26, 26], midAt: 'shift' },
        rev: { from: [242, 26, 26], to: [242, 26, 26] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 130, 138, 255], head: [226, 228, 232, 255],
        ink: [20, 20, 24, 255], accent: [242, 40, 36, 255], well: [0, 0, 0, 255], faint: [96, 100, 110, 255],
        hot: [242, 26, 26, 255],
    },
    // Minimal (layout minimal.json): white on black, nothing but the speed, the gear and a fuel line.
    minimal: {
        name: 'Minimal',
        fg: [240, 243, 248, 255], dim: [128, 134, 146, 255], track: [44, 48, 56, 255], arc: [240, 243, 248, 255],
        glow: 0, stripe: false,
        bar: { low: [240, 243, 248], mid: [240, 243, 248], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [240, 243, 248], to: [240, 243, 248] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [70, 74, 82, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [240, 243, 248, 255], well: [0, 0, 0, 255],
    },
    // Track (layout track.json): the race-dash frame of GT3 with amber headers, tyres and temps round a big gear.
    track: {
        name: 'Track',
        fg: [244, 244, 244, 255], dim: [150, 154, 160, 255], track: [255, 255, 255, 30], arc: [244, 244, 244, 255],
        glow: 0, stripe: false,
        bar: { low: [57, 222, 72], mid: [255, 196, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [57, 222, 72], to: [57, 222, 72] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 208, 214, 255], head: [255, 176, 0, 255],
        ink: [12, 12, 14, 255], accent: [226, 228, 232, 255], well: [0, 0, 0, 255],
    },
    // Drag (layout drag.json): a full-width shift bar, the 0-60 timer, green for go.
    drag: {
        name: 'Drag',
        fg: [244, 246, 250, 255], dim: [140, 148, 160, 255], track: [255, 255, 255, 30], arc: [80, 230, 110, 255],
        glow: 0, stripe: false,
        bar: { low: [80, 230, 110], mid: [255, 205, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [80, 230, 110], to: [80, 230, 110] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [190, 196, 206, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [80, 230, 110, 255], well: [0, 0, 0, 255], go: [80, 230, 110, 255],
    },
    // Rally (layout rally.json): a sweeping rev arc over a huge gear, a G-meter, rally yellow.
    rally: {
        name: 'Rally',
        fg: [246, 246, 246, 255], dim: [160, 164, 170, 255], track: [255, 255, 255, 34], arc: [255, 210, 0, 255],
        glow: 0, stripe: false,
        bar: { low: [246, 246, 246], mid: [255, 210, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [246, 246, 246], to: [255, 210, 0] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 208, 214, 255], head: [255, 210, 0, 255],
        ink: [12, 12, 14, 255], accent: [255, 210, 0, 255], well: [0, 0, 0, 255],
    },
    // Retro (layouts retro80s.json, HUD retro.json): an 80s digital dash, amber seven-segment digits over their
    // unlit 8s, green-amber-red bar graphs. Kept bright enough for the HUD rule above.
    retro: {
        name: 'Retro',
        fg: [255, 178, 36, 255], dim: [226, 156, 40, 255], track: [255, 170, 40, 100], arc: [80, 255, 120, 255],
        glow: 0, stripe: false,
        bar: { low: [80, 255, 120], mid: [255, 178, 36], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [80, 255, 120], to: [255, 178, 36] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [255, 178, 36, 255], head: [80, 255, 120, 255],
        ink: [12, 12, 14, 255], accent: [80, 255, 120, 255], well: [0, 0, 0, 255],
        green: [80, 255, 120, 255], ghost: [255, 170, 40, 40],
    },
    // Cruise (layouts cruise.json): calm and quiet for the highway, soft white and a cool teal, no reds until needed.
    cruise: {
        name: 'Cruise',
        fg: [228, 234, 242, 255], dim: [176, 188, 204, 255], track: [255, 255, 255, 100], arc: [120, 212, 222, 255],
        glow: 0, stripe: false,
        bar: { low: [120, 212, 222], mid: [228, 234, 242], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [120, 212, 222], to: [120, 212, 222] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [96, 110, 126, 255], head: [120, 212, 222, 255],
        ink: [12, 12, 14, 255], accent: [120, 212, 222, 255], well: [0, 0, 0, 255],
    },
    // Dyno (layout dyno.json, Nov 8 2026): readout tiles in BMW M's colours: near-black tiles with an M light-blue
    // strip, bars light blue -> dark blue -> red (bar1, bar2, hot), a tile goes M red (warn) over its warning limit
    dyno: {
        name: 'Dyno',
        fg: [242, 245, 250, 255], dim: [150, 164, 184, 255], track: [255, 255, 255, 28], arc: [0, 150, 224, 255],
        glow: 0, stripe: false,
        bar: { low: [0, 150, 224], mid: [40, 92, 200], high: [226, 39, 46], midAt: 'shift' },
        rev: { from: [0, 150, 224], to: [0, 150, 224] },
        bg: [0, 0, 0, 255], panel: [14, 17, 23, 255], line: [46, 56, 72, 255], head: [0, 150, 224, 255],
        ink: [12, 12, 14, 255], accent: [0, 150, 224, 255], well: [0, 0, 0, 255],
        bar1: [0, 150, 224, 255], bar2: [40, 92, 200, 255], warn: [226, 39, 46, 255],
    },
    // Ribbon (layout ribbon.json, Nov 13 2026): calm and premium. One ribbon of light under the hood line fills with the
    // revs (cool white, warming to amber, red at the top), a huge thin speed, thin side columns. Extra roles: gear (the
    // gear number), ribbon (the line's gradient), greeting (the {{holiday}} text). holidays: true = the holiday
    // editions below (ribbon_<key>, shared/holidays.js) replace it while the "holiday" setting picks one.
    ribbon: {
        name: 'Ribbon',
        fg: [244, 241, 234, 255], dim: [107, 122, 140, 255], track: [29, 39, 51, 255], arc: [201, 180, 138, 255],
        glow: 0, stripe: false,
        bar: { low: [159, 211, 255], mid: [255, 196, 107], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [159, 211, 255], to: [255, 196, 107] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [107, 122, 140, 255], head: [201, 180, 138, 255],
        ink: [12, 12, 14, 255], accent: [201, 180, 138, 255], well: [0, 0, 0, 255], gear: [233, 215, 173, 255],
        ribbon: { stops: [[159, 211, 255], [255, 255, 255], [255, 196, 107], [255, 90, 60], [255, 42, 42]], at: [0.55, 0.8, 0.93, 1] },
        holidays: true,
        deco: 0,
        greeting: '',
    },
    ribbon_xmas: {
        name: 'Ribbon · Christmas',
        fg: [246, 241, 230, 255], dim: [127, 154, 136, 255], track: [29, 39, 51, 255], arc: [232, 194, 90, 255],
        glow: 0, stripe: false,
        bar: { low: [255, 58, 58], mid: [255, 211, 107], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [255, 58, 58], to: [255, 211, 107] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [127, 154, 136, 255], head: [232, 194, 90, 255],
        ink: [12, 12, 14, 255], accent: [232, 194, 90, 255], well: [0, 0, 0, 255], gear: [232, 194, 90, 255],
        ribbon: { stops: [[255, 58, 58], [47, 220, 106], [255, 211, 107], [79, 163, 255], [255, 26, 26]], at: [0.5, 0.8, 0.86, 1] },
        bulbs: true,
        wire: [31, 58, 42],
        deco: 1,
        decoColors: [[255, 255, 255], [255, 255, 255], [255, 255, 255]],
        greeting: 'MERRY CHRISTMAS',
    },
    ribbon_thanks: {
        name: 'Ribbon · Thanksgiving',
        fg: [251, 238, 221, 255], dim: [160, 138, 112, 255], track: [29, 39, 51, 255], arc: [224, 135, 58, 255],
        glow: 0, stripe: false,
        bar: { low: [201, 162, 74], mid: [255, 154, 60], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [201, 162, 74], to: [255, 154, 60] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [160, 138, 112, 255], head: [224, 135, 58, 255],
        ink: [12, 12, 14, 255], accent: [224, 135, 58, 255], well: [0, 0, 0, 255], gear: [224, 135, 58, 255],
        ribbon: { stops: [[201, 162, 74], [255, 217, 160], [255, 154, 60], [224, 69, 31], [255, 42, 26]], at: [0.5, 0.8, 0.93, 1] },
        deco: 5,
        decoColors: [[224, 135, 58], [201, 80, 42], [217, 164, 65]],
        greeting: 'HAPPY THANKSGIVING',
    },
    ribbon_newyear: {
        name: 'Ribbon · New Year',
        fg: [255, 248, 232, 255], dim: [154, 146, 126, 255], track: [29, 39, 51, 255], arc: [242, 207, 114, 255],
        glow: 0, stripe: false,
        bar: { low: [185, 162, 106], mid: [255, 210, 74], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [185, 162, 106], to: [255, 210, 74] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [154, 146, 126, 255], head: [242, 207, 114, 255],
        ink: [12, 12, 14, 255], accent: [242, 207, 114, 255], well: [0, 0, 0, 255], gear: [242, 207, 114, 255],
        ribbon: { stops: [[185, 162, 106], [255, 244, 214], [255, 210, 74], [255, 106, 58], [255, 42, 42]], at: [0.5, 0.8, 0.93, 1] },
        deco: 4,
        decoColors: [[242, 207, 114], [255, 255, 255], [217, 176, 74]],
        greeting: 'HAPPY NEW YEAR',
    },
    ribbon_july4: {
        name: 'Ribbon · Fourth of July',
        fg: [244, 246, 255, 255], dim: [125, 140, 171, 255], track: [29, 39, 51, 255], arc: [255, 75, 75, 255],
        glow: 0, stripe: false,
        bar: { low: [58, 107, 255], mid: [255, 128, 128], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [58, 107, 255], to: [255, 128, 128] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [125, 140, 171, 255], head: [255, 75, 75, 255],
        ink: [12, 12, 14, 255], accent: [255, 75, 75, 255], well: [0, 0, 0, 255], gear: [255, 75, 75, 255],
        ribbon: { stops: [[58, 107, 255], [255, 255, 255], [255, 128, 128], [255, 51, 51], [255, 26, 26]], at: [0.5, 0.8, 0.93, 1] },
        deco: 3,
        decoColors: [[255, 75, 75], [111, 149, 255], [255, 255, 255]],
        greeting: 'FOURTH OF JULY',
    },
};
// every theme: the shift-point red, used by "hot" (the gear and SHIFT at the shift point, the rev bar past it)
Object.keys(THEMES).forEach((k) => { THEMES[k].hot = [255, 42, 42, 255]; });

// Redline layout (after cauliflowermossgrape's Redline app): rev bar segments ramp rev.from -> rev.to up to
// the shift point; the shift lights run green -> yellow -> red in every theme; grade badges by verdict.
const LIGHTS = { green: [47, 210, 122], yellow: [255, 194, 26], red: [255, 42, 42], blue: [40, 110, 255] };
const VERDICT = {
    'SPOT ON': [47, 210, 122, 255], EARLY: [255, 194, 26, 255], LATE: [255, 138, 26, 255],
    LIMITER: [255, 42, 42, 255], 'COLD REV': [61, 139, 255, 255], COLD: [61, 139, 255, 255],
};

// The M tricolour stripe: light blue, dark blue, red (brightened for the HUD).
const M_STRIPE = [[79, 180, 255, 255], [47, 91, 216, 255], [232, 38, 45, 255]];

/** A colour from a role name ("fg") or a literal [r,g,b,a]. */
function color(theme, c) {
    if (Array.isArray(c)) return c;
    return theme[c] || theme.fg;
}

module.exports = { THEMES, M_STRIPE, LIGHTS, VERDICT, color };
