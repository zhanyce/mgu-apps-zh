'use strict';
/**
 * options.js - options inside one theme and readout slots (theme-compiler types.ts
 * CompiledOption): a background, the colour of the dials, which reading goes in a panel.
 *
 * A compiled theme's pieces, pictures and palettes are the theme with every option at its
 * default. Each other value carries the pieces it changes, by key: they take the place of the
 * theme's own, the same kind of layer, so a choice never needs a layer more than the theme
 * compiled. A change of choice draws the layout again once (main.js), as a change of units does.
 *
 * The driver's choices are kept in the hidden setting "_themeOptions" as JSON:
 * { "<theme key>": { "<option id>": "<value id>" } }. A value the theme no longer has reads as
 * its default.
 */
const KEY = '_themeOptions';
const MAX_OPTIONS = 8;
const MAX_VALUES = 24;
const ID_RE = /^[a-z][a-z0-9-]{0,47}$/;
const VALUE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const COLOUR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const UNIT_GROUPS = ['speed', 'temperature', 'pressure'];

const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** The theme's options (an empty list for a theme without any). */
function optionsOf(theme) {
  return theme && Array.isArray(theme.options) ? theme.options : [];
}

/** Each option's value: `saved` where the theme has that value, else the option's default. */
function resolveChoices(theme, saved) {
  const out = {};
  optionsOf(theme).forEach((o) => {
    const want = saved && saved[o.id];
    out[o.id] = o.values.some((v) => v.id === want) ? want : o.default;
  });
  return out;
}

/** Swap `set` (key -> piece or picture) into `list` by key; the list itself is not changed. */
function swapByKey(list, set) {
  if (!set || !Object.keys(set).length) return list;
  return list.map((p) => (has(set, p.key) ? set[p.key] : p));
}

/**
 * `theme` with `choices` applied: for each option not at its default, the value's pieces and
 * pictures in place of the theme's, then those of them that differ in the driver's units
 * (`groups`, units.js), and its palette colours. Without anything to change the theme comes back
 * as it is; the theme itself is never changed.
 */
function applyOptions(theme, choices, groups) {
  const options = optionsOf(theme);
  if (!options.length || !choices) return theme;
  let pieces = theme.pieces;
  let images = theme.images || [];
  let palettes = theme.palettes;
  let any = false;
  options.forEach((o) => {
    const id = choices[o.id];
    if (id === undefined || id === o.default) return;
    const v = o.values.filter((x) => x.id === id)[0];
    if (!v) return;
    any = true;
    pieces = swapByKey(pieces, v.pieces);
    (groups || []).forEach((g) => {
      if (v.units && v.units[g]) pieces = swapByKey(pieces, v.units[g]);
    });
    images = swapByKey(images, v.images);
    if (v.palettes) {
      const next = {};
      Object.keys(palettes).forEach((pid) => {
        const p = palettes[pid];
        const own = v.palettes[pid];
        next[pid] = own ? Object.assign({}, p, { colors: Object.assign({}, p.colors, own) }) : p;
      });
      palettes = next;
    }
  });
  if (!any) return theme;
  return Object.assign({}, theme, { pieces, images, palettes });
}

/** The saved choices of every theme, from the hidden setting. */
function readSaved(settings) {
  try {
    const all = JSON.parse(String(settings.get(KEY) || '{}'));
    return isObj(all) ? all : {};
  } catch (_e) {
    return {};
  }
}

/** The driver's choices for the theme `key`, each checked against the theme. */
function choicesFor(settings, key, theme) {
  const saved = readSaved(settings)[key];
  return resolveChoices(theme, isObj(saved) ? saved : {});
}

/** Keep `value` for option `optionId` of theme `key`. Returns true when it changed. */
function setChoice(settings, key, optionId, value) {
  const all = readSaved(settings);
  const mine = isObj(all[key]) ? all[key] : {};
  if (mine[optionId] === value) return false;
  mine[optionId] = value;
  all[key] = mine;
  settings.set(KEY, JSON.stringify(all), 'user');
  return true;
}

/**
 * The options of the theme on show as a settings object the kit's listSheet (kit/sheet.js)
 * draws: a row per option, its values to pick from. `o`: { settings, current() -> { key, theme },
 * changed() } where changed() is called after a choice changed.
 */
function sheetSettings(o) {
  const theme = () => o.current().theme;
  const key = () => o.current().key;
  return {
    get schema() {
      return optionsOf(theme()).map((opt) => ({
        key: opt.id,
        label: opt.label,
        type: 'choice',
        default: opt.default,
        options: opt.values.map((v) => [v.id, v.label]),
      }));
    },
    shown() {
      return true;
    },
    get(id) {
      return choicesFor(o.settings, key(), theme())[id];
    },
    set(id, value) {
      if (setChoice(o.settings, key(), id, value)) o.changed();
    },
    display(id) {
      const opt = optionsOf(theme()).filter((x) => x.id === id)[0];
      const now = this.get(id);
      const v = opt && opt.values.filter((x) => x.id === now)[0];
      return v ? v.label : String(now);
    },
    cycle(id) {
      const opt = optionsOf(theme()).filter((x) => x.id === id)[0];
      if (!opt) return;
      const i = opt.values.map((v) => v.id).indexOf(this.get(id));
      this.set(id, opt.values[(i + 1) % opt.values.length].id);
    },
  };
}

/** What the "Theme options" row says: the choices in short, or that the theme has none. */
function summary(theme, choices) {
  const opts = optionsOf(theme);
  if (!opts.length) return 'None in this theme';
  return opts
    .map((o) => {
      const v = o.values.filter((x) => x.id === choices[o.id])[0];
      return v ? v.label : o.default;
    })
    .join(', ');
}

/**
 * A theme's options from a USB stick or the store, each value checked like its pieces are
 * (usb_themes.js readPackage): a piece must take the place of one with the same key and shader,
 * a picture keep its file and size. An option with anything else is left out, so the theme
 * shows it at its default. `inside(o)`: the layer is within reach of the panel.
 */
function cleanOptions(theme, shaders, inside) {
  const list = theme.options;
  if (!Array.isArray(list)) return undefined;
  const base = {};
  theme.pieces.forEach((p) => {
    base[p.key] = p;
  });
  const imgs = {};
  (theme.images || []).forEach((img) => {
    imgs[img.key] = img;
  });
  const goodPiece = (key, p) => {
    const b = has(base, key) ? base[key] : null;
    return (
      !!b &&
      isObj(p) &&
      p.key === key &&
      p.shader === b.shader &&
      has(shaders, p.shader) &&
      isObj(p.statics) &&
      isObj(p.colors) &&
      Array.isArray(p.dynamics) &&
      inside(p) &&
      JSON.stringify(p.texture === undefined ? null : p.texture) ===
        JSON.stringify(b.texture === undefined ? null : b.texture)
    );
  };
  const goodPieces = (set) =>
    set === undefined || (isObj(set) && Object.keys(set).every((k) => goodPiece(k, set[k])));
  const goodImages = (set) =>
    set === undefined ||
    (isObj(set) &&
      Object.keys(set).every((k) => {
        const b = has(imgs, k) ? imgs[k] : null;
        const img = set[k];
        return (
          !!b &&
          isObj(img) &&
          img.key === k &&
          img.file === b.file &&
          img.iw === b.iw &&
          img.ih === b.ih &&
          img.format === b.format &&
          JSON.stringify(img.sprite === undefined ? null : img.sprite) ===
            JSON.stringify(b.sprite === undefined ? null : b.sprite) &&
          inside(img)
        );
      }));
  const goodPalettes = (set) =>
    set === undefined ||
    (isObj(set) &&
      Object.keys(set).every(
        (pid) =>
          has(theme.palettes, pid) &&
          isObj(set[pid]) &&
          Object.keys(set[pid]).every(
            (t) => typeof set[pid][t] === 'string' && COLOUR_RE.test(set[pid][t]),
          ),
      ));
  const goodUnits = (u) =>
    u === undefined ||
    (isObj(u) && Object.keys(u).every((g) => UNIT_GROUPS.indexOf(g) >= 0 && goodPieces(u[g])));
  const seen = {};
  const out = list.slice(0, MAX_OPTIONS).filter((o) => {
    if (!isObj(o) || typeof o.id !== 'string' || !ID_RE.test(o.id) || has(seen, o.id)) return false;
    if (typeof o.label !== 'string' || !o.label || o.label.length > 40) return false;
    if (!Array.isArray(o.values) || !o.values.length || o.values.length > MAX_VALUES) return false;
    const ids = {};
    const ok = o.values.every((v) => {
      if (!isObj(v) || typeof v.id !== 'string' || !VALUE_RE.test(v.id) || has(ids, v.id))
        return false;
      ids[v.id] = true;
      return (
        typeof v.label === 'string' &&
        v.label.length > 0 &&
        v.label.length <= 40 &&
        goodPieces(v.pieces) &&
        goodImages(v.images) &&
        goodPalettes(v.palettes) &&
        goodUnits(v.units)
      );
    });
    if (!ok || !has(ids, o.default)) return false;
    seen[o.id] = true;
    return true;
  });
  return out.length ? out : undefined;
}

module.exports = {
  KEY,
  optionsOf,
  resolveChoices,
  applyOptions,
  choicesFor,
  setChoice,
  sheetSettings,
  summary,
  cleanOptions,
};
