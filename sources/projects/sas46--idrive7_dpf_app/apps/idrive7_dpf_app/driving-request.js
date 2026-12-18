'use strict';
const { Diag, replyTo } = require('./kit/diag');
const { family, flagActive } = require('./regeneration-status');

// Fixed CSF service records described by Hubert Rybak's Diesel and Giuseppe
// Salatino's DPF Monitoring. QFL is fuel since regeneration, in 0.01 litres.
// Never use the read-only polling facade for this operation.
function serviceRecord(id) {
    const kind = family(id);
    if (!kind) return null;
    const d83 = kind === 'd83';
    const record = new Array(d83 ? 95 : 97).fill(0);
    if (!d83) record.splice(0, 3, 4, 6, 5);
    record.splice(d83 ? 43 : 45, 2, 0x4e, 0x20);
    return [0x5f, 0xb4].concat(record);
}

function blocked(d) {
    if (Number.isFinite(d.lock) && d.lock !== 0) return 'REGEN LOCKED';
    if (d.lock !== 0) return 'Lock status unavailable';
    if (d.active || d.regenReq === 2 || d.regenReq === 4 || flagActive(d.opMode,d.afterTreatment)) return 'Regeneration running';
    if (d.regenReq === 1 || d.regenReq === 6) return 'Regeneration requested';
    if (d.regenReq !== 0) return 'Regeneration status unknown';
    if (!d.demo && !family(d.variant)) return 'Unsupported DDE';
    return null;
}

function createRequest(ctx, reader, now, store, save) {
    let busy = false, channel, until = 0;
    const cooldown = 600000;
    function reason(d) {
        if (ctx.settings && ctx.settings.get('engineProfile') === 'petrol') return 'Vehicle request unavailable';
        const why = blocked(d);
        if (why) return why;
        if (busy) return 'Checking DDE...';
        if (d.demo) return null;
        if (!ctx.app || ctx.dpfPreview || ctx.manualPreview) return 'Vehicle request unavailable';
        const age = Date.now() - store.lastAttempt;
        if (now() < until || (age >= 0 && age < cooldown)) return 'Request cooldown';
        return null;
    }
    async function send(snapshot, current) {
        const why = reason(snapshot);
        if (why) return why;
        if (snapshot.demo) return 'Request simulated. Nothing sent.';
        const id = snapshot.variant, start = now();
        const valid = () => now() - start < 8000 && current();
        const read = (did, bytes) => reader.read({did, bytes, timeoutMs:1000});
        busy = true;
        try {
            if (!valid()) return 'Request cancelled';
            if (!channel) {
                channel = new Diag(ctx.signals, ctx.log);
                await channel.init();
            }
            if (!channel.p || channel.error) { channel = null; return 'No diagnostic link'; }
            if (!valid() || await read('F150',3) !== id) return 'DDE not verified';
            const check = { variant:id, regenReq:await read('44BB',1), opMode:await read('467E',4) };
            if (family(id) === 'd83') check.afterTreatment = await read('5372',1);
            if (!valid()) return 'Request cancelled';
            check.lock = await read('44C2',1);
            const stop = blocked(check);
            if (stop) return stop;
            // Do not lose a previously available activity signal during confirmation.
            if (check.opMode === 0xffffffff || check.afterTreatment === 255 ||
                (Number.isInteger(snapshot.opMode) && !Number.isInteger(check.opMode)) ||
                (Number.isInteger(snapshot.afterTreatment) && !Number.isInteger(check.afterTreatment)))
                return 'Regeneration status unknown';
            if (!valid() || !channel.available) return 'Request cancelled';
            const data = serviceRecord(id);
            // Even a timeout can mean the DDE received the write. Never auto-retry.
            until = now() + cooldown;
            store.lastAttempt = Date.now();
            save();
            const match = replyTo(0x2e, data);
            const reply = await channel.physical(0x12, 0x2e, data, 5000, match,
                {maxRetries:0, hardTimeoutMs:10000, callTimeoutMs:5000});
            if (reply && match(reply) && reply[0] === 0x6e) return 'DDE accepted the request';
            if (reply && match(reply) && reply[0] === 0x7f) {
                ctx.log.warn('Driving request refused, NRC ' + reply[2]);
                return 'DDE refused the request';
            }
            return 'No confirmation from DDE';
        } catch (e) {
            ctx.log.warn('Driving request: ' + e.message);
            return 'No confirmation from DDE';
        } finally { busy = false; }
    }
    return {reason,send};
}
module.exports = { createRequest, serviceRecord, blocked };
