// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Health's words: fault texts we wrote ourselves, the info popups of every card and the How to use topics.
 * The car keeps no text for its fault codes and BMW's fault text tables are not ours to ship, so a fault we have
 * no text for shows its code and unit: look it up by both.
 */

/**
 * "<code>" -> [short name, the plain words], only codes whose meaning we know (owner 2026-12-09 05:15: every fault in
 * words). The made up faults of the demo have their words apart (DEMO_FAULTS): on a real car the same code means
 * something else, so they are shown only while Demo is on.
 */
const FAULTS = {
    // the gateway in the body controller (BDC): its own memory of every unit's faults is full
    '801C20': ['Fault memory full', 'Gateway: the central fault memory is full. No unit is faulty for this; it goes after a clear'],
    // on a car with the Store: the head unit notes that it is open, and its restarts
    'B7F8E5': ['Head unit open', 'Head unit: debug mode is on (SSH open). Normal with the Store, harmless, comes back after a clear'],
    'B7F8F9': ['Head unit restarted', 'Head unit: it restarted'],
    // seen after a head unit flash or a partial coding restore; a clear does not cure them
    'B7F87B': ['Audio coding mismatch', 'Head unit: its audio system coding does not match the amplifier fitted (for example a Bowers & Wilkins coding on a Harman Kardon car). Comes back after a clear until the coding is put right'],
    'B7F500': ['Microphone not calibrated', 'Head unit: the microphone calibration is lost, usually after a flash or a partial restore. Comes back after a clear until a workshop runs the microphone calibration'],
    'CDBA3B': ['Fuel level message', 'Bus message missing: fuel level and range'],
    'D16DEC': ['Bus message missing', 'Bus message missing: driver assistance or chassis'],
    'D16E01': ['Bus message missing', 'Bus message missing: driver assistance or chassis'],
};
const DEMO_FAULTS = {
    '120408': ['Charge air pressure', 'Charge air pressure: plausibility, too low'],
    '801C20': ['RL window motor', 'Rear left door: window motor, short to ground'],
    '2A8200': ['Oil level sensor', 'Oil level sensor: signal implausible'],
    'CD0487': ['Bus message missing', 'Bus message missing: body to engine'],
    'CD8E40': ['Brake pressure sensor', 'Brake pressure sensor: info entry'],
    'CD8E41': ['Wake-up by a unit', 'Load management: wake-up by a unit'],
    '482FE1': ['Load management', 'Load management: wake-up by a unit'],
    '480A12': ['Start-stop', 'Start-stop: stop not allowed, battery'],
    'CF1402': ['Gear selector', 'Gear selector: message late'],
};
/**
 * The standard (SAE J2012) five-character codes in our own words (I220): the engine unit's permanent emission faults
 * come as these (OBD 0A), as P0420. Only codes whose standard meaning does not depend on the maker; a BMW code is six
 * hex digits and never matches one of these keys.
 */
const GENERIC = {
    P0011: ['Camshaft timing', 'Camshaft A (usually the intake), bank 1: ahead of where the engine unit wants it, or slow to follow'],
    P0014: ['Camshaft timing', 'Camshaft B (usually the exhaust), bank 1: ahead of where the engine unit wants it, or slow to follow'],
    P0021: ['Camshaft timing', 'Camshaft A (usually the intake), bank 2: ahead of where the engine unit wants it, or slow to follow'],
    P0024: ['Camshaft timing', 'Camshaft B (usually the exhaust), bank 2: ahead of where the engine unit wants it, or slow to follow'],
    P0101: ['Air mass sensor', 'Air mass sensor: its reading does not fit what the engine should take in'],
    P0128: ['Engine warms up slowly', 'The coolant stays below the thermostat\'s temperature too long: often a thermostat that stays open'],
    P0171: ['Mixture too lean', 'Bank 1 runs too lean: the engine unit adds more fuel than it may. Often an air leak after the air mass sensor'],
    P0172: ['Mixture too rich', 'Bank 1 runs too rich: the engine unit takes away more fuel than it may'],
    P0174: ['Mixture too lean', 'Bank 2 runs too lean: the engine unit adds more fuel than it may. Often an air leak after the air mass sensor'],
    P0175: ['Mixture too rich', 'Bank 2 runs too rich: the engine unit takes away more fuel than it may'],
    P0300: ['Misfires', 'Misfires on more than one cylinder, or on no one cylinder in particular'],
    P0401: ['Exhaust gas return', 'Exhaust gas recirculation: too little flow'],
    P0420: ['Catalytic converter', 'Bank 1: the catalytic converter cleans less than it must'],
    P0430: ['Catalytic converter', 'Bank 2: the catalytic converter cleans less than it must'],
    P0442: ['Fuel vapour leak', 'Fuel vapour system: a small leak (often the filler cap)'],
    P0455: ['Fuel vapour leak', 'Fuel vapour system: a large leak (often the filler cap not closed)'],
    P0456: ['Fuel vapour leak', 'Fuel vapour system: a very small leak'],
    P0491: ['Secondary air', 'Secondary air, bank 1: too little air blown in after a cold start'],
    P0492: ['Secondary air', 'Secondary air, bank 2: too little air blown in after a cold start'],
    U0001: ['Bus fault', 'The fast CAN bus between the units has a fault'],
    U0073: ['Bus off', 'A unit switched itself off its communication bus A'],
    U0100: ['No engine unit', 'No messages from the engine unit'],
    U0101: ['No gearbox unit', 'No messages from the gearbox unit'],
    U0121: ['No ABS unit', 'No messages from the brake unit (ABS)'],
    U0140: ['No body unit', 'No messages from the body unit'],
    U0151: ['No airbag unit', 'No messages from the airbag unit'],
    U0155: ['No cluster', 'No messages from the instrument cluster'],
    U0164: ['No climate unit', 'No messages from the climate control unit'],
};
for (let n = 1; n <= 12; n++) GENERIC['P03' + String(n).padStart(2, '0')] = ['Misfires, cylinder ' + n, 'Cylinder ' + n + ' misfires: the engine unit counted it not firing'];
const SAE = /^([PCBU])([0-3])[0-9A-F]{3}$/;
const GROUP = { P: 'engine and gearbox', C: 'chassis', B: 'body', U: 'network' };
/** A five-character code we have no words for: at least its group and whether it is standard or the maker's own. */
const groupOf = (c) => {
    const m = SAE.exec(c);
    if (!m) return null;
    const own = m[2] === '1' || (m[1] !== 'P' && m[2] === '2');
    const std = m[2] === '0' || (m[1] === 'P' && m[2] === '2');
    const a = m[1] === 'P' ? 'an ' : 'a ';
    return own ? a + GROUP[m[1]] + ' code of the maker\'s own' : std ? 'a standard ' + GROUP[m[1]] + ' code' : a + GROUP[m[1]] + ' code';
};
// the words fetched from our pages (online.js), by unit: { "<addr hex>": { "<code>": [short, words] } }
let ONLINE = {};
const setOnline = (t) => { ONLINE = t && typeof t === 'object' ? t : {}; };
const unitKey = (addr) => (addr == null ? null : Number(addr).toString(16).toUpperCase().padStart(2, '0'));
const textOf = (code, demo, addr) => {
    const c = String(code).trim().replace(/^0x/i, '').toUpperCase(), u = ONLINE[unitKey(addr)];   // one way of writing (F236)
    return (demo && DEMO_FAULTS[c]) || (u && u[c]) || FAULTS[c] || GENERIC[c];
};
/** The unit's own words for the status bits, or null (T288). */
const unitStatus = (addr) => { const u = ONLINE[unitKey(addr)]; return (u && Array.isArray(u._status) && u._status) || null; };
/** The unit's freeze frame fields by identifier, or null (T288). */
const unitFrames = (addr) => { const u = ONLINE[unitKey(addr)]; return (u && u._frames && typeof u._frames === 'object' && u._frames) || null; };
/** Whether a fault has words (else the button to fetch them is offered). */
const known = (code, addr, demo) => !!textOf(code, demo, addr);
/** The plain words of a fault, or its code and unit. */
function faultText(code, unit, demo, addr) {
    const t = textOf(code, demo, addr);
    if (t) return t[1];
    const g = groupOf(String(code).trim().toUpperCase());
    return 'Fault ' + code + (unit ? ' in ' + unit : '') + (g ? ', ' + g : '') + ': look it up by code';
}
function faultShort(code, demo, addr) {
    const t = textOf(code, demo, addr);
    return t ? t[0] : 'Fault ' + code;
}

/** Info popup texts, by key (the art is in art.js, under the same key). */
const INFO = {
    driveCheck: { label: 'Drive check', title: 'What must agree, checked while you drive',
        text: 'An engine runs in step: every cylinder fires alike, the mixture, the camshafts, the fuel pressure and the boost follow what the engine unit asks, the battery is charged while the engine runs, the engine warms up and stays below too hot. While you drive with Health open it reads all of that every few seconds and compares it, only like with like (the same revs and load, a warm engine), against what your own car usually does.\n\nOne odd moment is not a finding: it has to come back at least three times. Then it says what, where and how often, and what it points at.',
        note: 'Reads only. An estimate from the car\'s own values, not a workshop diagnosis.' },
    driveFound: { label: 'Found', title: 'What came back again and again',
        text: 'Each finding names what is out of step, in what conditions and how often this drive, with how far it went. It points at the likely part: a plug or coil for a cylinder, the alternator for the charging, the thermostat for a slow warm-up.\n\nThe drives before stay listed, so you see whether something keeps coming back. A cylinder that always runs a little differently becomes your car\'s normal over a long drive and is not flagged again.\n\nAt the top, one line per unit Health reads from: whether it answers in time, and whether its values can be right at all (a mixture no running engine has, boost at idle, oil cold with the coolant hot, a value that stays exactly the same while the revs move). Before them, what the car sends by itself and does not agree with itself: the revs off what the gear gives at that speed, the forward g off the change of speed, a temperature that jumps, a signal that comes late. It says that two values disagree, not which one is wrong.',
        note: '' },
    misfire: { label: 'Misfires per cylinder', title: 'Misfires: a cylinder that did not fire',
        text: 'The engine unit counts every time a cylinder does not burn its fuel: a worn spark plug or coil, a leaking injector, a bad mix. The bars show the count per cylinder since it was last cleared, one bar for each of this engine\'s cylinders (on a V8 bank 1 and bank 2 side by side).\n\nOne cylinder far above the others points at that cylinder\'s plug, coil or injector.',
        note: 'Normal: 0 on every cylinder, a few after a cold start. What the page calls normal for an engine is our estimate.\n\nWithout this counter the standard one is read, for this drive only: up to 49 green, from 100 red (our estimate).' },
    misfireLog: { label: 'Misfires', title: 'Every misfire Health saw, drive after drive',
        text: 'The engine unit only counts misfires. While Health is open and the engine runs, it looks at the counters every few seconds and writes down each new one: the cylinder, the revs, the load, the gear and the coolant at that moment. Misfires counted while Health was closed are listed too, without the moment.\n\nA pattern says more than a number: always the same cylinder, always at high revs or high load, points at its spark plug or coil long before the engine light comes on.',
        note: 'A few after a cold start are normal. An estimate from the car\'s counters, not a workshop diagnosis.' },
    events: { label: 'Events', title: 'What happened to the engine, one after the other',
        text: 'While Health is open and the car drives, it reads the engine every few seconds and keeps every moment that went wrong: a misfire and its cylinder, knock control pulling the timing back, the mixture running lean or rich, the fuel rail falling short, the coolant running hot.\n\nTap one to see every value of that moment, what Health makes of it, and the 20 s before it: the revs, the load and, for knock or the mixture, those too. A misfire right after a knock, or always at full throttle in the same gear, tells more than a count.',
        note: 'Estimates from the car\'s own values, not a workshop diagnosis. The same thing again within a few seconds is one event.' },
    rough: { label: 'Rough running per cylinder', title: 'Rough running: how evenly each cylinder pulls',
        text: 'Every firing speeds the crankshaft up a little. The engine unit measures that kick for each cylinder; a cylinder that pulls less makes the crankshaft wobble. Bars above and below the line are pulling more or less than average.\n\nOn a diesel the engine unit uses the same measurement to even out its injectors.',
        note: 'Normal: all close to the line, within about 2.' },
    ignition: { label: 'Ignition angle per cylinder', title: 'When each cylinder\'s spark comes',
        text: 'Degrees before the piston reaches the top. More is more power; the knock control takes some back on a cylinder that knocks. On a V8 each engine unit reports its own bank.\n\nA diesel has no spark plugs and no ignition angle: this view is not shown on one.',
        note: 'Normal: all cylinders within a few degrees of each other.' },
    knock: { label: 'Knock control', title: 'Knock: fuel that burns too early',
        text: 'A knock sensor hears fuel that ignites by itself. The engine unit then pulls that cylinder\'s spark back a little. This is the average it pulls back now.\n\nPetrol engines only: a diesel ignites by compression and has no knock control.',
        note: 'Normal: 0 to 1 °. More often: poorer fuel or heat.' },
    vanos: { label: 'Camshafts (VANOS)', title: 'VANOS: the camshafts turned while running',
        text: 'BMW\'s VANOS turns the intake and exhaust camshafts against the crankshaft to open the valves earlier or later: more torque low down, more power high up, cleaner at idle.\n\nThe numbers are how far each camshaft is turned now, in degrees.',
        note: 'It moves all the time with revs and load.' },
    lambda: { label: 'Lambda', title: 'Lambda: the air to fuel mix',
        text: 'Lambda 1 is exactly the air needed to burn all the fuel: what the catalyst wants. Under 1 is rich (more fuel: full load, cooling the parts), over 1 is lean.\n\nA diesel always runs lean, well above 1.',
        note: 'Normal on a petrol: 0.98 to 1.02 when cruising.' },
    rail: { label: 'Fuel rail pressure', title: 'How hard the fuel is pushed into the cylinders',
        text: 'The high pressure pump fills the rail that feeds the injectors. A petrol direct injection runs up to about 350 bar, a diesel common rail up to about 2 500 bar: the scale follows this engine.\n\nToo low under load: the pump or its sensor.',
        note: 'It rises with load and revs.' },
    score: { label: 'Health score', title: 'One number for the whole car',
        text: 'The score starts at 100 and every check takes off what it found: an active fault a lot, a stored one a little, a weak battery, low oil, a service that is over, a tyre losing air, a Check Control message.\n\nA check the car does not report yet costs nothing and shows grey.',
        note: '80 or more is good, 60 to 79 look at it soon, under 60 now.' },
    faults: { label: 'Faults', title: 'What the control units stored',
        text: 'Every control unit keeps a fault memory. Health asks all of them at once, like a workshop tester, when the app opens.\n\nStored means it happened and was kept; active means it is failing right now. A stored fault alone is often old news.',
        note: 'Normal: none active. A few stored ones are common.' },
    battery12: { label: '12 V battery', title: 'How full the 12 V battery really is',
        text: 'Right after driving the alternator has pushed the battery above 14 V, so a reading then says little.\n\nLeft alone for a few hours it settles to its resting voltage, the honest measure of its charge: 12.7 V full, 12.4 V half, below 12.0 V flat.\n\nHealth reads it the first time you open the app after the car has slept.',
        note: 'Normal: 12.5 V or more at rest.' },
    oil: { label: 'Engine oil', title: 'The electronic dipstick',
        text: 'The engine measures its oil level itself with a sensor in the sump, while it runs and is warm. Health reads that level from the engine unit.\n\nThe level is shown above the minimum mark: one litre lies between minimum and maximum.',
        note: 'Normal: half way or more. Top up with the oil your car needs.' },
    service: { label: 'Service', title: 'What is due next',
        text: 'The car counts down to each service itself (BMW calls it Condition Based Service) from how you drive.\n\nThe card shows the item that comes first. The Service page has all of them, our stricter intervals and your own list of parts.',
        note: 'A service item over its date or distance costs 10 points.' },
    tyres: { label: 'Tyres', title: 'Four pressures, compared',
        text: 'The tyre pressure sensors send each wheel\'s pressure. Health compares the four with each other and, over the weeks, each with itself. Where the car also sends the pressure it asks for, each wheel is compared with that first.\n\nA wheel losing air over the weeks, one under the car\'s target, or one lower than the others shows here first.',
        note: 'Normal: all four within 0.1 bar of each other.' },
    cc: { label: 'Check Control', title: 'The car\'s own warnings',
        text: 'Check Control messages are the warnings the car shows in the cluster: low washer fluid, a door, a bulb, the engine.\n\nHealth counts the ones that are on now.',
        note: 'Normal: 0 messages.' },
    byUnit: { label: 'By unit', title: 'Which unit holds what',
        text: 'Every unit that answered the scan is listed with what it keeps: faults, permanent emission faults and info entries.\n\nTap a unit to see only its faults. Units with nothing show clear.',
        note: 'A unit that did not answer is not listed: ignition on, engine off.' },
    onCar: { label: 'On the car', title: 'Where the faults are',
        text: 'Every unit that answered the scan is a dot where it sits in the car: green with no faults, amber with a stored one, red with one active now. Units with faults carry their name and how many.\n\nTap a dot or a name to see that unit\'s faults. The places are rough, for a picture; a unit we have no place for is named under the car.',
        note: 'Nothing more is read for this picture: it is the last scan.' },
    memories: { label: 'Fault memories', title: 'Four kinds of entries',
        sections: [{ head: 'Fault memory', text: 'Real faults. These are what a workshop reads and clears.' },
            { head: 'Info memory', text: 'Notes the units keep for their makers, not faults. They need no action.' },
            { head: 'Permanent', text: 'Emission faults only the car can clear, after it checked the part again over a few drives. A clear does not remove them.' },
            { head: 'History', text: 'Every scan Health kept: when each fault came and went.' }],
        note: 'Clearing only empties the fault memory.' },
    readiness: { label: 'Readiness', title: 'Has the engine finished its emission self-tests?', art: 'ready',
        text: 'The engine unit tests its emission parts by itself: catalyst, oxygen sensors, fuel vapour system and more. Each test, a monitor, runs when its conditions come, then shows ready.\n\nClearing the engine unit, or disconnecting the 12 V battery, sets them back to not ready. Read only, while this page is shown.',
        note: 'An emissions test can fail until they are ready.' },
    timeline: { label: 'Timeline', title: 'When a fault came and went',
        text: 'Every scan is kept, so a fault that comes and goes still shows when and how often.\n\nRed: first seen. Amber: seen again. Green: gone by itself. Blue: cleared.',
        note: 'A fault that comes back after a clear has a cause that is still there.' },
    rest: { label: 'Resting voltage', title: 'How full the 12 V battery really is', art: 'rest',
        text: 'Right after driving the alternator has pushed the battery above 14 V, so a reading then says little.\n\nLeft alone for a few hours it settles to its resting voltage, the honest measure of its charge: 12.7 V full, 12.4 V half, below 12.0 V flat.\n\nHealth reads it after the car has slept, and warns when it starts to drop over the weeks.',
        note: '' },
    start: { label: 'Lowest at start', title: 'The dip when the engine cranks', art: 'start',
        text: 'The starter motor takes a few hundred amps for a moment, and the voltage dips. A strong battery stays above 10 V; a tired one dips deeper and recovers slower.\n\nHealth measures it when you start the engine with the app open.',
        note: 'Normal: above 9.6 V.' },
    charge: { label: 'Charge (car)', title: 'What the car thinks of its battery',
        text: 'The battery sensor on the minus pole counts what goes in and out and reports a charge in percent. It is the car\'s own estimate, sent all the time.\n\nThe car keeps it between about 70 and 90 % on purpose, to have room for braking energy.',
        note: 'Normal: 70 to 90 %.' },
    verdict: { label: 'Verdict', title: 'Healthy, charge it, or weak',
        text: 'The verdict comes from the resting voltage and how it moves over the nights.\n\nHealthy: above the warning level. Charge it: below it, a long drive or a charger helps. Weak: below 12.0 V, or dropping night after night.',
        note: 'Change the warning level in Settings.' },
    charging: { label: 'Charging', title: 'How the battery is charged', art: 'start',
        text: 'With the engine running the alternator charges the 12 V battery. The car does not keep it at full: it charges hardest while you slow down (braking energy) and lets the alternator rest when the battery is near the charge it keeps, so the voltage moves between about 12.8 and 14.8 V.\n\nCharging: 13.6 V and up. Holding: 12.8 to 13.6 V, normal. Not charging: below 12.8 V for long. Too high: above 15.2 V, the regulator.\n\nRead from the engine unit every 2 s while this page is shown.',
        note: 'Normal while driving: 12.8 to 14.8 V.' },
    chgcurrent: { label: 'Battery current', title: 'What goes in and out of the battery', art: 'start',
        text: 'The battery sensor on the minus pole measures the current: into the battery while it charges, out of it while it supplies the car.\n\nWhich way the sensor counts is learned from the moments the voltage is above 14 V, when the battery can only be charging; until then the current shows without a direction.',
        note: 'Engine off and the car awake: 10 to 30 A out is normal.' },
    chgalt: { label: 'Alternator', title: 'What the alternator gives', art: 'start',
        text: 'The current the alternator puts out, as the engine unit reports it: for the battery and everything that runs (lights, fans, heating, the screens).\n\nIt rises when you lift off and brake, and drops when you accelerate hard.',
        note: '' },
    chgtable: { label: 'Standing and driving', title: 'Your averages per mode', art: 'start',
        text: 'The average voltage and battery current while standing with the engine running and while driving, per driving mode, from every time this page was open.\n\nStanding the alternator turns slower and the car uses more (fans, heating), so it charges less: long idling drains the battery.',
        note: 'Kept per car, the newer drives weigh more.' },
    chgtips: { label: 'What it says', title: 'Tips and problems', art: 'start',
        text: 'The problems come first: a voltage too high (the regulator), not charged for most of a drive (alternator, belt or the battery sensor), little charge at idle, a hot or cold battery. Then what is normal, so a moving voltage does not worry you.',
        note: '' },
    huCpu: { label: 'Processor', title: 'How busy the head unit is', art: 'headunit',
        text: 'How much of the head unit\'s processor is used now, all its cores together: the car\'s own screens, navigation, sound, phone and every app.\n\nCalm: below 60 %. Busy: 60 to 85 %. Overloaded: above 85 %, pages and touches answer late.\n\nLoad is how many tasks want the processor at once, over the last 1, 5 and 15 minutes. Above the number of cores, some of them wait.\n\nThe short bars are each core on its own, the line under them the whole processor over the last 3 minutes. Under it: the hottest of the head unit\'s temperature sensors (above 85 °C a processor may slow itself down to cool) and the clock of its graphics processor, where the head unit tells them.',
        note: 'Read every 10 s while this page is shown. The line starts again each time you open the page.' },
    huMemory: { label: 'Free memory', title: 'Memory the head unit can still give', art: 'headunit',
        text: 'The memory the head unit can still give to apps. What it only keeps to be faster counts as free, because it lets it go when an app needs it.\n\nBelow 600 MB it is getting low. Below 300 MB the head unit may close apps on its own, and this value also shows on the Overview.\n\nSwap is memory the head unit moved out to its storage to make room, where it has any: a lot of it in use makes it slow.',
        note: '' },
    huOurs: { label: 'Paget96 apps', title: 'What our apps take', art: 'headunit',
        text: 'The memory of all Paget96 Garage apps that run now, with our renderer, which draws their pages.\n\nMemory that several programs share is counted for each of them, so the real sum is a little smaller.', note: '' },
    huUp: { label: 'Running for', title: 'Since the head unit started', art: 'headunit',
        text: 'The hours since the head unit last started. It mostly sleeps when you leave the car, so this can be days.', note: '' },
    huApps: { label: 'Apps by memory', title: 'Who uses the memory', art: 'headunit',
        text: 'The programs on the head unit that use the most memory, the largest first. Paget96 apps are in bold with an orange bar, the others in blue under the name the car\'s system gives them, with the user they run as in brackets.\n\nMB is the memory a program has for itself, where the head unit tells it: libraries that several programs share are left out, so the sizes are not counted twice. CPU the share of the whole processor since the last reading. An amber share is 15 % or more.',
        note: 'Health only shows this, it closes nothing.' },
    zf: { label: 'Gearbox', title: 'The ZF 8HP automatic', art: 'fluids',
        text: 'Read from the gearbox unit every 2 s while this page is shown: the oil temperature, its two electronics temperatures, the gear and the lever, the input and output shaft speeds and the converter clutch.\n\nShown only when the gearbox unit names a ZF 8HP variant Health knows (GSZFBCE, or the 330e\'s hybrid one). Read only: Health asks, it never resets or adapts anything.',
        note: 'Normal oil: about 70 to 100 C. Over 120 C is hot, over 130 C too hot.' },
    zfFill: { label: 'Clutch fill', title: 'What each clutch pack has learned', art: 'fluids',
        text: 'The gearbox learns, for each of its five clutch packs A to E, how much pressure and how long a fast fill it needs for a smooth shift. The numbers are its corrections, read every 30 s; times learned is how often it has adjusted them.\n\nOne pack far from the others, or corrections that keep growing, is worth a look by a gearbox specialist.',
        note: 'Nothing here is changed by Health.' },
    zfSays: { label: 'What it says', title: 'The gearbox in words', art: 'fluids',
        text: 'The bars are the time the gearbox oil spent in each of the unit\'s 23 temperature bands over its whole life, amber over 125 C. Under them the reading in words, the problems first, and when the unit checks the oil level.', note: '' },
    comfort: { label: 'This car', title: 'Read only, on a tap', art: 'cc',
        text: 'The list shows every unit and value Health will ask before it asks anything. Tap Read: it reads them all once, then the seat and wheel heating every 5 s while this page is shown.\n\nA unit the car does not have simply does not answer. The layouts come from public descriptions of G-series units and are not yet confirmed on every car.',
        note: 'Reads only: Health never switches the heating or starts the engine.' },
    comfortHeat: { label: 'Seat and wheel heating', title: 'As the units see it', art: 'warm',
        text: 'Each seat module says its heating level (off or 1 to 3), the cushion and backrest temperatures and how much power each gets. The climate unit\'s own level is used where a seat module does not answer, with the seat ventilation.\n\nThe steering wheel\'s record is shown raw: its layout is not known to us yet. A value that keeps changing between reads is marked.',
        note: '' },
    comfortDpf: { label: 'DPF', title: 'The last five regenerations', art: 'oil',
        text: 'A diesel\'s engine unit keeps the odometer at each of its last five finished particulate filter regenerations. The distance between them shows how often it cleans itself: much shorter gaps than before can mean short trips or a problem worth a look.\n\nA petrol engine unit keeps no such record.',
        note: 'Health starts no regeneration.' },
    comfortRes: { label: 'Remote start', title: 'Does the car show remote start?', art: 'cc',
        text: 'From the climate unit\'s remote start request, the engine unit\'s remote start history and the stored faults that bear on it. ADVERTISED: the car keeps a remote start request, a real start is not proven. NOT ENABLED: a stored fault says it is off. NOT SUPPORTED: the climate unit does not know the request. NOT CHECKED: no answer yet. COMMUNICATION ERROR: the units did not answer.',
        note: 'Health never starts the engine and clears no remote start history.' },
    rules: { label: 'Rules', title: 'Watch the car in the background', art: 'warm',
        text: 'Up to eight rules watch the car while Health runs, also when navigation, music or any other screen is in front: a value above or below your level, at once or held for 2, 5 or 10 s.\n\nTap the box to switch a rule on or off, its name for another value, above or below to turn it round, the arrows for the level and the time to change how long it must hold. A rule fires once, then again only after the value came back and a minute passed.',
        note: 'Only what the car sends anyway: nothing is asked of a control unit for the rules.' },
    rulesFired: { label: 'Fired', title: 'What fired', art: 'warm',
        text: 'Every firing with its time, the rule and the value that set it off, the newest first. Apps cannot show a message over another screen, so the firings wait here; the ones you have not seen yet are amber.',
        note: 'Kept on the head unit, never sent.' },
    diag: { label: 'Diagnose', title: 'What left its usual line', art: 'warm',
        text: 'Health learns how this car usually behaves in each condition: the forward g for the torque in each gear, the engine speed for the road speed in each gear, the boost for the torque at each 1000 rpm, the oil for the coolant temperature, and the sideways g for the steering at each speed. The first drives only learn.\n\nA value well away from its usual line for longer than 0.4 s is kept with the 25 s before it and the 5 s after it. Freeze keeps the last 30 s when you noticed something yourself. Save as healthy marks how the car behaves now, and the Found card says when a check slowly moves away from it. Start test records the boost against the engine speed while the engine oil stays within 5 °C (it says so when it did not); Stop test keeps it, and the last two are compared.',
        note: 'Only what the car sends anyway: nothing is asked of a control unit. An estimate from the car\'s own signals, not a diagnosis.' },
    diagFound: { label: 'Found', title: 'What went off, and what moved first', art: 'warm',
        text: 'Each moment a check left its usual line, the newest first: the condition, how far off it was in its usual spreads, and what moved first, a check off its line or a value that jumped, with the time before the moment. The same check in the same condition a third time is marked REPEATS.\n\nThe lines on top say it in plain words, the most important first.',
        note: 'Kept on the head unit, the newest 20, never sent.' },
    hunter: { label: 'Signal Hunter', title: 'What a switch changes', art: 'cc',
        text: 'Tap Start and keep still for 10 s: what changes by itself then is noise and left out. Then do one thing in the car, for example switch a light, and tap Mark. The list shows every field of the broadcasts Health always watches that changed from 25 s before the mark to 15 s after it, the nearest first.\n\nOnly the car\'s broadcasts Health already receives: nothing is asked.',
        note: 'A developer page: Settings, Developer page. Listening only.' },
    finder: { label: 'Body controller', title: 'Find what switches it', art: 'cc',
        text: 'While Signal Hunter runs, the two light buses\' modules of the body controller are read every 4 s. Learn asks the body controller and the seat modules for every identifier in two ranges, eight at a time, and keeps those that answer; it takes a while and goes on where it stopped.\n\nTake two snapshots with the thing ON and two with it OFF: the identifiers the same within each group and different between them are listed.',
        note: 'Reads only (service 22). The wheel heating\'s write identifier is never asked.' },
    selfcheck: { label: 'Self check', title: 'Twelve checks for support', art: 'headunit',
        text: 'Tap Check and Health looks at the internet uplink, the name lookup and a secure connection to our own pages, the clock, the car\'s diagnostic link, the control units of the last scan, the car\'s signals, Health\'s saved data and its folder, the storage wear, the free memory and the screen.\n\nEach row says OK, CHECK, FAILED or NOT CHECKED with why. A photo of this page tells us what we would otherwise need SSH for.',
        note: 'Shown on screen only, never sent. The internet checks ask only our own pages, nothing about the car.' },
    huSays: { label: 'What it says', title: 'The reading in words', art: 'headunit',
        text: 'The problems come first: little free memory, an overloaded processor, one of our apps that uses more than twice its usual memory or grew by 30 MB or more while the page was open, a hot processor, an app that keeps the processor busy.\n\nThe usual size of an app is the middle of its last ten starts, learned while this page is open, from the third start on.', note: '' },
    nights: { label: 'Last 14 nights', title: 'One reading a night', art: 'rest',
        text: 'Each point is the resting voltage of one night. A line that steps down over the weeks means the battery holds less: an old battery, or something that keeps the car awake.\n\nThe amber line is your warning level.',
        note: 'Normal: a flat line above the amber one.' },
    cbs: { label: 'The car recommends', title: 'The car\'s own service list', art: 'cbs',
        text: 'The car counts each item down by distance or date from how it is driven. This is what the car itself shows under Service requirements.\n\nAfter a service the workshop resets the item. Health can reset oil, brakes, brake fluid and the vehicle check too, with the engine off.',
        note: 'Reset only after the work was done.' },
    ours: { label: 'Our intervals', title: 'Stricter, for harder driving',
        text: 'The car\'s intervals assume gentle driving. Short trips, track days and hot summers wear oil and filters faster, so we suggest shorter ones.\n\nOil and spark plugs count from what the engine unit reports. The others count the km Health saw since you marked them done: tap a row when the work is done.',
        note: 'Change every interval in Settings.' },
    parts: { label: 'Next service', title: 'Your list for the workshop',
        text: 'Pick what you want changed at the next service. The list shows here and in the report you share, so nothing is forgotten.\n\nTap a part to tick it off or on; Add a part opens the lists.\n\nModifications keeps what you fitted or removed, with the date and the km: the car\'s odometer when Health could read it, else the km it counted. What is fitted goes into the report too.',
        note: '' },
    pressure: { label: 'Pressure now', title: 'Cold pressures tell the truth', art: 'tyre',
        text: 'Air expands as a tyre warms up: after a drive every tyre reads 0.2 to 0.3 bar more. Compare cold pressures, before driving.\n\nThe colours compare each wheel with the other three, and with the pressure the car itself asks for where it sends one: a wheel under that target by 0.1 bar or more (your warning step) says by how much. Over the target says nothing, a warm tyre reads higher.\n\nUnder each pressure is that tyre\'s temperature, from the same sensor, where the car sends it: a warm tyre reads higher, so a pressure is only fair beside its temperature.',
        note: 'Fill to the value on the driver\'s door pillar.' },
    trend: { label: 'Last 4 weeks', title: 'A slow leak shows in weeks', art: 'tyre',
        text: 'Every tyre loses a little air, about 0.1 bar a month, all four alike. One that drops faster than the others has a slow leak: a nail, a valve, a bent rim.\n\nHealth keeps one cold reading a day and draws the lowest tyre against the others.',
        note: '' },
    levels: { label: 'Levels', title: 'What the car measures, and what it only warns about',
        text: 'The engine oil level is measured by a sensor. Coolant and washer fluid have only a switch: the car warns when they are low and is quiet otherwise.\n\nBrake fluid is changed by time; its due date comes from the service list.',
        note: '' },
    warmup: { label: 'Warm-up', title: 'Oil warms slower than coolant', art: 'warm',
        text: 'The coolant warms first: the thermostat keeps it in the engine. The oil takes two or three times as long, and it is the oil that protects the engine.\n\nDrive gently until the oil is above 80 °C.',
        note: 'Normal: oil 90 to 110 °C once warm.' },
    mdiff: { label: 'Rear M differential', title: 'How hard the rear clutch holds',
        text: 'The M cars\' rear differential locks the two rear wheels together with a clutch, as much as the car asks for. Health reads it from the differential\'s own unit, only while this page is shown, and writes nothing.\n\nLock now is how hard the clutch holds, asks is what the car wants. Rear wheels apart is how much faster one rear wheel turns than the other.\n\nIt is said in Nm: how much the clutch can hold at most is not published, so there is no percent.',
        note: 'Read on two kinds of this unit only; others are left alone.' },
    hist: { label: 'Health score', title: 'The score over the weeks',
        text: 'Health keeps the score once a day and draws the weekly mean. A slow fall shows wear building up; a jump up shows a service or a fix.',
        note: '' },
    changes: { label: 'What changed', title: 'The events behind the line',
        text: 'Every change Health noticed: a fault stored or gone, a tyre starting to lose air, a service done, the battery dropping.\n\nSet a baseline when the car is as you want it: the score, every unit\'s faults, which units answer, the resting voltage and the car\'s service items. Later the line under the list counts what differs from it, and a tap lists only those.',
        note: '' },
    qr: { label: 'Share', title: 'A report any phone reads', art: 'qr',
        text: 'The QR code holds the report as plain text. Any phone camera shows it, no app needed: show it to your mechanic or send it to yourself.\n\nNothing leaves the car by itself.',
        note: '' },
};

/** How to use: topics in order (the art key draws the middle). */
const TOPICS = [
    { title: 'Drive check', art: 'driveCheck',
        text: 'While you drive with Health open it compares what must agree: the cylinders with each other, the mixture, camshafts, fuel pressure and boost with their targets, the charging, the cooling, the gearbox and the tyres.\n\nA finding only after it comes back three times, in plain words, with where and how often.',
        note: 'Reads only. It learns your own car\'s normal.' },
    { title: 'Events', art: 'misfire',
        text: 'Events keeps what happened to the engine while you drove, newest first: misfires, knock, a lean or rich mixture, a low fuel rail, a hot engine.\n\nTap one: every value of that moment, what it means, and the 20 s that led to it. Under the list, what the misfires of the last 90 days have in common.',
        note: 'Reads only, while Health is open.' },
    { title: 'Read the score', art: 'score',
        text: 'The score sums up six checks, 100 is a car with nothing to look at. Green is fine, amber means look at it soon, red now.\n\nTap any card for what it checks and why. A stored fault lowers the score a little, an active one a lot.\n\nHealth reads the car only while this app is open.',
        note: '' },
    { title: 'Faults: stored or active', art: 'faults',
        text: 'Health reads every unit\'s fault memory when you open it. Stored faults happened; active ones are failing now.\n\nSave report first, then Clear faults empties the fault memory of the units you tick, with the engine off. What comes back at once is still there.',
        note: 'Clear only with the engine off and the ignition on.' },
    { title: 'Readiness after a clear', art: 'ready',
        text: 'The engine unit is never ticked for you in Clear faults: clearing it also sets the emission readiness monitors back to not ready and erases its freeze frames, and an emissions test can fail until a drive cycle has finished them.\n\nFaults, Readiness shows each monitor; History notes when they are ready again.',
        note: '' },
    { title: 'The 12 V battery', art: 'rest',
        text: 'Open Health before you start the engine after the car has slept: that reading is the resting voltage, the honest measure of the battery.\n\nOne a night makes the 14 night chart.',
        note: '' },
    { title: 'Own service items', art: 'cbs',
        text: 'Service shows the car\'s list, our stricter intervals and your own parts for the next service.\n\nTap a car item to reset it after the work was done, with the engine off.',
        note: 'Reset only after the work was done.' },
    { title: 'Share with your mechanic', art: 'qr',
        text: 'Share shows a QR code with the whole report as plain text. Any phone camera reads it.',
        note: '' },
    { title: 'The engine, per cylinder', art: 'cylinders',
        text: 'Engine shows one value at a time, chosen at the top: misfires, rough running and, on a petrol, the ignition angle. A bar for each of the car\'s cylinders, as many as its engine unit lists (a V8 bank by bank), the normal band shaded; the odd one is amber or red, and the line above names it. Beside it the knock control, the camshafts, lambda and the fuel rail.\n\nA diesel shows rough running and the rail with its own scale; glow plugs, DPF and AdBlue are in Service and in Exhaust. An electric car has no Engine page.',
        note: 'Read only while the Engine page is shown.' },
    { title: 'What the car must report', art: 'faults',
        text: 'Health reads the fault memories, the battery and the oil level over the head unit\'s diagnostic link, only while its screen is shown. Tyres, charge, temperatures, Check Control and the service list come from the car\'s own broadcasts.\n\nA car that does not send something shows it as --.',
        note: '' },
];

module.exports = { FAULTS, DEMO_FAULTS, GENERIC, setOnline, unitStatus, unitFrames, known, faultText, faultShort, INFO, TOPICS };
