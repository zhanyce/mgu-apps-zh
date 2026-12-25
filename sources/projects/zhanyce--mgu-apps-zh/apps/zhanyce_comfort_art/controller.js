// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const { Diagnostics, clip } = require('./diagnostics');
const { bindLayout } = require('./layout');
const { Media } = require('./media');
const { CarPlay, playing } = require('./carplay');
const { Display } = require('./display');
const { decode, backdrop } = require('./backdrop');

function code(v) {
    if (v && typeof v === 'object') v = v.name === undefined ? v.value : v.name;
    return v == null ? '' : String(v).trim().toUpperCase();
}

function comfort(v) {
    return /^(?:[456]|(?:KOMFORT|COMFORT)(?:_?(?:PLUS|INDIVIDUAL))?)$/.test(code(v));
}

function start(ctx, create, readFile) {
    const { ui, settings, signals, log } = ctx;
    const diag = new Diagnostics(ctx);
    diag.bind(ui);
    bindLayout(ui);
    let current, panic = false, status, detail;
    function guide(text) {
        if (text === detail) return;
        detail = text;
        diag.event(text);
        ui.text('GUIDE', text).catch(() => {});
    }

    function report(text) {
        if (text === status) return;
        status = text;
        diag.event(text);
        ui.text('STATUS', text).catch(() => {});
    }

    function run() {
        const subs = [];
        const media = new Media();
        const car = new CarPlay(readFile);
        const display = new Display(report, create);
        let closed = false, mode = '', modeTime = 0, sport = false, bc = '';
        let source, strength, pixels, decoding = false, player, phone;
        let lastProgress = 0, fetching = false;
        let retryAt = 0, tries = 0, revision = -1;
        let reading = false, polling = false, receiving = 0;

        diag.info = () => {
            const item = car.item || {};
            return [
                'status=' + status + ' render=' + (display.client ? display.state || 'connecting' : 'off'),
                'cover=' + detail,
                'mode=' + clip(mode, 24) + ' sport=' + Number(sport) + ' bc=' + bc + '/' + settings.get('bc') +
                    ' level=' + settings.get('strength'),
                'HMI rev=' + media.revision + ' pos=' + media.last + ' n=' + receiving +
                    ' retry=' + tries + ' ' + (media.packet || '-'),
                'CP play=' + car.active + ' n=' + car.sequence +
                    ' file=' + Number(!!item.file) + ' bytes=' + (item.data ? item.data.length : 0),
                'HMI ' + clip(media.lines.join(' | '), 42),
                'CP ' + clip([item.title, item.artist].filter(Boolean).join(' | '), 42)
            ];
        };

        function metadata(v) {
            if (car.metadata(v) && car.item.file) {
                tries = 0;
                retryAt = Math.min(retryAt, Date.now() + 400);
            }
        }

        // 车机可能先发空封面，也可能只在开始播放时发一次通知。缺图时补读，成功后停止。
        function refresh(now) {
            const rev = media.revision;
            if (revision !== rev) {
                revision = rev;
                retryAt = tries = 0;
            }
            if (now < retryAt) return;
            diag.event('read #' + (tries + 1));
            retryAt = now + ([500, 1000, 2000, 5000][tries++] || 15000);
            if (car.item && car.item.file && !car.busy) car.load(media).then(update);
            if (player && player.available && player.proxy && !reading) {
                const seq = receiving;
                reading = true;
                player.proxy.getValue('coverArt', 2500).then(v => {
                    if (!closed && rev === media.revision && seq === receiving && v) media.cover(v, true);
                }).catch(() => {
                    if (!closed && rev === media.revision && seq === receiving) media.issue = '补读失败';
                }).then(() => { reading = false; update(); });
            }
            if (phone && phone.available && phone.proxy && !polling) {
                const seq = car.sequence;
                polling = true;
                phone.proxy.getValue('currentItemMetadata', 2500).then(v => {
                    if (!closed && rev === media.revision && seq === car.sequence && v) metadata(v);
                }).catch(() => {
                    if (!closed && !car.item) car.issue = '补读失败';
                }).then(() => { polling = false; update(); });
            }
        }

        function update() {
            if (closed) return;
            const now = Date.now();
            let reason;
            if (!mode || now - modeTime > 12000) reason = '等待驾驶模式信号';
            else if (!comfort(mode) || sport) reason = '仅在 Comfort 模式显示';
            else if (settings.get('bc') && !bc) reason = '等待读取当前 BC 卡片';
            else if (bc && settings.get('bc') !== bc) reason = '请切回已记住的音乐卡片';
            else if (!media.track || now >= media.until) reason = '等待音乐播放';
            const art = media.art && !media.art.bad ? media.art : car.current(media);
            if (!reason && !art) {
                refresh(now);
                reason = '等待当前曲目的封面';
            }
            guide(art ? (art === media.art ? '车机封面' : art.stamp ? 'CarPlay 本机文件' : 'CarPlay 图片') +
                ' · ' + Math.ceil(art.data.length / 1024) + ' KB' :
                '车机' + media.issue + ' · CarPlay ' + car.status(media));
            const level = settings.get('strength');
            if (reason || source !== art || level !== strength) {
                display.stop();
                pixels = source = null;
                if (reason) return report(reason);
            }
            if (pixels) return display.show(pixels, now, settings.get('trial104') === true);
            if (decoding) return;
            report('正在处理封面');
            source = art;
            strength = level;
            decoding = true;
            // 异步解码期间可能已切歌、暂停或切换驾驶模式。过期结果不提交。
            decode(art.data).then(image => {
                if (!closed && source === art) pixels = backdrop(image, level);
            }).catch(() => {
                if (!closed && source === art) {
                    art.bad = true;
                    if (art === media.art) media.issue = '解码失败';
                    else {
                        car.issue = '解码失败';
                        if (car.item && car.item.photo === art) car.item.photo = null;
                    }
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
                if (instance === 'CarPlayMedia') {
                    phone = sub;
                    if (sub.error) car.issue = '接口不可用';
                }
                if (sub.error) {
                    diag.event('unavailable ' + iface.split('.').pop());
                    log.warn('接口不可用 ' + iface);
                }
            }).catch(() => {
                if (closed) return;
                if (instance === 'CarPlayMedia') car.issue = '订阅失败';
                diag.event('watch error ' + iface.split('.').pop());
                log.warn('订阅失败 ' + iface);
            });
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
            coverArt: v => { receiving++; media.cover(v); },
            trackProgress: progress
        }, 0, 'HMI_CID');
        watch('de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', {
            currentItemMetadata: metadata,
            playerState: v => { car.active = playing(v); }
        }, 0, 'CarPlayMedia');
        const timer = setInterval(() => {
            update();
            // 部分车机只在换曲时通知进度。缺少通知时单独补读进度。
            if (fetching || !media.track || Date.now() - lastProgress < 2000 ||
                !player || !player.available || !player.proxy) return;
            fetching = true;
            const rev = media.revision;
            player.proxy.getValue('trackProgress', 2000).then(v => {
                if (!closed && rev === media.revision && Date.now() - lastProgress >= 2000) progress(v);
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
                diag.info = () => [];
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
            guide('请先用 BC 键切到音乐卡片，再启用背景。');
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
