<h1 align="center">Hazway Cluster</h1>

<p align="center">An original instrument cluster in black, white and Portimao Blue with the Hazway logo, for BMW iDrive 7 (MGU) head units, installed through the community MGU Store.</p>

<p align="center"><img src="docs/images/hazway.png" width="900" alt="The Hazway cluster at 45 mph in fourth, playing music"></p>

## What it shows

An original design, not a copy of any BMW cluster:

- **Middle:** the Hazway H, large,, with a road running into it. The road's centre dashes move with your speed.
- **Speed and gear:** on one row either side of the logo, the same size: the speed in mph on the left with a blue line under it that fills with speed, the gear on the right with a matching line that fills with the revs and the drive mode (COMFORT, SPORT ...) under it.
- **Bottom:** a rising wedge of rev segments, 0 to 8000 rpm: Portimao Blue, white in the shift zone, red past the redline.
- **Now playing:** the song title and artist in the middle, on both layouts, from whatever the car itself shows as playing (Spotify or any app over CarPlay or Bluetooth). There's room for long names in full; only a very long one drops to a smaller size and, past that, ends in "...". Empty when nothing plays; it never touches the rev bars.
- **Far sides:** slim fuel (left) and oil temperature (right) bars. Low fuel and hot oil turn red; cold oil is blue.
- **Bottom strip:** the clock, the range in miles and the outside temperature. BMW's own gear letter and warning lights stay visible.
- **Font:** Outfit, a clean geometric typeface. **Colours:** black, white and Portimao Blue.

### Hazway Track (Sport and Sport Plus)

<p align="center"><img src="docs/images/hazway-track.png" width="900" alt="Hazway Track in Sport"></p>

The same style for spirited driving: a smaller H, and in the middle live **torque in Nm** and **power in bhp**, each with a bar that fills as you accelerate and holds its peak for a moment. The 0-60 mph timer (with your best) sits under the speed, boost and oil temperature under the gear. Torque comes from the car's own engine torque signal; power is worked out from torque and revs, and the bars are scaled to the B58's 500 Nm and 285 kW (`config.engine` in app.json).

### Shift light

A row of Portimao Blue segments along the top fills from both ends in towards the logo as you near the shift point, then the whole row flashes. By default it counts in over the last second before the shift point, by how fast the revs are climbing; Settings → Shift lights can set it to a fixed rpm band instead. Set your redline and shift point in Settings.

### Start-up and mode change animation

Each time Hazway comes on (starting the car, or changing drive mode) the H draws itself in, the road runs out of it, and the revs and shift light sweep up and back down. While the car is moving, the revs and shift light always show the real values: only the logo draws in and a glint runs along the shift light.

<p align="center"><img src="docs/images/hazway-startup.png" width="480" alt="Start-up animation frames"></p>

### Drive modes

Out of the box **Change with SPORT / COMFORT / ECO PRO** is on: Comfort and Eco Pro show **Hazway**, Sport and Sport Plus show **Hazway Track**. Each one can be changed (or set to Off) in Settings.

It is set up for a UK G20 M340i: mph and miles, °C, psi, bhp, a 24-hour clock on UK time, a 59 L tank, and the B58's 500 Nm and 285 kW. With the Waze map turned on, the road and logo make way for the map in the middle.

## Hazway Music

<img src="docs/images/music-icon.png" width="72" align="left" alt="Hazway Music icon">

A second app for the centre screen: what's playing with its **lyrics, timed to the song**, and with your Spotify linked, **album art, play / pause / skip and your playlists**. Same Hazway look.

<p align="center"><img src="docs/images/music-now.png" width="900" alt="Hazway Music: now playing with timed lyrics"></p>

- **Now Playing:** the song, artist and album, a progress bar, and the lyrics: the line being sung large in white, the lines around it smaller, moving on with the song. Timing a little off? Nudge it with − / + (0.25 s steps), it's remembered.
- **Works without linking anything:** it follows whatever the car shows as playing (Spotify through CarPlay, the radio, Bluetooth, USB), finds the lyrics for it and shows the real album cover (looked up on Deezer) in place of the Hazway disc.
- **With Spotify linked (Premium):** album art, the buttons play, pause and skip on your phone's Spotify (so through CarPlay), and the **Playlists** tab starts any of your playlists. Spotify's own position makes the lyric timing exact.
- **Lyrics** come from [LRCLIB](https://lrclib.net), a free open lyrics database, and, when it has nothing timed, from NetEase Cloud Music's much bigger catalogue. Only the same song at the same length is used, so a live or radio version's timing never gets in. Songs you've played before are kept on the car and show without internet. The rare song neither has says so.
- **Settings:** lyrics while driving (on by default; turn off to hide them on the move), lyrics size, timing.

<p align="center"><img src="docs/images/music-playlists.png" width="900" alt="Your Spotify playlists"></p>

**Internet:** lyrics and Spotify need the car online through MGU Store's **internet uplink** (Store → Settings → Internet): your phone's hotspot over Wi-Fi, a USB Ethernet or LTE stick, or USB tethering. Note: tethering an iPhone **over USB** stops USB music from that phone while it tethers; Wi-Fi hotspot or a stick avoids that.

**Linking Spotify** (once): open the **Spotify** tab, tap **Link Spotify**, scan the code with your phone, sign in to Spotify and tap **Agree**. The car never sees your password: the page on this repository's GitHub Pages (`docs/spotify/`) just passes Spotify's one-time code to the car, which can only use it with a secret that never leaves the car. Unlink there any time.

<p align="center"><img src="docs/images/music-link.png" width="900" alt="Linking Spotify with a QR code"></p>

It needs a Spotify app of your own (free, at developer.spotify.com, needs Premium): its Client ID goes in `apps/hazway_music/app.json` → `config.spotify.clientId`, with the redirect URI `https://inwoodharrison-cpu.github.io/Hazway-Cluster-/spotify/` and this repository's GitHub Pages on (`main`, `/docs`).

## Install on the car

1. Put this folder's contents on the `main` branch of a GitHub repository of your own. `mgu-repo.json`, `apps/`, `shared/`, `kit/` and `tools/` must be at the top of the repository, not inside another folder.
2. In **MGU Store** on the car, open **Settings → Add source**, enter `your-github-name/your-repo-name` and pick the **main** branch. (A private repository needs a GitHub token in the Store.)
3. Keep the official `robertnisipeanu/idrive-apps` source added too: the Store installs the **cluster-render** dependency from it.
4. Install **Hazway Cluster** (and **Hazway Music** if you want it). The Store builds it on the head unit using the BMW SDK from a stock app already there, so no BMW files are in this repository.
5. **With the car parked**, open **Hazway Cluster** from the apps menu. It follows the drive mode buttons straight away (see Drive modes); turn that off on the Themes page to pick one layout, or Off for BMW's own cluster.

## First drive checklist (parked)

This has been built and run on the desktop test bench, not yet on a car. Before you drive with it:

- Check the speed, gear, fuel, range and oil temperature against BMW's own readouts.
- Check that BMW's warning lights still show on top.
- Compare the torque and power readings with the M sport display on the centre screen, if you have it.
- Press Comfort, Sport and Sport Plus and check each shows the layout you expect.
- Check the shift light comes on before your redline (Settings: redline and shift point).
- Play something on Spotify and check the title and artist show in the middle (some cars or firmware may not share it).
- Check that picking **Off** brings back BMW's cluster, and again after switching the car off and on.
- The clock is set to UK time; change the time zone in Settings if the car is elsewhere (it also decides when the night colours come on).

Don't change settings while driving. This is an unofficial app, not approved or supported by BMW, and you use it at your own risk (see LICENSE).

## Updating it

Change the files, raise `"version"` in `apps/hazway_cluster/app.json`, and push. In MGU Store press **Check now** and update.

## Testing on a computer

Needs Node and Python 3.

```sh
node bench/server.js hazway_cluster      # then open http://localhost:8078
```

The bench builds the app the same way the Store does and shows the cluster with its real shaders. Pick Hazway in its settings panel and use the sliders to feed speed, revs and so on. `node tools/shader_budget.js --all` checks the shaders against limits seen on real cars.

## Credits

The design (shaders.js `hzdash`, layout `hazway.json`) is new. The engine underneath is [bimmer-lab/apps](https://github.com/bimmer-lab/apps) (Cluster Themes, MIT), which uses cauliflowermossgrape's MGU App Kit (MIT) and Robert Nisipeanu's cluster-render client (MPL 2.0). Fonts are under the SIL Open Font License. See `apps/hazway_cluster/NOTICE`.
