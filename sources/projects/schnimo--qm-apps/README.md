# Queensland Motorsport apps for iDrive 7 and iDrive 8 (MGU)

Apps for BMW iDrive 7 and iDrive 8 head units, installed with [MGU Store](https://github.com/robertnisipeanu/mgu-store).

## Install (customers)
1. Your car needs root access and MGU Store installed.
2. In the Store: **Settings → Add source** → enter `schnimo/qm-apps`, follow `main`.
3. Install **Queensland Motorsport** from the Store page. Restart the head unit when asked; the tile appears under Apps.

## Apps
| App | id | Version |
|---|---|---|
| Queensland Motorsport | `qm_motorsport` | 1.0.0 |

**Queensland Motorsport** (iDrive 7 and iDrive 8):
- **Dash**: a full-screen race dash: shift lights, boost, rev counter, lambda, oil / coolant / intake temperatures, g-meter, throttle and braking. Engine, Thermals, Fuel & ignition pages.
- **Exhaust & Tune**: exhaust flap control (open / closed / the car's own), hand back to the car when the driving mode changes, MHD map switching and Max Cooling. Disarmed and simulated until you arm it in Settings.
- **Steering-wheel shortcut** (off by default): hold the cruise control's Cancel key to switch the exhaust or the MHD map.
- **Datalogger**: 20 channels, USB export, automatic pull grading with a ghost of your best run, and a **Tune Analyser**.
- **Fault codes**: read and clear every control unit's fault memory.
- **Cluster**: a QM cluster widget on iDrive 8 (normal or big, following the cluster's layouts), F1-style shift lights over the map, popups; on iDrive 7 a whole QM cluster design (race dash, ring or dials). **HUD** with boost, temperatures and a shift bar.
- **Lights**: boost light (the ambient light follows boost), cabin light in any colour by zone (breathing, rainbow, cycle, flashing, boost-reactive), and for private property only, parked: light shows and **Light Music** (your own 16-step shows to a tempo, every outside light plus hazards).
- **Car & safety**: OBD sharing (the app steps back when an MHD adapter or another tool uses the OBD port), **Stop all** (every QM function off at once), and a **Running on the car** view of the apps and tools that are on.

The settings open on **Quick settings**; *Show all settings* reveals the rarely needed ones.

### Cluster widget and HUD
Both draw through **Cluster renderer** (`cluster-render`, from the Store's `robertnisipeanu/idrive-apps` source). Install it from the Store first, then restart the head unit.

- **Cluster widget**: Settings → Cluster → *Cluster widget* = On, then pick **Cluster renderer** in the instrument cluster's widget menu. After every Cluster renderer update the cluster forgets the pick: pick it again.
- **QM cluster backgrounds** (iDrive 8, optional tool `qm-cluster-bg` in this source): black backgrounds behind the big widget.
- **HUD**: Settings → HUD. Check BMW's own warnings and pop-ups still show.

### Safety
- Every diagnostic request goes through `apps/qm_motorsport/qm_guard.js`: only reading services pass (OBD 01/02/03/06/07/09/0A, UDS 19/22/3E), plus exactly the writes each feature needs, listed in the file that uses them (exhaust flap and MHD in `qm_guard.js`, fault clearing in `qm_faults.js`, cabin light in `qm_cabin.js`, outside lights in `qm_lights.js`). Nothing else can be sent, whatever code asks. No coding, flashing or memory writes.
- Nothing is sent to the car's units while it is parked with the head unit off (the kit's sleep guard), so the car's network is never kept awake.
- Light shows run only while parked, for a limited time, with rests between runs.

## Build and preview on a PC
Python 3 and Node.js. No car needed for a preview:
```
python3 kit/tools/build.py --preview-only qm_motorsport
node kit/tools/preview.js dist/qm_motorsport preview/out wait=8 render --set demo=on
```

## Credits
- Built on the MGU App Kit, `kit/` (cauliflowermossgrape/idrive7-apps, MIT, see `kit/LICENSE` and `kit/UPSTREAM.md`). The app starts from the kit's M Vitals app; the steering-wheel shortcut is adapted from its Live Adjustments app.
- Light sequences from Exterior Lights by Paget96 and Light Show by NamelsMissing (MIT, through the kit).
- `apps/qm_motorsport/cluster_render_client.js` is cluster-render's client (robertnisipeanu/idrive-apps), **MPL-2.0**, copied unchanged.
- Pedal and brake scaling on iDrive 8 from mfreitas84/id8_motorsportDash (MIT).
- Not made or endorsed by BMW. Use at your own risk.
