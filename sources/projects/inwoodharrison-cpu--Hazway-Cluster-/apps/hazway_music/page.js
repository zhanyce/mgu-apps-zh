'use strict';
/**
 * page.js - Hazway Music's centre-screen page, drawn on the kit's canvas screen (kit/runtime/display.js: on the Store's
 * renderer it fills the screen at up to 60 fps and every tap or controller press lands on a target; without the
 * renderer the same drawing goes to the HMI as a picture). Hazway look: near-black, white, Portimao Blue.
 *
 * Three tabs: Now Playing (art, title, artist, controls, timed lyrics), Playlists (the owner's Spotify playlists, a
 * tap plays one), Spotify (link with a QR code, unlink). Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const themes = require('./kit/themes');
const qrcode = require('./qrcode');
const { plain } = require('./nowplaying');

const W = 1600, H = 520;
const C = {
    bg: '#04060a', glow: '#0a1830', text: '#f0f3f8', dim: '#8a96a8', faint: '#4a5568', line: '#ffffff14',
    blue: '#2973e0', blueHi: '#5a9bff', blueDeep: '#0c2a5e', green: '#3ddc84', warn: '#ffb020', panel: '#0b1018',
};
const TABS = [['now', 'Now Playing'], ['lists', 'Playlists'], ['spotify', 'Spotify']];
const LYR = { x: 650, w: 900, cx: 1100, top: 106, bottom: 470 };
const LEAD = 0;             // s: lines show as they are sung (they were 0.15 s early: with CarPlay's own lag, ahead)

Object.assign(themes.THEMES.m_tricolour, { sel: C.blue, selText: '#ffffff', accent2: C.blueHi, bg: C.bg });

/** A filled triangle (the recorder draws convex quads: the last point twice). */
function tri(cv, p, c) { return cv.quad([p[0], p[1], p[2], p[2]], c); }
function clock(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
const lit = { literal: true };
const font = (f, more) => Object.assign({ literal: true, font: f }, more || {});

/** Cut text to width with "...". */
function fit(cv, s, size, f, w) {
    if (cv.textWidth(s, size, font(f)) <= w) return s;
    let t = s;
    while (t.length > 1 && cv.textWidth(t + '...', size, font(f)) > w) t = t.slice(0, -1);
    return t.replace(/\s+$/, '') + '...';
}
/** Words into rows no wider than w (at most max rows, the last cut with "..."). */
function wrap(cv, s, size, f, w, max) {
    const words = String(s).split(' '), rows = [];
    let row = '';
    words.forEach((wd) => {
        const tryRow = row ? row + ' ' + wd : wd;
        if (!row || cv.textWidth(tryRow, size, font(f)) <= w) row = tryRow;
        else { rows.push(row); row = wd; }
    });
    if (row) rows.push(row);
    if (rows.length > max) { const keep = rows.slice(0, max); keep[max - 1] = fit(cv, rows.slice(max - 1).join(' '), size, f, w); return keep; }
    return rows;
}

class Page {
    constructor(app) {
        this.app = app; this.ctx = app.ctx;
        this.tab = 'now';
        this.listPage = 0;
        this.scroll = { idx: -1, from: 0, at: 0 };
        this.toast = null;
        this.dirty = true; this.lastDraw = 0; this.animUntil = 0; this.slowUntil = 0; this.wakeAt = 0;
    }
    start() {
        this.loop = this.ctx.loop('MAIN', 15, () => this.render());
        this.ctx.settings.onChange(() => this.kick());
        this.render();
    }
    kick() { this.dirty = true; if (this.loop && this.loop.kick) this.loop.kick(); }
    /** The car's renderer draws this screen (GPU), else pictures to the HMI (software: every frame is costly). */
    gpu() { const d = this.ctx.display; try { return !!(d && d.active && d.active('MAIN')); } catch (e) { return false; } }
    say(text, ms) { this.toast = { text, until: Date.now() + (ms || 3500) }; this.kick(); this.wake(this.toast.until + 20); }

    /**
     * Called every screen refresh (up to 60 times a second on the renderer): a new frame only when something changed
     * or moves (a tap, a new lyric line, a line sliding in, words lighting up, the colour easing), else a few times a
     * second for the progress bar. Drawing every refresh kept the car's processor busy for nothing.
     */
    render() {
        const now = Date.now(), gpu = this.gpu();
        let gap;
        if (this.dirty || (this.wakeAt && now >= this.wakeAt)) gap = 0;
        else if (now < this.animUntil) gap = gpu ? 33 : 160;
        else if (now < this.slowUntil) gap = gpu ? 90 : 400;
        else gap = gpu ? 333 : 1000;
        if (now - this.lastDraw < gap) return null;
        this.dirty = false; this.lastDraw = now; this.wakeAt = 0;
        this.light = !gpu;                // software: no glow
        const cv = this.ctx.canvas(W, H);
        this.draw(cv, now);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }
    /** Draw again by then (ms clock), at the latest. */
    wake(at) { if (at > Date.now() && (!this.wakeAt || at < this.wakeAt)) this.wakeAt = at; }

    /** The whole page on cv (a record.js Recorder, or anything with its drawing calls). */
    draw(cv, now) {
        const a = this.app, bottom = G.pageBottom ? G.pageBottom(cv) : 512;
        cv.clear(C.bg);
        // the background takes the cover's colour (Portimao Blue without one), easing over as the song changes
        const np0 = this.tab === 'now' ? a.current() : null, img0 = np0 ? a.art.forSong(np0) : null;
        const want = img0 && img0.tint ? img0.tint : [41, 115, 224];
        const was = this.tint || want, k = 0.12;
        this.tint = [0, 1, 2].map((i) => was[i] + (want[i] - was[i]) * k);
        if (this.tint.some((v, i) => Math.abs(v - want[i]) > 1)) this.animUntil = now + 120;
        const T = this.tint, shade = (f, al) => [T[0] * f, T[1] * f, T[2] * f, al * 255];
        cv.gradientRect(0, 0, W, bottom + 8, [[0, shade(0.32, 1)], [0.45, shade(0.12, 1)], [1, C.bg]]);
        const sp = a.spotify;
        G.frame(cv, this.ctx.theme(), [], -1, [
            a.online() ? null : { text: 'OFFLINE', color: C.warn },
            sp.linked() ? { text: 'SPOTIFY', color: C.green } : null,
        ]);
        this.tabs(cv);
        if (this.tab === 'now') this.nowTab(cv, now, bottom);
        else if (this.tab === 'lists') this.listsTab(cv, bottom);
        else this.spotifyTab(cv, now, bottom);
        if (this.toast && now < this.toast.until) {
            const tw = cv.textWidth(this.toast.text, 22, font('label')) + 48;
            cv.roundRect(W / 2 - tw / 2, bottom - 58, tw, 44, 22, '#000000d0');
            cv.strokeRoundRect(W / 2 - tw / 2, bottom - 58, tw, 44, 22, 1.5, C.blue);
            cv.text(this.toast.text, W / 2, bottom - 29, 22, C.text, font('label', { align: 'center' }));
        }
    }

    tabs(cv) {
        let x = 40;
        TABS.forEach(([id, name]) => {
            const on = this.tab === id, w = cv.textWidth(name.toUpperCase(), 18, font('bold', { spacing: 2 })) + 40;
            if (on) cv.roundRect(x, 48, w, 38, 19, C.blue);
            else cv.strokeRoundRect(x, 48, w, 38, 19, 1.5, '#ffffff30');
            cv.text(name.toUpperCase(), x + w / 2, 73, 18, on ? '#ffffff' : C.dim, font('bold', { align: 'center', spacing: 2 }));
            cv.target(x, 44, w, 46, () => { this.tab = id; if (id === 'lists' && !this.app.spotify.playlists) this.app.spotify.refreshPlaylists(); this.kick(); }, 'tab:' + id, 19);
            x += w + 12;
        });
    }

    /* ---------------- Now Playing ---------------- */
    nowTab(cv, now, bottom) {
        const a = this.app, np = a.current();
        // the art (or the Hazway disc) and the song
        const ax = 40, ay = 98, as = 266;
        const img = a.art.forSong(np);
        if (img) { cv.image(img.id, ax, ay, as, as); cv.strokeRoundRect(ax, ay, as, as, 6, 1, '#ffffff22'); }
        else { this.disc(cv, ax + as / 2, ay + as / 2, as / 2 - 4, now, np && np.playing); if (np && np.playing) this.slowUntil = now + 200; }
        const tx = ax + as + 28, tw = 600 - tx;
        if (!np) {
            cv.text('Nothing playing', tx, ay + 40, 32, C.text, font('bold'));
            wrap(cv, 'Play something in Spotify through CarPlay, or pick a playlist.', 22, 'label', tw, 3).forEach((r, i) => cv.text(r, tx, ay + 84 + i * 30, 22, C.dim, font('label')));
        } else {
            cv.text(np.source === 'spotify' ? 'SPOTIFY' + (np.device ? ' · ' + plain(np.device).toUpperCase() : '') : 'NOW PLAYING', tx, ay + 14, 14, C.faint, font('bold', { spacing: 1.5 }));
            const rows = wrap(cv, plain(np.title), 32, 'bold', tw, 2);
            rows.forEach((r, i) => cv.text(r, tx, ay + 54 + i * 38, 32, C.text, font('bold')));
            const y1 = ay + 54 + rows.length * 38;
            const T = this.tint || [41, 115, 224], hi = T.map((v) => Math.min(255, v * 0.6 + 110));      // the cover's colour, lightened
            cv.text(fit(cv, plain(np.artist), 24, 'label', tw), tx, y1 + 2, 24, [hi[0], hi[1], hi[2], 255], font('label'));
            if (np.album) cv.text(fit(cv, plain(np.album), 20, 'label', tw), tx, y1 + 32, 20, C.dim, font('label'));
        }
        // progress, in the column beside the art
        const py = ay + as - 42, px0 = tx, pw = 600 - tx;
        const frac = np && np.duration ? Math.min(1, np.position / np.duration) : 0;
        cv.roundRect(px0, py, pw, 6, 3, '#ffffff1c');
        if (frac > 0) cv.roundRect(px0, py, Math.max(6, pw * frac), 6, 3, C.blue);
        if (frac > 0) cv.circle(px0 + pw * frac, py + 3, 8, '#ffffff');
        if (np && np.duration) {
            cv.text(clock(np.position), px0, py + 34, 18, C.dim, font('num'));
            cv.text('-' + clock(np.duration - np.position), px0 + pw, py + 34, 18, C.dim, font('num', { align: 'right' }));
        }
        // controls (Spotify), centred under the art and the song
        this.controls(cv, 320, 440, np);
        // the lyrics
        this.lyrics(cv, now, np);
    }

    /** The Hazway disc: grooves, the H on a Portimao label, a sheen that turns while it plays. */
    disc(cv, cx, cy, r, now, spin) {
        cv.circle(cx, cy, r, '#0a0c10');
        for (let i = 0; i < 9; i++) cv.arc(cx, cy, r * (0.48 + i * 0.055), r * (0.48 + i * 0.055) + 1, 0, 360, '#ffffff0d');
        const a0 = spin ? (now / 12) % 360 : 30;
        cv.arc(cx, cy, r * 0.46, r * 0.98, a0, a0 + 38, '#ffffff10');
        cv.arc(cx, cy, r * 0.46, r * 0.98, a0 + 180, a0 + 218, '#ffffff0a');
        cv.circle(cx, cy, r * 0.42, C.blueDeep);
        cv.circle(cx, cy, r * 0.42 - 3, '#0e3672');
        // the H: two slanted uprights and a rising blue crossbar (the cluster's monogram)
        const Hh = r * 0.26, sk = 0.2, sw = Hh * 0.17, gx = Hh * 0.46;
        const up = (ox) => [[cx + ox - sw + Hh * sk, cy - Hh], [cx + ox + sw + Hh * sk, cy - Hh], [cx + ox + sw - Hh * sk, cy + Hh], [cx + ox - sw - Hh * sk, cy + Hh]];
        cv.quad(up(-gx), '#f0f3f8'); cv.quad(up(gx), '#f0f3f8');
        const hb = Hh * 0.17, half = gx - sw, rise = 0.16;
        const P = (x, y) => [cx + x - y * sk, cy + y];
        cv.quad([P(-half, -hb + half * rise), P(half, -hb - half * rise), P(half, hb - half * rise), P(-half, hb + half * rise)], C.blueHi);
    }

    controls(cv, cx, cy, np) {
        const sp = this.app.spotify, on = sp.linked();
        if (!on) {
            // not linked: no dead buttons, one that says what they need
            const label = 'Link Spotify for play and skip', w = cv.textWidth(label, 18, font('bold')) + 56;
            cv.roundRect(cx - w / 2, cy - 24, w, 48, 24, '#ffffff12');
            cv.strokeRoundRect(cx - w / 2, cy - 24, w, 48, 24, 1.5, C.blue);
            cv.text(label, cx, cy + 6, 18, C.text, font('bold', { align: 'center' }));
            cv.target(cx - w / 2, cy - 28, w, 56, () => { this.tab = 'spotify'; this.kick(); }, 'ctl:link', 24);
            return;
        }
        const btn = (x, r, kind, run, key) => {
            cv.circle(x, cy, r, kind === 'play' ? (on ? C.blue : '#ffffff14') : '#ffffff10');
            const c = on ? '#ffffff' : C.faint;
            if (kind === 'play') {
                if (np && np.playing && np.source === 'spotify') { cv.fillRect(x - 10, cy - 13, 7, 26, c); cv.fillRect(x + 3, cy - 13, 7, 26, c); }
                else tri(cv, [[x - 8, cy - 14], [x + 14, cy], [x - 8, cy + 14]], c);
            } else {
                const d = kind === 'next' ? 1 : -1;
                tri(cv, [[x - 9 * d, cy - 11], [x + 7 * d, cy], [x - 9 * d, cy + 11]], c);
                cv.fillRect(d > 0 ? x + 7 : x - 10, cy - 11, 3, 22, c);
            }
            cv.target(x - r - 6, cy - r - 6, 2 * r + 12, 2 * r + 12, run, key, r + 6);
        };
        const go = (fn) => () => {
            if (!sp.linked()) { this.say('Link Spotify (the Spotify tab) to control the music from here'); return; }
            fn().catch((e) => this.say(String(e.message || e)));
        };
        btn(cx - 96, 30, 'prev', go(() => sp.previous()), 'ctl:prev');
        btn(cx, 38, 'play', go(() => sp.playPause()), 'ctl:play');
        btn(cx + 96, 30, 'next', go(() => sp.next()), 'ctl:next');
    }

    lyrics(cv, now, np) {
        const a = this.app, L = a.lyrics.state, set = (k) => this.ctx.settings.get(k);
        cv.roundRect(LYR.x - 20, LYR.top - 8, LYR.w + 40, LYR.bottom - LYR.top + 24, 18, '#ffffff06');
        const msg = (t, sub) => {
            cv.text(t, LYR.cx, 270, 30, C.dim, font('bold', { align: 'center' }));
            if (sub) wrap(cv, sub, 20, 'label', 760, 3).forEach((r, i) => cv.text(r, LYR.cx, 310 + i * 28, 20, C.faint, font('label', { align: 'center' })));
        };
        if (!np) return msg('Lyrics show here', 'They follow whatever plays: Spotify through CarPlay, or the car\'s own sources.');
        if (a.drivingLock()) return msg('Lyrics hidden while driving', 'Settings: Lyrics while driving');
        const st = L.status;
        if (st === 'loading') return msg('Finding the lyrics...');
        if (st === 'offline') return msg('Lyrics need internet', 'Turn on the MGU Store internet uplink (your phone\'s hotspot, a USB stick or Wi-Fi). Songs played before still show without it.');
        if (st === 'instrumental') return msg('Instrumental');
        if (st === 'notfound') return msg('No lyrics found for this song', 'Neither LRCLIB nor NetEase has it yet: asked again tomorrow.');
        if (st === 'error') return msg('Couldn\'t get the lyrics', L.why || '');
        let lines = [], cur = -1, timed = st === 'synced';
        if (timed) {
            lines = L.lines;
            const t = (np.position || 0) + (Number(set('lyricsOffset')) || 0);
            this.lyrT = t;
            for (let i = 0; i < lines.length; i++) { if (lines[i].t <= t + LEAD) cur = i; else break; }
            // the next line on time: drawn then, not at the next idle frame
            if (np.playing && lines[cur + 1]) this.wake(now + Math.max(0, (lines[cur + 1].t - LEAD - t) * 1000) + 5);
            if (np.playing && L.words && lines[cur] && lines[cur].words) this.animUntil = now + 150;      // words lighting up
        } else if (st === 'plain') {
            // not timed: the lyrics as a page that moves on with the song, every line the same (no guessed "now" line)
            return this.plainLyrics(cv, now, np, L.plain.filter((x) => x.trim()), L.source || 'LRCLIB');
        } else return msg('Lyrics show here');
        // a smooth step to the new line
        if (cur !== this.scroll.idx) { this.scroll = { idx: cur, from: this.scroll.idx < 0 ? cur : this.scroll.idx, at: now }; }
        const k = Math.min(1, (now - this.scroll.at) / 320), e = 1 - Math.pow(1 - k, 3);
        if (k < 1) this.animUntil = Math.max(this.animUntil, this.scroll.at + 340);
        const shift = (this.scroll.from - cur) * (1 - e);       // rows still to travel
        const big = set('lyricsSize') === 'large' ? 44 : 38, small = big - 10, rowH = big + 22;
        const midY = 282;
        cv.clip(LYR.x - 20, LYR.top - 4, LYR.w + 40, 460 - LYR.top);
        for (let d = -2; d <= 2; d++) {
            const i = cur + d;
            if (i < 0 || i >= lines.length) continue;
            const text = plain(lines[i].text) || (timed ? '· · ·' : '');
            if (!text) continue;
            const y = midY + (d - shift) * rowH;
            const isCur = d === 0;
            const dist = Math.abs(d - shift);
            const alpha = Math.max(0.08, 1 - dist * 0.44);
            const c = isCur ? C.text : G.withAlpha('#b8c4d6', alpha);
            if (isCur) {
                const rows = wrap(cv, text, big, 'bold', LYR.w - 40, 2);
                const y0 = y - (rows.length - 1) * (big + 4) / 2;
                const T = this.tint || [41, 115, 224], glow = [T[0], T[1], T[2], 34];
                if (L.words && lines[i].words && lines[i].words.length) { this.wordLine(cv, lines[i].words, y, big, T); continue; }
                rows.forEach((r, j) => {
                    const ty = y0 + j * (big + 4) + big * 0.35, f = font('bold', { align: 'center' });
                    // a soft halo in the cover's colour: the line drawn a few times around itself, faint
                    if (!this.light) [[-3, 0], [3, 0], [0, -3], [0, 3]].forEach(([dx, dy]) => cv.text(r, LYR.cx + dx, ty + dy, big, glow, f));
                    cv.text(r, LYR.cx, ty, big, c, f);
                });
            } else {
                cv.text(fit(cv, text, small, 'label', LYR.w - 40), LYR.cx, y + small * 0.35 + (d < 0 ? -10 : 10), small, c, font('label', { align: 'center' }));
            }
        }
        cv.noclip();
        // the source and the timing
        const fy = 500;
        const src = L.source || 'LRCLIB';
        cv.text(timed ? 'Lyrics: ' + src : 'Lyrics: ' + src + ' · not timed', LYR.x, fy, 16, C.faint, font('label'));
        if (timed) {
            const off = Number(set('lyricsOffset')) || 0;
            const lbl = 'Timing ' + (off > 0 ? '+' : '') + off.toFixed(2).replace(/0$/, '') + ' s';
            const rx = LYR.x + LYR.w, bw = 44;
            cv.text(lbl, rx - 2 * bw - 22, fy, 16, C.dim, font('label', { align: 'right' }));
            [['-', -0.25, rx - 2 * bw - 6], ['+', 0.25, rx - bw]].forEach(([s, dv, x]) => {
                cv.roundRect(x, fy - 26, bw, 34, 10, '#ffffff12');
                cv.text(s, x + bw / 2, fy - 2, 24, C.text, font('bold', { align: 'center' }));
                cv.target(x, fy - 30, bw, 42, () => this.ctx.settings.set('lyricsOffset', Math.max(-3, Math.min(3, Math.round((off + dv) * 4) / 4))), 'off:' + s, 10);
            });
        }
    }

    /**
     * The line being sung, word by word: words sung so far bright (with the halo), the one being sung filling in, the
     * rest dim. Up to two rows, centred on y.
     */
    plainLyrics(cv, now, np, lines, src) {
        if (!lines.length) return;
        const set = (k) => this.ctx.settings.get(k), size = set('lyricsSize') === 'large' ? 32 : 28, rowH = size + 18, show = 6;
        const frac = np.duration ? Math.min(1, Math.max(0, np.position / np.duration)) : 0;
        const first = Math.max(0, Math.min(lines.length - show, Math.round(frac * lines.length) - 2));
        cv.clip(LYR.x - 20, LYR.top - 4, LYR.w + 40, 460 - LYR.top);
        for (let i = 0; i < show && first + i < lines.length; i++) {
            cv.text(fit(cv, plain(lines[first + i]), size, 'label', LYR.w - 40), LYR.cx, LYR.top + 40 + i * rowH, size, '#d6deea', font('label', { align: 'center' }));
        }
        cv.noclip();
        cv.text('Lyrics: ' + src + ' · not timed for this song', LYR.x, 500, 16, C.faint, font('label'));
    }

    wordLine(cv, words, y, size, T) {
        const f = font('bold'), t = this.lyrT || 0, maxW = LYR.w - 40;
        const ws = words.map((w) => ({ w, s: plain(w.text) })).filter((x) => x.s);
        const rows = [[]];
        let rowW = 0;
        const space = cv.textWidth(' ', size, f);
        ws.forEach((x) => {
            x.width = cv.textWidth(x.s, size, f);
            const add = (rows[rows.length - 1].length ? space : 0) + x.width;
            if (rows[rows.length - 1].length && rowW + add > maxW && rows.length < 2) { rows.push([]); rowW = 0; }
            rows[rows.length - 1].push(x);
            rowW += (rows[rows.length - 1].length > 1 ? space : 0) + x.width;
        });
        const glow = [T[0], T[1], T[2], 34];
        const y0 = y - (rows.length - 1) * (size + 4) / 2;
        rows.forEach((row, j) => {
            const total = row.reduce((a, x, k) => a + x.width + (k ? space : 0), 0);
            let x = LYR.cx - total / 2;
            const ty = y0 + j * (size + 4) + size * 0.35;
            row.forEach((it) => {
                const k = it.w.d > 0 ? Math.max(0, Math.min(1, (t - it.w.t) / it.w.d)) : (t >= it.w.t ? 1 : 0);
                // the glow only on the word being sung (and none in software): a whole lit line of halos cost too much
                if (k > 0 && k < 1 && !this.light) [[-3, 0], [3, 0], [0, -3], [0, 3]].forEach(([dx, dy]) => cv.text(it.s, x + dx, ty + dy, size, [glow[0], glow[1], glow[2], glow[3] * k], f));
                const a = 0.38 + 0.62 * k;
                cv.text(it.s, x, ty, size, [240, 243, 248, Math.round(a * 255)], f);
                x += it.width + space;
            });
        });
    }

    /* ---------------- Playlists ---------------- */
    listsTab(cv, bottom) {
        const sp = this.app.spotify;
        if (!sp.linked()) return this.center(cv, 'Link Spotify to see your playlists', 'Open the Spotify tab and scan the code with your phone.', () => { this.tab = 'spotify'; this.kick(); }, 'Link Spotify');
        const all = sp.playlists;
        if (!all) return this.center(cv, 'Loading your playlists...');
        if (!all.length) return this.center(cv, 'No playlists yet', 'Playlists you make or follow in Spotify show here.');
        const cols = 3, rows = 5, per = cols * rows, pages = Math.max(1, Math.ceil(all.length / per));
        this.listPage = Math.min(this.listPage, pages - 1);
        const items = all.slice(this.listPage * per, this.listPage * per + per);
        const x0 = 40, y0 = 104, cw = 492, ch = 68, gap = 12;
        items.forEach((p, i) => {
            const c = i % cols, r = Math.floor(i / cols), x = x0 + c * (cw + gap), y = y0 + r * (ch + 8);
            cv.roundRect(x, y, cw, ch, 14, C.panel);
            cv.strokeRoundRect(x, y, cw, ch, 14, 1, '#ffffff12');
            cv.roundRect(x + 10, y + 10, ch - 20, ch - 20, 10, C.blueDeep);
            tri(cv, [[x + 28, y + 22], [x + 46, y + ch / 2], [x + 28, y + ch - 22]], C.blueHi);
            cv.text(fit(cv, plain(p.name) || 'Playlist', 22, 'bold', cw - ch - 24), x + ch + 6, y + 31, 22, C.text, font('bold'));
            const sub = (p.count ? p.count + ' songs' : '') + (p.owner ? (p.count ? ' · ' : '') + plain(p.owner) : '');
            cv.text(fit(cv, sub, 17, 'label', cw - ch - 24), x + ch + 6, y + 55, 17, C.dim, font('label'));
            cv.target(x, y, cw, ch, () => {
                sp.playContext(p.uri).then(() => { this.say('Playing ' + plain(p.name)); this.tab = 'now'; this.kick(); }).catch((e) => this.say(String(e.message || e)));
            }, 'pl:' + p.uri, 14);
        });
        if (pages > 1) {
            const y = 496;
            cv.text('Page ' + (this.listPage + 1) + ' of ' + pages, W / 2, y, 18, C.dim, font('label', { align: 'center' }));
            [['Previous', -1, W / 2 - 250], ['Next', 1, W / 2 + 130]].forEach(([s, d, x]) => {
                const can = this.listPage + d >= 0 && this.listPage + d < pages;
                cv.roundRect(x, y - 26, 120, 36, 18, can ? '#ffffff14' : '#ffffff06');
                cv.text(s, x + 60, y - 2, 18, can ? C.text : C.faint, font('bold', { align: 'center' }));
                if (can) cv.target(x, y - 30, 120, 44, () => { this.listPage += d; this.kick(); }, 'page:' + s, 18);
            });
        }
        cv.text('Refresh', W - 40, 73, 16, C.dim, font('label', { align: 'right' }));
        cv.target(W - 120, 50, 90, 36, () => { sp.refreshPlaylists(); this.say('Updating your playlists'); }, 'pl:refresh', 10);
    }

    /* ---------------- Spotify ---------------- */
    spotifyTab(cv, now, bottom) {
        const sp = this.app.spotify;
        const lx = 40, tw = 760;
        if (sp.status === 'pairing' && sp.pair) {
            const qx = 1050, qy = 100, qs = 380;
            this.qr(cv, sp.pair.url, qx, qy, qs);
            cv.text('Link your Spotify', lx, 136, 34, C.text, font('bold'));
            const steps = ['1  Scan this code with your phone\'s camera.', '2  Sign in to Spotify on the page that opens and tap Agree.',
                '3  This screen changes by itself once it is linked.'];
            steps.forEach((s, i) => cv.text(s, lx, 196 + i * 42, 24, C.text, font('label')));
            const left = Math.max(0, Math.round((sp.pair.until - now) / 1000));
            cv.text('The code works for ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2) + ' more.', lx, 346, 20, C.dim, font('label'));
            if (sp.why) wrap(cv, sp.why, 20, 'label', tw, 2).forEach((r, i) => cv.text(r, lx, 382 + i * 28, 20, C.warn, font('label')));
            this.button(cv, lx, 440, 'Cancel', () => sp.cancelPairing(), false);
            return;
        }
        if (sp.linked()) {
            cv.text('Spotify is linked', lx, 136, 34, C.text, font('bold'));
            if (sp.t.name) cv.text('Signed in as ' + plain(sp.t.name), lx, 178, 24, C.blueHi, font('label'));
            const lines = ['Now Playing shows the album art, and the buttons play, pause and skip on your phone\'s Spotify (so through CarPlay).',
                'Playlists starts any of your playlists.', 'Spotify Premium is needed for the buttons.'];
            let y = 226;
            lines.forEach((s) => wrap(cv, s, 21, 'label', 1100, 2).forEach((r) => { cv.text(r, lx, y, 21, C.dim, font('label')); y += 30; }));
            if (sp.why) cv.text(fit(cv, sp.why, 20, 'label', 1200), lx, y + 14, 20, C.warn, font('label'));
            this.button(cv, lx, 440, 'Unlink Spotify', () => { sp.unlink(); this.say('Spotify unlinked'); }, false);
            return;
        }
        cv.text('Link your Spotify', lx, 136, 34, C.text, font('bold'));
        const lines = ['See the album art, play, pause and skip, and start your playlists from here. Spotify keeps playing on your phone through CarPlay as now.',
            'You scan a code with your phone and sign in there: nothing to type on the car. Needs Spotify Premium and the car online (the MGU Store internet uplink).'];
        let y = 186;
        lines.forEach((s) => wrap(cv, s, 22, 'label', 1150, 3).forEach((r) => { cv.text(r, lx, y, 22, C.dim, font('label')); y += 32; }));
        y += 8;
        if (sp.why) { cv.text(fit(cv, sp.why, 20, 'label', 1200), lx, y, 20, C.warn, font('label')); y += 30; }
        if (!sp.configured()) cv.text('Not set up yet: the Spotify app ID is missing from app.json (config.spotify).', lx, y, 20, C.warn, font('label'));
        else this.button(cv, lx, 440, 'Link Spotify', () => sp.startPairing(), true);
    }

    qr(cv, text, x, y, size) {
        if (this.qrText !== text) {
            const q = qrcode(0, 'M'); q.addData(text); q.make();
            this.qrCode = q; this.qrText = text;
        }
        const q = this.qrCode, n = q.getModuleCount(), quiet = 3, m = Math.floor(size / (n + 2 * quiet));
        const s = m * (n + 2 * quiet), ox = x + (size - s) / 2, oy = y + (size - s) / 2;
        cv.roundRect(ox - 6, oy - 6, s + 12, s + 12, 12, '#ffffff');
        for (let r = 0; r < n; r++) {
            let run = -1;
            for (let c = 0; c <= n; c++) {
                const dark = c < n && q.isDark(r, c);
                if (dark && run < 0) run = c;
                if (!dark && run >= 0) { cv.fillRect(ox + (quiet + run) * m, oy + (quiet + r) * m, (c - run) * m, m, '#000000'); run = -1; }
            }
        }
    }

    button(cv, x, y, label, run, primary) {
        const w = cv.textWidth(label, 22, font('bold')) + 56;
        cv.roundRect(x, y, w, 50, 25, primary ? C.blue : '#ffffff16');
        cv.text(label, x + w / 2, y + 33, 22, '#ffffff', font('bold', { align: 'center' }));
        cv.target(x, y - 4, w, 58, () => { run(); this.kick(); }, 'btn:' + label, 25);
    }

    center(cv, title, sub, run, label) {
        cv.text(title, W / 2, 250, 30, C.text, font('bold', { align: 'center' }));
        if (sub) cv.text(sub, W / 2, 292, 21, C.dim, font('label', { align: 'center' }));
        if (run) {
            const w = cv.textWidth(label, 22, font('bold')) + 56;
            this.button(cv, W / 2 - w / 2, 330, label, run, true);
        }
    }
}

module.exports = { Page, W, H };
