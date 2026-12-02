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
    "The Steam tool is not running - install Steam (the tool) from the Store": "Steam 未运行，请在商店安装 Steam 工具。",
    "Off - turn Steam on to use it": "已关闭，开启 Steam 后可使用。",
    "Installing Steam on the car (a few minutes, once)...": "正在车机上安装 Steam，首次安装需要几分钟…",
    "Error: the tool could not be installed": "错误：工具安装失败",
    "No games yet - scan the QR code to sign in to Steam and install one": "暂无游戏，请扫码登录 Steam 后安装。",
    "Ready - pick a game": "已就绪，请选择游戏。",
    "Play": "运行",
    "Stop the game": "停止游戏",
    "Steam: on": "Steam：开启",
    "Picture": "画面分辨率",
    "Picture: 1280x720": "画面分辨率：1280×720",
    "Upscaling": "画面超分辨率",
    "Upscaling: off": "画面超分辨率：关闭",
    "Upscaling: FSR": "画面超分辨率：FSR",
    "Upscaling: FSR, no sharpening": "画面超分辨率：FSR（无锐化）",
    "Upscaling: not in this Steam tool (update it)": "当前 Steam 工具不支持超分辨率，请更新。",
    "The touch screen or the game is up. List (top right) or Back shows the list.": "触摸界面或游戏已开启，选择右上角「列表」或「返回」可查看列表。",
    "Scan with the phone whose hotspot the car is on: sign in to Steam, install games": "用提供热点的手机扫码，登录 Steam 并安装游戏。",
    "Steam asks for the password - answer on the phone page": "Steam 要求输入密码，请在手机页面操作。",
    "Steam Guard asks for a code - answer on the phone page": "Steam 令牌要求验证码，请在手机页面输入。",
    "Steam Guard: approve the sign-in in the Steam app": "请在 Steam 应用中批准这次登录。",
    "Download cancelled": "下载已取消",
    "Steam: off": "Steam：关闭",
    "Steam: not running": "Steam：未运行"
};
const templates = {
    "Error: {0}": "错误：{0}",
    "Only while parked - the car is moving ({0} km/h)": "仅限驻车使用，车辆正在移动（{0} km/h）。",
    "Only while parked - the car is moving ({0} mph)": "仅限驻车使用，车辆正在移动（{0} mph）。",
    "Waiting for the phone's hotspot (uplink {0})": "等待手机热点（联网状态：{0}）",
    "Out of memory - the game needed more than {0} MB (phone page: Memory)": "内存不足，游戏需要超过 {0} MB（手机页面：「内存」）。",
    "Starting {0} (this can take a minute)...": "正在启动 {0}，可能需要一分钟…",
    "{0} is running - Show puts it on the screen": "{0}正在运行，可选择「在屏幕显示」。",
    "Note: {0}": "提示：{0}",
    "{0}: starting": "{0}：正在启动",
    "{0}: {1} pictures/s (no GPU buffers)": "{0}：{1} 帧/秒（无 GPU 缓冲区）",
    "{0}: {1} pictures/s": "{0}：{1} 帧/秒",
    "{0} ended: {1}": "{0}已结束：{1}",
    "{0} ended": "{0}已结束",
    "Downloading {0}: {1} %": "正在下载 {0}：{1}%",
    "{0} is installed": "已安装 {0}",
    "Download failed: {0}": "下载失败：{0}",
    "Picture: {0} (from the next game)": "画面分辨率：{0}（下次运行游戏时生效）",
    "Picture: {0}": "画面分辨率：{0}",
    "Playing: {0}": "运行中：{0}",
    "Play: {0}": "运行：{0}"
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
