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
    "The Moonlight tool is not running - install Moonlight (the tool) from the Store": "Moonlight 未运行，请在商店安装 Moonlight 工具。",
    "Off - turn Moonlight on to use it": "已关闭，开启 Moonlight 后可使用。",
    "Ready - scan the QR code to pair and pick a game": "已就绪，请扫码配对并选择游戏。",
    "Moonlight: on": "Moonlight：开启",
    "Quit game": "退出游戏",
    "Resume last": "恢复上次连接",
    "Scan with the phone whose hotspot the car is on to pair and pick the PC and game": "用提供热点的手机扫码配对，再选择电脑和游戏。",
    "Ended": "串流已结束",
    "Moonlight: off": "Moonlight：关闭",
    "Moonlight: not running": "Moonlight：未运行"
};
const templates = {
    "Error: {0}": "错误：{0}",
    "Only while parked - the car is moving ({0} km/h)": "仅限驻车使用，车辆正在移动（{0} km/h）。",
    "Only while parked - the car is moving ({0} mph)": "仅限驻车使用，车辆正在移动（{0} mph）。",
    "Waiting for the phone's hotspot (uplink {0})": "等待手机热点（联网状态：{0}）",
    "Streaming {0} - {1} s": "正在串流 {0} · {1} 秒",
    "Starting {0}...": "正在启动 {0}…",
    "Ended: {0}": "已结束：{0}"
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
