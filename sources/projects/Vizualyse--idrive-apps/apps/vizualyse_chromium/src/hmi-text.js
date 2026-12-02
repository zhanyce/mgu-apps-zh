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
    "The Browser tool is not running - install Browser (the tool) from the Store": "浏览器服务未运行，请在商店安装浏览器工具。",
    "Off - turn the browser on to use it": "已关闭，开启浏览器后可使用。",
    "Installing the browser (about a minute, once)...": "正在安装浏览器，首次安装约需一分钟…",
    "The browser is not running": "浏览器未运行",
    "Error: the browser could not be installed": "错误：浏览器安装失败",
    "Starting the browser...": "正在启动浏览器…",
    "Starting the browser on the GPU...": "正在以 GPU 模式启动浏览器…",
    "Ready - Show puts it on the screen; scan the QR code to type addresses": "已就绪。选择「在屏幕显示」，或用手机扫码输入地址。",
    "Browser: on": "浏览器：开启",
    "GPU mode: off (WebGL on the CPU)": "GPU 模式：关闭（CPU 处理 WebGL）",
    "GPU mode: on (experimental)": "GPU 模式：开启（实验功能）",
    "Game mode: off": "游戏模式：关闭",
    "Game mode: on (trusted games only)": "游戏模式：开启（仅限信任的游戏）",
    "Home page": "主页",
    "Reload": "刷新",
    "Resolution": "分辨率",
    "Resolution: full": "分辨率：全尺寸",
    "The touch screen or the browser is up. List (top right) or Back shows the list.": "触摸界面或浏览器已开启，选择右上角「列表」或「返回」可查看列表。",
    "Scan with the phone whose hotspot the car is on to type addresses and text": "用提供热点的手机扫码，可输入地址和文字。",
    "GPU: checking...": "GPU：正在检查…",
    "Browser: off": "浏览器：关闭",
    "Browser: not running": "浏览器：未运行"
};
const templates = {
    "Error: {0}": "错误：{0}",
    "Only while parked - the car is moving ({0} km/h)": "仅限驻车使用，车辆正在移动（{0} km/h）。",
    "Only while parked - the car is moving ({0} mph)": "仅限驻车使用，车辆正在移动（{0} mph）。",
    "Waiting for the phone's hotspot (uplink {0})": "等待手机热点（联网状态：{0}）",
    "Paused - {0}; it starts again after (or turn Game mode on)": "已暂停：{0}。结束后会恢复，也可开启游戏模式。",
    "Out of memory - the page needed more than {0} MB (phone page: Memory)": "内存不足，网页需要超过 {0} MB（手机页面：「内存」）。",
    "Ready - Show puts it on the screen (phone page: waiting for the hotspot, uplink {0})": "已就绪，可在屏幕显示。手机页面正在等待热点，联网状态：{0}。",
    "Resolution: {0}": "分辨率：{0}",
    "GPU mode: {0}": "GPU 模式：{0}"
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
