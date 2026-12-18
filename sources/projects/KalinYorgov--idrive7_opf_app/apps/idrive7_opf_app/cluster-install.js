'use strict';
const {ClusterRender} = require('./cluster_render_client');
const {cardSheet} = require('./kit/sheet');
const net = require('net');
const ID = 'cluster-render', SOURCE = 'robertnisipeanu/idrive-apps';
const SOCKET = '/dev/shm/mgu-updater/updater.sock';

function probe(done) {
    const client = new ClusterRender('opf_monitor_check');
    const timer = setTimeout(() => finish(false), 1200);
    function finish(ok) {
        clearTimeout(timer);
        client.close();
        done(ok);
    }
    client.once('ready', () => finish(true));
    try { client.connect(); } catch (_) { finish(false); }
}

// Re-read the catalog before submitting. Only keep the selected version,
// never log or cache Store snapshots (they can include account information).
function query(version, done, connect, timeout) {
    let socket, pending = '', sent = false, finished = false, previousError;
    const timer = setTimeout(disconnected, timeout || (version ? 90000 : 4500));
    function disconnected() { finish(sent ? 'Check MGU Store' : 'Service unavailable'); }
    function finish(status, offer) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (socket) socket.destroy();
        done(status, offer);
    }
    function state(s) {
        if (s.type !== 'state' || !Array.isArray(s.components)) return;
        const matches = s.components.filter(c => c.id === ID);
        if (matches.length !== 1) return finish('Check MGU Store');
        const c = matches[0];
        if (c.pendingReboot) return finish('Restart required');
        if (c.queued || (s.busy && s.busy.id === ID)) {
            if (!sent) return finish('Installing');
            previousError = null;
            return;
        }
        if (sent && c.error && c.error !== previousError) return finish('Installation failed');
        if (c.installed) return finish('Service unavailable');
        if (sent) return;
        const src = (s.sources || []).find(x => x.id === c.source);
        if (s.busy || s.rebooting || s.safeMode || s.online === false ||
            (s.catalog && (s.catalog.checking || s.catalog.error)) ||
            c.kind !== 'tool' || c.compat === 'no' || c.status !== 'available' ||
            c.blocked || c.problem || c.repair || c.needsSetup || !c.version ||
            (c.installAs && c.installAs !== ID) ||
            (c.from && c.from !== SOURCE) || (!src && c.from !== SOURCE) ||
            (src && (src.type !== 'github' || src.label !== SOURCE || src.error))) {
            return finish('Check MGU Store');
        }
        if (!version) return finish(c.error ? 'Installation failed' : 'Not installed', c.version);
        if (version !== c.version) return finish('Check MGU Store');
        previousError = c.error;
        sent = true;
        socket.write(JSON.stringify({op:'install', id:ID}) + '\n');
    }
    try {
        socket = (connect || net.connect)(SOCKET);
        socket.setEncoding('utf8');
        socket.on('error', disconnected);
        socket.on('close', disconnected);
        socket.once('connect', () => { if (!finished) socket.write('{"op":"status"}\n'); });
        socket.on('data', chunk => {
            pending += chunk;
            if (pending.length > 8 * 1024 * 1024) return disconnected();
            let end;
            while (!finished && (end = pending.indexOf('\n')) >= 0) {
                const line = pending.slice(0, end);
                pending = pending.slice(end + 1);
                try { if (line.trim()) state(JSON.parse(line)); } catch (_) { disconnected(); }
            }
        });
    } catch (_) { disconnected(); }
}

function installRow(check = probe, store = query) {
    let status = 'Checking availability', offer, busy = false, last = 0;
    function finish(result, available) {
        status = result;
        offer = available;
        busy = false;
        last = Date.now();
    }
    function refresh(version) {
        if (busy) return;
        busy = true;
        offer = null;
        status = version ? 'Installing' : 'Checking availability';
        check(ok => {
            if (ok) return finish('Ready');
            store(version, (result, available) => {
                if (result === 'Service unavailable') {
                    check(up => finish(up ? 'Ready' : result));
                } else finish(result, available);
            });
        });
    }
    return {
        label: 'Cluster Render',
        group: 'Instrument cluster (requires Cluster Render)',
        refresh: () => refresh(),
        value() {
            if (Date.now() - last > (status === 'Installing' ? 5000 : 30000)) refresh();
            return status;
        },
        open() {
            let armed = null;
            if (Date.now() - last > 5000) refresh();
            return cardSheet({
                title: 'Cluster Render',
                heading: () => armed ? 'Install Cluster Render via MGU Store?' : 'Cluster Render',
                subtitle: 'Required only for KOMBI notifications.',
                rows: () => [['KOMBI', status], offer && ['MGU Store', 'v' + offer]],
                note: () => armed || offer ? SOURCE :
                    status === 'Ready' ? 'Use the test notification to verify the display.' :
                    status === 'Restart required' ? 'Follow the restart instructions in MGU Store.' :
                    busy || status === 'Installing' ? 'Please wait.' :
                    'Open MGU Store and check Cluster Render, then try again.',
                actions: () => {
                    if (busy) return [];
                    if (armed && armed === offer) return [
                        {label:'Cancel', run:() => { armed = null; }},
                        {label:'Confirm installation', run:() => {
                            if (!busy && armed && armed === offer) refresh(armed);
                            armed = null;
                        }}
                    ];
                    const actions = [{label:'Check again', run:() => { armed = null; refresh(); }}];
                    if (offer) actions.unshift({label:'Install Cluster Render', run:() => { armed = offer; }});
                    return actions;
                }
            });
        }
    };
}
module.exports = {installRow, query};
