# Kluster

Our own instrument-cluster themes for BMW **iDrive 7** (MGU). Kluster redraws the whole 1920x720 cluster through cluster-render.

<p align="center"><img src="../../docs/images/cluster-neon.png" width="900" alt="Neon theme (bench)"></p>

## Themes

- **Neon**: a 240-degree cyan-to-magenta rev ring round a big speed, the gear inside it (red at the shift point), oil and water bars on the left, fuel and range on the right, and the clock, range and outside temperature along the bottom.
- **Glass Cockpit**: speed and rpm tapes (barber pole from the redline, magenta bug at the shift point) round a blue / brown horizon, a range tape, boost / oil / coolant dials, SHIFT / REV LIM / LOW FUEL / COLD ENG lights, a G-meter with lateral and fore-aft g, outside temperature.
- **Six Pack**: oil, coolant, speed, rpm and boost dials, a round horizon, a lateral-g inclinometer, a G-meter, six annunciator lights (SHIFT, REV LIM, LOW FUEL, COLD ENG, OIL HOT, CLT HOT), the gear with the ones either side.
- **Fighter HUD**: green lines on black: pitch ladder, flight-path marker and bank scale, speed and rpm scales with readouts, a range tape on top, g, boost, oil, coolant, gear, drive mode, outside temperature, SHIFT.

The car sends no heading, pitch or roll: the cockpit horizons move with the g-forces (accelerating right banks right, speeding up lifts the nose), and a range tape stands where an aircraft shows its heading. Dials print their numbers in the units the car is set to (km/h or mph, C or F, bar or psi).

Pick the theme on the center screen, or let it follow the SPORT / COMFORT / ECO PRO buttons (by default Neon shows in Sport, BMW's own cluster in Comfort and Eco Pro). **Off** gives the cluster back to BMW.

## Status

Checked on the PC bench only, not yet on a car. Six Pack uses 24 of cluster-render's 32 layers; with another cluster app running at the same time (Waze on Cluster), pick a lighter theme if a layer is refused.

## Credits

The drawing engine (shared/), the center-screen page and the settings are bimmer-lab's Cluster Themes 0.19.11 (MIT), https://github.com/bimmer-lab/apps. Third-party parts are listed in [NOTICE](NOTICE).
