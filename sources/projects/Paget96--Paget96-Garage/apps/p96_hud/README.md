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

- **HUD:** the picture on the glass, and five layouts: Drive (gear, your values, revs), Track (shift lights, lap), Turn (the next turn), Minimal (gear and speed) and Map (our own map of the roads round you from OpenStreetMap, with the speed, the limit sign and the next turn; CarPlay and Android Auto keep their own map, a phone's picture never reaches an app). Show on the HUD: Off (only shown in the app), On, or Test (a test pattern on the glass).
- **Position:** where the picture sits on the glass and how big it is; set Show on the HUD to Test to see the frame while you move it.

After the car starts, the picture comes about half a minute after the car's display is up, because the Cluster renderer
turns the HUD off when that display drops out twice just after something was put there. Once it has counted one drop, HUD
waits two minutes. If the renderer has turned the HUD off, the line under the picture says so and nothing is sent: it
stays off until Cluster renderer is updated in the Store. Not tried on a car yet.

On iDrive 8 the car gives apps one part of the HUD, 353 x 203 pixels over the right end of its own speed bar, so the picture
is not in the middle of the whole HUD and cannot be moved there. It fills that part. The car also picks by itself what it shows
in it: when it does not bring the picture back after a call or a turn card, HUD offers it again after 8 seconds, then after 15,
30 and every 60. Not tried on a car yet.

Units (Metric, Metric with psi, Mph with °C, Imperial) are one setting shared with the other Garage apps (`lib/units.js`): the speed,
the temperatures and the boost on the screen and on the glass follow it. The next turn's distance is the car's own.

Demo data ends by itself once the car drives (over 5 km/h for 2 seconds), so the glass never shows the demo drive's
numbers while you drive; the car's own values come back at once.

Speed (settings): the true speed, or as the dashboard shows it, which is a little higher. A car that does not send the
dashboard's figure keeps the true speed. Not tried on a car yet.

Instrument cluster (settings, off by default; D71): our own picture on the cluster through Cluster renderer's 'panel' target, iDrive 7 only: our dials (a sweep of light for the speed, the revs as lamps round BMW's own gear, the cold-oil limit glowing amber as on the HUD, oil, coolant and outside temperature between them) or six values between BMW's dials (oil, coolant, the gearbox oil where the car sends it, torque, side and forward g, outside, the first six the car has; then the tyre pressures, and every 4 s the tyre temperatures in their place where the car sends them; a tile amber past its limit). In Sport only, or in every mode. BMW's lamps, gear and Check Control messages stay in sight: the gear and the message window are cut out of every layer, and a renderer that cannot cut out gets no picture. Text at least 24 px, lines at least 3 px. Image layers only, no shader, only the changed boxes, under 2.5 MB/s, and nothing until the car's display has been up two minutes (F245). With Cluster renderer's usual settings the panel and the HUD share one scene, so the HUD picture may wait while ours is on the cluster (F214). Not tried on a car yet.

Speed limit (settings, off by default): a round sign with the limit of the road you are on, in Drive, Turn, Minimal and Map. It
comes from an OpenStreetMap map pack stored in the car (`lib/speedlimit.js`, built on a PC with `tools/speedpack.js`), matched
to the car's own position from its navigation. A red ring is a mapped limit; a grey ring is the country's usual limit for that
kind of road where none is mapped, or a mapped limit that changes with the time or the weather (a school street, a night
limit), whose number never turns red; otherwise the number turns red over the limit by the margin you choose (5 to 20 km/h). No speed
cameras. Nothing is sent anywhere: the position stays in memory, is never logged and never in a report, and nothing is
matched while the car stands. The map of a region is fetched once, the first time the car is there with the MGU Store's
Internet uplink on, from this repository's release `maps` (one pack per region, rebuilt every month from Geofabrik's
extracts by `.github/workflows/speedmaps.yml`, regions in `maps/regions.json`): only the map is asked for, nothing about the
car is sent, and the file is checked before it is used. Map limits can be wrong or out of date: the signs on the road come
first. Not tried on a car yet. Map data (c) OpenStreetMap contributors, ODbL. Default limits: OpenStreetMap wiki, CC BY-SA 2.0.

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/put-it-on-the-glass.gif" width="400" alt="Put it on the glass"></td>
<td><b>1. Put it on the glass</b><br><br>On the HUD page, Show on the HUD: Off shows the picture in the app only. Test puts a frame on the glass, so you can set its place. On puts your picture there.<br><br>Everything is light: black is clear glass, and the picture fades out towards the edge of the HUD's window.<br><br><b>New, seen on one car so far: start with Test.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/drive.gif" width="400" alt="Drive"></td>
<td><b>2. Drive</b><br><br>The gear big in the middle, up to four values beside it and the revs as a bar: a yellow mark at your shift point, the red zone always shown.<br><br>While the oil is cold the red zone starts lower and climbs as it warms.<br><br>The gear is the car's own. A manual that does not send it gets it from the revs and the speed, in mint.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/track.gif" width="400" alt="Track"></td>
<td><b>3. Track</b><br><br>Twelve shift lights count you into the shift and all flash at it. Beside them the gear, the lap time and how far you are ahead of or behind your best.<br><br><b>Only on a closed track, never on the road.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/turn.gif" width="400" alt="Turn"></td>
<td><b>4. Turn</b><br><br>While a route runs (BMW's navigation, Android Auto or CarPlay): the next turn, its distance and its street.<br><br>The switch The next turn while a route runs, on the HUD page, turns it on and off.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/minimal.gif" width="400" alt="Minimal"></td>
<td><b>5. Minimal</b><br><br>The gear and the speed, with the revs as a fine scale under them. For when less is more.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/map.gif" width="400" alt="Map"></td>
<td><b>6. Map</b><br><br>Our own map on the glass: the roads round you, the way you drive always up, the road you are on in light blue. On the right the speed, the limit sign when Speed limit is on, and the next turn while a route runs.<br><br>The roads come from the same OpenStreetMap map the speed limit reads; the app fetches your region once when you drive there with the internet on. CarPlay and Android Auto keep their own map: a phone's picture never reaches an app.<br><br><b>New: not tried on a car yet.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/calls-come-first.gif" width="400" alt="Calls come first"></td>
<td><b>7. Calls come first</b><br><br>Calls, messages and the lists you open with the steering wheel (the media source, playlists, recent calls) come first: our picture steps aside and comes back a moment after. While a call rings it stays off until 2 seconds after the ringing stops; during the call it is back.<br><br>While The next turn is on, our picture stays during a route; off, the car's or the phone's own turn card has the HUD.<br><br>iDrive 8 picks by itself what it shows. If it does not bring our picture back, the app offers it again after 8 seconds, then less and less often.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/where-it-sits.gif" width="400" alt="Where it sits"></td>
<td><b>8. Where it sits</b><br><br>Every HUD shows a slightly different part of its picture, and every driver sits a little differently.<br><br>Set Show on the HUD to Test, open Position, and move the picture and change its size until all of it is in view and BMW's own speed and limit sign stay free. Back to the middle starts again.<br><br>iDrive 8 gives apps only one part of the HUD, over its own speed, not the whole width. The picture fills that part.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/after-the-car-starts.gif" width="400" alt="After the car starts"></td>
<td><b>9. After the car starts</b><br><br>The picture comes about half a minute after the car's display is up. It goes as soon as the car switches off, and none comes while the car is starting or switching off.<br><br>If that display drops out twice just after something was put on the HUD, Cluster renderer turns the HUD off to protect the car, until it is updated in the Store. The line under the picture then says so.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/speed-limit.gif" width="400" alt="Speed limit"></td>
<td><b>10. Speed limit</b><br><br>With Speed limit on in Settings, a round sign shows the limit of the road you are on, from an OpenStreetMap map stored in the car. Your position stays in memory and is never logged.<br><br>The map of your region is fetched once, the first time you drive there with the internet on (a phone by USB or its hotspot, through the MGU Store). Only the map is asked for; nothing about the car is sent. The HUD page says how it goes.<br><br>A red ring is a limit someone mapped. A grey ring is the country's usual limit for that kind of road, because nobody mapped one, or a limit that changes with the time or the weather. The number turns red when you are over it by the margin you set (Limit in red over).<br><br>Map limits can be wrong or out of date. The signs on the road always come first.<br><br>Map data (c) OpenStreetMap contributors, ODbL.<br><br><b>Off until you turn it on. No speed cameras.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/instrument-cluster.gif" width="400" alt="Instrument cluster"></td>
<td><b>11. Instrument cluster</b><br><br>Instrument cluster in Settings puts our own picture on the cluster: our dials (Our dials), or six values between BMW's dials with the tyre pressures under them (Six values). Cluster picture in says when: in Sport only, or in every mode.<br><br>BMW's warning lamps, its gear and its Check Control messages always stay in sight: they are left free, and a renderer that cannot leave them free gets no picture from us. Nothing is drawn small.<br><br>While the oil is cold, the revs above the safe limit glow amber and the limit moves up as the oil warms, as on the HUD.<br><br>The picture comes two minutes after the car's display is up, to protect the cluster. It needs Cluster renderer from the Store. With its usual settings the cluster and the HUD share one place, so the HUD picture may wait while ours is on the cluster.<br><br><b>Off until you turn it on. Not tried on a car yet.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/demo-data.gif" width="400" alt="Demo data"></td>
<td><b>12. Demo data</b><br><br>Demo data shows sample values, so every page can be seen without a car. It is Off unless you turn it on in Settings, Display: Paget96 Garage never turns it on by itself.<br><br>While it is on, the pill top right says DEMO in amber where LIVE sits, and every card says DEMO. Tap the DEMO pill (or press the knob on it) and the car's own values are back at once. Demo car, in Settings while the demo is on, picks the engine the samples show.<br><br><b>Demo Off and no answer from the car yet: the pill says WAIT and the cards stay empty.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/send-a-report.gif" width="400" alt="Send a report"></td>
<td><b>13. Send a report</b><br><br>Something wrong, or a value missing? Settings, Send a report. First a screen shows every line that goes in: the app and its version, iDrive and firmware, the engine as the app found it, your changed settings and the last warnings and errors of the app. No location, nothing about your phone, and the VIN only if you tick it.<br><br>Then a QR code: scan it with your phone camera, sign in to GitHub (free), check the text and press Submit. The car needs no internet and no account, and every report helps us fix things faster.<br><br><b>Nothing is sent until you press Submit on your phone.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_hud/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>14. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
