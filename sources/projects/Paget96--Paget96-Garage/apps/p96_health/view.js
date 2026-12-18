// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Health's pages, drawn with the Paget96 Garage UI (lib/ui.js, shipped as garage_ui.js). draw() takes the data (S),
 * where the user is (V) and the actions (A, called by the touch and knob targets), and records one frame.
 *
 *   S  model state, built by main.js (live) or demo.js: units, log, battery, cbs, pressures, ...
 *   V  { page, mode: 'main' | 'help' | 'settings', mem, unit, first, detail, histSel, dialog, helpSel, values }
 *   A  { tab, mem, unit, scroll, detail, back, save, askClear, askReset, askDone, askTyreSets, togglePart, addPart, help, settings,
 *        setting, helpTopic }
 *
 * Data colours are fixed (green ok, amber warm, red bad, blue info, orange data); only the chrome follows the ambient
 * light (UI.C.accent). Every card has an (i): its info popup (UI.overlay) shows an animation and plain words.
 */
function need(local, repo) {
    try { return require(local); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require(repo); }
}
const UI = need('./garage_ui', '../../lib/ui');
const M = require('./model');
const T = require('./texts');
const MF = require('./misfires');
const CHGV = require('./charging');
const HU = require('./headunit');
const ZF = require('./zf8hp');
const CF = require('./comfort');
const WR = require('./watch');
const DG = require('./diagnose');
const NetIp = require('./netip');
const E = need('./garage_engine', '../../lib/engine');
const UNITS = need('./garage_units', '../../lib/units');
/** The driver's units from the settings values: Units, Power, Pressure, Torque and Mixture (T719, T245). A plain Units
 *  string (an older caller) still works. */
const unitsOf = (v) => (v && typeof v === 'object' ? UNITS.fromSettings({ get: (k) => v[k] }) : UNITS.of(v));
const { artFor, setEngine } = require('./art');
const QR = need('./kit/qr', '../../kit/runtime/qr');
const C = UI.C, TOP = UI.CONTENT_TOP, X0 = UI.MARGIN, X1 = UI.W - UI.MARGIN;

const TABS = ['Overview', 'Faults', 'Battery', 'Service', 'Tyres', 'Fluids', 'History', 'Share', 'Engine', 'Drive check', 'Events', 'Charging', 'Head unit', 'Self check', 'Gearbox', 'This car', 'Compare', 'Rules', 'Diagnose'];
const COLK = { ok: 'green', warm: 'amber', bad: 'red', info: 'blue', dim: 'dim', accent: 'orange' };
// a status by name in the theme's colour now (light has deeper shades)
const col = (c) => (COLK[c] ? C[COLK[c]] : c || C.text);
// the shared control face of the OS X pass (lib/ui.js: buttons, pickers, inset fields)
const ctlFace = UI.ctlFace;

/* ---------- info popups: texts.INFO plus the animation ---------- */
const infos = {};
function info(key) {
    if (!infos[key]) {
        const i = T.INFO[key] || { label: key, title: key, text: '' };
        infos[key] = Object.assign({}, i, { draw: artFor(key, i) });
    }
    return infos[key];
}

/* ---------- small parts ---------- */

/** A thin divider inside a card. */
const rule = (cv, x, y, w) => cv.fillRect(x, y, w, 1, C.hair);
/** Text that never runs past maxW: shortened with "..." (cached per string by the UI's wrap). */
function fit(cv, s, size, maxW, font) {
    // never cut (owner 2026-12-01 22:12): the whole text, every time; fitText() makes it fit
    return String(s);
}
/** A filled pill with dark text, or a tinted one (UI.pill), right aligned at `right`. */
function pillRight(cv, right, y, text, color, filled) {
    const w = Math.ceil(cv.textWidth(text, 15, { font: 'bold' })) + 28;
    UI.pill(cv, right - w, y, text, color, filled);
    return w;
}
/** A pick mark as OS X draws it (UI rework 2026-12-11): a ring, filled pale with a tick when on (the same as UI.pick). */
function checkBox(cv, x, y, on) {
    const cx = x + 13, cy = y + 13;
    if (on) { cv.circle(cx, cy, 13, UI.pale()); cv.stroke([[cx - 6, cy], [cx - 1.5, cy + 4.5], [cx + 6, cy - 4.5]], 2.4, UI.look.theme === 'light' ? '#ffffff' : '#06203c'); }
    else cv.arc(cx, cy, 11.5, 13, 0, 360, UI.withAlpha(C.text, 0.6));
}
/** A round-ended chevron, for "more" and the list arrows. */
function chev(cv, x, y, s, dir, c) {
    if (dir === 'up' || dir === 'down') {
        const k = dir === 'up' ? -1 : 1;
        cv.stroke([[x - s * 0.5, y - k * s * 0.3], [x, y + k * s * 0.3], [x + s * 0.5, y - k * s * 0.3]], 3, c);
    } else {
        const k = dir === 'left' ? -1 : 1;
        cv.stroke([[x - k * s * 0.3, y - s * 0.5], [x + k * s * 0.3, y], [x - k * s * 0.3, y + s * 0.5]], 3, c);
    }
}

/* ---------- the page frame ---------- */

function frame(cv, S, V, A) {
    UI.background(cv);
    const pages = M.pagesFor(S.caps, S);
    UI.tabs(cv, pages.map((i) => TABS[i]), pages.indexOf(V.page), { onSelect: (i) => A.tab(pages[i]) });
    UI.title(cv, 'HEALTH');
    const st = S.reading ? ['SCAN', 'info'] : S.live || S.demo ? ['LIVE', 'ok'] : ['WAIT', 'dim'];
    UI.header(cv, { status: st[0], statusColor: st[1], demo: !!S.demo, onDemo: A.demoOff, onHelp: A.help, onSettings: A.settings });
}

/* ---------- Overview ---------- */

/** A check card: label and (i), a dot, a big value with a word after it, an optional bar, a coloured line at the bottom. */
/** The picture of each Overview tile (the car's line icons). */
const CARD_ICON = { faults: 'alert', volts: 'battery', oilLevel: 'temp', cbs: 'wrench', tpms: 'tyre', cc: 'car', vanos: 'engine', memory: 'chip' };
/**
 * One Overview check as the car's cockpit tile (OS X, the owner's M Cockpit photos 2026-12-01 20:50): its name small
 * at the top, a picture in light lines with a soft glow in the middle, the value large under it, a thin bar where
 * the value is a level, the verdict in its colour at the bottom.
 */
function checkCard(cv, x, y, w, h, c) {
    const en = UI.enter(x, y);
    y += en.dy;
    if (en.a < 1) cv.alpha(en.a);
    checkFace(cv, x, y, w, h, c);
    if (en.a < 1) cv.alpha(1);
}
/** One Overview check open on the page (no tile), laid out as Exhaust's values. */
function checkOpen(cv, x, y, w, h, c) {
    // the block stands in the middle of its cell: name, value, bar and verdict together
    const vs0 = Math.round(Math.max(36, Math.min(52, h * 0.3))), block = 34 + vs0 + (c.frac != null ? 46 : 30);
    y += Math.max(0, Math.round((h - block) / 2) - 6);
    const en = UI.enter(x, y);
    y += en.dy;
    if (en.a < 1) cv.alpha(en.a);
    const color = col(c.color), ic = UI.mix(color, '#ffffff', UI.look.theme === 'light' ? 0 : 0.25);
    // the name with its icon, the DEMO mark and the (i) on the right, as every value block
    for (let k = 3; k >= 1; k--) cv.circle(x + 13, y + 14, 6 + k * 5, UI.withAlpha(color, 0.06));
    UI.drawIcon(cv, CARD_ICON[c.cap] || 'check', x + 13, y + 14, 24, ic, ic);
    UI.fitText(cv, c.label, x + 38, y + 21, 18, C.dim, { font: 'label', literal: true }, w - 38 - 90);
    UI.demoTag(cv, x, y - 11, w + 6, info(c.info));
    if (info(c.info)) UI.infoIcon(cv, x + w - 14, y + 15);
    UI.infoTarget(cv, x + w - 64, y - 8, 64, 48, info(c.info));
    // the value large, its unit small beside it
    const vs = vs0, vy = y + 34 + vs;
    const vw = cv.text(c.value, x - 2, vy, vs, c.value === '--' ? C.dim : C.strong, { font: 'light', literal: true });
    if (c.unit) cv.text(c.unit, x + vw + 8, vy, 18, C.dim, { font: 'label', literal: true });
    let sy = vy + 30;
    if (c.frac != null) { UI.bar(cv, x, vy + 16, Math.min(w, 220), 6, c.frac, c.barColor || c.color, 'ov|' + c.info); sy = vy + 46; }
    if (c.sub) UI.fitText(cv, c.sub, x, Math.min(sy, y + h - 2), 17, color, { font: 'label', literal: true }, w);
    if (en.a < 1) cv.alpha(1);
}
function checkFace(cv, x, y, w, h, c) {
    UI.tileFace(cv, x, y, w, h);
    UI.card(cv, x, y, w, h, c.label, { info: info(c.info) });
    // laid out from the bottom up, so the verdict, the bar and the value never run into each other on a short card
    const subY = y + h - 14, barY = subY - 27, vs = Math.round(Math.min(34, h * 0.17)), vy = c.frac != null ? barY - 9 : subY - 30;
    const cx = x + w / 2, s = Math.min(56, h * 0.24, vy - vs - y - 44), iy = (y + 44 + vy - vs) / 2;
    for (let k = 4; k >= 1; k--) cv.circle(cx, iy, s * (0.3 + k * 0.12), UI.withAlpha(col(c.color), 0.05));
    const ic = UI.mix(col(c.color), '#ffffff', 0.25);
    UI.drawIcon(cv, CARD_ICON[c.cap] || 'check', cx, iy, s * 0.62, ic, ic);      // the verdict's colour, all of it
    const vw = cv.textWidth(c.value, vs, { font: 'bold', literal: true }), uw = c.unit ? cv.textWidth(c.unit, 15, { literal: true }) + 6 : 0;
    cv.text(c.value, cx - (vw + uw) / 2, vy, vs, c.value === '--' ? C.dim : C.strong, { font: 'bold', literal: true });
    if (c.unit) cv.text(c.unit, cx - (vw + uw) / 2 + vw + 6, vy, 15, C.soft, { literal: true });
    if (c.frac != null) UI.bar(cv, x + w * 0.2, barY, w * 0.6, 6, c.frac, c.barColor || c.color, 'ov|' + c.info);
    if (c.sub) UI.fitText(cv, c.sub, cx, subY, 15, col(c.color), { align: 'center', literal: true }, w - 30);
}

function overview(cv, S, V, A, t) {
    const sc = S.score;
    const ringInfo = info('score');
    // the ring left, three columns of cards filling the rest (their width from the page's, W logical px)
    // the verdict as one large faint word behind the ring, as Exhaust's flap mode (owner 2026-12-11 02:57)
    if (sc.value != null && sc.word) UI.watermark(cv, sc.word, X0 + 172, TOP + 226, 104, { align: 'center' });
    UI.ring(cv, X0 + 172, TOP + 176, 130, { value: sc.value, min: 0, max: 100, text: sc.value == null ? '--' : null, unit: 'of 100',
        color: sc.color, scale: [0, 25, 50, 75, 100], info: ringInfo });
    cv.text(sc.word, X0 + 172, TOP + 348, 22, col(sc.color), { font: 'bold', align: 'center', spacing: 1, literal: true });
    cv.text(S.checkedText || '', X0 + 172, TOP + 376, 15, C.dim, { align: 'center', literal: true });
    // the six checks open on the page, as Exhaust's values (owner 2026-12-11: the cards did not belong here): thin
    // lines between them, each its icon in the verdict's colour with a soft glow, the value large, a level bar, the verdict
    const x = X0 + 360, cw = Math.floor((X1 - x) / 3), ch = Math.floor(UI.hh() / 2);
    UI.hline(cv, x, TOP + ch, X1 - x);
    [1, 2].forEach((k) => cv.fillRect(Math.round(x + k * cw), TOP + 12, 1, UI.hh() - 24, C.hair));
    S.cards.forEach((c, i) => {
        const cx = x + (i % 3) * cw, cy = TOP + Math.floor(i / 3) * ch, to = CARD_PAGE[c.cap];
        // a tap on a check opens its page, so nobody looks for it in the menu (owner, 2026-12-01 19:01)
        checkOpen(cv, cx + (i % 3 ? 26 : 0), cy + (i >= 3 ? 18 : 0), cw - (i % 3 ? 26 : 0) - 18, ch - 18, c);
        // after the card, so its (i) is found first and still opens the info
        if (to != null && A.tab && cv.target) cv.target(cx, cy, cw, ch, () => A.tab(to), 'ovgo|' + c.cap, 18);
    });
}
/** Which page each Overview card opens (TABS index). */
const CARD_PAGE = { faults: 1, volts: 2, cbs: 3, tpms: 4, oilLevel: 5, cc: 5, memory: 12 };

/** The six Overview cards from the state; while the head unit's free memory is very low, that takes a place among them. */
function overviewCards(S) {
    const sc = {}; (S.score.checks || []).forEach((c) => { sc[c.key] = c; });
    const fl = M.listOf(S.units, 'fault').concat(M.listOf(S.units, 'perm'));
    const act = fl.filter((d) => d.status & 1).length;
    const b = S.battery || {}, bv = M.batteryVerdict(b.rest, S.values && S.values.batteryWarn);
    const svc = (S.service || [])[0];
    const ty = S.tyres || {};
    const oil = S.fluids || {};
    if (!S.caps) S.caps = M.ALL_CAPS;
    const pr = S.pressures || {};
    const low = ty.leak || ty.low;
    const cp = S.caps, has = (k) => M.has(cp, k);
    const cards = [
        { cap: 'faults', label: 'Faults', info: 'faults', color: sc.faults ? sc.faults.color : 'dim', value: S.units ? String(fl.length) : '--',
            unit: act ? 'active' : 'stored', sub: S.ready && S.ready.mil ? 'the engine light is on' : !S.units ? 'not read yet' : act ? act + ' failing now' : fl.length ? 'none active, nothing urgent' : 'all clear' },
        { cap: 'volts', label: '12 V battery', info: 'battery12', color: bv.color, value: b.rest != null ? b.rest.toFixed(1) : '--', unit: 'V resting',
            frac: b.rest != null ? M.restCharge(b.rest) / 100 : null, sub: b.rest != null ? 'about ' + M.restCharge(b.rest) + ' % charged' : bv.word.toLowerCase() },
        { cap: 'oilLevel', label: 'Engine oil', info: 'oil', color: oil.oilCl == null ? 'dim' : oil.oilCl < 20 ? 'bad' : 'ok', value: oil.oilCl == null ? '--' : oil.oilCl < 20 ? 'LOW' : 'OK',
            unit: 'level', frac: oil.oilCl == null ? null : Math.min(1, oil.oilCl / 100),
            sub: has('oilTemp') && oil.oilTemp == null && oil.noValue && oil.noValue.oil ? 'oil temperature: ' + noValueText(oil.noValue.oil, S).toLowerCase()
                : has('oilTemp') && oil.oilTemp != null ? Math.round(unitsOf(S.values).temp(oil.oilTemp)) + ' ' + unitsOf(S.values).tempU + ', ' + (oil.oilTemp >= 80 ? 'warm' : 'warming up') : 'level from the engine unit' },
        { cap: 'cbs', label: 'Service', info: 'service', color: svc ? svc.color : 'dim', value: svc ? (svc.kmLeft != null ? M.fmtThousands(unitsOf(S.values).dist(svc.kmLeft)) : String(svc.monthsLeft)) : '--',
            unit: svc ? (svc.kmLeft != null ? unitsOf(S.values).distU : 'months') : '', frac: svc ? svc.frac : null, sub: svc ? svc.name.toLowerCase() + ' is next' : 'no service list yet' },
        { cap: 'tpms', label: 'Tyres', info: 'tyres', color: ty.color || 'dim', value: low || (ty.color === 'ok' ? 'OK' : '--'),
            unit: low ? (pr[low] != null && ty.lowBy ? ty.lowByText + ' low' : 'losing air') : '',
            sub: low ? 'others fine' : ty.color === 'ok' ? 'all four hold' : 'no pressures yet' },
        { cap: 'cc', label: 'Check Control', info: 'cc', color: S.cc == null ? 'dim' : S.cc ? 'warm' : 'ok', value: S.cc == null ? '--' : String(S.cc), unit: 'messages',
            sub: S.cc == null ? 'not heard yet' : S.cc ? 'see the cluster' : 'dashboard is clear' },
    ].filter((c) => has(c.cap));
    if (S.freeMb != null && HU.memState(S.freeMb) === 'bad') {
        // the page has six places: the last check that has nothing to say gives its own up, else the last one
        if (cards.length >= 6) {
            let k = cards.length - 1;
            while (k > 0 && cards[k].color !== 'ok' && cards[k].color !== 'dim') k--;
            cards.splice(k || cards.length - 1, 1);
        }
        cards.push({ cap: 'memory', label: 'Head unit', info: 'huMemory', color: 'bad', value: String(Math.round(S.freeMb)), unit: 'MB free', sub: 'little memory left' });
    }
    return cards;
}

/* ---------- Faults ---------- */

const MEMS = [['fault', 'Fault memory'], ['info', 'Info memory'], ['perm', 'Permanent'], ['car', 'Car'], ['history', 'History'], ['ready', 'Readiness']];
/** The memories this car answers (history goes with the fault memory; Readiness only when the engine unit answers 01 01). */
const memsFor = (S) => MEMS.filter((m) => M.has(S.caps, m[0] === 'perm' ? 'perm' : m[0] === 'info' ? 'info' : m[0] === 'ready' ? 'readiness' : 'faults'));

function memTabs(cv, x, y, S, V, A) {
    const opts = memsFor(S).map((m) => [m[0], m[1] + (m[0] === 'history' || m[0] === 'ready' || m[0] === 'car' ? '' : ' (' + M.listOf(S.units, m[0]).length + ')')]);
    // segmented() is right aligned: its width is the labels' (bold 16) plus 40 each, plus 8
    const w = opts.reduce((a, o) => a + Math.ceil(cv.textWidth(o[1], 16, { font: 'bold' })) + 40, 8);
    return UI.segmented(cv, x + w, y, opts, V.mem, A.mem, 'memtabs');
}

function faults(cv, S, V, A, t) {
    if (V.mem === 'history') return faultHistory(cv, S, V, A, t);
    // by unit
    const lw = UI.pw(420);
    UI.card(cv, X0, TOP, lw, UI.hh(), 'By unit', { info: info('byUnit') });
    const rows = M.byUnit(S.units).slice(0, 6);
    rows.forEach((r, i) => {
        const yy = TOP + 50 + i * 52, sel = V.unit === r.addr;
        if (sel) UI.listBand(cv, X0 + 16, yy - 4, lw - 24, 48);
        // the name and its count on one line while both fit, else the count under the name (Russian, 2026-12-15:
        // "fault 1, notes 3" ran over the unit's name)
        const nm = UI.litText(r.name), tx = UI.litText(r.text), tw = cv.textWidth(tx, 16, { font: 'bold', literal: true });
        if (cv.textWidth(nm, 19, { literal: true }) <= Math.min(230, lw - 54 - tw)) {
            cv.text(nm, X0 + 20, yy + 26, 19, C.text, { literal: true });
            cv.text(tx, X0 + lw - 20, yy + 26, 16, col(r.color), { font: 'bold', align: 'right', literal: true });
        } else {
            UI.fitText(cv, nm, X0 + 20, yy + 17, 19, C.text, { literal: true }, lw - 40);
            cv.text(tx, X0 + lw - 20, yy + 39, 14, col(r.color), { font: 'bold', align: 'right', literal: true });
        }
        if (i < rows.length - 1) rule(cv, X0 + 20, yy + 46, lw - 40);
        if (cv.target) cv.target(X0 + 8, yy - 4, lw - 16, 48, () => A.unit(r.addr), 'unit|' + r.addr, 14);
    });
    if (!rows.length) cv.text(S.units ? 'No unit answered' : 'Scanning when the page opens', X0 + 20, TOP + 80, 17, C.dim, { literal: true });
    // the list
    const rx = X0 + lw + 14, rw = X1 - rx;
    UI.card(cv, rx, TOP, rw, UI.hh(), '', { info: info(V.mem === 'ready' ? 'readiness' : V.mem === 'car' ? 'onCar' : 'memories') });
    if (V.detail) return faultDetail(cv, S, V, A, t, rx, rw);
    memTabs(cv, rx + 20, TOP + 34, S, V, A);
    if (V.mem === 'ready') return readinessView(cv, S, V, A, t, rx, rw);
    if (V.mem === 'car') return carView(cv, S, V, A, t, rx, rw);
    // Save report and Clear faults at the card's bottom right (the memory tabs take the top row's whole width)
    const by = TOP + UI.hh() - 64;
    let bx = X1 - 20;
    const clearW = UI.dialogButton(cv, bx, by, V.mem === 'info' ? 'Clear info...' : 'Clear faults...', 'bad');
    if (cv.target) cv.target(bx - clearW, by, clearW, 48, A.askClear, 'clear', 24);
    bx -= clearW + 8;
    const saveW = UI.dialogButton(cv, bx, by, 'Save report', null);
    if (cv.target) cv.target(bx - saveW, by, saveW, 48, A.save, 'save', 24);
    let list = M.listOf(S.units, V.mem);
    if (V.unit != null) list = list.filter((d) => d.addr === V.unit);
    // a fault without its words: they can come from the internet (owner 2026-12-09 05:34), only on a tap
    if (!S.demo && A.describe && list.some((d) => !T.known(d.code, d.addr))) {
        bx -= saveW + 8;
        const dw = UI.dialogButton(cv, bx, by, 'Describe faults...', 'primary');
        if (cv.target) cv.target(bx - dw, by, dw, 48, A.describe, 'describe', 24);
    }
    // the list scrolls with a finger, as the side menu (owner 2026-12-09 05:03)
    const ly = TOP + 76, lh = by - 34 - ly, sc = UI.scroller(cv, 'faults|' + V.mem + '|' + V.unit, rx + 14, ly, rw - 22, lh, list.length * 138 - 14);
    sc.begin();
    list.forEach((d, i) => {
        const yy = ly + 4 + i * 138 - sc.off;
        if (sc.shows(yy, 124)) faultRow(cv, S, d, rx + 20, yy, rw - 48, 124, A);
    });
    sc.end();
    if (!list.length) cv.text(S.units ? (V.mem === 'fault' ? 'No faults stored' : V.mem === 'info' ? 'Nothing in the info memory' : 'No permanent emission faults')
        + (V.unit != null ? ' in ' + M.unitName(V.unit) : '') : 'Reading the fault memories...', rx + 20, TOP + 120, 19, C.dim, { literal: true });
    // above the buttons, never under them (it stood at a fixed height and ran into Save report)
    UI.fitText(cv, S.faultMsg || 'Fault memory: real faults. Info memory: notes the units keep, not faults. Permanent: emission faults only the car can clear.',
        rx + 20, by - 14, 14, S.faultMsgColor ? col(S.faultMsgColor) : C.dim, { literal: true }, rw - 40);
}

/**
 * The car from above with its units (I413, T473): a dot per unit that answered, its colour its state (D14: data
 * colours, never the accent), a label with name and count only on units with faults, spread so none overlap. A tap on a
 * dot or a label opens that unit's faults. Nothing more is read for it.
 */
function carView(cv, S, V, A, t, rx, rw) {
    const top = TOP + 80, bottom = TOP + UI.hh() - 20, k = Math.min(1.1, (bottom - top) / 305);
    const cx = rx + rw / 2, cy = (top + bottom) / 2, hw = 70 * k, hl = 152.5 * k;
    UI.carTop(cv, cx, cy, k * 0.98);
    const cm = M.carMarks(S.units), units = (S.values || {}).units;
    const at = (m) => ({ x: cx + m.s * hw * 0.78, y: cy - hl + m.f * 2 * hl });
    const open = (a) => () => { if (V.unit !== a) A.unit(a); A.mem('fault'); };
    // the labels: left of the car for units on its left, right for the right, the middle ones to the side with fewer
    const lab = cm.marks.filter((m) => m.label), sides = { l: [], r: [] };
    lab.slice().sort((a, b) => Math.abs(b.s) - Math.abs(a.s)).forEach((m) => {
        const side = m.s < -0.05 ? 'l' : m.s > 0.05 ? 'r' : sides.l.length <= sides.r.length ? 'l' : 'r';
        sides[side].push(m);
    });
    const lx = cx - hw - 70, rxl = cx + hw + 70;
    ['l', 'r'].forEach((sd) => {
        const list = sides[sd], ys = M.spreadLabels(list.map((m) => at(m).y), 30, top + 10, bottom - 10);
        list.forEach((m, i) => {
            const p = at(m), x = sd === 'l' ? lx : rxl, y = ys[i], c = col(m.color);
            cv.line(p.x, p.y, x + (sd === 'l' ? 8 : -8), y, 1.5, UI.withAlpha(c, 0.7));
            const tx = UI.litText(m.name) + '  ' + m.faults;
            const w = cv.textWidth(tx, 17, { font: 'bold', literal: true });
            cv.text(tx, x, y + 6, 17, c, { font: 'bold', align: sd === 'l' ? 'right' : 'left', literal: true });
            if (cv.target) cv.target(sd === 'l' ? x - w - 8 : x - 8, y - 18, w + 16, 34, open(m.addr), 'carlab|' + m.addr, 10);
        });
    });
    cm.marks.forEach((m) => {
        const p = at(m), c = col(m.color);
        cv.circle(p.x, p.y, m.label ? 9 : 7, '#0b0f16');
        cv.circle(p.x, p.y, m.label ? 7 : 5, c);
        if (cv.target && S.units) cv.target(p.x - 16, p.y - 16, 32, 32, open(m.addr), 'cardot|' + m.addr, 16);
    });
    // what is not on the picture: more labels than fit, units without a place
    const notes = [];
    if (cm.more) notes.push('+ ' + cm.more + ' more with faults: see the list on the left');
    if (cm.elsewhere.length) notes.push('Not drawn: ' + cm.elsewhere.map((e) => UI.litText(e.name) + ' ' + e.faults).join(', '));
    notes.forEach((n, i) => UI.fitText(cv, n, rx + 24, bottom - 26 + i * 22, 15, C.amber, { literal: true }, (rw - 2 * hw) / 2 - 90));
    // the key, bottom left: the four states
    const keyY = top + 6;
    (S.units ? [] : [['dim', 'not scanned yet']]).concat([['ok', 'no faults'], ['warm', 'stored'], ['bad', 'active']]).forEach((q, i) => {
        const y = keyY + i * 26;
        cv.circle(rx + 32, y, 6, col(q[0]));
        cv.text(q[1], rx + 46, y + 6, 15, C.dim, { literal: true });
    });
    if (!S.units) cv.text('Scanning when the page opens', rx + rw - 24, keyY + 6, 15, C.dim, { align: 'right', literal: true });
}

/** One fault in the list: code, words, unit and how often, its state as a pill, and the way into its details. */
function faultRow(cv, S, d, x, y, w, h, A) {
    const state = d.mem === 'info' ? 'info' : d.mem === 'perm' ? 'perm' : M.faultState(d.status);
    const c = state === 'active' ? 'bad' : state === 'info' ? 'info' : 'warm';
    ctlFace(cv, x, y, w, h, 'ctl');
    // its state's colour (D14) as a faint rim, in the theme's shade
    cv.strokeRoundRect(x, y, w, h, 8, 1.5, UI.withAlpha(state === 'info' ? C.blue : state === 'active' ? C.red : C.amber, 0.4));
    cv.text(d.code, x + 20, y + 30, 16, C.dim, { font: 'bold', spacing: 1, literal: true });
    UI.fitText(cv, T.faultText(d.code, M.unitName(d.addr), S.demo, d.addr), x + 20, y + 63, 22, C.text, { font: 'bold', literal: true }, w - 200);
    const seen = S.seen && S.seen[d.code];
    const how = state === 'info' ? 'kept by the unit for its makers, not a fault' : seen
        ? 'seen ' + (seen.count === 1 ? 'once' : seen.count + ' times') + ', ' + (seen.lastDays != null ? (seen.lastDays === 0 ? 'today' : seen.lastDays + ' days ago') : '') + (seen.km != null ? ', ' + M.distText(seen.km, (S.values || {}).units) : '')
        : M.statusWords(d.status, T.unitStatus(d.addr)).slice(0, 2).join(', ').toLowerCase();
    const fc = M.faultCost(d), pts = Math.round(fc.cost);
    cv.text(M.unitName(d.addr) + '   .   ' + how + '   .   ' + (state === 'info' ? 'no effect on the score' : pts ? '-' + pts + ' score' : 'no effect on the score'), x + 20, y + 93, 16, C.dim, { literal: true });
    pillRight(cv, x + w - 20, y + 14, { active: 'ACTIVE', stored: 'STORED', pending: 'PENDING', history: 'HISTORY', info: 'INFO', perm: 'PERMANENT' }[state], c, false);
    cv.text('details, freeze frame  >', x + w - 20, y + h - 14, 15, C.orange, { align: 'right', literal: true });
    if (cv.target) cv.target(x, y, w, h, () => A.detail(d), 'fault|' + d.addr + '|' + d.code + '|' + d.mem, 18);
}

/** A fault opened: what it means, its status bits, the freeze frame the unit kept and its events. */
function faultDetail(cv, S, V, A, t, rx, rw) {
    const d = V.detail, x = rx + 20;
    const bw = Math.ceil(cv.textWidth('Back to the list', 18, { font: 'bold' })) + 76;
    ctlFace(cv, x, TOP + 14, bw, 48, 'ctl');
    chev(cv, x + 26, TOP + 38, 16, 'left', C.accent);
    cv.text('Back to the list', x + 46, TOP + 45, 18, C.text, { font: 'bold', literal: true });
    if (cv.target) cv.target(x, TOP + 14, bw, 48, A.back, 'detailback', 24);
    cv.text(d.code + '   ' + M.unitName(d.addr), x, TOP + 92, 16, C.dim, { font: 'bold', spacing: 1, literal: true });
    UI.fitText(cv, T.faultText(d.code, M.unitName(d.addr), S.demo, d.addr), x, TOP + 124, 24, C.text, { font: 'bold', literal: true }, rw - 60);
    const fcd = M.faultCost(d), ptsd = Math.round(fcd.cost);
    UI.fitText(cv, (ptsd ? 'Takes ' + ptsd + ' off the score: ' : 'No effect on the score: ') + fcd.why, x, TOP + 150, 16, ptsd ? C.dim : C.green, { literal: true }, rw - 60);
    // status
    cv.text('STATUS', x, TOP + 178, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
    M.statusWords(d.status, T.unitStatus(d.addr)).slice(0, 4).forEach((s, i) => { cv.circle(x + 6, TOP + 202 + i * 28, 5, i ? C.dim : C.amber); cv.text(s, x + 20, TOP + 208 + i * 28, 17, C.text, { literal: true }); });
    // freeze frame
    const fx = x + 270;
    cv.text('FREEZE FRAME (WHEN IT WAS STORED)', fx, TOP + 178, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
    const snap = (S.snapshots || {})[d.code] || (V.context && V.context.rows ? V.context : null);
    if (V.context && V.context.reading) cv.text('Reading from ' + M.unitName(d.addr) + '...', fx, TOP + 208, 17, C.dim, { literal: true });
    else if (snap && snap.wide && snap.rows.length) {
        // every record the unit kept, one per line (I414): four lines fit, the rest counted on the last; records on one
        // identifier (T474) keep two lines and are drawn as a line under them
        const tr = snap.trend, fit = tr ? 2 : 4;
        const ww = X1 - 24 - fx, rows = snap.rows.length > fit ? snap.rows.slice(0, fit - 1).concat([['and ' + (snap.rows.length - fit + 1) + ' more records', '']]) : snap.rows;
        rows.forEach((r, i) => {
            const cy = TOP + 210 + i * 34, vw = r[1] ? Math.ceil(cv.textWidth(r[1], 17, { font: 'bold' })) : 0;
            UI.fitText(cv, r[0], fx, cy, 16, C.dim, { literal: true }, Math.max(80, ww - vw - 16));
            if (r[1]) cv.text(r[1], fx + ww, cy, 17, C.text, { font: 'bold', align: 'right', literal: true });
        });
        if (tr) {
            const nw = Math.ceil(Math.max(cv.textWidth(String(tr.hi), 14), cv.textWidth(String(tr.lo), 14))) + 12, top = TOP + 284, h = 52;
            UI.fitText(cv, tr.label, fx, TOP + 272, 14, C.dim, { literal: true }, ww);
            cv.text(String(tr.hi), fx + ww, top + 12, 14, C.dim, { align: 'right', literal: true });
            cv.text(String(tr.lo), fx + ww, top + h, 14, C.dim, { align: 'right', literal: true });
            UI.spark(cv, fx, top, ww - nw, h, tr.values, 'info', { minSpan: 1 });
        }
    } else if (snap && snap.rows && snap.rows.length) {
        snap.rows.slice(0, 8).forEach((r, i) => {
            const cw = (X1 - 24 - fx) / 2, cx = fx + (i % 2) * cw, cy = TOP + 210 + Math.floor(i / 2) * 34;
            const vw = Math.ceil(cv.textWidth(r[1], 17, { font: 'bold' }));
            UI.fitText(cv, r[0], cx, cy, 16, C.dim, { literal: true }, Math.max(80, cw - (i % 2 ? 0 : 24) - vw - 12));
            cv.text(r[1], cx + cw - (i % 2 ? 0 : 24), cy, 17, C.text, { font: 'bold', align: 'right', literal: true });
        });
    } else cv.text(d.mem === 'perm' ? 'Permanent faults carry no freeze frame here.' : V.context && V.context.failed ? 'Not read: no answer. Open it again to retry.' : 'The unit kept no freeze frame for it.', fx, TOP + 208, 17, C.dim, { literal: true });
    // events
    const f = S.log && S.log.faults && S.log.faults[M.fkey(d.addr, d)];
    const evs = f ? f.events.slice(-3) : [];
    cv.text(evs.length ? evs.map((e) => M.EVENT_WORDS[e.kind] + ' ' + M.dayMonth(e.t) + (e.km != null ? ' (' + M.distText(e.km, (S.values || {}).units) + ')' : '')).join('   .   ') : 'First seen at this scan',
        x, TOP + 372, 15, C.dim, { literal: true });
}

/** Faults, History tab: one row per fault with bars between its events over 8 weeks, the selected fault's timeline. */
function faultHistory(cv, S, V, A, t) {
    const lw = UI.pw(1100), now = S.at;
    UI.card(cv, X0, TOP, lw, UI.hh(), '', { info: info('timeline') });
    memTabs(cv, X0 + 20, TOP + 34, S, V, A);
    const rows = M.historyRows(S.log, 4);
    const px = X0 + UI.pw(300), pw = lw - 330, span = 8 * M.WEEK;
    const xAt = (tt) => px + pw * Math.max(0, Math.min(1, 1 - (now - tt) / span));
    for (let w = 0; w <= 8; w++) {
        const gx = px + pw * w / 8;
        cv.fillRect(Math.round(gx), TOP + 74, 1, 280, C.hair);
        cv.text(w === 8 ? 'now' : w === 0 ? '-8 w' : w === 7 ? '-1 w' : String(w - 8), gx, TOP + 370, 13, C.dim, { align: 'center', literal: true });
    }
    const KC = { first: C.red, again: C.amber, gone: C.green, cleared: C.blue };
    const sel = Math.min(V.histSel || 0, Math.max(0, rows.length - 1));
    rows.forEach((f, i) => {
        const yy = TOP + 76 + i * 64;
        if (i === sel) UI.listBand(cv, X0 + 20, yy - 4, lw - 32, 54);
        cv.text(f.code, X0 + 28, yy + 18, 15, C.dim, { font: 'bold', spacing: 1, literal: true });
        UI.fitText(cv, T.faultShort(f.code, S.demo, f.addr), X0 + 28, yy + 40, 17, C.text, { literal: true }, 230);
        const by = yy + 24;
        // bars: amber while it is there, green from gone or cleared to the next event (or to now, when it is still gone)
        f.events.forEach((e, k) => {
            const nx = k + 1 < f.events.length ? f.events[k + 1].t : now;
            const there = e.kind === 'first' || e.kind === 'again';
            if (there || k + 1 < f.events.length) {
                const x1 = xAt(e.t), x2 = xAt(nx);
                if (x2 - x1 > 2) cv.roundRect(x1, by - 7, x2 - x1, 14, 7, there ? C.amber : C.green);
            }
        });
        f.events.forEach((e, k) => {
            const ex = xAt(e.t), mid = k > 0 && e.kind === 'again';
            cv.circle(ex, by, 8, C.bgBottom);
            cv.circle(ex, by, 6, mid ? C.amber : KC[e.kind]);
            if (mid) cv.circle(ex, by, 3, C.bgBottom);
        });
        if (cv.target) cv.target(X0 + 12, yy - 4, lw - 24, 54, () => A.histSel(i), 'hist|' + i, 14);
    });
    if (!rows.length) cv.text('No fault history yet: every scan from now on is kept.', X0 + 28, TOP + 120, 18, C.dim, { literal: true });
    [['first seen', C.red], ['seen again', C.amber], ['gone by itself', C.green], ['cleared', C.blue]].forEach((l, i) => {
        cv.circle(px + 8 + i * 190, TOP + 386, 6, l[1]);
        cv.text(l[0], px + 20 + i * 190, TOP + 391, 14, C.dim, { literal: true });
    });
    // the selected one's timeline
    const rx = X0 + lw + 14, rw = X1 - rx, f = rows[sel];
    UI.card(cv, rx, TOP, rw, UI.hh(), f ? f.code + ' timeline' : 'Timeline', { info: info('timeline') });
    if (f) {
        const evs = f.events.slice(-4);
        evs.forEach((e, i) => {
            const yy = TOP + 62 + i * 70, c = KC[e.kind];
            cv.circle(rx + 26, yy + 8, 6, c);
            if (i < evs.length - 1 || f.present) cv.line(rx + 26, yy + 22, rx + 26, yy + 60, 2, C.hair);
            cv.text(M.dayMonth(e.t) + (e.km != null ? ', ' + M.distText(e.km, (S.values || {}).units) : ''), rx + 48, yy + 13, 15, C.dim, { literal: true });
            const nth = f.events.slice(0, f.events.indexOf(e) + 1).filter((q) => q.kind === 'first' || q.kind === 'again').length;
            cv.text(M.EVENT_WORDS[e.kind] + (e.kind === 'again' && nth > 2 ? ', ' + nth + (nth === 3 ? 'rd' : 'th') + ' time' : ''), rx + 48, yy + 40, 19, C.text, { literal: true });
        });
        cv.text('Every scan is kept, so a fault that comes', rx + 20, TOP + 362, 14, C.dim, { literal: true });
        cv.text('and goes still shows when and how often.', rx + 20, TOP + 382, 14, C.dim, { literal: true });
    }
}

/** Faults, Readiness tab (I22): the engine light and each emission monitor the car has, ready or not, read only. */
function readinessView(cv, S, V, A, t, rx, rw) {
    const r = S.ready;
    if (!r) { cv.text('Reading the readiness from the engine unit...', rx + 20, TOP + 120, 19, C.dim, { literal: true }); return; }
    // left: the summary and the engine light
    const sx = rx + 20, sw = 300;
    cv.text('READY SINCE THE LAST CLEAR', sx, TOP + 96, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
    const big = cv.text(String(r.ready), sx, TOP + 152, 52, C.text, { font: 'num', literal: true });
    cv.text('of ' + r.total, sx + big + 12, TOP + 150, 20, C.dim, { literal: true });
    cv.text(r.word, sx, TOP + 186, 20, col(r.color), { font: 'bold', spacing: 1, literal: true });
    UI.bar(cv, sx, TOP + 200, sw - 40, 10, r.total ? r.ready / r.total : 0, r.color, 'ready|bar');
    // the engine light: an engine glyph, lit amber when on
    const ly = TOP + 252, lc = r.mil ? C.amber : C.dead;
    cv.strokeRoundRect(sx, ly - 18, 46, 30, 8, 3, lc);
    cv.line(sx + 46, ly - 3, sx + 54, ly - 3, 3, lc);
    cv.line(sx + 12, ly - 18, sx + 12, ly - 26, 3, lc);
    cv.line(sx + 6, ly - 26, sx + 22, ly - 26, 3, lc);
    cv.text('Engine light ' + (r.mil ? 'ON' : 'off'), sx + 70, ly + 4, 19, r.mil ? C.amber : C.text, { font: 'bold', literal: true });
    cv.text(r.dtcCount ? r.dtcCount + (r.dtcCount === 1 ? ' emission fault' : ' emission faults') + ' stored' : 'no emission fault stored', sx + 70, ly + 30, 15, C.dim, { literal: true });
    UI.wrap(cv, r.text, 15, sw - 20).forEach((ln, i) => cv.text(ln, sx, TOP + 312 + i * 21, 15, C.dim, { literal: true }));
    // right: the monitors in two columns
    const mx = rx + sw + 20, mw = rx + rw - 56 - mx, colW = Math.floor((mw - 20) / 2);
    const rows = r.rows, per = Math.ceil(rows.length / 2), rh = Math.min(66, Math.floor((UI.hh() - 160) / Math.max(1, per)));
    cv.text('MONITOR', mx, TOP + 96, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
    rows.forEach((m, i) => {
        const cx = mx + (i < per ? 0 : colW + 20), yy = TOP + 110 + (i % per) * rh;
        const c = m.complete ? 'ok' : 'warm';
        ctlFace(cv, cx, yy, colW, rh - 8, 'field');
        cv.circle(cx + 20, yy + (rh - 8) / 2, 7, col(c));
        UI.fitText(cv, m.name, cx + 38, yy + (rh - 8) / 2 - 3, 18, C.text, { font: 'bold', literal: true }, colW - 46);
        // ready or not and this drive in one line under the name: no mark beside it that takes the name's room
        const say = !r.drive ? '' : m.continuous ? ', checked all the time' : { done: ', done this drive', running: ', running this drive', off: ', not run this drive' }[m.drive];
        UI.fitText(cv, (m.complete ? 'ready' : 'not ready') + say, cx + 38, yy + (rh - 8) / 2 + 19, 14, m.complete ? C.green : C.amber, { literal: true }, colW - 46);
    });
    cv.text('Read only, from the engine unit (OBD, SAE J1979). A clear of the engine unit sets these back to not ready.', rx + 20, TOP + UI.hh() - 18, 14, C.dim, { literal: true });
}

/**
 * The Clear faults dialog (D19, I22): every unit with a fault in its fault memory with a tick, the engine unit unticked
 * until the user ticks it, and the readiness warning only while it is ticked.
 * units: [{ addr, dtcs }] with faults; ticked: addresses; h: { tick(addr), all(), cancel(), run() }.
 */
function clearDialog(units, ticked, h, mem) {
    const info = mem === 'info', m = info ? 'info' : 'fault', one = info ? ' note' : ' fault', many = info ? ' notes' : ' faults';
    const n = units.filter((u) => ticked.indexOf(u.addr) >= 0)
        .reduce((a, u) => a + u.dtcs.filter((d) => d.mem === m).length, 0);
    const k = ticked.length, warning = info ? null : M.clearWarning(ticked);
    const d = { label: info ? 'Clear info memory' : 'Clear fault memory', labelColor: 'bad', w: 1240, h: 480, ticked: ticked, warning: warning,
        title: k ? 'Clear ' + n + (n === 1 ? one : many) + ' in ' + k + (k === 1 ? ' unit?' : ' units?') : 'Tick the units to clear',
        buttons: [{ label: 'Cancel', run: h.cancel }, k ? { label: 'Yes, clear', kind: 'bad', run: h.run } : { label: 'Yes, clear', kind: null, run: null }] };
    d.body = (cv, x, y, w, hh) => {
        // left: the units
        const lw = UI.pw(470);
        cv.text(info ? 'UNITS WITH NOTES' : 'UNITS WITH FAULTS', x, y + 14, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
        const aw = Math.ceil(cv.textWidth('All but the engine', 15, { font: 'bold' })) + 30;
        ctlFace(cv, x + lw - aw, y - 6, aw, 30, 'ctl');
        cv.text('All but the engine', x + lw - aw / 2, y + 14, 15, C.accent, { font: 'bold', align: 'center', literal: true });
        if (cv.target) cv.target(x + lw - aw, y - 6, aw, 30, h.all, 'clearall', 15);
        // every unit, in a list a finger scrolls (an info memory is kept by many units)
        const sc = UI.scroller(cv, 'clearunits|' + m, x - 4, y + 30, lw + 8, hh - 64, units.length * 46);
        sc.begin();
        units.forEach((u, i) => {
            const yy = y + 34 + i * 46 - sc.off, on = ticked.indexOf(u.addr) >= 0, eng = M.isEngine(u.addr);
            if (!sc.shows(yy, 40)) return;
            ctlFace(cv, x, yy, lw, 40, 'ctl');
            checkBox(cv, x + 10, yy + 7, on);
            const nf = u.dtcs.filter((q) => q.mem === m).length;
            cv.text(M.unitName(u.addr), x + 48, yy + 27, 18, on ? C.text : C.dim, { font: on ? 'bold' : 'label', literal: true });
            cv.text(eng && !on ? 'needs its own tick' : nf + (nf === 1 ? one : many), x + lw - 14, yy + 26, 15, eng ? C.amber : C.dim, { align: 'right', literal: true });
            if (cv.target) cv.target(x, yy, lw, 40, () => h.tick(u.addr), 'tick|' + u.addr, 14);
        });
        sc.end();
        // kept under the unit list: it ran on under the engine warning box (UI pass 2026-12-10); the last line on the foot
        const safe = UI.wrap(cv, 'Only with the engine off and the ignition on. Never while driving.', 15, lw);
        safe.forEach((ln, i) => cv.text(ln, x, y + hh - 4 - (safe.length - 1 - i) * 19, 15, C.amber, { literal: true }));
        // right: what happens, and the engine warning while the engine unit is ticked
        const rx = x + lw + 36, rw = w - lw - 36;
        UI.wrap(cv, info ? 'Health saves the full report first (Share keeps it). Only the info memory of the ticked units is cleared: notes the units keep for their makers, not faults. Many come back after a few drives; that is normal. A unit that has no way to clear it says so.'
            : 'Health saves the full report first (Share keeps it). Only the fault memory of the ticked units is cleared; a fault that is still there comes back at once.', 16, rw)
            .forEach((ln, i) => cv.text(ln, rx, y + 14 + i * 24, 16, C.soft, { literal: true }));
        const by = y + 92, bh = hh - 92;
        if (warning) {
            cv.roundRect(rx, by, rw, bh, 16, [255, 186, 70, 22]);
            cv.strokeRoundRect(rx, by, rw, bh, 16, 1.5, [255, 186, 70, 120]);
            cv.text('ENGINE UNIT TICKED: READINESS GOES BACK TO NOT READY', rx + 18, by + 28, 14, C.amber, { font: 'bold', spacing: 1, literal: true });
            UI.wrap(cv, warning, 15, rw - 36).forEach((ln, i) => cv.text(ln, rx + 18, by + 54 + i * 21, 15, C.text, { literal: true }));
        } else if (!info && units.some((u) => M.isEngine(u.addr))) {
            UI.wrap(cv, 'The engine unit is not ticked: its faults, freeze frames and the emission readiness stay as they are.', 15, rw)
                .forEach((ln, i) => cv.text(ln, rx, by + 24 + i * 21, 15, C.dim, { literal: true }));
        }
    };
    return d;
}

/** The words after a clear: what came back, what was refused, and (engine unit cleared) that the readiness was reset. */
function clearedText(back, failed, engine) {
    let t = back.length ? 'Back at once: ' + back.map(M.unitName).join(', ') + '. ' + (back.length === 1 ? 'Its' : 'Their') + ' cause is still there: have it looked at.' : 'Nothing came back.';
    if (failed && failed.length) t += '\n\nNot cleared: ' + failed.map((f) => M.unitName(f.addr) + ' (' + f.why + ')').join(', ') + '.';
    if (engine) t += '\n\nThe engine unit was cleared, so its emission readiness is reset: the monitors show not ready until a drive cycle has run them again. Faults, Readiness shows each one, and History notes when they are ready again.';
    return t;
}

/* ---------- Battery ---------- */

function battery(cv, S, V, A, t) {
    const b = S.battery || {}, warn = (S.values && S.values.batteryWarn) || 12.4, cp = S.caps;
    const volts = M.has(cp, 'volts'), soc = M.has(cp, 'soc');
    const nights = (b.nights || []).map((p) => p[1]), starts = (b.starts || []).map((p) => p[1]);
    const bv = M.batteryVerdict(b.rest, warn), sv = M.startVerdict(b.startMin);
    // the cards this car has, side by side over the width
    const cards = [];
    // no resting voltage yet: the engine-off voltage now, said as such (owner 2026-12-10: it showed only --)
    const offV = b.rest == null && b.offNow != null ? CHGV.verdict(b.offNow, false) : null;
    if (volts) cards.push((x, w) => UI.stat(cv, x, TOP, w, ch, { label: 'Resting voltage', value: b.rest != null ? b.rest : b.offNow, decimals: 2, unit: 'V',
        sub: b.rest != null ? 'after the night, ' + bv.word.toLowerCase() : offV ? 'now, engine off: ' + offV.word.toLowerCase() : 'not yet: open Health before you start, after 3 h parked',
        color: offV ? offV.color : bv.color, history: nights, slots: 14, minSpan: 2, spanLabel: '-14 d', nowLabel: 'today', info: info('rest') }));
    if (volts && b.startMin != null) cards.push((x, w) => UI.stat(cv, x, TOP, w, ch, { label: 'Lowest at start', value: b.startMin, decimals: 1, unit: 'V', sub: sv.text, color: sv.color,
        history: starts, slots: 14, minSpan: 2, spanLabel: '-14 d', nowLabel: 'today', info: info('start') }));
    if (soc) cards.push((x, w) => UI.stat(cv, x, TOP, w, ch, { label: 'Charge (car)', value: b.soc, decimals: 0, unit: '%', sub: 'what the car reports', color: b.soc == null ? 'dim' : b.soc >= 70 ? 'ok' : 'warm',
        history: b.socHist, slots: 12, minSpan: 4, spanLabel: '-12 h', nowLabel: 'now', info: info('charge') }));
    if (volts) cards.push((x, w) => {
        UI.card(cv, x, TOP, w, ch, 'Verdict', { info: info('verdict') });
        cv.text(bv.word, x + 20, TOP + 84, 36, col(bv.color), { font: 'bold', literal: true });
        UI.wrap(cv, bv.text, 16, w - 40).forEach((ln, i) => cv.text(ln, x + 20, TOP + 116 + i * 24, 16, C.dim, { literal: true }));
    });
    const gap = 14, cw = Math.floor((X1 - X0 - gap * (cards.length - 1)) / Math.max(1, cards.length));
    const ch = volts ? Math.round(UI.hh() * 0.46) : UI.hh();
    cards.forEach((f, i) => f(X0 + i * (cw + gap), i === cards.length - 1 ? X1 - X0 - i * (cw + gap) : cw));
    if (!volts) return;
    const n = Math.max(2, nights.length);
    UI.chart(cv, X0, TOP + ch + 14, X1 - X0, UI.hh() - ch - 14, [
        { name: 'resting voltage', color: 'ok', values: nights.length ? nights : [null, null] },
        { name: warn.toFixed(1) + ' V: charge it', color: 'warm', values: new Array(n).fill(warn) },
    ], { label: 'Resting voltage, last 14 nights', info: info('nights'), min: 12.0, max: 12.8, yTicks: 4, yUnit: 'V', legend: 'right', fill: false,
        xLabels: ['-14 d', '-12', '-10', '-8', '-6', '-4', '-2', 'today'] });
}

/* ---------- Charging (owner 2026-12-10) ---------- */
/*
 * How the battery is charged: the voltage on a ring with what it says, the battery's current, the alternator's, the
 * battery's temperature and charge (only what the car answered), the averages standing and driving per mode, and the
 * tips with the problems first (charging.js).
 */
const MODE_WORD = { comfort: 'Comfort', sport: 'Sport', eco: 'Eco Pro' };
function chargingPage(cv, S, V, A, t) {
    const c = S.charging || {}, n = c.now, cp = c.caps || {}, gap = 14, hh = UI.hh();
    const U = unitsOf(S.values);
    const v = n ? n.volts : null, vd = CHGV.verdict(v, n ? n.running : false);
    // the ring: the voltage now
    const w1 = 330;
    UI.card(cv, X0, TOP, w1, hh, n && n.running ? 'Charging now' : 'Battery now', { info: info('charging') });
    UI.ring(cv, X0 + w1 / 2, TOP + 178, 112, { value: v, min: 11.5, max: 15.5, decimals: 2, unit: 'V', color: vd.color === 'bad' ? 'warm' : vd.color, scale: [12, 13, 14, 15], target: 13.6 });
    cv.text(vd.word, X0 + w1 / 2, TOP + 330, 24, col(vd.color), { font: 'bold', align: 'center', literal: true });
    UI.wrap(cv, n ? vd.text : 'Waiting for the engine unit.', 14, w1 - 40).slice(0, 2).forEach((ln, i) => cv.text(ln, X0 + w1 / 2, TOP + 354 + i * 19, 14, C.dim, { align: 'center', literal: true }));
    // the values beside it, only those the car gave
    const tiles = [];
    if (cp.current) tiles.push(['Battery current', n && n.current != null ? (n.batt != null ? Math.abs(n.batt).toFixed(1) : Math.abs(n.current).toFixed(1)) : '--', 'A',
        n && n.batt != null ? (n.batt > 0.5 ? 'into the battery' : n.batt < -0.5 ? 'out of the battery' : 'about nothing') : 'direction: learning', n && n.batt != null && n.batt < -0.5 && n.running ? C.amber : C.text, 'chgcurrent']);
    if (cp.alt) tiles.push(['Alternator', n && n.alt != null ? n.alt.toFixed(0) : '--', 'A', n && n.running ? 'for the car and the battery' : 'engine off', C.text, 'chgalt']);
    if (cp.temp) tiles.push(['Battery temperature', n && n.temp != null ? String(Math.round(U.temp(n.temp))) : '--', U.tempU, n && n.temp != null && n.temp >= 55 ? 'hot' : n && n.temp != null && n.temp <= 0 ? 'cold' : 'normal', n && n.temp != null && (n.temp >= 55 || n.temp <= 0) ? C.amber : C.text, 'charge']);
    if (c.soc != null) tiles.push(['Charge (car)', String(Math.round(c.soc)), '%', c.soc >= 70 ? 'normal: kept below full' : 'low: it charges all the time', c.soc >= 70 ? C.text : C.amber, 'charge']);
    const x2 = X0 + w1 + gap, w2 = tiles.length ? 290 : 0, th = tiles.length ? Math.floor((hh - gap * (tiles.length - 1)) / tiles.length) : 0;
    tiles.forEach((tl, i) => {
        const y = TOP + i * (th + gap);
        UI.card(cv, x2, y, w2, th, tl[0], { info: info(tl[5]) });
        const vw = cv.text(tl[1], x2 + 20, y + th - 22, Math.min(40, th - 44), tl[4], { font: 'num', literal: true });
        cv.text(tl[2], x2 + 28 + vw, y + th - 24, 16, C.dim, { literal: true });
        UI.fitText(cv, tl[3], x2 + w2 - 20, y + th - 24, 14, C.dim, { align: 'right', literal: true }, w2 - 60 - vw);
    });
    // standing and driving, per mode
    const x3 = x2 + (w2 ? w2 + gap : 0), w3 = X1 - x3, h3 = 176;
    UI.card(cv, x3, TOP, w3, h3, 'Standing and driving', { info: info('chgtable') });
    const tb = c.table || { idle: {}, drive: {} }, cols = ['comfort', 'sport', 'eco'], cw = Math.floor((w3 - 150) / 3);
    cols.forEach((m, i) => cv.text(MODE_WORD[m] + (c.mode === m ? '  now' : ''), x3 + 150 + i * cw, TOP + 66, 14, c.mode === m ? C.text : C.dim, { font: 'bold', literal: true }));
    [['idle', 'Standing'], ['drive', 'Driving']].forEach((r, j) => {
        const y = TOP + 104 + j * 46;
        cv.text(r[1], x3 + 20, y, 17, C.text, { font: 'bold', literal: true });
        cols.forEach((m, i) => {
            const x = tb[r[0]][m];
            if (!x) { cv.text('--', x3 + 150 + i * cw, y, 17, C.dim, { literal: true }); return; }
            const vc = x.v > CHGV.HIGH || x.v < CHGV.HOLD ? C.amber : C.green;
            const vw = cv.text(x.v.toFixed(1) + ' V', x3 + 150 + i * cw, y, 17, vc, { font: 'bold', literal: true });
            if (x.a != null) cv.text((x.a >= 0 ? '+' : '') + x.a.toFixed(0) + ' A', x3 + 160 + i * cw + vw, y, 14, C.dim, { literal: true });
        });
        if (j === 0) rule(cv, x3 + 20, y + 20, w3 - 40);
    });
    // what it says
    const y4 = TOP + h3 + gap, h4 = hh - h3 - gap;
    UI.card(cv, x3, y4, w3, h4, 'What it says', { info: info('chgtips') });
    let yy = y4 + 62;
    (c.tips || []).forEach((tp) => {
        const lines = UI.wrap(cv, tp.text, 14, w3 - 70);
        if (yy + (lines.length - 1) * 18 > y4 + h4 - 12) return;
        const k = tp.state === 'bad' ? C.red : tp.state === 'watch' ? C.amber : tp.state === 'ok' ? C.green : C.blue;
        cv.circle(x3 + 28, yy - 5, 5, k);
        lines.forEach((ln, i) => cv.text(ln, x3 + 44, yy + i * 18, 14, tp.state === 'tip' ? C.soft : C.text, { literal: true }));
        yy += lines.length * 18 + 10;
    });
}

/* ---------- Head unit: the processor, the memory and who uses them (headunit.js) ---------- */

function headUnit(cv, S) {
    const d = S.headunit, gap = 14, hh = UI.hh(), w1 = 330, cpu = d ? d.cpu : null, up = d ? d.up : null;
    UI.card(cv, X0, TOP, w1, hh, 'Processor now', { info: info('huCpu') });
    UI.ring(cv, X0 + w1 / 2, TOP + 156, 80, { value: cpu, min: 0, max: 100, decimals: 0, unit: '%', color: HU.cpuState(cpu), scale: [0, 20, 40, 60, 80, 100] });
    cv.text(HU.cpuWord(cpu), X0 + w1 / 2, TOP + 278, 24, col(HU.cpuState(cpu)), { font: 'bold', align: 'center', literal: true });
    if (d) UI.fitText(cv, 'Load ' + d.load.map((x) => x.toFixed(1)).join('  ') + ' on ' + d.cores + ' cores', X0 + w1 / 2, TOP + 300, 14, C.dim, { align: 'center', literal: true }, w1 - 40);
    // each core on its own (a short bar each), then the whole processor over the last 3 minutes
    const pcs = d && d.perCore ? d.perCore.slice(0, 16) : [], cx = X0 + 20, cw = w1 - 40;
    if (pcs.length) {
        const g = 4, bw = Math.max(4, (cw - g * (pcs.length - 1)) / pcs.length);
        pcs.forEach((p, i) => {
            const bx = cx + i * (bw + g), y0 = TOP + 310, bh = 22;
            cv.roundRect(bx, y0, bw, bh, 2, C.track);
            if (p != null && p > 0) { const fh = Math.max(2, bh * p / 100); cv.roundRect(bx, y0 + bh - fh, bw, fh, 2, col(HU.cpuState(p))); }
        });
    }
    const hist = d && d.history ? d.history.map((x) => x.cpu) : [];
    UI.spark(cv, cx, TOP + 340, cw, 18, hist, 'info', { minSpan: 20 });
    if (d) {
        const facts = [d.temp != null ? Math.round(d.temp) + ' °C' : null, d.gpuMhz != null ? 'graphics ' + d.gpuMhz + ' MHz' : null,
            hist.filter((x) => x != null).length >= 2 ? 'line: last 3 min' : null].filter(Boolean);
        if (facts.length) UI.fitText(cv, facts.join('   '), X0 + w1 / 2, TOP + 380, 14, d.temp != null && d.temp >= HU.HOT_C ? C.amber : C.dim, { align: 'center', literal: true }, w1 - 40);
    }
    const fr = d ? HU.size(d.free) : ['--', ''], own = d ? HU.size(d.ours.mb) : ['--', ''];
    const memSub = d ? 'of ' + HU.size(d.total).join(' ') + (d.swap != null ? ', swap ' + HU.size(d.swap).join(' ') + ' used' : '') : '';
    const tiles = [
        ['Free memory', fr[0], fr[1], memSub, d ? HU.memState(d.free) : 'dim', 'huMemory'],
        ['Paget96 apps', own[0], own[1], d ? d.ours.n + ' running' : '', 'ok', 'huOurs'],
        ['Running for', up == null ? '--' : up < 10 ? up.toFixed(1) : String(Math.round(up)), up == null ? '' : 'h', 'since the head unit started', 'ok', 'huUp']];
    const x2 = X0 + w1 + gap, w2 = 290, th = Math.floor((hh - gap * 2) / 3);
    tiles.forEach((tl, i) => {
        const y = TOP + i * (th + gap), vc = tl[4] === 'bad' || tl[4] === 'warm' ? col(tl[4]) : C.text;
        UI.card(cv, x2, y, w2, th, tl[0], { info: info(tl[5]) });
        const vw = cv.text(tl[1], x2 + 20, y + th - 22, Math.min(40, th - 44), vc, { font: 'num', literal: true });
        const uw = tl[2] ? cv.text(tl[2], x2 + 28 + vw, y + th - 24, 16, C.dim, { literal: true }) : 0;
        if (!tl[3]) return;
        const lines = UI.wrap(cv, tl[3], 14, w2 - 62 - vw - uw).slice(0, 2);
        lines.forEach((ln, k) => cv.text(ln, x2 + w2 - 20, y + th - 24 - (lines.length - 1 - k) * 18, 14, C.dim, { align: 'right', literal: true }));
    });
    // who uses it: the largest first, ours in orange
    const x3 = x2 + w2 + gap, w3 = X1 - x3, h4 = Math.min(176, Math.round(hh * 0.44)), h3 = hh - h4 - gap;
    UI.card(cv, x3, TOP, w3, h3, 'Apps by memory', { info: info('huApps') });
    const list = d ? d.apps : [], rows = Math.max(1, Math.floor((h3 - 84) / 26)), top = list.length ? list[0].mb : 1;
    const mx = x3 + w3 - 104, bx = x3 + 220, bw = mx - 76 - bx;
    cv.text('MB', mx, TOP + 62, 13, C.dim, { align: 'right', literal: true });
    cv.text('CPU', x3 + w3 - 20, TOP + 62, 13, C.dim, { align: 'right', literal: true });
    list.slice(0, rows).forEach((a, i) => {
        const y = TOP + 88 + i * 26;
        // a program that is not ours with the user it runs as (the system's own names say little alone)
        const nm = !a.ours && a.user && a.user !== 'root' && a.user !== a.name ? a.name + ' (' + a.user + ')' : a.name;
        UI.fitText(cv, nm, x3 + 20, y, 16, a.ours ? C.text : C.soft, a.ours ? { font: 'bold', literal: true } : { literal: true }, 186);
        UI.bar(cv, bx, y - 9, bw, 6, Math.max(0.01, a.mb / top), a.ours ? 'accent' : 'info', 'hu|' + i);
        cv.text(String(Math.round(a.mb)), mx, y, 16, C.text, { align: 'right', literal: true });
        cv.text(a.cpu === null ? '--' : Math.round(a.cpu) + ' %', x3 + w3 - 20, y, 16, a.cpu !== null && a.cpu >= HU.HOT ? C.amber : C.soft, { align: 'right', literal: true });
    });
    if (!list.length) cv.text(S.headunitNone ? 'This head unit does not let an app read this.' : 'Reading...', x3 + 20, TOP + 92, 16, C.dim, { literal: true });
    const y4 = TOP + h3 + gap;
    UI.card(cv, x3, y4, w3, h4, 'What it says', { info: info('huSays') });
    let yy = y4 + 60;
    HU.says(d).forEach((tp) => {
        const lines = UI.wrap(cv, tp.text, 14, w3 - 70);
        if (yy + (lines.length - 1) * 18 > y4 + h4 - 10) return;
        cv.circle(x3 + 28, yy - 5, 5, tp.state === 'bad' ? C.red : tp.state === 'watch' ? C.amber : tp.state === 'ok' ? C.green : C.blue);
        lines.forEach((ln, i) => cv.text(ln, x3 + 44, yy + i * 18, 14, tp.state === 'tip' ? C.soft : C.text, { literal: true }));
        yy += lines.length * 18 + 8;
    });
}

/* ---------- Self check (T497): twelve rows to photograph instead of SSH, on a tap ---------- */

const CHECK_COL = { ok: 'ok', warm: 'warm', bad: 'bad', not: 'dim' };
const CHECK_WORD = { ok: 'OK', warm: 'CHECK', bad: 'FAILED', not: 'NOT CHECKED' };
function selfCheckPage(cv, S, V, A) {
    const c = S.check || {}, hh = UI.hh(), rows = c.rows || [];
    UI.card(cv, X0, TOP, X1 - X0, hh, 'Self check', { info: info('selfcheck') });
    // the button, top right: Check, or Checking while it runs
    const label = c.running ? 'Checking...' : c.rows ? 'Check again' : 'Check', bw = Math.ceil(cv.textWidth(label, 18, { font: 'bold' })) + 48;
    const bx = X1 - 20 - bw, by = TOP + 14;
    ctlFace(cv, bx, by, bw, 44, 'ctl');
    cv.text(label, bx + bw / 2, by + 29, 18, c.running ? C.dim : C.accent, { font: 'bold', align: 'center', literal: true });
    if (cv.target && !c.running) cv.target(bx, by, bw, 44, A.selfCheck, 'selfcheck', 24);
    const sub = c.at ? 'Checked ' + M.dateText(c.at) + ', ' + UI.T.hhmm(c.at) + '. Take a photo of this page for support.'
        : 'Twelve checks of the head unit, the car link and the internet, in about 8 s. The internet ones ask only our own pages, nothing about the car.';
    UI.fitText(cv, sub, X0 + 20, TOP + 74, 15, C.dim, { literal: true }, X1 - X0 - 60 - bw);
    if (!rows.length) {
        cv.text(c.running ? 'Checking...' : 'Tap Check to run it.', X0 + 20, TOP + 130, 18, C.dim, { literal: true });
        return;
    }
    // two columns of six; a row: its state's dot, its name, its word, and what was found under it
    const half = Math.ceil(rows.length / 2), cw = Math.floor((X1 - X0 - 60) / 2), step = Math.max(44, Math.floor((hh - 112) / half));
    rows.forEach((r, i) => {
        const x = X0 + 20 + (i < half ? 0 : cw + 20), y = TOP + 116 + (i % half) * step, k = col(CHECK_COL[r.state] || 'dim');
        cv.circle(x + 6, y - 6, 6, k);
        cv.text(r.name, x + 22, y, 17, C.text, { font: 'bold', literal: true });
        cv.text(CHECK_WORD[r.state] || '', x + cw - 4, y, 13, k, { font: 'bold', spacing: 1, align: 'right', literal: true });
        UI.fitText(cv, r.text, x + 22, y + 21, 14, r.state === 'not' ? C.dim : C.soft, { literal: true }, cw - 30);
    });
}

/* ---------- Gearbox: the ZF 8HP, read only (T202, zf8hp.js) ---------- */

function gearboxPage(cv, S) {
    const z = S.zf, gap = 14, hh = UI.hh(), w1 = 330, U = unitsOf(S.values);
    const tv = (c) => (c == null ? '--' : String(Math.round(U.temp(c))));
    const oilState = !z || z.oil == null ? 'dim' : z.oil > 130 ? 'bad' : z.oil > 120 ? 'warm' : 'ok';
    // the oil now, on a ring, and the unit's two chips under it
    UI.card(cv, X0, TOP, w1, hh, 'Gearbox oil now', { info: info('zf') });
    UI.ring(cv, X0 + w1 / 2, TOP + 168, 100, { value: z && z.oil != null ? U.temp(z.oil) : null, min: U.temp(-20), max: U.temp(150), decimals: 0, unit: U.tempU, color: oilState,
        scale: [0, 40, 80, 120].map((c) => Math.round(U.temp(c))) });
    cv.text(!z ? 'Reading...' : z.oil == null ? 'No value' : oilState === 'bad' ? 'Too hot' : oilState === 'warm' ? 'Hot' : z.oil < 20 ? 'Cold' : 'Normal',
        X0 + w1 / 2, TOP + 310, 24, col(oilState), { font: 'bold', align: 'center', literal: true });
    if (z) UI.fitText(cv, 'Electronics ' + tv(z.chip1) + ' and ' + tv(z.chip2) + ' ' + U.tempU, X0 + w1 / 2, TOP + 338, 15, C.dim, { align: 'center', literal: true }, w1 - 40);
    if (z && z.name) UI.fitText(cv, z.name + (z.hours != null ? ', ' + Math.round(z.hours) + ' h worked' : ''), X0 + w1 / 2, TOP + 362, 14, C.dim, { align: 'center', literal: true }, w1 - 40);
    // gear, shafts, converter
    const tiles = [
        ['Gear', z && z.gear ? z.gear : '--', z && z.selector ? 'lever in ' + z.selector : '', 'zf'],
        ['Shafts', z && z.input != null ? String(z.input) : '--', 'rpm in' + (z && z.output != null ? ', ' + z.output + ' out' : '') + (z && z.engine != null ? ', engine ' + z.engine : ''), 'zf'],
        ['Converter clutch', z && z.tcc ? z.tcc.split(',')[0] : '--', z && z.tcc && z.tcc.indexOf(',') > 0 ? z.tcc.split(', ')[1] : '', 'zf']];
    const x2 = X0 + w1 + gap, w2 = 290, th = Math.floor((hh - gap * 2) / 3);
    tiles.forEach((tl, i) => {
        const y = TOP + i * (th + gap);
        UI.card(cv, x2, y, w2, th, tl[0], { info: info(tl[3]) });
        const vw = cv.text(tl[1], x2 + 20, y + th - 22, Math.min(40, th - 44), C.text, { font: tl[1].length > 3 ? 'bold' : 'num', literal: true });
        if (tl[2]) UI.wrap(cv, tl[2], 14, w2 - 60 - vw).slice(0, 2).forEach((ln, k, a) => cv.text(ln, x2 + w2 - 20, y + th - 24 - (a.length - 1 - k) * 18, 14, C.dim, { align: 'right', literal: true }));
    });
    // the clutch packs: what each has learned to fill
    const x3 = x2 + w2 + gap, w3 = X1 - x3, h3 = 186;
    UI.card(cv, x3, TOP, w3, h3, 'Clutch fill, packs A to E', { info: info('zfFill') });
    const f = z && z.fill, cw = Math.floor((w3 - 170) / 5);
    ['A', 'B', 'C', 'D', 'E'].forEach((k, i) => cv.text(k, x3 + 170 + i * cw, TOP + 64, 14, C.dim, { font: 'bold', literal: true }));
    [['pressure', 'Pressure, mbar'], ['fast', 'Fast fill, ms'], ['evals', 'Times learned']].forEach((r, j) => {
        const y = TOP + 96 + j * 32, vals = f && f[r[0]];
        cv.text(r[1], x3 + 20, y, 15, C.text, { literal: true });
        for (let i = 0; i < 5; i++) cv.text(vals ? (r[0] !== 'evals' && vals[i] > 0 ? '+' : '') + vals[i] : '--', x3 + 170 + i * cw, y, 16, vals ? C.text : C.dim, { font: 'bold', literal: true });
    });
    // the oil's whole life in temperature bands, then what it says
    const y4 = TOP + h3 + gap, h4 = hh - h3 - gap;
    UI.card(cv, x3, y4, w3, h4, 'What it says', { info: info('zfSays') });
    let yy = y4 + 60;
    if (z && z.bands) {
        const bx = x3 + 20, bw = w3 - 40, n = z.bands.length, g = 3, w = (bw - g * (n - 1)) / n, top = Math.max(1, Math.max.apply(null, z.bands.map((b) => b.share)));
        z.bands.forEach((b, i) => {
            const h = Math.max(1, 40 * b.share / top);
            cv.roundRect(bx + i * (w + g), yy + 40 - h, w, h, 1.5, i >= 15 ? C.amber : i >= 12 ? C.orange : C.blue);
        });
        // the unit's own bands, in C whatever the Units say
        UI.fitText(cv, 'Its oil over its life, by temperature: -40 C on the left, over 160 C on the right', bx, yy + 58, 13, C.dim, { literal: true }, bw);
        yy += 86;
    }
    ZF.says(z).forEach((tp) => {
        const lines = UI.wrap(cv, tp.text, 14, w3 - 70);
        if (yy + (lines.length - 1) * 18 > y4 + h4 - 10) return;
        cv.circle(x3 + 28, yy - 5, 5, tp.state === 'bad' ? C.red : tp.state === 'watch' ? C.amber : tp.state === 'ok' ? C.green : C.blue);
        lines.forEach((ln, i) => cv.text(ln, x3 + 44, yy + i * 18, 14, tp.state === 'tip' ? C.soft : C.text, { literal: true }));
        yy += lines.length * 18 + 8;
    });
    if (!z) cv.text('Reading from the gearbox...', x3 + 20, yy, 16, C.dim, { literal: true });
}

/* ---------- Service ---------- */

function service(cv, S, V, A, t) {
    // the columns this car has: the car's list (CBS), our intervals, the parts (always)
    const carCol = M.has(S.caps, 'cbs'), oursCol = (S.ours || []).length > 0, gap = 14;
    const w1 = carCol ? (oursCol ? 620 : 900) : 0, w2 = oursCol ? (carCol ? 450 : 760) : 0;
    const w3 = X1 - X0 - w1 - w2 - gap * ((carCol ? 1 : 0) + (oursCol ? 1 : 0));
    if (carCol) serviceCar(cv, S, A, X0, w1);
    if (oursCol) serviceOurs(cv, S, A, X0 + (carCol ? w1 + gap : 0), w2);
    serviceParts(cv, S, A, X1 - w3, w3);
}
// the icon a service item shows (OS X tiles, UI rework 2026-12-11)
function serviceIcon(name) {
    const n = String(name).toLowerCase();
    return /brake fluid|oil|gearbox/.test(n) ? 'drop' : /brake|pad|disc/.test(n) ? 'wrench' : /spark|plug/.test(n) ? 'engine' : /filter/.test(n) ? 'filter'
        : /coolant/.test(n) ? 'temp' : /check|inspection/.test(n) ? 'check' : 'wrench';
}
const TILE_H = 52, TILE_Y = 48;
// rows share the card's room: up to 60 apart, closer on a short page, the line under them still inside the card
let TILE_P = 60;
const fitRows = (n) => { TILE_P = Math.max(TILE_H + 6, Math.min(64, Math.floor((UI.hh() - TILE_Y - 34) / Math.max(1, n)))); };
// how many rows the card holds whole, with the line under them
const rowsFit = () => Math.max(1, Math.floor((UI.hh() - TILE_Y - 34) / (TILE_H + 6)));
// the line under a list: right below its last row, so it never lands on one
const footY = (n) => TOP + TILE_Y + Math.max(1, n) * TILE_P + 18;
function serviceCar(cv, S, A, X0, w1) {
    // the car's: one OS X tile per item, its time left as the second line, a Drift bar of how much is left
    UI.card(cv, X0, TOP, w1, UI.hh(), 'The car recommends', { info: info('cbs') });
    const items = (S.service || []).slice(0, Math.min(5, rowsFit()));
    fitRows(items.length);
    items.forEach((it, i) => UI.rowTile(cv, X0 + 16, TOP + TILE_Y + i * TILE_P, w1 - 32, TILE_H, {
        icon: serviceIcon(it.name), title: it.name, sub: it.left, subColor: it.color, part: it.frac == null ? 0 : it.frac, partColor: it.color,
        key: 'cbs|' + it.id, onPress: () => A.askReset(it) }));   // the others open their detail (T337)
    if (!items.length) UI.explain(cv, X0 + 24, TOP + 80, w1 - 48, 'Waiting for the car\'s service list');
    const canReset = (S.service || []).some((it) => it.resettable);
    const msg = S.serviceMsg || (canReset ? 'Tap an item for its detail, or to reset it after the work.' : 'From the car (CBS). Tap an item for its detail.');
    if (S.serviceMsgColor) cv.text(msg, X0 + 24, footY(items.length), 17, col(S.serviceMsgColor), { font: 'label', literal: true });
    else UI.explain(cv, X0 + 24, footY(items.length), w1 - 48, msg);
}
function serviceOurs(cv, S, A, ox, w2) {
    UI.card(cv, ox, TOP, w2, UI.hh(), 'Your intervals', { info: info('ours') });
    const nO = Math.min(5, rowsFit(), (S.ours || []).length);
    fitRows(nO);
    (S.ours || []).slice(0, nO).forEach((o, i) => UI.rowTile(cv, ox + 16, TOP + TILE_Y + i * TILE_P, w2 - 32, TILE_H, {
        icon: serviceIcon(o.name), title: o.name, sub: String(o.everyText || '').split(',')[0], value: o.leftText, part: o.frac == null ? 0 : o.frac, partColor: o.color,
        key: 'ours|' + o.key, onPress: () => A.askDone(o) }));
    UI.explain(cv, ox + 24, footY(nO), w2 - 48, 'Tap one to change it or mark it done.');
}
function serviceParts(cv, S, A, px, w3) {
    UI.card(cv, px, TOP, w3, UI.hh(), 'Parts', { info: info('parts') });
    // room below for Add a part and Modifications (T269)
    const parts = (S.parts || []).map((p) => [p, true]).concat((S.partsOff || []).map((p) => [p, false])).slice(0, Math.max(1, Math.min(5, Math.floor((UI.hh() - 170) / 52))));
    parts.forEach((p, i) => {
        const cy = TOP + 82 + i * 52;
        if (i) cv.fillRect(px + 24, cy - 26, w3 - 48, 1, UI.withAlpha(C.text, 0.1));
        UI.pick(cv, px + 24, cy, p[1], p[0], () => A.togglePart(p[0]), 'part|' + p[0]);
    });
    if (!parts.length) UI.explain(cv, px + 24, TOP + 80, w3 - 48, 'Nothing planned yet');
    const ay = TOP + 82 + Math.max(1, parts.length) * 52 + 4;
    UI.textAction(cv, px + 24, ay, '+', 'Add a part', A.addPart, 'addpart');
    // your modifications, fitted or removed with the date and the km (I201, T269)
    UI.textAction(cv, px + 24, ay + 48, '+', 'Modifications', A.askMods, 'mods');
}

/** The body of the Add a part dialog: three columns of parts to pick. */
function addPartBody(S, V, A) {
    return (cv, x, y, w, h) => {
        const PARTS = M.partsFor(S.engine), groups = Object.keys(PARTS), cw = Math.floor((w - 40) / 3);
        groups.forEach((g, gi) => {
            const gx = x + gi * (cw + 20);
            cv.text(g.toUpperCase(), gx, y + 12, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
            PARTS[g].forEach((p, i) => {
                const yy = y + 24 + i * 36, on = (V.dialog.pick || []).indexOf(p) >= 0, had = (S.parts || []).indexOf(p) >= 0;
                ctlFace(cv, gx, yy, cw - 40, 30, on ? 'primary' : 'ctl');
                cv.text(p + (had ? '  (on the list)' : ''), gx + 16, yy + 21, 16, on ? C.onAccent : had ? C.dim : C.soft, { font: on ? 'bold' : 'label', literal: true });
                if (cv.target && !had) cv.target(gx, yy, cw - 40, 30, () => A.pick(p), 'pick|' + p, 16);
            });
        });
        cv.text('Picked parts show on the Service page and in the report you share with your mechanic.', x, y + h + 34, 14, C.dim, { literal: true });
    };
}

/**
 * The body of the Modifications dialog (I201, T269): the list to pick from, what is fitted now, the newest entries.
 * get(): the stored log, units(): the Units setting, h: { sel(), pick(name) }, odo(): the odometer line (M.odoReading).
 */
function modsBody(get, units, h, odo) {
    return (cv, x, y, w) => {
        const sel = h.sel(), cw = Math.floor((w - 60) / 4), log = Array.isArray(get()) ? get() : [];
        cv.text('PICK ONE', x, y + 12, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
        M.MODS.forEach((m, i) => {
            const gx = x + (i % 4) * (cw + 20), yy = y + 24 + Math.floor(i / 4) * 40, on = m === sel;
            ctlFace(cv, gx, yy, cw, 32, on ? 'primary' : 'ctl');
            cv.text(m, gx + 16, yy + 22, 16, on ? C.onAccent : C.soft, { font: on ? 'bold' : 'label', literal: true });
            if (cv.target) cv.target(gx, yy, cw, 32, () => h.pick(m), 'mod|' + m, 16);
        });
        const fitted = M.modsFitted(log);
        UI.fitText(cv, 'On the car now: ' + (fitted.length ? fitted.join(', ') : 'nothing marked'), x, y + 172, 17, C.text, { font: 'bold', literal: true }, w);
        // the odometer with where it comes from: Fitted today and Removed today write it when it is fresh
        const o = odo && odo();
        if (o) UI.fitText(cv, o.text, x, y + 198, 15, col(o.color), { literal: true }, w);
        cv.text('NEWEST', x, y + 234, 14, C.dim, { font: 'bold', spacing: 1, literal: true });
        const last = log.slice(-3).reverse();
        last.forEach((e, i) => UI.fitText(cv, M.modLine(e, units()), x, y + 260 + i * 26, 15, C.soft, { literal: true }, w));
        if (!last.length) cv.text('Nothing yet. Pick one, then Fitted today or Removed today.', x, y + 260, 15, C.dim, { literal: true });
        UI.fitText(cv, 'Kept in Health only, never sent to the car.', x, y + 346, 14, C.dim, { literal: true }, Math.min(w, 560));
    };
}

/* ---------- Tyres ---------- */

function tyres(cv, S, V, A, t) {
    const lw = UI.pw(700), pr = S.pressures || {}, ty = S.tyres || {}, u = unitsOf(S.values);
    UI.card(cv, X0, TOP, lw, UI.hh(), 'Pressure and temperatures' + (S.coldNow ? ' (cold)' : '') + (S.pRead ? ', read from DSC' : ''), { info: info('pressure') });
    const cx = X0 + lw / 2, cy = TOP + Math.round(UI.hh() / 2) + 8, ck = Math.min(1.5, (UI.hh() - 60) / 310), cols = {};
    const dev = ty.dev || {}, warn = ((S.values || {}).tyreWarn) || 0.1;
    const under = (w) => dev[w] != null && dev[w] <= -warn + 1e-9;
    const tyc = (w) => (pr[w] == null ? 'dim' : ty.leak === w || ty.low === w || under(w) ? 'warm' : 'ok');
    M.WHEELS.forEach((w) => { cols[w] = col(tyc(w)); });
    UI.carWithTyres(cv, cx, cy, ck, cols);
    [['FL', -1, -1], ['FR', 1, -1], ['RL', -1, 1], ['RR', 1, 1]].forEach((q) => {
        const w = q[0], v = pr[w], ty0 = cy + q[2] * 92 * ck;
        const v2 = v == null ? null : UI.glide('tyre|' + w, v, null, 10);
        const ax = cx + q[1] * 112 * ck, al = q[1] < 0 ? 'right' : 'left';
        cv.text(v2 == null ? '--' : u.press(v2).toFixed(u.pressD) + ' ' + u.pressU, ax, ty0 - 2, 26, C.text, { font: 'bold', align: al, literal: true });
        // under it the tyre's temperature from the same sensor, where the car sends it
        // in its state's colour (T499): blue cold, green normal, amber high, red too hot
        const tt = (S.tyreTemps || {})[w], tts = M.tempState('tyre', tt);
        if (tt == null) cv.text(w, ax, ty0 + 28, 16, C.dim, { align: al, literal: true });
        else {
            // "19 °C  FL" on both sides, the temperature in its colour, the wheel dim
            const tl = Math.round(u.temp(tt)) + ' ' + u.tempU;
            if (al === 'right') {
                cv.text('  ' + w, ax, ty0 + 28, 16, C.dim, { align: 'right', literal: true });
                cv.text(tl, ax - cv.textWidth('  ' + w, 16, { literal: true }), ty0 + 28, 16, col(tts), { font: 'bold', align: 'right', literal: true });
            } else {
                cv.text(tl, ax, ty0 + 28, 16, col(tts), { font: 'bold', literal: true });
                cv.text('  ' + w, ax + cv.textWidth(tl, 16, { font: 'bold', literal: true }), ty0 + 28, 16, C.dim, { literal: true });
            }
        }
        // under the car's target: by how much, only where it matters (I206)
        if (under(w)) cv.text(u.press(-dev[w]).toFixed(u.pressD) + ' ' + u.pressU + ' under target', ax, ty0 + 50, 16, C.amber, { align: al, literal: true });
    });
    carTemps(cv, S, cx, cy, ck, u);
    // the trend of the wheel that matters (the leaking or low one, else rear left), with the others' mean
    const rx = X0 + lw + 14, rw = X1 - rx, w = ty.leak || ty.low || 'RL';
    const cold = S.cold || {}, mine = (cold[w] || []).map((p) => u.press(p[1]));
    const others = (cold.FL || []).map((p, i) => {
        const o = M.WHEELS.filter((q) => q !== w).map((q) => cold[q] && cold[q][i] ? cold[q][i][1] : null).filter((x) => x != null);
        return o.length ? u.press(o.reduce((a, b) => a + b, 0) / o.length) : null;
    });
    // your tyre sets (I171, T231): the one on the car, a tap opens all three
    const ts = S.tyreSets || {}, onSet = ts.on ? (M.TYRE_SETS.filter((s) => s[0] === ts.on)[0] || [])[1] : null;
    UI.rowTile(cv, rx, TOP + 214, rw, TILE_H, { icon: 'tyre', title: onSet ? onSet + ' tyres on the car' : 'Your tyre sets',
        sub: onSet ? M.tyreSetText(ts, ts.on, (S.values || {}).units).replace(/^[^:]*: /, '') : 'Tap to keep summer, winter and all-season sets',
        key: 'tyresets', onPress: () => A.askTyreSets() });
    UI.chart(cv, rx, TOP, rw, 200, [
        { name: M.WHEEL_NAMES[w].toLowerCase(), color: ty.leak === w || ty.low === w ? 'warm' : 'ok', values: mine.length ? mine : [null, null] },
        { name: 'the other three', color: '#8c94a0', values: others.length ? others : [null, null] },
    ], { label: M.WHEEL_NAMES[w] + ', last 4 weeks', info: info('trend'), yTicks: 3, yUnit: u.pressU, xLabels: ['-4 w', '-3 w', '-2 w', '-1 w', 'now'], fill: false, legend: 'right' });
    UI.card(cv, rx, TOP + 282, rw, 110, 'What it means', { info: info('tyres') });
    cv.text(ty.text || 'Waiting for the tyre pressure sensors', rx + 20, TOP + 348, 19, col(ty.color === 'ok' ? 'ok' : ty.color || 'dim'), { font: 'bold', literal: true });
    cv.text(ty.hint || '', rx + 20, TOP + 376, 16, C.dim, { literal: true });
}

/**
 * The temperatures where they live (I433, T499), on the car from above: engine oil and coolant over the engine, the
 * gearbox oil behind it, each a small tag in its state's colour (blue cold, green normal, amber high, red too hot).
 * A value the car never sent is not drawn; one that went quiet shows --. Nothing more is read for it.
 */
function carTemps(cv, S, cx, cy, k, u) {
    const fl = S.fluids || {}, cp = S.caps;
    const tags = [];
    if (M.has(cp, 'oilTemp') || fl.oilTemp != null) tags.push(['oil', 'Oil', fl.oilTemp, 0.13]);
    if (M.has(cp, 'coolantTemp') || fl.coolantTemp != null) tags.push(['coolant', 'Coolant', fl.coolantTemp, 0.24]);
    if ('gearboxTemp' in fl && fl.gearboxTemp !== null) tags.push(['gearbox', 'Gearbox', fl.gearboxTemp, 0.37]);
    tags.forEach((g) => {
        const y = cy - 152.5 * k + g[3] * 305 * k, v = typeof g[2] === 'number' ? g[2] : null, st = M.tempState(g[0], v);
        const tx = g[1] + ' ' + (v == null ? '--' : Math.round(u.temp(v)) + ' ' + u.tempU);
        const w = cv.textWidth(tx, 15, { font: 'bold', literal: true }) + 20;
        cv.roundRect(cx - w / 2, y - 13, w, 26, 13, [11, 15, 22, 215]);
        cv.strokeRoundRect(cx - w / 2, y - 13, w, 26, 13, 1.5, UI.withAlpha(col(st), 0.8));
        cv.text(tx, cx, y + 6, 15, col(st), { font: 'bold', align: 'center', literal: true });
    });
}

/**
 * The body of the tyre sets dialog (I171, T231): the set picked, a pressure and a size per axle, whether it is on the
 * car. get(): the stored record, units(): the Units setting, h: { sel(), pick(k), step(axle, field, dir), onCar(on) }.
 */
function tyreSetsBody(get, units, h) {
    const cols = [['p', 'Pressure', 200], ['w', 'Width, mm', 150], ['a', 'Profile, %', 140], ['r', 'Rim, inch', 140]];
    return (cv, x, y, w) => {
        const ts = M.tyreSetsOf(get()), sel = h.sel(), s = ts.sets[sel], u = unitsOf(units()), R = x + w, right = [];
        let r0 = R;
        for (let i = cols.length - 1; i >= 0; i--) { right[i] = r0; r0 -= cols[i][2] + 12; }
        cv.text('Set', x, y + 28, 18, C.text, { font: 'bold', literal: true });
        UI.segmented(cv, R, y + 22, M.TYRE_SETS, sel, h.pick, 'p96health|tyreset');
        cols.forEach((c, i) => cv.text(c[1], right[i] - c[2] / 2, y + 74, 15, C.dim, { align: 'center', literal: true }));
        M.TYRE_AXLES.forEach((ax, j) => {
            const cy = y + 110 + j * 56, o = s[ax];
            cv.text(ax === 'front' ? 'Front axle' : 'Rear axle', x, cy + 7, 18, C.text, { font: 'bold', literal: true });
            cols.forEach((c, i) => {
                const f = c[0], v = o[f];
                const text = v == null ? '--' : f === 'p' ? u.press(v).toFixed(u.pressD) + ' ' + u.pressU : f === 'r' ? 'R' + v : String(v);
                UI.stepper(cv, right[i], cy, null, { text: text, w: c[2], key: 'ts|' + ax + '|' + f,
                    onMinus: () => h.step(ax, f, -1), onPlus: () => h.step(ax, f, 1) });
            });
        });
        cv.text('On the car now', x, y + 222, 18, C.text, { font: 'bold', literal: true });
        UI.toggle(cv, R, y + 216, ts.on === sel, h.onCar, 'p96health|tyreon');
        UI.fitText(cv, 'Your own record for the season change, never sent to the car.', x, y + 268, 15, C.dim, { literal: true }, w - 240);
    };
}

/* ---------- Fluids ---------- */

function fluids(cv, S, V, A, t) {
    let lw = UI.pw(760);
    const fl = S.fluids || {};
    const fluid = (S.service || []).filter((s) => s.id === 0x03)[0];
    const cp = S.caps;
    const rows = [
        M.has(cp, 'oilLevel') && ['Engine oil level', fl.oilCl == null ? null : Math.min(1, fl.oilCl / 100), fl.oilCl == null ? 'not read yet' : fl.oilCl < 20 ? 'low, top up now' : 'OK, ' + (fl.oilCl / 100).toFixed(2) + ' l above min', fl.oilCl == null ? 'dim' : fl.oilCl < 20 ? 'bad' : 'ok'],
        M.has(cp, 'cc') && ['Coolant level', fl.coolantLow == null ? null : 1, fl.coolantLow == null ? 'no word from the car' : fl.coolantLow ? 'low: the car warns' : 'OK, no warning', fl.coolantLow ? 'bad' : fl.coolantLow == null ? 'dim' : 'ok'],
        M.has(cp, 'cc') && ['Washer fluid', fl.washerLow == null ? null : fl.washerLow ? 0.15 : 1, fl.washerLow == null ? 'no word from the car' : fl.washerLow ? 'low, top up soon' : 'OK, no warning', fl.washerLow ? 'warm' : fl.washerLow == null ? 'dim' : 'ok'],
        fluid && ['Brake fluid', fluid ? fluid.frac : null, fluid ? 'due in ' + fluid.left.replace(' left', '') : 'from the service list', fluid ? fluid.color : 'dim'],
    ];
    const shownRows = rows.filter(Boolean);
    const warmCol = M.has(cp, 'oilTemp') || M.has(cp, 'coolantTemp'), md = M.has(cp, 'mdiff');
    if (!shownRows.length) lw = X1 - X0;
    if (!warmCol && !md) lw = X1 - X0;
    if (shownRows.length) UI.card(cv, X0, TOP, lw, UI.hh(), 'Levels', { info: info('levels') });
    shownRows.forEach((r, i) => {
        const yy = TOP + 52 + i * 76;
        cv.text(r[0], X0 + 20, yy + 26, 20, C.text, { font: 'bold', literal: true });
        cv.text(r[2], X0 + lw - 20, yy + 24, 17, col(r[3]), { align: 'right', literal: true });
        UI.bar(cv, X0 + 20, yy + 44, lw - 40, 12, r[1] == null ? 0 : r[1], r[3], 'lvl|' + i);
    });
    if (!warmCol && !md) return;
    const wx = shownRows.length ? X0 + lw + 14 : X0;
    // the rear M differential (T448) under the warm-up, or the whole column without it
    const mh = md ? (warmCol ? 150 : UI.hh()) : 0;
    if (md) mdiffCard(cv, S, wx, TOP + UI.hh() - mh, X1 - wx, mh);
    if (!warmCol) return;
    const wu = S.warm || {}, n = Math.max(2, (wu.oil || []).length), mins = wu.minutes || 10, u = unitsOf(S.values);
    const xl = []; for (let k = 0; k <= 5; k++) xl.push(k === 5 ? Math.round(mins) + ' min' : String(Math.round(mins * k / 5)));
    const temps = (a) => (a && a.length > 1 ? a.map(u.temp) : new Array(n).fill(null));
    // a temperature the car stopped giving says why it is not drawn on (T420), beside the legend
    const nv = fl.noValue || {}, why = [['Oil', 'oilTemp', 'oil'], ['Coolant', 'coolantTemp', 'coolant']]
        .filter((r) => M.has(cp, r[1]) && fl[r[1]] == null && nv[r[2]]).map((r) => r[0] + ' --: ' + noValueText(nv[r[2]], S));
    UI.chart(cv, wx, TOP, X1 - wx, UI.hh() - (md ? mh + 14 : 0), [
        M.has(cp, 'oilTemp') && { name: 'oil', color: 'ok', values: temps(wu.oil) },
        M.has(cp, 'coolantTemp') && { name: 'coolant', color: 'info', values: temps(wu.coolant) },
    ].filter(Boolean), Object.assign({ label: 'Warm-up, ' + (wu.when || 'today'), info: info('warmup'), min: u.imperial ? 32 : 0, max: u.imperial ? 248 : 120, yTicks: 6, yUnit: u.tempU, xLabels: xl, fill: false },
        why.length ? { legend: 'right', note: why.join('. ') } : {}));
}
/**
 * The rear M differential's lock (T448), read only: how hard the clutch holds now and what the unit asks for, its oil
 * and how far the rear wheels turn apart. In Nm, as the clutch's capacity is not published (no percent).
 */
function mdiffCard(cv, S, x, y, w, h) {
    const d = S.mdiff, u = unitsOf(S.values);
    UI.card(cv, x, y, w, h, 'Rear M differential', { info: info('mdiff') });
    if (!d) { cv.text(S.demo ? 'Not in the demo car.' : 'Reading from the rear differential...', x + 20, y + 84, 17, C.dim, { literal: true }); return; }
    const tq = (nm) => (nm == null ? '--' : String(Math.round(u.torque(nm))));
    const cells = [
        ['Lock now', tq(d.lock), u.torqueU, d.target != null ? 'asks ' + tq(d.target) + ' ' + u.torqueU : d.running === false ? 'not running' : ''],
        ['Rear wheels apart', d.slip == null ? '--' : String(Math.abs(d.slip)), 'rpm', ''],
        d.oil != null || d.state != null ? ['Oil', d.oil == null ? '--' : String(Math.round(u.temp(d.oil))), u.tempU, ''] : null,
    ].filter(Boolean);
    const cw = (w - 40) / cells.length;
    cells.forEach((c, i) => {
        const cx = x + 20 + i * cw;
        cv.text(c[0], cx, y + 64, 14, C.dim, { literal: true });
        const vw = Math.ceil(cv.textWidth(c[1], 30, { font: 'bold' }));
        cv.text(c[1], cx, y + 102, 30, C.text, { font: 'bold', literal: true });
        cv.text(c[2], cx + vw + 6, y + 102, 15, C.dim, { literal: true });
        if (c[3]) UI.fitText(cv, c[3], cx, y + 128, 14, C.dim, { literal: true }, cw - 12);
    });
}
/** Why a temperature shows "--" (T420), in the user's units. */
function noValueText(why, S) {
    const u = unitsOf(S.values);
    return M.noValueWords(why, u.temp, u.tempU);
}

/* ---------- Engine (per cylinder) ---------- */

/** The per-cylinder views this car has, in order: misfires, rough running, ignition angle (petrol only). */
const CYL_VIEWS = [['misfire', 'Misfires'], ['rough', 'Rough running'], ['ignition', 'Ignition']];
const CYL_FMT = {
    // every value says what it is measured in (owner, 2026-11-27 00:02 and 00:04): the unit is in the title too
    misfire: { label: 'Misfires per cylinder (count)', lo: 0, hi: 40, unit: 'misfires', unitLong: 'count since cleared', means: 'times it did not fire, since cleared', decimals: 0, info: 'misfire' },
    rough: { label: 'Rough running per cylinder (rad/s²)', lo: -6, hi: 6, mid: 0, unit: 'rad/s²', unitLong: 'rad/s², 0 is even', means: 'how unevenly it turns the crank, 0 is even', decimals: 1, info: 'rough' },
    ignition: { label: 'Ignition angle per cylinder (° before top dead centre)', lo: -10, hi: 40, mid: 0, unit: '° BTDC', unitLong: '° before top dead centre', means: 'when the spark comes, ° before the top', short: '°', decimals: 1, info: 'ignition' },
};
/** "The engine unit (DME) stopped answering", from lib/live.js unitName (T51). */
function quietWords(name) { const s = String(name); return s.charAt(0).toUpperCase() + s.slice(1) + ' stopped answering'; }
function engine(cv, S, V, A, t) {
    const cp = S.caps, p = S.engine || E.profile({}), ev = S.eng || {}, cyl = ev.cyl || {};
    // the standard monitors' counts (monitors.js) where the unit has no counter of BMW's own
    const byDrive = !!(cp && cp.misfire !== true && cp.misfireWay);
    const views = CYL_VIEWS.filter((k) => (M.has(cp, k[0]) || (k[0] === 'misfire' && byDrive)) && (k[0] !== 'ignition' || p.ignition));
    const right = [];
    if (M.has(cp, 'knock') && p.knock) right.push({ label: 'Knock control', value: ev.knock, decimals: 1, unit: '° crank', sub: ev.knock == null ? 'not read yet' : Math.abs(ev.knock) < 0.5 ? 'no timing pulled back' : 'timing pulled back, average', color: ev.knock == null ? 'dim' : Math.abs(ev.knock) < 2 ? 'ok' : 'warm', info: 'knock' });
    if (M.has(cp, 'vanos')) right.push({ label: 'VANOS', value: ev.vanosIn, decimals: 1, unit: '° crank', sub: ev.vanosEx == null ? 'intake camshaft' : 'intake; exhaust ' + ev.vanosEx.toFixed(1) + ' °', color: 'ok', info: 'vanos' });
    // lambda, or the air to fuel ratio when the Mixture setting says so (T719); the words judge lambda itself
    const um = unitsOf(S.values), st = p.diesel ? 14.5 : UNITS.AFR_PETROL;
    if (M.has(cp, 'lambda')) right.push({ label: um.afr ? 'Air to fuel' : 'Lambda', value: um.mix(ev.lambda, st), decimals: um.afr ? 1 : 3, unit: um.afr ? 'AFR' : 'ratio', sub: ev.lambda == null ? 'not read yet' : p.diesel ? 'lean, as a diesel runs' : Math.abs(ev.lambda - 1) < 0.03 ? (um.afr ? 'right at ' + st + ': clean burn' : 'right at 1: clean burn') : ev.lambda < 1 ? 'rich: more fuel (full load, cooling)' : 'lean', color: 'ok', info: 'lambda' });
    const railOnly = M.has(cp, 'rail') && right.length === 0;
    // the rail in the driver's Units (bar or psi, lib/units.js); every limit stays in bar
    const u = unitsOf(S.values), rp = (b) => Math.round(u.press(b));
    if (M.has(cp, 'rail') && !railOnly) right.push({ label: 'Fuel rail pressure', value: u.press(ev.rail), decimals: 0, unit: u.pressU, sub: 'normal ' + rp(E.railRange(p, ev.rail)[0]) + ' to ' + rp(E.railRange(p, ev.rail)[1]) + ' ' + u.pressU, color: 'ok', info: 'rail' });
    const hasRight = right.length || railOnly;
    if (!views.length && !hasRight) {
        // the engine unit has not answered yet: say so, never a blank page (owner 2026-11-27 12:01: it did nothing on tap)
        UI.card(cv, X0, TOP, X1 - X0, UI.hh(), 'Engine', { info: info('knock') });
        cv.text(S.engineQuiet ? quietWords(S.engineQuiet) : 'Waiting for the engine unit', X0 + 24, TOP + 92, 24, S.engineQuiet ? C.amber : C.text, { font: 'bold', literal: true });
        UI.wrap(cv, 'Health asks it with the engine running, while Health is open, and again every minute. ' +
            'Misfires, rough running, ignition per cylinder, knock control, VANOS, lambda and the fuel rail show here as soon as it answers. ' +
            'If nothing comes, this engine unit does not give these values to Health.', 18, X1 - X0 - 48).forEach((ln, i) => cv.text(ln, X0 + 24, TOP + 132 + i * 26, 18, C.dim, { literal: true }));
        return;
    }
    const lw = views.length ? (hasRight ? 1000 : X1 - X0) : 0, rx = X0 + (lw ? lw + 14 : 0), rw = X1 - rx;
    if (views.length) {
        // one value at a time, as a bar per cylinder (owner 2026-12-11: with more cylinders the bands of numbers were
        // crowded and the driver could not tell what he was looking at): a choice of the value at the top, one line of
        // what stands out, then the cylinders as the engine has them (bank by bank), the normal band shaded behind them
        const H = UI.hh(), kind = views.some((vw) => vw[0] === V.cyl) ? V.cyl : views[0][0], f = CYL_FMT[kind], vals = cyl[kind] || {};
        UI.card(cv, X0, TOP, lw, H, 'Per cylinder', { info: info(f.info) });
        if (views.length > 1) UI.segmented(cv, X0 + lw - 64, TOP + 34, views, kind, A.cyl, 'cylview');
        const banks = E.cylinderBanks(p), nums = [].concat.apply([], banks.map((b) => b.cylinders)), n = Math.max(1, nums.length);
        const rank = { dim: 0, ok: 1, warm: 2, bad: 3 }, worst = {}, why = {};
        // what is normal for this engine's misfire counters (I55): an estimate per family, none when the family is not known
        const norm = byDrive ? M.DRIVE_NORM : M.misfireNorm(p), normOf = (k) => (k === 'misfire' ? norm : null);
        views.forEach((vw) => {
            const k = vw[0], vs = cyl[k] || {};
            nums.forEach((c) => {
                const st = M.cylStatus(k, vs[c], vs, normOf(k));
                if ((rank[st] || 0) > (rank[worst[c]] || 0)) worst[c] = st;
                if (st === 'warm' || st === 'bad') (why[c] = why[c] || []).push(k === 'misfire' ? vs[c] + (vs[c] === 1 ? ' misfire' : ' misfires') : k === 'rough' ? 'runs rougher' : 'later spark than the others');
            });
        });
        // what stands out, over every value (not only the one shown), so nothing hides behind the choice
        const odd = nums.filter((c) => why[c]);
        const say = S.engineQuiet ? quietWords(S.engineQuiet) + ': Health asks it again. These are the last values it gave.'
            : !Object.keys(worst).some((c) => worst[c] !== 'dim') ? 'Not read yet: the values come once the engine runs.'
            : !odd.length ? 'All cylinders in step: none fires, turns or sparks differently from the others.'
            : odd.slice(0, 3).map((c) => 'Cylinder ' + c + ': ' + why[c].join(', ')).join('.   ') + '.';
        UI.fitText(cv, say, X0 + 24, TOP + 84, 17, odd.length || S.engineQuiet ? C.amber : C.green, { font: 'bold', literal: true }, lw - 48);
        // the chart: a gutter for the scale at the left, then a slot per cylinder, the banks apart
        const all = nums.map((c) => vals[c]).filter((v) => typeof v === 'number');
        const mean = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0;
        const shown = (v) => (v == null ? null : kind === 'ignition' ? v - mean : v);       // the ignition angle against the others
        const big = Math.max.apply(null, all.map((v) => Math.abs(shown(v))).concat([0]));
        const lo = kind === 'misfire' ? 0 : -Math.max(kind === 'rough' ? 6 : 8, Math.ceil(big * 1.15));
        const hi = kind === 'misfire' ? Math.max(byDrive ? 120 : 10, norm ? norm.max * 3 : 0, Math.ceil(big * 1.15)) : -lo;
        const band = kind === 'misfire' ? (norm ? [0, norm.max] : null) : kind === 'rough' ? [-2, 2] : [-3, 3];
        const gx = X0 + 24, gw = 92, cx0 = gx + gw, cx1 = X0 + lw - 24, gapB = banks.length > 1 ? 44 : 0;
        const slot = (cx1 - cx0 - gapB) / n, cxOf = (i) => cx0 + i * slot + (banks.length > 1 && i >= banks[0].cylinders.length ? gapB : 0) + slot / 2;
        const ct = TOP + 136, cb = TOP + H - 92, yOf = (q) => cb - (cb - ct) * Math.max(0, Math.min(1, (q - lo) / (hi - lo))), base = yOf(lo < 0 ? 0 : lo);
        if (band) cv.roundRect(cx0 - 8, yOf(band[1]), cx1 - cx0 + 16, Math.max(2, yOf(band[0]) - yOf(band[1])), 6, UI.withAlpha(C.green, 0.1));
        cv.fillRect(cx0 - 8, Math.round(base), cx1 - cx0 + 16, 1, UI.ink(70));
        // the scale: its top, its zero (or the others' average) and its bottom, each in the value's unit
        const fmt = (q) => (q > 0 && lo < 0 ? '+' : '') + q.toFixed(kind === 'misfire' ? 0 : 1);
        const unitS = kind === 'misfire' ? (byDrive ? 'this drive' : 'since cleared') : f.unit;
        cv.text(fmt(hi), gx, ct + 6, 14, C.dim, { font: 'num', literal: true });
        cv.text(kind === 'ignition' ? 'average' : kind === 'rough' ? '0 even' : '0', gx, base + 5, 14, C.dim, { literal: true });
        if (kind === 'ignition') cv.text(mean.toFixed(1) + ' °', gx, base + 23, 14, C.dim, { font: 'num', literal: true });
        if (lo < 0) cv.text(fmt(lo), gx, cb + 6, 14, C.dim, { font: 'num', literal: true });
        const bw = Math.min(54, slot * 0.56), vs = n > 8 ? 15 : 18;
        nums.forEach((c, i) => {
            const cx = cxOf(i), v = vals[c], q = shown(v), st = M.cylStatus(kind, v, vals, normOf(kind));
            const col = st === 'bad' ? C.red : st === 'warm' ? C.amber : st === 'ok' ? UI.withAlpha(C.green, 0.7) : C.dim;
            if (q != null) {
                const h = UI.glide('hcyl|' + kind + '|' + c, yOf(q) - base, null, 10), y0 = Math.min(base, base + h), bh = Math.max(3, Math.abs(h));
                cv.roundRect(cx - bw / 2, h < 0 ? base - bh : y0, bw, bh, Math.min(6, bw / 4), col);
            }
            // the value at the end of its bar, in its unit (the angle itself, not the difference)
            const vy = q == null ? base - 10 : q >= 0 ? yOf(q) - 10 : yOf(q) + 22;
            cv.text(v == null ? '--' : v.toFixed(f.decimals) + (f.short || ''), cx, Math.max(ct - 4, Math.min(cb + 22, vy)), vs, v == null ? C.dim : st === 'warm' ? C.amber : st === 'bad' ? C.red : C.text, { font: 'num', align: 'center', literal: true });
            cv.text(String(c), cx, cb + 40, vs, st === 'warm' || st === 'bad' ? (st === 'bad' ? C.red : C.amber) : C.text, { font: 'bold', align: 'center', literal: true });
            if (cv.target) cv.target(cx - slot / 2, ct - 20, slot, cb - ct + 70, () => A.cylPick && A.cylPick(c), 'cyl|' + c, 10);
        });
        // the banks, named under their cylinders
        if (banks.length > 1) banks.forEach((b, k) => {
            const i0 = nums.indexOf(b.cylinders[0]), i1 = nums.indexOf(b.cylinders[b.cylinders.length - 1]), a = cxOf(i0) - slot / 2 + 6, z = cxOf(i1) + slot / 2 - 6;
            cv.fillRect(a, cb + 52, z - a, 1, UI.ink(50));
            cv.text('Bank ' + b.bank, (a + z) / 2, cb + 72, 14, C.dim, { align: 'center', literal: true });
        });
        // what the value is, in words, and what the shaded band means
        const words = (kind === 'misfire' ? 'Misfires, ' + M.misfireNormWords(norm) : kind === 'rough' ? 'Rough running in ' + f.unitLong + ', within 2 is normal' : 'Ignition angle in ' + f.unitLong + ', bars against the average')
            + (band ? '. The shaded band is normal.' : '.');
        UI.fitText(cv, words, X0 + 24, TOP + 112, 14, C.dim, { literal: true }, lw - 48);
    }
    if (railOnly) {
        UI.card(cv, rx, TOP, rw, UI.hh(), 'Fuel rail pressure', { info: info('rail') });
        const railTop = E.limits(p, (k) => S.values && S.values[k], { rail: ev.rail }).rail, diesel = p.diesel || E.railRange(p, ev.rail) === E.RAIL.diesel;
        UI.ring(cv, rx + rw / 2, TOP + 210, 110, { value: u.press(ev.rail), min: 0, max: u.press(railTop), decimals: 0, unit: u.pressU, color: 'ok',
            scale: { step: (p.diesel ? 500 : 50) * (u.psi ? 10 : 1) } });
        cv.text((diesel ? 'common rail' : 'direct injection') + ': scale to ' + rp(railTop) + ' ' + u.pressU, rx + rw / 2, TOP + 378, 15, C.dim, { align: 'center', literal: true });
        return;
    }
    if (!right.length) return;
    // two columns only where a card stays wide enough for its label and value
    const cols = right.length > 2 && rw >= 540 ? 2 : 1, rows = Math.ceil(right.length / cols), gap = 14;
    const cw = (rw - gap * (cols - 1)) / cols, ch = (UI.hh() - gap * (rows - 1)) / rows;
    right.forEach((c, i) => {
        const x = rx + (i % cols) * (cw + gap), y = TOP + Math.floor(i / cols) * (ch + gap);
        UI.stat(cv, x, y, cw, ch, { label: c.label, value: c.value, decimals: c.decimals, unit: c.unit, sub: c.sub, color: c.color, info: info(c.info) });
    });
}

/* ---------- Drive check (T35) ---------- */

const DC_GROUPS = [['engine', 'Engine'], ['fuel', 'Fuel and air'], ['electric', 'Electrics'], ['cooling', 'Cooling'], ['mechanics', 'Mechanics']];
// read when drawn: the palette changes in place with the theme
const dcCol = (s) => ({ ok: C.green, watch: C.amber, out: C.red, nodata: C.dead })[s];
/**
 * What must agree, checked while the car drives (owner, 2026-11-27 02:44 and 02:49): left, every check in its group
 * with a dot (green in step, amber seen once or twice, red out of step, grey not reported by this car); right, what
 * was found, in words with its evidence, and the drives before.
 */
function driveCheck(cv, S, V, A, t) {
    const d = S.dc || { checks: [], findings: [], drives: [] }, lw = UI.pw(1000), top = TOP;
    UI.card(cv, X0, top, lw, UI.hh(), 'Drive check: what must agree', { info: info('driveCheck') });
    const head = d.readings ? (d.driving ? 'This drive: ' : 'Last drive: ') + d.minutes + ' min, ' + d.readings + ' readings, compared in like conditions'
        : 'Starts when the engine runs, while Health is open: reads only, nothing is sent';
    cv.text(head, X0 + 24, top + 62, 15, C.dim, { literal: true });
    const gw = (lw - 48) / DC_GROUPS.length, gy = top + 80;
    DC_GROUPS.forEach((g, i) => {
        const gx = X0 + 24 + i * gw, rows = d.checks.filter((c) => c.group === g[0]);
        const worst = rows.some((c) => c.state === 'out') ? 'out' : rows.some((c) => c.state === 'watch') ? 'watch' : rows.some((c) => c.state === 'ok') ? 'ok' : 'nodata';
        cv.roundRect(gx, gy, gw - 14, 34, 17, worst === 'out' ? [255, 70, 60, 50] : worst === 'watch' ? [255, 176, 0, 40] : worst === 'ok' ? [70, 210, 130, 32] : C.row);
        // the dot only when the name leaves room for it (the chip's own tint shows the same; longer names in Russian)
        const gf = { font: 'bold', literal: true }, dot = cv.textWidth(g[1], 16, gf) <= gw - 66;
        UI.fitText(cv, g[1], gx + 16, gy + 23, 16, worst === 'nodata' ? C.dim : C.text, gf, gw - 14 - (dot ? 52 : 28));
        if (dot) cv.circle(gx + gw - 34, gy + 17, 6, dcCol(worst));
        let y = gy + 58;
        rows.forEach((c) => {
            const ls = UI.wrap(cv, c.label, 14, gw - 36);
            cv.circle(gx + 8, y - 5, 5, dcCol(c.state));
            ls.forEach((ln, j) => cv.text(ln, gx + 22, y + j * 19, 14, c.state === 'nodata' ? C.dim : c.state === 'out' ? C.red : C.text, { literal: true }));
            y += ls.length * 19 + 9;
        });
    });
    // what was found, and the drives before
    const rx = X0 + lw + 14, rw = X1 - rx;
    UI.card(cv, rx, top, rw, UI.hh(), 'Found', { info: info('driveFound') });
    let y = top + 60;
    // each unit Health reads from, in a plain sentence: answers in time, values that make sense (T55)
    (d.units || []).slice(0, 3).forEach((u) => {
        const lines = UI.wrap(cv, u.words, 15, rw - 84).slice(0, 3);
        cv.circle(rx + 26, y + 9, 6, u.state === 'out' ? C.red : u.state === 'watch' ? C.amber : C.green);
        lines.forEach((ln, j) => cv.text(ln, rx + 42, y + 14 + j * 20, 15, u.state === 'ok' ? C.dim : C.text, { literal: true }));
        y += lines.length * 20 + 16;
    });
    if (!d.findings.length) {
        cv.text(d.readings ? 'Nothing out of step' : 'Nothing yet', rx + 20, y + 14, 22, d.readings ? C.green : C.dim, { font: 'bold', literal: true });
        y += 40;
    }
    d.findings.slice(0, 3).forEach((f) => {
        const lines = UI.wrap(cv, f.words, 16, rw - 84);   // room for the bold first line
        cv.circle(rx + 26, y + 10, 6, C.red);
        lines.forEach((ln, j) => cv.text(ln, rx + 42, y + 15 + j * 21, 16, C.text, { font: j ? null : 'bold', literal: true }));
        cv.text(f.evidence, rx + 42, y + 17 + lines.length * 21, 13, C.amber, { literal: true });
        y += lines.length * 21 + 38;
    });
    const dr = (d.drives || []).slice(0, Math.max(0, Math.floor((top + UI.hh() - 20 - y - 30) / 24)));
    if (dr.length) {
        cv.text('Drives before', rx + 20, y + 14, 14, C.dim, { literal: true });
        dr.forEach((q, i) => {
            const yy = y + 40 + i * 24;
            cv.text(M.ago(q.at, S.at) + ', ' + q.minutes + ' min', rx + 20, yy, 14, C.text, { literal: true });
            cv.text(q.findings.length ? q.findings.length + (q.findings.length === 1 ? ' finding' : ' findings') : 'all in step', rx + rw - 20, yy, 14, q.findings.length ? C.amber : C.green, { align: 'right', literal: true });
        });
    }
}

/* ---------- Misfires: every one seen, over many drives (misfires.js) ---------- */

const gearWord = (g) => (g == null ? null : g > 0 ? 'gear ' + g : g < 0 ? 'reverse' : null);
/** What the engine was doing: '4 210 rpm, 78 % load, gear 3, 92 °C'. */
function misfireAt(e, U) {
    if (e.away) return 'while Health was closed';
    const b = [];
    if (e.rpm != null) b.push(String(e.rpm).replace(/(\d)(\d{3})$/, '$1 $2') + ' rpm');
    if (e.load != null) b.push(e.load + ' % load');
    if (gearWord(e.gear)) b.push(gearWord(e.gear));
    if (e.coolant != null) b.push('coolant ' + Math.round(U.temp(e.coolant)) + ' ' + U.tempU);
    return b.join(', ') || 'conditions not known';
}
/* ---------- Events: what happened to the engine, one after the other (owner 2026-12-11) ---------- */

const EV_KIND = { misfire: 'Misfire', knock: 'Knock control', lean: 'Running lean', rich: 'Running rich', rough: 'Rough running', rail: 'Fuel rail low', hot: 'Running hot' };
/** An event's title: 'Misfire, cylinder 3, 2 times'. */
function eventTitle(e) {
    return (EV_KIND[e.kind] || e.kind) + (e.cyl ? ', cylinder ' + e.cyl : '') + (e.n > 1 ? ', ' + e.n + ' times' : '') +
        (e.kind === 'knock' && e.at && e.at.knock != null ? ', ' + e.at.knock.toFixed(1) + ' ° back' : '');
}
function eventsPage(cv, S, V, A, t) {
    const U = unitsOf(S.values), list = S.events || [], H = UI.hh(), lw = UI.pw(600);
    // the list, newest first: a mark in the colour of how bad it was, what, when, and the revs, load and gear of that moment
    UI.card(cv, X0, TOP, lw, H, 'What happened, newest first', { info: info('events') });
    // under the list, what the misfires of the last 90 days have in common (misfires.js), when there were any
    const mp = (S.misfires || []).length ? MF.pattern(S.misfires, S.at) : null, foot = mp ? 58 : 0;
    const per = Math.max(1, Math.floor((H - 64 - foot) / 64)), more = list.length > per, rows = more ? per - 1 : per;
    const off = Math.max(0, Math.min(V.evOff || 0, Math.max(0, list.length - rows))), sel = Math.max(off, Math.min(list.length - 1, V.evSel || 0));
    if (!list.length) UI.wrap(cv, 'Nothing yet. While Health is open and the car drives, every misfire, knock and lean or rich moment is kept here with the values of that moment.', 17, lw - 48).forEach((ln, i) => cv.text(ln, X0 + 24, TOP + 92 + i * 25, 17, C.dim, { literal: true }));
    const shown = list.slice(off, off + rows);
    shown.forEach((e, k) => {
        const i = off + k, y = TOP + 58 + k * 64, on = i === sel, col = e.level === 'bad' ? C.red : C.amber;
        if (on) cv.roundRect(X0 + 12, y - 4, lw - 24, 60, 10, UI.ink(16));
        cv.circle(X0 + 32, y + 15, 6, col);
        if (k < shown.length - 1) cv.line(X0 + 32, y + 27, X0 + 32, y + 66, 2, UI.ink(40));
        UI.fitText(cv, eventTitle(e), X0 + 50, y + 20, 18, C.text, { font: 'bold', literal: true }, lw - 230);
        cv.text(M.ago(e.t, S.at) + ', ' + UI.T.hhmm(e.t), X0 + lw - 28, y + 20, 15, C.dim, { align: 'right', literal: true });
        UI.fitText(cv, misfireAt(e.at || {}, U), X0 + 50, y + 43, 15, C.dim, { literal: true }, lw - 90);
        if (cv.target) cv.target(X0 + 12, y - 4, lw - 24, 60, () => A.evSel(i), 'hev|' + i, 10);
    });
    if (more) {
        const by = TOP + 58 + rows * 64 + 4;
        if (off > 0) UI.button(cv, X0 + 20, by, 'Newer', () => A.events(Math.max(0, off - rows)), { key: 'hevnew' });
        if (off + rows < list.length) UI.button(cv, X0 + lw - 130, by, 'Older', () => A.events(off + rows), { key: 'hevold' });
    }
    if (mp) {
        cv.fillRect(X0 + 20, TOP + H - foot, lw - 40, 1, UI.ink(30));
        UI.wrap(cv, 'Misfires, 90 days: ' + mp.total + (mp.cyl ? '. ' + mp.words : '. ' + mp.words.charAt(0).toLowerCase() + mp.words.slice(1)), 14, lw - 48).slice(0, 2)
            .forEach((ln, i) => cv.text(ln, X0 + 24, TOP + H - foot + 22 + i * 19, 14, mp.cyl ? C.amber : C.dim, { literal: true }));
    }
    const e = list[sel], rx = X0 + lw + 14, rw = X1 - rx;
    UI.card(cv, rx, TOP, rw, H, e ? eventTitle(e) : 'The moment', { info: info('events') });
    if (!e) return;
    const a = e.at || {};
    // the values of that moment, each in its unit
    const cells = [['Revs', a.rpm, 0, 'rpm'], ['Load', a.load, 0, '%'], ['Gear', a.gear, 0, ''], ['Speed', a.speed == null ? null : U.speed ? U.speed(a.speed) : a.speed, 0, U.speedU || 'km/h'],
        ['Coolant', a.coolant == null ? null : U.temp(a.coolant), 0, U.tempU], ['Knock', a.knock, 1, '° back'], [U.afr ? 'Air to fuel' : 'Lambda', a.lambda == null ? null : U.mix(a.lambda), U.mixD, U.afr ? 'AFR' : ''],
        ['Fuel rail', a.rail == null ? null : U.press(a.rail), 0, U.pressU], ['Boost', a.boost == null ? null : U.press(a.boost), 1, U.pressU], ['Intake air', a.intake == null ? null : U.temp(a.intake), 0, U.tempU]]
        .filter((c) => c[1] != null);
    const cols = 5, cw = (rw - 40) / cols;
    cells.forEach((c, i) => {
        const x = rx + 20 + (i % cols) * cw, y = TOP + 70 + Math.floor(i / cols) * 58;
        cv.text(c[0], x, y, 13, C.dim, { literal: true });
        const vw = cv.text(String(c[1].toFixed ? c[1].toFixed(c[2]) : c[1]).replace(/(\d)(\d{3})$/, '$1 $2'), x, y + 26, 22, C.text, { font: 'num', literal: true });
        if (c[3]) cv.text(c[3], x + vw + 5, y + 26, 13, C.dim, { literal: true });
    });
    // what led to it: the 20 s before, revs and load (and knock or lambda when that was the event), the moment at the right
    const b = e.before || [], gx = rx + 20, gw = rw - 40, gy = TOP + 252, gh = Math.max(90, TOP + H - 46 - gy);
    cv.text('What led to it, the 20 s before', gx, gy - 14, 15, C.text, { font: 'bold', literal: true });
    cv.fillRect(gx, gy + gh, gw, 1, UI.ink(50));
    const third = e.kind === 'knock' || (b[0] && b[0].knock != null) ? ['knock', 'Knock, ° back', 0, 6, C.amber] : b[0] && b[0].lambda != null ? ['lambda', 'Lambda', 0.85, 1.15, C.amber] : null;
    const lines = [['rpm', 'Revs', 0, 7000, C.text], ['load', 'Load', 0, 100, C.blue]].concat(third ? [third] : []);
    const X = (dt) => gx + gw * (dt + 20) / 20;
    lines.forEach((ln) => {
        const pts = b.filter((s) => s[ln[0]] != null).map((s) => [X(s.dt), gy + gh - gh * Math.max(0, Math.min(1, (s[ln[0]] - ln[2]) / (ln[3] - ln[2])))]);
        if (pts.length > 1) cv.polyline(pts, 3, ln[4]);
    });
    cv.fillRect(Math.round(X(0)) - 1, gy - 2, 2, gh + 4, e.level === 'bad' ? C.red : C.amber);
    cv.text('-20 s', gx, gy + gh + 18, 13, C.dim, { literal: true });
    cv.text('-10 s', X(-10), gy + gh + 18, 13, C.dim, { align: 'center', literal: true });
    cv.text('the moment', X(0), gy + gh + 18, 13, e.level === 'bad' ? C.red : C.amber, { align: 'right', literal: true });
    // the legend; what Health makes of it, in words, sits above the chart
    let lx = gx + 270;
    lines.forEach((ln) => { cv.roundRect(lx, gy - 21, 14, 4, 2, ln[4]); const w = cv.text(ln[1], lx + 20, gy - 14, 13, C.dim, { literal: true }); lx += 20 + w + 22; });
    UI.wrap(cv, e.words || '', 16, rw - 40).slice(0, 2).forEach((ln, i) => cv.text(ln, rx + 20, TOP + 186 + i * 22, 16, e.level === 'bad' ? C.amber : C.text, { literal: true }));
    void t;
}

/* ---------- History ---------- */

function history(cv, S, V, A, t) {
    const lw = UI.pw(1000), wk = M.weekly(S.scores || [], S.at, 12);
    UI.chart(cv, X0, TOP, lw, UI.hh(), [{ name: '', color: 'ok', values: wk.some((v) => v != null) ? wk : [null, null] }],
        { label: 'Health score, last 12 weeks', info: info('hist'), min: 60, max: 100, yTicks: 4, yUnit: 'pts', xLabels: ['-12 w', '-9 w', '-6 w', '-3 w', 'now'] });
    const rx = X0 + lw + 14, rw = X1 - rx;
    UI.card(cv, rx, TOP, rw, UI.hh(), 'What changed', { info: info('changes') });
    // three changes, then your baseline (I266, T344): how many things differ from it, a tap for the list
    const ch = (S.changes || []).slice(0, 3);
    ch.forEach((c, i) => {
        const yy = TOP + 62 + i * 74;
        cv.circle(rx + 26, yy + 8, 6, col(c.kind));
        if (i < ch.length - 1) cv.line(rx + 26, yy + 22, rx + 26, yy + 62, 2, C.hair);
        cv.text(M.ago(c.t, S.at), rx + 48, yy + 13, 15, C.dim, { literal: true });
        UI.fitText(cv, c.text, rx + 48, yy + 40, 19, C.text, { literal: true }, rw - 70);
    });
    if (!ch.length) cv.text('Nothing yet: changes show here as they happen.', rx + 20, TOP + 80, 17, C.dim, { literal: true });
    const b = S.baseline, nb = b ? b.diff.length : 0;
    UI.textAction(cv, rx + 20, TOP + 300, 'go', !b ? 'Set a baseline' : nb ? 'Since your baseline: ' + nb + (nb === 1 ? ' difference' : ' differences') : 'Since your baseline: no difference', A.askBaseline, 'baseline');
    const first = wk.filter((v) => v != null)[0], last = wk.filter((v) => v != null).pop();
    if (first != null && last != null) {
        const d = Math.round(last - first);
        const why = d < -1 ? 'Slowly down ' + -d + ' points in 12 weeks' + (S.downBecause ? ': ' + S.downBecause : '.') : d > 1 ? 'Up ' + d + ' points in 12 weeks.' : 'Steady over 12 weeks.';
        UI.wrap(cv, why, 15, rw - 40).forEach((ln, i, a) => cv.text(ln, rx + 20, TOP + 378 - (a.length - 1 - i) * 21, 15, C.dim, { literal: true }));
    }
}

/**
 * The body of the Baseline dialog (I266, T344): only what differs from the snapshot you took, the worst first.
 * get(): { t, diff: [{ kind, text }] } or null.
 */
function baselineBody(get) {
    return (cv, x, y, w) => {
        const b = get();
        if (!b) {
            UI.wrap(cv, 'A baseline is a snapshot of this car as it is now: the score, the faults of every unit, which units answer, the resting voltage and the car\'s service items. Later this shows only what differs from it.', 17, w)
                .forEach((ln, i) => cv.text(ln, x, y + 20 + i * 28, 17, C.soft, { literal: true }));
            return;
        }
        const rows = b.diff.slice(0, 8);
        rows.forEach((r, i) => {
            const yy = y + 20 + i * 34;
            cv.circle(x + 8, yy - 6, 6, col(r.kind));
            UI.fitText(cv, r.text, x + 28, yy, 17, C.text, { literal: true }, w - 28);
        });
        if (b.diff.length > rows.length) cv.text('and ' + (b.diff.length - rows.length) + ' more', x + 28, y + 20 + rows.length * 34, 15, C.dim, { literal: true });
        if (!rows.length) cv.text('Nothing differs: the car is as it was then.', x, y + 20, 17, C.soft, { literal: true });
        UI.fitText(cv, 'Kept in Health only, never sent. A fault counts as gone only when its unit answered.', x, y + 346, 14, C.dim, { literal: true }, Math.min(w, 560));
    };
}

/* ---------- Share ---------- */

let qrCache = { text: null, q: null };
function share(cv, S, V, A, t) {
    const lw = UI.pw(560);
    UI.card(cv, X0, TOP, lw, UI.hh(), 'Scan with your phone', { info: info('qr') });
    const text = S.report || '';
    if (qrCache.text !== text) {
        let q = null;
        try { q = QR.encode(Buffer.from(text, 'utf8'), { ecl: 'L' }); } catch (e) { q = null; }
        qrCache = { text: text, q: q };
    }
    const q = qrCache.q, box = 320, bx = X0 + (lw - box) / 2, by = TOP + 52;
    cv.roundRect(bx, by, box, box, 18, '#f0f0f0');
    if (q) {
        const m = Math.floor((box - 36) / q.size), ox = bx + Math.floor((box - m * q.size) / 2), oy = by + Math.floor((box - m * q.size) / 2);
        // one rectangle per run of dark modules in a row: far fewer draw calls than one per module
        for (let yy = 0; yy < q.size; yy++) {
            let run = -1;
            for (let xx = 0; xx <= q.size; xx++) {
                const dark = xx < q.size && q.get(xx, yy);
                if (dark && run < 0) run = xx;
                if (!dark && run >= 0) { cv.fillRect(ox + run * m, oy + yy * m, (xx - run) * m, m, '#141414'); run = -1; }
            }
        }
    }
    const rx = X0 + lw + 14, rw = X1 - rx;
    UI.card(cv, rx, TOP, rw, UI.hh(), 'What the report says', { info: info('qr') });
    const lines = text.split('\n').slice(1);
    // the head unit's own address for SSH users: on screen only, never in the report or its QR code (T551, Q62)
    // and who else is on its network with the range a laptop needs (T194): one line under it, the same rule
    const ipLine = NetIp.line(S.ip), netLine = ipLine ? [NetIp.seenLine(S.ipSeen), NetIp.joinLine(S.ip)].filter(Boolean).join('. ') : '';
    // the report's lines share the room above the notes at the bottom: closer together when there are many
    const last = TOP + (netLine ? 300 : ipLine ? 322 : 340), step = lines.length > 1 ? Math.min(30, Math.floor((last - (TOP + 66)) / (lines.length - 1))) : 30;
    lines.forEach((ln, i) => UI.fitText(cv, ln, rx + 20, TOP + 66 + i * step, step < 24 ? 15 : 17, C.text, { literal: true }, rw - 40));
    if (ipLine) UI.fitText(cv, ipLine + ' (on screen only, not in the report)', rx + 20, TOP + (netLine ? 324 : 346), 15, C.dim, { literal: true }, rw - 40);
    if (netLine) UI.fitText(cv, netLine, rx + 20, TOP + 346, 15, C.dim, { literal: true }, rw - 40);
    cv.text(S.savedText || 'Plain text: any phone camera reads it, no app needed. Show it to your mechanic.', rx + 20, TOP + 370, 16, C.dim, { literal: true });
}

/* ---------- How to use, Settings ---------- */

let topics = null;
function helpTopics() {
    if (!topics) topics = T.TOPICS.map((tp) => Object.assign({}, tp, { draw: artFor(tp.art, { art: tp.art }) })).concat([UI.DEMO_TOPIC, UI.REPORT_TOPIC, UI.DATA_TOPIC]);
    return topics;
}

/** Health's own Settings rows (after the Display block, which is the same in every app). */
const APP_ROWS = [
    { key: 'nightly', label: 'Nightly battery check', hint: 'Reads the 12 V resting voltage after the car sleeps', type: 'choice', default: 'on', options: [['on', 'On'], ['off', 'Off']] },
    { key: 'batteryWarn', label: 'Battery warning at', hint: 'Warn when resting voltage stays below', type: 'number', default: 12.4, steps: [11.8, 11.9, 12.0, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6], decimals: 2, unit: 'V' },
    { key: 'tyreWarn', label: 'Tyre warning at', hint: 'Warn when a tyre is this much lower than the others', type: 'number', default: 0.1, steps: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3], decimals: 2, unit: 'bar',
        // shown and stepped in psi when the Units say so, stored in bar (lib/units.js rowIn, T524)
        measure: 'press', shown: { decimals: 1 } },
    E.LIMIT_ROWS.railMax,
    // the one Units choice of every Garage app (lib/units.js, T52)
    UNITS.ROW,
    // pressure (tyres, rail, boost), torque (the rear differential's lock) and the mixture (lambda) as their own
    // choices, shared with every Garage app; stored values stay bar, Nm and lambda (lib/units.js, T719, T245)
    UNITS.PRESS_ROW, UNITS.TORQUE_ROW, UNITS.MIX_ROW,
    { key: 'devPage', label: 'Developer page', hint: 'Compare: what a switch in the car changes, read only', type: 'choice', default: 'off', options: [['off', 'Off'], ['on', 'On']] },
    { key: 'intervals', label: 'Our intervals', hint: 'Oil, plugs, air filter, gearbox oil, coolant', type: 'choice', default: 'strict', options: [['strict', 'Strict'], ['car', 'As the car']] },
];

/** Health's settings rows this car has a use for. */
function appRowsFor(S) {
    const cp = S.caps;
    // Demo car only while the demo is on (D26): with the demo off the car's own engine is used
    return (S.demo ? [E.DEMO_ROW] : []).concat(APP_ROWS.filter((r) => (r.key === 'nightly' || r.key === 'batteryWarn' ? M.has(cp, 'volts') : r.key === 'tyreWarn' ? M.has(cp, 'tpms')
        : r.key === 'intervals' ? M.has(cp, 'speed') || M.has(cp, 'oilKm') || M.has(cp, 'plugKm')
        : r.key === UNITS.TORQUE_KEY ? M.has(cp, 'mdiff') : r.key === UNITS.MIX_KEY ? M.has(cp, 'lambda') : true)));
}

/* ---------- Comfort (T380, T376): read only, on a tap, comfort.js ---------- */

const hexAddr = (a) => '0x' + ('0' + a.toString(16).toUpperCase()).slice(-2);
const hexDid = (d) => ('000' + d.toString(16).toUpperCase()).slice(-4);
const hex2 = (b) => ('0' + b.toString(16).toUpperCase()).slice(-2);
function comfortPage(cv, S, V, A) {
    const c = S.comfort || CF.summary(null, null, null), hh = UI.hh(), gap = 14, U = unitsOf(S.values);
    const tv = (t) => (t == null ? '--' : Math.round(U.temp(t)) + ' ' + U.tempU);
    // what Read asks, listed before the first request (I300), and the Read button
    const w1 = 420;
    UI.card(cv, X0, TOP, w1, hh, 'What Read asks', { info: info('comfort') });
    const label = S.demo ? 'Demo' : c.busy ? 'Reading...' : c.on ? 'Read again' : 'Read', bw = Math.ceil(cv.textWidth(label, 18, { font: 'bold' })) + 48;
    const bx = X0 + w1 - 20 - bw, by = TOP + 14;
    ctlFace(cv, bx, by, bw, 44, 'ctl');
    cv.text(label, bx + bw / 2, by + 29, 18, c.busy || S.demo ? C.dim : C.accent, { font: 'bold', align: 'center', literal: true });
    if (cv.target && !c.busy && !S.demo && A.comfortRead) cv.target(bx, by, bw, 44, A.comfortRead, 'comfortread', 24);
    let y = TOP + 92;
    CF.PLAN.forEach((p) => {
        cv.text(p.unit + ' ' + hexAddr(p.addr), X0 + 20, y, 16, C.text, { font: 'bold', literal: true });
        UI.fitText(cv, '22 ' + p.dids.map(hexDid).join(', '), X0 + 20, y + 20, 13, C.soft, { literal: true }, w1 - 40);
        UI.fitText(cv, p.what, X0 + 20, y + 38, 13, C.dim, { literal: true }, w1 - 40);
        y += 62;
    });
    const sub = S.demo ? 'Demo data: made up, nothing is asked.' : c.at ? 'Read ' + UI.T.hhmm(c.at) + ', the heating every 5 s while this page is shown.' : 'Nothing is asked until you tap Read. Reads only.';
    UI.wrap(cv, sub, 14, w1 - 40).slice(0, 3).forEach((ln, i) => cv.text(ln, X0 + 20, TOP + hh - 52 + i * 18, 14, C.dim, { literal: true }));
    // seat and wheel heating
    const x2 = X0 + w1 + gap, w2 = Math.floor((X1 - x2 - gap) / 2);
    UI.card(cv, x2, TOP, w2, hh, 'Seat and wheel heating', { info: info('comfortHeat') });
    y = TOP + 70;
    const rf = c.refused || {};
    [['Left seat', c.seats.left, c.climate && c.climate.left, c.climate && c.climate.ventLeft, rf.left], ['Right seat', c.seats.right, c.climate && c.climate.right, c.climate && c.climate.ventRight, rf.right]].forEach((r) => {
        const st = r[1], lv = st && st.level != null ? st.level : r[2];
        cv.text(r[0], x2 + 20, y, 17, C.text, { font: 'bold', literal: true });
        cv.text(lv == null ? '--' : lv === 0 ? 'Off' : 'Level ' + lv, x2 + w2 - 20, y, 17, lv ? C.amber : C.dim, { font: 'bold', align: 'right', literal: true });
        const parts = [];
        if (st) parts.push('cushion ' + tv(st.cushion) + (st.cushionPwm != null ? ' at ' + st.cushionPwm + ' %' : ''), 'backrest ' + tv(st.back) + (st.backPwm != null ? ' at ' + st.backPwm + ' %' : ''));
        if (r[3] != null) parts.push('ventilation ' + (r[3] === 0 ? 'off' : 'level ' + r[3]));
        UI.fitText(cv, parts.length ? parts.join(', ') + (st && st.partial ? ' (a short answer: part of it)' : '') : c.asked ? (r[4] != null ? 'unknown: its unit refused (code ' + hex2(r[4]) + '), not proof it is missing' : 'no answer from its unit') : '--', x2 + 20, y + 22, 14, C.soft, { literal: true }, w2 - 40);
        y += 70;
    });
    cv.text('Steering wheel', x2 + 20, y, 17, C.text, { font: 'bold', literal: true });
    UI.fitText(cv, c.wheel ? 'Its record, raw: ' + c.wheel.raw + (c.wheel.changed ? ', changed since the last read' : '') : c.asked ? 'no answer from the body controller' : '--', x2 + 20, y + 22, 14, C.soft, { literal: true }, w2 - 40);
    UI.wrap(cv, 'Left and right are driver and passenger on a left-hand drive car. Read only: Health switches nothing.', 14, w2 - 40).slice(0, 3)
        .forEach((ln, i) => cv.text(ln, x2 + 20, TOP + hh - 52 + i * 18, 14, C.dim, { literal: true }));
    // the DPF's last regenerations, then remote start
    const x3 = x2 + w2 + gap, w3 = X1 - x3, h3 = Math.floor((hh - gap) / 2);
    UI.card(cv, x3, TOP, w3, h3, 'DPF, last regenerations', { info: info('comfortDpf') });
    if (c.dpf && c.dpf.any) {
        c.dpf.km.forEach((k, i) => cv.text(k == null ? '--' : M.distText(k, (S.values || {}).units), x3 + 20 + (i % 3) * Math.floor((w3 - 40) / 3), TOP + 76 + Math.floor(i / 3) * 30, 16, k == null ? C.dim : C.text, { literal: true }));
        const gaps = c.dpfGaps;
        if (gaps.length) UI.fitText(cv, 'Between them ' + gaps.map((d) => M.distText(d, (S.values || {}).units)).join(', ') + ', the newest first', x3 + 20, TOP + 150, 14, C.soft, { literal: true }, w3 - 40);
    } else cv.text(c.dpfNone ? 'This engine unit keeps no DPF record' : c.asked ? 'No value yet' : '--', x3 + 20, TOP + 80, 16, C.dim, { literal: true });
    const y4 = TOP + h3 + gap, h4 = hh - h3 - gap, rm = c.remote;
    UI.card(cv, x3, y4, w3, h4, 'Remote start', { info: info('comfortRes') });
    cv.text(rm.verdict, x3 + 20, y4 + 82, 26, col(rm.color === 'warn' ? 'warm' : rm.color), { font: 'bold', literal: true });
    let yy = y4 + 112;
    rm.lines.forEach((t) => {
        const lines = UI.wrap(cv, t, 14, w3 - 40);
        if (yy + (lines.length - 1) * 18 > y4 + h4 - 10) return;
        lines.forEach((ln, i) => cv.text(ln, x3 + 20, yy + i * 18, 14, C.soft, { literal: true }));
        yy += lines.length * 18 + 6;
    });
}

/* ---------- Compare (T201, T308): the developer page, read only, hunter.js ---------- */

/** A button drawn as Self check's: its label, dim and without a target when off. */
function smallButton(cv, x, y, label, on, fn, key) {
    const bw = Math.ceil(cv.textWidth(label, 17, { font: 'bold' })) + 40;
    ctlFace(cv, x, y, bw, 42, 'ctl');
    cv.text(label, x + bw / 2, y + 28, 17, on ? C.accent : C.dim, { font: 'bold', align: 'center', literal: true });
    if (on && fn && cv.target) cv.target(x, y, bw, 42, fn, key, 20);
    return bw;
}
const shortVal = (v) => (v === null ? 'null' : typeof v === 'string' ? v : String(v));
function comparePage(cv, S, V, A) {
    const h = S.hunter || {}, hh = UI.hh(), gap = 14, live = !S.demo;
    const w1 = Math.floor((X1 - X0 - gap) * 0.55), x2 = X0 + w1 + gap, w2 = X1 - x2;
    // Signal Hunter: Start or Stop, Mark, what changed around the mark
    UI.card(cv, X0, TOP, w1, hh, 'Signal Hunter', { info: info('hunter') });
    let bx = X0 + 20;
    bx += smallButton(cv, bx, TOP + 52, h.running ? 'Stop' : 'Start', live, A.hunterRun, 'hunterrun') + 12;
    smallButton(cv, bx, TOP + 52, 'Mark', live && h.running && !h.quiet, A.hunterMark, 'huntermark');
    const st = !h.running ? 'Tap Start, keep still 10 s, do something in the car, then tap Mark.'
        : h.quiet ? 'Keep still: learning the noise, ' + h.quietLeft + ' s'
            : h.fields + ' fields, ' + h.noise + ' change by themselves' + (h.marks ? ', ' + h.marks + ' marks' : '');
    UI.fitText(cv, st, X0 + 20, TOP + 122, 15, C.soft, { literal: true }, w1 - 40);
    let y = TOP + 156;
    const ch = h.changes;
    if (ch) {
        cv.text(ch.list.length ? 'Changed around the last mark' + (ch.waiting ? ', still watching' : '') : ch.waiting ? 'Nothing yet, still watching' : 'Nothing changed around the mark', X0 + 20, y, 15, C.dim, { font: 'bold', literal: true });
        y += 26;
        ch.list.forEach((c) => {
            if (y > TOP + hh - 16) return;
            const at = (c.at >= 0 ? '+' : '') + (c.at / 1000).toFixed(1) + ' s';
            UI.fitText(cv, c.key, X0 + 20, y, 14, C.text, { literal: true }, w1 - 330);
            UI.fitText(cv, shortVal(c.from) + ' to ' + shortVal(c.to), X0 + w1 - 300, y, 14, C.amber, { literal: true }, 220);
            cv.text(at, X0 + w1 - 20, y, 13, C.dim, { align: 'right', literal: true });
            y += 21;
        });
        if (ch.more && y <= TOP + hh - 16) cv.text('and ' + ch.more + ' more', X0 + 20, y, 13, C.dim, { literal: true });
    }
    // the body controller finder: LIN modules, Learn, snapshots ON and OFF
    UI.card(cv, x2, TOP, w2, hh, 'Body controller', { info: info('finder') });
    bx = x2 + 20;
    bx += smallButton(cv, bx, TOP + 52, h.learning ? 'Pause learn' : h.learnDone ? 'Learn again' : 'Learn', live && h.running, A.learn, 'learn') + 10;
    bx += smallButton(cv, bx, TOP + 52, 'ON', live && h.running && h.at != null, () => A.snap('on'), 'snapon') + 10;
    bx += smallButton(cv, bx, TOP + 52, 'OFF', live && h.running && h.at != null, () => A.snap('off'), 'snapoff') + 10;
    smallButton(cv, bx, TOP + 52, 'Clear', live && (h.snaps.on || h.snaps.off), A.snapClear, 'snapclear');
    UI.fitText(cv, 'Learn ' + Math.round((h.learn || 0) * 100) + ' %, ' + (h.learned || 0) + ' found' + (h.absent && h.absent.length ? ', no answer from ' + h.absent.map(hexAddr).join(', ') : '')
        + '. Snapshots ON ' + h.snaps.on + ' of 2, OFF ' + h.snaps.off + ' of 2', x2 + 20, TOP + 122, 14, C.soft, { literal: true }, w2 - 40);
    y = TOP + 156;
    Object.keys(h.lin || {}).filter((k) => /^40:(DA5F|E3D1)$/.test(k)).forEach((k) => {
        UI.fitText(cv, k + '  ' + h.lin[k], x2 + 20, y, 13, C.dim, { literal: true }, w2 - 40);
        y += 20;
    });
    y += 8;
    if (h.found) {
        cv.text(h.found.length ? 'Differs between ON and OFF' : 'Nothing differs between ON and OFF', x2 + 20, y, 15, C.dim, { font: 'bold', literal: true });
        y += 24;
        h.found.forEach((f) => {
            if (y > TOP + hh - 30) return;
            cv.text(f.key, x2 + 20, y, 14, C.text, { font: 'bold', literal: true });
            UI.fitText(cv, 'ON ' + f.on, x2 + 120, y, 13, C.amber, { literal: true }, w2 - 140);
            UI.fitText(cv, 'OFF ' + f.off, x2 + 120, y + 18, 13, C.soft, { literal: true }, w2 - 140);
            y += 42;
        });
    } else cv.text('Two snapshots with it ON, two with it OFF, then the difference shows here.', x2 + 20, y, 14, C.dim, { literal: true });
}

/* ---------- Rules (T5, the Watchdog folded into Health): watch.js ---------- */

const RULE_COL = { off: 'dim', 'no value': 'dim', armed: 'ok', waiting: 'warm', firing: 'bad', cooldown: 'warm' };
const RULE_WORD = { off: 'OFF', 'no value': 'NO VALUE', armed: 'WATCHING', waiting: 'HOLDING', firing: 'FIRED', cooldown: 'RESTING' };
function rulesPage(cv, S, V, A) {
    const w = S.watch || WR.demo(Date.now()), hh = UI.hh(), gap = 14, U = unitsOf(S.values), live = !S.demo;
    const w1 = Math.floor((X1 - X0 - gap) * 0.64), x2 = X0 + w1 + gap, w2 = X1 - x2;
    UI.card(cv, X0, TOP, w1, hh, 'Rules', { info: info('rules') });
    const rowH = Math.max(40, Math.floor((hh - 64) / WR.N));
    w.rules.forEach((r, i) => {
        const y = TOP + 56 + i * rowH, st = (w.states && w.states[i]) || { state: r.on ? 'armed' : 'off' };
        const tap = (what) => (live && A.rule ? () => A.rule(i, what) : null);
        checkBox(cv, X0 + 16, y + 2, r.on);
        if (cv.target && tap('on')) cv.target(X0 + 10, y - 4, 40, rowH - 4, tap('on'), 'rule|on|' + i, 8);
        const d = WR.byKey(r.value);
        cv.text(d.name, X0 + 56, y + 21, 16, r.on ? C.text : C.dim, { font: 'bold', literal: true });
        if (cv.target && tap('value')) cv.target(X0 + 52, y - 4, 170, rowH - 4, tap('value'), 'rule|value|' + i, 8);
        cv.text(r.cmp, X0 + 232, y + 21, 15, C.soft, { literal: true });
        if (cv.target && tap('cmp')) cv.target(X0 + 226, y - 4, 64, rowH - 4, tap('cmp'), 'rule|cmp|' + i, 8);
        chev(cv, X0 + 304, y + 15, 14, 'left', live ? C.accent : C.dim);
        cv.text(WR.shown(r.value, r.thr, U), X0 + 372, y + 21, 16, C.text, { font: 'bold', align: 'center', literal: true });
        chev(cv, X0 + 440, y + 15, 14, 'right', live ? C.accent : C.dim);
        if (cv.target && tap('lower')) cv.target(X0 + 290, y - 4, 30, rowH - 4, tap('lower'), 'rule|lower|' + i, 8);
        if (cv.target && tap('higher')) cv.target(X0 + 426, y - 4, 30, rowH - 4, tap('higher'), 'rule|higher|' + i, 8);
        cv.text(r.hold ? 'for ' + r.hold + ' s' : 'at once', X0 + 470, y + 21, 15, C.soft, { literal: true });
        if (cv.target && tap('hold')) cv.target(X0 + 464, y - 4, 80, rowH - 4, tap('hold'), 'rule|hold|' + i, 8);
        const now = w.values ? WR.shown(r.value, w.values[r.value], U) : '--';
        cv.text(RULE_WORD[st.state] || '', X0 + w1 - 20, y + 14, 12, col(RULE_COL[st.state] || 'dim'), { font: 'bold', align: 'right', spacing: 1, literal: true });
        cv.text(now, X0 + w1 - 20, y + 32, 13, C.dim, { align: 'right', literal: true });
    });
    // what fired, the newest first
    UI.card(cv, x2, TOP, w2, hh, w.unseen ? 'Fired, ' + w.unseen + ' new' : 'Fired', { info: info('rulesFired') });
    if (live && w.events.length && A.rulesClear) {
        const bw = Math.ceil(cv.textWidth('Clear', 16, { font: 'bold' })) + 36, bx = x2 + w2 - 20 - bw;
        ctlFace(cv, bx, TOP + 12, bw, 38, 'ctl');
        cv.text('Clear', bx + bw / 2, TOP + 37, 16, C.accent, { font: 'bold', align: 'center', literal: true });
        if (cv.target) cv.target(bx, TOP + 12, bw, 38, A.rulesClear, 'rulesclear', 16);
    }
    if (!w.events.length) { cv.text('Nothing fired yet.', x2 + 20, TOP + 80, 16, C.dim, { literal: true }); return; }
    let y = TOP + 78;
    w.events.forEach((e, k) => {
        if (y > TOP + hh - 14) return;
        const r = { value: e.key, cmp: e.cmp, thr: e.thr, hold: e.hold };
        cv.text(M.dateText(e.at) + ', ' + UI.T.hhmm(e.at), x2 + 20, y, 13, k < w.unseen ? C.amber : C.dim, { literal: true });
        UI.fitText(cv, WR.text(r, U) + ': ' + WR.shown(e.key, e.value, U), x2 + 20, y + 19, 14, C.text, { literal: true }, w2 - 40);
        y += 46;
    });
}

/* ---------- Diagnose (T5, the Diagnose app folded into Health): diagnose.js ---------- */

const DIAG_COL = { off: 'dim', learning: 'warm', ok: 'ok', odd: 'bad' };
const DIAG_WORD = { off: 'NOT NOW', learning: 'LEARNING', ok: 'USUAL', odd: 'OFF ITS LINE' };
/* A check's value in the user's units: the y of the check. */
function diagValue(id, v, U) {
    if (typeof v !== 'number') return '--';
    if (id === 'pull' || id === 'steer') return (Math.abs(v) < 0.005 ? 0 : v).toFixed(2) + ' g';
    if (id === 'ratio') return Math.round(v) + ' rpm';
    if (id === 'boost') return U.press(v).toFixed(U.pressD) + ' ' + U.pressU;
    if (id === 'warm') return Math.round(U.temp(v)) + ' ' + U.tempU;
    return String(Math.round(v * 100) / 100);
}
/* A condition in the user's units: "80 °C coolant" and "60 km/h" are kept in metric. */
function diagBucket(b, U) {
    const m = /^(-?\d+) (°C coolant|km\/h)$/.exec(String(b || ''));
    if (!m) return String(b || '');
    return m[2] === 'km/h' ? Math.round(U.speed(Number(m[1]))) + ' ' + U.speedU : Math.round(U.temp(Number(m[1]))) + ' ' + U.tempU + ' coolant';
}
function diagBtn(cv, x, y, label, fn, id) {
    const bw = Math.ceil(cv.textWidth(label, 16, { font: 'bold' })) + 36;
    ctlFace(cv, x, y, bw, 38, 'ctl');
    cv.text(label, x + bw / 2, y + 25, 16, fn ? C.accent : C.dim, { font: 'bold', align: 'center', literal: true });
    if (cv.target && fn) cv.target(x, y, bw, 38, fn, id, 16);
    return bw;
}
function diagPage(cv, S, V, A) {
    const g = S.diag || (S.demo ? DG.demoDiag(Date.now()).view(Date.now()) : null), hh = UI.hh(), gap = 14, U = unitsOf(S.values), live = !S.demo;
    const w1 = Math.floor((X1 - X0 - gap) * 0.56), x2 = X0 + w1 + gap, w2 = X1 - x2;
    UI.card(cv, X0, TOP, w1, hh, 'Diagnose', { info: info('diag') });
    if (!g) { cv.text('Starts with the engine.', X0 + 20, TOP + 80, 16, C.dim, { literal: true }); return; }
    // the checks right now: what is compared with what, in which condition, and how far from usual
    const rowH = Math.max(44, Math.floor((hh - 124) / g.checks.length));
    g.checks.forEach((c, i) => {
        const y = TOP + 56 + i * rowH;
        cv.text(c.name, X0 + 20, y + 16, 16, c.level === 'off' ? C.dim : C.text, { font: 'bold', literal: true });
        const needs = { pull: 'driving in a gear with load', ratio: 'driving in a gear', boost: 'load over 1500 rpm', warm: 'the engine running',
            steer: 'over ' + Math.round(U.speed(30)) + ' ' + U.speedU + ' with the steering angle' };
        const now = c.level === 'off' ? 'Waits for ' + needs[c.id] : diagBucket(c.bucket, U) + ': now ' + diagValue(c.id, c.actual, U) + (c.level === 'learning' ? ', ' + c.n + ' of ' + DG.LEARN_N + ' learned' : ', usually ' + diagValue(c.id, c.expected, U));
        UI.fitText(cv, now, X0 + 20, y + 36, 13, C.soft, { literal: true }, w1 - 200);
        cv.text(DIAG_WORD[c.level] || '', X0 + w1 - 20, y + 16, 12, col(DIAG_COL[c.level] || 'dim'), { font: 'bold', align: 'right', spacing: 1, literal: true });
        if (c.z != null) cv.text((c.z >= -0.05 ? '+' + Math.abs(c.z).toFixed(1) : c.z.toFixed(1)) + ' spreads', X0 + w1 - 20, y + 36, 13, C.dim, { align: 'right', literal: true });
    });
    // what the driver can do: keep a moment, call now healthy, a garage test
    const by = TOP + hh - 54;
    let bx = X0 + 20;
    bx += diagBtn(cv, bx, by, 'Freeze', live && A.diagFreeze ? A.diagFreeze : null, 'diag|freeze') + 12;
    bx += diagBtn(cv, bx, by, 'Save as healthy', live && A.diagHealthy ? A.diagHealthy : null, 'diag|healthy') + 12;
    diagBtn(cv, bx, by, g.test ? 'Stop test, ' + g.test.points + ' points' : 'Start test', live && A.diagTest ? A.diagTest : null, 'diag|test');
    // what was found, newest first, and the findings in plain words
    UI.card(cv, x2, TOP, w2, hh, 'Found', { info: info('diagFound') });
    let y = TOP + 72;
    const fl = g.findings.slice(0, 3);
    // a long finding takes two lines (fitText wraps it)
    fl.forEach((f) => { UI.fitText(cv, f.text, x2 + 20, y, 14, col(f.level), { literal: true }, w2 - 40); y += cv.textWidth(f.text, 14) > w2 - 40 ? 44 : 24; });
    if (fl.length) y += 12;
    if (!g.caught.length) {
        cv.text(g.learning ? 'Learning how this car usually behaves.' : 'Nothing off its usual line yet.', x2 + 20, y + 8, 16, C.dim, { literal: true });
        return;
    }
    g.caught.forEach((c) => {
        if (y > TOP + hh - 40) return;
        const rep = c.times >= 3 || c.repeat;
        cv.text(M.dateText(c.t) + ', ' + UI.T.hhmm(c.t), x2 + 20, y, 13, C.dim, { literal: true });
        if (rep) cv.text('REPEATS', x2 + w2 - 20, y, 12, col('bad'), { font: 'bold', align: 'right', spacing: 1, literal: true });
        UI.fitText(cv, c.name + ', ' + diagBucket(c.bucket, U) + (c.check === 'freeze' ? '' : ', ' + Math.abs(c.peakZ).toFixed(1) + ' spreads ' + (c.peakZ < 0 ? 'under' : 'over')), x2 + 20, y + 19, 14, C.text, { literal: true }, w2 - 40);
        // the first check off its line is the strongest sign; a value that moved before it may be the cause, or just driving
        const at = (m) => ' (' + (m.at / 1000).toFixed(1) + ' s)', ck = c.movers.filter((m) => m.kind === 'check' && m.at <= 500)[0];
        const pre = c.movers.filter((m) => m.kind === 'channel' && m.at <= (ck ? ck.at : 500))[0];
        const line = (ck ? 'First: ' + DG.moverName(ck) + at(ck) : '') + (pre ? (ck ? '. Before it: ' : 'First: ') + DG.moverName(pre) + at(pre) : '');
        if (line) UI.fitText(cv, line, x2 + 20, y + 37, 13, C.soft, { literal: true }, w2 - 40);
        y += line ? 62 : 46;
    });
}

/* ---------- one frame ---------- */

const PAGES = [overview, faults, battery, service, tyres, fluids, history, share, engine, driveCheck, eventsPage, chargingPage, headUnit, selfCheckPage, gearboxPage, comfortPage, comparePage, rulesPage, diagPage];

/** Records one frame of Health on cv. t: seconds (for the animations). */
function draw(cv, S, V, A, t) {
    setEngine(S.engine);
    if (V.mode === 'help') {
        UI.howToUse(cv, helpTopics(), V.helpSel || 0, t, { title: 'HEALTH', onSelect: A.helpTopic, onBack: A.back, onSettings: A.settings });
    } else if (V.mode === 'settings' && V.report && V.report.active()) {
        UI.reportPage(cv, V.report, t, { title: 'HEALTH', onHelp: () => { V.report.close(); A.help(); } });
    } else if (V.mode === 'settings') {
        UI.settingsPage(cv, appRowsFor(S), V.values || {}, A.setting, { title: 'HEALTH', appLabel: 'Health', onBack: A.back, onHelp: A.help,
            onReport: V.report ? () => V.report.open() : null, onLog: V.report ? () => V.report.openLog() : null });
    } else {
        if (!S.caps) S.caps = M.ALL_CAPS;
        if (!S.cards) S.cards = overviewCards(S);
        if (M.pagesFor(S.caps, S).indexOf(V.page) < 0) V.page = 0;
        if (V.page === 1 && V.mem && !memsFor(S).some((m) => m[0] === V.mem)) V.mem = 'fault';
        frame(cv, S, V, A);
        PAGES[V.page || 0](cv, S, V, A, t);
    }
    if (V.dialog) UI.dialog(cv, V.dialog.d, t, { a: V.dialog.a == null ? 1 : V.dialog.a });
    UI.overlay(cv, t);
}

module.exports = { draw, TABS, APP_ROWS, appRowsFor, overviewCards, addPartBody, modsBody, baselineBody, tyreSetsBody, clearDialog, clearedText, info, helpTopics, MEMS };
