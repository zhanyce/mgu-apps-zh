'use strict';

// 拼好读数的提示按整句匹配，保留占位符里原有的文字和读数。
function withDisplayTemplates(i18n, templates) {
    const rules = Object.keys(templates).map((key) => {
        const parts = key.split(/\{(\d+)\}/g);
        const literalLength = parts.reduce((total, part, index) => index % 2 === 0 ? total + part.length : total, 0);
        return { parts, output: templates[key], prefix: parts[0], suffix: parts[parts.length - 1], literalLength };
    }).sort((a, b) => b.literalLength - a.literalLength);
    const translate = i18n.t;
    return (value) => {
        if (typeof value !== 'string' || value.length > 512 || i18n.getLanguage() !== 'zh-CN' || !/[A-Za-z]/.test(value)) {
            return translate(value);
        }
        const line = value.trim();
        if (i18n.dict && Object.prototype.hasOwnProperty.call(i18n.dict, line)) return translate(value);
        for (const rule of rules) {
            const { parts, output, prefix, suffix } = rule;
            if (!line.startsWith(prefix) || !line.endsWith(suffix) || prefix.length + suffix.length > line.length) continue;
            const end = line.length - suffix.length;
            const values = {};
            let start = prefix.length, matched = true;
            for (let i = 1; i < parts.length; i += 2) {
                const stop = i === parts.length - 2 ? end : line.indexOf(parts[i + 1], start);
                if (stop < start || (i < parts.length - 2 && stop + parts[i + 1].length > end)) {
                    matched = false;
                    break;
                }
                values[parts[i]] = line.slice(start, stop);
                start = stop + parts[i + 1].length;
            }
            if (matched) {
                const offset = value.indexOf(line);
                return value.slice(0, offset) + output.replace(/\{(\d+)\}/g, (_, index) => values[index]) + value.slice(offset + line.length);
            }
        }
        return translate(value);
    };
}

const labels = {
    "Connecting...": "正在连接…",
    "Touch screen": "触摸界面",
    "Touch screen (needs mgu-render)": "触摸界面（需要 mgu-render）",
    "The touch screen is up - List (top right) or the back arrow returns here": "触摸界面已开启，选择右上角「列表」或返回箭头可回到此处。",
    "The touch screen is up. List (top right) or Back shows the list.": "触摸界面已开启，选择右上角「列表」或「返回」可查看列表。",
    "On the screen - the back arrow on the left returns here": "正在屏幕上显示，点左侧返回箭头可回到此处。",
    "Stopped": "已停止",
    "Stop": "停止",
    "Show on the screen": "在屏幕显示",
    "Back": "返回",
    "Error: the stream failed": "错误：串流失败",
    "the stream failed": "串流失败",
    "the command failed": "指令执行失败",
    "Cast service not running - install Cast to cluster in the Store": "投屏服务未运行，请在商店安装「仪表投屏」。",
    "Off - turn Cast to cluster on to use it": "已关闭，开启仪表投屏后可使用。",
    "Ready - scan the QR code with your phone": "已就绪，请用手机扫码。",
    "Ended": "串流已结束",
    "CarPlay HUD alternate mode: off": "CarPlay HUD 备用模式：关闭",
    "CarPlay directions card: on": "CarPlay 转向提示卡：开启",
    "CarPlay map on the HUD": "在 HUD 显示 CarPlay 地图",
    "CarPlay map on the cluster": "在仪表显示 CarPlay 地图",
    "CarPlay map: zoom in": "放大 CarPlay 地图",
    "CarPlay map: zoom out": "缩小 CarPlay 地图",
    "CarPlay second screen: off": "CarPlay 第二屏幕：关闭",
    "CarPlay time / distance card: on": "CarPlay 时间／距离卡片：开启",
    "CarPlay: centre the map: on": "CarPlay 地图居中：开启",
    "Cast to cluster: on": "仪表投屏：开启",
    "Play last on the HUD": "在 HUD 播放上次串流",
    "Play last on the cluster map": "在仪表地图播放上次串流",
    "Play last on this screen": "在本屏幕播放上次串流",
    "QR code on the cluster: off": "仪表二维码：关闭",
    "Scan with the phone whose hotspot the car is on": "请用提供热点的手机扫码",
    "Scan with the phone whose hotspot the car is on, or open the link": "请用提供热点的手机扫码或打开链接。",
    "CarPlay second screen: hook111 not installed": "CarPlay 第二屏幕：未安装 hook111",
    "Waiting for the phone's hotspot (uplink unknown)": "等待手机热点（联网状态未知）",
    "QR code on the cluster: on": "仪表二维码：开启",
    "QR code on the cluster: not running": "仪表二维码：未运行",
    "Cast to cluster: off": "仪表投屏：关闭",
    "Cast to cluster: not running": "仪表投屏：未运行",
    "CarPlay second screen: on": "CarPlay 第二屏幕：开启",
    "CarPlay second screen: not running": "CarPlay 第二屏幕：未运行",
    "CarPlay directions card: off": "CarPlay 转向提示卡：关闭",
    "CarPlay directions card: not running": "CarPlay 转向提示卡：未运行",
    "CarPlay time / distance card: off": "CarPlay 时间／距离卡片：关闭",
    "CarPlay time / distance card: not running": "CarPlay 时间／距离卡片：未运行",
    "CarPlay: centre the map: off": "CarPlay 地图居中：关闭",
    "CarPlay: centre the map: not running": "CarPlay 地图居中：未运行",
    "CarPlay HUD alternate mode: on": "CarPlay HUD 备用模式：开启",
    "CarPlay HUD alternate mode: not running": "CarPlay HUD 备用模式：未运行",
    "Paused on the cluster map": "仪表地图已暂停",
    "Ended on the cluster map": "仪表地图播放已结束",
    "Paused on the HUD": "HUD已暂停",
    "Ended on the HUD": "HUD播放已结束",
    "Paused on this screen": "本屏幕已暂停",
    "Ended on this screen": "本屏幕播放已结束",
    "Paused on the speakers only": "仅扬声器已暂停",
    "Ended on the speakers only": "仅扬声器播放已结束"
};
const templates = {
    "Error: {0}": "错误：{0}",
    "Only while parked - the car is moving ({0} km/h)": "仅限驻车使用，车辆正在移动（{0} km/h）。",
    "Only while parked - the car is moving ({0} mph)": "仅限驻车使用，车辆正在移动（{0} mph）。",
    "Waiting for the phone's hotspot (uplink {0})": "等待手机热点（联网状态：{0}）",
    "Playing on {0}, with sound - {1} s": "{0}正在播放，含声音 · {1} 秒",
    "Playing on {0} - {1} s": "{0}正在播放 · {1} 秒",
    "Paused on {0}: {1}": "{0}已暂停：{1}",
    "Paused on {0}": "{0}已暂停",
    "Ended on {0}": "{0}播放已结束",
    "Uplink {0} - cluster renderer {1} - last: {2}": "联网状态 {0} · 仪表渲染器 {1} · 上次链接：{2}",
    "Uplink {0} - cluster renderer {1}": "联网状态 {0} · 仪表渲染器 {1}",
    "CarPlay second screen: on ({0})": "CarPlay 第二屏幕：开启（{0}）",
    "CarPlay second screen: off ({0})": "CarPlay 第二屏幕：关闭（{0}）",
    "CarPlay directions card: on ({0})": "CarPlay 转向提示卡：开启（{0}）",
    "CarPlay directions card: off ({0})": "CarPlay 转向提示卡：关闭（{0}）",
    "CarPlay time / distance card: on ({0})": "CarPlay 时间／距离卡片：开启（{0}）",
    "CarPlay time / distance card: off ({0})": "CarPlay 时间／距离卡片：关闭（{0}）",
    "CarPlay: centre the map: on ({0})": "CarPlay 地图居中：开启（{0}）",
    "CarPlay: centre the map: off ({0})": "CarPlay 地图居中：关闭（{0}）",
    "CarPlay HUD alternate mode: on ({0})": "CarPlay HUD 备用模式：开启（{0}）",
    "CarPlay HUD alternate mode: off ({0})": "CarPlay HUD 备用模式：关闭（{0}）",
    "Playing on the cluster map, with sound - {0} s": "仪表地图正在播放，含声音 · {0} 秒",
    "Playing on the cluster map - {0} s": "仪表地图正在播放 · {0} 秒",
    "Paused on the cluster map: {0}": "仪表地图已暂停：{0}",
    "Playing on the HUD, with sound - {0} s": "HUD正在播放，含声音 · {0} 秒",
    "Playing on the HUD - {0} s": "HUD正在播放 · {0} 秒",
    "Paused on the HUD: {0}": "HUD已暂停：{0}",
    "Playing on this screen, with sound - {0} s": "本屏幕正在播放，含声音 · {0} 秒",
    "Playing on this screen - {0} s": "本屏幕正在播放 · {0} 秒",
    "Paused on this screen: {0}": "本屏幕已暂停：{0}",
    "Playing on the speakers only, with sound - {0} s": "仅扬声器正在播放，含声音 · {0} 秒",
    "Playing on the speakers only - {0} s": "仅扬声器正在播放 · {0} 秒",
    "Paused on the speakers only: {0}": "仅扬声器已暂停：{0}"
};

const display = withDisplayTemplates({ t: (value) => value, getLanguage: () => 'zh-CN' }, templates);

function text(value) {
    return Object.prototype.hasOwnProperty.call(labels, value) ? labels[value] : display(value);
}

function write(component, name, value) {
    if (!/[^\x20-\x7e]/.test(value)) return component.setValue(0, 'Text', value, 'Text');
    const sid = 'SID_VIZ_LIVE_' + name.toUpperCase();
    const bundle = component.getStringBundle();
    return bundle.setStrings({ [sid]: value }).then(() => component.setValue(0, 'Text', sid, 'StringId'));
}

module.exports = { text, write };
