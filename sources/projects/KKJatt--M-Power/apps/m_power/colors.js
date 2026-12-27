'use strict';
/**
 * colors.js - the car's own colours, chosen in Settings: its paint (BMW's own colours, by eye: BMW gives none for a screen), its seats (BMW's leather for the M3 and M4 only, docs/SOURCES.md)
 * and its headlights (any colour), and the pages that choose them. The car beside the choices shows them at once.
 *
 * SEATS: the setting's values; rgb is the leather in full light (null: the photo's own Fiona Red), lift how light it is
 * in the car's shade beside the red one. LIGHTS: the ready colours; any other is saved as '#rrggbb'.
 */
const { withAlpha } = require('./kit/canvas');
const { steady } = require('./kit/steady');
const { TOP } = require('./kit/sheet');

const SEATS = {
    black: { rgb: [96, 98, 104], lift: 0.4 }, silverstone: { rgb: [206, 207, 210], lift: 1.25 }, ivory: { rgb: [238, 230, 212], lift: 1.5 },
    fiona: { rgb: null, swatch: [168, 32, 40] }, kyalami: { rgb: [224, 96, 31], lift: 1.12 }, tartufo: { rgb: [128, 94, 74], lift: 0.85 },
    yas: { rgb: [28, 118, 214], lift: 1.1 }, fjord: { rgb: [74, 108, 160], lift: 0.8 },
};
// null: the photo's own matte black
const PAINTS = {
    black: null, sapphire: [26, 28, 34], alpine: [240, 241, 242], brooklyn: [134, 143, 150], skyscraper: [98, 101, 106], dravit: [78, 72, 68],
    isle: [0, 92, 66], urban: [92, 104, 84], java: [74, 178, 40], portimao: [16, 70, 146], tanzanite: [18, 30, 70], laguna: [60, 150, 206],
    estoril: [24, 62, 170], interlagos: [42, 44, 142], yas: [62, 132, 196], marina: [0, 60, 176], toronto: [168, 16, 30], imola: [196, 14, 24],
    fire: [236, 82, 12], sakhir: [204, 70, 24], saopaulo: [236, 214, 26], austin: [206, 172, 34], dakar: [246, 196, 20], daytona: [60, 26, 104],
};
const PURPLE = [150, 60, 255];                          // the photo's own headlights, about
const hex = (c) => '#' + c.map((v) => ('0' + Math.round(v).toString(16)).slice(-2)).join('');
const rgb = (s) => (/^#[0-9a-f]{6}$/i.test(s) ? [1, 3, 5].map((i) => parseInt(s.substr(i, 2), 16)) : null);

/** What the settings ask of the car's pictures: { paint, seats, lights }, each null where it stays as the photo has it. */
function look(settings, t) {
    const s = settings.get('seats'), of = SEATS[s] || SEATS[t.seats] || SEATS.fiona;
    return { paint: PAINTS[settings.get('paint')] || null, seats: of.rgb ? of : null, lights: rgb(settings.get('lights')) };
}

/* hue 0-360, white and brightness 0-1 (white: 0 the pure colour, 1 white) */
function toRgb(h) {
    const f = (n) => { const k = (n + h.hue / 60) % 6; return 255 * h.bright * (1 - (1 - h.white) * Math.max(0, Math.min(k, 4 - k, 1))); };
    return [f(5), f(3), f(1)].map(Math.round);
}
function fromRgb(c) {
    const m = Math.max(c[0], c[1], c[2]), d = m - Math.min(c[0], c[1], c[2]);
    const hue = !d ? 0 : m === c[0] ? 60 * (((c[1] - c[2]) / d + 6) % 6) : m === c[1] ? 60 * ((c[2] - c[0]) / d + 2) : 60 * ((c[0] - c[1]) / d + 4);
    return { hue, white: m ? 1 - d / m : 1, bright: m / 255 };
}

const X = 610, RIGHT = 1560, BOLD = { font: 'bold' };
const ink = (t) => t.ink || '#ffffff';
/** A colour to draw with, as numbers: the kit keeps every '#rrggbb' it has ever met (record.js pack). */
const solid = (c) => c.map(Math.round).concat(255);

/** The setting's name and the car in its colours, on the left. */
function left(r, t, title, pics, id8, colors) {
    r.clear(t.bg);
    r.text(title, 44, TOP + 40, 32, t.text, BOLD);
    const k = id8() ? 'car8' : 'car7', pic = pics.has[k];
    pics.tint(colors, [k]);
    if (!pic) return 0;
    const w = Math.min(500, pic.w / (r.textScale || 1)), h = w * pic.h / pic.w, y = TOP + 84 + (512 - TOP - 84 - 40 - h) / 2;
    r.image(pic.id, 44 + (500 - w) / 2, y, w, h);
    return y + h;
}

/** One colour to pick: its patch (with a check mark when it is the one), and the controller's place on it. */
function patch(r, t, x, y, w, h, c, on, focus) {
    if (focus) r.roundRect(x - 7, y - 7, w + 14, h + 14, 8, t.sel || t.accent);
    if (focus) r.roundRect(x - 3, y - 3, w + 6, h + 6, 7, t.bg);
    r.roundRect(x - 1.5, y - 1.5, w + 3, h + 3, 6, withAlpha(ink(t), 0.3));
    r.roundRect(x, y, w, h, 5, solid(c));
    if (!on) return;
    const m = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) > 140 ? '#000000' : '#ffffff', cx = x + w / 2, cy = y + h / 2;
    r.line(cx - 12, cy, cx - 3, cy + 9, 5, m); r.line(cx - 3, cy + 9, cx + 13, cy - 9, 5, m);
}

/** The Seat color page. o: { settings, pics, id8() } */
const seatSheet = (o) => pickSheet(o, 'seats', 3, 68, 26, (id, t) => { const own = SEATS[id] || SEATS[t.seats] || SEATS.fiona; return own.swatch || own.rgb.map((v) => v * Math.min(1, own.lift + 0.15)); });
/** The Car color page. */
const paintSheet = (o) => pickSheet(o, 'paint', 4, 48, 23, (id) => PAINTS[id] || [34, 34, 37]);

/** A page of ready colours in COLS columns, for the setting key; of(id, theme): a patch's colour. */
function pickSheet(o, key, COLS, size, font, of) {
    const { settings, pics } = o, item = settings.item(key), names = item.options, N = names.length;
    const pick = (i) => { if (settings.get(key) !== names[i][0]) settings.set(key, names[i][0], 'user'); return null; };
    const now = () => Math.max(0, names.findIndex((x) => x[0] === settings.get(key)));
    return {
        title: item.label, focus: now(), hand: false,
        draw(r, t) {
            left(r, t, item.label, pics, o.id8, look(settings, t));
            const w = (RIGHT - X) / COLS, y0 = TOP + 88, h = (512 - y0) / Math.ceil(N / COLS), at = now();
            return names.map((x, i) => {
                const tx = X + (i % COLS) * w, ty = y0 + Math.floor(i / COLS) * h;
                patch(r, t, tx + 8, ty + (h - size) / 2, size, size, of(x[0], t), i === at, this.hand && i === this.focus);
                const lines = x[1].split(' '), two = lines.length > 1 && x[0] !== 'theme' ? [lines.slice(0, -1).join(' '), lines[lines.length - 1]] : x[0] === 'theme' ? ['Same as', 'the theme'] : lines;
                two.forEach((s, k) => r.text(s, tx + size + 26, ty + h / 2 + (two.length > 1 ? font * (-0.2 + k * 1.12) : font * 0.36), font, i === at ? t.text : t.dim, i === at ? BOLD : undefined));
                return { x: tx, y: ty, w, h, act: () => { this.focus = i; return pick(i); } };
            });
        },
        move(d) { this.hand = true; this.focus = Math.max(-1, Math.min(N - 1, this.focus + d)); },
        press() { this.hand = true; return this.focus < 0 ? 'close' : pick(this.focus); },
        back: () => 'close',
        top() { return this.focus < 0; },
        end() { return this.focus >= N - 1; },
    };
}

const BARS = [{ k: 'hue', label: 'Color', max: 360, step: 4 }, { k: 'white', label: 'White', max: 1, step: 0.04 }, { k: 'bright', label: 'Brightness', max: 1, step: 0.04 }];
const BAR_X = X + 150, BAR_W = RIGHT - BAR_X - 20, PARTS = 90;

/** The Headlight color page: ready colours, and a bar each for the colour, how white and how bright it is. */
function lightSheet(o) {
    const { settings, pics } = o, item = settings.item('lights'), names = item.options, N = names.length;
    const saved = () => rgb(settings.get('lights'));
    let h = fromRgb(saved() || PURPLE), own = !!saved(), wait = null, carT = 0, car = null, held = -1;
    const value = () => (own ? hex(toRgb(h)) : names[0][0]);
    // saved once the finger or the knob rests, not at every step
    // (however this page goes away: the last colour is kept; all of one visit is one entry in Settings history)
    let visited = false;
    const save = () => { clearTimeout(wait); wait = null; if (settings.get('lights') !== value()) { settings.set('lights', value(), 'user', visited); visited = true; } };
    const later = () => { clearTimeout(wait); wait = setTimeout(save, 400); };
    const barY = (i) => TOP + 212 + i * 88;
    const pick = (i) => { const c = rgb(names[i][0]); own = !!c; h = fromRgb(c || PURPLE); carT = 0; save(); return null; };
    const put = (i, v) => {
        const b = BARS[i];
        own = true; h = Object.assign({}, h, { [b.k]: Math.max(0, Math.min(b.max, v)) });
        // on plain white, or with the light out, a colour would not show: it starts as the pure, bright one
        if (b.k === 'hue') { if (h.white > 0.95) h.white = 0; if (h.bright < 0.05) h.bright = 1; }
    };
    return {
        title: item.label, focus: 0, hand: false, turning: false,
        draw(r, t) {
            // the car follows a moving finger a few times a second: its picture is a large one to send
            const want = own ? toRgb(h) : null, T = steady();
            if (!car || T - carT > 220) { car = Object.assign(look(settings, t), { lights: want }); carT = T; }
            const bottom = left(r, t, item.label, pics, o.id8, car), c = toRgb(h);
            if (bottom) r.text(own ? 'R ' + c[0] + '   G ' + c[1] + '   B ' + c[2] : 'The original purple', 294, bottom + 34, 24, t.dim, { align: 'center' });
            const out = [], w = (RIGHT - X) / N, at = own ? value() : names[0][0];
            names.forEach((x, i) => {
                const px = X + i * w + 8, y = TOP + 92;
                patch(r, t, px, y, w - 16, 58, rgb(x[0]) || PURPLE, x[0] === at, this.hand && i === this.focus);
                r.text(x[1], px + (w - 16) / 2, y + 92, 22, x[0] === at ? t.text : t.dim, { align: 'center', font: x[0] === at ? 'bold' : undefined });
                out.push({ x: X + i * w, y: y - 8, w, h: 112, act: () => { this.focus = i; this.turning = false; return pick(i); } });
            });
            BARS.forEach((b, i) => {
                const y = barY(i), on = this.hand && this.focus === N + i, big = held === i || (on && this.turning), H = 36;
                if (on) { r.roundRect(X - 12, y - 14, RIGHT - X + 12, H + 28, 6, withAlpha(ink(t), 0.08)); r.fillRect(X - 12, y - 14, 4, H + 28, t.sel || t.accent); }
                r.text(b.label, X + 4, y + H / 2 + 9, 26, on ? t.text : t.dim, big ? BOLD : undefined);
                const pw = BAR_W / PARTS;
                for (let k = 0; k < PARTS; k++) {
                    const v = b.max * (k + 0.5) / PARTS;
                    r.fillRect(BAR_X + k * pw, y, k < PARTS - 1 ? pw + 0.5 : pw, H, solid(toRgb(b.k === 'hue' ? { hue: v, white: 0, bright: 1 } : Object.assign({}, h, { [b.k]: v }))));
                }
                const x = BAR_X + BAR_W * h[b.k] / b.max, g = big ? 12 : 7;
                r.roundRect(x - g - 3, y - 9, g * 2 + 6, H + 18, 6, t.bg); r.roundRect(x - g, y - 6, g * 2, H + 12, 5, ink(t));
            });
            return out;
        },
        /** A finger on a bar has the whole gesture (display.js). */
        touch(phase, x, y) {
            if (phase === 1) {
                held = x < BAR_X - 30 ? -1 : BARS.findIndex((b, i) => y >= barY(i) - 24 && y < barY(i) + 60);
                if (held < 0) return false;
                this.hand = false; this.turning = false; this.focus = N + held;
            }
            if (held < 0) return false;
            put(held, (x - BAR_X) / BAR_W * BARS[held].max);
            if (phase === 3) { held = -1; carT = 0; save(); } else later();
            return true;
        },
        move(d) {
            this.hand = true;
            if (this.turning) { const b = BARS[this.focus - N]; put(this.focus - N, b.k === 'hue' ? (h.hue + d * b.step + 360) % 360 : h[b.k] + d * b.step); later(); return; }
            this.focus = Math.max(-1, Math.min(N + BARS.length - 1, this.focus + d));
        },
        press() {
            this.hand = true;
            if (this.focus < 0) return 'close';
            if (this.focus < N) return pick(this.focus);
            this.turning = !this.turning;
            if (!this.turning) save();
            return null;
        },
        back() { if (this.turning) { this.turning = false; save(); return null; } return 'close'; },
        top() { return this.focus < 0; },
        end() { return !this.turning && this.focus >= N + BARS.length - 1; },
    };
}

/** The Headlight color row's text: a ready colour's name, else Custom. */
const lightName = (settings) => { const x = settings.item('lights').options.find((q) => q[0] === settings.get('lights')); return x ? x[1] : rgb(settings.get('lights')) ? 'Custom' : settings.item('lights').options[0][1]; };

module.exports = { look, seatSheet, paintSheet, PAINTS, lightSheet, lightName, toRgb, fromRgb, SEATS };
