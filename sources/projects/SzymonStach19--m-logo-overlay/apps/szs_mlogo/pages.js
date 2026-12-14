'use strict';
/**
 * pages.js - what each settings page shows (pure: no drawing, no I/O; Node 8). ui.js draws it, in Horology Cluster's
 * look (Shift Lights 0.4.0's control model: header tabs, rows with a label, a one-line description and a toggle,
 * pills or a stepper). Option ids come from app.json (m.schema).
 *
 * m = { get, schema, cfg, reason (logic.decide's), version, sig (main.js sigNow), place ({ logoLift, logoShift }),
 *       placeSteps ({ key: [values] }) }
 * A control: { key ('<page>:<setting>[:<option>|:-|:+]'), text, on, end, writes: [[setting, value], ...] }
 * A row: { id, kind: 'toggle' | 'pills' | 'stepper', label, desc, tone, value, enabled, controls }
 */
const L = require('./logic');

const PAGES = ['Home', 'Look', 'Safety', 'About'];
const IDS = ['home', 'look', 'safety', 'about'];
const MODE_NAME = { comfort: 'Comfort', sport: 'Sport', sportind: 'Sport Individual', sportplus: 'Sport+' };
const SHORT = { whenToShow: { always: 'Always', comfort: 'Not in Sport', sport: 'Sport and above' }, shadow: { off: 'Off', light: 'Light', strong: 'Strong' } };
const WHEN_DESC = {
    always: 'Shows in every drive mode',
    comfort: 'Hidden in Sport, Sport Individual and Sport+ (room for Horology or M Hybrid there)',
    sport: 'Shows only in Sport, Sport Individual and Sport+',
};
const IFACE_WORD = { present: 'present', waiting: 'waiting for the car', missing: 'missing (no answer)', unoffered: 'not offered on this unit' };

const safe = (get) => (k) => { try { return get(k); } catch (e) { return undefined; } };
const itemOf = (m, key) => (m.schema || []).filter((s) => s.key === key)[0] || (m.placeSteps && m.placeSteps[key] ? { key, options: [], steps: m.placeSteps[key] } : { key, options: [], steps: [] });
const writeOf = (m, key, v) => (safe(m.get)(key) === v ? [] : [[key, v]]);
const toggle = (page, key, on) => [{ key: page + ':' + key, on, writes: [[key, !on]] }];
const row = (id, kind, label, desc, controls, more) => Object.assign({ id, kind, label, desc, enabled: true, controls }, more);

/** The next of steps from value in dir (-1 / +1), clamped; a value not in steps starts from the first (or last). */
function stepOf(steps, value, dir) {
    if (!steps || !steps.length) return value;
    const i = steps.indexOf(value);
    if (i < 0) return dir > 0 ? steps[0] : steps[steps.length - 1];
    return steps[Math.max(0, Math.min(steps.length - 1, i + dir))];
}
function stepper(m, page, key, eff) {
    const steps = itemOf(m, key).steps || [];
    return [-1, 1].map((d) => {
        const v = stepOf(steps, eff, d);
        return { key: page + ':' + key + ':' + (d < 0 ? '-' : '+'), text: d < 0 ? '-' : '+', end: v === eff, writes: v === eff ? [] : writeOf(m, key, v) };
    });
}
function pills(m, page, key, eff) {
    const short = SHORT[key] || {};
    return (itemOf(m, key).options || []).map((o) => ({ key: page + ':' + key + ':' + o[0], text: short[o[0]] || o[1], on: o[0] === eff, writes: writeOf(m, key, o[0]) }));
}
/** The settings with where the logo sits (place.js: m.place). */
const settingsOf = (m) => Object.assign({}, L.readSettings(m.get, m.schema).values, m.place || {});
const sigOf = (m) => m.sig || {};

function statusOf(m) {
    const r = m.reason || 'off', s = sigOf(m), b = s.build;
    if (r === 'showing' && b && b.state !== 'shown' && b.state !== 'idle') return { text: b.state === 'stopped' ? 'Build stopped: ' + (b.why || '') : 'Putting the logo on the cluster', tone: b.state === 'stopped' ? 'warn' : 'on' };
    if (r === 'mode') return { text: 'Waiting for the drive mode (now ' + (MODE_NAME[s.mode] || 'none from the car') + ')', tone: 'warn' };
    if (r === 'other') return { text: 'Gave way to ' + (s.others && s.others.length ? s.others.join(', ') : s.busy || 'another app') , tone: 'warn' };
    const tone = r === 'showing' || r === 'hold' ? 'on' : r === 'off' ? 'off' : r === 'tripped' || r === 'kill' ? 'crit' : 'warn';
    return { text: L.REASONS[r] || r, tone };
}
function rendererWord(s, v) {
    if (s.link === 'connecting') return 'connecting';
    if (s.link !== 'ready') return v.logoOn === true ? 'not connected' : 'off (connects when the logo is on)';
    const panel = s.target && s.target !== 'idle' ? 'panel ' + s.target : 'panel free';
    return 'connected, ' + panel + (s.hud && s.hud !== 'idle' ? ', HUD ' + s.hud : '') + (s.lastError ? '; error: ' + String(s.lastError.reason).slice(0, 28) : '');
}

/** Where the logo is, in words: its centre's height above the panel's bottom edge and its height. */
const liftWord = (v) => v.logoLift + ' px up from the bottom';
const sizeWord = (v) => v.logoSize + ' px high';
const shiftWord = (v) => (v.logoShift === 0 ? 'In the middle' : Math.abs(v.logoShift) + ' px ' + (v.logoShift > 0 ? 'right' : 'left'));

function home(m) {
    const v = settingsOf(m), on = v.logoOn === true, st = statusOf(m);
    return {
        id: 'home',
        card: { label: 'M logo on the cluster', on, state: st, controls: toggle('home', 'logoOn', on) },
        rows: [
            row('logoLift', 'stepper', 'Height', 'Where the logo sits: + moves it up, - down (live, no restart)', stepper(m, 'home', 'logoLift', v.logoLift), { value: liftWord(v) }),
            row('logoShift', 'stepper', 'Left / right', 'Across the cluster: + moves it right, - left (live, no restart)', stepper(m, 'home', 'logoShift', v.logoShift), { value: shiftWord(v) }),
            row('logoSize', 'stepper', 'Size', 'The logo\'s height on the cluster', stepper(m, 'home', 'logoSize', v.logoSize), { value: sizeWord(v) }),
        ],
        status: { line: st.text, tone: st.tone, signals: 'Drive mode: ' + (MODE_NAME[sigOf(m).mode] || 'none') + '; renderer: ' + rendererWord(sigOf(m), v) },
    };
}
function look(m) {
    const v = settingsOf(m);
    return {
        id: 'look', note: 'Everything but the logo stays BMW\'s own cluster', noteTone: 'dim',
        rows: [
            row('bright', 'stepper', 'Brightness', 'The logo\'s brightness', stepper(m, 'look', 'bright', v.bright), { value: v.bright + ' %' }),
            row('shadow', 'pills', 'Shadow', 'Light: a soft shadow down and to the right. Strong: a dark halo all round, as BMW\'s eDrive badge', pills(m, 'look', 'shadow', v.shadow), { value: SHORT.shadow[v.shadow] }),
            row('whenToShow', 'pills', 'When to show', WHEN_DESC[v.whenToShow] || WHEN_DESC.always, pills(m, 'look', 'whenToShow', v.whenToShow), { value: SHORT.whenToShow[v.whenToShow] }),
        ],
    };
}
function safety(m) {
    const v = settingsOf(m), s = sigOf(m), S = m.cfg.safety, st = statusOf(m);
    const rel = s.release && !s.release.pending && s.release.short ? s.release : null;
    return {
        id: 'safety', note: st.text, noteTone: st.tone,
        rows: [],
        blocks: [
            { title: 'Signals now', lines: [
                { text: 'Drive mode (FES): ' + (MODE_NAME[s.mode] ? MODE_NAME[s.mode] + ' (present)' : IFACE_WORD[s.fes] || 'unknown'), tone: m.reason === 'mode' ? 'warn' : 'dim' },
                { text: 'Cluster renderer: ' + rendererWord(s, v), tone: m.reason === 'renderer' || m.reason === 'held' ? 'warn' : 'dim' },
                { text: 'Other apps on the cluster: ' + (s.others && s.others.length ? s.others.join(', ') : s.busy || 'none'), tone: m.reason === 'other' ? 'warn' : 'dim' },
                { text: 'Renderer memory: ' + (m.memory / 1048576).toFixed(2) + ' MiB (one rgba8 logo, counted twice)', tone: 'dim' },
            ] },
            { title: 'Always on (no switch)', lines: [
                { text: 'Gives way to every other app on the panel or the HUD, asks again ' + m.cfg.yield.yieldMs / 1000 + ' s after', tone: 'dim' },
                { text: 'Kill switch (' + S.killFile + ' file): ' + (s.killed ? 'FOUND, logo off' : 'clear'), tone: s.killed ? 'crit' : 'dim' },
                { text: 'Errors: ' + (s.tripped ? 'STOPPED' : 'none') + '. ' + S.errorLimit + ' in ' + S.errorWindowMs / 1000 + ' s stop the logo until off and on', tone: s.tripped ? 'crit' : 'dim' },
                rel ? { text: 'Last release (' + rel.why + '): ' + rel.short.replace(/^Released: /, ''), tone: rel.ok || rel.unreachable ? 'dim' : 'warn' }
                    : { text: 'Dead-man switch: a hung app\'s logo fades by itself', tone: 'dim' },
            ] },
        ],
    };
}
function about(m) {
    return {
        id: 'about', note: 'M Logo Overlay ' + (m.version || ''), noteTone: 'dim',
        blocks: [
            { title: 'What it does', lines: [
                'Plug-in hybrids cannot code BMW\'s M logo on the cluster.',
                'This draws only the logo, over BMW\'s own cluster:',
                'the rest of its layer is transparent.',
            ] },
            { title: 'On the car', lines: ['Proven on an X5 xDrive45e: BMW\'s cluster shows', 'through, the logo drawn over it'] },
        ],
        right: [
            { title: 'Remove safely', lines: ['Store > M Logo Overlay > Remove.', 'Never kill or restart it by hand.'] },
            { title: 'With Horology / M Hybrid', lines: ['They wait while the logo is up: set When to', 'show to Not in Sport, or turn the logo off.'] },
        ],
    };
}

function view(i, m) {
    const p = IDS[i] || 'home';
    if (p === 'look') return look(m);
    if (p === 'safety') return safety(m);
    if (p === 'about') return about(m);
    return home(m);
}
function controlsOf(v) {
    const out = [];
    if (v.card) v.card.controls.forEach((x) => out.push(x));
    (v.rows || []).forEach((r) => { if (r.enabled) r.controls.forEach((x) => out.push(x)); });
    return out;
}

module.exports = { PAGES, IDS, view, controlsOf, stepOf, statusOf, SHORT };
