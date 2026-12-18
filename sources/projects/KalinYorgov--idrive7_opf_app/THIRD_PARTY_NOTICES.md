# Third-party notices

## DPF Monitor

OPF Monitor is a fork of DPF Monitor 0.2.0 by sas46, https://github.com/sas46/idrive7_dpf_app (MIT, see LICENSE),
itself based on 2bhacker9's DPF prototype (https://github.com/cauliflowermossgrape/idrive7-apps/issues/88).
Taken over with small changes: id7.js, illustration.js and its artwork (dpf-art.js), cluster_notifications.js,
cluster-install.js, the icon, and the structure of main.js and demo.js.

## iDrive 7 Kit

kit/ is the Kit as shipped in DPF Monitor 0.2.0, from https://github.com/cauliflowermossgrape/idrive7-apps
(MIT, kit/LICENSE). kit/emu/ is the emulator page from idrive7-apps at 1573613, with an `?embed=1` mode (screen only)
added; kit/tools/emu.js builds preview-only without an oap-sdk.
Font licenses: kit/runtime/fonts/OFL-Barlow.txt and OFL-NotoSansSC.txt.
The BMW OAP SDK is not included and must not be committed.

## Cluster Render client

apps/idrive7_opf_app/cluster_render_client.js, unmodified, Copyright (C) 2026 Robert Nisipeanu, MPL-2.0
(apps/idrive7_opf_app/LICENSE). The MIT license applies to the rest, not to the MPL-covered client.

## Diagnostic identifiers

The DME8FF_R identifiers in app.json are from the public EdiabasX SGBD reference,
https://github.com/emdzej/ediabasx-docs-sgbd (docs/sgbd/dme8ff_r.md).
