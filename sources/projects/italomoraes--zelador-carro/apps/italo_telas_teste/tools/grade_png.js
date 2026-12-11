// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Salva as grades de src/grade.js como PNG, para ver no computador como elas
 * ficam no painel (sobre um fundo cinza, no lugar do mapa).
 *
 *   node tools/grade_png.js <pasta> [área ...]
 *
 * Cada área ("LxA+X+Y", a do teste de tamanho do card do iPhone) dá mais uma
 * grade do mapa, com ela marcada: grade-mapa-<área>.png.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { desenha, ALVOS } = require('../src/grade.js');

const CRC = [];
for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    CRC[n] = c >>> 0;
}
function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) {
        c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}
function pedaco(tipo, dados) {
    const t = Buffer.from(tipo, 'latin1'), tam = Buffer.alloc(4), crc = Buffer.alloc(4);
    tam.writeUInt32BE(dados.length);
    crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
    return Buffer.concat([tam, t, dados, crc]);
}
/* RGBA sobre um fundo cinza médio, como RGB. */
function png(w, h, rgba) {
    const linhas = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
        linhas[y * (w * 3 + 1)] = 0;
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4, a = rgba[o + 3] / 255, d = y * (w * 3 + 1) + 1 + x * 3;
            for (let k = 0; k < 3; k++) {
                linhas[d + k] = Math.round(rgba[o + k] * a + 110 * (1 - a));
            }
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pedaco('IHDR', ihdr),
        pedaco('IDAT', zlib.deflateSync(linhas)), pedaco('IEND', Buffer.alloc(0))]);
}

const pasta = process.argv[2] || '.';
Object.keys(ALVOS).forEach((nome) => {
    const a = ALVOS[nome], f = path.join(pasta, `grade-${nome}.png`);
    fs.writeFileSync(f, png(a.w, a.h, desenha(nome)));
    console.log(f);
});
process.argv.slice(3).forEach((area) => {
    const a = ALVOS.mapa, f = path.join(pasta, `grade-mapa-${area.replace(/\+/g, '_')}.png`);
    fs.writeFileSync(f, png(a.w, a.h, desenha('mapa', area)));
    console.log(f);
});
