'use strict';
/* ===================== EDIT HERE =====================
 * Every tunable of Silnik (szs_engine). Node 8: plain ES2017 only. [U] = a guess to check on the car.
 * The car: X5 xDrive45e (G05 PHEV), B58B30 3.0 l six with one twin-scroll turbo, 210 kW / 450 Nm on its own.
 */
module.exports = Object.freeze({
    // the gauges: where each zone starts (deg C / bar over the outside air). bar: the segment bar's range.
    gauges: {
        oil: { bar: [40, 150], cold: 70, hot: 125, crit: 135 },        // B58: ~100-115 C normal, up to ~130 C on a long climb [U]
        coolant: { bar: [40, 130], cold: 70, hot: 112, crit: 120 },    // B58 runs 95-110 C (the map thermostat) [U]
        boost: { bar: [-0.8, 1.6], high: 1.0 },                         // the B58's boost peaks ~1.1-1.3 bar [U]
        torque: { bar: [0, 500], high: 400 },                           // crankshaft torque, Nm (B58 in the 45e: 450 Nm)
        iat: { bar: [-20, 80], cold: 0, hot: 55, crit: 70 },           // intake air after the charge air cooler [U]
        gearbox: { bar: [20, 140], cold: 50, hot: 115, crit: 125 },     // ZF 8HP oil, ~80-100 C normal [U]
        hpfp: { bar: [0, 350], high: 300 },                             // fuel rail (direct injection), bar; B58 up to ~350 [U]
        // ignition advance, deg before TDC: a running engine ~5..40; under low the DME is pulling it (knock) [U]
        timing: { bar: [-10, 40], low: 0, normal: [5, 40] },
        segments: 16,
        staleMs: 5000,          // a value read from a control unit (DME, SME) older than this shows as "--"
        // a value from the car's own signals keeps this long: they come only when they change (a steady charge, oil
        // temperature or boost is not sent again; with 5 s the HV charge showed "--" on the car)
        carStaleMs: 1800000,
    },
    // the cold-oil hint: under gauges.oil.cold the engine is not yet ready for full load
    coldOil: { rpmHint: 4000 },
    // the screen: which gauge sits where (centre = the biggest), and the needle check when the app opens
    // the dials: 3 or 5 of oil, coolant, boost, iat, gearbox, timing, torque, power (engine + electric motor), hvbat
    // (the HV battery's charge and voltage)
    layout: ['boost', 'oil', 'power', 'coolant', 'hvbat'],
    powerUnit: 'kW',            // the power dial in 'kW' or 'KM'
    modeThemes: true,           // the colours follow the driving mode: Sport reddish, Hybrid as always, Electric bluish
    powerStyle: 'rings',        // the power dial: 'rings' (engine outer, electric inner; chosen), 'white', 'glow' (halves)
    coolBanner: false,          // the turbo cool-down also under the power dial while it waits (the Turbo tile shows it)
    // a gauge the car does not send takes this one's place (the gearbox oil is not sure on the 45e)
    fallback: { gearbox: 'timing' },
    // the gearbox oil counts only once it moved this much from its first value (some cars send a fixed number)
    gearboxMoveC: 1,
    // the bottom row of tiles: [kind, width units] (kinds: ready, cool, turbo, power, rpm, soc, hvtemp, hvv, timing, fuel) and their scales
    // 't:<kind>': a temperature tile (oil, coolant, iat, gearbox, hvtemp)
    // also: turbo (its heat, OK or the seconds to wait), energy (kWh in the HV battery), avail (the kW the battery can give now: also the orange tick on the power
    // dial's inner ring), timing (ignition, DME)
    tiles: [['t:iat', 1], ['t:gearbox', 1], ['t:hvtemp', 1], ['turbo', 1], ['fuel', 1]],
    // the fuel tile's bar: l/100 km at its end
    fuelBar: 15,
    // the HV battery: usable energy at 100 % [U] (X5 45e: ~24 kWh gross, ~21 usable); the available-power tile's scale
    battery: { usableKwh: 21, availKw: 100 },
    // B58 in the 45e: 210 kW, redline ~6500; the electric motor 83 kW (eKw: the right half of the power dial)
    tileScale: { powerKw: 210, eKw: 85, rpm: 7000, rpmRed: 6500 },
    // the HV battery's temperature: under cold / over warm the electric drive gives less power [U]
    hvTemp: { bar: [-10, 50], cold: 10, warm: 40 },
    // the HV battery's voltage (battery unit SME): ~350 V nominal on the X5 45e; under load it drops, the more the
    // colder or older the battery. The tile shows the lowest of this drive beside it
    hvv: { bar: [300, 400] },
    // engine readiness (the bottom left tile): the oil's warm-up bar runs from warmFrom to gauges.oil.cold (full power)
    warmFrom: 20,
    sweepMs: 2400,              // the needle check (the power dial: the electric ring up first and back first, the engine's later)

    // the turbo cool-down (cooldown.js; the rule in ZASADY.md). The turbo's heat is a number 0..1:
    //   load = max(boost / boostFull, torque / torqueFull), 0..1, while the engine runs
    //   load over heat: heat climbs towards load with time constant riseSec (a long pull at full load -> 1)
    //   load under heat: heat falls by 1 / maxSec each second, not under the load (cruising cools to the cruise level)
    //   load at or under lightLoad (idle, gentle driving) counts as 0
    //   engine off (rpm under engineOffRpm): heat falls offFactor times as fast (the electric pump cools on) [U]
    //   advice = heat x maxSec seconds of idling / gentle driving, shown once it is over showFromSec;
    //   hot oil (>= hotOil) or coolant (>= hotCoolant) asks for at least hotMinSec; for hardHoldSec after load over
    //   hardLoad at least what is left of it; the heat is saved and survives a restart (less the engine-off cooling)
    cooldown: {
        boostFull: 1.1,         // bar: this boost counts as full load
        torqueFull: 450,        // Nm: this crankshaft torque counts as full load
        lightLoad: 0.25,        // at or under this load the turbo cools
        riseSec: 15,            // how fast the heat follows a higher load (time constant, s): 8 s of full load -> ~50 s
        hardLoad: 0.8,          // load counted as hard driving...
        hardHoldSec: 60,        // ...after which "Możesz wyłączyć" waits at least this long (counting down)
        saveMs: 5000,           // the heat is saved to the data folder this often (survives a restart)
        maxSec: 120,            // the advice at heat 1: two minutes of idling after a long full-load run
        showFromSec: 10,        // shorter advice is not shown ("możesz wyłączyć")
        hotOil: 120, hotCoolant: 110, hotMinSec: 45,
        engineOffRpm: 300,
        offFactor: 0.5,         // engine off: the turbo is not oil-cooled by the running engine, so it cools slower
        staleMs: 3000,          // no boost / torque for this long: the heat holds (unknown load)
        maxDtSec: 5,            // a longer gap between two samples counts as this (the app was paused)
    },

    // the car's raw values (BMW scalings): value = raw x factor + offset; invalid = no value
    scaling: {
        temp: { factor: 1, offset: -48, invalid: 255 },              // CDS.statusEngineTemperature (oil and coolant)
        gearboxTemp: { factor: 1, offset: -48, invalid: 255 },       // BasicDataSet.valueTemperatureTransmissionOil [U]
        batteryTemp: { factor: 1, offset: -50, invalid: 255 },       // Efficiencytainment2.statusBatteryTemperature (raw 59 = 9 C on the car)
        // Efficiencytainment2.statusChargeOfBatteryHybrid: 0..255 = 0..100 % [U]. On the car raw 102..115 while charging
        // (about 1 every 80 s, which fits ~3.7 kW) with 21 km electric range shown: 0.5 % a step would mean 36 km full,
        // 1/2.55 means ~47 km (a winter battery at 9 C). Confirm: a full charge should end at raw 255
        soc: { factor: 100 / 255, offset: 0 },
        boost: { factor: 0.01, offset: 0, invalid: 255 },            // FES sport display, bar [U] (raw logged: 'raw FES boost')
        ambient: { factor: 0.5, offset: -40, invalid: 255 },
    },

    // the engine unit (DME, diagnostic address 0x12; a candidate with its own ecu goes to that unit), READ ONLY (kit/readonly-diag.js: 0x22 / OBD 0x01 only). Asked
    // only while the screen is open and only for what the car's own signals do not send.
    dme: {
        ecu: 0x12,
        pollMs: 600,            // one round of reads this often (screen open)
        baroEveryMs: 60000,     // the outside air pressure again after this long
        signalGraceMs: 8000,    // the car's own signal silent this long: ask the DME instead
        // boost: absolute pressure in kPa; the outside air pressure (baro) is taken off
        boost: [
            { did: 'F470', bytes: 2, at: 3, factor: 0.03125, offset: 0, min: 20, max: 600 },   // OBD PID 0x70 boost sensor A, 1/32 kPa
            { did: 'F40B', bytes: 1, at: 0, factor: 1, offset: 0, min: 20, max: 255 },         // OBD PID 0x0B manifold pressure, kPa
            { obd: '0B', bytes: 1, at: 0, factor: 1, offset: 0, min: 20, max: 255 },
        ],
        baro: [
            { did: 'F433', bytes: 1, at: 0, factor: 1, offset: 0, min: 50, max: 115 },
            { obd: '33', bytes: 1, at: 0, factor: 1, offset: 0, min: 50, max: 115 },
        ],
        oil: [
            { obd: '5C', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 170 },
            { did: 'F45C', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 170 },
        ],
        // the gearbox oil from the gearbox unit (EGS, address 0x18) when the car's BasicDataSet does not send it
        gearbox: [
            { ecu: 0x18, did: '6000', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 160 },   // ZF 8HP oil temp (read on a G22)
            { ecu: 0x18, did: 'DA12', bytes: 1, at: 0, factor: 1, offset: -48, min: -40, max: 160 },   // forum report, not confirmed [U]
        ],
        // the HV battery's voltage from the battery unit (SME, 0x07), 0.01 V a step: DDB4 confirmed on an X5 45e
        // (cauliflowermossgrape/idrive7-apps eDrive app), the others as fallbacks
        hvv: [
            { ecu: 0x07, did: 'DDB4', bytes: 2, at: 0, factor: 0.01, offset: 0, min: 150, max: 500 },
            { ecu: 0x07, did: 'DD68', bytes: 2, at: 0, factor: 0.01, offset: 0, min: 150, max: 500 },
            { ecu: 0x07, did: 'DD66', bytes: 2, at: 0, factor: 0.01, offset: 0, min: 150, max: 500 },
        ],
        // the HV battery's current from the battery unit (SME): 4 bytes, signed, 0.01 A, negative = the battery gives
        // power (as the eDrive app reads it); x the voltage = the electric power (the motor, and the electric
        // heating / air conditioning on top)
        hvi: [
            { ecu: 0x07, did: 'DD69', bytes: 4, at: 0, factor: 0.01, offset: 0, signed: true, min: -800, max: 800 },
        ],
        // the battery's current limits (SME): discharge at bytes 2-3, 0.1 A (eDrive's 'limits'); x the voltage = the kW
        // the battery can give now (less when cold, nearly empty or tired after hard pulls)
        hvlim: [
            { ecu: 0x07, did: 'DD7D', bytes: 2, at: 2, factor: 0.1, offset: 0, min: 0, max: 1000 },
        ],
        timing: [
            { obd: '0E', bytes: 1, at: 0, factor: 0.5, offset: -64, min: -64, max: 63.5 },    // OBD PID 0x0E timing advance, cylinder 1
            { did: 'F40E', bytes: 1, at: 0, factor: 0.5, offset: -64, min: -64, max: 63.5 },
        ],
        hpfp: [
            { did: 'F423', bytes: 2, at: 0, factor: 0.1, offset: 0, min: 0, max: 500 },        // OBD PID 0x23 fuel rail gauge pressure, 10 kPa
            { did: 'F459', bytes: 2, at: 0, factor: 0.1, offset: -1, min: 0, max: 500 },       // OBD PID 0x59 fuel rail absolute pressure
            { obd: '23', bytes: 2, at: 0, factor: 0.1, offset: 0, min: 0, max: 500 },
        ],
        iat: [
            { did: 'F40F', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 150 },      // OBD PID 0x0F intake air
            { obd: '0F', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 150 },
        ],
        coolant: [
            { did: 'F405', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 150 },
            { obd: '05', bytes: 1, at: 0, factor: 1, offset: -40, min: -40, max: 150 },
        ],
    },

    redrawMs: 500,              // the screen again this often while open and nothing moves
    animMs: 70,                 // ...and this often while a needle still moves towards its value
    easeMs: 220,                // how fast a needle follows its value (time constant): smooth instead of jumping
    statsLogMs: 300000,         // a status line in the log this often
});
