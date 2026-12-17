# 车机灯光面板（简中）

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

本目录提供简体中文适配。

# Lights

Lights plays with the car's own lights. Ambient: any colour on the ambient light, solid, breathing, a
rainbow, a colour wave or a fade through 2 to 5 colours of your choice (Slow, Normal or Fast), and how bright, on a see-through cabin you turn with a finger. Shows: light
shows over the outside lamps (high beam, cornering, fog, indicators, parking lights, brake, reverse,
rear fog) and the cabin's colour, on a turning 3D car: ready made ones in Flash, Party, Rear and
Strobe, and your own, edited beat by beat, each at the speed you set. Only while the car stands
still, for a show on private ground. On a G05 or G06, Flash also has Fogs side to side: the front
fogs three flashes on the left, then three on the right, only with the ignition on and the engine off
(not yet tried on a car).

The app works at once: it switches the car's lights through the body
controller the way a workshop tester does, and the car takes them back by itself when the app
stops. The ambient colour you choose stays on when you leave the app, until The car's own colour or Stop all.

The ambient light, the sequences and the flashes come from idrive7-apps' Ambient config (MIT; the
sequences from Paget96's Exterior Lights, PR #254). Not tried on a car as Lights yet.

![Lights working](../../docs/media/p96_lights/lights.gif)

| Page | Screenshot |
|---|---|
| Ambient | ![](../../docs/media/p96_lights/ambient.png) |
| Ambient, the car turned, door pockets red | ![](../../docs/media/p96_lights/ambient-turned.png) |
| Ambient, BMW colours only: the car's own menu on its colour 4 | ![](../../docs/media/p96_lights/ambient-bmw.png) |
| Shows | ![](../../docs/media/p96_lights/party.png) |
| Edit a show | ![](../../docs/media/p96_lights/party-edit.png) |
| Outside | ![](../../docs/media/p96_lights/outside.png) |
| Read coding: reads only, every read kept in the app as a backup | ![](../../docs/media/p96_lights/coding.png) |
| The read as QR codes, to photograph and send | ![](../../docs/media/p96_lights/coding-qr.png) |
| How to use | ![](../../docs/media/p96_lights/help.png) |
| Settings | ![](../../docs/media/p96_lights/settings.png) |

Units (Metric, Metric with psi, Mph with °C, Imperial) are one setting shared with the other Garage apps (`lib/units.js`): the
headlights' temperature in the Strobe notes follows it; the 90 °C limit itself does not change.

**Open door red** (Settings, Car's own by default): the open door's line is left to the car, so a car that warns by itself
shows its own red. Lights looks for that warning on the first doors opened; once seen, the choice is greyed. Ours: Lights blinks
the line red until the door shuts. Only the line, since every
light is a write of its own to the car and more of them make the blink slower. A door line in two parts can blink as a whole
(second strip, off by default).

**A colour for each drive mode** (Ambient, By drive mode, off by default): pick a colour for Comfort, Sport and Eco Pro, and a
change of mode puts it on the whole cabin. It is the same write as a colour you tap, to the ambient lights only, also while
driving; a region's own colour goes with the change, and Rainbow and Fade become Solid in the mode's colour, and nothing is sent once the car is locked and left. A colour
tapped by hand, or The car's own colour, stays until the next change of mode; the colours set here do not change. Stop all turns it
off. Fade into the new colour (on by default): at a change of mode the cabin goes from its colour into the new one over 1.5 s, written
as it goes like the other effects, instead of at once. Lights starts with the head unit, so the drive mode colours, a colour kept and Open door red work without opening the app,
and every other Garage app takes the colour the cabin has. A car that never says whether it is locked and left counts as left after
15 minutes without driving and without the app on the screen, so its body unit can sleep.

**Lines and Backlight** (Ambient, the chips after All): Lines colours the door lines, the dash and the decor (and the light
blades where a car has them) in one tap, Backlight the door pockets and handles; each shows where the car has two or more of its
regions, and each region can still take its own colour after. A light the car lists without a name Lights knows gets a chip of its
own, Other: light 0x and its number, so it can be coloured too.

**A single strip** (Ambient, a tap on the 3D cabin without turning it): the light of the region under the finger gets a chip of
its own, picked, by its name, and the next colour goes to it alone; it keeps that colour when its region takes another. The
cabin picture shows it as a line or dot in its colour. A second tap on it gives it back to its region. Not tried on a car yet.

**Saved looks** (Ambient, Saved looks): up to 8 looks, each the whole cabin as it was saved: the colour and brightness of every
region, the effect and the drive mode colours. Save the cabin puts what the cabin shows now into the place picked, or into the
first empty one; a tap on a look puts it all on again, with the same writes as picking those colours by hand (nothing in BMW
colours only, nothing once the car is locked and left). Rename (a keyboard on the screen, up to 16 characters) and Delete act on
the place picked. The looks are kept in the app's settings on the head unit.

**The colour the car shows.** With no colour of ours on, Lights reads the front light's own colour (read only, one request) when the
drive mode or the car's own menu changes, when the lights are given back, when the app opens and every 30 s while Ambient shows, and
tells every Garage app. A car whose body controller does not answer that read once is not asked again (Look again does).

**When the lights do not answer** the Ambient page says so and has Look again. Lights also asks again by itself every 2 minutes
while someone is in the car.
A car whose body module takes a colour but never lists its lights (one colour for the whole cabin, nothing read back) gets
"Not confirmed by the car" and Try BMW colours, which opens BMW colours: there the car's own menu moves, a write the car
answers for. Settings, Send a report then carries how Lights looked for the lights on that car (each read, the write test, the
body module's address), the drive mode as the car sends it and BMW colours' place.
A value a unit says it does not have on that car (the lamps now readout, the body module's drive mode) is not asked for again
for 30 minutes, and the report lists which. A value the car never sent shows empty, never as 0.

**With the Comfort tool** (behind IterioDev's Ambient Light and Seats apps) colouring the cabin, Lights writes nothing to the
ambient light and says so, instead of both writing over each other. It only looks at that tool's files.

**BMW colours only** (Ambient, BMW colours, off by default): Lights gives every light back to the car and writes no colour of its
own (no colour, effect, drive mode colour, Open door red, Charge light or show colour). The numbers 1 to 12 are the places of the
car's own Ambient light menu; a tap moves the menu there, as the menu itself does, and the car's own light does the rest: its white
entry light, the reading light, going to sleep. Which colour a number is depends on the car and its coding.

The write: `ComfortFunctionIuK.ambientLightInteriorColour`, the place only (`FARBAUSWAHL_1` to `12`), every other field left
not filled, so the brightness and the light's other modes stay as they are. Before the first change Lights keeps the place the car
was on, and nothing is written until the car has said it; Back to puts it on again. One write at a time, at least 1.5 s apart, only
a place the car does not show already, never in the demo or while the car is locked and left. Lights changes nothing else in the
car, and the car's own menu can change it back at any time.

None of these is tried on a car yet.

**Flashes from the stalk** (Settings, off by default): parked, 2 to 5 quick pulls of the high beam stalk (as set) start the Flash show you played last; holding the stalk 2 s while it flashes stops it. It reads the car's own flasher status every 100 ms only while it is on, and starts nothing while the car moves or is locked and left.

**Charge light** (Settings, off by default): while a plug-in hybrid or an electric car charges, the cabin's ambient
light fills front to back up to the charge level for about six seconds, once when charging starts and again at each
10 %, amber when low and green near full, then every light goes back to the car. It reads the charge from the Electric
app, so Electric has to be installed and running; nothing is lit while the car is locked and left. Not tried on a car
yet.

## Reading the coding

Outside, **Read coding** reads the coding of the body controller, both headlight units and the engine unit with UDS
ReadDataByIdentifier only (their SVK, F101, and every record from 3000 to 3FFF that answers): nothing in the car
changes. Every read is kept in the app's folder (`coding/<time>.json`) and never overwritten or deleted: it is the
backup a change to the coding starts from, and an undo goes back to it. What was found once is
remembered (`coding-map.json`): the next read asks only that and goes on where the search stopped, also after Stop, after the
ignition went off or the car was locked. It waits for the ignition and goes on by itself; a unit that did not answer because the car was off is never shown as read. After a read the places that changed since the read before are listed, byte by byte: read, change a setting with a coding app (start-stop and its memory in the engine unit, as BimmerCode names them), read again, and its place is known for this car's software. **Full search** goes over everything from the beginning. **Show as QR codes** puts the newest read on
the screen as codes to photograph; `python tools/coding_decode.py <photos> --out read.txt` joins them again.

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/ambient-light.gif" width="400" alt="Ambient light"></td>
<td><b>1. Ambient light</b><br><br>Ambient: pick a colour, an effect and how bright, for every light at once (All) or one region (Dash, Front doors, ...). It stays on when you leave the app and comes back at the next start. The car's own colour gives the lights back to the car.<br><br>Turn the cabin with a finger to see each region. The colour goes out over the body controller, about five writes a second, so a moving effect is gentle rather than fast.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/saved-looks.gif" width="400" alt="Saved looks"></td>
<td><b>2. Saved looks</b><br><br>On the Ambient page, Saved looks keeps up to 8 looks: every region's colour, the effect, how bright and the drive mode colours. Set the cabin as you like it, then Save the cabin. A tap on a look puts it all on again.<br><br>Pick a look to save over it, rename it or delete it. Looks stay on this head unit.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/light-shows.gif" width="400" alt="Light shows"></td>
<td><b>3. Light shows</b><br><br>Shows: ready made light shows over the car's own lamps (Flash, Party, Rear, Strobe) and your own (Yours): copy one, then switch each lamp and the cabin's colour on each of 16 beats. - and + set the speed.<br><br>The car on the page plays the show as it runs; turn it with a finger. Only while the car stands still.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/a-show-from-the-stalk.gif" width="400" alt="A show from the stalk"></td>
<td><b>4. A show from the stalk</b><br><br>No screen needed: parked, pull the high beam stalk towards you a few times quickly and the Flash show you played last starts (the first one if you have not played one). Hold the stalk pulled for 2 s and the show stops.<br><br>Settings, Flashes from the stalk: Off, or 2 to 5 pulls. Light control must be Armed. A pull counts only when it is short and the next comes soon after; a long pull is the high beam itself. Only while the car stands still: it stops as soon as the car moves.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/outside-lights.gif" width="400" alt="Outside lights"></td>
<td><b>5. Outside lights</b><br><br>Outside: the car's own light settings, as a coding tool sets them: rear fog lights, indicator flashes on a tap, lights fully off, rear lights with the DRL, the DRL's brightness.<br><br>Writing needs the car's coding read first; each change then gets a backup and an undo.<br><br>To find where a setting lives (start-stop in the engine unit, for one): Read coding, change it with a coding app, Read coding again. The places that changed show beside the reads.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/it-works-at-once.gif" width="400" alt="It works at once"></td>
<td><b>6. It works at once</b><br><br>A colour, an effect or a show goes to the car as soon as you choose it, the way a workshop tester switches the lights, and the car gets its own lights back when the app stops (The car's own colour, or leaving a show). Light shows and flashes only while the car stands still.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/demo-data.gif" width="400" alt="Demo data"></td>
<td><b>7. Demo data</b><br><br>Demo data shows sample values, so every page can be seen without a car. It is Off unless you turn it on in Settings, Display: Paget96 Garage never turns it on by itself.<br><br>While it is on, the pill top right says DEMO in amber where LIVE sits, and every card says DEMO. Tap the DEMO pill (or press the knob on it) and the car's own values are back at once. Demo car, in Settings while the demo is on, picks the engine the samples show.<br><br><b>Demo Off and no answer from the car yet: the pill says WAIT and the cards stay empty.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/send-a-report.gif" width="400" alt="Send a report"></td>
<td><b>8. Send a report</b><br><br>Something wrong, or a value missing? Settings, Send a report. First a screen shows every line that goes in: the app and its version, iDrive and firmware, the engine as the app found it, your changed settings and the last warnings and errors of the app. No location, nothing about your phone, and the VIN only if you tick it.<br><br>Then a QR code: scan it with your phone camera, sign in to GitHub (free), check the text and press Submit. The car needs no internet and no account, and every report helps us fix things faster.<br><br><b>Nothing is sent until you press Submit on your phone.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_lights/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>9. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
