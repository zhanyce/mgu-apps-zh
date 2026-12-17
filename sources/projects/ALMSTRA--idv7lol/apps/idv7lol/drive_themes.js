'use strict';
/**
 * drive_themes.js - a theme per drive mode, and "Try 10 s" in the Themes tab.
 *
 * The driver picks, for each drive mode the car reports (signals.js driveModeOf / mEngineModeOf:
 * the drive.mode values COMFORT, SPORT, SPORT_PLUS, ECO_PRO, ADAPTIVE, TRACK), the Theme
 * setting's theme, "BMW original" (the layout comes down and the factory cluster shows) or a
 * bundled theme: the settings modeTheme<Mode> in app.json, whose choices the theme build fills.
 *
 * A new mode counts once it has held HOLD_MS, and never sooner than GAP_MS after the last
 * change: a layout change rebuilds the cluster's layers, so a driver flicking through the modes
 * sees one change, not one for each mode passed.
 *
 * "Try 10 s" puts the theme the picker shows on the cluster for PREVIEW_MS, whatever Show and
 * the drive mode say, then everything is as before. Only while the car is parked (parkedOf), and
 * it ends at once if the car stops being parked.
 *
 * Node 8: CommonJS, ES2017, builtins only.
 */

/** [drive.mode value, setting key, name on screen] */
const MODES = [
  ['COMFORT', 'modeThemeComfort', 'Comfort'],
  ['SPORT', 'modeThemeSport', 'Sport'],
  ['SPORT_PLUS', 'modeThemeSportPlus', 'Sport+'],
  ['ECO_PRO', 'modeThemeEcoPro', 'Eco Pro'],
  ['ADAPTIVE', 'modeThemeAdaptive', 'Adaptive'],
  ['TRACK', 'modeThemeTrack', 'Track'],
];
const HOLD_MS = 6000;
const GAP_MS = 20000;
const PREVIEW_MS = 10000;
/** Faster than this (km/h) is never parked (the kit's parked.js MAX_KMH). */
const PARKED_KMH = 3;
/** What a mode setting holds for "the Theme setting's theme" and for the factory cluster. */
const SAME = 'theme';
const FACTORY = 'factory';

const isNum = (v) => typeof v === 'number' && isFinite(v);
const modeRow = (mode) => MODES.filter((m) => m[0] === mode)[0] || null;

/** The name of a drive.mode value on screen ('Sport+'), or the value itself. */
function modeName(mode) {
  const row = modeRow(mode);
  return row ? row[2] : String(mode || '');
}

/** The setting key of a drive mode, or null. */
function settingOf(mode) {
  const row = modeRow(mode);
  return row ? row[1] : null;
}

/**
 * The drive mode as the layout follows it: a new one counts after holding HOLD_MS, and at most
 * one change every GAP_MS. The first mode heard counts at once (nothing changes on the cluster
 * then). A missing mode keeps the last one.
 */
class ModeFilter {
  constructor(opts) {
    const o = opts || {};
    this.holdMs = isNum(o.holdMs) ? o.holdMs : HOLD_MS;
    this.gapMs = isNum(o.gapMs) ? o.gapMs : GAP_MS;
    this.mode = null;
    this.pending = null;
    this.since = 0;
    this.changedAt = -Infinity;
  }

  /** Feed the mode the car reports now (or null); returns the mode that counts. */
  update(mode, now) {
    if (!mode) return this.mode;
    if (this.mode === null) {
      this.mode = mode;
      return mode;
    }
    if (mode === this.mode) {
      this.pending = null;
      return mode;
    }
    if (mode !== this.pending || now < this.since) {
      this.pending = mode;
      this.since = now;
    }
    if (now < this.changedAt) this.changedAt = now - this.gapMs;
    if (now - this.since >= this.holdMs && now - this.changedAt >= this.gapMs) {
      this.mode = mode;
      this.pending = null;
      this.changedAt = now;
    }
    return this.mode;
  }

  /** The mode waiting to count and in how many ms it will, or null. */
  waiting(now) {
    if (!this.pending) return null;
    const left = Math.max(this.holdMs - (now - this.since), this.gapMs - (now - this.changedAt));
    return { mode: this.pending, inMs: Math.max(0, left) };
  }
}

/**
 * What the cluster should show for drive mode `mode`: { key, mode, factory, from } where key is a
 * theme key or null for the factory cluster; from 'mode' when the mode's own setting chose it,
 * 'theme' when it is the Theme setting's. `known(key)` says whether a theme key exists.
 */
function choose(settings, mode, themeKey, known) {
  const key = settingOf(mode);
  const pick = key ? settings.get(key) : null;
  if (pick === FACTORY) return { key: null, mode, factory: true, from: 'mode' };
  if (pick && pick !== SAME && known(pick))
    return { key: pick, mode, factory: false, from: 'mode' };
  return { key: themeKey, mode, factory: false, from: 'theme' };
}

/**
 * Whether the car is parked: never above PARKED_KMH, and in P or with the parking brake on
 * (transmission.gear, chassis.handbrake). Without those signals it is not parked.
 */
function parkedOf(store) {
  const v = store.number('vehicle.speed');
  if (isNum(v) && v > PARKED_KMH) return false;
  const gear = store.get('transmission.gear');
  if (gear && gear.valid && gear.value === 'P') return true;
  const brake = store.get('chassis.handbrake');
  return !!(brake && brake.valid && brake.value === true);
}

/** "Try 10 s": one theme on the cluster for PREVIEW_MS. */
class Preview {
  constructor(ms) {
    this.ms = isNum(ms) ? ms : PREVIEW_MS;
    this.key = null;
    this.until = 0;
  }
  start(key, now) {
    this.key = key;
    this.until = now + this.ms;
  }
  stop() {
    this.key = null;
  }
  /** The key on trial now, or null (it ends by itself after ms). */
  active(now) {
    if (this.key !== null && (now >= this.until || now < this.until - this.ms)) this.key = null;
    return this.key;
  }
  /** Whole seconds left, 0 when none. */
  left(now) {
    return this.active(now) === null ? 0 : Math.ceil((this.until - now) / 1000);
  }
}

module.exports = {
  MODES,
  HOLD_MS,
  GAP_MS,
  PREVIEW_MS,
  SAME,
  FACTORY,
  modeName,
  settingOf,
  ModeFilter,
  choose,
  parkedOf,
  Preview,
};
