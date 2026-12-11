'use strict';
/*
 * Active Sound - active sound design for iDrive 7 (MGU).
 *
 * The real engine speed and torque drive a virtual engine: 21 synthesized engine sounds
 * (inline-6, V8, V10, V12, rotary, boxer, six diesels, electric, turbine ...), each tunable
 * (pops, bangs, bass, rasp, turbo, blow-off, engine brake ...). The sound is made
 * where a speaker can be reached:
 *   - Phone (default): the phone page (QR code) synthesizes the sound and plays it; with
 *     CarPlay or Bluetooth audio it comes out of the car speakers.
 *   - Head unit: live PCM through the Equalizer DSP into aplay / ffmpeg (default ALSA device),
 *     only where those players exist; BMW audio routing is never changed.
 * Read-only vehicle signals; nothing is written to the car.
 */
const fs = require('fs');
const path = require('path');
// Node 8 on the MGU ignores { recursive } and throws EEXIST for an existing folder
function mkdirp(dir) { if (fs.existsSync(dir)) return; mkdirp(path.dirname(dir)); try { fs.mkdirSync(dir); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const Car = require('./kit/car');
const E = require('./engines');
const M = require('./mapping');
const { LivePlayer, exportDrive, renderDrive } = require('./player');
const { HuRoute } = require('./hu_route');
const { OverlayOutput } = require('./overlay');
const { WebServer } = require('./web-server');
const { RingMixPlayer } = require('./mix_player');
const { makeUi, PAGE, W, H } = require('./ui');
const DM = require('./drive_modes');

const OUTPUTS = ['phone', 'car', 'carplay', 'overlay', 'interrupt', 'both'];
const APP_CHANNELS = ['overlay', 'interrupt'];
const CHARACTERS = ['subtle', 'detailed'];
const VOLUME_STEP = 0.05;
const CONFIG_FILE = 'active-sound.json';

function loadConfig(dir, log) {
    // defaults for a B58 (G05 X5 40i): 7000 rpm, 450 Nm. Change both on the Setup page if your engine differs.
    // output 'car' = head unit (no phone). Without the PCM tool the player falls back to the phone by itself.
    const cfg = { profile: E.DEFAULT, on: false, volume: 0.6, output: 'car', predictMs: 60,
        realRedline: 7000, maxTorque: 450, tune: {}, character: 'subtle', followMode: true };
    try {
        const v = JSON.parse(fs.readFileSync(path.join(dir, CONFIG_FILE), 'utf8'));
        if (v && typeof v === 'object') {
            if (typeof v.profile === 'string' && E.PROFILES.some((p) => p.id === v.profile)) cfg.profile = v.profile;
            if (typeof v.on === 'boolean') cfg.on = v.on;
            if (typeof v.volume === 'number' && v.volume >= 0 && v.volume <= 1) cfg.volume = v.volume;
            if (OUTPUTS.indexOf(v.output) >= 0) cfg.output = v.output;
            if (CHARACTERS.indexOf(v.character) >= 0) cfg.character = v.character;
            if (typeof v.followMode === 'boolean') cfg.followMode = v.followMode;
            if (typeof v.predictMs === 'number' && v.predictMs >= 0 && v.predictMs <= 200) cfg.predictMs = v.predictMs;
            if (typeof v.headUnitPreferred === 'boolean') cfg.headUnitPreferred = v.headUnitPreferred;
            if (typeof v.cpPreferred === 'boolean') cfg.cpPreferred = v.cpPreferred;
            if (M.REAL_REDLINES.indexOf(v.realRedline) >= 0) cfg.realRedline = v.realRedline;
            if (M.MAX_TORQUES.indexOf(v.maxTorque) >= 0) cfg.maxTorque = v.maxTorque;
            if (v.tune && typeof v.tune === 'object') {
                E.PROFILES.forEach((p) => {
                    const t = E.cleanTune(p, v.tune[p.id]);
                    if (Object.keys(t).length) cfg.tune[p.id] = t;
                });
            }
        }
    } catch (e) { if (e.code !== 'ENOENT') log.warn('config: ' + e.message); }
    return cfg;
}
function saveConfig(dir, cfg, log) {
    const file = path.join(dir, CONFIG_FILE), tmp = file + '.tmp-' + process.pid;
    try { mkdirp(dir); fs.writeFileSync(tmp, JSON.stringify(cfg)); fs.renameSync(tmp, file); }
    catch (e) { log.warn('config save: ' + e.message); }
}

mgu.run({
    async start(ctx) {
        const log = ctx.log;
        const cfg = loadConfig(ctx.dataDir, log);
        // Store setting wins; a stored value in active-sound.json is the fallback
        try { cfg.followMode = String(ctx.settings.get('followMode') || (cfg.followMode ? 'on' : 'off')) !== 'off'; }
        catch (e) { log.warn('settings: ' + e.message); }
        try {
            const latency = Number(ctx.settings.get('predict'));
            if (isFinite(latency) && latency >= 0 && latency <= 200) cfg.predictMs = latency;
        } catch (e) { log.warn('settings: ' + e.message); }
        const car = new Car(ctx, ['rpm', 'speed', 'torque', 'accel'], { pollMs: 3000 });
        const ui = makeUi(G);
        let page = PAGE.SOUND, notice = null, noticeAt = 0, dirty = true;
        let target = { running: false, rpm: 0, load: 0, reason: 'Starting', demo: false };
        let exporting = false, exportText = '';
        let huRetryAt = 0, huStopAt = 0, ovRetryAt = 0, ovStopAt = 0;

        const say = (text) => { notice = text; noticeAt = Date.now(); dirty = true; };
        const profile = () => E.get(cfg.profile);
        const tuneOf = (id) => cfg.tune[id || cfg.profile] || {};
        const save = () => { saveConfig(ctx.dataDir, cfg, log); dirty = true; };
        // head-unit output only where a player exists; otherwise the phone is the output, whatever is stored
        let huBackend = null;
        // overlay needs only BMW's player; the PCM route needs the helper tool; 'carplay' needs the mixer tool
        // and a CarPlay/Android Auto music stream that is actually playing. Whatever is not possible falls
        // back to the phone instead of going silent (the BMW overlay channel is muted while CarPlay plays).
        const output = () => {
            if (APP_CHANNELS.indexOf(cfg.output) >= 0) return ctx.signals ? cfg.output : 'phone';
            if (cfg.output === 'phone') return 'phone';
            if (cfg.output === 'carplay') return mix.available() ? 'carplay' : (huBackend ? 'car' : 'phone');
            if (!huBackend) return 'phone';
            return cfg.output;                       // car / both
        };
        const wantsHu = () => output() === 'car' || output() === 'both';
        // demo data (no car answering) only makes a sound when the user asked for demo data
        const demoAudible = () => ctx.settings.get('demo') === 'on';
        const sounding = () => cfg.on && target.running && (!target.demo || demoAudible());

        const route = ctx.signals ? new HuRoute(ctx.signals, { dataDir: ctx.dataDir }) : null;
        let huTest = { busy: false, text: '' };
        const player = new LivePlayer({ profile: profile(), tune: tuneOf(), route, log, onState: (s) => {
            if (s.status === 'error') {
                say('Head unit audio: ' + s.detail);
                // No free BMW media source of our own (ActiveSoundMedia / GameStationMedia / CarLifeMedia are
                // often not installed at all) or the front speakers are taken by music: the PCM route can never
                // open then. The mix path needs no source of its own, so use it instead of staying silent.
                if (cfg.output === 'car' && mix.available() && /No free BMW media source|Front speakers busy|media sink/i.test(s.detail)) {
                    cfg.output = 'carplay'; cfg.cpPreferred = true; save();
                    say('No free BMW media source: mixing into the CarPlay music stream instead');
                }
            }
            log.info('head unit audio ' + s.status + (s.detail ? ': ' + s.detail : ''));
            dirty = true;
        } });
        player.setCharacter(cfg.character);
        huBackend = player.backend();
        // over CarPlay: the engine sound is added into the music stream, the speakers stay CarPlay's
        const mix = new RingMixPlayer({ synth: player.synth, log, onState: (s) => {
            if (s.status === 'error') say('CarPlay mix: ' + s.detail);
            log.info('CarPlay mix ' + s.status + (s.detail ? ': ' + s.detail : ''));
            dirty = true;
        } });
        // One-time switch away from the phone: with the PCM tool installed the head unit makes the sound
        // itself, which is ~0.1 s ahead of a phone over Wi-Fi/CarPlay and does not drop out with the link.
        if (huBackend && cfg.output === 'phone' && !cfg.headUnitPreferred) {
            cfg.output = 'car'; cfg.headUnitPreferred = true; save();
            say('Head unit output selected (phone no longer needed)');
        }
        // Neither the PCM tool nor a phone is wanted: the only path to the speakers left is the CarPlay music
        // stream. A config written by an older version can still say 'phone', which was silence without a link.
        if (!huBackend && cfg.output === 'phone' && mix.available() && !cfg.cpPreferred) {
            cfg.output = 'carplay'; cfg.cpPreferred = true; save();
            say('Over CarPlay selected: no phone and no head-unit player needed');
        }
        // The overlay channel is a test only: the car mutes it while CarPlay plays. With the mixer tool and a
        // music stream present, mixing into the CarPlay stream is what actually sounds, so switch there once.
        if ((cfg.output === 'overlay' || cfg.output === 'interrupt') && !cfg.cpPreferred && mix.available()) {
            cfg.output = 'carplay'; cfg.cpPreferred = true; save();
            say('Over CarPlay selected: the BMW test channels are muted while CarPlay plays');
        }
        // Same for the head-unit PCM route: on many cars none of the candidate media sources exists or is free,
        // and then that route can never open. Read the list once at start and move to the mix path if so.
        if (cfg.output === 'car' && mix.available() && route) {
            route.discover(null).then((r) => {
                if (r.chosen) return;
                cfg.output = 'carplay'; cfg.cpPreferred = true; save();
                say('No free BMW media source: mixing into the CarPlay music stream');
                log.info('Active Sound: no usable head unit source (' + r.candidates.map((c) => c.source +
                    (c.present ? (c.available ? ' busy' : ' not available') : ' missing')).join(', ') + '), switched to the CarPlay mix');
            }).catch((e) => log.warn('Active Sound: head unit sources: ' + (e && e.message)));
        }

        // ---- driving experience switch: one sound character per mode (FES, read only)
        let driveMode = null;
        const modeGain = () => (cfg.followMode && driveMode ? DM.gain(driveMode) : 1);
        // the mode never overwrites the user's tuning: its numbers multiply it
        const applyDriveMode = () => {
            const p = cfg.followMode && driveMode ? DM.preset(driveMode) : null;
            player.setCharacter(p ? p.character : cfg.character);
            const t = p ? DM.tuneFor(profile(), tuneOf(), driveMode) : tuneOf();
            player.setTune(Object.keys(t).length ? t : null);
            dirty = true;
        };
        if (ctx.signals && typeof ctx.signals.watch === 'function') {
            try {
                Promise.resolve(ctx.signals.watch(DM.IFACE, '1', {
                    statusFESVehicleDynamicSwitchHMI: (v) => {
                        const raw = v && typeof v === 'object' ? v.actualValueModeDrivingExperience : v;
                        const m = DM.modeOf(raw);
                        if (!m || m === driveMode) return;
                        driveMode = m;
                        log.info('Active Sound: driving mode ' + m);
                        applyDriveMode();
                        say('Driving mode ' + DM.label(m) + (cfg.followMode ? ': sound follows' : ': following is off'));
                    },
                }, log)).then((s) => { if (s && s.error) log.warn('Active Sound: driving mode signal: ' + s.error); })
                    .catch((e) => log.warn('Active Sound: driving mode signal: ' + (e && e.message)));
            } catch (e) { log.warn('Active Sound: driving mode watch: ' + (e && e.message)); }
        }
        // BMW app channels: 'overlay' (on top of the media; muted by the car while CarPlay plays) and 'interrupt'
        // (announcement channel, test whether it sounds over CarPlay)
        const appChannel = (name, instance, source) => ctx.signals ? new OverlayOutput(ctx.signals, (n) => player.synth.renderS16(n), { log, instance, source,
            // loud and detailed on purpose: the test must be audible over CarPlay music
            testWav: (rate) => renderDrive(E.get('diesel6'), { seconds: 6, rate, character: 'detailed', volume: 1 }),
            report: (r) => { r.channel = name; try { fs.writeFileSync(path.join(ctx.dataDir, 'active-sound-' + name + '-report.json'), JSON.stringify(r, null, 1)); } catch (e) { log.warn(name + ' report: ' + e.message); } },
            onState: (s) => {
            if (s.status === 'error') {
                say((name === 'overlay' ? 'Overlay: ' : 'Interrupt: ') + s.detail);
                // The car can also end the channel itself (it does while CarPlay plays: "Overlay connection was
                // ended by the car"). Then this test route is dead for good - the mix path is the only one left.
                if (cfg.output === name && mix.available() && !cfg.cpPreferred) {
                    cfg.output = 'carplay'; cfg.cpPreferred = true; save();
                    say('Over CarPlay selected: the car ended the ' + name + ' channel');
                } else if (/did not play|not accepted|Test clip|ended by the car/.test(s.detail)) {
                    // the player refused every input: do not hammer it every 15 s
                    ovRetryAt = Date.now() + 5 * 60000;
                }
            }
            log.info(name + ' ' + s.status + (s.detail ? ': ' + s.detail : ''));
            dirty = true;
        } }) : null;
        const channels = { overlay: appChannel('overlay', 'OapGenericOverlay', 'OAPGenericOverlay'), interrupt: appChannel('interrupt', 'OapGenericInterrupt', 'OAPGenericInterrupt') };
        log.info('Active Sound: head unit player ' + (huBackend ? huBackend.name + ' ' + huBackend.bin : 'not found (aplay/ffmpeg missing)'));

        const actions = {
            toggle: () => { cfg.on = !cfg.on; save(); say(cfg.on ? 'Sound on: ' + profile().name : 'Sound off'); },
            pick: (id) => {
                if (!E.PROFILES.some((p) => p.id === id)) throw new Error('Unknown engine');
                if (cfg.profile === id) return;
                cfg.profile = id; player.setProfile(profile(), null); applyDriveMode(); save(); say(profile().name);
            },
            /** Set tuning values for the current engine: { key: 0..2 }. */
            tune: (values) => {
                const p = profile(), merged = Object.assign({}, tuneOf(), values);
                const t = E.cleanTune(p, merged);
                if (Object.keys(t).length) cfg.tune[p.id] = t; else delete cfg.tune[p.id];
                save(); applyDriveMode();
            },
            tuneStep: (key, d) => {
                const cur = tuneOf()[key] === undefined ? 1 : tuneOf()[key];
                actions.tune({ [key]: Math.max(0, Math.min(E.TUNE_MAX, cur + d * E.TUNE_STEP)) });
            },
            tuneReset: () => { delete cfg.tune[cfg.profile]; player.setTune(null); save(); say(profile().name + ': tuning reset'); },
            next: () => actions.pick(E.step(cfg.profile, 1)),
            prev: () => actions.pick(E.step(cfg.profile, -1)),
            volume: (v) => { cfg.volume = Math.round(Math.max(0, Math.min(1, v)) * 20) / 20; save(); },
            volUp: () => actions.volume(cfg.volume + VOLUME_STEP),
            volDown: () => actions.volume(cfg.volume - VOLUME_STEP),
            nextOutput: () => {
                const usable = OUTPUTS.filter((o) => o === 'phone' || o === 'carplay' && mix.available() ||
                    (APP_CHANNELS.indexOf(o) >= 0 ? !!ctx.signals : !!huBackend));
                cfg.output = usable[(usable.indexOf(output()) + 1) % usable.length]; huRetryAt = 0; ovRetryAt = 0; mxRetryAt = 0; save();
                if (cfg.output === 'carplay') { cfg.cpPreferred = true; say('Over CarPlay: engine sound is mixed into the music stream'); }
                if (cfg.output === 'overlay') say('Head unit overlay (test): BMW app channel on top of the media - muted while CarPlay plays');
                if (cfg.output === 'interrupt') say('Head unit interrupt (test): BMW announcement channel - may lower the music');
            },
            nextCharacter: () => actions.character(cfg.character === 'subtle' ? 'detailed' : 'subtle'),
            character: (c) => {
                if (CHARACTERS.indexOf(c) < 0) throw new Error('Unknown character');
                cfg.character = c; player.setCharacter(c); save();
                say(c === 'subtle' ? 'Subtle: low engine orders underneath, like a factory ASD' : 'Detailed: full exhaust sound');
            },
            huTest: () => {
                if (huTest.busy) return;
                huTest = { busy: true, text: '', lines: null }; dirty = true;
                // Over CarPlay comes first: the card only has room for the first lines, and this is the part that fails.
                const mixLines = [], huLines = [];
                let pending = 2;
                const finish = () => {
                    if (--pending > 0) return;
                    huTest.lines = mixLines.concat(huLines); huTest.busy = false; dirty = true;
                };
                const mixPart = () => {
                    mixLines.push('--- Over CarPlay (mix) ---');
                    mix.diag().forEach((l) => mixLines.push(l));
                    mix.probe((r) => {
                        mixLines.push(r.ok ? 'Test run: fed ' + r.written + ' frames into ' + (r.channel || 'the stream')
                            : 'Test run failed: ' + (r.detail || 'unknown'));
                        if (!r.accepted && r.ok) mixLines.push('Note: the mixer did not confirm the stream (no "mischt in" line)');
                        finish();
                    });
                };
                const huPart = (r) => {
                    const file = path.join(ctx.dataDir, 'active-sound-hu-report.json');
                    try { fs.writeFileSync(file, JSON.stringify(r, null, 1)); } catch (e) { log.warn('hu report: ' + e.message); }
                    const cand = r.candidates.map((c) => c.source + (c.present ? (c.available ? (c.endpoint ? (c.endpoint === 'ok' ? ' ok' : ' endpoint failed') : ' free') : ' unavailable') : ' missing')).join(', ');
                    huTest.text = (r.chosen ? 'Usable: ' + r.chosen : 'No usable source') + ' (' + cand + ')' +
                        (r.frontInUse.length ? '; front speakers used by ' + r.frontInUse.join(', ') : '') + (canProbe ? '' : '; mgu-sound-pcm not installed');
                    // full result on the page (the row text is cut off): candidates, front sink, every source
                    huLines.push('--- Head unit sources ---');
                    huLines.push((r.chosen ? 'Usable: ' + r.chosen : 'No usable source') + '  -  ' + cand + (canProbe ? '' : '  -  PCM Output tool not installed'));
                    huLines.push('Front speakers: ' + (r.frontSink ? (r.frontInUse.length ? 'used by ' + r.frontInUse.join(', ') : 'free') : 'MediaSink_Front not found'));
                    huLines.push('Available (' + r.sources.filter((x) => x.available).length + '/' + r.sources.length + '): ' +
                        r.sources.filter((x) => x.available).map((x) => x.name).join(', '));
                    huLines.push('Unavailable: ' + (r.sources.filter((x) => !x.available).map((x) => x.name).join(', ') || '-'));
                    log.info('hu test: ' + huTest.text + ' - ' + r.sources.length + ' sources, report ' + file);
                    finish();
                };
                if (!route) {
                    huLines.push('Head unit: no AudioManager access in this runtime');
                    finish();
                    mixPart();
                    return;
                }
                const canProbe = !!huBackend && huBackend.route;
                mixPart();
                route.discover(canProbe ? (d) => player.probe(d) : null).then(huPart,
                    (e) => { huLines.push('Head unit test failed: ' + (e.message || e)); finish(); });
            },
            huClose: () => { huTest = { busy: false, text: '' }; dirty = true; },
            nextRedline: () => { cfg.realRedline = M.nextIn(M.REAL_REDLINES, cfg.realRedline, 1); save(); },
            nextTorque: () => { cfg.maxTorque = M.nextIn(M.MAX_TORQUES, cfg.maxTorque, 1); save(); },
            exportWav: () => {
                if (exporting) return;
                exporting = true; exportText = ''; dirty = true;
                const p = profile();
                exportDrive(p, ctx.dataDir, tuneOf(p.id), cfg.character).then((r) => {
                    exportText = path.basename(r.file) + ' (' + Math.round(r.bytes / 1048576 * 10) / 10 + ' MB)';
                    log.info('WAV export ' + r.file + ' ' + r.bytes + ' bytes');
                    say('Saved ' + path.basename(r.file));
                }, (e) => { exportText = 'Export failed: ' + e.message; log.warn('WAV export: ' + e.stack); })
                    .then(() => { exporting = false; dirty = true; });
            },
        };
        const safe = (fn) => () => { try { fn(); } catch (e) { say(String(e.message || e)); } dirty = true; };
        const a = {};
        Object.keys(actions).forEach((k) => { a[k] = safe(actions[k]); });
        a.pick = (id) => safe(() => actions.pick(id))();
        a.tuneStep = (key, d) => safe(() => actions.tuneStep(key, d))();

        // ---- phone link
        const server = new WebServer({
            state: () => {
                const d = car.data();
                return { ok: true, on: cfg.on, profile: cfg.profile, volume: Math.round(cfg.volume * modeGain() * 100) / 100, tune: tuneOf(), character: cfg.character,
                    driveMode: driveMode, followMode: cfg.followMode,
                    rpm: Math.round(target.rpm), load: Math.round(target.load * 1000) / 1000,
                    running: target.running && (!target.demo || demoAudible()), demo: !!target.demo,
                    reason: target.reason, realRpm: typeof d.rpm === 'number' ? Math.round(d.rpm) : null,
                    speed: typeof d.speed === 'number' ? Math.round(d.speed) : null };
            },
            set: (body) => {
                if (typeof body.profile === 'string') actions.pick(body.profile);
                if (body.tuneReset === true) actions.tuneReset();
                if (typeof body.character === 'string' && body.character !== cfg.character) actions.character(body.character);
                if (body.tune && typeof body.tune === 'object' && !Array.isArray(body.tune)) actions.tune(body.tune);
                if (typeof body.volume === 'number' && isFinite(body.volume)) actions.volume(body.volume);
                if (typeof body.on === 'boolean' && body.on !== cfg.on) { cfg.on = body.on; save(); say(cfg.on ? 'Sound on (phone)' : 'Sound off (phone)'); }
                return { ok: true, on: cfg.on, profile: cfg.profile, volume: cfg.volume, tune: tuneOf() };
            },
        }, log);
        try { server.start(); } catch (e) { log.warn('phone server: ' + e.message); }

        // ---- 20 Hz: car -> virtual engine -> head unit player
        let lastPhone = false, mxRetryAt = 0;
        // The sound leaves the speakers later than the engine data arrives (ALSA buffer + BMW audio path).
        // Extrapolate the engine speed by that delay so the sound sits on the pedal instead of behind it.
        let lastRpm = null, lastRpmAt = 0;
        const predicted = (d) => {
            if (!d || typeof d.rpm !== 'number' || !cfg.predictMs) return d;
            const now = Date.now();
            let rpm = d.rpm;
            if (lastRpm !== null && now > lastRpmAt) {
                const dt = (now - lastRpmAt) / 1000;
                if (dt > 0.005 && dt < 0.5) {
                    const ahead = (d.rpm - lastRpm) / dt * (cfg.predictMs / 1000);
                    rpm = d.rpm + Math.max(-600, Math.min(600, ahead));
                }
            }
            lastRpm = d.rpm; lastRpmAt = now;
            return Object.assign({}, d, { rpm: rpm });
        };
        setInterval(() => {
            const d = car.data(), was = target.running;
            target = M.map(predicted(d), profile(), cfg);
            if (was !== target.running) dirty = true;
            const on = sounding();
            player.set(target.rpm, target.load, on, cfg.volume * modeGain());
            const now = Date.now();
            // head unit overlay (BMW app channel on top of the media)
            for (const name of APP_CHANNELS) {
                const ch = channels[name];
                if (!ch) continue;
                if (output() === name && on && !d.demo) {
                    ovStopAt = 0;
                    if (!ch.playing() && now >= ovRetryAt) { ovRetryAt = now + 15000; ch.start(); }
                } else if (ch.playing()) {
                    if (!ovStopAt) ovStopAt = now + 800;
                    else if (now >= ovStopAt) { ovStopAt = 0; ch.stop(); }
                }
            }
            // over CarPlay: no own device, the engine sound goes into the music stream SmartX reads next
            if (output() === 'carplay') {
                if (on && !d.demo) {
                    // a refusal is retried, never replaced by the overlay channel: the car mutes that one
                    // while CarPlay plays, so switching to it looked exactly like "no sound at all"
                    if (!mix.playing() && now >= mxRetryAt) { mxRetryAt = now + (mix.status === 'error' ? 5000 : 3000); mix.start(); }
                } else if (mix.playing()) mix.stop();
            } else if (mix.playing()) mix.stop();
            if (wantsHu() && on && !d.demo) {
                huStopAt = 0;
                // retry quickly: the front speakers are often busy for a moment (a chime, a call, a
                // track change) and a 15 s wait made the sound feel random
                if (!player.playing() && now >= huRetryAt) { huRetryAt = now + 3000; player.start(); }
            } else if (player.playing()) {
                if (!huStopAt) huStopAt = now + 800;              // let the fade-out play
                else if (now >= huStopAt) { huStopAt = 0; player.stop(); }
            }
            const ph = server.phoneConnected();
            if (ph !== lastPhone) { lastPhone = ph; dirty = true; say(ph ? 'Phone connected' : 'Phone disconnected'); }
        }, 50);
        setInterval(() => server.poll(), 1000);

        function rows() {
            const d = car.data(), r = [];
            const real = target.running
                ? Math.round(d.rpm) + ' rpm  -  ' + (typeof d.speed === 'number' ? Math.round(d.speed) : '--') + ' km/h  -  ' +
                  (target.loadSource === 'torque' ? Math.round(d.torque) + ' Nm' : target.loadSource === 'accel' ? 'load from accel.' : 'no torque signal')
                : target.reason;
            r.push({ name: target.demo ? 'Car (DEMO data)' : 'Car', value: real, state: target.running ? (target.demo ? 'warn' : 'ok') : 'off' });
            r.push({ name: 'Sound', value: !cfg.on ? 'Off' : sounding() ? 'On - following the engine' +
                    (cfg.followMode && driveMode ? ' (' + DM.label(driveMode) + ')' : '') : target.demo ? 'On - silent with demo data' : 'On - waiting for the engine',
                state: !cfg.on ? 'off' : sounding() ? 'ok' : 'warn' });
            const ph = server.phoneConnected();
            if (APP_CHANNELS.indexOf(output()) >= 0) {
                const overlay = channels[output()], st = overlay.stats, secs = (st.served / 48000).toFixed(0);
                r.push({ name: output() === 'overlay' ? 'Head unit overlay' : 'Head unit interrupt', value: overlay.playing()
                    ? (overlay.detail || 'Running') + ' - player read ' + secs + ' s' + (st.playerTime !== null ? ', player time ' + (st.playerTime / 1000).toFixed(0) + ' s' : '')
                    : overlay.detail || (sounding() ? 'Starting' : 'Waiting for sound on and engine'),
                    state: overlay.status === 'error' ? 'bad' : overlay.playing() && st.served > 0 ? 'ok' : 'warn' });
            }
            r.push({ name: 'Phone', value: output() !== 'phone' && output() !== 'both' ? 'Not used (output: ' + output() + ')' : ph ? 'Connected - sound plays on the phone' :
                    (mix.available() ? 'Not linked - see PHONE' : 'Not linked - install Sound Mix, or see PHONE'),
                state: output() === 'car' ? 'off' : ph ? 'ok' : 'warn' });
            const ps = player.stats;
            const diag = player.playing() && ps
                ? '  -  lead ' + player.lead() + ' ms' + (ps.bufferFrames ? ', buffer ' + Math.round(ps.bufferFrames / 48) + ' ms' : '') +
                  ', underruns ' + (ps.underruns || 0) + ', dropped ' + (ps.droppedFrames || 0)
                : '';
            if (output() === 'carplay' || mix.status === 'error') {
                r.push({ name: 'Over CarPlay', value: mix.playing()
                    ? 'Mixing into ' + (mix.channel ? mix.channel.name : 'the music stream') + '  -  late ' + mix.stats.late + ', fills ' + mix.stats.underruns
                    : (mix.lastError ? 'Failed: ' + mix.lastError : mix.reason()),
                    state: mix.status === 'error' ? 'bad' : mix.playing() ? 'ok' : 'warn' });
            }
            if (output() !== 'carplay') {
                r.push({ name: 'Head unit audio', value: !huBackend ? 'Install tool Active Sound PCM Output (no phone then)' : !wantsHu() ? 'Not used (output: ' + output() + ')' :
                    player.playing() ? 'Playing via ' + huBackend.name + diag : player.detail || 'Ready (' + huBackend.name + ')',
                    state: !wantsHu() ? 'off' : player.status === 'error' ? 'bad' : player.playing() ? 'ok' : 'warn' });
            }
            return r;
        }
        function viewModel() {
            if (notice && Date.now() - noticeAt > 4000) notice = null;
            return {
                page, profile: profile(), on: cfg.on, volume: cfg.volume, cfg, output: output(), tune: tuneOf(),
                rpm: target.rpm, load: target.load, running: target.running, demo: target.demo,
                audible: sounding(), rows: rows(), notice,
                driveMode: cfg.followMode ? driveMode : null,
                huAvailable: !!huBackend, huBackend: huBackend ? huBackend.name : '',
                exporting, exportText, huTest,
                phone: { link: server.url(), listening: server.listening, error: server.error, net: server.net,
                    port: server.port, connected: server.phoneConnected() },
            };
        }

        const open = (i) => { page = i; notice = null; dirty = true; };
        if (typeof ctx.onTab === 'function') ctx.onTab((i) => { if (i >= 0 && i < 5) open(i); });
        ctx.ui.onClick('BTN_TOGGLE', a.toggle);
        ctx.ui.onClick('BTN_NEXT', a.next);
        ctx.ui.onClick('BTN_PREV', a.prev);
        ctx.ui.onClick('BTN_VOLUP', a.volUp);
        ctx.ui.onClick('BTN_VOLDN', a.volDown);
        ctx.ui.onClick('BTN_PAGE', () => open((page + 1) % 5));
        ctx.ui.onClick('BTN_EXPORT', a.exportWav);
        ctx.ui.onClick('BTN_TUNE_RESET', a.tuneReset);
        ctx.ui.onClick('BTN_HU_TEST', a.huTest);
        // the page draws all of these itself: keep them out of BMW's button bar where the kit runs the
        // screen (otherwise the bar covers the page's bottom row); they stay for the other render paths
        if (typeof ctx.hideButton === 'function') {
            ['BTN_TOGGLE', 'BTN_NEXT', 'BTN_PREV', 'BTN_VOLUP', 'BTN_VOLDN', 'BTN_PAGE', 'BTN_EXPORT', 'BTN_TUNE_RESET', 'BTN_HU_TEST'].forEach((id) => ctx.hideButton(id));
        }

        let lastDraw = 0;
        ctx.loop('MAIN', 15, () => {
            const now = Date.now();
            const animate = page === PAGE.SOUND && target.running;
            if (!animate && !dirty && now - lastDraw < 1000) return undefined;
            dirty = false; lastDraw = now;
            return ctx.ui.image('MAIN_GFX', ui.draw(ctx.canvas(W, H), ctx.theme(), viewModel(), a));
        });
        log.info('Active Sound started: ' + cfg.profile + ', sound ' + (cfg.on ? 'on' : 'off') + ', output ' + output() +
            ', predict ' + cfg.predictMs + ' ms' +
            ', driving mode ' + (cfg.followMode ? 'on' : 'off'));
    },
});
