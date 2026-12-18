# 车机电驱数据（简中）

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

本目录提供简体中文适配。

# Electric

The high-voltage battery of a plug-in hybrid or an electric car, and a mild hybrid's 48 V battery. Electric is new:
it is in the Store for iDrive 7 and iDrive 8, and has not been tried on a car yet. Report what you see with Send a
report in its Settings.

| Page | What it shows |
|---|---|
| Range | The charge (with where a hybrid's engine starts), the electric range learned from your driving per speed and outside temperature (an estimate with its spread until then), what the climate costs, the energy in the battery and its health, the last charge or, while charging, the power going in and the time to the charge target |
| Drives | Each drive's electric and engine km, the engine's starts (and cold starts, with the oil and coolant at each), the battery's energy, regen and the cost; today and the last 7 days |
| Efficiency | kWh per 100 km of each of the last 30 days, the cost per 100 km from your prices, the cheapest and dearest drive; a hybrid's fuel in the tank (days since the last refuel, litres a month) |
| Energy | The battery's power now and the last two minutes, this drive's energy and regen (and the km it is worth), where the power goes, use per speed |
| Battery | Every cell's voltage and the spread, the cells' temperature and the coolant, the health month by month, the power limits now |
| Charges | Every charge with its kWh, range and cost, this month and all time, the last 14 days, the last charge's power curve |
| 48 V | A mild hybrid's 48 V battery and its converter (identifiers not yet confirmed on a car) |

![Electric working](../../docs/media/p96_electric/electric.gif)

| Page | Plug-in hybrid | Electric car |
|---|---|---|
| Range | ![](../../docs/media/p96_electric/phev-range.png) | ![](../../docs/media/p96_electric/ev-range.png) |
| Drives | ![](../../docs/media/p96_electric/phev-drives.png) | ![](../../docs/media/p96_electric/ev-drives.png) |
| Efficiency | ![](../../docs/media/p96_electric/phev-efficiency.png) | ![](../../docs/media/p96_electric/ev-efficiency.png) |
| Energy | ![](../../docs/media/p96_electric/phev-energy.png) | ![](../../docs/media/p96_electric/ev-energy.png) |
| Battery | ![](../../docs/media/p96_electric/phev-battery.png) | ![](../../docs/media/p96_electric/ev-battery.png) |
| Charges | ![](../../docs/media/p96_electric/phev-charges.png) | ![](../../docs/media/p96_electric/ev-charges.png) |

| A mild hybrid's 48 V | While charging |
|---|---|
| ![](../../docs/media/p96_electric/mhev-48v.png) | ![](../../docs/media/p96_electric/phev-charging.png) |

The pictures show demo data.

Electric only reads, with one exception below. Nothing is asked while the car is locked and left, or parked for 3 minutes with the app unused for 10,
so the car can sleep; a charge done meanwhile shows at the next start. Other apps (Standby) get the charge, the
range and charging from Electric through a small file, so they never ask the car for them. A value the car's unit says
it does not know is not asked again for 30 minutes, and a value the car sends as its no value code (255, 65535) shows
empty, never as a number. A value with more than one identifier keeps the one that answered: for 35 seconds after
it gave a value, a miss shows no value instead of a figure from another identifier with another step, clip or layout. While Electric is not on the screen the blower is not asked for again; everything a drive
sums, the range learning, the charge log and the tank use is. A fault in one of Electric's own steps is written to the
log and the app keeps running. What Electric keeps (the range learning, the charge log, the battery health) is written to
the disk before it replaces the old file, so a car switched off right after a save keeps it whole.
When every one of the car's signals answers with an error and no charge was read, the top says NO ANSWER instead of
waiting for ever. Seat and wheel heating the car has not reported show as -- in Where the power goes, never as 0 kW,
and a speed the car stopped sending more than 5 seconds ago no longer counts as driving.

On a plug-in hybrid whose battery unit gives no charge for a minute, the Charge card shows the charge the car itself
sends (Efficiencytainment2), marked "from the car, not confirmed". It is only shown: the range learning, the charge
log and the other apps never use it, and the battery unit's own reading takes over again as soon as it answers.
A plug-in hybrid's reason for an engine start and its coasting state are only written to the log as they change,
read only and nothing shown, until their values are known.

While Electric is on the screen the battery's power moves as fast as the cluster's eDRIVE needle: the needle the car sends
by itself is fitted to the pack's own voltage and current readings while you drive on electricity, so the number is
smooth between readings. Nothing more is asked of the car for it. A car that sends no needle, a needle older than
2 seconds or a fit still learning shows the readings as before, and a flick of the needle far from the last reading
waits 1.5 seconds or the next reading.

Costs can carry a currency (Settings, Currency: RON, EUR, USD, GBP, CHF, PLN, HUF, CZK, SEK, NOK, DKK, RSD, BAM or MKD), shown with that
currency's own decimals and with price steps near its rate; set the prices again after a change. None keeps them as
before. A plug-in hybrid's drive also says how many engine starts came with charge left in the battery and how many at
the reserve.

The battery's unit is asked by one Garage app at a time: a charge or a pack voltage and current another Garage app read
in the last 3 seconds is taken instead of asking again, Electric asks only while no other Garage app is asking, and what
it reads is passed on to them. Two apps asking the same unit in turn could leave both without answers.

**The driving mode, switched for you (Settings, plug-in hybrid only).** Both are off until you turn them on, and while they
are off nothing is ever sent.

- **Battery Control at every start:** the car always starts in Hybrid. Three seconds after it is ready to drive, and only in
  the first minute, Battery Control is asked for, with the charge target set in the car's own menu. The car opens its own
  Battery Control screen then, as with the button.
- **Sport at a low charge:** when the charge is down to the level you set (20 % unless changed) and the car is in Hybrid or
  Electric, the Sport mode you chose (Sport, Individual, Sport+) is asked for. Never out of Battery Control or Sport.

The write: the car's own switch for the driving mode, interface `de.bmw.infotainment.drivingexcitement.FES`, field
`fesVehicleDynamicSwitchHMI`, the same as pressing the button. No control unit is written to and nothing is coded. Each acts
once per drive, only while the car says it is ready to drive, and only on a car that has itself reported a plug-in hybrid's
mode. The mode is read back; a request the car did not follow is sent once more, then not again on that drive. A mode the
driver picks is left alone. Another owner's X5 45e takes this switch; Paget96 Garage has not tried it on a car yet.

Units (Metric, Metric with psi, Mph with °C, Imperial) are one setting shared with the other Garage apps (`lib/units.js`): the
ranges, distances, speed bands and temperatures follow it. The electric use follows it too: kWh per 100 km, or miles per
kWh with miles. A drive's use comes from the battery's power summed over the drive's distance (a hybrid's over its
electric km), so it shows even when the car's trip computer gives none. Litres, the cost per 100 km and the Range
setting stay metric.

The range model and most identifiers come from eDrive in idrive7-apps by cauliflowermossgrape (MIT); see NOTICE.

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/what-electric-shows.gif" width="400" alt="What Electric shows"></td>
<td><b>1. What Electric shows</b><br><br>The high-voltage battery of a plug-in hybrid or an electric car: its charge, the real electric range, where the power goes, the cells, its health and every charge. On a 48 V mild hybrid its 48 V battery. Electric finds the car's system by itself (Settings: Drive system).</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/the-range-learns.gif" width="400" alt="The range learns"></td>
<td><b>2. The range learns</b><br><br>Until it has learned, the range comes from the outside temperature, with its spread. As you drive on electricity it learns what this car uses at each speed and what the climate takes per hour, and the range follows your pace.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/drives.gif" width="400" alt="Drives"></td>
<td><b>3. Drives</b><br><br>Every drive split into electric km and engine km, the engine's starts, the battery's energy, regen and the cost. Today and the last 7 days beside it.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/charging.gif" width="400" alt="Charging"></td>
<td><b>4. Charging</b><br><br>While the car charges: the power going in and the time to your target (Settings). Every charge goes into the log with its cost at your electricity price, also a charge done while the head unit slept.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/cells-and-health.gif" width="400" alt="Cells and health"></td>
<td><b>5. Cells and health</b><br><br>Every cell's voltage and the spread between the lowest and highest, the cells' temperatures, and the health month by month.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/read-only-and-the-car-sleeps.gif" width="400" alt="Read only, and the car sleeps"></td>
<td><b>6. Read only, and the car sleeps</b><br><br>Electric only reads, with one exception you turn on yourself: a plug-in hybrid's driving mode (next page). When the car is locked and left, or parked for 3 minutes with the app unused for 10, it asks nothing, so the car can sleep. A charge done meanwhile shows at the next start.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/the-mode-switched-for-you.gif" width="400" alt="The mode, switched for you"></td>
<td><b>7. The mode, switched for you</b><br><br>For a plug-in hybrid, in Settings, both off until you turn them on.<br><br>Battery Control at every start: the car always starts in Hybrid; a few seconds after it is ready to drive, Battery Control comes on with the charge target from the car's own menu.<br><br>Sport at a low charge: when the charge is down to your level, the Sport mode you chose comes on, so the engine does the work and the rest stays for later.<br><br>Each acts once per drive. A mode you pick yourself is left alone.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/thanks.gif" width="400" alt="Thanks"></td>
<td><b>8. Thanks</b><br><br>The range model and many of the battery unit's identifiers come from eDrive in idrive7-apps by cauliflowermossgrape (MIT), the electric car, drive motor and charger identifiers from the OBDb captures (CC BY-SA 4.0).</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/demo-data.gif" width="400" alt="Demo data"></td>
<td><b>9. Demo data</b><br><br>Demo data shows sample values, so every page can be seen without a car. It is Off unless you turn it on in Settings, Display: Paget96 Garage never turns it on by itself.<br><br>While it is on, the pill top right says DEMO in amber where LIVE sits, and every card says DEMO. Tap the DEMO pill (or press the knob on it) and the car's own values are back at once. Demo car, in Settings while the demo is on, picks the engine the samples show.<br><br><b>Demo Off and no answer from the car yet: the pill says WAIT and the cards stay empty.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/send-a-report.gif" width="400" alt="Send a report"></td>
<td><b>10. Send a report</b><br><br>Something wrong, or a value missing? Settings, Send a report. First a screen shows every line that goes in: the app and its version, iDrive and firmware, the engine as the app found it, your changed settings and the last warnings and errors of the app. No location, nothing about your phone, and the VIN only if you tick it.<br><br>Then a QR code: scan it with your phone camera, sign in to GitHub (free), check the text and press Submit. The car needs no internet and no account, and every report helps us fix things faster.<br><br><b>Nothing is sent until you press Submit on your phone.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_electric/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>11. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
