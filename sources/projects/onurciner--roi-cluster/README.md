# Roiteam · Cluster Themes

**Cluster Themes** turns the BMW iDrive 7 instrument cluster into a display you choose. Pick one of
24 themes on the centre screen, or let Comfort / Sport / Eco Pro pick one for you. It is drawn over
BMW's own cluster through [cluster-render](https://github.com/robertnisipeanu/idrive-apps), and it
only reads from the car.

**iDrive 7 only. cluster-render 0.5.1 or newer is required.**

> **Drive with BMW's warnings first.** The app's readouts are for information only. Follow BMW's own
> warnings and use *Off (BMW's own cluster)* whenever you want the original cluster back.

## Highlights

- **24 themes**, from a GT3 race dash and a current M8-style cluster to a calm highway layout, an
  80s digital dash, neon rings, gold minimalism, a sunny dog park behind glass cards, an iDrive 7-style three-card cockpit
  and a right-side media overlay that leaves BMW's own cluster around it.
- **The car's map slot in GT3, M view, Aurum, Paw, Horizon, Nocturne, Dusk and Dusk Drive.** Those eight open a window over the cluster's fixed map slot:
  BMW's own map, or the phone map from Maps on cluster (Waze, Apple Maps or Google Maps from CarPlay / Android Auto).
- **A Journey card in the other themes.** Where a map window used to be, the theme shows average speed, range,
  outside temperature, the 0-60 best, fuel and the weather in its own frame. No map, no external app needed.
- **Next-turn directions in Vector.** When a route runs in BMW's navigation, CarPlay (Apple Maps) or Android Auto,
  the middle of Vector shows the next turn, its distance, the street and the lanes; the boost/torque/power bars
  return when the route ends. "Directions in the cluster" can be set to while a route runs, near turns, or off.
- **A dog in Paw.** A sunny dog park with trees, a sandy path and a tennis ball behind frosted glass cards, and
  a little dog that stands on the card tops while you drive and wanders along them, tail wagging, when you stop.
- **A sky that follows the weather in Horizon, Dusk and Dusk Drive.** Sun or moon, clouds, rain, snow, fog or a storm, day or night,
  behind Horizon's circular speed halo and glass flight deck, Dusk's left speed arcs and black music stage, or Dusk Drive's simpler left side.
- **Nocturne: a windowless music stage.** The right half is the album cover, blurred into a soft black gradient;
  the sharp cover, title, artist and five lyric lines float over it. Silver speed arcs on the left, a borderless map
  in the middle, no boxes or glass cards.
- **Dusk: Horizon's sky over Nocturne's stage.** The left speed arcs sit over a weather and day/night sky that fades
  into black; the right half is Nocturne's blurred cover, lyrics and times, with the map borderless in the middle.
  The top right shows the two team crests facing each other inside a soft-cornered horizontal card, with the score
  (or "-") between them and the Turkish date/time below, from ESPN's public scoreboard.
- **Dusk Drive: Dusk, simplified.** The same sky, borderless map, Galatasaray card, blurred cover, lyrics and track times,
  but the left side is a 2x2 grid of soft-cornered glass cards, read Gear, Speed, Fuel, Drive Mode, with a news card
  below it. No speed or rev arcs, average or range; the Ankara weather line sits just under the map, level with the
  track progress bar.
- **Aurum: the M8 cluster in gold.** The M8-style cards, bowed rev blades and M stripes frame the Dusk Drive map in the
  middle; the fuel dial, speed, gear and drive mode move to the left card, and the right column carries the cover-and-lyrics
  media window with the news card below it.
- **Now playing.** Sport, M view, Vector, Cockpit, Media, Aurum, Paw, Horizon, Nocturne, Dusk and Dusk Drive show the car's own media:
  title, artist, elapsed and remaining time; Sport, Vector and Cockpit also draw a record and progress line.
  Paw, Horizon, Nocturne, Dusk, Dusk Drive, M view, Media and Aurum look for the album cover in this order: the car's own COVER_FILE
  (CarPlay's JPEG or Android Auto's PNG, no internet needed), then Deezer, iTunes and MusicBrainz/Cover Art Archive; they decode and cache it, and can show
  synced lyrics from LRCLIB (only the title and artist are sent): the current line and the next four beside the cover.
  Nocturne, Dusk and Dusk Drive also blur the cover across half the stage.
- **Ankara weather.** Paw, Horizon, Dusk and Dusk Drive use Open-Meteo's current Ankara weather
  (no key): temperature, the day's high and low and a condition icon, refreshed every 15 minutes and cached; Dusk
  shows the condition and temperature in its left weather line, Dusk Drive just under the map on the track progress bar's line. The "Ankara weather (online)" setting turns it off;
  it needs the head unit's internet, and stays hidden without it.
- **News in Dusk Drive and Aurum.** Dusk Drive's lower-left card and Aurum's card below the media window show one headline at a time from technology, science and sport RSS feeds:
  BBC in English, Webtekno and TRT Haber in Turkish (**News language** switches between them).
  It fetches every 30 minutes, keeps up to 1200 items (about 600 per language) on the car, changes every minute and loops until the next fetch.
  Three static lines fit most headlines; **Scroll news headlines** switches to a smooth shader ticker (off by default).
  The "Show news (online)" setting turns it off; it needs the head unit's internet through the Store's uplink.
- **Synced lyrics in Paw, Horizon, Nocturne, Dusk, Dusk Drive, M view and Aurum.** [LRCLIB](https://lrclib.net) (free, no key) returns the song's timed lines; only the
  title and artist are sent through the Store's internet uplink. The current line and the next four show beside the album
  cover, cached for the next time; when a song has no synced lyrics, its title and artist take that place instead.
- **Album art in Paw, Horizon, Nocturne, Dusk, Dusk Drive, M view, Media and Aurum.** The cover comes in this order: the car's own COVER_FILE
  (the phone's artwork, no internet needed), then a Deezer search, the iTunes Search API and MusicBrainz/Cover Art Archive. A car cover
  that arrives late replaces an online one. The first answer is decoded on the car, cached as 128×128 RGBA and used sharp (and blurred in Nocturne, Dusk and Dusk Drive). Deezer and
  iTunes get only the title and artist; MusicBrainz also gets the album, at most one request a second.
- **Speed camera warning in Media.** Fixed cameras from OpenStreetMap; when one is within 1 km ahead, a red RADAR card appears over the left speed gauge and disappears after it is passed. Needs a GPS fix and internet for fresh camera data; the last answer is cached.
- **A small media cache.** Saved covers stop at 60 files / 8 MB, lyrics at 40 songs, and older ones are pruned.
  The Map tab shows the size and has a **Clear cache** button; the current song stays on screen.
- **Live car data.** Speed, gear and drive mode, revs, boost, oil and coolant, intake air, fuel,
  range, outside temperature, tyre pressures and temperatures, G-forces, power and torque.
- **Shift lights and warnings** that follow your redline, shift point and cold-engine guard.
- **Theme pictures in the app**, so the centre screen shows what each theme looks like before you
  pick it, in a warm-black, champagne-accented interface built for the car.

## Themes

| Theme | What it is |
|---|---|
| **GT3** | A race dash with 18 shift lights, a segmented rev bar, speed, rpm, last shift, boost, fuel and a map window over the car's map slot. |
| **M** | A current M8-style cluster: two bowed rev blades, gear and speed, a tyre block, setup bars, fuel and oil dials. |
| **M view** | BMW's newer M view: curved speed and rev scales, dark panels, a borderless navigation window in the middle at Dusk Drive's position, and a rounded media window with the album cover, title, five synced lyric lines and track times inside the right panel. |
| **Vector** | A race-sim dash: a segmented rev ring, ring gauges, live next-turn directions, boost/torque/power bars, a music panel and an octagonal readout window. |
| **Sport** | BMW Live Cockpit Sport: blue speed and red rev brackets around the speed, gear and road, with a Journey card on the left and a now playing card on the right. |
| **Minimal** | One huge speed, the gear beside it, a thin rev line and a thin fuel line. |
| **Track** | A race-dash frame with all four tyre pressures and temperatures, a big gear, speed, boost and configurable readouts. |
| **Drag** | A full-width shift bar, a 0-60 mph / 0-100 km/h timer, peak boost and the run's data. |
| **Rally** | A rev arc across the top, a huge gear, a G-meter, boost and configurable readouts. |
| **Retro 80s** | Amber seven-segment digits with faint unlit 8s, bar graphs and an 80s digital clock. |
| **Cruise** | A calm highway layout with a soft white speed, a row of figures and the average moving speed. |
| **Dyno** | BMW M-coloured telemetry tiles: twelve sensor tiles, two tall power/torque tiles and warning flashes. |
| **Ribbon** | A single ribbon of light that fills with the revs, a thin speed and optional holiday editions. |
| **Atlas** | The left half is a trip panel: clock, average speed, range, outside temperature and fuel; speed, gear and a compact readout stack sit on the right. |
| **Volt** | Pikachu-yellow electric arcs that gather and reach further out as the speed climbs, with a rev ring and a little mascot. |
| **Twin** | Two round dials: a speed arc on the left, a segmented rev arc around the gear on the right, and a calm centre column. |
| **Cockpit** | An iDrive 7-style three-card view: a Journey card on the left, shift lights/speed/drive data in the middle, and now playing on the right. |
| **Media** | A compact now-playing panel over the right-hand media area only: cover, title, artist, progress and times. BMW's speed, map and gauges stay visible around it. |
| **Aurum** | The M8-style cluster in the warm gold palette: black cards, bowed rev blades and the M stripes frame the Dusk Drive map in the middle; the fuel dial, speed, gear and drive mode move to the left card, and the right column carries the Dusk Drive media window (album cover, five synced lyric lines and track times) with the news card below it. |
| **Paw** | A sunny dog park, edge to edge: a blue sky with soft clouds, trees, a green meadow, a sandy path and a tennis ball, behind frosted glass cards. The centre card is the car's map slot with the next turn in its header; the left card is speed, gear and drive mode, the right card draws the album cover, with five synced lyric lines beside it and the theme's title, artist and progress below. Fuel/range, Ankara weather, 0-60 and tyre pressures sit in four glass cards, with clock, range and outside temperature in a glass bar, and a little dog that stands on the card tops while you drive and wanders when you stop. |
| **Horizon** | A weather-driven sky, edge to edge: a sun or moon, stars, layered clouds, rain, snow, fog or a storm, with distant hills. A circular speed halo with speed and rpm arcs on the left, the map slot in the middle, album cover and five synced lyric lines on the right with the song and artist below, and a glass flight deck with Ankara weather, range, fuel, tyre pressures and the 0-60 timer. |
| **Nocturne** | A black, windowless music stage. The right half is the album cover, blurred and stretched into a soft black gradient; the sharp 128×128 cover, title, artist and five synced lyric lines float over it. Silver speed arcs on the left with gear, drive mode, average, range and fuel, a borderless map in the middle, no boxes or glass cards. |
| **Dusk** | Horizon's weather and day/night sky behind the left speed arcs, fading into Nocturne's black stage. The right half carries the blurred album cover, sharp cover, title, artist and five synced lyric lines, with the two Galatasaray match crests, score and date at the top; the car's map slot is borderless in the middle, with no boxes or glass cards. |
| **Dusk Drive** | Dusk's sky, map, Galatasaray card and media stage with a simpler left side: a 2x2 grid of soft-cornered glass cards, read Gear, Speed, Fuel, Drive Mode, with a news card below it, and no arcs, average or range. The news card rotates a technology, science or sport headline every minute; the Ankara weather line sits just under the map, level with the track progress bar. |

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-gt3.png" width="100%" alt="GT3 theme"><br><sub><b>GT3</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-m.png" width="100%" alt="M theme"><br><sub><b>M</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-mview.png" width="100%" alt="M view theme"><br><sub><b>M view</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-vector.png" width="100%" alt="Vector theme"><br><sub><b>Vector</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-sport.png" width="100%" alt="Sport theme"><br><sub><b>Sport</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-minimal.png" width="100%" alt="Minimal theme"><br><sub><b>Minimal</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-track.png" width="100%" alt="Track theme"><br><sub><b>Track</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-drag.png" width="100%" alt="Drag theme"><br><sub><b>Drag</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-rally.png" width="100%" alt="Rally theme"><br><sub><b>Rally</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-retro80s.png" width="100%" alt="Retro 80s theme"><br><sub><b>Retro 80s</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-cruise.png" width="100%" alt="Cruise theme"><br><sub><b>Cruise</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-dyno.png" width="100%" alt="Dyno theme"><br><sub><b>Dyno</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-ribbon.png" width="100%" alt="Ribbon theme"><br><sub><b>Ribbon</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-atlas.png" width="100%" alt="Atlas theme"><br><sub><b>Atlas</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-volt.png" width="100%" alt="Volt theme"><br><sub><b>Volt</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-twin.png" width="100%" alt="Twin theme"><br><sub><b>Twin</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-cockpit.png" width="100%" alt="Cockpit theme"><br><sub><b>Cockpit</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-aurum.png" width="100%" alt="Aurum theme"><br><sub><b>Aurum</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-paw.png" width="100%" alt="Paw theme"><br><sub><b>Paw</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-horizon.png" width="100%" alt="Horizon theme"><br><sub><b>Horizon</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-nocturne.png" width="100%" alt="Nocturne theme"><br><sub><b>Nocturne</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/cluster-dusk.png" width="100%" alt="Dusk theme"><br><sub><b>Dusk</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-duskdrive.png" width="100%" alt="Dusk Drive theme"><br><sub><b>Dusk Drive</b></sub></td>
    <td align="center" width="33%"><img src="docs/images/cluster-media.png" width="100%" alt="Media overlay theme"><br><sub><b>Media</b></sub></td>
  </tr>
</table>


<p align="center">
  <img src="docs/images/page-cluster-themes.png" width="900" alt="The Cluster Themes gallery on the centre screen">
</p>

## What it can show

- **Navigation:** GT3, M view, Aurum, Paw, Horizon, Nocturne, Dusk and Dusk Drive open the car's map slot (BMW's map or the phone map from Maps on cluster); the other themes show a Journey card with average speed, range, outside temperature, the 0-60 best, fuel and the weather.
- **Media:** now playing from the head unit, with title, artist and track progress in Vector,
  Cockpit, Media and Aurum. Paw, Horizon, Nocturne, Dusk, Dusk Drive, M view, Media and Aurum draw the album cover
  (the car's own COVER_FILE first, then Deezer, iTunes and MusicBrainz) and can show synced lyrics from LRCLIB in the same
  card; Nocturne, Dusk and Dusk Drive also fill half the screen with a blurred copy.
- **Engine and drive:** rpm, speed, gear and shifter programme, drive mode, boost, intake air,
  torque and power, oil and coolant, fuel and range.
- **Chassis:** tyre pressure and temperature per corner, lateral and longitudinal G, a G-meter
  with a trail and grip envelope, and a 0-60 mph / 0-100 km/h timer.
- **Driving aids:** shift lights and shift bar, last-shift grading, cold-engine rev guard, oil /
  coolant / boost warnings, night colours, holiday lights, and a demo drive for trying it parked.
- **Personalisation:** theme per drive mode, configurable readouts on the themes that support
  slots, badge and BMW lettering, units, clock and time zone, fuel tank size, redline and shift
  point, driver-camera space, and calibration layouts.

## Requirements

- BMW MGU head unit on **iDrive 7**.
- [cluster-render](https://github.com/robertnisipeanu/idrive-apps) **0.5.1 or newer**, installed
  from the `robertnisipeanu/idrive-apps` Store source. The Store cannot install it by itself.
- [MGU Store](https://github.com/robertnisipeanu/mgu-store) to install and update the app.

The app does not need the Store's own Renderer; it draws the cluster through cluster-render and
uses the head unit's normal centre-screen renderer for its page.

## Install

### From the Store

1. In the MGU Store, add the source `robertnisipeanu/idrive-apps` and install **Cluster renderer**
   (0.5.1 or newer).
2. Add the source `onurciner/roi-cluster`, following the **main** branch.
3. Install **Cluster Themes**. The head unit builds the package itself.

The app repository is [github.com/onurciner/roi-cluster](https://github.com/onurciner/roi-cluster).

### From a USB stick

Clone the Store and this repository, then write both to the stick and install from the Store's
**USB** page:

```sh
git clone https://github.com/robertnisipeanu/mgu-store.git
git clone https://github.com/onurciner/roi-cluster.git
node mgu-store/deploy/mgu-install.js usb-repo /media/<your-stick> /path/to/roi-cluster
```

Run the command again after an update; the Store offers the app again when its `version` in
`app.json` goes up.

### Build a package yourself

With an `oap-sdk/` extracted from your own unit (see `docs/cluster-themes.md`), run:

```sh
python3 kit/tools/build.py roiteam_cluster_themes
```

This writes two packages in `dist/`:

- `roiteam_cluster_themes@<version>.tgz` — the Store's npm-format app package
- `roiteam_cluster_themes@<version>.mgu` — the app bundle for the Store's deploy tool

Give the `.tgz` (or `.mgu`) to `usb-repo` as an input; do not copy it to the stick separately:

```sh
node mgu-store/deploy/mgu-install.js usb-repo /media/<your-stick> dist/roiteam_cluster_themes@<version>.tgz
```

Then plug the stick in and install it from the Store's **USB** page. Keep the files to yourself:
they contain BMW's SDK.

## Use

Open **Cluster Themes** from the apps menu on the centre screen.

- **Themes:** the gallery shows ten themes a page, with arrows for the rest. Tap a theme to show
  it. The selected theme is highlighted.
- **Off (BMW's own cluster):** pick it to stop drawing and get BMW's cluster back.
- **Drive modes:** with *Change with the drive mode* on, Comfort, Sport and Eco Pro each use the
  theme picked for them. Turn it off to keep one theme everywhere.
- **Map:** enable *Show map inside the theme* in GT3, M view, Aurum, Paw, Horizon, Nocturne, Dusk or Dusk Drive to open the car's map slot. Set
  Instrument cluster > Central display area to Map view; the slot shows BMW's own map, or the phone map
  from Maps on cluster (Waze, Apple Maps, Google Maps via CarPlay / Android Auto).
- **Readouts:** GT3, M, Track, Drag, Rally, Retro 80s and Dyno have configurable readout slots.
- **Settings:** units, clock and time zone, fuel tank size, redline, shift point, cold guard,
  warnings, online news and its language, speed-camera warnings (Media overlay), night colours, holiday editions, driver-camera space and demo data.

The app is read-only: it does not send anything to the car. Its log and diagnostic file live in
`/var/opt/public/oap/oap_<uid>/data/` on the unit.

## Safety

Cluster Themes draws over BMW's own instrument cluster. The information is provided for
convenience and is not a replacement for BMW's warnings, telltales or service information. Use
*Off* whenever you need the original cluster, and drive with your own judgement. Use at your own
risk.

## Development

The repository contains the complete cluster engine, the theme layouts and the preview tooling.
Node 18+ and Python 3 are needed on the computer; the app itself runs on the unit's Node 8.

```sh
python3 kit/tools/build.py --preview-only roiteam_cluster_themes   # stage without an SDK
python3 kit/tools/build.py roiteam_cluster_themes                  # build a package (needs oap-sdk/)
node kit/tools/emu.js roiteam_cluster_themes                       # live emulator: http://localhost:8077
node kit/tools/test_cluster_themes.js                            # stage, start, draw the default theme
node bench/server.js                                             # cluster bench: http://localhost:8078
```

- Theme layouts: `apps/roiteam_cluster_themes/hud/layouts/*.json`
- Colours: `shared/hud_themes.js`
- Engine: `shared/hud.js` (the widget reference is at the top of the file)
- Preview pictures: `tools/previews.py`
- Full development notes: [docs/cluster-themes.md](docs/cluster-themes.md)
- Bench and signal controls: [bench/README.md](bench/README.md)

The project is currently **0.67.0**.

## Credits and licences

Cluster Themes is based on [bimmer-lab](https://github.com/bimmer-lab/apps)'s app (0.19.0, MIT).
The themes, the centre-screen page, the drawing engine, the bench and the tools are their work;
this repository keeps that credit and adds the install fix, the unit-fitting build step, the new
themes and the renderer/preview fixes. The complete app manual is in
[apps/roiteam_cluster_themes/README.md](apps/roiteam_cluster_themes/README.md).

- **Cluster renderer** and its client: [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps),
  MPL-2.0 for `shared/cluster_render_client.js`.
- **MGU App Kit** and emulator: [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps),
  MIT; fonts under the Ubuntu Font Licence and SIL OFL; the emulator's draw engine is GPL-3.0-or-later.
- **Cluster Themes app:** bimmer-lab, MIT, Copyright (c) 2026 bimmer-lab.
- **BMW's SDK** and packages containing it are never published in this repository.

The full notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and
[apps/roiteam_cluster_themes/NOTICE](apps/roiteam_cluster_themes/NOTICE).
