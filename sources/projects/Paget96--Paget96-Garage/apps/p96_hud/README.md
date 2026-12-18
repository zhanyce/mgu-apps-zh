# 车机抬头显示（简中）

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

本目录提供简体中文适配。

# HUD

A head-up display in the OS X look. It draws only our own picture on the HUD: the gear, your values, the revs with the shift point, shift lights for the track and the next turn while a route runs. The redline and the shift point come from your engine, never from a setting. While the oil is cold, the red zone, the shift cue and the limiter flash start at the safe rev limit for now (the same number as Datalog's Warm-up page) and climb to the redline as the oil warms; the redline keeps a dim mark. The shift point is lowered with it, and the reason shows under the revs in a word (COLD OIL, COLD ENGINE when no oil value is read, NO TEMP before the first reading); Datalog's Warm-up page shows the same shift point and word. Calls, notifications and the lists you open on the steering wheel come first: the HUD gives way to them and comes back after. With The next turn on, it also stays on the glass while a phone or BMW's navigation shows a turn card. The app shows the same picture on the central screen, as the driver sees it. With Show on the HUD on, it starts with the head unit and puts its picture back by itself after a restart or a long sleep; off, nothing is drawn. The picture fits the car's own HUD, the smaller ones (480 x 240) too. HUD is new: so far its picture was seen on the glass of one car, a G20 with iDrive 8. Start with Show on the HUD Off or Test.

![HUD working](../../docs/media/p96_hud/hud.gif)

| Page | Screenshot |
|---|---|
| HUD, the Drive layout | ![](../../docs/media/p96_hud/hud.png) |
| HUD, the Track layout | ![](../../docs/media/p96_hud/hud-track.png) |
| Position | ![](../../docs/media/p96_hud/position.png) |
| Instrument cluster, our dials | ![](../../docs/media/p96_hud/panel-theme.png) |
| Instrument cluster, six values | ![](../../docs/media/p96_hud/panel-tiles.png) |
| Instrument cluster, the gearbox and the tyre temperatures | ![](../../docs/media/p96_hud/panel-tiles-temps.png) |
| How to use | ![](../../docs/media/p96_hud/help.png) |

## Pages

- **HUD:** the picture on the glass, and four layouts: Drive (gear, your values, revs), Track (shift lights, lap), Turn (the next turn) and Minimal (gear and speed). Show on the HUD: Off (only shown in the app), On, or Test (a test pattern on the glass, with a grid and a centre cross over the picture: lines that are not straight show a tilted picture). Show an example puts a sample turn card and values on the glass for 10 s while the car stands.
- **Position:** where the picture sits on the glass and how big it is; set Show on the HUD to Test to see the frame while you move it.
- **Setup:** the on and off settings the other Garage apps offer here, in one list. A switch changes that app's own setting, as its Settings would, within about two seconds; an app shows once it has been opened since the car started. Nothing is sent to the car.

After the car starts, the picture comes about half a minute after the car's display is up, because the Cluster renderer
turns the HUD off when that display drops out twice just after something was put there. Once it has counted one drop, HUD
waits two minutes. If the renderer has turned the HUD off, the line under the picture says so and nothing is sent: it
stays off until Cluster renderer is updated in the Store. Not tried on a car yet.

For testers: a file named `DISABLE` in the app's data folder keeps everything off the HUD and the cluster for as long as
it is there, whatever the settings say; the first line the app logs names that path. The HUD page then says so. An error
inside any of the app's timers, or in what it does with an answer from the cluster renderer, is written to the log and
the app keeps running; it never ends the app. The HUD keeps its own states of the last minute in memory (the renderer's answers, the
display, the frames sent; no value of the car) and writes them to the log when the display is lost, the renderer refuses
or turns the HUD off, or a new picture has not gone out for 3 s, so Send a report carries what came before.

On iDrive 8 the car gives apps one part of the HUD, 353 x 203 pixels over the right end of its own speed bar, so the picture
is not in the middle of the whole HUD and cannot be moved there. It fills that part. The car also picks by itself what it shows
in it: when it does not bring the picture back after a call or a turn card, HUD offers it again after 8 seconds, then after 15,
30 and every 60. Not tried on a car yet.

Units (Metric, Metric with psi, Mph with °C, Imperial) are one setting shared with the other Garage apps (`lib/units.js`): the speed,
the temperatures and the boost on the screen and on the glass follow it. The next turn's distance is the car's own.
Pressure (bar, psi, kPa or Match units) and Torque (Nm, lb-ft or Match units) sit beside it, shared the same way: the boost
and the tyres follow Pressure, the cluster's torque tile follows Torque. What the HUD keeps stays in bar and Nm.

Demo data ends by itself once the car drives (over 5 km/h for 2 seconds), so the glass never shows the demo drive's
numbers while you drive; the car's own values come back at once.

Speed (settings): the true speed, or as the dashboard shows it, which is a little higher. A car that does not send the
dashboard's figure keeps the true speed. Not tried on a car yet.

When the warm-up limit lifts in a drive, READY shows for 4 s where its word was.

The rpm number on the glass changes at most five times a second so it can be read; the rev bar and the shift lights
follow every value.

The gearbox oil holds the revs down too where the car sends its temperature (COLD GEARBOX). A coolant or gearbox oil
that stopped rising within 15 °C of its mark counts as warm, as the car's heat management keeps it there. After hard
use (over 3800 rpm or 90 kW for 8 s or more) the Drive layout shows Cool down with the time of gentle running still
advised, only under 10 km/h, so the turbo can cool before you switch off; 30 s to 3 minutes, our own figure, not BMW's.

Engine warnings (settings, on by default): COOLANT HOT from 118 °C or OIL HOT from 140 °C, large over every layout
with the value and what to do, the title flashing slowly; our own limits, not BMW's. Judged only after the engine ran
steadily 5 s, gone after 2 s under the limit less 3 °C (5 °C for the oil); two take turns every 2 s; a value the car
stopped sending for 3 s warns of nothing. Knock, fuel pressure, mixture and boost are not read yet, so they never show.

Less power mark (settings, on by default): on a full pull (the pedal at 95 % or more, the engine warm, 2000 rpm or
more) the HUD says LESS POWER with the percent when the engine gives over 15 % less torque for a second than an earlier
pull of this drive gave in the same gear at the same revs; shown under the revs during the pull and 3 s after. Only the
car's own pedal, gear, revs and torque; why it gives less is not said yet. Not tried on a car yet.

Place per drive mode (settings, off by default): each drive mode keeps its own size and position on the glass. Set
them on the Position tab while the car is in that mode (the tab says which); a mode never set takes the place as set.

Temperatures (settings): oil and water on the Drive layout always (the default), only while they need attention (cold in
blue, warming in yellow, hot in red, and the outside air in blue at 3 °C and under), or until warm (once warm a value stays
away for the rest of the drive unless it gets hot). Low tyre (settings, on by default): a small picture of the car with the
tyre that is off the car's own target pressure, red under 85 %, orange under 93 % or over 115 %, and its pressure, in Drive
and Minimal; none when all are fine or the car sends no target. Drive letter (settings, off by default): D before the gear
(D3), the letter alone when no gear is in; a gear lost for under 0.6 s in a shift is held. The car's selector says only
P, R, N and D, so S and M get no letter yet. Not tried on a car yet.

Launch time (settings, on by default): after a start from standing, the time to 100 km/h (60 mph with miles) over the
picture for 5 s, with the difference to the best of this drive (kept in memory only); timed from the car's own speed, the
end between the two samples around the target. The car sends its speed only when it changes, so the start is taken one
sample spacing before the first moving one; a single 0 or a single jump no car makes is left out, and a jump that stays
ends the run without a time. A rolling start or a run that slows on the way does not count. The shift
flash stays on through a wobble and ends at the shift (the revs 12 % under their peak, 18 % on an 8-speed) or after the
revs fell 0.3 s; it comes again only after the revs went under the shift point.

A shift point per gear: on full pedal pulls with a warm engine the HUD keeps the torque the car reports at each revs
and each gear's revs per km/h. Where the next gear would pull harder than this one before your shift point (a torque
that falls off near the top), the cue, the yellow band and the lights for that gear come at those revs instead, at
most 1000 rpm earlier, never later. Until a drive has pulled through both gears and the revs the comparison needs,
your shift point stands. Kept in memory for the drive only.

Shifting by hand (M held, or the paddles; from the car's gearbox programme and paddle signals, so on a car that sends
neither nothing here happens): the HUD learns your own reaction to the shift flash, the time from the flash to the
shift, and from your third hand shift on the flash comes that much earlier on a fast pull (the median of your last
seven, at most 0.6 s; a shift more than 1 s after the flash is not counted). While you brake 6 km/h a second or harder,
green arrows beside the gear show the gears you can shift down to and stay 300 rpm under their shift point, the next one
down at the top, at most three; a gear the drive has not been in yet shows none. On the Drive and Track layouts the
drive letter steps aside while the arrows show; the Turn layout's small gear has none. Never in D or S, never in the
demo, kept in memory for the drive only. Not tried on a car yet.

Shift lights (settings): the Track layout's twelve segments (the default), or Stages: ten lamps always faint blue,
brighter blue building left to right over the last 2000 rpm before the shift point, all green from 100 rpm before it, all
red at the limit (the cold oil's limit while it warms), flashing four times a second.

HUD in each drive mode (settings: HUD in Comfort, Eco Pro, Sport, Sport plus): as set (the default), Drive, Track,
Minimal or hidden, from the car's own drive mode (lib/drivemode.js). A new mode counts after 6 s and the layout changes at
most once in 20 s; a mode the car stops sending at switch-off keeps the last. A route's turn card still comes in any
layout but hidden. Not tried on a car yet.

Turn arrows (settings, on by default): two arrows at the sides of the picture while the indicator flashes, the flashing one
in step with the car (each flash starts on the car's own pulse, `de.bmw.body.Light` StatusFunctionsIndicators2, a 640 ms
timer between them; no pulse for 1.5 s puts them out), the other steady and dim; hazards light both. Not on Track. Colour
(green, white, yellow, orange, light blue), the other arrow (gray, white, off), up or down, wider, size and brightness;
after a change both light for 15 s while the car stands, so their place is seen. The side is read from names in the
value (left, right, hazards, off) and a control 8 as the hazards; other numbers are only logged until a drive shows what
they mean, so on a car that sends only numbers no arrow shows yet. Not tried on a car yet.

Instrument cluster (settings, off by default; D71): our own picture on the cluster through Cluster renderer's 'panel' target, iDrive 7 only: our dials (a sweep of light for the speed, the revs as lamps round BMW's own gear, the cold-oil limit glowing amber as on the HUD, oil, coolant and outside temperature between them, the drive mode named in its colour: Sport red, Comfort silver, Eco Pro teal; at 98 % of the red line a dim red wash in the rev counter and SHIFT under BMW's gear, gone only under 93 % so it never flickers; the rev counter's ring flashes once for 230 ms on a change between two numbered gears, never through P, R or N) or six values between BMW's dials (oil, coolant, the gearbox oil where the car sends it and gone a minute after it stops, torque, side and forward g, outside, the first six the car has; then the tyre pressures, and every 4 s the tyre temperatures in their place where the car sends them; a tile amber past its limit). In Sport only, or in every mode. BMW's lamps, gear and Check Control messages stay in sight: the gear, the message window and a G20's gear window low on the panel are cut out of every layer, each layer checked against what the car keeps for itself at load (T228), and a renderer that cannot cut out gets no picture. Text at least 24 px, lines at least 3 px, and pure black from y 636 down, so the cluster's own boxes and warning strip low on the panel are never drawn under (F243). Image layers only, no shader, only the changed boxes, under 2.5 MB/s, and nothing until the car's display has been up two minutes (F245). A cluster that takes our picture away 5 times in 5 s gets none for 5 minutes, then one more try, and after that none until the drive mode changes (F295). With Cluster renderer's usual settings the panel and the HUD share one scene, so the HUD picture may wait while ours is on the cluster (F214). Not tried on a car yet.

Cold engine mark (setting, off by default): with BMW's own cluster, a small blue thermometer and the oil temperature at the lower right of the cluster's middle while the engine runs and the oil is under 90 °C (once warm, back only under 80 °C), gone when the engine stops or no oil value came for 5 s. One small picture layer, nothing cut out of BMW's, nothing until the car's display has been up two minutes. The HUD comes first: the mark is drawn only while the HUD is off or on the glass, and once the HUD is kept waiting while the mark is up, the mark stays off for the rest of the drive. Not shown with our own cluster picture, which shows the cold limit itself. Not tried on a car yet.

Turn on cluster (setting, off by default): with BMW's own cluster, the next turn on a dark card low in the cluster's middle, over the map, while a route runs: the arrow, the distance, the road with its number plates and the arrival time, from the same guidance as the HUD's Turn card (BMW navigation, CarPlay, Android Auto); a phone that hands no turns gives the flag and the distance left. BMW's own turn box near a turn takes the top of the map, so the card stays at the bottom, clear of the gear, the Check Control messages, the lamps and the cold mark. One small picture layer, sent again only when the turn changes, nothing until the car's display has been up two minutes, and the HUD comes first as for the cold mark. Not shown with our own cluster picture. Not tried on a car yet.

Filter cleaning on cluster (setting, off by default): on a diesel with a particulate filter and Exhaust running, a dark card at the lower left of BMW's cluster middle, over the map: orange "Filter cleaning" with the minutes left and a bar of its progress while the filter cleans itself, amber "Filter cleaning due" while the engine unit asks for one, and "next in about N km" (or mi) when Exhaust's estimate puts the next one 150 km or nearer. The HUD only shows what Exhaust shares (it reads the filter, this app never asks the car about it); a share older than 15 s shows nothing, and Exhaust's demo shares nothing. One small picture layer, sent again only when the card changes, nothing until the car's display has been up two minutes, and the HUD comes first as for the cold mark. Not shown with our own cluster picture. Not tried on a car yet.

Cluster Centre (setting: off, two or four values): with BMW's own cluster, the oil, coolant, gearbox oil and outside temperature, the ones the car sends and in that order, as large numbers in the cluster's middle, each with a line of its last two minutes under it and red when too hot; set the cluster's middle to Map view to see it whole. An unknown value is left out. One small picture layer above the turn card, sent again only when a number or a line changes, nothing until the car's display has been up two minutes, and the HUD comes first as for the cold mark. Not shown with our own cluster picture. Not tried on a car yet.

Speed limit (settings, off by default): a round sign with the limit of the road you are on, in Drive, Turn and Minimal. It
comes from an OpenStreetMap map pack stored in the car (`lib/speedlimit.js`, built on a PC with `tools/speedpack.js`), matched
to the car's own position from its navigation. A red ring is a mapped limit; a grey ring is the country's usual limit for that
kind of road where none is mapped, or a mapped limit that changes with the time or the weather (a school street, a night
limit), whose number never turns red; otherwise the number turns red over the limit by the margin you choose (5 to 20 km/h). No speed
cameras. Nothing is sent anywhere: the position stays in memory, is never logged and never in a report, and nothing is
matched while the car stands. The map of a region is fetched once, the first time the car is there with the MGU Store's
Internet uplink on, from this repository's release `maps` (one pack per region, rebuilt every month from Geofabrik's
extracts by `.github/workflows/speedmaps.yml`, regions in `maps/regions.json`): only the map is asked for, nothing about the
car is sent, and the file is checked before it is used. At most two regions are kept (a driver who crosses a border every
day keeps both) in at most 78 MiB: a third deletes the one used least lately first, two that do not fit together keep only the new
one, and the app's disk limit (96 MiB) holds them. Map limits can be wrong or out of date: the signs on the road come
first. Where the map is wrong for a road, press Wrong limit: hide it on this road on the HUD page while you are on it:
that road shows no sign from then on, also after a new map; a second press there shows it again. Only the map's region and
the road's OpenStreetMap number are kept, at most 500 roads. Not tried on a car yet. Map data (c) OpenStreetMap contributors, ODbL. Default limits: OpenStreetMap wiki, CC BY-SA 2.0.

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/put-it-on-the-glass.gif" width="400" alt="Put it on the glass"></td>
<td><b>1. Put it on the glass</b><br><br>On the HUD page, Show on the HUD: Off shows the picture in the app only. Test puts a frame on the glass, so you can set its place. On puts your picture there. Test ends by itself once the car drives or after 90 s, and the HUD goes to On.<br><br>Show an example, under the picture on the HUD page, puts a sample turn card and values on the glass for 10 s, so you can set the place against a real looking picture. It is a sample, never your car's values: it ends at once when the car moves, and a second tap ends it.<br><br>While Test is on, the page shows the frame the HUD gets and seven lines on how it went: a photo of them helps a report, and Save these lines keeps them as a file in the app's data folder (diag, the newest 10; no position, no VIN).<br><br>Everything is light: black is clear glass, and the picture fades out towards the edge of the HUD's window.<br><br><b>New, seen on one car so far: start with Test.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/drive.gif" width="400" alt="Drive"></td>
<td><b>2. Drive</b><br><br>The gear big in the middle, up to four values beside it and the revs as a bar: a yellow mark at your shift point, the red zone always shown.<br><br>While the oil is cold the red zone starts lower and climbs as it warms.<br><br>The gear is the car's own. A manual that does not send it gets it from the revs and the speed, in mint.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/track.gif" width="400" alt="Track"></td>
<td><b>3. Track</b><br><br>Twelve shift lights count you into the shift and all flash at it. Beside them the gear, the lap time and how far you are ahead of or behind your best.<br><br>Shift lights in Settings, Stages: ten lamps, faint blue at rest, brighter blue building over the last 2000 rpm, all green just before the shift point and all red, flashing, at the limit.<br><br><b>Only on a closed track, never on the road.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/turn.gif" width="400" alt="Turn"></td>
<td><b>4. Turn</b><br><br>While a route runs (BMW's navigation, Android Auto or CarPlay): the next turn, its distance and its street, with road numbers (A4, E19) as plates, in the colours of the country's own signs where the speed limit map knows the country. A phone that sends no turns (Waze): the distance left, where it sends that, with the arrival time beside it once the car passes one on. The arrival time shows on the turn card when the phone's time and the car's clock agree.<br><br>The switch The next turn while a route runs, on the HUD page, turns it on and off.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/minimal.gif" width="400" alt="Minimal"></td>
<td><b>5. Minimal</b><br><br>The gear and the speed, with the revs as a fine scale under them. For when less is more.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/calls-come-first.gif" width="400" alt="Calls come first"></td>
<td><b>6. Calls come first</b><br><br>Calls, messages and the lists you open with the steering wheel (the media source, playlists, recent calls) come first: our picture steps aside and comes back a moment after. While a call rings it stays off until 2 seconds after the ringing stops; during the call it is back.<br><br>While The next turn is on, our picture stays during a route; off, the car's or the phone's own turn card has the HUD.<br><br>iDrive 8 picks by itself what it shows. If it does not bring our picture back, the app offers it again after 8 seconds, then less and less often.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/where-it-sits.gif" width="400" alt="Where it sits"></td>
<td><b>7. Where it sits</b><br><br>Every HUD shows a slightly different part of its picture, and every driver sits a little differently.<br><br>Set Show on the HUD to Test, open Position, and move the picture and change its size until all of it is in view and BMW's own speed and limit sign stay free. Back to the middle starts again.<br><br>iDrive 8 gives apps only one part of the HUD, over its own speed, not the whole width. The picture fills that part.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/after-the-car-starts.gif" width="400" alt="After the car starts"></td>
<td><b>8. After the car starts</b><br><br>The picture comes about half a minute after the car's display is up. It goes as soon as the car switches off, and none comes while the car is starting or switching off.<br><br>If that display drops out twice just after something was put on the HUD, Cluster renderer turns the HUD off to protect the car, until it is updated in the Store. The line under the picture then says so.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/speed-limit.gif" width="400" alt="Speed limit"></td>
<td><b>9. Speed limit</b><br><br>With Speed limit on in Settings, a round sign shows the limit of the road you are on, from an OpenStreetMap map stored in the car. Your position stays in memory and is never logged.<br><br>The map of your region is fetched once, the first time you drive there with the internet on (a phone by USB or its hotspot, through the MGU Store). Only the map is asked for; nothing about the car is sent. The HUD page says how it goes.<br><br>A red ring is a limit someone mapped. A grey ring is the country's usual limit for that kind of road, because nobody mapped one, or a limit that changes with the time or the weather. The number turns red when you are over it by the margin you set (Limit in red over).<br><br>Map limits can be wrong or out of date. The signs on the road always come first.<br><br>Map data (c) OpenStreetMap contributors, ODbL.<br><br><b>Off until you turn it on. No speed cameras.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/instrument-cluster.gif" width="400" alt="Instrument cluster"></td>
<td><b>10. Instrument cluster</b><br><br>Instrument cluster in Settings puts our own picture on the cluster: our dials (Our dials), or six values between BMW's dials with the tyre pressures under them (Six values). Cluster picture in says when: in Sport only, or in every mode. Dial colour picks the light of our dials: ice blue, amber, green, white, or by drive mode (red in Sport, silver in Comfort, teal in Eco Pro); warnings stay amber and red.<br><br>BMW's warning lamps, its gear and its Check Control messages always stay in sight: they are left free, and a renderer that cannot leave them free gets no picture from us. Nothing is drawn small.<br><br>While the oil is cold, the revs above the safe limit glow amber and the limit moves up as the oil warms, as on the HUD.<br><br>The picture comes two minutes after the car's display is up, to protect the cluster. It needs Cluster renderer from the Store. With its usual settings the cluster and the HUD share one place, so the HUD picture may wait while ours is on the cluster.<br><br><b>Off until you turn it on. Not tried on a car yet.</b></td>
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
<td width="400"><img src="../../docs/media/p96_hud/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>13. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
