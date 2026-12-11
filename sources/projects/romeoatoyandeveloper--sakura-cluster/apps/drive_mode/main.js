'use strict';
/**
 * Drive Mode: the instrument cluster shows the drive mode picked with the car's buttons, big and in its colour
 * (SPORT red, ECO PRO green, COMFORT and ADAPTIVE blue, ELECTRIC cyan; by the car's own name for it, also one we don't
 * know), a plug-in hybrid's eDrive mode under it when the car puts it in the name (HYBRID, ELECTRIC), the speed and gear
 * under that. One layout, hud/layouts/drivemode.json, drawn by the engine Cluster Themes uses (shared/hud.js) on the
 * 1920x720 "panel" target through cluster-render.
 *
 * The center screen is a small page: the mode now, whether it shows on the cluster (setting "hudLayout": the
 * layout or "off"), a note while Cluster Themes draws on the cluster too (its screen file, shared/screen.js), and
 * what the car sends: its drive mode values since the start and the drive mode check's signals (config.modeCheck),
 * for a photo when a mode doesn't show.
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const HudApp = require('./hud');

const W = 1600, H = 520, X0 = 40;
const C = { bg: '#05070a', text: '#f2f4f8', dim: '#8d97a8', border: '#ffffff40', ink: '#05070a', amber: '#f2b33d' };
// a word of the mode's name -> its colour (as the layout's "lit" list)
const NAME_COLOR = [['SPORT', '#ff3a2c'], ['ECO', '#46de8c'], ['EFFICIEN', '#46de8c'], ['COMFORT', '#60a8ff'], ['ADAPTIVE', '#60a8ff'],
    ['ELECTRIC', '#28e0ff'], ['HYBRID', '#60a8ff']];
const B = { font: 'bold', literal: true };
const L = { font: 'label', literal: true };
// Cluster Themes says here whether it draws a theme now (shared/screen.js)
const CLUSTER_THEMES = '/dev/shm/bimmer-lab/cluster.json';

class Page {
    constructor(ctx, hud) { this.ctx = ctx; this.hud = hud; this.status = ''; }

    start() {
        this.loop = this.ctx.loop('MAIN', 4, () => this.render());
        this.hud.onStatus((s) => { this.status = s; this.kick(); });
        this.ctx.onTap(() => this.kick());
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }
    on() { return this.ctx.settings.get('hudLayout') !== 'off'; }

    /** Cluster Themes is drawing on the cluster now (its file fresh and "on") */
    otherOn() {
        try {
            const f = JSON.parse(fs.readFileSync(CLUSTER_THEMES, 'utf8'));
            return f.on === true && Date.now() - f.at < 7000;
        } catch (e) { return false; }
    }

    render() {
        const cv = this.ctx.canvas(W, H);
        cv.clear(C.bg);
        G.frame(cv, this.ctx.theme(), [], -1, []);
        const mode = this.hud._token('modeName'), ed = this.hud._token('eDrive');
        const words = ' ' + mode + ' ' + ed, hit = NAME_COLOR.find((c) => words.indexOf(' ' + c[0]) >= 0);
        cv.text('Drive mode now', X0, 110, 18, C.dim, B);
        const w = mode ? cv.textWidth(mode, 64, B) : 0;
        cv.text(mode || 'Not seen yet: press a drive mode button', X0, 186, mode ? 64 : 26, mode ? (hit ? hit[1] : C.text) : C.dim, B);
        if (ed) cv.text(ed, X0 + w + 28, 186, 32, ed.indexOf('ELECTRIC') >= 0 ? '#28e0ff' : C.dim, B);
        const on = this.on();
        cv.text(on ? 'On the cluster: the drive mode, with your speed and gear under it.' : 'Off: BMW\'s own cluster shows.', X0, 236, 18, C.text, L);
        pill(cv, X0, 258, 300, 50, on ? 'Turn off' : 'Show on the cluster', on ? 'outline' : 'primary',
            () => { this.ctx.settings.set('hudLayout', on ? 'off' : 'drivemode'); this.kick(); }, 'onoff');
        if (on && this.otherOn()) {
            cv.text('Cluster Themes is drawing on the cluster too. In Cluster Themes, pick Off (BMW\'s own cluster)', X0 + 340, 278, 16, C.amber, L);
            cv.text('for its theme and for each drive mode, so only this one shows.', X0 + 340, 300, 16, C.amber, L);
        }
        // what the car sends, for a photo when a mode doesn't show
        cv.text('What the car sends', X0, 352, 15, C.dim, B);
        cv.text('Drive mode values since the start: ' + (this.hud.driveSeen.length ? this.hud.driveSeen.join('   ') : 'none yet'), X0, 376, 14, C.text, L);
        this.hud.modeDiagLines(['HMI', 'MDrive', 'Engine', 'Sport2']).forEach((t, i) => cv.text(t.slice(0, 190), X0, 400 + i * 20, 13, C.dim, L));
        if (this.status) cv.text(this.status.slice(0, 150), X0, H - 14, 13, C.dim, L);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }
}

function pill(cv, x, y, w, h, text, kind, run, key) {
    let fg = C.text;
    if (kind === 'primary') { cv.roundRect(x, y, w, h, h / 2, C.text); fg = C.ink; }
    else cv.strokeRoundRect(x, y, w, h, h / 2, 1, C.border);
    cv.text(text, x + w / 2, y + h / 2 + 6, 17, fg, { font: 'bold', literal: true, align: 'center' });
    cv.target(x, y, w, h, run, key, h / 2);
}

mgu.run({
    start(ctx) {
        let hud;
        try {
            hud = new HudApp(ctx);
        } catch (e) {
            // nothing drawn, but stay up: an exit here would count as a crash on the car
            ctx.log.error('Drive Mode failed to start: ' + (e && e.stack || e));
            return;
        }
        hud.start();
        new Page(ctx, hud).start();
        process.on('exit', () => { try { hud.stop(); } catch (e) { /* exiting anyway */ } });
    },
});
