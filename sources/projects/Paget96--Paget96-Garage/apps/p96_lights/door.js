// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * door.js: which lights blink red on an open door, and how.
 *
 * Every light is a write of its own and one write takes about 200 ms, so the fewer lights blink the faster it goes: only the
 * door's line (the top strip where the body module names them by height), the second strip of a line in two parts if the
 * driver wants it. A door without a line: its first light. On one frame, off the next: the blink is as fast as the writes.
 */
const DOORS = { statusDoorSwitchDRD: 'Driver front door', statusDoorSwitchPSD: 'Passenger front door',
    statusDoorSwitchDRDR: 'Driver rear door', statusDoorSwitchPSDR: 'Passenger rear door' };

/** The lights (of the car's list) that blink for a door, two: the second strip too. */
function lightsOf(lights, key, two) {
    const name = DOORS[key], own = lights.filter((l) => l.name.indexOf(name + ' ') === 0), is = (s) => own.filter((l) => l.name === name + ' ' + s);
    const line = is('line').concat(is('top'));
    if (!line.length) return own.slice(0, 1);
    return two ? line.concat(is('line 2')) : line;
}
const blink = (ms, on) => ({ rgb: [255, 0, 0], bright: on ? 100 : 0 });

/*
 * Garage: does the car warn of an open door itself (owner 2026-12-15: "Moj sistem ima to vec po defaultu ... gray out
 * ukoliko auto to ima")? read: the lights of the door's bus as the car has them, with the door open and its line the
 * car's. True when the door's line is lit red and the other lights lit on that bus are not all red (an ambient colour
 * the driver set to red says nothing).
 */
const redLit = (g) => !!g && g.bright > 0 && g.rgb[0] >= 150 && g.rgb[1] < 90 && g.rgb[2] < 90;
function nativeRed(read, door) {
    const isDoor = (g) => door.some((l) => l.bus === g.bus && l.nad === g.nad);
    const own = (read || []).filter(isDoor), others = (read || []).filter((g) => !isDoor(g) && g.bright > 0);
    return own.some(redLit) && (!others.length || others.some((g) => !redLit(g)));
}

/** Whether a read can tell: the door's line is in it and the other lights lit are not all red. */
function tells(read, door) {
    const isDoor = (g) => door.some((l) => l.bus === g.bus && l.nad === g.nad), others = (read || []).filter((g) => !isDoor(g) && g.bright > 0);
    return (read || []).some(isDoor) && (!others.length || others.some((g) => !redLit(g)));
}

module.exports = { DOORS, lightsOf, blink, nativeRed, tells };
