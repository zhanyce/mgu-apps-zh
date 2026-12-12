'use strict';
/**
 * emufeed.js - EMULATOR ONLY (0.4.7, from M Track 0.1.8's). main.js requires it only when SHIFTLIGHTS_EMU_FEED is set, which
 * the emulator harness does and nothing on a car does: the head unit starts apps with its own environment, so this file is
 * never loaded there. The idrive7-apps emulator feeds only rpm, speed, temperatures, gear, acceleration and torque; this lets
 * a script drive the rest of what Shift Lights reads (the boost, the pedal, lateral g, the car's units):
 *
 *   one JSON object a line on the Unix socket at SHIFTLIGHTS_EMU_FEED:
 *     { "iface": "<SOME/IP interface>", "field": "<field>", "value": <the field's struct> }
 *         calls the handlers main.js watched that interface with, as a car notification would
 *
 * Every callback goes through guard; a bad line is logged and skipped. Reconnects every second when the socket goes.
 */
const net = require('net');

function start(sockPath, hooks, log, guard) {
    let buf = '';
    const handle = guard('emu feed', (line) => {
        if (!line.trim()) return;
        const m = JSON.parse(line);
        const hs = hooks.handlers[m.iface] || [];
        let n = 0;
        hs.forEach((h) => { if (typeof h[m.field] === 'function') { h[m.field](m.value); n++; } });
        if (!n) log.warn('emu feed: nothing watches ' + m.iface + '.' + m.field);
    });
    const connect = () => {
        const s = net.connect(sockPath);
        s.on('connect', () => log.info('emu feed: connected to ' + sockPath));
        s.on('data', (d) => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); handle(l); } });
        s.on('error', () => {});
        s.on('close', () => { buf = ''; setTimeout(connect, 1000); });
    };
    connect();
}

module.exports = { start };
