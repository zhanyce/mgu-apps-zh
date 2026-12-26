// SPDX-License-Identifier: GPL-3.0-or-later
// ARCANA - Copyright (C) 2026 Alex (github.com/alexbxl666/arcana)
'use strict';
/**
 * langue.js - textes anglais. Le francais est la langue source : un texte
 * sans traduction reste en francais, il ne disparait jamais. Les titres de
 * musique ne passent pas ici.
 */
const MOTS = {
    // menu
    'Couleurs': 'Colours', 'Couleur': 'Colour', 'Droite': 'Right', 'Origine': 'Stock', 'Bande': 'Band', 'Options': 'Options', 'Langue': 'Language', 'Remplacer': 'Replace', 'Touche le favori à remplacer.': 'Touch the favourite to replace.', 'Les deux': 'Both', 'Réglages': 'Settings', 'Diagnostic': 'Diagnostics', 'Couleurs de la chanson en cours': 'Colours of this song',
    'Pochette sans couleur vive': 'No bright colour in this cover', 'Pas encore de pochette': 'No cover yet',
    'Doux': 'Soft', 'Flash': 'Vivid',
    'Une couleur': 'One colour', 'Dégradé': 'Fade', 'Presets': 'Presets', 'Bas': 'Bottom', 'Haut': 'Top',
    'Épaisseur': 'Thickness', 'Halo': 'Glow', 'Intensité': 'Intensity', 'Gauche-droite': 'Left or right', 'Haut-bas': 'Up or down', 'Taille': 'Size',
    'Page de droite': 'Right page', 'Palette par BC (2 s)': 'Preset by BC (2 s)', 'Plus douce la nuit': 'Softer at night',
    'Réglage du compteur': 'Cluster setting', 'Relire': 'Read again', 'Compteur': 'Cluster', 'Lecture': 'Reading', 'Gardées': 'Kept', 'Module F150': 'Module F150', 'Ce qui change': 'What changes', 'il faut deux lectures': 'needs two readings', 'rien': 'nothing', 'Réglage 3000': 'Setting 3000', 'Réglage 3001': 'Setting 3001', 'Lecture seule : rien n\'est modifié. Aucun VIN demandé.': 'Read only: nothing is changed. No VIN asked for.', 'pas encore lu': 'not read yet', 'lecture…': 'reading…', 'à l\'arrêt seulement': 'only when parked', 'le compteur ne donne pas son réglage': 'the cluster does not give its setting',
    'Signaux radio': 'Radio signals', 'Station': 'Station', 'Message': 'Message', 'Octets tuner': 'Tuner bytes', 'Octets fiche': 'Detail bytes', 'Non lue': 'Unreadable', 'Tuner': 'Tuner', 'Source': 'Source', 'Écran BMW': 'BMW screen', 'aucune image reçue': 'no picture received', 'Image': 'Picture', 'aucune image reçue': 'no picture received', 'reçue, nom non reconnu': 'received, name not recognised', 'Noms de signaux seulement, rien de personnel.': 'Signal names only, nothing personal.',
    'Conduite': 'Driving', 'Suit l\'aiguille': 'Follows needle', 'Passage de rapport': 'Shift light', 'Moteur froid': 'Cold engine', 'Couleurs par mode': 'Colours by mode', 'Comfort': 'Comfort', 'Sport': 'Sport', 'Eco Pro': 'Eco Pro', 'Non': 'Off', 'Mes couleurs': 'My colours',
    'Recentrer': 'Re-centre', 'En pause': 'Paused', 'Les réglages reviennent à l\'arrêt.': 'Settings come back when you stop.',
    'Vitesse inconnue : rien ne change par prudence.': 'Speed unknown: nothing changes, to be safe.',
    'Quel compteur as-tu ?': 'Which cluster do you have?', 'Regarde le dernier chiffre, tout en haut de l\'arc de gauche.': 'Look at the last number, at the top of the left-hand arc.',
    'Style M ou Alpina': 'M or Alpina style', 'F40 de série, à vérifier': 'Stock F40, experimental',
    'Une photo de cet écran suffit. Aucun VIN, rien n\'est envoyé.': 'A photo of this screen is enough. No VIN, nothing is sent.',
    'Gauche': 'Left', 'Sans fond': 'Plain', 'Ma couleur': 'My colour', 'Rien': 'Nothing', 'Route': 'Road', 'Trajet': 'Trip',
    'Souplesse': 'Smoothness', 'Horloge': 'Clock', 'Couple': 'Torque', 'Musique': 'Music', 'Huile': 'Oil', 'Mode': 'Mode', 'aucune ligne en vue': 'waiting for lines', 'distance': 'distance', 'moyenne': 'average', 'souplesse': 'smoothness',
    // centre
    'Centre': 'Centre', 'BMW d\'origine': 'Stock BMW', 'Carte seule': 'Map only', 'Carte + virages': 'Map + turns', 'Tel quel': 'Unchanged', 'Virage': 'Turn',
    'Il faut Maps on cluster, dans le Store.': 'Needs Maps on cluster, from the Store.',
    'Une autre appli garde la commande de la carte.': 'Another app is keeping control of the map.',
    'La voiture refuse l\'accès à la carte.': 'The car refuses access to the map.', 'L\'outil de la carte ne répond pas.': 'The map tool does not answer.',
    'ARCANA ne change rien tant que tu ne choisis pas.': 'ARCANA changes nothing until you choose.', 'Envoi à l\'outil de la carte…': 'Asking the map tool…',
    'La carte du téléphone est cachée.': 'The phone map is hidden.', 'La carte du téléphone, sans message.': 'The phone map, with no message.',
    'Les virages sont dessinés par l\'appli du téléphone.': 'The phone app draws its own turns.', 'Virages de l\'outil : pas avec Waze en CarPlay.': 'Turns from the map tool: not with Waze on CarPlay.',
    // messages
    'Couleurs par mode coupées.': 'Colours by drive mode are off.',
    'BC : palette bloquée en roulant.': 'BC: presets are locked while driving.', 'Réglages bloqués en roulant.': 'Settings are locked while driving.',
    'Compteur indisponible : affichage d\'origine.': 'Cluster not available: stock display.', 'Bande recentrée.': 'Band re-centred.', 'Compteur d\'origine.': 'Stock cluster.',
    // couleurs
    'Rouge': 'Red', 'Corail': 'Coral', 'Orange': 'Orange', 'Ambre': 'Amber', 'Jaune': 'Yellow', 'Citron': 'Lemon', 'Anis': 'Lime', 'Vert': 'Green', 'Émeraude': 'Emerald',
    'Menthe': 'Mint', 'Turquoise': 'Turquoise', 'Cyan': 'Cyan', 'Ciel': 'Sky', 'Azur': 'Azure', 'Bleu': 'Blue', 'Nuit': 'Night', 'Indigo': 'Indigo', 'Violet': 'Violet',
    'Pourpre': 'Purple', 'Magenta': 'Magenta', 'Fuchsia': 'Fuchsia', 'Rose': 'Pink', 'Framboise': 'Raspberry', 'Blanc chaud': 'Warm white',
    // pages du compteur
    'Huile / boost': 'Oil / boost', 'Pneus': 'Tyres', 'G-force': 'G-force', 'Mode conduite': 'Drive mode', 'Palette': 'Preset',
    'HUILE': 'OIL', 'EAU': 'COOLANT', 'EXTÉRIEUR': 'OUTSIDE', 'BOOST': 'BOOST', 'Aucun titre': 'No song', 'Titre en cours': 'Now playing', 'Aucune mesure reçue': 'No reading yet',
    'signal accélération en attente': 'waiting for the car', 'boost en attente du signal': 'waiting for the car', 'Aucune pression reçue': 'No pressure yet',
    'signal TPMS en attente': 'waiting for the car', 'le voyant BMW veille toujours': 'the stock warning still works', 'mode en attente du signal': 'waiting for the car',
    'suivante : bouton BC 2 s, garé': 'next: hold BC 2 s, parked',
    // diagnostic
    'Rendu': 'Drawing', 'Calque': 'Layers', 'Mémoire image': 'Image memory', 'Envois': 'Sent', 'Dernière erreur': 'Last error', 'Masquages': 'Hidden', 'Feux caméra': 'Traffic lights',
    'Cible': 'Target', 'Vitesse': 'Speed', 'Régime': 'Revs', 'Températures': 'Temperatures', 'Média': 'Media',
    'Mode / jour': 'Mode / day', 'Bouton BC': 'BC button', 'Pochette': 'Cover', 'Signaux refusés': 'Refused signals'
};
const MODELES = [
    [/^Compteur (\d+)$/, (m, a) => 'Cluster: ' + a], [/^Jusqu'à (\d+)$/, (m, a) => 'Up to ' + a],
    [/^Compteur (\d+) choisi\..*$/, (m, a) => 'Cluster ' + a + ' chosen. Check that the band follows the arcs.'],
    [/^Favori (\d)$/, (m, a) => 'Favourite ' + a], [/^Favori (\d) enregistré\.$/, (m, a) => 'Favourite ' + a + ' saved.'],
    [/^Selon conduite : (.+)$/, (m, a) => 'By drive mode: ' + a],
    [/^Palette (.+)$/, (m, a) => 'Preset ' + nom(a)],
    [/^(.+) > (.+)$/, (m, a, b) => nom(a) + ' > ' + nom(b)]
];
// Valeurs du Diagnostic : mot a mot.
const VALEURS = [['en attente', 'waiting'], ['aucune', 'none'], ['aucun', 'none'], ['calques', 'layers'], ['affiché', 'shown'], ['caché', 'hidden'], ['connexion', 'connection'],
    ['PAS PRÊT', 'NOT READY'], ['prêt', 'ready'], ['dernier', 'last'], ['âge', 'age'], ['jamais', 'never'], ['tr/min', 'rpm'], ['appuis', 'presses'], ['nuit', 'night'], ['jour', 'day'],
    ['manuel', 'manual'], ['service présent, aucun feu vu', 'service there, no light seen'], ['service absent', 'no such service'], ['suites', 'pairs'], ['lignes', 'lines'], ['devant', 'ahead'], ['personne', 'nobody'], ['perdue', 'lost'], ['tel quel', 'unchanged'], ['outil', 'tool'], ['absent', 'missing'], ['arrêté', 'stopped'], ['muet', 'silent'], ['ligne occupée', 'line busy'], ['accès refusé', 'access refused'], ['carte seule', 'map only'], ['carte et virages', 'map and turns'], ['virages appli', 'app turns'], ['non', 'no'], ['perdues', 'lost'], ['aide', 'assist'], ['affichée', 'shown'], ['cachée', 'hidden'], ['Pochette', 'Cover'], ['pochette', 'cover'], ['page Musique', 'page Music'], ['page Huile / boost', 'page Oil / boost'], ['page Températures', 'page Temperatures'], ['page Pneus', 'page Tyres'], ['page Mode conduite', 'page Drive mode'], ['page Aucune', 'page None'], ['mode conduite', 'drive mode'], ['temps OK', 'time OK'], ['sans temps', 'no time'], ['pour ce titre', 'for this song'], ['OUI, écran', 'YES, screen'], ['OUI', 'YES'], ['trop grosse', 'too large'], ['illisible', 'unreadable'], ['Kio', 'KiB']];
const aPart = m => new RegExp('(^|[^A-Za-zÀ-ÿ])' + m.replace(/\//g, '\\/') + '(?![A-Za-zÀ-ÿ])', 'g');
// Les phrases d'abord, les mots ensuite.
const REGLES = VALEURS.sort((x, y) => y[0].length - x[0].length).map(([a, b]) => [aPart(a), '$1' + b]);
const nom = s => (Object.prototype.hasOwnProperty.call(MOTS, s) ? MOTS[s] : s);

const ZH = require('./kit/i18n').dict;
const nomZH = s => Object.prototype.hasOwnProperty.call(ZH, s) ? ZH[s] : s;
const MODELES_ZH = [
    [/^impossible : (.+)$/, (m, a) => '读取失败 ' + a],
    [/^Réglage (30\d\d)$/, (m, a) => '设置 ' + a],
    [/^Réglage (30\d\d) \((\d+) octets\)$/, (m, a, b) => '设置 ' + a + '（' + b + ' 字节）'],
    [/^\s*à partir de (\d+)$/, (m, a) => '从第 ' + a + ' 字节开始'],
    [/^Ce qui change \((\d+)\)$/, (m, a) => '变化（' + a + '）'],
    [/^illisible : (.+)$/, (m, a) => '无法读取 ' + a],
    [/^identique à la lecture (\d+)$/, (m, a) => '与第 ' + a + ' 次读取相同'],
    [/^lecture (\d+) enregistrée$/, (m, a) => '已保存第 ' + a + ' 次读取'],
    [/^lecture (\d+), non enregistrée$/, (m, a) => '未保存第 ' + a + ' 次读取'],
    [/^(\d+) sur (\d+), affichée : (\d+)$/, (m, a, b, c) => '已保存 ' + a + '/' + b + '，当前第 ' + c + ' 次'],
    [/^Compteur (\d+)$/, (m, a) => '仪表 ' + a],
    [/^Jusqu'à (\d+)$/, (m, a) => '最高 ' + a],
    [/^Compteur (\d+) choisi\..*$/, (m, a) => '已选择仪表 ' + a + '，请检查色带是否与表盘圆弧重合。'],
    [/^Favori (\d)$/, (m, a) => '收藏 ' + a],
    [/^Favori (\d) enregistré\.$/, (m, a) => '已保存收藏 ' + a + '。'],
    [/^Selon conduite : (.+)$/, (m, a) => '按驾驶模式配色 ' + nomZH(a)],
    [/^Palette (.+)$/, (m, a) => '预设 ' + nomZH(a)],
    [/^(.+) > (.+)$/, (m, a, b) => nomZH(a) + ' > ' + nomZH(b)]
];
// 诊断值只替换完整词组，先匹配长词组，保留实时读数和单位。
const DIAG_ZH = {
    "non géré": "不支持",
    "occupé": "设备正忙",
    "pas maintenant": "请重试",
    "inconnu ici": "未知设置",
    "protégé": "受保护",
    "refusé": "已拒绝",
    "lien absent": "未连接",
    "la voiture roule": "车辆行驶中",
    "en préparation": "准备中",
    "page off": "页面关闭",
    "en attente": "等待中",
    "aucune": "无",
    "aucun": "无",
    "calques": "显示通道",
    "affiché": "显示",
    "caché": "隐藏",
    "connexion": "连接",
    "PAS PRÊT": "未就绪",
    "prêt": "就绪",
    "dernier": "上次",
    "âge": "间隔",
    "jamais": "从未",
    "tr/min": "转/分",
    "appuis": "按键次数",
    "nuit": "夜间",
    "jour": "白天",
    "manuel": "手动",
    "service présent, aucun feu vu": "服务可用，未收到灯光信号",
    "service absent": "没有此服务",
    "suites": "组",
    "lignes": "线",
    "devant": "前方",
    "personne": "无车",
    "perdue": "已断开",
    "tel quel": "保持原样",
    "outil": "组件",
    "absent": "缺失",
    "arrêté": "已停止",
    "muet": "无响应",
    "ligne occupée": "线路忙",
    "accès refusé": "拒绝访问",
    "carte seule": "仅地图",
    "carte et virages": "地图和转向",
    "virages appli": "应用转向",
    "non": "否",
    "perdues": "已断开",
    "aide": "辅助",
    "affichée": "显示",
    "cachée": "隐藏",
    "Pochette": "封面",
    "pochette": "封面",
    "page Musique": "音乐页",
    "page Huile / boost": "机油增压页",
    "page Températures": "温度页",
    "page Pneus": "轮胎页",
    "page Mode conduite": "驾驶模式页",
    "page Aucune": "无页面",
    "mode conduite": "驾驶模式",
    "temps OK": "时间正常",
    "sans temps": "无时间",
    "pour ce titre": "当前歌曲",
    "OUI, écran": "是，屏幕",
    "OUI": "是",
    "trop grosse": "过大",
    "illisible": "无法读取",
    "Kio": "KiB"
};
const REGLES_ZH = Object.keys(DIAG_ZH).sort((a, b) => b.length - a.length)
    .map(a => [aPart(a), '$1' + DIAG_ZH[a]]);

function traduire(s, langue) {
    s = String(s);
    if (langue === 'zh-CN') {
        if (Object.prototype.hasOwnProperty.call(ZH, s)) return ZH[s];
        for (const [r, f] of MODELES_ZH) if (r.test(s)) return s.replace(r, f);
        return s;
    }
    if (langue !== 'en') return s;
    if (Object.prototype.hasOwnProperty.call(MOTS, s)) return MOTS[s];
    for (const [r, f] of MODELES) if (r.test(s)) return s.replace(r, f);
    return s;
}
function valeurDiag(s, langue) {
    if (langue === 'zh-CN') s = traduire(s, langue);
    const regles = langue === 'zh-CN' ? REGLES_ZH : langue === 'en' ? REGLES : [];
    return regles.reduce((t, [r, b]) => t.replace(r, b), String(s));
}
module.exports = { traduire, valeurDiag, MOTS };
