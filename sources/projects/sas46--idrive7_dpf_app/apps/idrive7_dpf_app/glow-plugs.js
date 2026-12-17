'use strict';

const { rasterLayer } = require('./illustration');
const { withAlpha } = require('./kit/canvas');
const { t } = require('./kit/i18n');

// Split at the cylinder walls so the outer ends stay intact for all three layouts.
let sections;
function prepareSections() {
    const input = require('zlib').inflateSync(Buffer.from(require('./glow-art'), 'base64'));
    sections = {};
    for (const [name, start, width] of [['left', 0, 336], ['compactLeft', 112, 224], ['middle', 336, 213], ['right', 1185, 335], ['compactRight', 1185, 223]]) {
        const pixels = Buffer.alloc(width * 422 * 4);
        for (let row = 0; row < 422; row++) {
            const offset = ((row + 32) * 1520 + start) * 4;
            input.copy(pixels, row * width * 4, offset, offset + width * 4);
        }
        if (name.startsWith('compact')) {
            for (let y=0;y<422;y++) for (let x=0;x<44;x++) {
                const col = name === 'compactLeft' ? x : width-1-x;
                pixels[(y*width+col)*4+3] *= x/44;
            }
        }
        sections[name] = { pixels, width };
    }
}

function section(name, scale) {
    if (!sections) prepareSections();
    const part = sections[name];
    return rasterLayer('head-' + name, part.width, 422, part.pixels, scale);
}

function drawHeat(cv, x, temperature) {
    if (!Number.isFinite(temperature)) return;
    // Visual saturation at the Bosch Duraterm High Speed reference (1030 C).
    // Higher readings stay red. Never cap the displayed telemetry.
    const heat = Math.min(1, Math.max(0, (temperature - 200) / (1030 - 200)));
    if (!heat) return;
    const colour = [Math.round(115 + 140 * heat), 5, 3, 255];
    for (let r = 46; r > 10; r -= 3) {
        cv.roundRect(x - r, 309 - r, 2 * r, 44 + 2 * r, r, withAlpha(colour, heat * 0.06));
        cv.roundRect(x - r * 1.65, 422 - r * 0.38, r * 3.3, r * 0.76, r * 0.38, withAlpha(colour, heat * 0.038));
    }
    for (let i = 0; i < 10; i++) {
        const w = 22 - i * 2;
        const top = 273 + i * 4;
        cv.roundRect(x - w / 2, top, w, 365 - top, w / 2, withAlpha(colour, heat * 0.52));
        cv.roundRect(x - w / 2, top + 8, w, 355 - top, w / 2, withAlpha('#ff392a', heat * heat * 0.27));
    }
}

function drawGlowPlugs(cv, palette, sample, convert, unit) {
    const centre = { align: 'center' };
    const data = sample || {};
    const temperature = v => Number.isFinite(v) ? Math.round(convert(v)) + ' ' + unit : '--';
    if (data.count) {
        const compact = data.count === 6;
        const edge = compact ? 224 : 336;
        const left = Math.round((1870 - (2*edge-1) - (data.count - 2) * 213) / 2);
        const scale = cv.textScale || 1;
        cv.blit(section(compact ? 'compactLeft' : 'left', scale), left, 50);
        for (let i = 0; i < data.count - 2; i++) {
            cv.blit(section('middle', scale), left + edge + i * 213, 50);
        }
        cv.blit(section(compact ? 'compactRight' : 'right', scale), left + edge + (data.count - 2) * 213, 50);
        for (let i = 0; i < data.count; i++) {
            const x = left + edge - 107 + i * 213;
            const value = data.temperatures[i];
            drawHeat(cv, x, Number.isFinite(data.shared) ? data.shared : value);
            if (!Number.isFinite(data.shared)) cv.text(temperature(value), x, 47, 25, palette.text, centre);
        }
    } else {
        cv.text(sample ? 'No data' : 'Reading...', 935, 230, 32, palette.dim, centre);
    }
    const shared = Number.isFinite(data.shared);
    const measured = Number.isFinite(data.power);
    const power = measured ? data.power : data.draw;
    const fields = [
        [measured ? 'Measured power' : 'Power draw', Number.isFinite(power) ? Math.round(power) + ' W' : '--'],
        [shared ? 'Shared temperature' : 'Target temperature', temperature(shared ? data.shared : data.target)]
    ];
    if (Number.isFinite(data.state)) fields.push(['DDE state', String(data.state)]);
    fields.forEach(([label, value], i) => {
        const x = 935 + (i - (fields.length - 1) / 2) * 420;
        cv.text(t(label) + '   ' + value, x, 498, 24, palette.text, centre);
    });
}

module.exports = { drawGlowPlugs };
