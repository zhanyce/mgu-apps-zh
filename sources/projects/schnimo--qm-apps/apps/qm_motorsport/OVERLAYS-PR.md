# Overlays: live slot pictures (proposed change for IterioDev/car-apps)

`overlays-live-picture.patch` (against `tools/iteriodev-overlays/overlays.js`, Overlays 1.5.1) lets any app draw
its own picture in the shortcut slot that opens it:

- The app writes a PNG of at most 140 x 120 px to `/dev/shm/mgu-live/<app id>.png` (tmpfs, written whole: temp file
  + rename) as often as it likes.
- Overlays checks the file's mtime every 500 ms and redraws that slot when it changes. A picture that is no longer
  fresh (15 s) or too big is ignored, and the slot shows the app's icon again. Live pictures are never cached, so
  memory does not grow.
- A head unit icon picked for the slot in the Overlays app still wins.
- `node overlays.js --test` passes with the patch.

Queensland Motorsport (apps/qm_motorsport, qm_strip.js) uses it to show the QM badge, or boost, oil, coolant,
intake air or rpm live, with a small LED bar.
