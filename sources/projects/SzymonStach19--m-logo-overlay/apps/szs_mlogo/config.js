'use strict';
/* ===================== EDIT HERE =====================
 * Every tunable of M Logo Overlay. app.json settings only pick between the choices drawn from here;
 * test/szs_mlogo/manifest.test.js checks app.json's defaults against this file.
 * [U] = unproven until the car. Node 8: plain ES2017 only.
 */
module.exports = Object.freeze({
    // the layer: the whole panel (1920 x 720), transparent except the logo, which moves inside it with a uniform
    // (Height, Left / right: no rebuild). A bigger layer costs no renderer memory (only assets count)
    strip: { x: 0, y: 0, w: 1920, h: 720 },
    // where the logo sits (place.js, <data dir>/place.json; not app.json settings, see there): its centre lift px above
    // the panel's bottom edge, shift px right of its middle (negative: left), in 10 px steps
    place: {
        lift: { min: 20, max: 700, step: 10, def: 160 },
        shift: { min: -800, max: 800, step: 10, def: 0 },
    },
    safety: {
        errorLimit: 5,          // errors within errorWindowMs stop the logo (Shift Lights' rule)
        errorWindowMs: 10000,
        killFile: 'DISABLE',    // this file in the app's data folder turns the logo off (path logged at start)
        killPollMs: 250,
        showHoldMs: 1000,       // every condition must hold this long before the logo shows (again)
        tickMs: 100,            // the logo loop's period
        // dead-man switch, G's Dash's recipe (as Horology Cluster): u_alive 1 while shown, a new animation every
        // aliveRearmMs; a hung app's logo fades by itself if the KOMBI plays renderer animations [U]
        aliveRearmMs: 60,
        aliveKeys: '0:1 200:1 240:0',
        alivePumpMs: 33,
    },
    // the logo gives way to every other app on the cluster (it is the least important thing there): another app's
    // layer on the panel or the HUD, or the HUD wanted, drops it; it asks again yieldMs after they are gone
    yield: {
        statusMs: 2000,         // the renderer's status is asked this often while armed (that is where other apps show)
        yieldMs: 5000,
    },
    memoryBudgetBytes: 1048576, // the logo's share of cluster-render's pixel memory (each asset counted twice): 0.73 MiB
    renderer: {                 // cluster-render's own behaviour (idrive-apps cluster-render.conf, README "Arbitration")
        lingerMs: 3000,
        verifyMs: 6000,
        heldBackoffMs: 10000,   // after BMW's content took the panel, the logo asks again only this much later
        pixelBytes: 16 * 1048576,
        marginBytes: 1048576,
    },
    build: {                    // the staged build (output.js), each stage confirmed by cluster-render's status
        handoverMs: 3500,
        askMs: 100,
        stuckMs: 10000,
        klass: 'content',       // G's Dash: content z 90, never exclusive, never contending
        z: 90,
    },
    diagLogKb: 128,             // mlogo-diag.log, then .1
    statsLogMs: 60000,
});
