# Vendored MGU App Kit

Copy of `kit/` from https://github.com/cauliflowermossgrape/idrive7-apps (MIT, see LICENSE here) at commit `0a06fd85908dbe6139d96ba1b423d171d119ce77`, 115 files.
Re-sync with tools/sync_kit.py, then re-apply QM's local changes (3-way merge against the previous upstream commit):

- runtime/display.js: touch-target marks (slant, glow, self, touch; 'touch' targets left out of the controller ring)
- runtime/record.js: target(x, y, w, h, run, key, r, slant, mark)
- runtime/mgu.js: loop(stateName, fps, fn, opts) with opts.gpuFps
- runtime/mgu.js: ctx.panic (the Stop all flag, for an app's own Stop all button) and ctx.panicQuiet() (no red Stop all strip on the app's own screens while it holds Stop all for a reason it shows itself)
- tools/build.py: app.json "internet": true becomes package.json "mguInternet": true (the Store gives the app internet through mgu-uplink)
