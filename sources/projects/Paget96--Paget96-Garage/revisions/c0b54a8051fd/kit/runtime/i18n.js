'use strict';
// Local display translation only. Never use this on signal names, IDs or stored settings.
//
// The language is the package's own (locale.json, written by the build) until setLanguage() picks another: Paget96
// Garage ships English packages and the driver chooses the language in Settings, All apps (lib/ui.js, owner card
// 2026-12-15 "Izbor jezika u Settings"). A chosen language reads its catalog from this folder at that moment:
// locales/garage/<lang>.json, every Garage app's texts whole. The kit's own catalogs (locales/<lang>.json, made for
// other apps) are not mixed in: word by word they turned half of a Garage sentence and left the rest in English.
const fs = require('fs');
const path = require('path');
const built = require('./locale.json');
let dict = built.strings || {};
let language = built.language || 'en';
// A Garage catalog picked in Settings holds whole texts: a text it lacks stays whole English. Turning its words one by
// one gave half sentences ("every light" became "every Светлая" by the theme name "Light", "2 drives" "2 Поездки").
let whole = false;
let localizedValues = new Set(Object.values(dict));
const cache = new Map();
const changed = [];
function getLanguage() { return language; }
// Plural forms live in the locale catalogs: "fault|faults<TAB>ошибка|ошибки|ошибок".
// The key is the English text for 1 and for many, exactly as English shows it (both the same
// when English does not change, e.g. "items|items"). Without a row the English form is returned
// and the drawn line goes through t() as before, so catalogs without plural rows (zh-CN) render unchanged.
// The rule picks the form index; Node 8 on the car has no Intl.PluralRules.
const PLURAL_RULES = {
    en: (n) => (n === 1 ? 0 : 1),
    ru: (n) => { // one | few | many
        const mod100 = Math.abs(n) % 100, mod10 = mod100 % 10;
        if (mod100 >= 11 && mod100 <= 14) return 2;
        if (mod10 === 1) return 0;
        return mod10 >= 2 && mod10 <= 4 ? 1 : 2;
    },
    'zh-CN': () => 0,
    'zh-TW': () => 0,
    ko: () => 0,
    es: (n) => (n === 1 ? 0 : 1),
};
function plural(n, one, other, lang) {
    const key = one + '|' + other, lng = lang || language;
    const translated = lng !== 'en' && Object.prototype.hasOwnProperty.call(dict, key) && (!lang || lang === language);
    if (!translated) return n === 1 ? one : other;
    const forms = dict[key].split('|'), rule = PLURAL_RULES[lng] || PLURAL_RULES.en;
    return forms[Math.min(rule(n), forms.length - 1)];
}
let folded = Object.create(null);
// the keys with their spaces made single: a wrapped text comes back with one space where the page drew two
let spaced = Object.create(null);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let pattern = null;
// A key with {0}, {1} ... is a sentence with values in it ("{0} days ago, {1} km ago"): each place takes any text, the
// value is turned on its own (a number stays as it is), and the translation puts it where its number says.
let templates = [];
function template(key, value) {
    const parts = key.split(/\{(\d)\}/), order = [];
    let re = '^';
    parts.forEach((p, i) => { if (i % 2) { order.push(+p); re += '(.+?)'; } else re += escape(p); });
    return { re: new RegExp(re + '$'), order: order, value: value, weight: key.replace(/\{\d\}/g, '').length };
}
// A template with little text of its own ("{0} to {1}", "of {0}") takes values, not sentences: matched against an
// untranslated sentence it turned "add the photos to the issue" into Russian around English (issue #3, 2026-12-15).
const fits = (tp, m) => tp.weight >= 8 || m.slice(1).every((v) => (v.match(/ /g) || []).length < 4);
/** The lookups built from dict: one pass per language, not per text. */
function index() {
    templates = Object.keys(dict).filter((k) => /\{\d\}/.test(k)).map((k) => template(k, dict[k])).sort((a, b) => b.weight - a.weight);
    localizedValues = new Set(Object.values(dict));
    folded = Object.create(null);
    Object.keys(dict).forEach((key) => { folded[key.toLowerCase()] = dict[key]; });
    spaced = Object.create(null);
    Object.keys(dict).forEach((key) => { if (/\s\s/.test(key)) spaced[key.replace(/\s+/g, ' ')] = dict[key]; });
    const phrases = Object.keys(dict).filter((s) => s.length >= 4 && s.indexOf('|') < 0 && !/\{\d\}/.test(s)).sort((a, b) => b.length - a.length);
    pattern = phrases.length ? new RegExp('(^|[^A-Za-z0-9_./])(' + phrases.map(escape).join('|') + ')(?=$|[^A-Za-z0-9_./])', 'gi') : null;
    cache.clear();
}
index();
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
/** The languages a package can switch to: English and every catalog of Garage texts it carries. */
function languages(dir) {
    const d = path.join(dir || __dirname, 'locales', 'garage');
    let names = [];
    try { names = fs.readdirSync(d).filter((f) => /\.json$/.test(f)).map((f) => f.slice(0, -5)); } catch (e) { names = []; }
    if (built.language === 'zh-CN' && names.indexOf('zh-CN') < 0) names.push('zh-CN');
    return ['en'].concat(names.sort());
}
/**
 * Draws every text in lang from now on ('en', or one of languages()); a language the package carries no catalog for
 * falls back to English. Returns the language in force. Listeners (onChange) hear of a real change, so a page can drop
 * what it measured or wrapped in the old words.
 */
function setLanguage(lang, dir) {
    const want = typeof lang === 'string' && lang ? lang : 'en';
    let next = {}, got = 'en';
    if (want === (built.language || 'en')) { next = built.strings || {}; got = want; }
    else if (want !== 'en') {
        const own = readJson(path.join(dir || __dirname, 'locales', 'garage', want + '.json'));
        if (own) { next = own; got = want; }
    }
    if (got === language && next === dict) return language;
    const was = language;
    dict = next; language = got; whole = got !== 'en' && got !== (built.language || 'en');
    index();
    if (was !== language) changed.forEach((fn) => { try { fn(language, was); } catch (e) { /* a listener's fault stays its own */ } });
    return language;
}
function onChange(fn) { if (typeof fn === 'function') changed.push(fn); }
// Spanish: a text found only through a key of another case takes the case the English draws it in:
// "HARDEST STOP" by "Hardest stop" stays uppercase, "Dial" by "dial" starts with a capital, "shifts" in
// a sentence by "Shifts" starts small (unless the translation starts with an acronym such as HUD).
// Other catalogs keep their own case.
// a small letter of any script (Node 8 has no \p{Ll}: a regex with it does not even load there)
const isLower = (c) => c !== '' && c !== c.toUpperCase() && c === c.toLowerCase();
function caseLike(word, text) {
    if (language !== 'es' || !text) return text;
    if (/[A-Z]/.test(word) && word === word.toUpperCase()) return text.toUpperCase();
    if (/^[A-Z]/.test(word)) return text.charAt(0).toUpperCase() + text.slice(1);
    if (/^[a-z]/.test(word) && isLower(text.charAt(1))) return text.charAt(0).toLowerCase() + text.slice(1);
    return text;
}
// GARAGE_I18N_LOG=<file>: every text asked for is written there once (tools/i18n_strings.js gathers what the pages
// draw, so a catalog can be checked against them)
const LOG = process.env.GARAGE_I18N_LOG ? { file: process.env.GARAGE_I18N_LOG, seen: new Set() } : null;
// a value in a sentence: a list ("Oil filter, Engine oil") is turned item by item when it is not known whole
function part(v) {
    const out = t(v);
    return whole && out === v && v.indexOf(', ') > 0 ? v.split(', ').map((x) => t(x)).join(', ') : out;
}
function t(value) {
    const s = String(value == null ? '' : value);
    if (LOG && !LOG.seen.has(s)) { LOG.seen.add(s); try { fs.appendFileSync(LOG.file, JSON.stringify(s) + '\n'); } catch (e) { /* only a tool reads it */ } }
    if (language === 'en') return s;
    if (!/[A-Za-z]/.test(s)) return s; // numeric telemetry / already translated labels: hot path
    if (!whole && s.trim() === 'rpm') return s; // preserve the physical unit; uppercase RPM headings may translate
    if (cache.has(s)) return cache.get(s);
    const key = s.trim();
    if (localizedValues.has(key)) return s;
    let out;
    if (Object.prototype.hasOwnProperty.call(dict, key)) {
        out = s.slice(0, s.indexOf(key)) + dict[key] + s.slice(s.indexOf(key) + key.length);
    } else if (Object.prototype.hasOwnProperty.call(folded, key.toLowerCase())) {
        out = s.slice(0, s.indexOf(key)) + caseLike(key, folded[key.toLowerCase()]) + s.slice(s.indexOf(key) + key.length);
    } else if (whole && Object.prototype.hasOwnProperty.call(spaced, key.replace(/\s+/g, ' '))) {
        out = s.slice(0, s.indexOf(key)) + spaced[key.replace(/\s+/g, ' ')] + s.slice(s.indexOf(key) + key.length);
    } else if (templates.some((tp) => { const m = tp.re.exec(key); if (!m || !fits(tp, m)) return false; out = s.slice(0, s.indexOf(key)) + tp.value.replace(/\{(\d)\}/g, (_, n) => { const v = m[tp.order.indexOf(+n) + 1]; return v == null ? '' : part(v); }) + s.slice(s.indexOf(key) + key.length); return true; })) {
        // a sentence with values, turned by its template
    } else {
        // Short words need context: "min 70" is a minimum, "12 min" is minutes.
        // Keep numeric battery capacity values/units while removing the English "of".
        out = language === 'ko' ? s.replace(/(\d+(?:\.\d+)?)\s+of\s+(\d+(?:\.\d+)?)\s+Ah\b/gi, '$1 / $2 Ah') :
            (language === 'zh-CN' || language === 'zh-TW') ? s.replace(/\bmin(?=\s+-?\d)/g, '最小').replace(/\bmax(?=\s+-?\d)/g, '最大')
            .replace(/\bAVG(?=\s+[+-]?\d)/g, '平均').replace(/\bACC\b/g, '加速') :
            language === 'ru' ? s.replace(/\bmin(?=\s+-?\d)/g, 'мин.').replace(/\bmax(?=\s+-?\d)/g, 'макс.')
                .replace(/\bAVG(?=\s+[+-]?\d)/g, 'СРЕД.').replace(/\bACC\b/g, 'РАЗГОН') :
            language === 'es' ? s.replace(/\bmin(?=\s+-?\d)/g, 'mín.').replace(/\bmax(?=\s+-?\d)/g, 'máx.')
                .replace(/\bAVG(?=\s+[+-]?\d)/g, 'MED.').replace(/\bACC\b/g, 'ACEL.')
                // "2 of 3" -> "2 de 3"; "5 min ago" (or a number before a translated "min atrás") -> "hace 5 min"
                .replace(/(\d) of (?=[~\d])/g, '$1 de ')
                .replace(/(\d+) ?(s|m|min|h|days|días) (?:ago|atrás)\b/g, (_, n, u) => 'hace ' + n + ' ' + ({ m: 'min', days: 'días' }[u] || u)) : s;
        if (pattern && !whole) out = out.replace(pattern, (_, before, word) => before + (dict[word] || caseLike(word, folded[word.toLowerCase()])));
    }
    if (cache.size >= 2048) cache.clear();
    cache.set(s, out);
    return out;
}
/**
 * A text a page draws as it is (opts.literal: already turned, a name, a number). With a Garage catalog picked in Settings
 * it goes through t() all the same, whole texts only: the app's literal labels (the cards, the chips, the buttons) stayed
 * English in Russian. A text already in the language is left as it is (localizedValues).
 */
function lit(value) {
    const s = String(value == null ? '' : value);
    if (whole || language === 'zh-CN') return module.exports.t(s);
    // logged apart from t(): a paragraph is turned whole first and then measured word by word as literal text, and
    // those pieces are not texts of their own (tools/i18n_strings.js drops the ones found inside a whole text)
    if (LOG && !LOG.seen.has('\u0001' + s)) { LOG.seen.add('\u0001' + s); try { fs.appendFileSync(LOG.file, JSON.stringify(['lit', s]) + '\n'); } catch (e) { /* only a tool reads it */ } }
    return s;
}
module.exports = { t, lit, plural, PLURAL_RULES, get dict() { return dict; }, getLanguage, setLanguage, languages, onChange };
