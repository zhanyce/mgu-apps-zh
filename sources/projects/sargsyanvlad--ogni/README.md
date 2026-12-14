# Ogni

Light shows on your BMW's own exterior lights, from the iDrive screen or your phone, for a BMW with iDrive 7 (MGU)
and the [mgu Store](https://github.com/robertnisipeanu/mgu-store). In the spirit of BimmerLight, but running on the
head unit itself: no OBD adapter, no subscription. Plus the headlamps' welcome light: read, kept as a backup, shown,
changed and exported for your coding tool. Ogni never writes coding.

**Parked in P, standing still, on private ground, with nobody in front of the car. Don't look into the headlights.**
[Track mode](#track-mode-closed-tracks-only) is the one exception: closed tracks only. Unofficial hobby project, not
affiliated with BMW AG.

> Status: built and tested on the bench (see [STATUS.md](STATUS.md)). It has **not run on a car yet**.

## Demo

**[Try Ogni in your browser](https://htmlpreview.github.io/?https://github.com/sargsyanvlad/ogni/blob/main/docs/demo/index.html)**:
the iDrive screen with Ogni, the phone remote, and a simulated car (gear, speed, Settings) beside it. Pick an effect and
press START; shift to D or move the speed slider and the show stops; open **Settings** under the screen and switch on
**Track mode** to see its disclaimer and a show while driving. The right-hand column lists the requests Ogni would send
to the light units. Everything there is simulated: no car is connected. Under it, the Show page as the app itself
draws it in 0.4.2 and in 0.3.0, side by side, to tell on the car which code runs. The page is
[docs/demo/index.html](docs/demo/index.html): open it from a clone in any browser too.

[![The demo: a show running](docs/screens/demo.png)](https://htmlpreview.github.io/?https://github.com/sargsyanvlad/ogni/blob/main/docs/demo/index.html)

**Where things are:** Show, Lights, Welcome, Phone and Car are the app's page tabs. **Track mode** is in Ogni's
**Settings** (the Settings button on the HMI bar), then accepted on the Show page; see
[Track mode](#track-mode-closed-tracks-only) below.

## Install

1. In the mgu Store, add this repository as a source, then install **Ogni**. The Store installs **Ogni phone port**
   (`ogni-net`) with it: the small root tool that opens the phone port on the car's Wi-Fi while Ogni runs.
2. **Restart the head unit once** (the Store's *Restart head unit*): a new Store tool starts only at the next start of
   the head unit, and without it the phone page does not open.
3. Optional: the GPU renderer (`idrive7-renderd`, from the `cauliflowermossgrape/idrive7-apps` source) gives 60 fps and
   touch on the page. Without it Ogni draws in software and you use the bar buttons or the phone.
4. In Ogni's Settings, switch on **Allow light shows**.
5. The light switch: on **low beam** for the strobes (they flash the high beam on top; the low beam stays on), at
   **0** for the other effects (otherwise the car's own lights mix into them).

## Pages

| Page | What it does |
|---|---|
| **Show** | Pick one of twelve effects: the strobes on the high beam (Police: three flashes left, three right; Strobe; Rapid strobe; Double flash; Wig-wag; High and fog; Police + fog; Heartbeat), then Indicator dance, Front to rear, Sweep, Sparkle. Speed, length (15/30/60 s) and headlamp LED brightness. START / STOP. The car on the left lights up as the show does (or previews it). An effect the car's lamps cannot do is greyed out with the reason. |
| **Lights** | Every lamp the car's light units offer. **Test** lights one for 2 seconds; then say what you saw: *Lit*, *Nothing* or *Odd*. Headlamp LED channels and rear lights join the shows only once seen lit. |
| **Welcome** | Reads the headlamps' welcome light (two plain reads per headlamp), keeps every read, draws its curves and plays it. Change its speed and brightness, mirror left to right, then **Export** the two coding records as text for BimmerCode's expert mode or E-Sys. |
| **Phone** | A QR code (and its address to type): the phone on the car's Wi-Fi gets every button of the screen, with the same checks. Below, each link from the phone to Ogni: the server, the phone port tool, the car's Wi-Fi address, what reached the port, the requests Ogni saw. |
| **Car** | The checks (allowed, P, speed 0, diagnostic link, no Stop all), the light units found (and whether the headlamps can hold a side), the last requests and replies. |
| **Settings** (bar button) | **Allow light shows** (off until you switch it on) and **Track mode** (off at every start; see below), colour theme, layout, renderer. **QR log for phone**: the app's log as codes a phone's camera reads; copy each page's text into an issue or a chat, and `node tools/qrlog_decode.js` turns it back into the log (the kit's own **QR log** is for photos). |

## Track mode (closed tracks only)

> **Track mode is for closed tracks and private ground only. Using it on public roads is not acceptable: it confuses
> and dazzles other road users and breaks traffic rules. Whoever switches it on takes full responsibility for what
> follows.**
>
> **Режим трека — только для закрытых трасс и частной территории. Использовать его на дорогах общего пользования
> недопустимо: он сбивает с толку и слепит других участников движения и нарушает правила. Кто его включает, сам несёт
> полную ответственность за последствия.**

Track mode lets a show run while the car drives, for a car used on a track. In Settings, **Track mode** is off at every
start of Ogni; switched on, it does nothing until its disclaimer is accepted on the screen or the phone. Then:

- shows run at any speed and in any gear (the car's speed must still be read; Stop all, STOP and switching track mode off
  end a show at once);
- they light only the **high beam, front fog lights and cornering lights**: lights that come on top of the car's own.
  Never the headlamps' LED channels and never a headlamp held for a side (the low beam stays the car's at speed), never
  the low beam, side or daytime lights,
  never brake lights, indicators, hazard, rear fog or reversing lights (those behind rely on them, on a track too);
- a show started parked (with the headlamps' LEDs) still stops the moment the car moves, track mode or not;
- lamp tests stay parked-only.

![Track mode](docs/screens/track.png)

In the [demo](https://htmlpreview.github.io/?https://github.com/sargsyanvlad/ogni/blob/main/docs/demo/index.html):
Police at 120 km/h in D. Only the cornering lights flash; the effects that would need brake lights, indicators or more
lamps are greyed out with the reason; every request goes to the body controller (0x40), none to the headlamps.

![Track mode in the demo: Police at 120 km/h in D](docs/screens/demo-track.png)

## How it works, and its limits

- Ogni talks to the light units over the head unit's own diagnostic transport (TASU): the body controller's timed light
  functions (BDC `2E D542`), the headlamps' LED channel routine (FLM2 family `31 01 A54B`), the rear light modules (RLM2).
  Every request has a time limit in the unit itself (functions at most 2 s, LED channels and rear lights at most 5 s), so a
  lamp goes dark by itself if Ogni stops; the units also leave the diagnostic session a few seconds after the last request
  and the car's own lights come back.
- The strobes flash the body controller's high beam: one request a flash, the flash timed by the unit (100 ms). The
  high beam is one function for both sides; for a side of its own, Ogni holds the other headlamp exactly as it is (its
  channels read with `22 D667` / `22 D631`, written back unchanged with `31 01 3000`, let go with `31 02 3000`), so
  the flash shows on one side and the low beam stays on. That works where the headlamps are FLM01 or FLE units (the
  scan finds out, reads only); elsewhere the strobes flash both sides and the effect says so. The way comes from
  idrive7-apps' police strobe (MIT).
- One list of telegrams is the only thing that can leave the app (`apps/ogni/catalog.js` `permitted()`): reads, the
  sessions 01 and 03, the lamp requests within their limits, and the headlamp hold with values no higher than the
  car's own (at most 1500 mA, 100 %). No coding writes, no resets, no security access, no other units.
- The transport takes one request at a time, 100 to 500 ms each: shows are slower and less exact than with an OBD
  adapter. No step is shorter than 200 ms, and a lamp gets at least 150 ms after the unit's answer.
- The phone must be on the car's Wi-Fi (`wlan_bridge`: the network wireless CarPlay and Android Auto join, or the car's
  hotspot). A phone that gives the car internet through its own hotspot cannot reach Ogni there: the Store's mgu-uplink
  lets nothing in on that network but the Store's own page.
- A show lasts at most 60 s a press, then the lamps rest; at most 3 minutes of shows in 10 minutes.
- Welcome light: the record format was decoded on a G20's FLM02 and has not been seen on other headlamps yet; Ogni checks
  what it reads and says when it does not fit. Writing coding from the head unit is not done: how BMW protects coding
  writes on these units is not public, and a failed write could leave a headlamp uncoded.

## For developers

```sh
node test/run_all.js                          # syntax (Node 8), core, phone remote, build, end to end
OGNI_ESLINT=<eslint 8> node test/run_all.js   # with the ES2017 parse check
sh tools/bench_build.sh /tmp/ogni-build       # the kit's build.py with a stub SDK (bench only, never install it)
node tools/preview_states.js /tmp/ogni-build/dist/ogni preview   # the pages in chosen states, as PNGs
```

The head unit runs Node 8.16.2: nothing newer than ES2017 in `apps/` and `native/`. Licences: [NOTICE](NOTICE).
