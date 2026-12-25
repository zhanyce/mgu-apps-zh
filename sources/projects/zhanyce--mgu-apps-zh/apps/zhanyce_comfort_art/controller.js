// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const { Media } = require('./media');
const { Display } = require('./display');
const { decode, backdrop } = require('./backdrop');

function code(v) {
    if (v && typeof v === 'object') v = v.name === undefined ? v.value : v.name;
    return v == null ? '' : String(v).trim().toUpperCase();
}

function comfort(v) {
    return /^(?:[456]|(?:KOMFORT|COMFORT)(?:_?(?:PLUS|INDIVIDUAL))?)$/.test(code(v));
}

function start(ctx, create) {
    const { ui, settings, signals, log } = ctx;
    let current, panic = false, status;
    function report(text) {
        if (text === status) return;
        status = text;
        ui.text('STATUS', text).catch(() => {});
    }

    function run() {
        const subs = [];
        const media = new Media();
        const display = new Display(report, create);
        let closed = false, mode = '', modeTime = 0, sport = false, bc = '';
        let source, strength, pixels, decoding = false, failed = false, player;
        let lastProgress = 0, fetching = false;
        function update() {
            if (closed) return;
            const now = Date.now();
            let reason;
            if (!mode || now - modeTime > 12000) reason = '等待驾驶模式信号';
            else if (!comfort(mode) || sport) reason = '仅在 Comfort 模式显示';
            else if (settings.get('bc') && !bc) reason = '等待读取当前 BC 卡片';
            else if (bc && settings.get('bc') !== bc) reason = '请切回已记住的音乐卡片';
            else if (!media.track || now >= media.until) reason = '等待音乐播放';
            else if (!media.art) reason = '等待当前曲目的封面';
            const level = settings.get('strength');
            if (reason || source !== media.art || level !== strength) {
                display.stop();
                pixels = source = null;
                failed = false;
                if (reason) return report(reason);
            }
            if (pixels) return display.show(pixels, now);
            if (decoding || failed) return;
            report('正在处理封面');
            const art = source = media.art;
            strength = level;
            decoding = true;
            // 异步解码期间可能已切歌、暂停或切换驾驶模式。过期结果不提交。
            decode(art.data).then(image => {
                if (!closed && source === art) pixels = backdrop(image, level);
            }).catch(() => {
                if (!closed && source === art) {
                    failed = true;
                    report('当前封面无法读取');
                }
            }).then(() => {
                decoding = false;
                update();
            });
        }

        function watch(iface, fields, pollMs, instance) {
            const handlers = {};
            Object.keys(fields).forEach(name => {
                handlers[name] = v => {
                    if (closed) return;
                    fields[name](v);
                    update();
                };
            });
            signals.watch(iface, instance || '1', handlers, log, { pollMs }).then(sub => {
                if (closed) return sub.shutdown();
                subs.push(sub);
                if (instance === 'HMI_CID') player = sub;
                if (sub.error) log.warn('接口不可用 ' + iface);
            }).catch(() => log.warn('订阅失败 ' + iface));
        }

        watch('de.bmw.infotainment.drivingexcitement.FES', {
            statusFESVehicleDynamicSwitchHMI(v) {
                mode = code(v && v.actualValueModeDrivingExperience);
                modeTime = Date.now();
            }
        }, 3000);
        watch('de.bmw.infotainment.misc.MDrive', {
            controlDisplayMSystems(v) {
                if (!v) return;
                const cid = code(v.controlDisplayCID);
                const drive = code(v.controlDisplayDrivingMode);
                if (cid === 'MODE1_INFO' || cid === '1') sport = false;
                else if (cid === 'MODE2_INFO' || cid === '2' || drive === 'FAHRMODUS_3_DEFAULT' || drive === '5')
                    sport = true;
            }
        });
        watch('de.bmw.infotainment.KombiIF', {
            statusKombiSelection(v) {
                const n = v && v.statusActivationInstrumentPackBC;
                bc = Number.isInteger(n) && n >= 0 && n < 2147483647 ? String(n) : '';
                if (bc && !settings.get('bc')) settings.set('bc', bc);
            }
        }, 4000);
        function progress(v) {
            lastProgress = Date.now();
            media.progress(v, lastProgress);
        }
        watch('de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', {
            playerMetadata: v => media.metadata(v),
            coverArt: v => media.cover(v),
            trackProgress: progress
        }, 0, 'HMI_CID');
        const timer = setInterval(() => {
            update();
            // 部分车机只在换曲时通知进度。只补读进度，避免反复传输封面。
            if (fetching || !media.track || Date.now() - lastProgress < 2000 ||
                !player || !player.available || !player.proxy) return;
            fetching = true;
            player.proxy.getValue('trackProgress', 2000).then(v => {
                if (!closed && Date.now() - lastProgress >= 2000) progress(v);
            }).catch(() => {}).then(() => { fetching = false; });
        }, 500);
        update();
        return {
            update,
            remember() {
                if (!bc) return report('车机暂未提供 BC 选择值');
                settings.set('bc', bc);
                report('已记住当前音乐卡片');
            },
            stop() {
                closed = true;
                clearInterval(timer);
                display.stop();
                subs.forEach(s => s.shutdown());
            }
        };
    }

    function sync() {
        if (panic || settings.get('enabled') !== true) {
            if (current) current.stop();
            current = null;
            report(panic ? '已全局暂停' : '已关闭');
        } else if (!current) current = run();
        else current.update();
    }
    ui.onClick('REMEMBER', () => current ? current.remember() : report('请先启用封面背景'));
    settings.onChange(sync);
    ctx.onPanic(value => { panic = value; sync(); });
    sync();
}

module.exports = { start, comfort };
