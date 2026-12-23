'use strict';
/**
 * presets.js - designs du compteur. Galerie propre (2026-12-22) : les 35
 * designs rejetes par Alex sont remplaces par l'ID8 Road valide (v10),
 * structure prete pour l'ID8 M sur la meme base (id8.js DESIGNS).
 * La premiere carte de galerie reste BMW d'origine (off).
 */
var PRESETS = [{
    id: 'id8_road', kind: 'id8', variant: 'road',
    name: "ID8 公路",
    desc: "手动挡，蓝红多边形，地图居中。",
    center: 'waze_big', signs: 'top', signScale: 0.9, light: 'signs',
    lane: 'off', shift: 'bar', data: false, bg: 0.55, radius: 14,
    palette: { accent: '#57b6ff', text: '#f2f5f9', dim: '#9fb0c3',
               card: '#0b0f16', warn: '#ffb02e', ok: '#2fd27a' }
}, {
    id: 'id8_m', kind: 'id8', variant: 'm',
    name: "ID8 M",
    desc: "手动挡，蓝红 M 仪表，地图居中。",
    center: 'waze_big', signs: 'top', signScale: 0.9, light: 'signs',
    lane: 'off', shift: 'bar', data: false, bg: 0.55, radius: 14,
    palette: { accent: '#ff2b40', text: '#f2f5f9', dim: '#9fb0c3',
               card: '#0b0f16', warn: '#ffb02e', ok: '#2fd27a' }
}];
var OFF_ID = 'bmw_off';
function byId(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return null;
}
module.exports = { PRESETS: PRESETS, byId: byId, OFF_ID: OFF_ID, DEFAULT_ID: 'id8_road' };
