# Sound Mix — engine sound on top of CarPlay

`alsa_play.py` (MIT) from **TomWrks Sound** (`pnda420/sounds`, `tools/tomwrks-audiod/`), vendored
unmodified. It does not open an audio device and does not use the BMW AudioManager. It finds the
SmartX ring buffer of a playing music channel in `/dev/shm` (`smartx_<Channel>_p_ringbuffer`), reads
the layout the way Intel's AVB audio modules write it, and **adds** our engine sound into the music
frames that the car has not read yet. Music keeps playing; the sum is limited so nothing clips, and
the music is only pulled down when there is no headroom.

Used by Active Sound Drive as sound output **Over CarPlay (mix)**:

```
Active Sound Drive ──24 kHz S16LE stereo──▶ alsa_play.py mix <Channel> 24000 ──▶ /dev/shm ring
                                                                              (read by SmartX)
CarPlay keeps writing its own music into the same ring.
```

## Install

MGU Store installs the file to `/var/opt/mgu-sound-mix/current/alsa_play.py`. `python3` must be
present on the head unit (the Store's Python component provides it). The mixer runs as a child of
the app, only while sound is on.

## Why it can fail, and what it costs

- The ring layout is **hardware and firmware specific**. The tool verifies every field of the header
  and refuses to touch the memory if anything does not match — then the app reports it instead of
  making noise. Before the first use, the app shows the channel it found (Setup page) and the reason
  it cannot mix.
- `/dev/shm/smartx_*` is usually writable, but not guaranteed: if the app may not open it, the
  output names the permission error and retries every 5 s. There is no fallback to the BMW overlay
  channel: under CarPlay the car closes that channel.
- The music plays from the **48 kHz** ring (`CarPlayMain_CF_48_STEREO`, `AndroidAutoMedia_CF_48_STEREO`);
  our PCM goes in at 24 kHz and the tool upsamples it (`mix <Channel> 24000`). Only CarPlay / Android
  Auto music streams are ever touched — never a sink or a phone channel. A 24 kHz ring is refused:
  the tool's clock and ring handling assume 48 kHz. If no supported stream is found, output says so.
- The app sends only 20 ms of PCM ahead and starts immediately. If its pipe backs up, it pauses writes
  and skips stale audio on resume, preventing an ever-growing delay.
- Mixing into another process's buffer is a hack, not a supported BMW interface. Worst case it is
  audible as crackle, or the music stream restarts. Nothing is written to the car's coding.
- Unverified on a G05: the code was proven by its author on a G21 (iDrive 7). Treat the first run as
  a test with the volume low.

## License

MIT — see `LICENSE` (TomWrks, and the upstream authors named there). This file is redistributed
unchanged.
