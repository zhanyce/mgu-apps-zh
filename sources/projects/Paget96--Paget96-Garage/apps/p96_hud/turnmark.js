// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * turnmark.js - the next turn on BMW's own instrument cluster (T437, I382): a card low in the cluster's middle (the map
 * slot), over the phone's or BMW's map, with the arrow, the distance, the road and the arrival time the HUD's Turn card
 * already reads (nav.js: BMW navigation, CarPlay and Android Auto guidance). Only while a route runs and a turn or the
 * distance left is known; BMW's own turn box takes the top of the map near a turn, so the card stays at the bottom.
 *
 * When it shows (wanted()): the setting is on, our own cluster picture is not up, and there is a turn to show. The HUD
 * always wins, as for the cold mark (coldmark.js Mark, F214).
 *
 * Its place: the map slot's lower middle, above BMW's Check Control window (from y 570) and the lamps (from y 652), left
 * of the cold mark (from x 1368). Text 24 px and lines 3 px at least (D71).
 *
 *   const t = new TurnMark(log);
 *   t.show(on, turn, now)     turn: nav.js Nav.view() ({ dir, dist, unit, road, plates, name, eta, left })
 *   t.hudLost()  t.says()  t.close()  t.reset()
 *   wanted({ setting, panel, held, turn }) -> true | false
 *
 * Node 8: no optional chaining, no object spread, no class fields.
 */
const { Mark } = require('./coldmark');
const H = require('./hud-draw');

const CARD = { x: 744, y: 440, w: 560, h: 120 };
const GROUND = [16, 22, 30, 255];        // a dark grey: pure black lights the cluster's backlight (cluster_render_client.js)
const ACC = [134, 227, 244, 255], TEXT = [242, 248, 255, 255], SUB = [168, 240, 234, 255];
const PLATE_C = { blue: [127, 178, 255, 255], red: [255, 122, 108, 255], green: [146, 240, 184, 255], yellow: [255, 220, 148, 255] };
const lit = (o) => Object.assign({ literal: true }, o || {});

const known = (t) => !!t && (t.dir != null || t.dist != null);

function wanted(s) {
    return !!s && s.setting === true && !s.panel && !s.held && known(s.turn);
}

/** A checkered flag in a 48 px box at (x, y), for the distance left to the destination. */
function flag(cv, x, y, c) {
    cv.line(x + 10, y + 2, x + 10, y + 46, 4, c);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) if ((r + k) % 2 === 0) cv.fillRect(x + 12 + k * 10, y + 4 + r * 8, 10, 8, c);
    cv.strokeRoundRect(x + 12, y + 4, 30, 24, 2, 3, c);
}

/** The card: the arrow (or the flag), the distance, the arrival time at the right, the road under them. */
function draw(cv, t) {
    cv.clear(GROUND);
    t = t || {};
    if (t.dir === 'DESTINATION') flag(cv, 22, 20, ACC); else H.arrow(cv, 22, 20, t.dir, ACC);
    cv.text((t.dist == null ? '--' : String(t.dist)) + (t.unit ? ' ' + t.unit : ''), 96, 58, 44, TEXT, lit({ font: 'bold' }));
    if (t.eta) cv.text(String(t.eta), CARD.w - 24, 58, 28, SUB, lit({ align: 'right' }));
    let rx = 96;
    (t.plates || []).forEach((p) => {
        const c = p.kind === 'europe' ? PLATE_C.green : PLATE_C[p.color] || TEXT, w = cv.textWidth(p.num, 24, lit({ font: 'bold' })) + 16;
        if (rx + w > CARD.w - 16) return;
        cv.strokeRoundRect(rx, 74, w, 34, 6, 3, c);
        cv.text(p.num, rx + w / 2, 99, 24, c, lit({ font: 'bold', align: 'center' }));
        rx += w + 10;
    });
    const name = t.plates && t.plates.length ? t.name : t.road;
    if (name && H.drawable(name, 26)) cv.text(String(name), rx, 100, 26, SUB, lit());
    return cv;
}

class TurnMark extends Mark {
    constructor(log) {
        super(log, { name: 'turn card on the cluster', client: 'p96_hud_turn', box: CARD, paint: draw,
            key: (t) => JSON.stringify(t ? [t.dir, t.dist, t.unit, t.road, t.name, t.eta, (t.plates || []).map((p) => p.num + (p.color || p.kind))] : null) });
    }
}

module.exports = { TurnMark, wanted, draw, CARD };
