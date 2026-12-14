'use strict';
/**
 * qm_tune.js - the Queensland Motorsport Tune Analyser page.
 *
 * Do a full-throttle pull (qm_pull.js catches it by itself); this page then goes through the whole pull and says,
 * in plain words, what it found: lambda (too lean / too rich), boost against the engine's own boost target
 * (under, over, spikes, spool), ignition timing drops (knock), intake air heat, fuel pressure (HPFP / LPFP), and
 * whether the pull was long enough to tell. Each finding is OK / WATCH / CHECK with what to do about it, and a
 * chart over rpm shows boost against target, lambda and timing.
 *
 * The limits are general ones for a turbo petrol engine on pump fuel (BMW B58 / S58 tunes run about lambda
 * 0.78-0.88 at full load); they are a guide, not a dyno.
 *
 *   analyse(samples) -> { verdict, findings: [{ sev: 'ok'|'watch'|'check'|'info', title, detail }], stats, series }
 *   drawTune(cv, t, G, ui, lay)   ui = { pull: lastPull or null, P, pU, T, tU, active (a pull running) }
 */
const GOLD = '#f5b814', CREAM = '#f4f0e6', DIM = '#9ea2a9', RED = '#e5172f', GREEN = '#3ddc84', BLUE = '#5aa9ff', ORANGE = '#ff7a1a';
const SEV = { ok: [GREEN, 'OK'], watch: [ORANGE, 'WATCH'], check: [RED, 'CHECK'], info: [BLUE, 'INFO'] };
const isNum = (x) => typeof x === 'number' && isFinite(x);
const I = { t: 0, rpm: 1, boost: 2, lam: 3, iat: 4, tim: 5, bt: 6, hp: 7, lp: 8, thr: 9, spd: 10, oil: 11, cool: 12, lt: 13, la: 14 };

function analyse(S) {
    const F = [], at = (i) => S.filter((s) => isNum(s[i]));
    const rpmFmt = (r) => Math.round(r / 100) * 100;
    const boosts = at(I.boost), peak = boosts.length ? Math.max.apply(null, boosts.map((s) => s[I.boost])) : null;
    const rpm0 = S[0][I.rpm], rpm1 = Math.max.apply(null, S.map((s) => s[I.rpm]));
    const stats = { rpm0, rpm1, secs: (S[S.length - 1][I.t] - S[0][I.t]) / 1000, peak };

    // the pull itself: long enough, and the engine warm
    if (rpm1 - rpm0 < 2500) F.push({ sev: 'info', title: 'Short pull', detail: 'For a full check: 3rd gear, full throttle from about 2,500 rpm to near the redline.' });
    const oil = at(I.oil);
    if (oil.length && oil[0][I.oil] < 75) F.push({ sev: 'watch', title: 'Oil wasn\'t warm', detail: 'Oil at {t0} at the start: the engine runs safe-mode fuelling and timing until it\'s warm, and full throttle on cold oil wears it. Pull again with the oil over 80 °C.', t0: oil[0][I.oil] });

    // lambda at full load (boost at 60 % of its peak or more)
    const hi = S.filter((s) => isNum(s[I.lam]) && (peak && peak > 0.5 && isNum(s[I.boost]) ? s[I.boost] >= peak * 0.6 : true));
    if (!hi.length) F.push({ sev: 'info', title: 'No lambda data', detail: 'The engine unit sent no lambda during the pull.' });
    else {
        const mx = hi.reduce((a, s) => (s[I.lam] > a[I.lam] ? s : a)), mn = hi.reduce((a, s) => (s[I.lam] < a[I.lam] ? s : a));
        stats.lamMin = mn[I.lam]; stats.lamMax = mx[I.lam];
        if (mx[I.lam] > 0.92) F.push({ sev: 'check', title: 'Lean at ' + rpmFmt(mx[I.rpm]) + ' rpm · LAMBDA ' + mx[I.lam].toFixed(2), detail: 'Too lean for full boost. Stop pulling and check: fuel / ethanol content, low-pressure fuel pump, and the tune\'s fuelling.' });
        else if (mx[I.lam] > 0.88) F.push({ sev: 'watch', title: 'Leaning out to LAMBDA ' + mx[I.lam].toFixed(2) + ' at ' + rpmFmt(mx[I.rpm]) + ' rpm', detail: 'On the lean side for full boost. Watch it on hot days and on fuel you don\'t know.' });
        if (mn[I.lam] < 0.72) F.push({ sev: 'watch', title: 'Very rich · LAMBDA ' + mn[I.lam].toFixed(2) + ' at ' + rpmFmt(mn[I.rpm]) + ' rpm', detail: 'Richer than it needs to be: costs power and fouls plugs. The tune may be over-fuelling, or the ethanol setting is higher than what\'s in the tank.' });
        if (mx[I.lam] <= 0.88 && mn[I.lam] >= 0.72) F.push({ sev: 'ok', title: 'Fuelling safe · LAMBDA ' + mn[I.lam].toFixed(2) + '–' + mx[I.lam].toFixed(2), detail: 'In the usual range for a tuned turbo engine at full load.' });
    }

    // boost against the engine's own target
    const pairs = S.filter((s) => isNum(s[I.boost]) && isNum(s[I.bt]));
    if (pairs.length >= 4) {
        const tmax = Math.max.apply(null, pairs.map((s) => s[I.bt]));
        const steady = pairs.filter((s) => s[I.bt] >= tmax * 0.7);
        const err = steady.length ? steady.reduce((a, s) => a + (s[I.boost] - s[I.bt]), 0) / steady.length : 0;
        const over = pairs.reduce((a, s) => (s[I.boost] - s[I.bt] > a.d ? { d: s[I.boost] - s[I.bt], r: s[I.rpm] } : a), { d: -9, r: 0 });
        const spool = pairs.find((s) => s[I.boost] >= tmax * 0.9);
        stats.target = tmax; stats.boostErr = err; stats.spool = spool ? spool[I.rpm] : null;
        if (err < -0.25) F.push({ sev: 'check', title: 'Boost under target', detail: 'About {u} below what the engine asks for. Look for a boost leak (smoke test), the wastegate, or the turbo at its limit.', u: -err });
        else if (err < -0.12) F.push({ sev: 'watch', title: 'Boost a little under target', detail: 'About {u} short. A small leak or a hot day; worth a smoke test if it grows.', u: -err });
        if (over.d > 0.25) F.push({ sev: 'watch', title: 'Boost spike at ' + rpmFmt(over.r) + ' rpm', detail: '{u} over target for a moment: wastegate control in the tune (or a sticking wastegate).', u: over.d });
        if (err >= -0.12 && over.d <= 0.25) F.push({ sev: 'ok', title: 'Boost on target', detail: 'Follows what the engine asks for, within {u}.', u: Math.max(Math.abs(err), 0.03) });
        if (spool) F.push({ sev: 'info', title: 'Full boost from ' + rpmFmt(spool[I.rpm]) + ' rpm', detail: '90 % of the target reached here (spool).' });
    } else if (boosts.length) {
        const tail = boosts.slice(Math.floor(boosts.length * 0.8)).map((s) => s[I.boost]), avg = tail.reduce((a, b) => a + b, 0) / (tail.length || 1);
        if (peak > 0.3 && avg < peak * 0.8) F.push({ sev: 'watch', title: 'Boost fades at the top', detail: 'Drops to ' + Math.round(avg / peak * 100) + ' % of its peak near the redline (no boost target from this engine unit to compare).' });
        else F.push({ sev: 'info', title: 'No boost target', detail: 'The engine unit sent no boost target, so only the boost itself is checked: it holds to the top.' });
    }

    // engine load against its target: the engine (or the tune) holding torque back
    const ld = S.filter((s) => isNum(s[I.lt]) && isNum(s[I.la]) && s[I.lt] > 40);
    if (ld.length >= 4) {
        const short = ld.reduce((a, s) => a + (s[I.la] - s[I.lt]) / s[I.lt], 0) / ld.length;
        stats.loadErr = short;
        if (short < -0.12) F.push({ sev: 'check', title: 'Torque held back · load ' + Math.round(-short * 100) + ' % under target', detail: 'The engine isn\'t making the load it asks for: a torque limit in the tune, or the engine protecting itself (heat, knock, boost). Check the other findings for why.' });
        else if (short < -0.06) F.push({ sev: 'watch', title: 'Load a little under target', detail: 'About ' + Math.round(-short * 100) + ' % short of what the engine asks for.' });
        else F.push({ sev: 'ok', title: 'Load on target', detail: 'The engine makes the load (torque) it asks for.' });
    }

    // ignition timing: a sudden drop is the engine pulling timing (knock)
    const tim = at(I.tim);
    if (tim.length >= 3) {
        let drop = { d: 0, r: 0 };
        for (let i = 1; i < tim.length; i++) { const d = tim[i - 1][I.tim] - tim[i][I.tim]; if (d > drop.d) drop = { d, r: tim[i][I.rpm] }; }
        stats.timMin = Math.min.apply(null, tim.map((s) => s[I.tim]));
        const topT = tim.filter((s) => s[I.rpm] >= rpm0 + (rpm1 - rpm0) * 0.7), avgTop = topT.length ? topT.reduce((a, s) => a + s[I.tim], 0) / topT.length : null;
        stats.timTop = avgTop;
        if (avgTop != null && avgTop < 2) F.push({ sev: 'watch', title: 'Low timing at the top · ' + avgTop.toFixed(1) + '°', detail: 'Little ignition advance near the redline: the engine is protecting itself (fuel quality or heat), so power is down. Higher octane or a cooler engine helps.' });
        if (drop.d > 4) F.push({ sev: 'check', title: 'Timing pulled ' + drop.d.toFixed(1) + '° at ' + rpmFmt(drop.r) + ' rpm', detail: 'The engine is backing off timing (knock). Try higher octane, a cooler engine and intake, or a milder map.' });
        else if (drop.d > 2.5) F.push({ sev: 'watch', title: 'Small timing drop ' + drop.d.toFixed(1) + '° at ' + rpmFmt(drop.r) + ' rpm', detail: 'A little knock correction. Normal now and then; worth watching if it repeats.' });
        else F.push({ sev: 'ok', title: 'No knock seen', detail: 'Ignition timing held steady through the pull.' });
    } else F.push({ sev: 'info', title: 'No timing data', detail: 'The engine unit sent no ignition timing during the pull.' });

    // intake air heat
    const iat = at(I.iat);
    if (iat.length >= 2) {
        const rise = iat[iat.length - 1][I.iat] - iat[0][I.iat];
        stats.iatRise = rise; stats.iatEnd = iat[iat.length - 1][I.iat];
        if (rise > 25) F.push({ sev: 'check', title: 'Intake air heats up fast', detail: 'Up {t} in one pull: the intercooler is heat-soaked or too small. Let it cool before the next one.', t: rise });
        else if (rise > 15) F.push({ sev: 'watch', title: 'Intake air warms up', detail: 'Up {t} in the pull. An upgraded intercooler would hold power for longer.', t: rise });
        else F.push({ sev: 'ok', title: 'Intake air stays cool', detail: 'Up {t} through the pull.', t: Math.max(0, rise) });
    }

    // fuel pressure
    const hp = at(I.hp);
    if (hp.length >= 3) {
        const start = hp.slice(0, 2).reduce((a, s) => a + s[I.hp], 0) / 2, min = hp.reduce((a, s) => (s[I.hp] < a[I.hp] ? s : a));
        stats.hpMin = min[I.hp];
        if (start > 50 && min[I.hp] < start * 0.8) F.push({ sev: 'check', title: 'High-pressure fuel drops at ' + rpmFmt(min[I.rpm]) + ' rpm', detail: 'From ' + Math.round(start) + ' to ' + Math.round(min[I.hp]) + ' bar: the high-pressure pump is at its limit (common with ethanol). Back off the ethanol or upgrade the pump.' });
        else F.push({ sev: 'ok', title: 'High-pressure fuel holds', detail: 'Lowest ' + Math.round(min[I.hp]) + ' bar.' });
    }
    const lp = at(I.lp);
    if (lp.length >= 3) {
        const min = lp.reduce((a, s) => (s[I.lp] < a[I.lp] ? s : a));
        stats.lpMin = min[I.lp];
        if (min[I.lp] < 3.5) F.push({ sev: 'check', title: 'Low-pressure fuel drops to ' + min[I.lp].toFixed(1) + ' bar', detail: 'The in-tank pump can\'t keep up: this leads to a lean pull. Check the pump (and an upgrade for ethanol).' });
        else if (min[I.lp] < 4.5) F.push({ sev: 'watch', title: 'Low-pressure fuel ' + min[I.lp].toFixed(1) + ' bar', detail: 'On the low side at full load.' });
    }

    const worst = F.some((f) => f.sev === 'check') ? 'check' : F.some((f) => f.sev === 'watch') ? 'watch' : 'ok';
    const order = { check: 0, watch: 1, ok: 2, info: 3 };
    F.sort((a, b) => order[a.sev] - order[b.sev]);
    return { verdict: worst, findings: F, stats };
}

/* ---------------- the page ---------------- */
/** An empty panel's grid of tiles (what this page will show), title over it, a line under it. */
function infoTiles(cv, x, y, w, h, title, items, foot, footColor) {
    cv.text(title, x + 26, y + 40, 14, '#9ea2a9', { font: 'bold', spacing: 0.3 });
    const cols = w > 1050 && items.length % 4 === 0 ? 4 : w > 900 && items.length % 3 === 0 ? 3 : 2, gap = 12, tw = (w - 52 - (cols - 1) * gap) / cols, rows = Math.ceil(items.length / cols);
    const th = Math.max(56, Math.min(84, (h - 64 - 44 - (rows - 1) * gap) / rows));
    items.forEach((it, i) => {
        const tx = x + 26 + (i % cols) * (tw + gap), ty = y + 60 + Math.floor(i / cols) * (th + gap);
        cv.fill([[tx, ty], [tx + tw - 10, ty], [tx + tw, ty + 10], [tx + tw, ty + th], [tx, ty + th]], '#1b1e23');
        cv.fillRect(tx, ty, 36, 3, it[2] || '#f5b814');
        cv.text(it[0], tx + 16, ty + th / 2 - 2, 17, '#f4f0e6', { font: 'bold', spacing: 0.15 });
        let s = it[1];
        while (s.length > 6 && cv.textWidth(s, 14) > tw - 30) s = s.slice(0, -2);
        if (s !== it[1]) s = s.replace(/\s*\S?$/, '') + '…';
        cv.text(s, tx + 16, ty + th / 2 + 20, 14, '#9ea2a9');
    });
    if (foot) cv.text(foot, x + w / 2, y + h - 22, 18, footColor || '#5a5e66', { align: 'center', font: 'bold', spacing: 0.3 });
}
function panel(cv, x, y, w, h) {
    const k = 22;
    cv.fill([[x, y], [x + w - k, y], [x + w, y + k], [x + w, y + h], [x + k, y + h], [x, y + h - k]], '#15171b');
    cv.fillRect(x, y, 96, 3, GOLD);
}
function wrap(cv, s, size, w, opt) {
    const words = String(s).split(' '), lines = [];
    let cur = '';
    words.forEach((wd) => { const t = cur ? cur + ' ' + wd : wd; if (cv.textWidth(t, size, opt) > w && cur) { lines.push(cur); cur = wd; } else cur = t; });
    if (cur) lines.push(cur);
    return lines;
}
const fitTxt = (cv, s2, size, w, opt) => { if (cv.textWidth(s2, size, opt) <= w) return s2; while (s2.length > 3 && cv.textWidth(s2 + '...', size, opt) > w) s2 = s2.slice(0, -1); return s2 + '...'; };
const VERDICT = { ok: ['LOOKS HEALTHY', GREEN], watch: ['KEEP AN EYE ON IT', ORANGE], check: ['STOP AND CHECK', RED] };

let cache = { id: null, res: null };
function drawTune(cv, t, G, ui, lay) {
    lay = lay || {};
    const W = lay.W || 1600, top = G.TOP + 18, bot = (lay.bottom || G.BOTTOM) - 8, offX = lay.offX || 0;
    const list = ui.pulls || (ui.pull ? [ui.pull] : []), st0 = ui.state || {};
    st0.sel = Math.max(0, Math.min(list.length - 1, st0.sel || 0));
    const pull = list[st0.sel] || null;
    const lx = 24, lw = 700, rx = lx + lw + 24, rw = W - 24 - rx;
    panel(cv, lx, top, lw, bot - top);
    panel(cv, rx, top, rw, bot - top);
    if (ui.active) {
        cv.text('PULL RUNNING...', lx + lw / 2, top + (bot - top) / 2, 40, GOLD, { align: 'center', font: 'bold', spacing: 0.2 });
        cv.text('Keep it pinned to near the redline, then lift', lx + lw / 2, top + (bot - top) / 2 + 40, 18, DIM, { align: 'center' });
    }
    if (!pull || !pull.samples || pull.samples.length < 5) {
        if (!ui.active) {
            cv.text('TUNE ANALYSER', lx + 26, top + 44, 28, CREAM, { font: 'bold', spacing: 0.1 });
            // the steps, live: done ones ticked green, the one you're on gold, the rest grey
            const oil = ui.oil, warm = isNum(oil) && oil >= 80;
            const oilTxt = isNum(oil) ? ' · now ' + Math.round(ui.tU === '°F' ? oil * 1.8 + 32 : oil) + ' ' + (ui.tU || '°C') : '';
            const steps = ['Warm up: oil over ' + (ui.tU === '°F' ? '176 °F' : '80 °C') + (oilTxt || '.'), 'Somewhere safe and legal: a track or a closed road.', '3rd gear, about 2,500 rpm, then full throttle.', 'Hold it to near the redline, then lift.', 'The analysis shows here, and on the cluster.'];
            const at = warm ? 2 : 0;       // step 2 can't be seen from the car: it counts as done once warm
            steps.forEach((s2, i) => {
                const y = top + 100 + i * 62, done = i < at, now = i === at;
                cv.circle(lx + 46, y - 6, 18, done ? GREEN : now ? GOLD : '#2a2d33');
                if (done) cv.polyline([[lx + 38, y - 6], [lx + 44, y], [lx + 55, y - 13]], 3, '#111111');
                else cv.text(String(i + 1), lx + 46, y + 1, 18, now ? '#111111' : CREAM, { align: 'center', font: 'bold' });
                cv.text(s2, lx + 80, y + 1, 19, done ? DIM : now ? CREAM : '#cfcbc2', now ? { font: 'bold' } : undefined);
            });
            cv.text(warm ? 'Ready: do a full-throttle pull' : 'Warming up...', lx + 26, bot - 24, 16, warm ? GREEN : ORANGE, { font: 'bold', spacing: 0.2 });
        }
        infoTiles(cv, rx, top, rw, bot - top, 'WHAT A PULL IS CHECKED FOR', [
            ['FUELLING', 'Lambda under boost: lean or too rich', GREEN], ['BOOST', 'Against target, spikes, fade at the top', GOLD],
            ['LOAD', 'Torque the engine asked for vs got', GOLD], ['TIMING', 'Pulled timing: signs of knock', ORANGE],
            ['INTAKE AIR', 'How fast the charge air heats up', BLUE], ['HIGH-PRESSURE FUEL', 'Does the pump hold to the redline', BLUE],
            ['LOW-PRESSURE FUEL', 'The in-tank pump keeping up', BLUE], ['OIL', 'Warm enough for the pull to count', ORANGE]],
            'WAITING FOR A PULL');
        return;
    }
    if (cache.id !== pull.report.id) cache = { id: pull.report.id, res: analyse(pull.samples) };
    const res = cache.res, st = res.stats, P = ui.P || ((b) => b), pU = ui.pU || 'bar';
    const fill = (s2, f) => s2.replace('{u}', isNum(f.u) ? P(f.u).toFixed(1) + ' ' + pU : '').replace('{t}', isNum(f.t) ? Math.round(ui.tU === '°F' ? f.t * 1.8 : f.t) + ' ' + (ui.tU || '°C') : '')
        .replace('{t0}', isNum(f.t0) ? Math.round(ui.tU === '°F' ? f.t0 * 1.8 + 32 : f.t0) + ' ' + (ui.tU || '°C') : '');

    if (!ui.active) {
        // verdict and findings
        const v = VERDICT[res.verdict], nC = res.findings.filter((f) => f.sev === 'check').length, nW = res.findings.filter((f) => f.sev === 'watch').length;
        cv.text(v[0], lx + 26, top + 46, 30, v[1], { font: 'bold', spacing: 0.15 });
        const r = pull.report, d = new Date(r.at);
        // the last pulls: LATEST, 2 .. 5 (tap one to see it)
        list.forEach((pp, i) => {
            const bw = i ? 40 : 84, bx = lx + lw - 26 - (list.length - 1) * 48 - 92 + (i ? 92 + (i - 1) * 48 : 0), on = i === st0.sel, by = top + 20;
            cv.quad([[bx + 6, by], [bx + bw + 6, by], [bx + bw, by + 30], [bx, by + 30]], on ? GOLD : '#1e2126');
            cv.text(i ? String(i + 1) : 'LATEST', bx + bw / 2 + 3, by + 21, 14, on ? '#111111' : CREAM, { align: 'center', font: 'bold', spacing: 0.15 });
            if (typeof cv.target === 'function') cv.target(bx + offX, by, bw + 6, 30, () => { st0.sel = i; }, 'tune.h' + i, 6, 6);
        });
        cv.text('GEAR ' + r.gear + ' · ' + Math.round(st.rpm0 / 10) * 10 + '–' + Math.round(st.rpm1 / 10) * 10 + ' RPM · ' + st.secs.toFixed(1) + ' S · ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2), lx + 26, top + 72, 14, DIM, { font: 'bold', spacing: 0.2 });
        let y = top + 86;
        let hidden = 0;
        res.findings.forEach((f, k) => {
            const c = SEV[f.sev], left = res.findings.length - k;
            // two lines of detail while there's room for the rest, else one
            let lines = wrap(cv, fill(f.detail, f), 15, lw - 160, {});
            if (lines.length > 1 && (bot - 10 - y) < left * 50 + 20) lines = [fitTxt(cv, lines.join(' '), 15, lw - 160, {})];
            lines = lines.slice(0, 2);
            if (f.sev === 'ok' || f.sev === 'info') lines = [];      // the good news: the title says it
            const h = lines.length ? 34 + lines.length * 19 : 40;
            if (y + h > bot - 10) { hidden++; return; }
            cv.fillRect(lx + 20, y, lw - 40, h - 6, '#1a1d21');
            cv.fillRect(lx + 20, y, 4, h - 6, c[0]);
            cv.roundRect(lx + 36, y + 9, 70, 22, 5, c[0]);
            cv.text(c[1], lx + 71, y + 25, 13, '#111111', { align: 'center', font: 'bold', spacing: 0.2 });
            cv.text(fill(f.title, f), lx + 120, y + 26, 18, CREAM, { font: 'bold' });
            lines.forEach((ln, i) => cv.text(ln, lx + 120, y + 47 + i * 19, 15, '#cfcbc2'));
            y += h;
        });
        if (hidden) cv.text('+' + hidden + ' MORE', lx + lw - 26, top + 72, 14, GOLD, { align: 'right', font: 'bold', spacing: 0.2 });
    }

    // the chart over rpm: boost (gold) vs target (white), lambda (blue), timing (green)
    cv.text('OVER RPM', rx + 26, top + 40, 16, DIM, { font: 'bold', spacing: 0.3 });
    [['BOOST', GOLD], ['TARGET', CREAM], ['LAMBDA', BLUE], ['TIMING', GREEN]].forEach((l, i) => {
        const x = rx + rw - 410 + i * 100;
        cv.fillRect(x, top + 33, 16, 4, l[1]);
        cv.text(l[0], x + 22, top + 40, 13, '#cfcbc2', { font: 'bold', spacing: 0.15 });
    });
    const px = rx + 50, py = top + 62, pw = rw - 80, ph = bot - py - 120;
    const S = pull.samples, r0 = Math.floor(st.rpm0 / 500) * 500, r1 = Math.ceil(st.rpm1 / 500) * 500;
    const X = (r) => px + (r - r0) / Math.max(1, r1 - r0) * pw;
    for (let r = r0; r <= r1; r += 500) {
        cv.fillRect(Math.round(X(r)), py, 1, ph, '#22252a');
        if (r % 1000 === 0) cv.text(String(r / 1000), X(r), py + ph + 18, 13, DIM, { align: 'center', font: 'bold' });
    }
    cv.text('×1000 rpm', px + pw, py + ph + 36, 12, '#5a5e66', { align: 'right' });
    const bmax = Math.max(0.5, st.peak || 0, st.target || 0) * 1.1;
    const line = (i, lo, hi, c, w) => {
        const pts = S.filter((s) => isNum(s[i])).map((s) => [X(s[1]), py + ph * (1 - Math.max(0, Math.min(1, (s[i] - lo) / (hi - lo))))]);
        if (pts.length > 1) cv.polyline(pts, w, c);
    };
    line(I.bt, -0.2, bmax, CREAM, 2);
    line(I.boost, -0.2, bmax, GOLD, 3.5);
    line(I.lam, 0.65, 1.1, BLUE, 2.5);
    line(I.tim, -5, 25, GREEN, 2);
    cv.text(P(bmax).toFixed(0) + ' ' + pU, px - 8, py + 12, 12, GOLD, { align: 'right', font: 'bold' });
    cv.text('1.1', px + pw + 6, py + 12, 12, BLUE, { font: 'bold' });
    cv.text('0.65', px + pw + 6, py + ph, 12, BLUE, { font: 'bold' });
    // the numbers under the chart
    const nums = [
        ['PEAK BOOST', isNum(st.peak) ? P(st.peak).toFixed(1) + ' ' + pU : '--'],
        ['TARGET', isNum(st.target) ? P(st.target).toFixed(1) + ' ' + pU : '--'],
        ['LAMBDA', isNum(st.lamMin) ? st.lamMin.toFixed(2) + '–' + st.lamMax.toFixed(2) : '--'],
        ['IAT RISE', isNum(st.iatRise) ? '+' + Math.round(ui.tU === '°F' ? st.iatRise * 1.8 : st.iatRise) + (ui.tU || '°C') : '--'],
        ['SPOOL', isNum(st.spool) ? Math.round(st.spool / 100) * 100 + '' : '--'],
    ];
    const nw = (rw - 52) / nums.length;
    nums.forEach((n, i) => {
        const x = rx + 26 + i * nw, y = bot - 56;
        cv.text(n[0], x, y, 13, DIM, { font: 'bold', spacing: 0.25 });
        cv.text(n[1], x, y + 32, 24, CREAM, { font: 'bold' });
    });
}

module.exports = { analyse, drawTune };
