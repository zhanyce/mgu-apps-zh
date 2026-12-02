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

function configure(i18n, templates, literalLabels) {
    i18n.t = withDisplayTemplates(i18n, templates);
    if (!literalLabels) return;
    const translate = (value) => {
        const text = String(value);
        const line = text.trim();
        if (i18n.getLanguage() !== 'zh-CN' || !Object.prototype.hasOwnProperty.call(literalLabels, line)) return text;
        const offset = text.indexOf(line);
        return text.slice(0, offset) + literalLabels[line] + text.slice(offset + line.length);
    };
    i18n.tLiteral = withDisplayTemplates({ t: translate, getLanguage: i18n.getLanguage, dict: literalLabels }, templates);
}

module.exports = { withDisplayTemplates, configure };
