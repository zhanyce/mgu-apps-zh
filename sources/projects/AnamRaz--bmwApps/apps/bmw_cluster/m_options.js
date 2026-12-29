'use strict';
/**
 * m_options.js - the settings of the M8 and R8 looks (Rawnaz's M8 Cluster engine, shared/hud.js), kept out of
 * app.json like options.js's (BMW's settings list takes 1024 strings in all). Saved in the app's data/settings.json.
 * Generated from M8 Cluster 1.5.0's app.json; the keys this app already has (units, clock, redline, warnOil, ...) are
 * shared with the Artura looks and left out here. "mKeepStrip" stands in for M8 Cluster's "keepStrip" (hud.js ALIAS):
 * the Artura looks' own "keepStrip" means the opposite default.
 */
module.exports = {
 "hudLayout": {
  "key": "hudLayout",
  "label": "Theme (when not by drive mode)",
  "type": "choice",
  "default": "m8",
  "options": [
   [
    "off",
    "Off (BMW's own cluster)"
   ],
   [
    "m8",
    "M8"
   ],
   [
    "r8",
    "R8 style"
   ]
  ]
 },
 "byMode": {
  "key": "byMode",
  "label": "Change with SPORT / COMFORT / ECO PRO",
  "type": "bool",
  "default": true
 },
 "inComfort": {
  "key": "inComfort",
  "label": "In Comfort",
  "type": "choice",
  "default": "m8",
  "options": [
   [
    "off",
    "Off (BMW's own cluster)"
   ],
   [
    "m8",
    "M8"
   ],
   [
    "r8",
    "R8 style"
   ]
  ]
 },
 "inSport": {
  "key": "inSport",
  "label": "In Sport",
  "type": "choice",
  "default": "m8",
  "options": [
   [
    "off",
    "Off (BMW's own cluster)"
   ],
   [
    "m8",
    "M8"
   ],
   [
    "r8",
    "R8 style"
   ]
  ]
 },
 "inEco": {
  "key": "inEco",
  "label": "In Eco Pro",
  "type": "choice",
  "default": "m8",
  "options": [
   [
    "off",
    "Off (BMW's own cluster)"
   ],
   [
    "m8",
    "M8"
   ],
   [
    "r8",
    "R8 style"
   ]
  ]
 },
 "m8Left": {
  "key": "m8Left",
  "label": "M8: left side",
  "type": "choice",
  "default": "tyres",
  "reset": 1,
  "options": [
   [
    "tyres",
    "Tire pressures, as on the M8"
   ],
   [
    "readouts",
    "Four readouts (boost, coolant, oil, intake)"
   ]
  ]
 },
 "hideDriveMode": {
  "key": "hideDriveMode",
  "label": "Hide BMW's drive mode words",
  "type": "bool",
  "default": true
 },
 "hideStripInfo": {
  "key": "hideStripInfo",
  "label": "R8: hide BMW's time, range and outside temp",
  "type": "bool",
  "default": true
 },
 "mapInTheme": {
  "key": "mapInTheme",
  "label": "Waze map inside the look",
  "type": "bool",
  "default": false
 },
 "tempUnits": {
  "key": "tempUnits",
  "label": "Temperature",
  "type": "choice",
  "default": "speed",
  "options": [
   [
    "speed",
    "Match Units"
   ],
   [
    "c",
    "°C"
   ],
   [
    "f",
    "°F"
   ]
  ]
 },
 "pressureUnits": {
  "key": "pressureUnits",
  "label": "Pressure",
  "type": "choice",
  "default": "speed",
  "options": [
   [
    "speed",
    "Match Units"
   ],
   [
    "bar",
    "bar"
   ],
   [
    "psi",
    "psi"
   ]
  ]
 },
 "shiftLight": {
  "key": "shiftLight",
  "label": "Shift light (the tach flashes red)",
  "type": "bool",
  "default": true
 },
 "shiftAt": {
  "key": "shiftAt",
  "label": "Shift lights from",
  "type": "number",
  "unit": "rpm",
  "default": 3000,
  "steps": [
   3000,
   3500,
   4000,
   4500,
   5000,
   5500,
   6000,
   6500,
   7000
  ]
 },
 "shiftCue": {
  "key": "shiftCue",
  "label": "Shift lights",
  "type": "choice",
  "default": "countin",
  "options": [
   [
    "countin",
    "Count in, by how fast the revs climb"
   ],
   [
    "rpm",
    "Fixed rpm band, as before"
   ]
  ]
 },
 "smartTemps": {
  "key": "smartTemps",
  "label": "Show temperatures only when they matter",
  "type": "bool",
  "default": false
 },
 "showBoost": {
  "key": "showBoost",
  "label": "Show boost",
  "type": "bool",
  "default": true
 },
 "vetroCamTach": {
  "key": "vetroCamTach",
  "label": "Tach size with driver camera (Apex, Circuit, Vetro)",
  "type": "choice",
  "default": "large",
  "options": [
   [
    "large",
    "Large"
   ],
   [
    "medium",
    "Medium"
   ],
   [
    "small",
    "Small (most room for the camera)"
   ]
  ]
 },
 "holiday": {
  "key": "holiday",
  "reset": 1,
  "label": "Holiday editions",
  "type": "choice",
  "default": "off",
  "options": [
   [
    "auto",
    "Auto, by the date"
   ],
   [
    "off",
    "Off"
   ],
   [
    "xmas",
    "Christmas"
   ],
   [
    "thanks",
    "Thanksgiving"
   ],
   [
    "newyear",
    "New Year"
   ],
   [
    "july4",
    "Fourth of July"
   ]
  ]
 },
 "warnBoost": {
  "key": "warnBoost",
  "label": "Boost warning",
  "type": "number",
  "unit": "bar",
  "default": 0,
  "steps": [
   0,
   0.8,
   1.0,
   1.2,
   1.4,
   1.6,
   1.8,
   2.0
  ]
 },
 "warnOilP": {
  "key": "warnOilP",
  "label": "Low oil pressure warning",
  "type": "number",
  "unit": "bar",
  "default": 0,
  "steps": [
   0,
   0.5,
   0.7,
   1.0,
   1.3,
   1.5,
   2.0
  ]
 },
 "gFlipLat": {
  "key": "gFlipLat",
  "label": "G-meter: swap left / right",
  "type": "bool",
  "default": false
 },
 "gFlipLong": {
  "key": "gFlipLong",
  "label": "G-meter: brake on top",
  "type": "bool",
  "default": false
 },
 "gRange": {
  "key": "gRange",
  "label": "G-meter range",
  "type": "choice",
  "default": 1.2,
  "options": [
   [
    0.8,
    "0.8 g"
   ],
   [
    1.0,
    "1.0 g"
   ],
   [
    1.2,
    "1.2 g"
   ],
   [
    1.5,
    "1.5 g"
   ],
   [
    2.0,
    "2.0 g"
   ]
  ]
 },
 "gTrail": {
  "key": "gTrail",
  "label": "G-meter trail",
  "type": "choice",
  "default": 2,
  "options": [
   [
    0,
    "Off"
   ],
   [
    1,
    "1 s"
   ],
   [
    2,
    "2 s"
   ],
   [
    4,
    "4 s"
   ]
  ]
 },
 "nightDim": {
  "key": "nightDim",
  "label": "Night colours",
  "type": "choice",
  "default": "auto",
  "options": [
   [
    "auto",
    "Auto (dimmer after sunset)"
   ],
   [
    "off",
    "Off"
   ]
  ]
 },
 "backdrops": {
  "key": "backdrops",
  "label": "Backgrounds (all themes; off: black)",
  "type": "bool",
  "default": true
 },
 "circuitColor": {
  "key": "circuitColor",
  "label": "Dial colour (Circuit)",
  "type": "choice",
  "default": "red",
  "options": [
   [
    "red",
    "Red"
   ],
   [
    "yellow",
    "Yellow"
   ],
   [
    "blue",
    "Blue"
   ]
  ]
 },
 "circuitMap": {
  "key": "circuitMap",
  "label": "Right dial with the map up (Circuit)",
  "type": "choice",
  "default": "map",
  "options": [
   [
    "map",
    "Waze map"
   ],
   [
    "tyres",
    "Tire pressures"
   ]
  ]
 },
 "viaggioFace": {
  "key": "viaggioFace",
  "label": "Tach colour (Viaggio)",
  "type": "choice",
  "default": "yellow",
  "options": [
   [
    "yellow",
    "Yellow"
   ],
   [
    "white",
    "White"
   ],
   [
    "silver",
    "Silver"
   ],
   [
    "red",
    "Red"
   ],
   [
    "black",
    "Black"
   ]
  ]
 },
 "rossoBg": {
  "key": "rossoBg",
  "label": "Background (Rosso)",
  "type": "choice",
  "default": "carbon",
  "options": [
   [
    "carbon",
    "Red carbon"
   ],
   [
    "dark",
    "Dark carbon"
   ],
   [
    "plain",
    "Plain"
   ]
  ]
 },
 "gialloFace": {
  "key": "gialloFace",
  "label": "Tach colour (Giallo)",
  "type": "choice",
  "default": "yellow",
  "options": [
   [
    "yellow",
    "Yellow"
   ],
   [
    "red",
    "Red"
   ],
   [
    "silver",
    "Silver"
   ],
   [
    "dark",
    "Gunmetal"
   ]
  ]
 },
 "gialloLeft": {
  "key": "gialloLeft",
  "label": "Left side (Giallo)",
  "type": "choice",
  "default": "pod",
  "options": [
   [
    "pod",
    "Round panel"
   ],
   [
    "full",
    "Full left side"
   ]
  ]
 },
 "gialloRight": {
  "key": "gialloRight",
  "label": "Right panel (Giallo)",
  "type": "choice",
  "default": "gauges",
  "options": [
   [
    "gauges",
    "Gauges"
   ],
   [
    "tires",
    "Tires"
   ]
  ]
 },
 "gialloBg": {
  "key": "gialloBg",
  "label": "Background (Giallo)",
  "type": "choice",
  "default": "carbon",
  "options": [
   [
    "carbon",
    "Carbon"
   ],
   [
    "spot",
    "Spotlight"
   ],
   [
    "plain",
    "Plain"
   ]
  ]
 },
 "vetroDial": {
  "key": "vetroDial",
  "label": "Dial colour (Vetro)",
  "type": "choice",
  "default": "black",
  "options": [
   [
    "black",
    "Black"
   ],
   [
    "red",
    "Red"
   ],
   [
    "yellow",
    "Yellow"
   ]
  ]
 },
 "vetroRev": {
  "key": "vetroRev",
  "label": "Rev display (Vetro)",
  "type": "choice",
  "default": "needle",
  "options": [
   [
    "needle",
    "Needle"
   ],
   [
    "ladder",
    "Lit ladder"
   ]
  ]
 },
 "vetroRight": {
  "key": "vetroRight",
  "label": "Right panel (Vetro)",
  "type": "choice",
  "default": "tyres",
  "options": [
   [
    "tyres",
    "Tires"
   ],
   [
    "tuning",
    "Tuning (AFR, HPFP, timing, knock)"
   ]
  ]
 },
 "vetroBright": {
  "key": "vetroBright",
  "label": "Brighter look (Vetro)",
  "type": "bool",
  "default": false
 },
 "vetroPeak": {
  "key": "vetroPeak",
  "label": "Peak boost (Vetro, Aero)",
  "type": "bool",
  "default": true
 },
 "vetroHv": {
  "key": "vetroHv",
  "label": "HV battery gauge (Vetro, Hexa, Giallo; plug-in hybrids)",
  "type": "bool",
  "default": false
 },
 "aeroBackdrop": {
  "key": "aeroBackdrop",
  "label": "Background (Aero)",
  "type": "choice",
  "default": "navy",
  "options": [
   [
    "navy",
    "Deep navy"
   ],
   [
    "carbon",
    "Carbon"
   ],
   [
    "metal",
    "Brushed metal"
   ]
  ]
 },
 "apexBackdrop": {
  "key": "apexBackdrop",
  "label": "Background (Apex)",
  "type": "choice",
  "default": "red",
  "options": [
   [
    "red",
    "Red glow at the sides"
   ],
   [
    "carbon",
    "Carbon, lit from the tach"
   ]
  ]
 },
 "tachResponse": {
  "key": "tachResponse",
  "label": "Tach response",
  "type": "choice",
  "default": "shift",
  "options": [
   [
    "shift",
    "Predictive with gear shifts (the revs move as the gear changes)"
   ],
   [
    "predict",
    "Predictive (ahead of the car's readings)"
   ],
   [
    "quick",
    "Quick"
   ],
   [
    "instant",
    "Instant (may flicker at idle)"
   ],
   [
    "smooth",
    "Smooth (as BMW's)"
   ]
  ]
 },
 "gearStyle": {
  "key": "gearStyle",
  "label": "Gear (Apex, Veloce)",
  "type": "choice",
  "default": "outline",
  "options": [
   [
    "outline",
    "Outlined"
   ],
   [
    "solid",
    "Solid"
   ]
  ]
 },
 "gearSource": {
  "key": "gearSource",
  "label": "Gear display",
  "type": "choice",
  "default": "car",
  "options": [
   [
    "car",
    "From the gearbox (BMW's signal)"
   ],
   [
    "quick",
    "Quick (worked out from speed and revs)"
   ]
  ]
 },
 "tachSpeed": {
  "key": "tachSpeed",
  "label": "Speed in the tach (Apex)",
  "type": "bool",
  "default": true
 },
 "readingsCheck": {
  "key": "readingsCheck",
  "label": "Readings check (shows readings a second and the longest waits on the status line)",
  "type": "bool",
  "default": false
 },
 "dialGlow": {
  "key": "dialGlow",
  "label": "R8: glow round the gear",
  "type": "choice",
  "default": "off",
  "options": [
   [
    "off",
    "Off"
   ],
   [
    "red",
    "Red"
   ],
   [
    "white",
    "White"
   ]
  ]
 },
 "leftStyle": {
  "key": "leftStyle",
  "label": "Left side (Apex)",
  "type": "choice",
  "default": "gauges",
  "options": [
   [
    "bars",
    "Bars"
   ],
   [
    "gauges",
    "Gauges"
   ]
  ]
 },
 "leftTop": {
  "key": "leftTop",
  "label": "Left gauge, top (Apex, Circuit, Aero)",
  "type": "choice",
  "default": "boost",
  "options": [
   [
    "boost",
    "Boost"
   ],
   [
    "oil",
    "Oil temp"
   ],
   [
    "intake",
    "Intake temp"
   ],
   [
    "oilP",
    "Oil pressure"
   ],
   [
    "coolant",
    "Water temp"
   ]
  ]
 },
 "leftBottom": {
  "key": "leftBottom",
  "label": "Left gauge, bottom (Apex, Circuit, Aero)",
  "type": "choice",
  "default": "oil",
  "options": [
   [
    "boost",
    "Boost"
   ],
   [
    "oil",
    "Oil temp"
   ],
   [
    "intake",
    "Intake temp"
   ],
   [
    "oilP",
    "Oil pressure"
   ],
   [
    "coolant",
    "Water temp"
   ]
  ]
 },
 "gaugeFill": {
  "key": "gaugeFill",
  "label": "Gauge fill (Apex, left side Gauges)",
  "type": "choice",
  "default": "striped",
  "options": [
   [
    "striped",
    "Striped"
   ],
   [
    "solid",
    "Solid"
   ]
  ]
 },
 "rightPanel": {
  "key": "rightPanel",
  "label": "Right side (Apex)",
  "type": "choice",
  "default": "performance",
  "options": [
   [
    "performance",
    "Performance (G-meter)"
   ],
   [
    "tyres",
    "Tire pressure"
   ],
   [
    "power",
    "Horsepower & torque"
   ]
  ]
 },
 "badge": {
  "key": "badge",
  "label": "Badge",
  "type": "choice",
  "default": "M340i",
  "options": [
   [
    "none",
    "None"
   ],
   [
    "128ti",
    "128ti"
   ],
   [
    "M135i",
    "M135i"
   ],
   [
    "228i",
    "228i"
   ],
   [
    "230i",
    "230i"
   ],
   [
    "M235i",
    "M235i"
   ],
   [
    "M240i",
    "M240i"
   ],
   [
    "320i",
    "320i"
   ],
   [
    "330i",
    "330i"
   ],
   [
    "330e",
    "330e"
   ],
   [
    "M340i",
    "M340i"
   ],
   [
    "430i",
    "430i"
   ],
   [
    "M440i",
    "M440i"
   ],
   [
    "i4 eDrive40",
    "i4 eDrive40"
   ],
   [
    "i4 M50",
    "i4 M50"
   ],
   [
    "530i",
    "530i"
   ],
   [
    "530e",
    "530e"
   ],
   [
    "540i",
    "540i"
   ],
   [
    "545e",
    "545e"
   ],
   [
    "M550i",
    "M550i"
   ],
   [
    "i5 M60",
    "i5 M60"
   ],
   [
    "740i",
    "740i"
   ],
   [
    "760i",
    "760i"
   ],
   [
    "i7 M70",
    "i7 M70"
   ],
   [
    "840i",
    "840i"
   ],
   [
    "M850i",
    "M850i"
   ],
   [
    "X1 M35i",
    "X1 M35i"
   ],
   [
    "X2 M35i",
    "X2 M35i"
   ],
   [
    "X3 30i",
    "X3 30i"
   ],
   [
    "X3 M40i",
    "X3 M40i"
   ],
   [
    "X3 M50",
    "X3 M50"
   ],
   [
    "X4 M40i",
    "X4 M40i"
   ],
   [
    "X5 40i",
    "X5 40i"
   ],
   [
    "X5 M60i",
    "X5 M60i"
   ],
   [
    "X6 M60i",
    "X6 M60i"
   ],
   [
    "X7 M60i",
    "X7 M60i"
   ],
   [
    "XM",
    "XM"
   ],
   [
    "Z4 30i",
    "Z4 30i"
   ],
   [
    "Z4 M40i",
    "Z4 M40i"
   ],
   [
    "i4",
    "i4"
   ],
   [
    "i5",
    "i5"
   ],
   [
    "i7",
    "i7"
   ],
   [
    "iX",
    "iX"
   ],
   [
    "iX M60",
    "iX M60"
   ],
   [
    "M2",
    "M2"
   ],
   [
    "M3",
    "M3"
   ],
   [
    "M4",
    "M4"
   ],
   [
    "M5",
    "M5"
   ],
   [
    "M8",
    "M8"
   ],
   [
    "X3 M",
    "X3 M"
   ],
   [
    "X4 M",
    "X4 M"
   ],
   [
    "X5 M",
    "X5 M"
   ],
   [
    "X6 M",
    "X6 M"
   ],
   [
    "B3",
    "B3"
   ],
   [
    "B4",
    "B4"
   ],
   [
    "B5",
    "B5"
   ],
   [
    "B8",
    "B8"
   ],
   [
    "XB7",
    "XB7"
   ],
   [
    "XD3",
    "XD3"
   ]
  ]
 },
 "badgeBMW": {
  "key": "badgeBMW",
  "label": "BMW lettering on the badge",
  "type": "bool",
  "default": false,
  "reset": 1
 },
 "mKeepStrip": {
  "key": "mKeepStrip",
  "label": "Leave BMW's bottom strip as it is",
  "type": "bool",
  "default": true,
  "reset": 1
 }
};
