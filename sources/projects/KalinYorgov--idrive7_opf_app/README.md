# OPF Monitor for BMW iDrive 7 (and 8)

The petrol counterpart of [sas46's DPF Monitor](https://github.com/sas46/idrive7_dpf_app): it shows the **petrol particulate filter** (OPF, *Ottopartikelfilter*) of a B48 / B58 / B38 engine on the MGU centre display. Same look, same page layout, same KOMBI notifications, built on the same iDrive 7 Kit.

**Status: tested only in the emulator and the G21 simulator, with demo data. Not yet run on a car.** The identifiers come from BMW's published SGBD for the petrol engine unit (see [Where the values come from](#where-the-values-come-from)); whether every one answers on your car is the first thing to check (Live data → Settings → *Live data: show raw replies*).

**Read-only.** The app only sends UDS `0x22` ReadDataByIdentifier to the engine unit. The DPF Monitor's experimental *regeneration request* (a diagnostic write) is not here, and `tests/app-json.test.js` fails if a write ever appears.

## Pages

| Page | What it shows |
|---|---|
| Overview | Soot load and filter temperature as BMW-style bars, the filter cutaway with soot, ash, the temperature before it and the pressure difference, and a status: *Particulate filter OK* / *Soot load high* / *Regeneration running*. |
| 3D VIEW | The cutaway, large. Soot darkens it, heat makes it glow (500–800 °C). Off under Settings → *Show 3D VIEW*. |
| Live data | Soot, pressure difference, temperature in and before the filter with their last 5 minutes; regeneration status, overrun fuel cut, temperature after the filter, modelled soot, adapted ash and total load, engine time since regeneration, distance until full of ash, pressure model correlation. With *show raw replies*: every identifier, its reply bytes and value. |
| History | Regenerations the app has watched (completed / partial / while the app was closed), and the engine unit's view of the filter's life. |

Settings: language (English), 3D view, background monitoring, soot bar scale, read rate, raw replies, km / miles, °C / °F, accent colour, iDrive or full-screen layout, renderer, demo data, and the KOMBI notifications (via [Cluster Render](https://github.com/robertnisipeanu/idrive-apps/tree/main/native/cluster-render), as in the DPF Monitor).

## How a petrol filter regenerates, and how the app sees it

A diesel's engine unit says when it regenerates (the DDE's `44BB`: requested / running), and the DPF Monitor reads that. The petrol engine unit has no such status. A petrol filter mostly cleans itself on the move: when it is hot (around 600 °C and up) and the engine cuts fuel on overrun (lifting off the throttle), oxygen reaches the soot and it burns. So `regeneration-status.js` infers a regeneration from what the DME does report:

- **burning**: the temperature in the filter (`579B`, else the one before it) is at least 600 °C, and the DME is cutting fuel on overrun (`4AD6` bit 0) *or* the soot mass fell by 0.05 g within 30 s;
- a **regeneration** starts with the first burning sample and ends after 45 s without one. One that burnt under 0.05 g is dropped (a hot overrun with nothing to burn). It is **completed** if it left little soot (≤ 0.2 g or ≤ 15 % of the start), or the DME restarted its *time since the last successful regeneration* (`5784`); otherwise **partial**, which is normal for a petrol filter;
- `5784` going back while nothing was watched is listed as *While the app was closed*.

These thresholds are estimates, not BMW figures; they are constants at the top of `regeneration-status.js`. The soot bar's full scale is likewise an estimate (5 g, or a little above the most the app has seen) until you set one.

## Where the values come from

Engine unit `0x12`, petrol DME 8.x (MDG1, SGBD `DME8FF_R`: B48 / B58 / B38 in the G series, which includes a 2020 G21 330i / 320i / M340i). Identifiers, sizes and scaling are from the public [EdiabasX SGBD reference for DME8FF_R](https://github.com/emdzej/ediabasx-docs-sgbd/blob/main/docs/sgbd/dme8ff_r.md); several of them are already read by idrive7-apps' *Live Data* and *Service* apps. **Is it your engine unit?** Live data's first row says so: the app reads the engine unit's SGBD index (`F150`) and shows *Supported* when it is one of the 19 indexes idrive7-apps' Live Data maps to DME8FF_R (`dme.js`), *Unknown* otherwise (raw replies show the index). The G21 M340i's B58 is one of these engines. A car sold without an OPF (some markets) will have the engine unit but no filter values.

They are in `apps/idrive7_opf_app/app.json` (`config.opf`), first candidate that answers wins:

| Value | DID (candidates) | Scaling |
|---|---|---|
| Soot mass in the OPF | `5444`, `5774` | s16 × 0.01 g, s16 × 0.001 g |
| Soot mass (model) | `5774` | s16 × 0.001 g |
| Ash mass (adapted) | `5446`, `558B` | s16 × 0.0078125 g, s16 × 0.001 |
| Total load (adapted) | `5448`, `558C` | s16 × 0.0078125 g, s16 × 0.001 |
| Pressure difference across the OPF (offset-corrected, filtered) | `57CC`, `57DF` | s16 hPa (= mbar) |
| Temperature in the filter | `579B` | s16 × 0.1 − 273.14 °C |
| Temperature before the filter | `55C8` (sensor), `5896`, `582F` (exhaust after catalyst, model) | s16 × 0.1 − 273.14 °C |
| Temperature after the filter | `55CE` | s16 × 0.1 − 273.14 °C |
| Overrun fuel cut | `4AD6` | bit 0 |
| Engine time since the last successful regeneration | `5784` | s32 s |
| Distance until the OPF is full of ash | `48D0` | u16 × 10 km |
| Odometer at the last filter adaptation | `548B` | u32 × 0.01 km |
| Pressure model correlation | `558D` | s16 × 0.001 |
| Engine unit variant | `F150` | 3 bytes |

Not used yet: the DME's own regeneration log (`411F`, *Ringspeicher aktiver Regenerationen*: odometer, duration, soot and ash at the start, peak temperature, reason and abort reason for each), whose byte layout the SGBD does not give; and bank-2 values for twin-unit engines (N63 / S63 / S68).

## Try it

In the emulator, on a computer (Node.js and Python 3):

```sh
node kit/tools/emu.js idrive7_opf_app        # http://localhost:8077, rebuilds on save
node tests/regeneration-status.test.js
node tests/app-json.test.js
```

`kit/tools/emu.js` builds a preview-only package when there is no `oap-sdk/` (so no BMW SDK is needed to try it). Without a car the app switches to demo data after 8 s: a loop of town driving (soot builds up), a motorway stretch (the filter heats past 600 °C) and coasting (fuel cut, the soot burns), about two minutes per loop.

## Installation

Not yet tried on a car. As with the DPF Monitor: the head unit must be rooted with [MGU Store](https://github.com/robertnisipeanu/mgu-store) installed. Add this line as a repo in MGU Store:

```text
KalinYorgov/idrive7_opf_app
```

`mgu-repo.json` describes the source build (`kit/tools/build.py idrive7_opf_app` with the head unit's own OAP SDK). The BMW OAP SDK is not distributed here; to build a package yourself, extract it from your own head unit into `oap-sdk/` (`kit/tools/extract_sdk.js`) and never commit it.

## Credits and licensing

Forked from [DPF Monitor](https://github.com/sas46/idrive7_dpf_app) 0.2.0 by sas46 (after 2bhacker9's prototype), MIT; see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The iDrive 7 Kit (`kit/`) is cauliflowermossgrape's [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) kit, MIT (`kit/LICENSE`); `kit/emu/` (the emulator's page) comes from idrive7-apps, with an `?embed=1` mode added. The Cluster Render client is Robert Nisipeanu's, MPL-2.0, unmodified.
