// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
'use strict';
/**
 * Datalog texts: the info popup of every card (what it is, where it comes from, why it matters, normal values)
 * and the How to use topics. Plain words; no em or en dash.
 */
const A = require('./art');
const M = require('./maths');
const D = require('./driftpage');
const HW = require('./howart');
const LP = require('./lapspage');
const W = M.W;
const FM = require('./fuelmix');

const THERMO = (kind, unit) => A.thermoArt(M.ZONES[kind], unit || '°C', M.ZONES[kind].cold != null ? ['warming', 'ready', 'warm', 'too hot'] : ['', 'cool', 'warm', 'too hot']);

const INFO = {
    engineUnit: {
        label: 'Engine', title: 'What the engine unit answers, value by value', draw: A.logArt,
        text: 'Every value Datalog asks the engine unit for, with its identifier, the value it makes and the bytes that ' +
            'came back, so a number that looks wrong can be checked against the raw answer.\n\n' +
            'A value without bytes says why: still reading, no answer in time, busy, refused (with the unit\'s code), ' +
            'left out of the answer, out of range or a no value code, or not on this car (asked on its own three times ' +
            'while the unit answered other reads). OBD 0B and the like: the value came from the standard OBD read instead.\n\n' +
            'The chip says the link: LIVE while the unit answers, NO ANSWER when it went quiet, WAITING before the first ' +
            'read, NO LINK when the read only link to the unit could not be opened (or took over 10 s), DEMO in the demo (nothing is read then).',
        note: 'Read only. Kept on screen only: nothing of it is saved or sent.',
    },
    capture: {
        label: 'Capture', title: 'Every value the car sent in 30 seconds', draw: A.logArt,
        text: 'Capture lists every value the car sent to Datalog in 30 seconds, raw as it came: the first value, the least ' +
            'and the most, and how many times it came. A value the car names (an enum) is listed by its name.\n\n' +
            'It runs only while the car stands still, and stops when the car moves. It asks the car for nothing new: it ' +
            'lists what Datalog already receives. A value that came 0 times was there at the start and did not change.',
        note: 'Kept on screen only: nothing of it is saved or sent. Not in the demo.',
    },
    clips: {
        label: 'Clips', title: 'The last minute, saved when it mattered', draw: A.logArt,
        text: 'With Clip recording on (Settings), Datalog keeps the last minute of driving in memory: speed, revs, the g ' +
            'forces, boost, torque, pedal, gear and the temperatures, ten times a second.\n\n' +
            'A hard brake (0.8 g or more) or a large g (1 g or more) saves that minute, with 5 seconds after it, as a clip.',
        note: 'Off by default; nothing is kept while it is off. The newest ' + 10 + ' clips stay on the head unit.',
    },
    replay: {
        label: 'Replay', title: 'Play a clip back', draw: A.runArt,
        text: 'Play runs through the clip in real time: the numbers show what the car reported at that moment, and the ' +
            'marker on the bar shows where in the minute you are.\n\nThe chart shows the speed and the g forces over the whole clip.',
        note: 'The values are the car\'s own, as they were recorded; a value the car did not send shows as --.',
    },
    boost: {
        label: 'Boost', title: 'How much the turbo pushes in', draw: A.boostArt,
        text: 'The engine reads the absolute pressure in the intake manifold. Boost is that pressure minus the air outside.\n\n' +
            'At idle the throttle chokes the air, so boost is below zero (vacuum). At full throttle the turbo packs the air in. ' +
            'Up a mountain the outside air is thinner, so boost reads higher for the same air inside.',
        note: 'Normal: about -0.5 bar at idle, 1.2 to 1.6 bar at full throttle on a tuned four cylinder; your target is marked on the ring.',
    },
    manifold: {
        label: 'Manifold pressure', title: 'What the engine actually gets', draw: A.boostArt,
        text: 'The absolute pressure in the intake manifold, after the throttle, from the engine unit\'s own sensor.\n\n' +
            'This is the air the cylinders breathe. Boost is this minus the outside pressure.',
        note: 'Normal: 0.3 to 0.5 bar at idle, 2.2 to 2.6 bar absolute at full throttle.',
    },
    ambient: {
        label: 'Ambient pressure', title: 'The air pressure outside', draw: A.pressureArt,
        text: 'The engine unit measures the outside air pressure (it needs it to meter the fuel). Datalog reads it from there.\n\n' +
            'Weather moves it by a few hPa; height moves it a lot: about 12 hPa less every 100 m up. Lower pressure means ' +
            'less oxygen in every breath, so less power.',
        note: 'Normal: 1013 hPa at sea level on an average day, about 900 hPa at 1000 m.',
    },
    outside: {
        label: 'Outside air', title: 'The temperature in the mirror', draw: A.airPath('outside'),
        text: 'The car\'s outside temperature sensor, in the mirror (the one the dashboard shows).\n\n' +
            'It is the reference: the engine\'s own sensors read warmer because of the engine bay and the turbo. ' +
            'In a slow queue or after a stop it reads the road and the body, so it can be too high.',
        note: 'Shown for comparison; the weather correction uses the intake air after the filter.',
    },
    intake: {
        label: 'Intake air', title: 'The air after the filter', draw: A.airPath('intake'),
        text: 'Measured by the engine unit just after the air filter, before the turbo. This is the air the engine ' +
            'really takes in, so the weather correction uses it.\n\n' +
            'It reads a few degrees over the outside air: the engine bay warms the intake. Standing still it climbs, ' +
            'driving it falls back.',
        note: 'Normal: 0 to 8 °C over the outside air while driving.',
    },
    charge: {
        label: 'Charge air', title: 'The air that goes into the engine', draw: A.airPath('charge'),
        text: 'Measured in the intake tract after the intercooler, just before the throttle. The turbo heats the air when ' +
            'it compresses it; the intercooler cools it down again.\n\n' +
            'Cooler air holds more oxygen, so the engine makes more power. When it climbs run after run, the intercooler is ' +
            'heat soaked: wait a minute before the next run.',
        note: 'Normal: 10 to 25 °C above the outside air under load.',
    },
    heatSoak: {
        label: 'Heat soak', title: 'Heat soak: the intercooler is full of heat', draw: A.heatSoakArt,
        text: 'The turbo heats the air it squeezes and the intercooler cools it again. Run after run, or after standing with a hot ' +
            'engine, the intercooler soaks up heat and cannot take it out. The air stays hot, hot air is thinner, the engine makes ' +
            'less power: the run is slower.\n\nMarked when the charge air is 15 °C or more over the intake air at the start.',
        note: 'What helps: a few minutes of gentle driving between runs, or the bonnet open with the engine off. Not a fault.',
    },
    airChart: {
        label: 'Air temperatures', title: 'Three air temperatures, one path', draw: A.airPath('all'),
        text: 'Outside (mirror), after the filter (intake) and before the throttle (charge air), over the last run.\n\n' +
            'The gap between outside and intake is engine bay heat. The gap between intake and charge air is what the ' +
            'turbo adds and the intercooler did not take away: a wide gap that grows from run to run is heat soak.',
        note: 'Normal: intake a few degrees over outside, charge air 10 to 25 °C over it under load.',
    },
    correction: {
        label: 'Correction', title: 'Times as if the air were standard', draw: A.correctionArt,
        text: 'Cold, dense air gives more power, warm, thin air less. SAE J1349 corrects for it: 25 °C and 99 kPa of dry air count as standard.\n\n' +
            'Datalog uses the intake air and the outside pressure at the launch. A factor over 1: your air was thinner, so the ' +
            'corrected time is a little faster. The car reports no humidity, so the air counts as dry.',
        note: 'The raw time is always shown next to the corrected one. Density altitude: the height with the same air density.',
    },
    run: {
        label: 'Run', title: 'A run from a standstill', draw: A.runArt,
        text: 'Stop the car. After a second Datalog shows READY. Go full throttle: the timer starts the moment the car moves, ' +
            'so your reaction (throttle to moving) is shown on its own and not counted.\n\n' +
            'At the run length (Settings) the run is saved with the air, boost and temperatures of that run. Lifting off ' +
            'early ends it too.',
        note: 'Only on closed roads or a strip. Never in traffic.',
    },
    runSplits: {
        label: 'Splits', title: 'Splits from the trace', draw: A.splitsArt,
        text: 'A saved run keeps every speed the car sent during it (the newest 20 runs; older ones keep the speed every ' +
            '0.2 s). From it the Log reads the time from the launch to every ' +
            '10 mph or 10 km/h the run reached, and the longer windows the timer does not take: 60 to 130 mph, or 100 to ' +
            '200 and 200 to 300 km/h, each only when the run got there.\n\n' +
            'Each time is worked out between the two speeds round it, so it is a little less exact than the times the run ' +
            'took as it went.',
        note: 'Only on closed roads or a strip. Never in traffic.',
    },
    lastRun: {
        label: 'Last run', title: 'Times and splits', draw: A.splitsArt,
        text: 'The time over the run length, the moments on the way, the trap speed (the mean speed over the last 20 m, 66 ft, ' +
            'to the line, as a drag strip times it) and your reaction. In the Log, thin lines on the speed mark the gear changes.\n\n' +
            'Times come from the car\'s own speed, worked out between samples. Timing says how exact: plus or minus a quarter of ' +
            'the gap between speed samples at the launch and at the line. When the car\'s first speed is higher than it could ' +
            'reach in that gap, its speed signal starts late and the time may read up to 0.16 s short. A run whose speed ' +
            'stops coming for 3 s ends there.',
        note: 'Green line: the time in standard air (SAE J1349). Road: the slope the acceleration sensor felt, with the ' +
            'time on a flat road. Wheelspin: an estimate, the wheels\' speed against that acceleration.',
    },
    startLights: {
        label: 'Start lights', title: 'How fast do you leave?', draw: D.lightsArt,
        text: 'With the car READY tap Start lights. Five red lights come on one after another and stay on for a time that is ' +
            'different every time, then all turn green.\n\nThe response is the time from green until the car moves, split into you ' +
            '(green to the accelerator) and the car (accelerator to moving). Moving one foot (30 cm) or 5 km/h before green is too ' +
            'early; a creep less than that, back to a stop, is not, and after a creep the time is to the first foot, as on a strip.\n\nSettings, Start ' +
            'lights, also has a drag strip tree: Sportsman, three ambers 0.5 s apart and green 0.5 s after the last; Pro, all ' +
            'three at once and green 0.4 s later.',
        note: 'It does not count into the run\'s time. Only on a closed road or a strip.',
    },
    lapTrack: {
        label: 'Track', title: 'Any track, learned on your first lap', draw: LP.trackArt,
        text: 'Start a session and drive: once you are back where you were, the lap is closed and the start line is there. ' +
            'Start line here puts it where the car is instead.\n\nThe large dot is you, the small one your best lap at the same ' +
            'moment. Green: you gained time there, amber: you lost it.',
        note: 'The position stays in your car: never in a log or a report.',
    },
    lapNow: {
        label: 'Lap', title: 'This lap against your best', draw: LP.trackArt,
        text: 'The time since you crossed the line, and how far ahead (green) or behind (amber) you are at this very place of ' +
            'your best lap.\n\nThe bar shows the same: to the right ahead, to the left behind, a second at each end.',
        note: 'Closed track only. Look at it on the straight.',
    },
    lapBest: {
        label: 'Laps', title: 'Best and last lap', draw: LP.trackArt,
        text: 'The fastest whole lap of this session, and the last one with its gap to it.\n\nA lap counts from the line to the ' +
            'line on the track. One through the pits, or with the position gone for 5 seconds, does not.',
        note: 'Good to a few hundredths of a second: the car sends its position about three times a second.',
    },
    lapCould: {
        label: 'Could be', title: 'Your best sectors in one lap', draw: LP.trackArt,
        text: 'The track is cut into three sectors of the same length. Your fastest time in each, added together, is the lap you ' +
            'have already driven, only not in one go.',
        note: 'From two laps on.',
    },
    lapSpeed: {
        label: 'Speed', title: 'Where your best lap was fast', draw: LP.trackArt,
        text: 'Your best lap round the track: green where you were fast, red where you were slow, with the lowest and the highest ' +
            'speed below.',
        note: 'The speed is the car\'s own.',
    },
    lapList: {
        label: 'Session', title: 'Every lap and its sectors', draw: LP.trackArt,
        text: 'Each lap with its three sectors and its gap to the best. Green marks the best lap and the best time in each ' +
            'sector.\n\nNew session clears the laps and keeps the track, or learns a new one.',
        note: 'The last 60 laps are kept until you start a new session.',
    },
    slip: {
        label: 'Angle', title: 'How far the car is sideways', draw: HW.driftArt,
        text: 'The angle between where the nose points and where the car really goes. On the ground the arrow shows the way it ' +
            'goes, the coloured fan the angle to the nose. From 10° the car slides.\n\nWorked out from the speed, the yaw rate, the ' +
            'sideways g and the steering wheel. The white marks are the angle of your best slide.',
        note: 'An estimate, a few degrees off. The wheelbase is a mid size BMW\'s; the steering ratio too, until gentle corners both ways have taught this car\'s.',
    },
    slipTyres: {
        label: 'Tyres', title: 'Which end slides', draw: D.slipArt,
        text: 'Each number is the angle between where the tyres point and where they go. A gripping tyre has a few degrees, ' +
            'a sliding one 10 and more. More at the rear: the tail is out. More at the front: the car pushes straight on.\n\n' +
            'Counter-steer is how far the front wheels are turned against the slide.',
        note: 'Estimates, for comparing your own slides.',
    },
    slides: {
        label: 'Slides', title: 'Every slide and its points', draw: HW.driftArt,
        text: 'A slide counts from 10° at 20 km/h and goes on over a straight moment of 1.5 s. Points grow with the angle and the ' +
            'speed. Every 60 m and every second change of side raise the multiplier, up to x5. A spin gets none.\n\n' +
            'Data gap: the turn rate stopped coming for a moment in the slide or just before it. Few samples: it came less than 8 ' +
            'times a second, and less often than your car usually sends it. Such a slide keeps its points but is never the best.\n\nThe last 40 ' +
            'slides are kept. Play shows the last 8 and the best 4 again, from any side.',
        note: 'Only on a closed course, never on the road.',
    },
    runsToday: {
        label: 'Runs today', title: 'Every run of this session', draw: A.logArt,
        text: 'Each run with its raw time, the time corrected to standard air, the trap speed and the air at the launch ' +
            '(after the filter / before the throttle).\n\n' +
            'Best marks the fastest corrected run. Heat soak marks a run that started with the charge air 15 °C or more over the intake air. ' +
            'Downhill marks a run on a road that falls more than the limit in Settings: it is never the best.',
        note: 'Older sessions are on the Log page.',
    },
    targetPeak: {
        label: 'Target and peak', title: 'Did the turbo reach its target?', draw: A.boostArt,
        text: 'The target is your boost target from Settings (or the engine unit\'s own target, when it reports one). ' +
            'The peak is the most boost of the last run, and how long after the launch it reached the target.\n\n' +
            'A peak well under target on a warm day, or a slow climb, is the engine protecting itself (charge air too hot, ' +
            'knock) or a boost leak.',
        note: 'Normal: the target within 2 to 3 s of a full throttle launch.',
    },
    wastegate: {
        label: 'Wastegate', title: 'The door that holds the boost', draw: A.wastegateArt,
        text: 'A flap in the exhaust beside the turbine. Shut, all the gas spins the turbine and the boost climbs. Open, ' +
            'part of the gas goes past it, so the turbo cannot push harder. The engine unit moves it to hold the boost target ' +
            'and opens it fully at idle.\n\n' +
            'Stuck or slow shut: the boost shoots past the target. Stuck or slow open: the boost never reaches it, or late.',
        note: 'Normal: open at idle, shut while the boost builds, part open (about 20 to 60 %) at the target.',
    },
    pressureWgChart: {
        label: 'Pressure', title: 'Pressures and the wastegate', draw: A.wastegateArt,
        text: 'Manifold, outside and boost against the left axis; the wastegate position, 0 (shut) to 100 % (open), ' +
            'against the right one.\n\n' +
            'Its line drops as you go full throttle, stays down while the boost climbs and rises as the boost reaches the target.',
        note: 'boost = manifold minus outside.',
    },
    pressureChart: {
        label: 'Pressure', title: 'Pressures over the last run', draw: A.boostArt,
        text: 'Manifold pressure (absolute), the outside pressure and the boost (the gap between them), second by second over the last run.',
        note: 'boost = manifold minus outside.',
    },
    xdriveTrain: {
        label: 'xDrive', title: 'The drivetrain', draw: A.xdriveArt,
        text: 'The car from above: the engine and gearbox drive the rear axle all the time, and the transfer case in the middle ' +
            'sends part of the torque forward to the front axle while xDrive is normal. Beside each wheel its speed, from the ' +
            'car\'s wheel sensors. Where the car sends its own torque split and marks it valid, the share of the torque ' +
            'at each axle shows on the axle, in %. A car that does not send it is asked its transfer case instead: the torque ' +
            'it sends to the front axle shows in Nm or "clutch open" with all to the rear; with a known gear and the ' +
            'engine\'s torque, the rear share under it as an estimate (the 8-speed automatic\'s ratios; never on a hybrid). ' +
            'A car giving neither shows no numbers. Only a car whose transfer case answers has this page.',
        note: 'The % on the axles is the car\'s own figure. The estimate under the Nm is worked out by the app from the 8-speed automatic\'s ratios. Neither has been checked on a car yet.',
    },
    steerWheel: {
        label: 'Steering', title: 'The steering wheel and the front wheels', draw: HW.driftArt,
        text: 'How far the steering wheel is turned, from the car\'s own steering angle, and what that makes at the front ' +
            'wheels: the wheel\'s angle divided by the steering ratio. The ratio is learned on this car in gentle corners ' +
            '(from the turn rate and the speed); until then a usual BMW ratio of 1:15.5 is used and the page says so.',
        note: 'Nothing is read for this page: the values the car sends anyway, as the Drift page has them.',
    },
    steerTurn: {
        label: 'Steering', title: 'Turning as steered?', draw: HW.driftArt,
        text: 'How fast the car turns (its yaw rate, degrees a second) against the turn the steering asks for: what a gripping ' +
            'car turns at this speed with the front wheels where they are, normal understeer included. Under 80 % of it is ' +
            'understeer (the front slides wide), over 120 % oversteer (the rear steps out). Told from 20 km/h on and only ' +
            'while the steering asks for 3 degrees a second or more.\n\nThe first few gentle corners teach the app which way ' +
            'each signal counts; until then the turn is not shown.',
        note: 'An estimate from a simple model of a mid size car. Only on closed roads or a track.',
    },
    steerG: {
        label: 'Steering', title: 'Sideways g', draw: HW.driftArt,
        text: 'The sideways g from the car\'s own sensor, and the highest each way and the fastest turn since the app started.',
    },
    inclinePitch: {
        label: 'Incline', title: 'How steeply the nose points', draw: A.inclineArt,
        text: 'The car seen from the side: + is nose up, - nose down, with the grade in % beside it. Read from the airbag ' +
            'unit\'s own acceleration sensor while this page is open, every 0.2 to 1 s. While the car moves, its own speeding ' +
            'up and turning are taken off; over 40 km/h nothing is shown.\n\nOn flat ground, tap Zero here so the ground there ' +
            'reads 0.',
        note: 'Only on the airbag unit this read is known on (0F2040). The axes are not checked on a car of ours yet.',
    },
    inclineRoll: {
        label: 'Incline', title: 'How far the car leans', draw: A.inclineArt,
        text: 'The car seen from behind: + is the right side down, - the left. A value shaken more than a steady car would ' +
            'be is left out, and the last one stays up to 15 s, marked old.',
        note: 'No safe angle is given: nobody knows it for your car and its load.',
    },
    xdriveState: {
        label: 'xDrive', title: 'xDrive normal or off', draw: A.xdriveArt,
        text: 'Read from the DSC every 2 seconds while this page is open (its xDrive function, LMV): Normal, all four wheels can ' +
            'be driven, or Off, rear-wheel drive until it is back. Nothing is written from this page.\n\nSwitching xDrive off is a ' +
            'separate switch in Settings (xDrive off by Cancel hold), only on the DSCs where other drivers confirmed it.\n\n' +
            'On the right, the mode as the car itself sends it, when it does: 4WD, 4WD Sport, 2WD (all to the rear) or Sand, ' +
            'in red with "derated" when the car says xDrive is not available.',
        note: 'Off by itself, without the switch: the car has a fault or is in a workshop mode; Health reads its faults.',
    },
    xdriveAxles: {
        label: 'Axles', title: 'Front and rear axle speed', draw: A.xdriveArt,
        text: 'The average speed of the two front wheels and of the two rear wheels, from the car\'s own wheel sensors, while the ' +
            'car drives over 10 km/h.\n\nThrough a bend the front axle turns a little faster, it goes the longer way. On a straight ' +
            'road at a steady speed the two should be about the same: a steady difference there can mean tyres of different size ' +
            'or wear front and rear, which the transfer case has to work against.',
        note: 'A short difference while pulling away on a slippery road is the wheels slipping, not a fault.',
    },
    xdriveUnits: {
        label: 'Units', title: 'The units this page reads', draw: A.xdriveArt,
        text: 'Transfer case: its identity (SGBD index) as it answered when the app started; that answer is what shows this page. ' +
            'DSC: its identity and, where known, its variant name.\n\nOnly reads (UDS 22), and only while this page is open, apart ' +
            'from the one check at the start.',
        note: 'Reads only. Nothing on this page changes the car.',
    },
    tyresNow: {
        label: 'Tyres', title: 'Pressure and temperature of each tyre', draw: A.tyreArt,
        text: 'The car\'s own tyre sensors (TPMS) send each tyre\'s pressure and temperature, about once a minute.\n\n' +
            'Warm tyres have more pressure: about 0.1 bar for every 10 °C. Set your pressures cold, and check them hot ' +
            'here against your target.',
        note: 'Green: within 0.1 bar of your hot target. Amber: further off.',
    },
    coldHot: {
        label: 'Cold to hot', title: 'How much each tyre grew', draw: A.tyreArt,
        text: 'The pressure of each tyre when this session started (cold) and now (hot).\n\n' +
            'A tyre that grows much more than the others works harder (the driven axle, the outside of a fast bend); one ' +
            'that grows less may be losing air.',
        note: 'Normal: 0.15 to 0.3 bar from cold to hot on a strip day.',
    },
    tyreNote: {
        label: 'Note', title: 'The tyre that stands out', draw: A.tyreArt,
        text: 'Datalog compares each tyre with the other three and tells you when one is 0.08 bar or more off.',
        note: 'Check a tyre that stays low when cold: it may have a slow leak.',
    },
    bottleneck: {
        label: 'What holds it back', title: 'The bottleneck under hard load', draw: A.airPath('all'),
        text: 'Each time you hold full throttle for 3 s or more, Datalog keeps that pull: boost and the wastegate, charge ' +
            'air, knock, fuel, exhaust gas, engine and gearbox heat, and the torque at each rev band.\n\n' +
            'A check turns red only when it showed in two pulls, or in one held 8 s or more; once, it is amber. Worst ' +
            'first: the top red row is what to upgrade first.',
        note: 'Estimates from the engine unit\'s own values: not a dyno and not a workshop diagnosis. Only on closed roads.',
    },
    bottleneckOne: {
        label: 'One check', title: 'Why, the evidence and what to do', draw: A.airPath('all'),
        text: 'The sentence says what limits the car in plain words; the amber line is the evidence (the worst value and ' +
            'how many pulls showed it). What to do starts with the cheap check before the part to buy.\n\n' +
            'Now shows the values this check is judged on, live, so you can watch them during the next pull.',
        note: 'Grey: Datalog does not get that value from this car, so it cannot judge it.',
    },
    temps: {
        label: 'Temperatures', title: 'Is the car ready, or too hot?', draw: THERMO('oil'),
        text: 'Engine oil, coolant and gearbox oil from the car, intake and charge air from the engine unit. Green is ' +
            'ready, amber is still warming up or getting warm, red is too hot.\n\n' +
            'Wait for the oil to be green before a run: cold oil wears the engine and the engine unit holds power back.\n\n' +
            'On a petrol engine the coolant line can also show the temperature the engine unit aims for, how far its ' +
            'thermostat heats and the electric fan, each only when the car reports it.',
        note: 'Oil ready from ' + M.ZONES.oil.cold + ' °C, hot over ' + M.ZONES.oil.hot + ' °C. The exhaust gas line shows only when your car reports it.',
    },
    warmLimit: {
        label: 'Safe limit now', title: 'How far you can rev it now', draw: A.warmLimitArt,
        text: 'Cold oil is thick and protects less, so the limit starts low: ' + W.COLD_LIMIT.petrol + ' rpm on a petrol, ' +
            W.COLD_LIMIT.diesel + ' rpm on a diesel. It climbs with the engine oil from ' + W.FROM.oil + ' to ' + W.WARM.oil +
            ' °C and with the gearbox oil from ' + W.FROM.gearbox + ' to ' + W.WARM.gearbox + ' °C; the colder one holds it. ' +
            'The shift point sits ' + W.SHIFT_GAP + ' rpm under it, with the reason in a word (COLD OIL); the HUD\'s shift cue uses the same.',
        note: 'The coolant warms first and never sets the limit. Warm: your engine\'s redline.',
    },
    warmEta: {
        label: 'Full revs', title: 'When it will be warm', draw: A.warmEtaArt,
        text: 'Datalog watches how fast each part warmed over the last two minutes and carries that pace on to its warm ' +
            'point. Full revs come when both oils are warm.\n\nIt is a guess: a stop, a long hill or a cold wind changes it.',
        note: 'Not warming yet: the part barely moved in the last two minutes.',
    },
    warmAdvice: {
        label: 'While it warms', title: 'Only safe ways to warm it', draw: A.warmAdviceArt,
        text: W.ADVICE.join('\n'),
        note: 'Idling warms the oil slowly and unevenly.',
    },
    warmCool: {
        label: 'Before you switch off', title: 'Let the turbo cool', draw: A.warmAdviceArt,
        text: 'After hard use (over ' + W.COOL.hardRpm + ' rpm, ' + W.COOL.hardKw + ' kW or ' + W.COOL.hardBar + ' bar of boost for ' +
            W.COOL.holdS + ' s or more) Datalog asks for ' + W.COOL.baseS + ' s of gentle running plus ' + W.COOL.perS +
            ' s for each hard second, ' + W.COOL.minS + ' to ' + W.COOL.maxS + ' s. It counts down while the engine runs under ' +
            W.COOL.gentleRpm + ' rpm; 15 minutes off clears it.',
        note: 'These numbers are ours, from what other drivers\' apps use; they are not BMW figures.',
    },
    warmPart: {
        label: 'Oil, coolant, gearbox', title: 'How warm each part is', draw: THERMO('oil'),
        text: 'Each part from cold to warm: engine oil ' + W.FROM.oil + ' to ' + W.WARM.oil + ' °C, coolant ' + W.FROM.coolant +
            ' to ' + W.WARM.coolant + ' °C, gearbox oil ' + W.FROM.gearbox + ' to ' + W.WARM.gearbox + ' °C. Amber while it ' +
            'warms, green when warm. The coolant and the gearbox oil also count as warm once they stop rising within ' +
            W.SETTLE_BAND + ' °C of their mark (the car holds them lower under load); the engine oil must reach its mark.' +
            '\n\nThe minutes are a guess from the last two minutes of warming.',
        note: 'The same numbers in every Paget96 Garage app.',
    },
    tempsChart: {
        label: 'Last 10 minutes', title: 'How the temperatures moved', draw: THERMO('coolant'),
        text: 'Oil, gearbox and charge air over the last ten minutes. A rising charge air line between runs means the ' +
            'intercooler needs time; a rising oil line during a session is normal up to about ' + M.ZONES.oil.hot + ' °C.',
        note: 'Let the engine idle a minute after hard runs, the turbo cools down.',
    },
    beforeAfter: { label: 'Before and after', title: 'Did the change change anything?', draw: THERMO('oil'),
        text: 'Tap Mark a change twice within 5 s when you fit a part, a map or new oil. Datalog keeps the peaks of every drive ' +
            'of 3 minutes or more: oil, coolant, intake and charge air and boost, as far as your car reports them.\n\n' +
            'Before is the mean of the last 5 drives before the mark (at least 3), After the mean of the drives after it. Normal ' +
            'spread is how much the drives before differed among themselves: only a difference above it says Changed.\n\n' +
            'Fuel use and average speed depend on traffic more than on the car: they only say Changed or Same.',
        note: 'Values from the engine unit count only while Datalog was on the screen. The newest 30 drives are kept.' },
    brakes: { label: 'Brakes', title: 'How fast the car stops', draw: A.runArt,
        text: 'Any stop from 100 or 200 km/h (60 or 100 mph in miles) to a standstill within 15 s is timed by itself, from the moment ' +
            'the speed falls through the start speed: the time, the distance and the hardest braking in g. A stop where the speed ' +
            'rises again on the way down is not counted.\n\nThe road\'s grade comes from the car\'s acceleration sensor, with the same stop ' +
            'on a flat road beside it. Uphill the hill brakes too: past the Downhill runs limit, such a stop is no best.\n\n' +
            'With this view open and your foot off the accelerator, the DSC\'s brake pressure is read: the highest of a stop shows beside it.',
        note: 'From the car’s speed, so a late speed sample changes it a little. Only on closed roads or a strip.' },
    rolling: { label: 'Rolling times', title: 'From 100 to 200 and 200 to 250 km/h, from any pull', draw: A.runArt,
        text: 'Any pull through 100 to 200 or 200 to 250 km/h (60 to 130 or 100 to 150 mph in miles) within 30 s is timed by ' +
            'itself, from the moment the speed rises through the start: no standing start and nothing to arm. A lift or a brake ' +
            '(the speed falling 2 km/h below its highest) ends the try; where the accelerator is read, it must stay at full ' +
            'throttle, a gear change aside. "Pedal not read" marks a time where it was not.\n\n' +
            'The road\'s grade comes from the car\'s acceleration sensor, with the same pull on a flat road beside it. Downhill the ' +
            'hill pushes too: past the Downhill runs limit, such a pull is no best.',
        note: 'From the car’s speed, so a late speed sample changes it a little. Only on closed roads or a strip.' },
    shifts: { label: 'Upshifts', title: 'How fast the gearbox changes up', draw: A.shiftArt,
        text: 'Each upshift under load (over 150 Nm, or 0.08 g forward): from the moment the revs stop climbing in the old gear to the moment ' +
            'they match the new gear (within 3 %). Datalog learns each gear\'s ratio from the revs and the speed, only under load, so a lift or a ' +
            'coast never teaches it a wrong one.\n\nAverage is every counted shift of that change; Best 10 % is the quickest tenth, shown from ten shifts on.',
        note: 'From what the car sends anyway (revs, speed, gear, torque): nothing is asked of the gearbox.' },
    kickdown: { label: 'Kickdown', title: 'How long it takes to answer your foot', draw: A.kickArt,
        text: 'A kickdown is the pedal going to full throttle and the engine\'s torque rising by 150 Nm to at least 85 % of the most it has ' +
            'given at those revs. The time runs from your foot to that torque, per driving mode.\n\n"Held" counts the times the gearbox answered ' +
            'without changing down. A change of gear that had already started is never counted as a kickdown.',
        note: 'Only when the oil is warm: a cold gearbox is slower on purpose.' },
    oilBands: { label: 'By gearbox oil', title: 'Cold oil, slower shifts', draw: A.shiftArt,
        text: 'The same upshifts, sorted by the gearbox oil temperature at the time. Cold oil is thick, so the gearbox shifts softer and slower ' +
            'until it is warm. A warm gearbox that gets slower over the months is worth a look at a workshop.',
        note: 'Every change counted together here; the left table has each change. Only where the car sends the gearbox oil.' },
    pullGrid: { label: 'Pull per gear', title: 'How hard each gear pulls', draw: A.pullArt,
        text: 'The forward g in each gear at each 250 rpm, from full throttle only. Brighter is more pull. An empty square is a gear and rev ' +
            'range not driven at full throttle yet.',
        note: 'A tune or a change shows up here as brighter squares in the same gear.' },
    myWarnings: { label: 'My warnings', title: 'Your own limits on the values', draw: A.boostArt,
        text: 'In Settings, My warnings, set a limit on engine oil, coolant, gearbox oil, charge air, boost or the lowest tyre. ' +
            'When the value stays past it for a second, its card leads the Now page and the header says WARNING on every page.\n\n' +
            'Tap the card to mute it: it stays quiet until the value is back inside the limit, then it arms again. It ends by itself ' +
            'once the value is back by a small margin (3 degrees, 0.05 bar), so it does not flicker at the limit.',
        note: 'Never set off by a value the car stopped sending. Only a mark on the screen: nothing is sent to the car.' },
    coolDown: { label: 'Turbo cool-down', title: 'Let the turbo cool before you switch off', draw: A.boostArt,
        text: 'After hard driving (boost over 1 bar or the engine over 5000 rpm for a few seconds), this card counts 90 s from ' +
            'the last hard moment while the car stands with the engine running. Driving gently home counts too, so often there is ' +
            'nothing left to wait for when you stop.',
        note: 'Only a hint: Datalog never switches the engine off and sends nothing to the car. The 90 s is a rule of thumb, not tested on every car.' },
    oil: { label: 'Engine oil', title: 'Engine oil temperature', draw: THERMO('oil'),
        text: 'From the car\'s engine signals. Cold oil is thick and protects less; the engine unit limits revs and power until it is warm.',
        note: 'Ready from ' + M.ZONES.oil.cold + ' °C, normal up to ' + M.ZONES.oil.hot + ' °C, too hot over ' + M.ZONES.oil.limit + ' °C.' },
    coolant: { label: 'Coolant', title: 'Coolant temperature', draw: THERMO('coolant'),
        text: 'From the car\'s engine signals. The coolant warms first; the oil follows minutes later, so wait for the oil before a run.',
        note: 'Normal 85 to ' + M.ZONES.coolant.hot + ' °C; the car runs it hotter when you drive gently.' },
    gearbox: { label: 'Gearbox', title: 'Gearbox oil temperature', draw: THERMO('gearbox'),
        text: 'From the car\'s gearbox signal, or from the gearbox unit on cars that do not send it. An automatic shifts faster when its oil is warm; launch control may wait for it.',
        note: 'Ready from ' + M.ZONES.gearbox.cold + ' °C, normal up to ' + M.ZONES.gearbox.hot + ' °C. A manual has none: then it shows --.' },
    logSessions: {
        label: 'Sessions', title: 'Every evening at the strip', draw: A.logArt,
        text: 'Runs less than two hours apart are one session. Each session shows its date, how many runs, its best time and the air.\n\n' +
            'Tap a session to see its runs on the right.',
        note: 'The newest ' + 300 + ' runs are kept on the head unit.',
    },
    logRuns: {
        label: 'Runs', title: 'The runs of a session', draw: A.logArt,
        text: 'Tap a run to open it: its splits, the air and its boost and speed. Then pick it as A or B for the Compare page.',
        note: 'Demo runs are kept apart from your own and never saved.',
    },
    dyno: {
        label: 'Dyno sheet', title: 'Power and torque over the rev range', draw: A.dynoArt,
        text: 'From a full throttle pull in one gear: the engine unit reports its torque; power is worked out from torque and rpm. ' +
            'Both are corrected to standard air, like the run times.\n\n' +
            'This is at the engine and estimated from the engine unit\'s own figures: not a real dyno, and not at the wheels.',
        note: 'Pull in 2nd or 3rd from about 2 000 rpm to the shift point. Closed roads only.',
    },
    peakPower: { label: 'Peak power', title: 'The most power of the pull', draw: A.dynoArt,
        text: 'Power = torque x rpm (hp = Nm x rpm / 7 121). Estimated at the engine from the engine unit\'s torque, ' +
            'corrected to standard air. A real dyno measures at the wheels, where 10 to 15 % less arrives.\n\n' +
            'With the car\'s weight set (Settings, Dyno), a second curve comes from how the car moves: the change of the wheel speed ' +
            'times the weight with the spinning parts of the gear, plus the road\'s grade from the cruise before the pull, rolling and ' +
            'the air drag of the body at the outside air\'s density. That is the power at the wheels; the drivetrain loss added back ' +
            'gives the engine figure. Tap the card to switch the sheet. Where the two part, the engine unit\'s own figure is off.',
        note: 'Compare pulls in the same gear on similar days. The weight with driver and fuel matters most: 50 kg is some 3 %.' },
    peakTorque: { label: 'Peak torque', title: 'The most twisting force', draw: A.dynoArt,
        text: 'The engine unit\'s own torque figure (what it works out from air, fuel and ignition), at the clutch, corrected to standard air.',
        note: 'A turbo engine holds its peak torque over a wide band, then it falls as power peaks.' },
    compare: {
        label: 'Compare', title: 'Two runs side by side', draw: A.compareArt,
        text: 'Run A and run B with every split and the difference. Green: B was faster there, red: slower.\n\n' +
            'Pick the runs on the Log page (open a run, then A or B). Until then A is the best run and B the last one.',
        note: 'Differences under 0.05 s are inside what speed based timing can tell apart.',
    },
    cmpBoost: { label: 'Boost', title: 'Boost of both runs', draw: A.boostArt,
        text: 'The boost of run A and run B from the launch on. A later or lower curve is power the engine did not make.',
        note: 'Run A blue, run B orange.' },
    cmpCharge: { label: 'Charge air', title: 'Charge air of both runs', draw: A.airPath('charge'),
        text: 'The charge air before the throttle, from the launch on. A warmer run makes less power: about 1 % for every 3 °C.',
        note: 'Run A blue, run B orange.' },
    cmpAir: { label: 'Air difference', title: 'Was it the driver or the air?', draw: A.correctionArt,
        text: 'The intake air, outside pressure and correction factor of both runs, and how much of the time difference the air explains.',
        note: 'When the corrected times are closer than the raw ones, the air made the difference.' },
    ethanol: {
        label: 'Ethanol in the tank', title: 'How much ethanol the fuel holds', draw: FM.fuelArt,
        text: 'Some engines report a fuel line sensor\'s ethanol share through OBD (PID 52); else Datalog asks the engine ' +
            'unit\'s own value, which some flex fuel kits fill in.\n\nWith an MHD map, turn on Settings, Fuel mix, Ethanol from an MHD map: Datalog then reads the share the ' +
            'flex fuel sensor reports and the share the map uses, through a read block in the engine unit\'s RAM, gone at ignition off. Otherwise it shows --, never a guess.\n\n' +
            'Once a minute it also reads the fuel quality the engine adapted to and its history, as the unit\'s raw numbers: ' +
            'their meaning is not confirmed yet.',
        note: 'Pump petrol is E5 or E10; E85 is 70 to 85 % ethanol, depending on the season and the station.',
    },
    blend: {
        label: 'E85 blend calculator', title: 'How much E85 and petrol to add', draw: FM.fuelArt,
        text: 'Set the tank size, how full it is now, the ethanol share of what is in it and the share you want. The ' +
            'calculator says how many litres of E85 and of petrol bring the tank to that share.\n\n' +
            'Fill up to is how full the tank should be afterwards: set it lower when you do not fill it to the top. When the engine reports its ethanol share, that reading is used for what is ' +
            'in the tank.',
        note: 'Only run a blend your engine and its tune are made for.',
    },
};

/** The How to use topics: [{ title, text, note, draw }]. */
const TOPICS = [
    { title: 'Warm-up', needs: 'warmup', draw: A.warmLimitArt, note: 'Drive off gently; do not idle to warm it.',
        text: 'After a cold start Warm-up shows the revs that are safe now, what holds them (the engine oil or the gearbox ' +
            'oil), how warm each part is and about how many minutes are left.\n\n' +
            'Stay under the limit until both oils are warm. The same limit shows in every Paget96 Garage app.' },
    { title: 'Start a run', draw: A.runArt, note: 'Only on closed roads or a strip. Never in traffic.',
        text: 'Stop the car on a closed road or strip. Datalog shows READY when the car has stood still for a second.\n\n' +
            'Go full throttle. The time starts the moment the car moves, so your reaction is shown on its own and not counted.\n\n' +
            'At the run length (Settings: 201 m, 402 m, 1/2 mile or 1000 m) the run is saved with the air, boost and temperatures.' },
    { title: 'Read the result', draw: A.splitsArt, note: 'Lifting off before the line ends the run early.',
        text: 'Runs shows the last run big, with 0 to 100 km/h, 60 to 100 km/h, 201 m, the trap speed and your reaction (and 0 to 60 mph first when Units shows mph).\n\n' +
            'The list on the right has every run of today, the best one marked.' },
    { title: 'Start lights', draw: D.lightsArt, note: 'Only on closed roads or a strip. Never in traffic.',
        text: 'On Runs, with the car READY, tap Start lights: five red lights, a wait of unknown length, then green.\n\n' +
            'Datalog shows how long after green the car moved, and how much of it was you and how much the car.' },
    { title: 'Lap timer', needs: 'position', draw: LP.trackArt, note: 'Only on a closed track, never on the road.',
        text: 'On Laps tap Start a session and drive one lap. Datalog learns the track and times every lap from then on, with ' +
            'how far ahead or behind your best you are.\n\nLap times lists the laps with their sectors and shows where your best ' +
            'lap was fast. The track stays for your next session there.' },
    { title: 'Drift', needs: 'slip', draw: HW.driftArt, note: 'Only on a closed course, never on the road.',
        text: 'Drift shows your car as it slides, the angle on the ground, the points as they come in and what each slide was ' +
            'worth. Under Slides, Play shows one again, slowly and from any side.\n\nDrive a few normal corners first: Datalog ' +
            'learns which way your car counts its sensors. The angle is an estimate.' },
    { title: 'DSC and DTC', needs: 'slip', draw: HW.dscArt, note: 'Only on a closed course, never on the road.',
        text: 'On Drift, press DSC and DTC once and confirm: the page gets buttons for DSC on, DTC and DSC off. DTC and DSC off work ' +
            'only while the car stands still, and DSC off needs a second press. DSC on always works.\n\nThe filled button is what ' +
            'the car itself says. If the car does not follow, use its own DSC button. Every new start begins with DSC on.' },
    { title: 'Dyno sheet', needs: 'torque', draw: A.dynoArt, note: 'Estimated at the engine, not a real dyno.',
        text: 'In 2nd or 3rd gear, from about 2 000 rpm, go full throttle to the shift point. Datalog keeps the pull and draws ' +
            'power and torque over the rpm, corrected to standard air.\n\nThe Dyno page shows the widest pull of the session, ' +
            'its peaks marked.' },
    { title: 'Shift times', needs: 'gear', draw: A.shiftArt, note: 'Only on closed roads for full throttle. Never in traffic.',
        text: 'The Shifts page times every upshift under load and every kickdown, from what the car sends anyway: nothing is asked of the gearbox.\n\n' +
            'Drive as you always do. Each change fills its row; Best 10 % shows from ten shifts on. Kickdown is timed per driving mode, ' +
            'and "Held" counts the times the gearbox answered without changing down.\n\n' +
            'By gearbox oil shows the same shifts by how warm the oil was. Pull per gear fills in as you drive at full throttle.' },
    { title: 'Weather correction', needs: 'intake', draw: A.correctionArt, note: 'The raw time is always next to the corrected one.',
        text: 'Warm or thin air costs power. Datalog corrects every time to standard air (SAE J1349) from the intake air ' +
            'temperature and the outside pressure, so runs on different days can be compared.\n\n' +
            'Correction shows the three air temperatures, the pressure and the factor.' },
    { title: 'Boost', needs: 'boost', draw: A.boostArt, note: 'Boost = manifold pressure minus outside pressure.',
        text: 'Boost is how much the turbo pushes the air in. Datalog reads the manifold pressure and the outside pressure ' +
            'from the engine unit and shows both, and the boost between them.\n\n' +
            'Set your boost target in Settings; Boost shows when the run reached it, and the wastegate when your engine has one.' },
    { title: 'Bottleneck', needs: 'torque', draw: HW.bottleneckArt, note: 'Only on closed roads or a strip. Never in traffic.',
        text: 'Do a few full throttle pulls (3 s or more each, 2nd or 3rd gear from about 2 500 rpm). Bottleneck judges each ' +
            'pull: turbo and boost, the intercooler, the intake air, knock, spark, fuel, exhaust, engine and gearbox heat, and ' +
            'whether later pulls lose power.\n\nThe top red row is what holds the car back; tap any row for the evidence, ' +
            'what to do and its values live.' },
    { title: 'Tyres and temps', needs: 'oil', draw: A.tyreArt, note: 'Set pressures cold, check them hot.',
        text: 'Tyres shows each tyre\'s pressure and temperature from the car\'s tyre sensors, and how much each grew from ' +
            'cold to hot this session.\n\n' +
            'Temps shows oil, coolant, gearbox and the air, green when ready, red when too hot.\n\n' +
            'Changed a part, a map or the oil? On Temps tap Before and after, then Mark a change twice within 5 s, before you ' +
            'drive off. After a drive the table shows each peak before and after the mark and whether it changed by more than ' +
            'the drives before differed among themselves. It needs 3 drives of 3 minutes or more before the mark.' },
    { title: 'xDrive', needs: 'xdrive', draw: A.xdriveArt, note: 'Reads only: this page never changes the car.',
        text: 'xDrive shows the drivetrain from above: the rear axle always driven, the front axle through the transfer case ' +
            'while xDrive is normal, each wheel\'s speed, and whether the DSC says xDrive is normal or off. Where the car sends ' +
            'its own torque split (BasicDataSet, marked valid by its qualifier), the share at each axle shows in %; ' +
            'where it does not, the transfer case\'s torque to the front axle shows in Nm while the page is open; neither is checked on a car yet.\n\n' +
            'A car that sends no wheel speeds gets them from its brake unit (DSC_G30N and IB_G05 only); on IB_G05 a wheel the ' +
            'car brakes by itself turns red. Not checked on a car yet either.\n\n' +
            'The page is there only when the car\'s transfer case answers, so a rear-wheel drive car never shows it.' },
    { title: 'Incline', needs: 'incline', draw: A.inclineArt, note: 'Reads only: this page never changes the car.',
        text: 'Incline shows how steeply the car stands: pitch from the side (nose up or down, and the grade in %) and roll ' +
            'from behind (which side is down), in degrees, from the airbag unit\'s sensor while the page is open.\n\n' +
            'Stand on flat ground and tap Zero here once; Clear zero takes it back. Nothing is shown over 40 km/h.\n\n' +
            'The page is there only when the car\'s airbag unit is the one this read is known on.' },
    { title: 'Cockpit sets', draw: HW.cockpitArt, note: 'Your sets are kept on the head unit.',
        text: 'Cockpit has sets of tiles, named above them: tap a name to show that set, + makes a new one.\n\n' +
            'Hold a name (or tap Arrange) to put the sets in the order you like, rename them, delete one or open its tiles. ' +
            'There, drag any of the tiles onto the cockpit, or tap it; drag a tile to move it, x takes it away.' },
    { title: 'Clips', draw: HW.clipsArt, note: 'Clip recording is off until you turn it on in Settings.',
        text: 'Clip recording keeps the last minute of driving in memory and saves it when you brake hard or the g forces ' +
            'pass 1 g. The Clips page lists the saved minutes with their highest speed, g and boost, and plays one back. ' +
            'Settings, Clip channels picks what a clip keeps besides speed, revs, pedal and gear, which are always in it: ' +
            '16 values at most, and a change starts with the next clip.' },
    { title: 'Fuel mix', needs: 'petrol', draw: FM.fuelArt, note: 'Only run a blend your engine and its tune are made for.',
        text: 'Fuel mix shows the ethanol share in the tank when your engine reports it. Most do not; then it says so. ' +
            'With an MHD map, Ethanol from an MHD map in Settings reads it from the map (off until you turn it on).\n\n' +
            'The E85 blend calculator tells you how many litres of E85 and of petrol to add to reach the share you want ' +
            'when you fill up. Set the tank size with the first row; it is kept.' },
    { title: 'Log and compare', draw: A.compareArt, note: 'Demo runs are never saved.',
        text: 'Log keeps every run, by session. Tap a run to open it, then pick it as A or B.\n\n' +
            'Compare puts the two runs side by side: every split, their boost and charge air, and the air difference.' },
    { title: 'What the car must report', draw: A.airPath('all'), note: 'Datalog only reads, except the switches in Settings that stay off until you turn them on.',
        text: 'Speed, rpm, oil, coolant, gearbox, outside temperature and the tyres come from the car\'s own signals.\n\n' +
            'Intake air, charge air, manifold pressure and the outside pressure are read from the engine unit, and only ' +
            'while Datalog is on the screen. A value your car does not report shows as --.' },
];

module.exports = { INFO, TOPICS };
