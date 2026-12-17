// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * The head unit's own network addresses, for people who reach it over SSH (I459, T551, Q62): every IPv4 address the
 * unit lists for itself, with the interface it is on, as the system gives them (os.networkInterfaces), no root and
 * no request to anything. Shown on the Share page only, never written into the report or its QR code: an address is
 * of use only to someone at the car. Nothing guessed: a unit that lists none gives an empty list. Never throws.
 *
 *   list(ifaces)  -> [{ name: 'wlan0', address: '192.168.1.20', mask: '255.255.255.0', bits: 24 }]   at most MAX, loopback left out
 *   line(list)    -> 'Head unit IP for SSH: wlan0 192.168.1.20, eth0 160.48.199.16' or ''
 *
 * Who else is on those networks (I134, T194): the devices the unit itself already talks to, from the kernel's own
 * neighbour table (/proc/net/arp, read as a file, no request sent, no root), and the range and mask a laptop needs to
 * join. Only addresses, never a hardware address. On screen only, like the rest.
 *
 *   neighbours(arpText, own) -> [{ name: 'eth0', address: '160.48.199.20' }]   complete entries on our interfaces, MAX
 *   readArp()                -> the table's text, or '' where there is none
 *   seenLine(n)              -> 'On its network: 160.48.199.20 (eth0)' or ''
 *   joinLine(own)            -> 'A laptop on eth0: a free address in 160.48.199.0/24, mask 255.255.255.0' or ''
 */

const MAX = 3;
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
// an interface name as Linux gives it; anything else is not drawn
const NAME = /^[A-Za-z0-9_.:-]{1,15}$/;

function list(ifaces) {
    let all = ifaces;
    if (!all) {
        try { all = require('os').networkInterfaces(); } catch (e) { all = null; }
    }
    const out = [];
    if (!all || typeof all !== 'object') return out;
    Object.keys(all).forEach((name) => {
        const addrs = Array.isArray(all[name]) ? all[name] : [];
        addrs.forEach((a) => {
            if (out.length >= MAX || !a || a.internal) return;
            if (a.family !== 'IPv4' && a.family !== 4) return;
            const ip = String(a.address || '');
            if (!IPV4.test(ip) || /^127\./.test(ip) || ip === '0.0.0.0') return;
            if (!NAME.test(name)) return;
            if (out.some((o) => o.address === ip)) return;
            const mask = IPV4.test(String(a.netmask || '')) ? String(a.netmask) : null, bits = mask ? maskBits(mask) : null;
            out.push({ name: name, address: ip, mask: bits == null ? null : mask, bits: bits });
        });
    });
    return out;
}

function line(l) {
    if (!Array.isArray(l) || !l.length) return '';
    return 'Head unit IP for SSH: ' + l.map((o) => o.name + ' ' + o.address).join(', ');
}

const num = (ip) => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);
const dotted = (n) => [24, 16, 8, 0].map((sh) => Math.floor(n / Math.pow(2, sh)) % 256).join('.');
/** 24 for 255.255.255.0; null for a mask whose ones are not all at the front. */
function maskBits(mask) {
    const n = num(mask);
    let bits = 0;
    while (bits < 32 && Math.floor(n / Math.pow(2, 31 - bits)) % 2 === 1) bits++;
    const back = bits === 0 ? 0 : (Math.pow(2, 32) - Math.pow(2, 32 - bits));
    return back === n ? bits : null;
}

function neighbours(text, own) {
    const out = [], names = (own || []).map((o) => o.name), mine = (own || []).map((o) => o.address);
    String(text || '').split('\n').slice(1).forEach((ln) => {
        const f = ln.trim().split(/\s+/);
        if (f.length < 6 || out.length >= MAX) return;
        const ip = f[0], flags = parseInt(f[2], 16), dev = f[5];
        // 0x2: a complete entry, the device answered; an empty hardware address is none
        if (!IPV4.test(ip) || !(flags & 2) || /^(00:){5}00$/.test(f[3]) || names.indexOf(dev) < 0 || !NAME.test(dev)) return;
        if (mine.indexOf(ip) >= 0 || out.some((o) => o.address === ip)) return;
        out.push({ name: dev, address: ip });
    });
    return out;
}
function readArp() {
    try { return require('fs').readFileSync('/proc/net/arp', 'utf8'); } catch (e) { return ''; }
}
function seenLine(n) {
    if (!Array.isArray(n) || !n.length) return '';
    return 'On its network: ' + n.map((o) => o.address + ' (' + o.name + ')').join(', ');
}
function joinLine(own) {
    const o = (own || []).filter((x) => x && x.bits != null && x.bits >= 8 && x.bits <= 30)[0];
    if (!o) return '';
    const net = dotted(Math.floor(num(o.address) / Math.pow(2, 32 - o.bits)) * Math.pow(2, 32 - o.bits));
    return 'A laptop on ' + o.name + ': a free address in ' + net + '/' + o.bits + ', mask ' + o.mask;
}

module.exports = { list, line, MAX, neighbours, readArp, seenLine, joinLine, maskBits };
