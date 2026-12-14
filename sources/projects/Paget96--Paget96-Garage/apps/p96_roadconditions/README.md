# 车机路况面板（简中）

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

本目录提供简体中文适配。

# Road Conditions

Two things the car can tell about the road ahead: the ice risk from the outside temperature, with its last
30 minutes, and how gusty the side wind is, estimated from your steering on straight roads. One word says what
matters most. It never says the road is safe: the car measures the air and your steering, not the road. Road
Conditions only reads. It is new and has not been tried on a car yet.

![Road Conditions working](../../docs/media/p96_roadconditions/roadconditions.gif)

| Page | Screenshot |
|---|---|
| Now | ![](../../docs/media/p96_roadconditions/now.png) |
| Ice risk | ![](../../docs/media/p96_roadconditions/ice.png) |
| Side wind | ![](../../docs/media/p96_roadconditions/wind.png) |
| Card info | ![](../../docs/media/p96_roadconditions/popup.png) |
| How to use | ![](../../docs/media/p96_roadconditions/help.png) |
| Settings | ![](../../docs/media/p96_roadconditions/settings.png) |

## Pages

- **Now:** one word, the most important first: ICE RISK, GUSTY, GETTING COLD or NO WARNING, and WAITING until the car
  has sent the outside temperature. Beside it the ice and the side wind cards.
- **Ice risk:** the outside temperature against the ice band, and its last 30 minutes. ICE RISK shows at the ice line
  and below (3 °C unless you change it), in red at 0 °C and below. GETTING COLD shows up to 3 °C above the line when
  the temperature has fallen 1 °C or more; it needs 10 minutes of readings.
- **Side wind:** how much the steering moves around its average on straight stretches above 80 km/h: steady, breezy or
  gusty, the largest of the last 2 minutes, and the last 30 minutes. Curves, town and slower driving are gaps.

## What it reads from the car

Broadcast signals only: the outside temperature, the speed, the steering angle, the sideways acceleration, day or
night, the cluster's clock and the ambient light's colour. It asks no control unit anything. It starts with the car
and keeps the last 30 minutes in memory, so the charts are there when you open it; they are not saved and begin again
after a restart.

## Limits

- The outside temperature is the air's, not the road's: black ice can form without a warning here.
- The car has no wind sensor. The side wind is an estimate, and its limits (breezy from 1.5 degrees, gusty from 3) are
  not confirmed on a car yet. A rutted road also shows as corrections.
- A car that sends no steering angle gets the estimate from its sideways movement.
- It reads no rain, wiper or humidity signal, so it says nothing about a wet road.
- The info texts say °C and km/h with every Units choice.

## Works with

Made for BMWs with the MGU Store on an iDrive 7 or 8 head unit, petrol, diesel, hybrid or electric. Which of these
signals your car sends is seen only in the car; without one, its page says so.

## Settings

The Display block (the same in every Paget96 Garage app), then Ice risk at and below (0 to 6 °C, 3 °C by default) and
Units (Metric, Metric with psi, Mph with °C or Imperial, shared with the other Garage apps). Send a report is in
Settings, About: see [Send a report](../../README.md#send-a-report).

<!-- howto -->
## How to use

The same steps and moving pictures are in the app: tap **?** (How to use).

<table>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/what-it-shows.gif" width="400" alt="What it shows"></td>
<td><b>1. What it shows</b><br><br>Road Conditions reads two things the car already sends and says what they suggest: the outside temperature (ice risk) and your steering on straight roads (side wind, an estimate).<br><br>Now gives the one word that matters most. Ice risk and Side wind show the last 30 minutes. It never says the road is safe: only what these readings show.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/ice-risk.gif" width="400" alt="Ice risk"></td>
<td><b>2. Ice risk</b><br><br>At the ice line and below (Settings, 3 °C unless you change it) the app says ICE RISK. Water on bridges, overpasses and in shade can freeze while the air is still above zero. At 0 °C and below the word turns red.<br><br>The car measures the air, not the road. Black ice can form without any warning here.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/getting-colder.gif" width="400" alt="Getting colder"></td>
<td><b>3. Getting colder</b><br><br>The app keeps the last 30 minutes of the outside temperature. When it is within 3 °C above the ice line and has fallen 1 °C or more, it says GETTING COLD, before the ice line is reached. It needs 10 minutes of readings for that.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/side-wind-an-estimate.gif" width="400" alt="Side wind, an estimate"></td>
<td><b>4. Side wind, an estimate</b><br><br>The car has no wind sensor. On straight roads above 80 km/h, side gusts make you correct the wheel a little, again and again. The app measures that from the steering angle; without a steering signal it uses how much the car moves sideways.<br><br>Curves, town and slower driving are left out. A rutted road can also show as corrections.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/wet-road.gif" width="400" alt="Wet road"></td>
<td><b>5. Wet road</b><br><br>Road Conditions has no rain, wiper or humidity signal, so it cannot tell when the road is wet and does not guess. In rain: leave more distance and brake earlier.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/read-only.gif" width="400" alt="Read only"></td>
<td><b>6. Read only</b><br><br>Road Conditions only reads what the car sends anyway: the outside temperature, the speed, the steering angle, the sideways acceleration and day or night. It asks no control unit anything and changes nothing in the car.<br><br>It starts with the car and keeps the last 30 minutes in memory, so the charts are there when you open it. They are not saved: after a restart they begin again.</td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/demo-data.gif" width="400" alt="Demo data"></td>
<td><b>7. Demo data</b><br><br>Demo data shows sample values, so every page can be seen without a car. It is Off unless you turn it on in Settings, Display: Paget96 Garage never turns it on by itself.<br><br>While it is on, the pill top right says DEMO in amber where LIVE sits, and every card says DEMO. Tap the DEMO pill (or press the knob on it) and the car's own values are back at once.<br><br><b>Demo Off and no answer from the car yet: the pill says WAIT and the cards stay empty.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/howto/send-a-report.gif" width="400" alt="Send a report"></td>
<td><b>8. Send a report</b><br><br>Something wrong, or a value missing? Settings, Send a report. First a screen shows every line that goes in: the app and its version, iDrive and firmware, the engine as the app found it, your changed settings and the last warnings and errors of the app. No location, nothing about your phone, and the VIN only if you tick it.<br><br>Then a QR code: scan it with your phone camera, sign in to GitHub (free), check the text and press Submit. The car needs no internet and no account, and every report helps us fix things faster.<br><br><b>Nothing is sent until you press Submit on your phone.</b></td>
</tr>
<tr>
<td width="400"><img src="../../docs/media/p96_roadconditions/howto/your-data.gif" width="400" alt="Your data"></td>
<td><b>9. Your data</b><br><br>Everything the app reads or works out stays in its own folder on the head unit: settings, runs, trips, faults and its log. No account, no analytics, no ads, no tracking.<br><br>Your position is used only by Datalog's lap timer and the HUD's Speed limit, kept in the car and never sent. The VIN stays in the car and goes into a report only if you tick it. Only Health (Describe faults) and the HUD (a speed limit map) use the internet, through your phone and only when you ask, and they send nothing about the car.<br><br><b>The whole page: docs/DATA.md on github.com/Paget96/Paget96-Garage.</b></td>
</tr>
</table>
<!-- /howto -->
