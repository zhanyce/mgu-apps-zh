'use strict';
/**
 * screens.js - ecran central : galerie de designs + diagnostic.
 * Meme systeme d'operations que draw.js (rejeu kit dans la voiture, SVG hors
 * voiture). 1600x520, la taille canvas du kit.
 */
var draw = require('./draw');
var presets = require('./presets');

var W = 1600, H = 520;
var BG = '#0b0f16', TEXT = '#f2f5f9', DIM = '#9fb0c3', ACCENT = '#4da3ff',
    AMBER = '#ffb02e', GREEN = '#2fd27a', RED = '#e22739';
var PER_PAGE = 8, COLS = 4;

/* Liste galerie : retour BMW/off en premier, puis favoris, puis le reste. */
function galleryList(favourites) {
    var fav = favourites || [];
    var items = [{ id: presets.OFF_ID, name: "原厂仪表（关闭）",
                   desc: "关闭小组件，仅显示BMW原厂仪表。", off: true }];
    var seen = {};
    fav.forEach(function (id) {
        var p = presets.byId(id);
        if (p && !seen[id]) { items.push(p); seen[id] = true; }
    });
    presets.PRESETS.forEach(function (p) { if (!seen[p.id]) items.push(p); });
    return items;
}
function pageCount(items) { return Math.ceil(items.length / PER_PAGE); }
function cardRect(i) {
    var col = i % COLS, row = Math.floor(i / COLS);
    return { x: 28 + col * 392, y: 86 + row * 196, w: 376, h: 184 };
}

/**
 * state : { items, page, selectedId, activeId, favourites, moving, speedKmh,
 *           message, demoOn }
 */
function galleryOps(state, demo) {
    var o = draw.ops();
    o.rect(0, 0, W, H, BG);
    o.text("F40 仪表样式", 28, 52, 40, TEXT, { font: 'bold' });
    o.text("页码 " + (state.page + 1) + '/' + pageCount(state.items) +
           "  ·  当前样式：" + nameOf(state.activeId), W - 28, 52, 28, DIM, { align: 'right' });
    if (state.moving) {
        o.rrect(430, 14, 740, 46, 12, draw.alpha(AMBER, 0.92));
        o.text("行驶时只能关闭，停车后可切换样式。", 800, 46, 27, '#111111',
               { align: 'center', font: 'bold' });
    }
    var start = state.page * PER_PAGE;
    for (var i = 0; i < PER_PAGE; i++) {
        var item = state.items[start + i];
        if (!item) break;
        var r = cardRect(i);
        var selected = item.id === state.selectedId;
        var active = item.id === state.activeId;
        o.rrect(r.x, r.y, r.w, r.h, 16, '#121926');
        o.srrect(r.x, r.y, r.w, r.h, 16, selected ? 5 : 2,
                 selected ? ACCENT : draw.alpha('#5a6572', 0.6));
        if (item.off) {
            draw.clusterPreview(o, r.x + 14, r.y + 12, r.w - 28, 104,
                                presets.byId(presets.DEFAULT_ID),
                                { demo: false, now: 0, signs: [], light: null, lane: null,
                                  gap: null, shift: null, speedKmh: null, rpm: null });
            o.text("关闭", r.x + r.w / 2, r.y + 74, 40, AMBER, { align: 'center', font: 'bold' });
        } else {
            draw.clusterPreview(o, r.x + 14, r.y + 12, r.w - 28, 104, item, demo);
        }
        o.text(clip(item.name, 26), r.x + 16, r.y + 146, 26, TEXT, { font: 'bold' });
        o.text(clip(item.desc, active ? 30 : 40), r.x + (active ? 116 : 16), r.y + 172, 20, DIM);
        if (active) {
            o.rrect(r.x + 14, r.y + 122, 90, 32, 9, GREEN);
            o.text("已启用", r.x + 59, r.y + 146, 23, '#0b0f16',
                   { align: 'center', font: 'bold' });
        }
        if ((state.favourites || []).indexOf(item.id) >= 0) {
            o.text('★', r.x + r.w - 34, r.y + 44, 32, AMBER, { align: 'center' });
        }
    }
    var foot = state.message ||
        "点选卡片或按“下一个”，再按“应用”切换仪表样式。";
    o.text(foot, 28, H - 18, 25, state.message ? AMBER : DIM);
    if (state.demoOn) {
        o.rrect(W - 210, H - 52, 182, 40, 10, draw.alpha(AMBER, 0.92));
        o.text("停车演示", W - 119, H - 24, 26, '#111111', { align: 'center', font: 'bold' });
    }
    return o.list;
}
function nameOf(id) {
    if (id === presets.OFF_ID) return "原厂仪表（关闭）";
    var p = presets.byId(id);
    return p ? p.name : String(id || '?');
}
function clip(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
function ageText(ms) {
    if (ms === null || ms === undefined || !isFinite(ms)) return "未收到";
    if (ms < 1000) return ms + ' ms';
    return (ms / 1000).toFixed(1) + ' s';
}

/**
 * Diagnostic lisible en photo. d : { model, diag, overlay, presetName,
 * waze, settingsLine, version }
 */
function diagOps(d) {
    var o = draw.ops();
    o.rect(0, 0, W, H, BG);
    o.text("F40 仪表诊断 " + (d.version || ''), 28, 50, 38, TEXT, { font: 'bold' });
    o.text("样式：" + d.presetName, W - 28, 50, 28, ACCENT, { align: 'right' });
    var m = d.model, g = d.diag, ov = d.overlay || {};
    var left = [
        ["车速", m.speedKmh === null ? '--' : m.speedKmh.toFixed(1) + ' km/h',
         "距今 " + ageText(g.ages.speed) + ' · n=' + (g.counts.speed || 0)],
        ["转速", m.rpm === null ? '--' : Math.round(m.rpm) + " 转/分",
         "距今 " + ageText(g.ages.rpm) + ' · n=' + (g.counts.rpm || 0)],
        ["驾驶模式", m.mode + (g.mode ? "（车辆信号）" : "（手动设置）"),
         "距今 " + ageText(g.ages.mode) + ' · n=' + (g.counts.mode || 0) +
         " · 原始值 " + clip(g.raw.mode || "未收到", 34)],
        ["摄像头路标", m.signs.length ? m.signs.map(function (s) {
            return s.kind + (s.value ? ' ' + s.value : '') +
                   (s.distM ? ' @' + Math.round(s.distM) + 'm' : '');
        }).join(', ') : "无",
         "距今 " + ageText(g.ages.signs) + ' · n=' + (g.counts.signs || 0)],
        ["当前限速", g.fused
            ? "当前 " + g.fused.limit + " · 前方 " + g.fused.nextLimit +
              " · 结束 " + g.fused.limitEnd + " · 不可超车 " + g.fused.noPassing
            : "无数据",
         "距今 " + ageText(g.ages.fused) + ' · n=' + (g.counts.fused || 0)],
        ["BMW信号灯预判", g.foresight || "无",
         "距今 " + ageText(g.ages.foresight) + ' · n=' + (g.counts.foresight || 0)],
        ["摄像头信号灯", g.lightCam
            ? "代码 " + g.lightCam.code + " · 编号 " + g.lightCam.id +
              " · 存在 " + g.lightCam.present +
              (g.lightCam.distM ? ' · ' + Math.round(g.lightCam.distM) + ' m' : '')
            : "无",
         "距今 " + ageText(g.ages.lightCam) + ' · n=' + (g.counts.lightCam || 0) +
         " · 学习值 绿=" + g.learned.green + " 红=" + (g.learned.red || []).join('/')],
        ["车道与辅助", (g.lane
            ? "左 " + fmtLine(g.lane.left) + " · 右 " + fmtLine(g.lane.right)
            : "无车道数据") +
            " · 辅助 " + (m.laneAssist ? m.laneAssist.state + ' (' + m.laneAssist.source + ')' : "无"),
         "车道数据距今 " + ageText(g.ages.lane) + " · 方向盘 " + ageText(g.ages.laneAssist) +
         ' · n=' + (g.counts.lane || 0) + '/' + (g.counts.laneAssist || 0) +
         " · 原始值 " + clip(g.raw.laneAssist || "未收到", 30)],
        ["前车", m.gap
            ? Math.round(m.gap.gapM) + ' m' +
              (m.gap.sec !== null ? ' · ' + m.gap.sec.toFixed(1) + ' s' : '')
            : "无",
         "原始值 " + JSON.stringify(g.gapRaw)],
        ["燃油", m.fuel === null || m.fuel === undefined
            ? "无仪表数据（油量表空白，底部显示原厂续航）"
            : Math.round(m.fuel * 100) + ' %' +
              (m.fuelLitres !== null && m.fuelLitres !== undefined
                  ? ' · ' + m.fuelLitres.toFixed(1) + ' L' : '') +
              (m.rangeKm !== null && m.rangeKm !== undefined
                  ? " · 续航 " + Math.round(m.rangeKm) + ' km' : ''),
         "距今 " + ageText(g.ages.tank) + ' · n=' + (g.counts.tank || 0) +
         " · 原始值 " + clip(g.raw.tank || "未收到", 34)],
        ["定速与限速", m.assist && (m.assist.cruise || m.assist.limiter)
            ? (m.assist.limiter ? 'LIM ' + m.assist.limiter : m.assist.cruise +
               (m.assist.active ? " 已启用" : " 待机")) +
              (m.assist.setSpeed !== null && m.assist.setSpeed !== undefined
                  ? " · 设定 " + Math.round(m.assist.setSpeed) + ' km/h' : " · 未设定")
            : "无信号",
         "距今 " + ageText(g.ages.assist) + ' · n=' + ((g.counts.assist || 0) + (g.counts.assistFasus || 0)) +
         " · 原始值 " + clip(g.raw.assist || g.raw.assistFasus || "未收到", 34)],
        ["媒体", m.media && (m.media.title || m.media.artist)
            ? (m.media.title || '') + (m.media.artist ? ' - ' + m.media.artist : '') +
              ' (' + (m.media.source || '?') + ')'
            : "无歌曲或歌手信息",
         "距今 " + ageText(g.ages.media) + ' · n=' +
         ((g.counts.mediaHmi || 0) + (g.counts.mediaCarplay || 0)) +
         " · 原始值 " + clip(g.raw.mediaHmi || g.raw.mediaCarplay || "未收到", 34)],
        ["机油与冷却液", (m.oilC === null || m.oilC === undefined)
            && (m.coolantC === null || m.coolantC === undefined)
            ? "无数据（仪表为空）"
            : "机油 " + (m.oilC === null || m.oilC === undefined ? '--' : Math.round(m.oilC) + '°C') +
              " · 冷却液 " + (m.coolantC === null || m.coolantC === undefined ? '--' : Math.round(m.coolantC) + '°C'),
         "距今 " + ageText(g.ages.temps) + ' · n=' + (g.counts.temps || 0) +
         " · 原始值 " + clip(g.raw.temps || "未收到", 34)]
    ];
    var y = 104;
    left.forEach(function (row) {
        o.text(row[0], 28, y, 24, DIM, { font: 'bold' });
        o.text(clip(row[1], 54), 330, y, 24, TEXT);
        o.text(clip(row[2], 60), 330, y + 23, 19, DIM);
        y += 36;
    });
    var right = [
        "仪表渲染：" + (ov.ready ? "就绪" : "未就绪") +
            " · 画面 " + (ov.shown ? "显示" : "隐藏") +
            (ov.layersTotal ? " 图块 " +
                (ov.layersTotal - (ov.layersFailed || 0)) + '/' + ov.layersTotal : '') +
            (ov.layerState ? ' (' + ov.layerState + ')' : ''),
        "目标：" + (ov.targets || '?') + " · 后端 " + (ov.backend || '?'),
        "重连次数：" + (ov.connects || 0) +
            " · 帧数 " + (ov.framesSent || 0) + " · 上次 " + ageText(ov.lastFrameAgeMs),
        "效果 " + (ov.fxStage || 0) + " · 更新 " + (ov.fxSent || 0) + ' · ' + ageText(ov.lastFxAgeMs) +
            " · 最大间隔 " + (ov.tickMaxMs || 0) + " 毫秒 · 延迟 " + (ov.lagMaxMs || 0) +
            " · 转速采样 " + (ov.sampleMsRpm == null ? '?' : ov.sampleMsRpm) +
            " · 车速 " + (ov.sampleMsSpeed == null ? '?' : ov.sampleMsSpeed) + ' ms',
        "完整帧 " + (ov.fullResends || 0) + " · 背景 " + (ov.staticRedraws || 0) +
            " · 内存峰值 " + (ov.rssMaxMB || 0) + " MB · 上限 " +
            (ov.budget && (ov.budget.cap_kb_per_s) || '?'),
        "错误：" + clip(ov.lastError || "无", 60),
        "队列：" + (ov.pendingMessages || 0) + " 条 · " +
            Math.round((ov.pendingBytes || 0) / 1024) + " KB" +
            (ov.blocked ? " · 已阻止" : ''),
        "主机：" + (ov.hostSent ? "已发送" : "未发送") +
            ' · ' + (ov.hosting ? ov.hosting.state +
                (ov.hosting.reason ? ' ' + ov.hosting.reason : '') : "主机状态未知") +
            " · 布局 " + (ov.hostLayout ? "是" : "否") +
            (ov.hostEvent ? " · 已提供 " + (ov.hostEvent.layout || "默认") +
                ' ' + (ov.hostEvent.w || '?') + 'x' + (ov.hostEvent.h || '?') +
                " 在 " + (ov.hostEvent.into || "无") : " · 状态未知"),
        "仪表地图：" + clip(d.waze || "未知", 60),
        "设置：" + clip(d.settingsLine || '', 60),
        "车辆检查：" + (g.ccIds && g.ccIds.length ? "消息 " + g.ccIds.join(',') +
            (g.ccOpen ? "（原厂窗口已打开）" : '') : "无") +
            " · 距今 " + ageText(g.ages.checkControl),
        "行车电脑按键次数：" + (g.bc ? g.bc.count : 0) +
            (g.bc && g.bc.held ? " · 长按" : '') +
            " · 拨杆字节 " + (g.bc && g.bc.byte !== null && g.bc.byte !== undefined ? g.bc.byte : '--'),
        "信号接收："
    ];
    Object.keys(g.sub || {}).sort().forEach(function (k) {
        right.push('  ' + k + ' : ' + g.sub[k]);
    });
    y = 104;
    right.slice(0, 16).forEach(function (line) {
        o.text(clip(line, 62), 880, y, 23, /未就绪|错误：[^无]/.test(line) ? RED : TEXT);
        y += 27;
    });
    o.text("此页面可帮助排查信号问题。页面不含车架号，应用不会上传数据。",
           28, H - 16, 23, DIM);
    return o.list;
}
function fmtLine(l) {
    if (!l) return '--';
    return l.y.toFixed(2) + ' m' + (l.prob !== null && l.prob !== undefined
        ? ' (' + Math.round(l.prob * 100) + '%)' : '');
}

module.exports = {
    W: W, H: H, PER_PAGE: PER_PAGE, galleryList: galleryList,
    pageCount: pageCount, cardRect: cardRect, galleryOps: galleryOps,
    diagOps: diagOps, nameOf: nameOf, ageText: ageText
};
