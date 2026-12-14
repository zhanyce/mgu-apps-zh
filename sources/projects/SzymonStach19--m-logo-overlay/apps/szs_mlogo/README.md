# M Logo Overlay (`szs_mlogo`) 0.1.3

The M logo on BMW's own cluster (plug-in hybrids cannot code it on). One transparent layer over the whole panel on the
cluster-render `panel` target; the logo moves inside it with a uniform (Home: Height, Left / right, Size). Gives way to any other app
on the panel or the HUD. See the repository README (Polish) for everything else.

| File | What |
|---|---|
| main.js | the loop: settings, the drive mode, decide, show / update / drop, the pages |
| place.js | Height and Left / right in <data dir>/place.json (10 px steps; not app.json, whose number settings become BMW menu lists) |
| logic.js | pure: drive mode, When to show, decide(), boxOf() |
| stages.js, shader.js | the one layer and its fragment shader |
| logo_px.js | the logo, rgba8 352 x 128 deflated (tools/make-logo.py) |
| output.js, renderer.js | the staged build and the renderer's status (from Horology Cluster) |
| safety.js, diaglog.js | guard, kill file, error trip; the diag log |
| pages.js, ui.js | the centre screen |
| cluster_render_client.js | pinned, unmodified (NOTICE) |
