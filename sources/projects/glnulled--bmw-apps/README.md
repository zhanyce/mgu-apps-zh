# BMW iDrive 7 Custom Apps

I wrote these apps for the BMW iDrive 7 (MGU) head unit using the [idrive7-apps build kit](https://github.com/cauliflowermossgrape/idrive7-apps).
I tested them on a 2019 BMW X5 (G05) with iDrive 7.

> **Disclaimer.** I made these apps as an independent hobby project, without affiliation with or endorsement from BMW AG.
> Install and use them at your own risk.

## Apps

| Main screen | What it does |
| --- | --- |
| <img src="docs/screens/driver_profiles.png" alt="Driver Profiles main screen with the active profile highlighted" width="480"> | [**Driver Profiles**](apps/glnulled_driver_profiles/README.md)<br>Create, rename, switch and delete local driver profiles directly in iDrive, without BMW ID or ConnectedDrive. The on-screen keyboard supports English and Russian. |
| <img src="docs/screens/customizer.png" alt="Customizer main screen with overlay settings and a driving mode preview" width="480"> | [**Customizer**](apps/glnulled_customizer/README.md)<br>Shows the current driving mode on the instrument cluster, with optional TRACTION and blinking DSC OFF indicators. Adjust the overlay's position, size, colour and background with a live preview. Requires `cluster-render`. |

*Screenshots show the apps with simulated vehicle data.*

## Install from the MGU Store

In MGU Store, open **Settings → Add source**, enter `glnulled/bmw-apps` and select the `main` branch.
Choose an app and select **Install**. The Store builds it on the head unit and installs its dependencies.

## Build and install by hand

On your computer, use Python 3.6+, Node.js 14+ and OpenSSH with root SSH access to your head unit.

Install **Renderer** from MGU Store for GPU rendering. For Customizer, also install **Cluster renderer** and
**Cluster slot for Customizer** from the Store. These tools are installed separately from the manual app bundle.
See [Customizer's requirements](apps/glnulled_customizer/README.md#needs).

Run these commands from the repository root. Replace the example address and key path with your own.

```sh
export HU='root@192.0.2.10'
export KEY="$HOME/.ssh/mgu_root_key"

# Extract the BMW SDK from the head unit's preinstalled x_call app.
mkdir -p dist/sdk-donor &&
  ssh -i "$KEY" "$HU" \
    'set -- /usr/lib/oap-mainapp/preinstalled_apps/x_call@*.tgz; [ "$#" -eq 1 ] && cat "$1"' \
    > dist/sdk-donor/x_call.tgz &&
  tar xzf dist/sdk-donor/x_call.tgz -C dist/sdk-donor &&
  node kit/tools/extract_sdk.js dist/sdk-donor/javascript/app.js &&
  deploy/make-car-kit.sh &&
  deploy/push-to-car.sh install
```

Keep the extracted SDK, the `x_call` files and the built packages private. They contain BMW code.

## Development

- Run `npm test` locally. The tests need neither the BMW SDK nor a car.
- With the SDK extracted, run `node kit/tools/emu.js glnulled_driver_profiles` and open
  `http://localhost:8077`. Stop the emulator with Ctrl+C. For Customizer, see its
  [desktop test setup](apps/glnulled_customizer/README.md#on-the-desk).
- With `HU` and `KEY` set, run `kit/tools/pull_from_car.sh` to collect logs and settings. Add `--catalog`
  to save the SOME/IP catalog in `reference/`, then run `python3 kit/tools/check_signals.py`.

## Repository layout

```
apps/<id>/            one app: app.json, main.js and its modules, README.md
kit/runtime/          the apps' runtime: platform glue, drawing, SOME/IP, fonts, themes
kit/tools/            build.py, emu.js (emulator), make_kit.py, check_signals.py, sigdoc.py, tests (test_*.js)
kit/cluster-slot/     the Store tool that sets cluster-render's panel slot for Customizer (runs as root)
kit/renderd/          the GPU renderer's source, for the emulator's draw engine only (GPL-3.0-or-later)
kit/emu/              the emulator's page and draw engine (WebAssembly)
kit/localization/     glyph atlases (Cyrillic, Korean, Chinese) and translation credits
deploy/               packing the car kit and installing it over SSH
docs/screens/         screenshots used in the documentation
mgu-repo.json         this repository as an MGU Store source
```

## Adding an app

1. `apps/<prefix>_<name>/` with `app.json` and `main.js` (format and API: section 6 of the idrive7-apps README,
   [Writing your own app](https://github.com/cauliflowermossgrape/idrive7-apps#6-writing-your-own-app)). Ids here
   start with `glnulled_`: app ids are global on the head unit.
2. Give the app a unique four-character `loggingId` and declare its SOME/IP interfaces under `signals` in `app.json`.
3. Add a test in `kit/tools/test_<id>.js`, an app README, a row in the table above and a changelog entry.

## The kit

The build and deployment tools are based on idrive7-apps at `8681f50`. See [CHANGELOG.md](CHANGELOG.md) for changes
made in this repository.

## License

MIT ([LICENSE](LICENSE)), as idrive7-apps. The parts with licences of their own keep them: the GPU renderer
`kit/renderd` and the emulator's draw engine (`kit/emu/wasm`, `kit/emu/web/gfx`) are GPL-3.0-or-later
([kit/renderd/LICENSE](kit/renderd/LICENSE)); the kit's Chinese translation is credited in
[NOTICE.zh-CN.md](NOTICE.zh-CN.md); fonts carry their OFL licences beside them.
