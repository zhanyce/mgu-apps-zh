# DPF Monitor for BMW iDrive 7

![DPF Monitor](apps/idrive7_dpf_app/icon.png)

**Read-only diesel particulate filter monitoring app for BMW MGU (ID7).**

A standalone app for monitoring DPF conditions directly on the iDrive display. Developed and tested on a BMW X5 G05 25d; other vehicles and DDE variants have not been validated. Feel free to open an issue to fix eventual issues.

## Features

- Overview with soot load and regeneration status.
- Live Data with recent trends and optional raw diagnostic replies.
- Regeneration history and demo mode.
- Automatically starts with MGU in background (can be disabled in settings).
- Regeneration notifications on Kombi (it needs [cluter-renderer](https://github.com/robertnisipeanu/idrive-apps/tree/main/native/cluster-render) from MGU Store)
- GPU rendering through the iDrive 7 Kit.
- Optional experimental Regeneration page, disabled by default. Its action button is a non-functional placeholder a the moment; no regeneration request is sent. Will be implemented in v0.2.0

## Screenshots

### Overview
![Overview](screenshots/overview.gif)

### Live Data
![Live Data](screenshots/live_data.png)

### Regeneration History
![History](screenshots/history.png)

### Notifications on Kombi
![History](screenshots/kombi.jpg)

## Installation

Requires the Idrive unit to be rooted and [mgu-store](https://github.com/robertnisipeanu/mgu-store) to be installed, then add this line as a repo

```text
sas46/idrive7_dpf_app
```

The repository includes `mgu-repo.json` for source builds. The BMW OAP SDK is not distributed here.

## Language and translations

Open **Settings → Language**, the first setting, and select **English**, **简体中文** (Simplified Chinese) or **Italiano** (Italian). English is the default. All languages ship in one package and the app saves your choice.

1. To review an existing translation, open the [Italian catalog](translations/languages/it.json) or the [Simplified Chinese catalog](translations/languages/CN.json). To add a language, copy the [translation template](translations/template.json) into [the language folder](translations/languages) under a new name such as **de.json**.
2. Set `name` to the native language name, such as `Italiano` or `Deutsch`. Inside `strings`, keep the English keys exactly as shown and translate the values on the right. Empty values use an available kit translation or fall back to English. Preserve units and identifiers. “Regeneration requested” means waiting for suitable conditions. “Regeneration running” means the cycle has started. “Regeneration starts at” refers to soot mass in grams.
3. Use the [phrase guide](#phrase-guide) to find each label. Save on a branch in your fork and open a pull request against main. Mention the language and screens covered. Include a screenshot if characters are missing or labels are clipped.

A minimal Italian file:

```json
{"name":"Italiano","strings":{"Language":"Lingua","Regeneration requested":"Rigenerazione richiesta"}}
```

Simplified Chinese translation and font contributions by JackieZ123430 ([original pull request](https://github.com/sas46/idrive7_dpf_app/pull/2)).

## Local development (Windows)

Requirements: Python 3, Node.js and the OAP SDK obtained from your own MGU. Place the SDK in `oap-sdk/` at the project root (including `index.js` and `package.json`). Never commit it.

```cmd
python kit\tools\build.py idrive7_dpf_app
node kit\tools\preview.js dist\idrive7_dpf_app preview BTN_LIVE BTN_HISTORY
node tests\readonly-diag.test.js
```

The preview uses simulated data. The diagnostic test checks the read-only interface.

## WIP and experimental page and limitations

Enable the regeneration page in Settings > Experimental. It displays coolant temperature, exhaust temperature before the DPF, distance since last regeneration and regeneration lock status. Reference thresholds and lock-state interpretation remain unverified across DDE variants.

DPF Monitor recognizes DID 44BB values 1 and 6 as requested, and 2 and 4 as running. When the DDE still reports requested and a fresh exhaust temperature reading upstream of the DPF exceeds 470 °C, the app infers that regeneration is running. Overview, history and cluster notifications use this interpretation. Live Data retains the raw diagnostic reply.

**Forcing a regen is not recommended.** This version does not initiate regeneration, it will be implemented with v0.2.0


## Credits and licensing

See [third-party notices](THIRD_PARTY_NOTICES.md) and [changelog](CHANGELOG.md). The upstream Kit retains its MIT license and fonts retain their respective licenses. The DPF application is prepared for distribution under the [MIT license](LICENSE). Third-party components retain their respective licenses.

## Preview

Experimental page (development preview with simulated data; not an in-car screenshot):

![Experimental regeneration page](screenshots/regeneration-demo.png)

## Phrase guide

| English key | Screen or control |
| --- | --- |
| `A longer drive at a steady speed helps the filter to clean itself` | Overview |
| `ARE YOU REALLY SURE?` | Regeneration |
| `Always` | Settings → Demo data |
| `Ash` | Overview → filter illustration |
| `At a steady speed` | Shared label or kit vocabulary; no dedicated menu item |
| `Auto` | Settings → Demo data |
| `Auto (learned)` | Settings → Regeneration starts at |
| `Average` | Overview, Live data, History |
| `Average interval` | Live data |
| `Average regeneration interval` | Live data → Raw replies |
| `Background` | Shared label or kit vocabulary; no dedicated menu item |
| `Background monitoring` | Settings → Monitor DPF in background |
| `Before DPF` | Live data, Overview → filter illustration |
| `Before oxidation catalyst` | Live data |
| `Blue` | Settings → Highlight colour |
| `COOL` | Shared label or kit vocabulary; no dedicated menu item |
| `Celsius` | Settings → Temperature unit |
| `Cluster Render status` | Shared label or kit vocabulary; no dedicated menu item |
| `Code` | Shared label or kit vocabulary; no dedicated menu item |
| `Command` | Shared label or kit vocabulary; no dedicated menu item |
| `Completed` | History, KOMBI / Cluster Render status |
| `Connecting` | Live data → Raw replies, KOMBI / Cluster Render status |
| `Connecting...` | Shared label or kit vocabulary; no dedicated menu item |
| `Current conditions / reference requirements` | Regeneration |
| `DDE command unverified. Nothing sent.` | Regeneration |
| `DEMO` | Overview → filter illustration |
| `DPF Monitor` | Shared label or kit vocabulary; no dedicated menu item |
| `DRIVE` | Shared label or kit vocabulary; no dedicated menu item |
| `Demo data` | Settings → Demo data |
| `Demo: nothing is saved` | History |
| `Diagnostic link down` | Shared label or kit vocabulary; no dedicated menu item |
| `Distance between regenerations (km)` | History |
| `Distance since last regeneration` | Regeneration |
| `Distance since regeneration` | Live data → Raw replies |
| `Duration` | History, KOMBI / Cluster Render status |
| `EDRIVE` | Shared label or kit vocabulary; no dedicated menu item |
| `Enable cluster notifications (requires Cluster Render)` | Settings → Enable cluster notifications (requires Cluster Render) |
| `Enable regeneration page` | Settings → Enable regeneration page |
| `Ended, checking...` | History |
| `Engine coolant` | Regeneration |
| `Engine time since regeneration` | Live data, Live data → Raw replies |
| `Engine unit 0x` | Live data → Raw replies |
| `Engine unit memory` | History |
| `Exhaust before DPF` | Regeneration |
| `Exhaust temperature before DPF` | Overview, Live data → Raw replies |
| `Exhaust temperature before oxi cat` | Live data → Raw replies |
| `Experimental` | Settings → Enable regeneration page, Regeneration |
| `FORCE REGEN` | Regeneration |
| `FORCING REGEN IS NOT RECOMMENDED` | Regeneration |
| `Fahrenheit` | Settings → Temperature unit |
| `Flow resistance` | Live data |
| `Flow resistance (filtered)` | Live data → Raw replies |
| `Fuel` | Overview, Live data |
| `Fuel since regeneration` | Live data, Live data → Raw replies |
| `Full screen` | Settings → Screen layout |
| `GPU 60 fps (default)` | Settings → Renderer |
| `Highlight colour` | Settings → Highlight colour |
| `History` | Live data, History, Navigation |
| `History  -  last 5 min` | Live data |
| `Idle (no active notification)` | KOMBI / Cluster Render status |
| `Inactive` | Live data |
| `Incorrect use may damage the DPF or engine.` | Regeneration |
| `Instrument cluster (requires Cluster Render)` | Settings → Enable cluster notifications (requires Cluster Render), Settings → Regeneration requested, Settings → Regeneration in progress, Settings → Regeneration completed, Settings → Notification display mode, Settings → Notification duration, Settings → Show test notification (ON / OFF) |
| `Interrupted` | History |
| `Interruption status` | Live data |
| `Interval` | Overview, Live data, History |
| `LEVEL` | Shared label or kit vocabulary; no dedicated menu item |
| `Language` | Settings → Language |
| `Length` | Shared label or kit vocabulary; no dedicated menu item |
| `Link down` | Live data → Raw replies |
| `Link up` | Live data → Raw replies |
| `Live data` | Live data, Navigation |
| `Live data: show raw replies` | Settings → Live data: show raw replies |
| `Lock status` | Live data |
| `MONITOR` | Shared label or kit vocabulary; no dedicated menu item |
| `Monitor DPF in background` | Settings → Monitor DPF in background |
| `Never` | Settings → Demo data |
| `Next regeneration in approximately` | Overview |
| `No` | Overview, Live data → Raw replies, History, Regeneration, KOMBI / Cluster Render status, Overview → filter illustration |
| `No answer` | Live data → Raw replies |
| `No data` | Overview |
| `No diagnostic link` | Shared label or kit vocabulary; no dedicated menu item |
| `No reading from the engine unit` | Shared label or kit vocabulary; no dedicated menu item |
| `No regeneration recorded yet` | History |
| `No reply - is the ignition on?` | Shared label or kit vocabulary; no dedicated menu item |
| `Not available on this vehicle` | Shared label or kit vocabulary; no dedicated menu item |
| `Notification display mode` | Settings → Notification display mode |
| `Notification duration` | Settings → Notification duration |
| `Now` | History, Overview → filter illustration |
| `OFFLINE` | Shared label or kit vocabulary; no dedicated menu item |
| `OXI CAT` | Shared label or kit vocabulary; no dedicated menu item |
| `Oil ash in the filter` | History |
| `Oil ash mass` | Live data, Live data → Raw replies |
| `Open this app while a regeneration is running to record it.` | History |
| `Orange` | Settings → Highlight colour |
| `Overview` | Overview, Overview → filter illustration, Navigation |
| `Particulate filter` | Overview |
| `Particulate filter OK` | Overview |
| `Peak` | History |
| `Persistent notification bar` | Settings → Notification display mode |
| `Pressure` | Live data, Overview → filter illustration |
| `Pressure difference` | Live data, Overview → filter illustration, Live data → Raw replies |
| `Preview only. DDE command unavailable.` | Regeneration |
| `Process` | Shared label or kit vocabulary; no dedicated menu item |
| `REGENERATING` | Shared label or kit vocabulary; no dedicated menu item |
| `Rate` | Shared label or kit vocabulary; no dedicated menu item |
| `Read the engine unit every` | Settings → Read the engine unit every |
| `Reading from` | Shared label or kit vocabulary; no dedicated menu item |
| `Reading...` | History |
| `Red` | Settings → Highlight colour, Overview → filter illustration |
| `Red from` | Shared label or kit vocabulary; no dedicated menu item |
| `Reference values only; DDE-specific conditions unverified.` | Regeneration |
| `Regeneration` | Overview, Live data, History, Regeneration, KOMBI / Cluster Render status, Navigation |
| `Regeneration at approx.` | Overview |
| `Regeneration completed` | Settings → Regeneration completed, KOMBI / Cluster Render status |
| `Regeneration due` | Overview |
| `Regeneration from approx.` | Overview |
| `Regeneration in progress` | Settings → Regeneration in progress |
| `Regeneration interruption status` | Live data → Raw replies |
| `Regeneration lock status` | Live data → Raw replies |
| `Regeneration locked` | Regeneration |
| `Regeneration request` | Overview, KOMBI / Cluster Render status, Live data → Raw replies |
| `Regeneration requested` | Settings → Regeneration requested, Overview, KOMBI / Cluster Render status |
| `Regeneration running` | Overview, KOMBI / Cluster Render status |
| `Regeneration starts at` | Settings → Regeneration starts at |
| `Regeneration status` | Overview, Live data |
| `Regeneration status unknown` | Overview |
| `Regenerations` | History |
| `Renderer` | Settings → Renderer, KOMBI / Cluster Render status |
| `Renderer socket unavailable` | KOMBI / Cluster Render status |
| `Replies` | Live data → Raw replies |
| `Requested` | Live data |
| `Requests` | Live data → Raw replies |
| `Required: No (verify DID mapping)` | Regeneration |
| `Required: not yet verified` | Regeneration |
| `Running` | Live data, History |
| `SCENE` | Shared label or kit vocabulary; no dedicated menu item |
| `SETTINGS` | Shared label or kit vocabulary; no dedicated menu item |
| `Samples` | Shared label or kit vocabulary; no dedicated menu item |
| `Screen layout` | Settings → Screen layout |
| `Seen afterwards (distance since regeneration went back to 0)` | History |
| `Settings` | Navigation |
| `Show test notification (ON / OFF)` | Settings → Show test notification (ON / OFF) |
| `Since regeneration` | Overview, Live data |
| `Software` | Settings → Renderer |
| `Soot` | Overview, Live data, History, Overview → filter illustration |
| `Soot load` | Overview, Live data |
| `Soot mass (calculated)` | Live data, Live data → Raw replies |
| `Soot mass (measured)` | Live data → Raw replies |
| `Start` | History |
| `State` | Overview, Live data, KOMBI / Cluster Render status |
| `Strict` | Shared label or kit vocabulary; no dedicated menu item |
| `TEMPERATURES` | Shared label or kit vocabulary; no dedicated menu item |
| `TEST` | KOMBI / Cluster Render status |
| `Temperature unit` | Settings → Temperature unit |
| `Temporary bar + persistent icon` | Settings → Notification display mode |
| `Temporary notification only` | Settings → Notification display mode |
| `Title` | Shared label or kit vocabulary; no dedicated menu item |
| `Unknown` | Live data |
| `Vehicle` | Shared label or kit vocabulary; no dedicated menu item |
| `WARM` | Shared label or kit vocabulary; no dedicated menu item |
| `WARM-UP` | Shared label or kit vocabulary; no dedicated menu item |
| `Waiting for regeneration conditions` | Overview |
| `Warm-up,` | Shared label or kit vocabulary; no dedicated menu item |
| `Watched` | Shared label or kit vocabulary; no dedicated menu item |
| `What changed` | Shared label or kit vocabulary; no dedicated menu item |
| `While the app was closed` | History |
| `Yes` | Regeneration, Overview → filter illustration |
| `alle` | Shared label or kit vocabulary; no dedicated menu item |
| `cell` | Overview → filter illustration |
| `float` | Shared label or kit vocabulary; no dedicated menu item |
| `iDrive (title and buttons by the HMI)` | Settings → Screen layout |
| `not asked yet` | Live data → Raw replies |
| `please keep the engine running` | Overview |
