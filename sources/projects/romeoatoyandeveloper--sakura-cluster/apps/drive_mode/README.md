# Drive Mode

<img src="icon.png" width="72" align="left" alt="Drive Mode icon">

The instrument cluster shows the drive mode you pick with the car's buttons, big in the middle and in its colour:
**SPORT** and **SPORT PLUS** in red, **COMFORT** and **ADAPTIVE** in blue, **ECO PRO** in green, **ELECTRIC** in cyan
(the car's own name for the mode, so Sport Individual shows as SPORT INDIVIDUAL, and a name we don't know shows as the
car sends it). On a plug-in hybrid the eDrive mode (HYBRID, ELECTRIC) shows under it when the car puts it in the
mode's name. Your speed and gear stay under that; BMW's gear letter and seat-belt light at the bottom stay uncovered.

A mode that doesn't show? The page on the centre screen lists **what the car sends** for the drive mode: a photo of it
in that mode says what to add.

## Getting it going

1. Install **Drive Mode** from the Store.
2. In **Cluster Themes** (if you have it), pick **Off (BMW's own cluster)** for its theme and for each drive mode:
   both apps draw on the cluster, so only one should. Drive Mode's page says so while Cluster Themes is drawing.
3. Press a drive mode button. The page on the centre screen shows the mode too, and **Turn off** gives the cluster
   back to BMW.

Settings: **On the cluster** (the drive mode, or Off) and **Units** (mph or km/h).

It runs on the same drawing engine as Cluster Themes (`shared/hud.js`), with one layout:
`hud/layouts/drivemode.json`.

## Licence

MIT like the rest of this repository; the fonts and the kit as in [NOTICE](NOTICE).
