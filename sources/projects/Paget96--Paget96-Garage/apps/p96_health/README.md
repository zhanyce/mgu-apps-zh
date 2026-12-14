# 车机健康面板（简中）

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

本目录提供简体中文适配。

# Health

Part of [Paget96 Garage](../../README.md) by Danijel Markov (Paget96), id `p96_health`.


One look at the whole car: what the control units have stored, how the 12 V battery really is, what service
is due, whether a tyre is losing air, the fluids, and one score from 0 to 100 that sums it up. Every fault scan
is kept, so you see when a fault came and went. Save a report before you clear faults, and show the whole thing
to your mechanic as a QR code that any phone camera reads.

Health shows only what your car reports: a page, card, chart line, setting or button appears once your car
answers it (found the first time, remembered for that car). A car without tyre pressure sensors has no Tyres page,
and only the service items the car itself can reset get a Reset. The screenshots use demo data (Demo data On, so the header shows the amber DEMO pill and every card says DEMO), which shows everything.

![Health working](../../docs/media/p96_health/demo.gif)

| Page | Screenshot |
|---|---|
| Overview: the score and six checks | ![](../../docs/media/p96_health/overview.png) |
| Faults by unit: fault memory | ![](../../docs/media/p96_health/faults.png) |
| Faults: info memory | ![](../../docs/media/p96_health/faults-info.png) |
| Faults: permanent emission faults | ![](../../docs/media/p96_health/faults-permanent.png) |
| Faults: one unit | ![](../../docs/media/p96_health/faults-unit.png) |
| Faults: details and freeze frame | ![](../../docs/media/p96_health/fault-details.png) |
| Faults: history (every scan kept) | ![](../../docs/media/p96_health/faults-history.png) |
| Faults: readiness (engine light and emission monitors) | ![](../../docs/media/p96_health/faults-readiness.png) |
| Clear faults: the confirmation (the engine unit not ticked) | ![](../../docs/media/p96_health/clear.png) |
| Clear faults: the engine unit ticked, with its warning | ![](../../docs/media/p96_health/clear-engine.png) |
| Clear faults: what came back | ![](../../docs/media/p96_health/cleared.png) |
| Battery: resting voltage, start dip, charge, 14 nights | ![](../../docs/media/p96_health/battery.png) |
| Charging: the voltage with what it says, battery and alternator current, battery temperature, standing and driving per mode, tips and problems | ![](../../docs/media/p96_health/charging.png) |
| Service: the car's items, our intervals, your parts | ![](../../docs/media/p96_health/service.png) |
| Service: add a part | ![](../../docs/media/p96_health/service-add.png) |
| Service: reset one of the car's items | ![](../../docs/media/p96_health/service-reset.png) |
| Tyres: pressures and the 4 week trend | ![](../../docs/media/p96_health/tyres.png) |
| Fluids: levels and warm-up | ![](../../docs/media/p96_health/fluids.png) |
| Engine: a bar per cylinder (misfires, rough running, ignition), knock, camshafts, lambda, rail | ![](../../docs/media/p96_health/engine.png) |
| Misfires: each one with its cylinder, revs, load and gear, over many drives | ![](../../docs/media/p96_health/misfires.png) |
| History: score over 12 weeks, what changed | ![](../../docs/media/p96_health/history.png) |
| Share: the report as a QR code | ![](../../docs/media/p96_health/share.png) |
| A reminder when something is due | ![](../../docs/media/p96_health/reminder.png) |
| Info popup (every card has an (i)) | ![](../../docs/media/p96_health/popup.png) |
| How to use | ![](../../docs/media/p96_health/help.png) |
| Settings | ![](../../docs/media/p96_health/settings.png) |

Every card's info popup is in [../../docs/media/p96_health/popups/](../../docs/media/p96_health/popups/).

**What it reads from the car.** From the car's own broadcasts: engine speed, oil and coolant temperature, the
12 V charge the battery sensor reports, the speed (Health counts the km it sees), the tyre pressures, the
service list the cluster shows, and the Check Control messages (from the cluster's own list on a car whose head unit has no
Check Control service). Over the head unit's diagnostic link, only while
Health's screen is shown: the fault memory and info memory of every unit, the engine's permanent emission faults,
while the Charging page is shown the battery sensor's current (5852) and temperature (5854) and the alternator's current (4604) every 2 s, a fault's freeze frame when you open it, the 12 V voltage (from the engine unit, or the gearbox or high-voltage battery unit on cars that have it only there), and
from the engine unit the oil level and the km on the
oil and spark plugs. While the Faults page is shown, the engine unit's OBD readiness (service 01, PID 01 and, when the
car answers it, PID 41 for this drive): the engine light and each emission monitor the car has, ready or not. Nothing is read in the background over the diagnostic link.
After each scan the Faults page says what is new, back, failed again or gone since the previous scan; a unit that
did not answer both times is left out, so its faults never look gone.

**What it writes, and only these two.** Both only when you tap and confirm, with the engine off and the ignition on,
never by themselves:

- **Clear faults** empties the fault memory of the units you tick (UDS 14 FF FF FF to each of them, never to all
  units at once), the way a workshop tester does. Every unit with a fault is ticked for you except the engine unit
  (DME): it needs its own tick, also with "All but the engine". Clearing it also sets the OBD readiness monitors
  (catalyst, oxygen sensors, misfire, fuel system and the others) back to not ready and erases its freeze frames;
  they come back only after a drive cycle, so an emissions test can fail until then. The dialog says so as soon as
  the engine unit is ticked. The learned adaptations (fuel trims, throttle, knock) are a separate function and
  should not be cleared by this (not yet checked on a car). Health saves the full report first. Info memory (its own clear, below) and
  permanent emission faults stay. Afterwards it scans again and shows which faults came back at once: their cause
  is still there; after an engine unit clear it says the readiness was reset and opens Faults, Readiness on a tap.
  History notes the clear and each monitor that is ready again.
- **Clear info** (on the Info memory tab) empties the info memory of the units you tick, the same way: UDS 31 01
  0F 06 (RoutineControl, the routine BMW calls ClearSecondaryDTCMemory) to each ticked unit, in the default session,
  never to all units at once; the engine unit needs its own tick. The engine must stay off, the report is saved
  first. Info memory entries are notes the units keep, not faults; many come back after a few drives. A unit that
  has no such routine answers so, and the dialog names it. The fault memory, the readiness and the freeze frames
  are not touched. Not yet tried on a car.
- **Describe faults** (shown when a fault has no words yet) downloads the words for the faults' units from the
  Garage's own pages (paget96.github.io/Paget96-Garage/faults/<unit>.json), only when you tap it and confirm. It
  needs the internet: the MGU Store's uplink installed and connected, for example to a phone's hotspot (the app asks
  for it with "mguInternet"). Nothing about the car is sent, not even the codes; the words are kept on the head unit
  for when it is offline. Codes not in the list yet are named; they are added as they turn up.
- **Reset a service item** (oil, front or rear brakes, brake fluid, vehicle check) in the instrument cluster, the
  workshop's own CBS reset, and only when the cluster itself says the item may be reset now. Afterwards the item is
  read again.

**Limits.**

- The 12 V resting voltage has no broadcast signal, so Health reads it the first time you open it after the car
  slept for 3 hours or more, with the engine off. A night you do not open Health has no reading.
- The dip at start is measured only when you start the engine with Health open.
- Fault texts: the car keeps none and BMW's text tables are not ours to share, so a fault Health has no words for
  shows its code and unit: look it up by both.
- Coolant and washer fluid have only a low warning in the car, no level.
- Readiness is read only, and never lowers the score: not ready after a clear is normal. It is read only while the
  Faults page is shown, so History notes a monitor ready again when Health next sees it, not the moment it finished.
- Air filter, gearbox oil and coolant are counted from when you mark them done on the Service page.
- Health cannot put up a notification on the screen: reminders show on its home-screen widget and once when you
  open the app.
- If the engine unit stops answering, the Engine page says so in amber and keeps its last values; Health asks it
  again every few seconds. An engine unit asleep when Health opens never hides the Engine or Drive check page: a
  value counts as missing only when the unit answers without it (`lib/live.js`).
- Misfires are written down only while Health is open and the engine runs (revs, load, gear and coolant are those of
  the reading a few seconds later at most). What the engine unit counted while Health was closed is listed by number
  only, and is a minimum where the unit starts its count again at every engine start. The last 400 are kept.
- The Drive check's Found card starts with one plain sentence per unit Health reads from: how fast it answers (late
  above 0.7 s a question on average, over its last 20 questions), how many questions it left unanswered, and values
  that cannot be right at all (a mixture far off lambda 1 on a warm petrol engine under load, boost at idle, oil cold
  with the coolant hot or the reverse, intake air much colder than outside, fuel pressure below half the engine's
  lowest, a value exactly the same for 90 s while the revs moved). Each needs three moments 8 s apart before it is
  said. The limits are estimates, not BMW figures.
- Before those lines, what the car sends by itself and does not agree with itself (`buscheck.js`, no request to any
  unit): the revs per km/h in the gear the gearbox reports, learned after 20 s steady and judged, both above 30 km/h and
  1 200 rpm (more than 6 % off for 3 s: a slipping clutch or converter, or a wrong revs or speed signal); the forward
  g against the change of speed over 2 s above 20 km/h (0.15 g apart three windows in a row; a steep hill does this
  too); the oil or coolant jumping more than 15 °C between two readings, or the oil still more than 30 °C under a warm
  coolant after 20 min; the outside temperature jumping more than 5 °C within 2 s; the forward g quiet for five times
  its usual gap while the speed changed. Each needs three moments 8 s apart and says that two values disagree, never
  which one is wrong. The gears learned are kept for the next drive. The limits are estimates, not BMW figures.
- Units (Metric, Metric with psi, Mph with °C, Imperial) are shared with the other Garage apps (`lib/units.js`): tyre pressures and
  temperatures, the oil temperature, the warm-up chart and every distance (service items, your intervals, where a fault
  was seen, the report) follow the choice. The interval steppers in a service item's dialog stay in km (500 km steps); Settings offers the engine oil intervals in 1000 km steps, and a value set in between in the dialog is kept.
- After a head unit flash or a partial coding restore the head unit can report B7F87B (its audio coding does not
  match the amplifier) and B7F500 (the microphone calibration is lost); Health names both, and a clear does not cure
  them. Others report that a flash also wipes the head unit's coding and deletes Digital Key pairings, and that a
  restore of the saved coding (NCD) with E-Sys is more reliable than a partial restore. Health never flashes or codes.
- Tested on the PC preview with demo data only. iDrive 7 and iDrive 8 (iDrive 8 is not tried on a car yet).

**Works with.** Every BMW with the MGU Store on an iDrive 7 or iDrive 8 head unit. The Engine page has one bar for each of the car's
cylinders, as many as its engine unit lists (3, 4, 6 or 8); a V8's two banks side by side, bank 2's ignition from its
second engine unit. An engine unit that refuses BMW's misfire counters is asked for the standard on-board monitors instead
(the misfires of this drive). Petrol: misfires, rough running, ignition angle, knock control, the camshafts, lambda and the rail
pressure. Diesel: rough running and the rail pressure on its own scale (up to about 2 700 bar), glow plugs, fuel
filter and AdBlue among the service parts, no spark plug interval, the diesel readiness monitors. Plug-in hybrid
(and start-stop): the Drive check and the warm-up go on through the engine's stops in one drive; a drive ends once
the engine is off and the car has stood still for three minutes. Electric: no Engine page and no engine items in Service. Settings, Demo car shows each layout.

| Car | Screenshot |
|---|---|
| V8: misfires per cylinder, bank 1 and bank 2 | ![](../../docs/media/cars/health-engine-s63-v8.png) |
| Six cylinders: rough running | ![](../../docs/media/cars/health-engine-b58.png) |
| Diesel: rough running and the rail pressure | ![](../../docs/media/cars/health-engine-b57-diesel.png) |

**Settings.** The Display block (the same in every Paget96 Garage app): Renderer, Frame rate (Auto by default: 60 fps while you touch or the page moves, 30 otherwise; 15, 30 or 60 always),
Theme, Follow ambient lighting, Colour and Units (shared by every Garage app), Demo data (Off or On, Off by default; while it is on the header says DEMO, tap it to turn it off), and while the demo runs Demo car (B48, B58, S58, S63 V8, B57 diesel, PHEV or EV). Then Health's own: Nightly battery check (on or off), Battery warning at (the
resting voltage that counts as low, 12.4 V by default), Tyre warning at (how much lower than the other three a tyre
may be, 0.1 bar), Units, Our intervals (strict or as the car), and the interval of each of our items (engine oil,
spark plugs, air filter, gearbox oil, coolant), which you can also change by tapping the item on the Service page.

**Send a report** sits in Settings, About, and How to use explains it: a QR code that your phone opens as
a filled-in GitHub issue, after a screen that shows every line it carries ([Send a report](../../README.md#send-a-report)).

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/drive-check.gif" width="400" alt="Drive check"></td>
<td><b>1. Drive check</b><br><br>While you drive with Health open it compares what must agree: the cylinders with each other, the mixture, camshafts, fuel pressure and boost with their targets, the charging, the cooling, the gearbox and the tyres.<br><br>A finding only after it comes back three times, in plain words, with where and how often.<br><br><b>Reads only. It learns your own car's normal.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/misfires.gif" width="400" alt="Misfires"></td>
<td><b>2. Misfires</b><br><br>Misfires keeps every misfire Health saw, over many drives: which cylinder, when, and what the engine was doing.<br><br>On the left, the last 90 days per cylinder and what they have in common; on the right, each one.<br><br><b>Shown on engines whose engine unit counts misfires per cylinder.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/read-the-score.gif" width="400" alt="Read the score"></td>
<td><b>3. Read the score</b><br><br>The score sums up six checks, 100 is a car with nothing to look at. Green is fine, amber means look at it soon, red now.<br><br>Tap any card for what it checks and why. A stored fault lowers the score a little, an active one a lot.<br><br>Health reads the car only while this app is open.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/faults-stored-or-active.gif" width="400" alt="Faults: stored or active"></td>
<td><b>4. Faults: stored or active</b><br><br>Health reads every unit's fault memory when you open it. Stored faults happened; active ones are failing now.<br><br>Save report first, then Clear faults empties the fault memory of the units you tick, with the engine off. What comes back at once is still there.<br><br><b>Clear only with the engine off and the ignition on.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/readiness-after-a-clear.gif" width="400" alt="Readiness after a clear"></td>
<td><b>5. Readiness after a clear</b><br><br>The engine unit is never ticked for you in Clear faults: clearing it also sets the emission readiness monitors back to not ready and erases its freeze frames, and an emissions test can fail until a drive cycle has finished them.<br><br>Faults, Readiness shows each monitor; History notes when they are ready again.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/the-12-v-battery.gif" width="400" alt="The 12 V battery"></td>
<td><b>6. The 12 V battery</b><br><br>Open Health before you start the engine after the car has slept: that reading is the resting voltage, the honest measure of the battery.<br><br>One a night makes the 14 night chart.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/own-service-items.gif" width="400" alt="Own service items"></td>
<td><b>7. Own service items</b><br><br>Service shows the car's list, our stricter intervals and your own parts for the next service.<br><br>Tap a car item to reset it after the work was done, with the engine off.<br><br><b>Reset only after the work was done.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/share-with-your-mechanic.gif" width="400" alt="Share with your mechanic"></td>
<td><b>8. Share with your mechanic</b><br><br>Share shows a QR code with the whole report as plain text. Any phone camera reads it.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/the-engine-per-cylinder.gif" width="400" alt="The engine, per cylinder"></td>
<td><b>9. The engine, per cylinder</b><br><br>Engine shows a bar for each of the car's cylinders, as many as its engine unit lists (3, 4, 6 or 8; a V8's two banks side by side): misfires, rough running and, on a petrol, the ignition angle. Beside it the knock control, the camshafts, lambda and the fuel rail.<br><br>A diesel shows rough running and the rail with its own scale; glow plugs, DPF and AdBlue are in Service and in Exhaust. An electric car has no Engine page.<br><br><b>Read only while the Engine page is shown.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/what-the-car-must-report.gif" width="400" alt="What the car must report"></td>
<td><b>10. What the car must report</b><br><br>Health reads the fault memories, the battery and the oil level over the head unit's diagnostic link, only while its screen is shown. Tyres, charge, temperatures, Check Control and the service list come from the car's own broadcasts.<br><br>A car that does not send something shows it as --.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/demo-data.gif" width="400" alt="Demo data"></td>
<td><b>11. Demo data</b><br><br>Demo data shows sample values, so every page can be seen without a car. It is Off unless you turn it on in Settings, Display: Paget96 Garage never turns it on by itself.<br><br>While it is on, the pill top right says DEMO in amber where LIVE sits, and every card says DEMO. Tap the DEMO pill (or press the knob on it) and the car's own values are back at once. Demo car, in Settings while the demo is on, picks the engine the samples show.<br><br><b>Demo Off and no answer from the car yet: the pill says WAIT and the cards stay empty.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/send-a-report.gif" width="400" alt="Send a report"></td>
<td><b>12. Send a report</b><br><br>Something wrong, or a value missing? Settings, Send a report. First a screen shows every line that goes in: the app and its version, iDrive and firmware, the engine as the app found it, your changed settings and the last warnings and errors of the app. No location, nothing about your phone, and the VIN only if you tick it.<br><br>Then a QR code: scan it with your phone camera, sign in to GitHub (free), check the text and press Submit. The car needs no internet and no account, and every report helps us fix things faster.<br><br><b>Nothing is sent until you press Submit on your phone.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_health/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>13. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
