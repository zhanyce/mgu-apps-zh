'use strict';
/**
 * numpad.js - the end of the horsepower and torque dials, typed on a number pad (Settings), and what is saved of it.
 *
 * Saved: 'auto' (the car's own, cars.js), '300' (hp or lb-ft) or 'm300' (PS or Nm), so the number is exactly the one typed
 * in the units it was typed in; in the other units it is that converted, to the nearest ten.
 */
const { withAlpha } = require('./kit/canvas');
const { pill, TOP } = require('./kit/sheet');

const LEAST = 100, MOST = 1500;
const PER = { hpmax: 1.01387, tqmax: 1.355818 };              // PS a hp, Nm a lb-ft
const ink = (t) => t.ink || '#ffffff';
const BOLD = { font: 'bold' };

/** What is saved -> { v, metric } or null for automatic (and for anything it does not know) */
function parse(s) {
    const m = /^(m?)(\d{3,4})$/.exec(String(s)), v = m ? Number(m[2]) : 0;
    return v >= LEAST && v <= MOST ? { v, metric: !!m[1] } : null;
}
/** The dial's end in the units asked for, or null (automatic). key: 'hpmax' or 'tqmax' */
function dialEnd(s, key, metric) {
    const x = parse(s);
    if (!x) return null;
    return x.metric === !!metric ? x.v : Math.round(x.v * (metric ? PER[key] : 1 / PER[key]) / 10) * 10;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Delete', '0', 'Set'];
const X = 800, COLS = 3, KW = 236, KH = 82, GAP = 14, Y = TOP + 88;

/** The page. o: { settings, key, unit(): 'hp', auto(): the car's own end } */
function dialSheet(o) {
    const { settings, key } = o, item = settings.item(key), metric = () => settings.get('units') === 'metric';
    let typed = '', fresh = true, said = '';
    const now = () => dialEnd(settings.get(key), key, metric());
    const press = (k) => {
        said = '';
        if (k === 'Delete') { if (fresh) typed = String(now() || o.auto()); typed = typed.slice(0, -1); fresh = false; return null; }
        if (k === 'Set') {
            if (fresh) return 'close';
            const v = Number(typed);
            if (!(v >= LEAST && v <= MOST)) { said = 'From ' + LEAST + ' to ' + MOST; return null; }
            settings.set(key, (metric() ? 'm' : '') + v, 'user');
            return 'close';
        }
        if (fresh) { typed = ''; fresh = false; }
        if (typed.length < 4 && !(k === '0' && !typed)) typed += k;
        return null;
    };
    const automatic = () => { settings.set(key, 'auto', 'user'); fresh = true; typed = ''; said = ''; return null; };
    const N = KEYS.length;                      // the controller: Back, Automatic, then the keys
    return {
        title: item.label, focus: 1, hand: false,
        draw(r, t) {
            r.clear(t.bg);
            r.text(item.label, 44, TOP + 40, 32, t.text, BOLD);
            const own = now(), shown = fresh ? String(own || o.auto()) : typed || '0', out = [];
            const w = r.text(shown, 44, Y + 128, 150, fresh ? t.text : t.sel || t.accent, { font: 'num' });
            r.text(o.unit(), 44 + w + 22, Y + 128, 44, t.dim, { font: 'label' });
            r.text(said || (fresh ? (own ? 'The dial ends here.' : 'Automatic, for your car.') : 'Press Set to keep it.'), 44, Y + 190, 27, said ? t.text : t.dim);
            r.text('A lower number fills the circle sooner.', 44, Y + 230, 25, t.dim);
            const f = this.hand && this.focus === 0, ay = Y + 270;
            pill(r, t, 44, ay, 420, 64, 'Automatic: ' + o.auto() + ' ' + o.unit(), fresh && !own);
            if (f) r.strokeRoundRect(44 - 5, ay - 5, 430, 74, 9, 2.5, ink(t));
            out.push({ x: 34, y: ay - 12, w: 440, h: 88, act: () => { this.focus = 0; return automatic(); } });
            KEYS.forEach((k, i) => {
                const x = X + (i % COLS) * (KW + GAP), y = Y + Math.floor(i / COLS) * (KH + GAP), set = k === 'Set', word = k.length > 1;
                r.roundRect(x, y, KW, KH, 6, set && !fresh ? t.sel || t.accent : withAlpha(ink(t), 0.09));
                r.text(k, x + KW / 2, y + KH / 2 + (word ? 10 : 15), word ? 28 : 42, set && !fresh ? t.selText || ink(t) : t.text, { align: 'center', font: word ? 'bold' : 'num' });
                if (this.hand && this.focus === i + 1) r.strokeRoundRect(x - 5, y - 5, KW + 10, KH + 10, 9, 2.5, ink(t));
                out.push({ x: x - GAP / 2, y: y - GAP / 2, w: KW + GAP, h: KH + GAP, act: () => { this.focus = i + 1; return press(k); } });
            });
            return out;
        },
        move(d) { this.hand = true; this.focus = Math.max(-1, Math.min(N, this.focus + d)); },
        press() { this.hand = true; return this.focus < 0 ? 'close' : this.focus === 0 ? automatic() : press(KEYS[this.focus - 1]); },
        back: () => 'close',
        top() { return this.focus < 0; },
        end() { return this.focus >= N; },
    };
}

/** The setting's value in the list: "Automatic (600 hp)" or "475 hp". */
function dialName(settings, key, auto, unit) { const v = dialEnd(settings.get(key), key, settings.get('units') === 'metric'); return v ? v + ' ' + unit : 'Automatic (' + auto + ' ' + unit + ')'; }

module.exports = { dialSheet, dialEnd, dialName, LEAST, MOST };
