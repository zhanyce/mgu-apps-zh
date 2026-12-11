'use strict';
/**
 * firewall.js - the one rule ogni-net keeps in the head unit's firewall: TCP 18930 accepted on the car's Wi-Fi
 * (wlan_bridge: the network wireless CarPlay and Android Auto join, and the car's hotspot), tagged with the comment
 * "ogni-net" so it is only ever this rule that is added or removed. It counts what it accepts (`counter`): the app
 * shows that count, so a test on the car tells "nothing reached the port" from "it reached the port, not the app".
 * The rule lives in memory only (a firewall reload drops it), so the server checks it again and again.
 *
 *   node firewall.js status | open | close
 *
 * nft gets its command as arguments, never on stdin (some firmware's nft cannot read a script from stdin).
 * Node 8 on the unit: ES2017.
 */
const execFile = require('child_process').execFile;
const fs = require('fs');

const TAG = 'ogni-net';
const IFACE = 'wlan_bridge';
const PORT = 18930;
const CHAIN = ['ip', 'filter', 'input'];
const NFT = ['/usr/sbin/nft', '/sbin/nft', '/usr/bin/nft'].find((p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } }) || 'nft';

function nft(args) {
    return new Promise((resolve) => {
        execFile(NFT, args, { timeout: 5000 }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: err ? String(stderr || err.message).trim() : null }));
    });
}

/**
 * The chain as nft lists it with handles: { chain: false } when there is no such chain, else { chain: true,
 * handles: [our rules' handles], first: true when our first rule comes before any rule that drops, rejects or jumps,
 * counted: our first rule counts, packets: what it has accepted (null without a counter) }.
 */
async function inspect() {
    const r = await nft(['-a', 'list', 'chain'].concat(CHAIN));
    if (!r.ok) return { chain: false, handles: [], first: false, counted: false, packets: null, error: r.err };
    const handles = [];
    let blockerSeen = false, first = false, counted = false, packets = null;
    r.out.split('\n').forEach((line) => {
        const h = /# handle (\d+)\s*$/.exec(line);
        if (!h || /^\s*(table|chain|type)\b/.test(line)) return;
        if (line.indexOf('comment "' + TAG + '"') >= 0) {
            if (!handles.length) {
                first = !blockerSeen;
                const c = /\bcounter packets (\d+)/.exec(line);
                counted = !!c; packets = c ? Number(c[1]) : null;
            }
            handles.push(Number(h[1]));
        } else if (/\b(drop|reject|jump|goto)\b/.test(line)) {
            blockerSeen = true;
        }
    });
    return { chain: true, handles: handles, first: first, counted: counted, packets: packets, error: null };
}

async function remove(handles) {
    let error = null;
    for (const h of handles) {
        const r = await nft(['delete', 'rule'].concat(CHAIN, ['handle', String(h)]));
        if (!r.ok) error = r.err;
    }
    return error;
}

/** Exactly one rule of ours, counting, ahead of every drop: { ok, changed, error, packets }. */
async function open() {
    const s = await inspect();
    if (!s.chain) return { ok: false, changed: false, error: 'no firewall chain ' + CHAIN.join(' ') + ' (' + (s.error || 'not found') + ')', packets: null };
    if (s.handles.length === 1 && s.first && s.counted) return { ok: true, changed: false, error: null, packets: s.packets };
    await remove(s.handles);
    const r = await nft(['insert', 'rule'].concat(CHAIN, ['iifname', '"' + IFACE + '"', 'tcp', 'dport', String(PORT), 'counter', 'accept', 'comment', '"' + TAG + '"']));
    if (!r.ok) return { ok: false, changed: true, error: r.err, packets: null };
    const again = await inspect(), good = again.handles.length === 1 && again.first;
    return { ok: good, changed: true, error: good ? null : 'the rule did not land first', packets: again.packets };
}

/** None of our rules left: { ok, changed, error }. A missing chain counts as closed. */
async function close() {
    const s = await inspect();
    if (!s.chain || !s.handles.length) return { ok: true, changed: false, error: null };
    const error = await remove(s.handles);
    return { ok: !error, changed: true, error: error };
}

module.exports = { inspect, open, close, TAG, IFACE, PORT };

if (require.main === module) {
    const what = process.argv[2];
    const run = what === 'open' ? open : what === 'close' ? close : inspect;
    run().then((r) => { console.log(JSON.stringify(r)); process.exit(r.ok === false ? 1 : 0); },
        (e) => { console.error(String(e && e.stack || e)); process.exit(1); });
}
