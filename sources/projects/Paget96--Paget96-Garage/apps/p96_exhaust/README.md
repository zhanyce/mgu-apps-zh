# 车机排气状态（简中）

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

本目录提供简体中文适配。

# Exhaust

Part of [Paget96 Garage](../../README.md) by Danijel Markov (Paget96), id `p96_exhaust`.

The exhaust from the engine to the tail pipe. Exhaust shows the gas on its way with the temperatures the engine
unit reports, runs the exhaust flap with your own rules, watches the particulate filter (OPF) and its
regenerations, tells you when your drives are too short for the filter, times the catalyst warm-up after a cold
start, draws how the sound is made and what damps it, and lists what gives a better sound without changing
anything on the car. A Setup page records what your exhaust has, and the drawings follow it.

Exhaust shows only what your car reports: the Flap pages appear when the engine unit answers for an electric
flap, the filter pages when it reports soot or load, and a rule can only use a value your car sends. The
screenshots use demo data (Demo data On, so the header shows the amber DEMO pill and every card says DEMO), which shows everything.

![Exhaust working](../../docs/media/p96_exhaust/demo.gif)

| Page | Screenshot |
|---|---|
| Home: the flap in words, AUTO, OPEN, CLOSE, three live values (the app opens here) | ![](../../docs/media/p96_exhaust/home.png) |
| More, Exhaust path: engine to tail pipe, live | ![](../../docs/media/p96_exhaust/now.png) |
| Flap, Rules: a tile per rule with its switch, the top rule that holds wins | ![](../../docs/media/p96_exhaust/flap.png) |
| Flap: a car with two flaps | ![](../../docs/media/p96_exhaust/flap-two.png) |
| Flap: add a rule | ![](../../docs/media/p96_exhaust/rule-new.png) |
| Flap: change a rule, with an "and" | ![](../../docs/media/p96_exhaust/rule-edit.png) |
| Flap log: the week and every change | ![](../../docs/media/p96_exhaust/flap-log.png) |
| OPF: load, regeneration, the last five | ![](../../docs/media/p96_exhaust/opf.png) |
| OPF: regenerating now | ![](../../docs/media/p96_exhaust/opf-regen.png) |
| Filter care: short drives, ash | ![](../../docs/media/p96_exhaust/filter-care.png) |
| Cold start: the catalyst warm-up | ![](../../docs/media/p96_exhaust/cold-start.png) |
| Sound: what each part damps | ![](../../docs/media/p96_exhaust/sound.png) |
| Better sound: tips checked live | ![](../../docs/media/p96_exhaust/better-sound.png) |
| History: 8 weeks of the filter | ![](../../docs/media/p96_exhaust/history.png) |
| Setup: what your exhaust has, a choice per part as in the car's own setup | ![](../../docs/media/p96_exhaust/setup.png) |
| How the app commands the flap | ![](../../docs/media/p96_exhaust/arm.png) |
| Info popup (every card has an (i)) | ![](../../docs/media/p96_exhaust/popup.png) |
| How to use | ![](../../docs/media/p96_exhaust/help.png) |
| Settings | ![](../../docs/media/p96_exhaust/settings.png) |

Every card's info popup is in [docs/media/p96_exhaust/popups/](../../docs/media/p96_exhaust/popups/).

## The flap and its rules

AUTO lets your rules decide: an ordered list, the top rule that is switched on and
holds wins, and when none holds the car decides. A rule is "when engine speed, speed, load, gear, drive mode,
coolant temperature, time of day or exhaust temperature is above or below a value (and optionally a second
condition), then the flap OPEN, CLOSE or CAR DECIDES". Every number has a margin ("above 3 000 rpm" opens above
3 000 and closes only below 2 500), so the flap does not click at the edge. OPEN and CLOSE hold the flap; CAR
hands it back. With two flaps (a V8 with two engine units) each can be set on its own. On a plug-in hybrid its own
driving modes count: the Sport ones open with the Sport mode rule, Hybrid and Hybrid comfort leave the flap to the car,
and an "Electric modes" rule (Hybrid Eco, Electric, Electric individual: close) is added once, switched off.

## What it writes, and only this

The exhaust flap, the way upstream's
[Engine Config](https://github.com/cauliflowermossgrape/idrive7-apps/tree/main/apps/live_adjustments) does it:
BMW's own flap control on the engine unit (2F 60 FD: open at 10 %, close at 90 %, hand back), sent again every
15 s because the engine unit lets a tester's command go after about 20 s. When the engine unit answers "not now"
(for example while driving), the hold goes on and the command goes again 15 s later. It works at once, there is no arming
step; CAR hands the flap back to the car. Opening the app sends nothing by itself; a command
leaves only on a button press, a change of what your rules decide, or the car coming up with OPEN, CLOSE or AUTO
kept. What was asked, whether the engine unit took it and what was read back are shown apart, and a request is
never shown as done without the read-back: a command the car did not take shows Car decides with the reason, one it
took that could not be read back says sent, not read back. CLOSE is handed back to the car above an engine speed you set
(4 000 rpm by default) and when there is no engine speed. Disarming hands every flap back first. The flap is held
only with the engine running or the ignition on: switched off, the car gets no more commands and can sleep, and what
you picked goes again when it is on. On a car with a controlled flap its position is read after each command
(22 65 1E), shown in per cent as the car reads it and written to the app's log.
Whether the car has a flap is asked when the app is shown or armed; only a "not supported" answer counts as no flap,
a "not now" or busy answer is asked again. A car that an older version marked as having no flap after such an answer
is asked once more after the update, so its flap pages come back without a trip to Setup.

## What it reads from the car

From the car's broadcasts: engine speed, speed (Exhaust counts the km it sees),
gear, drive mode (on M cars also M Drive's engine setting, whichever changed last), coolant and outside
temperature. Every one of these is optional: a car that has none of them still installs and runs. A value the car
marks as having none (65535, or 255 for the outside temperature) or never sends shows empty, never 0; a standing
car's 0 km/h is a real value. The speed is read again every second, with the screen closed too: the km count and the
flap rules need it there. The engine speed's number moves at most every 200 ms so it does not flicker; its chart and
the gas on the drawing follow every value. A fault in one of Exhaust's timers or handlers is logged and never ends
the app. From the engine unit while Exhaust's screen is shown (with it closed and the engine running, only the
filter's soot, load and temperature and the exhaust temperature, every 5 s):
soot, ash and the load of the particulate filter, its temperature, the exhaust temperature after the catalyst (the
engine unit's model), the exhaust camshaft and the engine load; and the flap's state. A diesel's engine unit has
identifiers of its own: there Exhaust asks for the soot, ash, load and temperature of the filter, the regeneration's
status and its km counters, the standard engine load, and the pressure across the filter where the car does not
answer the standard OBD request for it (read on one G05 40d only). The soot the unit kept from the start and the end of
its last regeneration goes with the car's own Last one on the Filter page, and the filter life left that the unit counts
takes the place of the app's own estimate on the ash card (both read on the same car only). The litres in the AdBlue
tank, asked from the SCR unit and not the engine unit, go on the AdBlue card's line (not read on a car of ours yet).
On a diesel whose engine unit answers, an Engine page shows the rail pressure, the boost, the EGR valve and the air mass
a stroke, each with what the unit asks for, the injectors' quantity corrections (the largest and its cylinder, in firing
order), the fuel since the last regeneration and the km since it on a bar with the car's average and the longest the app
saw, with how many of the last regenerations were cut short. The EGR valve and the injectors are asked only on a DDE 7 or
DDE 8.3 (DDE 9 read like 8.3), found by the unit's index; a value the unit refuses is left off, never shown as 0. These
are read every 30 s, and every round while the page shows; none of them was tried on a diesel of ours yet.

On a diesel filter, what the app just read about a regeneration (running, asked by the engine unit, or none; how long it
runs, the soot, its progress and minutes left, and the estimate of km to the next one) is put in a small note other
Garage apps can read, so the HUD and the cluster can show it (`regenshare.js`). It is written only while the filter is
read, never from the demo, and an unknown state removes it; a note older than 15 s counts as nothing. Nothing is sent
to the car for it.

## Limits

- On a petrol car a regeneration is seen from the outside (the filter hot and the soot falling): the car reports no
  status Exhaust could find. The filter is watched with the app closed too, every 5 s while the engine runs, so one on
  the road is seen; one while the head unit is off or before Exhaust found the engine (opened once) is not. A petrol
  filter burns by itself in stretches: Exhaust counts a fall of 0.15 g within 15 minutes with the filter at 550 °C or
  more at some moment of it, joins stretches less than 15 minutes apart, and says "part of the soot burnt off" when more
  than half of the load is left. These figures are first guesses, not checked against a drive yet. Where the car refuses
  the filter's temperature, the exhaust's after the catalyst stands in. Such a regeneration ends when the
  filter stays under its end temperature for 30 s, so a short dip does not split it in two. Send a report carries what
  the filter did on the last three drives (soot, its largest fall, the highest temperature). On a diesel Exhaust asks for the
  engine unit's own status, the km since the last regeneration and the car's average between two, so one that
  finished with the app closed is listed too, without its figures. These diesel values were not tried on a car yet.
- Where a diesel gives no average between two, the next regeneration is estimated from its soot: the soot its last one
  started at, less the soot now, over the soot gained a km since (after 10 km and 0.5 g, rounded to 10 km).
- A diesel's filter messages come up for 20 s over the page while Exhaust is shown (tap to put one away): "A regeneration
  is near" once a drive within about 150 km of the next one, and "Regeneration started" once a regeneration, with how
  long this car's usually take. Advice only; the 150 km mark is a first guess until a diesel's log sets it. The notice over
  the cluster's map is not built yet.
- The regeneration mark (about 80 %), the point where a filter counts as full of ash (45 g) and the catalyst's
  working temperature (300 °C) are estimates; the car does not report them.
- The km are the ones Exhaust counted from the speed, not the odometer.
- Units (Metric, Metric with psi, Mph with °C, Imperial) are one setting shared with the other Garage apps (`lib/units.js`): the
  temperatures, the distances, the charts and the flap rules (their list and editor) follow it. Rule values stay
  in km/h and °C inside; in Imperial the editor steps in whole mph and °F. The info texts still use km/h and °C.
- Pressure (bar, psi, kPa, or Match units) is shared with the other Garage apps too, and listed in Settings once the car
  gives a pressure: the diesel's rail pressure and boost, the pressure across the particulate filter (mbar with bar, kPa
  or psi otherwise). Saved data stays in bar.
- Every rule works with the app closed. Rules on load and exhaust temperature then ask the engine unit about once a
  second (only while a flap is in AUTO and such a rule is on), so they react a little slower than with the app open.
  The cold start warm-up curve is recorded with the app closed too, once the app knows the engine.
- The sound percentages illustrate each part; they are not a measurement. The app records your setup and never
  advises removing a catalyst or a filter.
- Which engine unit drives the left flap on a car with two is not known yet: there is a setting for it.
- Tested on the PC preview with demo data and a pretend engine unit only. iDrive 7 and iDrive 8 (iDrive 8 is not tried on a car yet).

**Works with.** Every BMW with an engine where the MGU Store runs (iDrive 7 or 8). The drawing shows the car's own
cylinders, one or two turbos and one or two pipes. One flap (60 FD) or a V8's two flaps, each on its own engine unit
(61 1E, as upstream does). Petrol cars: the OPF page. Diesels: the DPF page and words, the SCR catalyst in the drawing,
the AdBlue tank with how far it lasts, and the nitrogen oxides before and after the SCR catalyst, each when the engine unit reports it. A plug-in hybrid: the values while the engine runs, and a drive stays one drive
while its engine stops and starts again (also start-stop at a light), its length the engine's running time; a drive
ends once the engine is off and the car has stood still for three minutes. An electric
car has no exhaust: the app says so on its one page and reads nothing. Settings, Demo car shows each layout.

| Car | Screenshot |
|---|---|
| V8: two banks, two turbos, two pipes, two flaps | ![](../../docs/media/cars/exhaust-s63-v8.png) |
| Diesel: DPF, SCR and the AdBlue tank | ![](../../docs/media/cars/exhaust-b57-diesel.png) |
| Electric: no exhaust | ![](../../docs/media/cars/exhaust-electric.png) |

## Settings

The Display block (the same in every Paget96 Garage app): Renderer, Frame rate (Auto by default: 60 fps while you touch or the page moves, 30 otherwise; 15, 30 or 60 always),
Theme, Follow ambient lighting, Colour and Units (shared by every Garage app), Demo data (Off or On, Off by default; while it is on the header says DEMO, tap it to turn it off), and while the demo runs Demo car (B48, B58, S58, S63 V8, B57 diesel, PHEV or EV). Then Exhaust's own:
Hold OPEN and CLOSE (sent again every 15 s), Through an MHD map (Off by default: on a car with an MHD map the flap
is set through MHD's own control, which holds while driving; a car without MHD refuses it once and goes the car's own
way, as before. Its last command hands the flap back to the tune (2F 02 00); one MHD user's flap stopped opening in Sport
after that, not proven: if yours does, switch the setting off), Keep CLOSED up to (3 000, 4 000, 5 000 rpm or never), on a car with two flaps, Left flap is
(bank 1 or 2), and on a diesel, Regeneration ends near (3, 6, 9 or 12 g of soot, 6 by default: a regeneration's
progress and time left are counted down to it).

**Send a report** sits in Settings, About, and How to use explains it: a QR code that your phone opens as
a filled-in GitHub issue, after a screen that shows every line it carries ([Send a report](../../README.md#send-a-report)).

## Bigger, and a button for the flap

Exhaust is drawn 1.5 times bigger than the other apps' first layout, to be read from the seat, with fewer things on a
page. The menu holds five groups (Home, Flap, the filter, Sound, More); the group shown lists its pages under it.
Settings, When the app opens: Open, Open / auto or Close; save Exhaust on a favourite button of the car and one press
opens the app and sets the flap. After a minute away the app comes back on Home.

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/home-and-the-menu.gif" width="400" alt="Home and the menu"></td>
<td><b>1. Home and the menu</b><br><br>The app opens on Home: the flap with AUTO, OPEN and CLOSE, the car with its pipes, the exhaust temperature, the filter and the engine, then your rules and the flap's last change. All rules opens every rule, the flap log every change.<br><br>The menu on the left has every other page: the filter, Care, Cold start, Sound, Better sound, the exhaust path, History and Setup. Tap any value for what it shows. With the app closed only the filter is watched, and what your flap rules need.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/a-favourite-button-for-the-flap.gif" width="400" alt="A favourite button for the flap"></td>
<td><b>2. A favourite button for the flap</b><br><br>Settings, When the app opens: Open, Open / auto (each press switches) or Close. Then save Exhaust on one of the car's favourite buttons: one press opens the app and sets the flap.<br><br>With Nothing (the default) opening the app sends nothing.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/the-flap-and-its-rules.gif" width="400" alt="The flap and its rules"></td>
<td><b>3. The flap and its rules</b><br><br>On Home: AUTO lets your rules decide, the top one that holds wins; OPEN and CLOSE hold the flap. The rules are under the buttons, All rules shows every one.<br><br>Add a rule: pick when (engine speed, speed, load, gear, drive mode, coolant, time of day, exhaust temperature), above or below a value, and what the flap does. Tap a rule to change it, move it up or delete it.<br><br><b>Every rule switch and the order count: the top one that holds wins.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/how-the-app-commands-the-flap.gif" width="400" alt="How the app commands the flap"></td>
<td><b>4. How the app commands the flap</b><br><br>The flap's buttons and rules work at once: the app commands the flap the way a workshop tester does (BMW's own exhaust flap control on the engine unit). CAR, or a rule set to Car decides, hands it back to the car. Opening the app sends nothing by itself, unless you chose a When the app opens action.<br><br><b>Hand it back to the car (CAR) before a workshop visit or an emissions test.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/the-particulate-filter.gif" width="400" alt="The particulate filter"></td>
<td><b>5. The particulate filter</b><br><br>OPF shows how full the filter is, whether it is regenerating now, how long until the next one, and the last five.<br><br>During a regeneration: keep driving steadily if you can.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/short-drives.gif" width="400" alt="Short drives"></td>
<td><b>6. Short drives</b><br><br>OPF care counts your drives. Mostly under 10 minutes, the OPF (the soot filter in the exhaust) fills but cannot clean itself. One longer steady drive helps.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/a-better-sound.gif" width="400" alt="A better sound"></td>
<td><b>7. A better sound</b><br><br>Sound draws how each part damps the pulses. Better sound lists what helps without changing anything, each checked live, and a score.<br><br><b>The app never advises removing a catalyst or a filter.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/your-setup.gif" width="400" alt="Your setup"></td>
<td><b>8. Your setup</b><br><br>Setup records what your exhaust has. The car finds some of it by itself; pick the rest. The drawing and the tips follow it.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/what-the-car-must-report.gif" width="400" alt="What the car must report"></td>
<td><b>9. What the car must report</b><br><br>Engine speed, speed, gear, coolant, the drive mode and the outside temperature come from the car's own broadcasts. Soot, ash, filter load and temperature, the exhaust temperature, the exhaust camshaft and the load come from the engine unit while the app is open. With it closed and the engine running, only the filter, the exhaust temperature and what your flap rules need are read.<br><br>A page or rule appears only when your car reports what it needs. The Flap page needs an electric flap the engine unit answers for; the app asks it when it first opens.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/demo-data.gif" width="400" alt="Demo data"></td>
<td><b>10. Demo data</b><br><br>Demo data shows sample values, so every page can be seen without a car. It is Off unless you turn it on in Settings, Display: Paget96 Garage never turns it on by itself.<br><br>While it is on, the pill top right says DEMO in amber where LIVE sits, and every card says DEMO. Tap the DEMO pill (or press the knob on it) and the car's own values are back at once. Demo car, in Settings while the demo is on, picks the engine the samples show.<br><br><b>Demo Off and no answer from the car yet: the pill says WAIT and the cards stay empty.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/which-cars.gif" width="400" alt="Which cars"></td>
<td><b>11. Which cars</b><br><br>Every BMW with an engine where the MGU Store runs. Four, six and eight cylinders, one or two turbos: the drawing shows the car's own cylinders, turbos and pipes. A V8 with two engine units has two flaps, one per bank, each driven by its own unit.<br><br>Petrol cars have an OPF (petrol particulate filter, from about 2018 in Europe). Diesels have a DPF and, with SCR, an AdBlue tank: the filter page is then the DPF page, and the AdBlue level shows when the car reports it. A plug-in hybrid shows the engine values while the engine runs.<br><br>An electric car has no exhaust: the app says so and reads nothing.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/send-a-report.gif" width="400" alt="Send a report"></td>
<td><b>12. Send a report</b><br><br>Something wrong, or a value missing? Settings, Send a report. First a screen shows every line that goes in: the app and its version, iDrive and firmware, the engine as the app found it, your changed settings and the last warnings and errors of the app. No location, nothing about your phone, and the VIN only if you tick it.<br><br>Then a QR code: scan it with your phone camera, sign in to GitHub (free), check the text and press Submit. The car needs no internet and no account, and every report helps us fix things faster.<br><br><b>Nothing is sent until you press Submit on your phone.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_exhaust/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>13. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
