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
    "The cluster themes tool is not running - install Cluster themes (the tool) from the Store": "仪表主题服务未运行，请在商店安装仪表主题工具。",
    "Trying a theme on the cluster...": "正在仪表上试用主题…",
    "Off - the car's own cluster shows": "已关闭，显示原车仪表。",
    "On - starting the theme...": "已开启，正在启动主题…",
    "Cluster themes: off": "仪表主题：关闭",
    "Sport or Comfort: by the drive mode": "运动／舒适：跟随驾驶模式",
    "Sport or Comfort: always Sport": "运动／舒适：始终运动",
    "Sport or Comfort: always Comfort": "运动／舒适：始终舒适",
    "Sport or Comfort": "运动／舒适",
    "The car's strip under the theme: shown": "显示主题下方的原车底栏",
    "The car's strip under the theme: covered (black)": "原车底栏被主题遮盖（黑色）",
    "Theme": "主题",
    "Cluster themes: off (the car's own cluster)": "仪表主题：关闭，显示原车仪表",
    "Cluster themes: on": "仪表主题：开启",
    "Cluster themes: not running": "仪表主题：未运行"
};
const templates = {
    "Error: {0}": "错误：{0}",
    "Only while parked - the car is moving ({0} km/h)": "仅限驻车使用，车辆正在移动（{0} km/h）。",
    "Only while parked - the car is moving ({0} mph)": "仅限驻车使用，车辆正在移动（{0} mph）。",
    "Waiting for the phone's hotspot (uplink {0})": "等待手机热点（联网状态：{0}）",
    "The cluster: {0}": "仪表状态：{0}",
    "On the cluster: {0} (Comfort)": "仪表正在显示：{0}（舒适）",
    "On the cluster: {0} (Sport)": "仪表正在显示：{0}（运动）",
    "In use: {0}": "使用中：{0}"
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
