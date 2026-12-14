'use strict';

const { t } = require('./kit/i18n');

// 先翻译整句，再填入读数，避免逐词替换打乱语序。
function formatText(template, ...values) {
    return t(template).replace(/\{(\d+)\}/g, (_, index) => values[index]);
}

module.exports = { formatText };
