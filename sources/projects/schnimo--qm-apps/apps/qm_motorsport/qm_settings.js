'use strict';
/**
 * qm_settings.js - the Queensland Motorsport settings page: the app's settings (app.json, through the kit's
 * Settings: schema, shown, display, set) in the app's own look, opened from the page menu's SETTINGS.
 *
 *   Groups down the left; the open group's settings as cards on the right, a page of them at a time (‹ ›).
 *   A card: tap the left part for the previous value, the rest for the next (a switch just flips).
 *   Ambient light: the colours as swatches, a tap picks one and shows it in the cabin for a few seconds.
 *   Datalogger: the channels to record as switches (the logger's own list), with the logger's settings.
 *   System: "Kit settings" opens the kit's own list (settings history, QR log, reset).
 *
 *   drawSettings(cv, t, G, ui, lay)
 *     ui = { settings, state: { group, page }, logger, ambient, openKit() }, lay = { W, bottom, offX }
 */
const GOLD = '#f5b814', CREAM = '#f4f0e6', DIM = '#9ea2a9', CARD = '#1a1d21';

/** Which group each setting is in (app.json's own "group", else this), in the order shown. */
const ORDER = ['Display', 'Units', 'Engine & gauges', 'Exhaust & Tune', 'Steering wheel', 'Running on the car', 'Datalogger', 'Pull Report', 'Cluster & HUD', 'Ambient light', 'Cabin light', 'Tiles', 'Fuel mix', 'System'];
const GROUP_OF = {
    page: 'Display', theme: 'Display', Screen: 'Display',
    tempUnit: 'Units', pressUnit: 'Units', speedUnit: 'Units', powerUnit: 'Units', torqueUnit: 'Units',
    engine: 'Engine & gauges', redline: 'Engine & gauges', rpmScale: 'Engine & gauges', boostMax: 'Engine & gauges', boostSource: 'Engine & gauges',
    maxPower: 'Engine & gauges', powerSource: 'Engine & gauges', maxTorqueKgm: 'Engine & gauges', coldZone: 'Engine & gauges', oilWarn: 'Engine & gauges',
    peaks: 'Engine & gauges', peakHold: 'Engine & gauges', flipLong: 'Engine & gauges', programSteady: 'Engine & gauges', xdrive: 'Engine & gauges',
    flexBlend: 'Fuel mix', tankSize: 'Fuel mix', e85Share: 'Fuel mix', pumpShare: 'Fuel mix',
    layout: 'System', renderer: 'System', demo: 'System', advanced: 'System', speedRate: 'System',
};
/**
 * The ambient menu's numbered colours as swatches: a typical BMW order, only a guide (which colour a number is
 * depends on the car), so a tap also shows the real one in the cabin.
 */
const SWATCH = ['#ff8a1e', '#ffd21e', '#8ee03c', '#28d7a0', '#2ec9ff', '#2f6bff', '#8a52ff', '#d24bff', '#ff4fa3', '#ff2a2a', '#c8874a', '#f4f4f4'];

/*
 * What the owner sees (0.37): fewer groups with plain names, the everyday switches together in "Quick settings",
 * and the rarely touched ones (EXPERT) only after "Show all settings" (the setting "advanced"; a card at the end of
 * each group that has some hidden says how many and flips it). Each setting keeps its app.json group (oldGroupOf):
 * the special cards (colour swatches, the cabin light's zones, the logger's channels, status lines) still go by that.
 */
const SHOWN = ['Quick settings', 'Screen & units', 'Exhaust & tune', 'Steering wheel', 'Live view', 'Gauges', 'Page tiles', 'Cluster', 'HUD', 'Boost light', 'Cabin light', 'Light show', 'Recording', 'Fuel mix', 'Car & safety', 'System'];
/** one line under each group's title: what is in it, in plain words */
const DESC = {
    'Quick settings': 'Everyday switches in one place',
    'Screen & units': 'Look, start page, units, screen',
    'Exhaust & tune': 'Exhaust flap, MHD maps, Max Cooling',
    'Steering wheel': 'Hold cruise Cancel for a shortcut',
    'Live view': 'Your car\'s turbo and port set-up',
    'Gauges': 'Redline, scales, power, torque, peaks',
    'Page tiles': 'Tiles on Thermals and Fuel & ignition',
    'Cluster': 'Widget, design, warnings',
    'HUD': 'Head-up display (experimental)',
    'Boost light': 'Ambient light follows boost and revs',
    'Cabin light': 'Ambient colour, zones, modes',
    'Light show': 'Light shows · private property only',
    'Recording': 'Logger, auto-record, Pull Report',
    'Fuel mix': 'E85 blend calculator',
    'Car & safety': 'Stop all, OBD sharing, running apps',
    'System': 'Demo, renderer, kit settings',
};
const NEW_OF = {
    'Display': 'Screen & units', 'Screen': 'Screen & units', 'Units': 'Screen & units',
    'Engine & gauges': 'Gauges', 'Tiles': 'Page tiles', 'Live view': 'Live view',
    'Exhaust & Tune': 'Exhaust & tune', 'Steering wheel': 'Steering wheel',
    'Datalogger': 'Recording', 'Pull Report': 'Recording',
    'Ambient light': 'Boost light', 'Cabin light': 'Cabin light', 'Fuel mix': 'Fuel mix',
    'Running on the car': 'Car & safety', 'System': 'System',
};
const NEW_OF_KEY = {
    hud: 'HUD', hudShift: 'HUD', hudBoost: 'HUD', hudTemps: 'HUD', hudLogo: 'HUD', hudGrow: 'HUD',
    obdShare: 'Car & safety', obdStopOthers: 'Car & safety', statsShare: 'Car & safety',
    lightsEnable: 'Light show', lightsRest: 'Light show', lightsBudget: 'Light show',
};
/** the everyday switches, in this order */
const QUICK = ['clusterWidget', 'clusterTheme7', 'hud', 'arm', 'tuner', 'wheelHold', 'wheelAction', 'portInjection', 'ambientBoost', 'cabinMode', 'logAuto', 'pullCoach', 'speedUnit', 'demo'];
/** shown only with "Show all settings" on */
const EXPERT = ['renderer', 'speedRate', 'layout', 'logoSweep', 'programSteady', 'flipLong', 'peakHold', 'boostSource', 'powerSource', 'maxTorqueKgm', 'rpmScale',
    'platform', 'closeLimit', 'flapHandback', 'lightsRest', 'lightsBudget', 'clusterMode', 'clusterLayout', 'clusterBg', 'hudGrow', 'cabinOrder', 'cabinSpeed',
    'logAutoRpm', 'obdStopOthers', 'ambientFrom'];

let OFFX = 0;
const oldGroupOf = (s) => GROUP_OF[s.key] || GROUP_OF[s.group] || s.group || 'System';
const groupOf = (s) => (s.key === 'clusterWidget' || /^cluster|^popup|^boostFx$/.test(s.key) ? (NEW_OF_KEY[s.key] || 'Cluster') : NEW_OF_KEY[s.key] || NEW_OF[oldGroupOf(s)] || 'System');
const STATS_ON = !!require('./qm_checkin').STATS_URL;
const expertHidden = (ui, s) => EXPERT.indexOf(s.key) >= 0 && ui.settings.get('advanced') !== true;
function fit(cv, s, size, w, opt) {
    if (cv.textWidth(s, size, opt) <= w) return s;
    while (s.length > 3 && cv.textWidth(s + '...', size, opt) > w) s = s.slice(0, -1);
    return s + '...';
}
function target(cv, x, y, w, h, run, key, r, sl, mark, sel) { if (typeof cv.target === 'function') cv.target(x + OFFX, y, w, h, run, key, r == null ? 6 : r, sl, mark, sel); }
function panel(cv, x, y, w, h) {
    const k = 22;
    if (require('./qm_mglass').glass(cv, x, y, w, h, k)) return;     // M Sport: deep-blue glass
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function arrowBtn(cv, x, y, s, dir, on, run, key) {
    cv.quad([[x + 8, y], [x + s + 8, y], [x + s, y + s], [x, y + s]], on ? '#2a2d33' : '#191b1f');
    const cx = x + s / 2 + 4, cy = y + s / 2, c = on ? CREAM : '#4a4e55';
    cv.polyline(dir < 0 ? [[cx + 5, cy - 9], [cx - 5, cy], [cx + 5, cy + 9]] : [[cx - 5, cy - 9], [cx + 5, cy], [cx - 5, cy + 9]], 3, c);
    if (on) target(cv, x, y, s + 8, s, run, key, 6, 8);
}
/** what a locked card waits on, e.g. "Needs Cluster widget: On" */
function needText(c) {
    const want = [].concat(c.s.when[c.pre.key])[0], o = (c.pre.options || []).find((q) => q[0] === want);
    return 'Needs ' + c.pre.label + ': ' + (o ? o[1] : want === true ? 'On' : String(want));
}
/** previous value of a choice / number setting (the kit only has next: cycle) */
function prev(settings, s) {
    if (s.type === 'bool') return settings.set(s.key, !settings.get(s.key), 'user');
    const list = s.type === 'choice' ? s.options.map((o) => o[0]) : (s.steps || []);
    if (!list.length) return;
    const i = list.indexOf(settings.get(s.key));
    settings.set(s.key, list[(i - 1 + list.length) % list.length], 'user');
}

/** The cards of a group: settings, plus the logger's channels (Datalogger) and the kit's own list (System). */
function cards(ui, groupShown) {
    const st = ui.settings, out = [], quick = groupShown === 'Quick settings';
    let hidden = 0;
    const schema = quick ? QUICK.map((k) => (st.schema || []).filter((x) => x.key === k)[0]).filter(Boolean) : (st.schema || []);
    schema.forEach((s) => {
        if (s.hidden || (!quick && groupOf(s) !== groupShown)) return;
        if (s.key === 'statsShare' && !STATS_ON) return;        // (no counter set up yet: the switch would do nothing)
        // the iDrive 7 cluster design: not on iDrive 8 (no such cluster there); in Quick settings on iDrive 7, and
        // wherever it is on, so it can always be switched back to the car's own cluster
        if (s.key === 'clusterTheme7') {
            const kind = ui.clusterKind ? ui.clusterKind() : '', on = (st.get('clusterTheme7') || 'car') !== 'car';
            if (kind === 'id8' && !on) return;
            if (quick && kind !== 'id7' && !on) return;
        }
        // a setting that waits on another (app.json "when"): shown locked, saying which one to set first, so every
        // function can be found; a tap opens that one
        if (typeof st.shown === 'function' && !st.shown(s)) {
            if (!s.when) return;
            const k = Object.keys(s.when)[0], pre = (st.schema || []).find((x) => x.key === k);
            if (pre && !expertHidden(ui, s)) out.push({ kind: 'locked', s, pre });
            else if (pre) hidden++;
            return;
        }
        if (!quick && expertHidden(ui, s)) { hidden++; return; }
        const group = quick ? '' : oldGroupOf(s);
        if (/Colour$/.test(s.key) && group === 'Ambient light') out.push({ kind: 'colour', s });
        else if (group === 'Cabin light' && /^cabin(Colour|Colour2|Dash|Doors|Floor|Console)$/.test(s.key)) {
            // only the colours the mode uses (colour 1, colour 2 for the fade, the four zones for zones)
            const m = ui.settings.get('cabinMode') || 'off';
            const use = s.key === 'cabinColour' ? /^(solid|breathing|fade|wave|flash|boost)$/.test(m) : s.key === 'cabinColour2' ? m === 'fade' : m === 'zones';
            if (use) out.push({ kind: 'colour', s, cabin: true });
        } else if (group === 'Cabin light' && s.key !== 'cabinMode' && s.key !== 'cabinXmas' && s.key !== 'cabinOrder' && (ui.settings.get('cabinMode') || 'off') === 'off') { /* off: only the mode (and the easter egg's switch) */ }
        else if (group === 'Cabin light' && s.key === 'cabinShift' && ui.settings.get('cabinMode') !== 'boost') { /* boost mode only */ }
        else if (group === 'Cabin light' && s.key === 'cabinSpeed' && /^(off|solid|zones|boost)$/.test(ui.settings.get('cabinMode') || 'off')) { /* moving modes only */ }
        else out.push({ kind: 'set', s });
    });
    const group = groupShown;
    if (group === 'Boost light' && ui.ambient && ui.ambient.state) out.unshift({ kind: 'status' });
    if (group === 'Cabin light' && ui.cabin) out.unshift({ kind: 'cabin' });
    // the light modules found, by name and code (last: an owner can photograph it for a car QM has no names for)
    if (group === 'Cabin light' && ui.cabin && ui.cabin.found && ui.cabin.found().length) out.push({ kind: 'cabinlist' });
    if ((group === 'Cluster' || group === 'HUD') && ui.cluster) out.unshift({ kind: 'cluster' });
    // the steering-wheel shortcut's line just before its settings, once it is on
    if (group === 'Steering wheel' && ui.wheel && ui.settings.get('wheelHold') && ui.settings.get('wheelHold') !== 'off') {
        const i = out.findIndex((c) => c.s && c.s.key === 'wheelHold');
        out.splice(i < 0 ? out.length : i + 1, 0, { kind: 'wheel' });
    }
    // Running on the car (qm_running.js): Stop all's state first, then every app and tool, running ones first
    if (group === 'Car & safety' && ui.running) {
        out.unshift({ kind: 'runhead' });
        const r = ui.running();
        r.apps.forEach((it) => out.push({ kind: 'run', it, tool: false }));
        r.tools.forEach((it) => out.push({ kind: 'run', it, tool: true }));
    }
    if (group === 'Recording' && ui.logger) {
        ui.logger.allChannels().forEach((c) => out.push({ kind: 'chan', key: c[0], label: 'Record ' + c[1] }));
    }
    if (group === 'System' && ui.openKit) out.push({ kind: 'kit' });
    // the rarely touched ones: how many are hidden here, and the switch to show them
    if (hidden) out.push({ kind: 'more', n: hidden });
    else if (!quick && ui.settings.get('advanced') === true && schema.some((x) => groupOf(x) === group && EXPERT.indexOf(x.key) >= 0)) out.push({ kind: 'more', n: 0 });
    return out;
}

function drawSwitch(cv, x, y, on) {
    cv.roundRect(x, y, 56, 28, 14, on ? GOLD : '#30343b');
    cv.circle(on ? x + 42 : x + 14, y + 14, 10, on ? '#111111' : '#9ea2a9');
}

function drawSettings(cv, t, G, ui, lay) {
    lay = lay || {};
    OFFX = lay.offX || 0;
    const st = ui.settings, S = ui.state, W = lay.W || 1600, top = G.TOP + 18, bot = (lay.bottom || G.BOTTOM) - 8;
    if (SHOWN.indexOf(S.group) < 0) S.group = SHOWN[0];
    const groups = SHOWN.filter((g) => cards(ui, g).length > 0);

    /* ---- groups ---- */
    const gx = 24, gw = 250, gh = Math.min(50, (bot - top - 30) / groups.length);
    panel(cv, gx, top, gw, bot - top);
    groups.forEach((g, i) => {
        const y = top + 15 + i * gh, on = g === S.group;
        if (on) { cv.fillRect(gx, y + 4, 4, gh - 8, '#2f74ff'); cv.fillRect(gx + 4, y + 4, gw - 22, gh - 8, [47, 116, 255, 46]); }
        cv.text(g.toUpperCase(), gx + 24, y + gh / 2 + 6, 16, on ? '#ffffff' : '#9fb0cc', { font: 'bold', spacing: 0.2 });
        target(cv, gx + 4, y + 4, gw - 16, gh - 8, () => { S.group = g; S.page = 0; S.pick = null; }, 'set.g.' + i, 6, 0, null, on);
    });

    /* ---- the group's cards ---- */
    const rx = gx + gw + 24, rw = W - 24 - rx;
    panel(cv, rx, top, rw, bot - top);
    cv.text(S.group.toUpperCase(), rx + 26, top + 42, 28, CREAM, { font: 'bold', spacing: 0.1 });
    if (DESC[S.group]) cv.text(fit(cv, DESC[S.group], 15, rw - 260, {}), rx + 26, top + 66, 15, DIM);
    const list = cards(ui, S.group);
    const cx0 = rx + 24, cy0 = top + 80, cw = (rw - 48 - 14) / 2, ch = 62, gap = 10;
    const rowsFit = Math.max(1, Math.floor((bot - 14 - cy0 + gap) / (ch + gap)));
    // lay the cards out in pages: a colour card takes a whole row and two rows' height
    const pages = [[]];
    let row = 0, col = 0;
    list.forEach((c) => {
        const big = c.kind === 'colour' || c.kind === 'status' || c.kind === 'cluster' || c.kind === 'cabin' || c.kind === 'cabinlist' || c.kind === 'runhead' || c.kind === 'run' || c.kind === 'wheel', need = c.kind === 'colour' ? 2 : c.kind === 'cabinlist' ? 3 : 1;
        if (big && col) { row++; col = 0; }
        if (row + need > rowsFit) { pages.push([]); row = 0; col = 0; }
        pages[pages.length - 1].push({ c, row, col, big });
        if (big) { row += need; col = 0; } else if (++col > 1) { col = 0; row++; }
    });
    S.page = Math.max(0, Math.min(pages.length - 1, S.page || 0));
    if (pages.length > 1 && !S.pick) {
        cv.text((S.page + 1) + ' / ' + pages.length, rx + rw - 140, top + 40, 16, DIM, { align: 'right', font: 'bold' });
        arrowBtn(cv, rx + rw - 126, top + 16, 40, -1, S.page > 0, () => { S.page--; }, 'set.prev');
        arrowBtn(cv, rx + rw - 74, top + 16, 40, 1, S.page < pages.length - 1, () => { S.page++; }, 'set.next');
    }
    const amb = ui.ambient && ui.ambient.state ? ui.ambient.state() : null;
    if (!S.pick) pages[S.page].forEach((p, i) => {
        const c = p.c, x = cx0 + p.col * (cw + 14), y = cy0 + p.row * (ch + gap), w = p.big ? rw - 48 : cw, h = c.kind === 'colour' ? ch * 2 + gap : c.kind === 'cabinlist' ? ch * 3 + gap * 2 : ch;
        cv.fillRect(x, y, w, h, CARD);
        if (c.kind === 'status') {      // the boost light's state: does the car's light answer, do colours go through
            const st2 = amb ? amb.status : '', ok = /^Connected/.test(st2);
            cv.fillRect(x, y, 3, h, ok ? '#3ddc84' : /refuses|doesn/.test(st2) ? '#ff7a1a' : DIM);
            cv.text('BOOST LIGHT STATUS', x + 18, y + 22, 13, DIM, { font: 'bold', spacing: 0.25 });
            cv.text(fit(cv, st2 || '', 16, w - 36, {}), x + 18, y + 47, 16, ok ? CREAM : '#ffb27a');
            return;
        }
        if (c.kind === 'cabin') {       // the cabin light's state, and Look again
            const st4 = ui.cabin.status(), ok = /light (modules|groups)/.test(st4), bad = /No light/.test(st4);
            cv.fillRect(x, y, 3, h, ok ? '#3ddc84' : bad ? '#ff7a1a' : DIM);
            cv.text('CABIN LIGHT', x + 18, y + 22, 13, DIM, { font: 'bold', spacing: 0.25 });
            cv.text(fit(cv, st4, 16, w - 220, {}), x + 18, y + 47, 16, CREAM);
            if (bad || ok) {
                const bw = 150, bh = 36, bx = x + w - bw - 26, by = y + (h - bh) / 2;
                cv.quad([[bx + 9, by], [bx + bw + 9, by], [bx + bw, by + bh], [bx, by + bh]], '#2a2d33');
                cv.text('LOOK AGAIN', bx + bw / 2 + 4, by + 24, 14, CREAM, { align: 'center', font: 'bold', spacing: 0.15 });
                target(cv, bx, by, bw + 9, bh, () => ui.cabin.lookAgain(), 'set.cabin.again', 6, 9);
            }
            return;
        }
        if (c.kind === 'cabinlist') {   // the light modules found: bus · code · name, the ones QM has no name for first, in light blue
            const L = ui.cabin.found(), named = (l) => !/^Light [0-9A-F]+$/.test(String(l.name));
            const items = L.slice().sort((a, b) => (named(a) - named(b)) || (a.bus - b.bus) || ((a.loc || 0) - (b.loc || 0)));
            const NEW = '#4fc3f7', unk = items.filter((l) => !named(l)).length, hx = (n) => (typeof n === 'number' ? (n < 16 ? '0' : '') + n.toString(16).toUpperCase() : '--');
            cv.fillRect(x, y, 3, h, unk ? NEW : DIM);
            cv.text('LIGHTS FOUND · ' + L.length, x + 18, y + 22, 13, DIM, { font: 'bold', spacing: 0.25 });
            cv.text(fit(cv, unk ? unk + ' not named yet (blue): a photo of this card helps us name them' : 'line · code · place', 13, w / 2, {}), x + w - 18, y + 22, 13, unk ? NEW : DIM, { align: 'right' });
            // a car whose lights can't be listed (one colour per line): what the body module answered, under the list
            const pl = L.some((l) => l.blind) && ui.cabin.probe ? ui.cabin.probe() : [];
            pl.forEach((t, i) => cv.text(fit(cv, t, 12, w - 36, {}), x + 18, y + h - 12 - (pl.length - 1 - i) * 16, 12, DIM));
            const cols = 4, colW = (w - 36) / cols, lh = 17, rows = Math.max(1, Math.floor((h - 40 - pl.length * 16) / lh)), max = cols * rows;
            const show = items.length > max ? items.slice(0, max - 1) : items;
            show.forEach((l, i) => {
                const lx = x + 18 + Math.floor(i / rows) * colW, ly = y + 46 + (i % rows) * lh;
                cv.text((l.bus + 1) + '·' + hx(l.loc), lx, ly, 12, DIM, { font: 'bold' });
                cv.text(fit(cv, String(l.name), 13, colW - 56, {}), lx + 46, ly, 13, named(l) ? CREAM : NEW);
            });
            if (show.length < items.length) cv.text('+' + (items.length - show.length) + ' more', x + 18 + (cols - 1) * colW + 46, y + 46 + (rows - 1) * lh, 13, DIM);
            return;
        }
        if (c.kind === 'wheel') {       // the steering-wheel shortcut: what it does now
            const v = ui.wheel() || { text: 'Starting...' };
            cv.fillRect(x, y, 3, h, v.ok ? '#3ddc84' : v.warn ? '#ff7a1a' : DIM);
            cv.text('STEERING-WHEEL SHORTCUT', x + 18, y + 22, 13, DIM, { font: 'bold', spacing: 0.25 });
            cv.text(fit(cv, v.text || '', 16, w - 36, {}), x + 18, y + 47, 16, v.warn ? '#ffb27a' : CREAM);
            return;
        }
        if (c.kind === 'runhead') {     // Stop all, the OBD tool, the cluster: one line each side
            const r = ui.running(), sa = ui.stopAll ? ui.stopAll() : '', ob = ui.obd ? ui.obd() : '';
            cv.fillRect(x, y, 3, h, sa ? '#e5172f' : '#3ddc84');
            cv.text('STOP ALL', x + 18, y + 22, 13, DIM, { font: 'bold', spacing: 0.25 });
            cv.text(fit(cv, sa ? sa.replace(/: press again to resume$/, '') : 'Off · the apps work normally', 16, w / 2 - 40, {}), x + 18, y + 47, 16, sa ? '#ff6b6b' : CREAM);
            const right = [ob, r.cluster ? 'Cluster: ' + r.cluster : '', r.procs ? '' : 'Running state not readable here'].filter(Boolean).join(' · ') || 'No OBD tool seen';
            cv.text(fit(cv, right, 15, w / 2 - 30, {}), x + w - 18, y + 40, 15, ob ? '#ffb27a' : DIM, { align: 'right' });
            return;
        }
        if (c.kind === 'run') {         // one app or tool: running or not, and how it is stopped
            const it = c.it, on = it.running === true, unk = it.running == null;
            cv.fillRect(x, y, 3, h, on ? '#3ddc84' : unk ? DIM : '#30343b');
            const tag = c.tool ? 'TOOL' : 'APP';
            cv.roundRect(x + 18, y + 19, 50, 24, 5, c.tool ? '#24303a' : '#2a230b');
            cv.text(tag, x + 43, y + 36, 12, c.tool ? '#7fb8ff' : GOLD, { align: 'center', font: 'bold', spacing: 0.2 });
            cv.text(fit(cv, it.title + (it.self ? '  (this app)' : ''), 18, w * 0.42, { font: 'bold' }), x + 84, y + 38, 18, CREAM, { font: 'bold' });
            const st = on ? 'RUNNING' : unk ? 'NOT KNOWN' : 'NOT RUNNING';
            cv.text(st, x + w * 0.58, y + 38, 14, on ? '#3ddc84' : DIM, { align: 'center', font: 'bold', spacing: 0.2 });
            const how = c.tool ? (it.store ? 'Part of the Store' : on ? 'Runs all the time · Remove in the Store' : 'Remove in the Store') : it.kit ? 'Follows STOP ALL' : 'Own settings · Remove in the Store';
            cv.text(fit(cv, how, 14, w * 0.34, { font: 'bold' }), x + w - 18, y + 38, 14, !c.tool && it.kit ? GOLD : DIM, { align: 'right', font: 'bold', spacing: 0.1 });
            return;
        }
        if (c.kind === 'cluster') {     // where the cluster widget and the HUD stand, and who has them if not QM
            const hs = ui.cluster() || { ok: false, text: 'Cluster widget and HUD are off' };
            cv.fillRect(x, y, 3, h, hs.ok ? '#3ddc84' : hs.warn ? '#ff7a1a' : DIM);
            cv.text('CLUSTER & HUD NOW', x + 18, y + 22, 13, DIM, { font: 'bold', spacing: 0.25 });
            cv.text(fit(cv, hs.text || '', 16, w - 36, {}), x + 18, y + 47, 16, hs.warn ? '#ffb27a' : CREAM);
            return;
        }
        if (c.kind === 'locked') {      // waits on another setting: dim, with which one to set first
            const s3 = c.s, pre = c.pre;
            cv.text(fit(cv, s3.label, 15, w - 60, { font: 'bold' }), x + 18, y + 24, 15, '#6b6f76', { font: 'bold' });
            cv.text(fit(cv, needText(c), 14, w - 60, {}), x + 18, y + 48, 14, '#8a7a4a');
            // a padlock
            const lx = x + w - 34, ly = y + h / 2 - 2;
            cv.arc(lx, ly - 4, 5, 7.5, 270, 450, '#6b6f76');
            cv.roundRect(lx - 9, ly - 3, 18, 14, 3, '#6b6f76');
            if (pre.type === 'choice' || pre.type === 'number') target(cv, x, y, w, h, () => { S.pick = pre.key; S.pickPage = 0; }, 'set.lock.' + s3.key);
            return;
        }
        if (c.kind === 'more') {        // the rarely touched settings of this group: shown or not
            const on = st.get('advanced') === true;
            cv.fillRect(x, y, 3, h, '#4a4e55');
            cv.text(on ? 'Fewer settings' : 'Show ' + c.n + ' more setting' + (c.n === 1 ? '' : 's'), x + 18, y + 27, 17, GOLD, { font: 'bold' });
            cv.text(on ? 'Hide the rarely used ones again' : 'Rarely needed: fine-tuning and tests', x + 18, y + 49, 14, DIM);
            cv.polyline([[x + w - 30, y + h / 2 - 9], [x + w - 20, y + h / 2], [x + w - 30, y + h / 2 + 9]], 3, GOLD);
            target(cv, x, y, w, h, () => st.set('advanced', !on, 'user'), 'set.more');
            return;
        }
        if (c.kind === 'kit') {
            cv.fillRect(x, y, 3, h, GOLD);
            cv.text('Kit settings', x + 18, y + 27, 18, CREAM, { font: 'bold' });
            cv.text('History, reset, QR log', x + 18, y + 49, 14, DIM);
            cv.polyline([[x + w - 30, y + h / 2 - 9], [x + w - 20, y + h / 2], [x + w - 30, y + h / 2 + 9]], 3, GOLD);
            target(cv, x, y, w, h, () => ui.openKit(), 'set.kit');
            return;
        }
        if (c.kind === 'chan') {
            const on = ui.logger.channels().indexOf(c.key) >= 0, busy = !!ui.logger.rec;
            cv.text(fit(cv, c.label, 17, w - 110, { font: 'bold' }), x + 18, y + h / 2 + 6, 17, on ? CREAM : '#cfcbc2', { font: 'bold' });
            drawSwitch(cv, x + w - 74, y + h / 2 - 14, on);
            if (!busy) target(cv, x, y, w, h, () => ui.logger.toggle(c.key), 'set.c.' + c.key);
            return;
        }
        const s = c.s;
        if (c.kind === 'colour') {
            const v = Number(st.get(s.key));
            if (c.cabin) {              // the cabin light's colours: twelve swatches, and a slider for any hue
                const QC = require('./qm_cabin'), P = QC.SWATCH, raw = String(st.get(s.key)), hm = /^h(\d{1,3})$/.exec(raw);
                const opt = (s.options || [])[v - 1], now = QC.hexOf(QC.colourOf(raw, 1));
                cv.text(fit(cv, s.label, 15, 250, {}), x + 18, y + 24, 15, '#cfcbc2');
                cv.roundRect(x + 18, y + 38, 26, 26, 6, now);
                cv.text(hm ? 'Custom' : opt ? opt[1] : '', x + 54, y + 59, 19, GOLD, { font: 'bold' });
                // the swatches, top row
                const n = P.length, sg = 8, x0 = x + 290, sw = Math.min(80, (w - 290 - 18 - sg * (n - 1)) / n), sy = y + 10, sh = (h - 30) / 2 - 4;
                for (let k = 0; k < n; k++) {
                    const sx = x0 + k * (sw + sg), sel = !hm && v === k + 1;
                    if (sel) cv.roundRect(sx - 3, sy - 3, sw + 6, sh + 6, 9, '#ffffff');
                    cv.roundRect(sx, sy, sw, sh, 6, P[k]);
                    target(cv, sx - 3, sy - 3, sw + 6, sh + 6, () => { st.set(s.key, String(k + 1), 'user'); }, 'set.col.' + s.key + '.' + k, 8, 0, null, sel);
                }
                // the hue slider, bottom row: 36 steps of 10 degrees round the colour wheel, a tap picks one
                const by = sy + sh + 14, bw = n * (sw + sg) - sg, N = 36, segw = bw / N, bh = sh;
                for (let k = 0; k < N; k++) {
                    cv.fillRect(x0 + k * segw, by, Math.ceil(segw) + 1, bh, QC.hexOf(QC.hueRGB(k * 10)));
                    target(cv, x0 + k * segw, by - 4, segw, bh + 8, () => { st.set(s.key, 'h' + (k * 10), 'user'); }, 'set.hue.' + s.key + '.' + k, 2, 0, 'touch');      // (touch: 36 stops would swamp the controller)
                }
                cv.strokeRoundRect(x0 - 1, by - 1, bw + 2, bh + 2, 4, 1.5, [255, 255, 255, 60]);
                if (hm) { const mx = x0 + (Number(hm[1]) / 10 + 0.5) * segw; cv.roundRect(mx - 4, by - 6, 8, bh + 12, 3, '#ffffff'); }
                cv.text('ANY COLOUR', x + 18, by + bh / 2 + 5, 12, DIM, { font: 'bold', spacing: 0.25 });
                return;
            }
            cv.text(fit(cv, s.label.replace(/ \(number in the car's ambient menu\)/, ''), 17, w - 300, { font: 'bold' }), x + 18, y + 28, 17, CREAM, { font: 'bold' });
            cv.text(amb && amb.preview ? 'Showing colour ' + amb.preview + ' in the cabin...' : 'Tap a colour to see it in the cabin', x + w - 18, y + 28, 14, amb && amb.preview ? GOLD : DIM, { align: 'right' });
            const n = SWATCH.length, sg = 10, sw = Math.min(90, (w - 36 - sg * (n - 1)) / n), sy = y + 46, sh = h - 60;
            for (let k = 0; k < n; k++) {
                const sx = x + 18 + k * (sw + sg), sel = v === k + 1;
                if (sel) cv.roundRect(sx - 4, sy - 4, sw + 8, sh + 8, 10, '#ffffff');
                cv.roundRect(sx, sy, sw, sh, 7, SWATCH[k]);
                cv.text(String(k + 1), sx + sw / 2, sy + sh / 2 + 7, 18, k === 11 || k === 1 ? '#101010' : '#ffffff', { align: 'center', font: 'bold' });
                target(cv, sx - 4, sy - 4, sw + 8, sh + 8, () => { st.set(s.key, String(k + 1), 'user'); if (ui.ambient && ui.ambient.preview) ui.ambient.preview(k + 1); }, 'set.col.' + s.key + '.' + k, 8, 0, null, sel);
            }
            return;
        }
        if (s.action) {                 // an action, not a switch : a button, and what came of the last press below
            const note = s.key === 'stopAll' && ui.stopAll ? ui.stopAll() : '', ok = false, bad = !!note;
            cv.fillRect(x, y, 3, h, ok ? '#3ddc84' : bad ? '#ff7a1a' : GOLD);
            cv.text(fit(cv, s.label, 16, w - 190, { font: 'bold' }), x + 18, y + 26, 16, CREAM, { font: 'bold' });
            cv.text(fit(cv, note, 13, w - 190, {}), x + 18, y + 48, 13, ok ? '#3ddc84' : bad ? '#ffb27a' : DIM);
            const bw = 130, bh = 40, bx = x + w - bw - 26, by = y + (h - bh) / 2;
            cv.quad([[bx + 10, by], [bx + bw + 10, by], [bx + bw, by + bh], [bx, by + bh]], GOLD);
            cv.text(s.button || 'GO', bx + bw / 2 + 5, by + 27, 16, '#111111', { align: 'center', font: 'bold', spacing: 0.15 });
            target(cv, bx, by, bw + 10, bh, () => st.set(s.key, true, 'user'), 'set.' + s.key, 6, 10);
            return;
        }
        if (s.type === 'bool') {
            const on = st.get(s.key) === true;
            cv.text(fit(cv, s.label, 16, w - 110, { font: 'bold' }), x + 18, y + h / 2 + 6, 16, on ? CREAM : '#cfcbc2', { font: 'bold' });
            drawSwitch(cv, x + w - 74, y + h / 2 - 14, on);
            target(cv, x, y, w, h, () => st.set(s.key, !on, 'user'), 'set.' + s.key);
            return;
        }
        // a choice / number: label above, value below; one tap (or controller press) opens its values to pick from
        const val = typeof st.display === 'function' ? String(st.display(s.key)) : String(st.get(s.key));
        cv.text(fit(cv, s.label, 14, w - 60, { font: 'bold', spacing: 0.1 }), x + 18, y + 22, 14, DIM, { font: 'bold', spacing: 0.1 });
        cv.text(fit(cv, val, 20, w - 60, { font: 'bold' }), x + 18, y + 50, 20, GOLD, { font: 'bold' });
        const ay = y + h / 2;
        cv.polyline([[x + w - 32, ay - 9], [x + w - 22, ay], [x + w - 32, ay + 9]], 3, CREAM);
        target(cv, x, y, w, h, () => { S.pick = s.key; S.pickPage = 0; }, 'set.' + s.key);
    });
    if (S.pick) drawPicker(cv, ui, rx, top, rw, bot);
}

/** The values of one choice / number setting over the right panel, to pick one (BACK or a pick closes it). */
function valuesOf(st, s) {
    if (s.type === 'choice') return s.options.map((o) => [o[0], o[1]]);
    return (s.steps || []).map((v) => [v, typeof st.numberText === 'function' ? st.numberText(s, v) : String(v) + (s.unit ? ' ' + s.unit : '')]);
}
function drawPicker(cv, ui, rx, top, rw, bot) {
    const st = ui.settings, S = ui.state, s = (st.schema || []).find((q) => q.key === S.pick);
    if (!s) { S.pick = null; return; }
    // cover the cards (their targets were added under it: the picker's come last and the page is redrawn each frame,
    // so the picker is all that shows; taps on the cards below are kept off by drawing nothing else after)
    if (!require('./qm_mglass').glass(cv, rx, top, rw, bot - top, 22)) {
        cv.fill([[rx, top], [rx + rw - 22, top], [rx + rw, top + 22], [rx + rw, bot], [rx + 22, bot], [rx, bot - 22]], '#15171b');
        cv.fillRect(rx, top, 96, 3, GOLD);
    }
    cv.text(fit(cv, s.label.toUpperCase(), 22, rw - 220, { font: 'bold', spacing: 0.1 }), rx + 26, top + 40, 22, CREAM, { font: 'bold', spacing: 0.1 });
    // BACK
    const bx = rx + rw - 150, by = top + 16;
    cv.quad([[bx + 8, by], [bx + 128, by], [bx + 120, by + 36], [bx, by + 36]], '#2a2d33');
    cv.text('BACK', bx + 64, by + 25, 16, CREAM, { align: 'center', font: 'bold', spacing: 0.2 });
    target(cv, bx, by, 128, 36, () => { S.pick = null; }, 'set.back', 6, 8);
    const vals = valuesOf(st, s), cur = st.get(s.key);
    const cols = vals.length > 8 ? 3 : 2, bw = (rw - 48 - (cols - 1) * 12) / cols, bh = 54, y0 = top + 70;
    const rows = Math.max(1, Math.floor((bot - 16 - y0 + 10) / (bh + 10))), per = rows * cols, pages = Math.ceil(vals.length / per);
    S.pickPage = Math.max(0, Math.min(pages - 1, S.pickPage || 0));
    vals.slice(S.pickPage * per, S.pickPage * per + per).forEach((v, i) => {
        const x = rx + 24 + (i % cols) * (bw + 12), y = y0 + Math.floor(i / cols) * (bh + 10), on = v[0] === cur;
        cv.fillRect(x, y, bw, bh, on ? '#2e2509' : CARD);
        cv.fillRect(x, y, 4, bh, on ? GOLD : '#30343b');
        cv.text(fit(cv, String(v[1]), 18, bw - 60, { font: 'bold' }), x + 20, y + bh / 2 + 7, 18, on ? GOLD : CREAM, { font: 'bold' });
        if (on) cv.polyline([[x + bw - 34, y + bh / 2], [x + bw - 26, y + bh / 2 + 8], [x + bw - 14, y + bh / 2 - 8]], 3, GOLD);
        target(cv, x, y, bw, bh, () => { st.set(s.key, v[0], 'user'); S.pick = null; }, 'set.v.' + i, null, 0, null, on);
    });
    if (pages > 1) {
        cv.text((S.pickPage + 1) + ' / ' + pages, bx - 120, top + 40, 16, DIM, { align: 'right', font: 'bold' });
        arrowBtn(cv, bx - 108, by - 2, 40, -1, S.pickPage > 0, () => { S.pickPage--; }, 'set.vp');
        arrowBtn(cv, bx - 56, by - 2, 40, 1, S.pickPage < pages - 1, () => { S.pickPage++; }, 'set.vn');
    }
}

module.exports = { drawSettings, ORDER, SWATCH, groupOf };
