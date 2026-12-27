'use strict';
/**
 * themes.js - the app's four colour themes (the "theme" setting); an unknown id is Fiona, the default.
 *
 * One look for all: flat, neutral black and graphite, and one colour that is only in the scales, the bars and the line at
 * the page shown. A theme says which colour, and Stealth how dark.
 *
 *   ink       what is written and drawn in the theme's plain light colour (sheets, focus rings): white
 *   bg0, bg1  a page's background, top to bottom        light, lightA   the soft light behind the car, and how strong
 *   edge      the thin lines between things
 *   ring, tick, num     a scale: empty, its ticks, its numbers (tick is the fuel bar's colour too)
 *   arc       a filled scale or bar     peak  the mark at its highest reading        needle  the dot in the g circle
 *   seats  the car's seats (colors.js SEATS), where they are not Fiona Red
 * The rest are the kit's own (sheet.js, display.js, gauges.js).
 */
const BLACK = {
    ink: '#ffffff', bg: '#0a0a0b', bg0: '#17181a', bg1: '#0a0a0b', light: '#b9bdc9', lightA: 0.34,
    edge: '#ffffff24', ring: '#303238', tick: '#c9ccd3', num: '#d5d8de', text: '#f7f7f9', dim: '#b0b4bd', selText: '#ffffff',
    panelTop: '#17181b', panelBottom: '#0d0d0f', panelEdge: '#2a2b30', line: '#ffffff24',
    ok: '#2fc971', warn: '#ffb31a', crit: '#ff3340', cold: '#7f9cff', tab: '#e6e6e6', track: '#303238', marker: '#ffffff',
};
const make = (o) => Object.assign({}, BLACK, o);
const THEMES = {
    // Fiona Red, as the seats, and a little purple as in the headlights
    fiona: make({ name: 'Fiona', arc: '#dc2632', needle: '#ff3340', peak: '#b98cff', accent: '#dc2632', accent2: '#8b3dff', sel: '#dc2632' }),
    // the same car with BMW's Kyalami Orange seats
    kyalami: make({ name: 'Kyalami', arc: '#e8661f', needle: '#ff7a33', peak: '#ffe0c4', accent: '#e8661f', accent2: '#ffb070', sel: '#e8661f', seats: 'kyalami' }),
    m_blue: make({ name: 'M Blue', arc: '#2f8cff', needle: '#5ba6ff', peak: '#ffffff', accent: '#2f8cff', accent2: '#5ba6ff', sel: '#2f8cff' }),
    // almost all black and grey, white numbers, one thin red line (the page shown, in the bar)
    stealth: make({
        name: 'Stealth', bg: '#050506', bg0: '#0d0d0f', bg1: '#050506', light: '#a7a7ad', lightA: 0.3,
        edge: '#ffffff1c', ring: '#28282b', tick: '#a4a4aa', num: '#c8c8ce', text: '#ffffff', dim: '#a6a6ad', line: '#ffffff1c',
        arc: '#9a9aa1', needle: '#ffffff', peak: '#ffffff', accent: '#9a9aa1', accent2: '#ffffff', sel: '#d3222e',
        panelTop: '#121214', panelBottom: '#0a0a0b', panelEdge: '#232327', ok: '#c2c2c8', warn: '#e8e8ec', crit: '#ff4a52', cold: '#c2c2c8', track: '#28282b',
    }),
};
Object.keys(THEMES).forEach((k) => {
    const t = THEMES[k];
    t.stripes = [t.accent]; t.oil = t.accent; t.bar = t.arc; t.ramp = [t.ring, t.arc, t.accent]; t.hotRamp = [t.arc, t.accent, t.needle];
});

function theme(id) { return THEMES[id] || THEMES.fiona; }
const ids = () => Object.keys(THEMES);

module.exports = { THEMES, theme, ids };
