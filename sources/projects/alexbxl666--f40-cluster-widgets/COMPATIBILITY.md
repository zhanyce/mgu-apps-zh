# Audit de compatibilité — F40 Widgets sur la BMW d'Alex

Voiture cible : **BMW 118i F40 M Pack 2021, boîte manuelle, iDrive 7,
HUD d'origine, pas de Surround View 360°, assistance de voie + frontale,
pas d'option BMW de reconnaissance des feux, compteur M codé BimmerCode**
(vitesse jusqu'à 330 à gauche, compte-tours inversé à droite, logo M en haut
au centre, limitation en bas à gauche, N + température en bas à droite).

Chaque affirmation est classée : **[prouvé]** par du code communautaire
publié et fonctionnel, **[probable]** déduit de ce code, **[à tester]** sur
sa F40 avant de le tenir pour acquis.

## Versions installées chez Alex (vues le 2026-12-21 au soir)

| Composant | Version vue | Notre exigence | Verdict |
|---|---|---|---|
| mgu-store | 0.9.63 | source repo-tree branche `main` | [prouvé] format documenté par le Store |
| cluster-render | 0.10.1 | `requires: cluster-render >= 0.8.0` | [prouvé] 0.10.1 > 0.8.0, aucun downgrade |
| Maps on cluster | 0.19.1 | aucune dépendance déclarée, coexistence par layer | [probable] voir §Coexistence |
| Turn View | 0.8.8 | aucune | sans objet (pas de 360°, jamais fonctionné) |
| Cluster functions | 0.10.3 **non installable** (`extendedLaneGuiding` absent) | aucune | notre app ne déclare pas ce champ |

`requires` déclare aussi `idrive7-renderd >= 2.1.7` et
`mgu-inputgate >= 1.0.0` (bornes des apps kit eroobeeroo) : [probable] le
Store les résout depuis ses sources par défaut ; si une version plus récente
est déjà installée, elle n'est pas remplacée. [à tester] à la première
installation : vérifier dans le Store qu'aucun composant existant n'est
rétrogradé.

## Identifiants et conflits

- Notre id : **`f40_widgets`**, `loggingId: F40W`. [prouvé] aucun id
  communautaire inspecté ne porte ce nom.
- Ids existants à ne pas réutiliser (vus dans les dépôts) :
  `robertn_waze_cluster` (Cluster functions / Waze on cluster),
  `cluster_info`, `cluster_centre`, `cluster_layouts`, `road_sight`,
  `hud_blindspot`, `virtual_view` (Turn View), `my_cluster`,
  `camera_cluster`, `cluster_3d`. Cat Clusters, Cluster Threeads,
  Cockpit+ FullView et Speed Shift utilisent leurs propres ids — Cockpit+
  réutilise même `cluster-render`/`waze-on-cluster`, ce qui rend sa
  migration risquée ; nous ne touchons à aucun de ces ids.
- [prouvé] L'id vient du nom de dossier + `app.json`, jamais codé en dur
  dans le code : si le Store devait installer sous `f40_widgets2`, l'app
  fonctionnerait pareil (seul le nom cluster-render `f40_widgets` resterait,
  sans conséquence).

## Format de source : repo-tree, pas Releases

- [prouvé] Le Store lit un dépôt source avec `mgu-repo.json` à la racine
  quand la source est ajoutée sur une branche (`main`) : il build l'app
  **sur l'unité** avec le SDK BMW de l'unité (`"sdk": "oap-sdk"`), sans
  réseau (`"network": []`), sortie `dist/{id}@{version}.tgz`.
- [prouvé] Le SDK BMW n'est jamais dans le dépôt (non redistribuable).
- Le build exige le dossier `kit/` (runtime + `kit/tools/build.py`) dans le
  dépôt. Il est **intégré** (MIT, commit épinglé dans
  `tools/vendor_kit.sh`, licence dans `kit/LICENSE-MIT.txt`) et le
  pipeline de build a été exercé hors voiture le 2026-12-22 avec un SDK
  factice local : archive produite, `meta.json` portant bien les 8
  interfaces `_optional`. Le vrai build se fera sur l'unité avec son SDK.
- Mises à jour : [prouvé] pousser sur `main` + monter `version` dans
  `app.json` suffit, le Store propose la mise à jour. Aucune réinstallation
  manuelle pour changer de design (galerie intégrée).

## Node 8

- [prouvé] Les apps OAP tournent sous Node 8 sur l'unité ; le client
  cluster-render communautaire est écrit pour Node 8.
- Notre code : CommonJS, `async/await`, aucune syntaxe post-Node 8
  (pas de `?.`, `??`, spread d'objet, `Array.flat`) — vérifié par test.
- [à tester] syntaxe avec un vrai binaire Node 8 (non disponible ici) ;
  le risque résiduel est faible vu les contraintes ci-dessus.

## Manifeste SOME/IP et champs absents — le piège `extendedLaneGuiding`

Fait établi par le ticket d'Alex (Cluster-apps n°3) : **un bloc
`_optional` n'a pas empêché le refus d'installation** quand le champ
`extendedLaneGuiding` manquait sur son unité. L'optionnalité protège
contre une interface absente, pas forcément contre un champ absent dans
une interface présente.

Conséquences appliquées dans notre `app.json` :

1. Aucun champ incertain en requis : seuls `Vehicle2.statusCarSpeed2`
   (vitesse, [prouvé] présent partout, utilisé par le kit `parked`) est
   non optionnel. `CDS.statusEngineSpeed2` est en `_optional`.
2. Tous les autres signaux sont dans des interfaces `_optional`, avec
   **exactement les noms de champs/broadcasts des manifestes
   communautaires qui s'installent** (Road Sight, Cluster Info,
   Cluster functions) — aucun nom inventé, aucun champ « au cas où »
   (les interfaces legacy/diagnostic seules ont été retirées pour
   réduire la surface de refus).
3. [à tester] Malgré cela, si l'unité d'Alex expose une interface sans
   un de nos broadcasts, l'installation peut encore être refusée avec le
   même type de message. Parade prévue : le message du Store nomme le
   champ ; on retire ce seul signal, on monte la version, on republie.
   Aucun risque pour le reste de l'unité : le Store dit « nothing
   changed » en cas de refus.

## Compteur 1920×720, zones sûres, compteur M BimmerCode

- [prouvé] Cibles cluster-render iDrive 7 : `map` 1088×480 (zone carte
  centrale, **sous** les jauges), `panel` 1920×720 (tout le compteur,
  **sur** les jauges, **sous les voyants**), `hud` 800×480 ou 480×240
  (F Series, vu sur F40 — non utilisé en V1).
- **Overlay, pas remplacement** : notre layer est un rectangle transparent
  de 800×660 à x=560 sur `panel`, classe `overlay`, jamais `exclusive`,
  jamais `contend`, `yield: 1`. Le compteur M codé reste dessiné par BMW
  en dessous ; les arcs, la limitation bas gauche, N/température bas
  droite sont **physiquement hors du rectangle** : impossible de les
  masquer. Les voyants et le Check Control restent au-dessus du panel.
- [prouvé] Pendant que `panel` est affiché, le KOMBI retire le widget
  média stock (slot 0x200) et le remet dès que le panel disparaît : la
  pochette radio au centre-droit peut donc disparaître quand nos widgets
  sont visibles, et revenir en mode off. [à tester] sur sa voiture.
- [probable] La grande zone Waze type ancien compteur dépend de Maps on
  cluster (cible `map`, sous les jauges) : notre app ne déplace ni ne
  redimensionne Waze. Les presets « Waze grand » supposent Waze réglé en
  grand dans Maps on cluster et posent les widgets en bordure ; si Waze
  est petit, les widgets restent corrects, juste plus d'espace libre.
- [à tester] Position exacte du petit Waze central chez Alex vs nos
  widgets haut/bas : réglable après photo, presets par taille fournis.

## Coexistence CarPlay / Waze / autres apps compteur

- [prouvé] cluster-render arbitre par classe puis z : notre `overlay`
  z=10 passe au-dessus du contenu carte (`content`) sans l'écraser ;
  un layer caché ne demande aucun slot et ne retient ni compteur ni HUD.
- [probable] Coexistence avec Maps on cluster 0.19.1 comme Cluster Info
  coexiste avec Waze on cluster (même mécanisme). Budget upload partagé
  (plafond ~5500 KB/s) : nous envoyons au plus 8 images/s, uniquement le
  rectangle modifié, rien si rien ne change.
- Ne pas faire tourner en même temps un thème compteur complet
  (Cat Clusters, Threeads, Cockpit+, Cluster Layouts, Speed Shift) :
  [probable] deux overlays panel se superposeraient. Un seul à la fois ;
  le retour off de notre app suffit à tester l'autre.
- Turn View : sans objet (caméra 360° absente), laisser désactivé.

## Signaux : prouvé / probable / à tester

| Fonction | Source | État |
|---|---|---|
| Vitesse | `Vehicle2.statusCarSpeed2` ×0.015625 | [prouvé] kit + Cluster Info |
| Régime / shift lights | `CDS.statusEngineSpeed2` ×0.25 | [prouvé] kit `car.js` ; seuils à régler par Alex |
| Panneaux + distance | `SignRecognitionFrontCamera` (type 5 limitation, 20 STOP, 21 cédez, `location.x` m) | [prouvé] Road Sight sur G12 ; [à tester] publication sur F40 |
| Limitation présente/suivante, fin, dépassement | `TrafficSignRecognition` fusion (`presentClassLimitSpeed`×5…) | [prouvé] Road Sight/Adaptive Check ; [à tester] F40 (sa voiture affiche déjà la limitation, donc la fusion existe quelque part) |
| Feu couleur BMW | `TrafficSignDisplayControl.displayForesight` 12–18 | [prouvé] Cluster functions ; [probable] silencieux sans option feux |
| Feu caméra | `TrafficLightRecognitionFrontCameraLegacy`, codes variables | [prouvé] codes 0 rouge/2 vert sur G12, autre jeu ailleurs ; chez Alex : apprentissage automatique + diagnostic du code, aucune couleur affirmée avant |
| Voie | `LaneBoundaries` lignes 0/1, écart latéral m, angle degrés | [prouvé] Road Sight G12 ; [à tester] F40 (assistance de voie présente, bon signe) |
| Voiture devant | `GapVehicleAhead` (m entiers + 1/16 m) | [prouvé] Cluster Info ; [probable] F40 avec assistance frontale |
| Rapport de boîte | — | **impossible/non demandé** : aucun rapport auto affiché, jamais de D1–D8 |
| HUD | cible `hud` 480×240 F40 | possible plus tard, hors V1 (choix d'Alex) |
| Feu garanti rouge/orange/vert | — | **non garanti** avec son équipement : si KAFAS ne publie pas, alternative = panneau « feu à venir » + code diagnostic ; c'est la limite matérielle, pas logicielle |

## Redémarrage, désinstallation, retour arrière

- Installation : [probable] pas de redémarrage complet requis pour l'app
  elle-même (autostart au prochain démarrage de l'unité) ; le gate
  contrôleur `mgu-inputgate`, s'il vient d'être installé, se charge au
  redémarrage suivant. Notre galerie fonctionne au tactile et aux boutons
  HMI sans lui ; le knob rotatif sur les cartes peut exiger ce redémarrage.
- Retour arrière immédiat : preset « BMW d'origine (off) » dans la galerie
  (possible même en roulant) ou réglage Widgets = off. Le layer disparaît,
  le compteur BMW redevient seul, widget média compris.
- Désinstallation : Store → Installed → F40 Widgets → Remove.
  [prouvé] modèle Store standard ; ne jamais retirer `mgu-store` ni
  `mgu-deploy`. Nos réglages/favoris vivent dans le dossier data de l'app
  et partent avec elle.
- Crash : [prouvé] MainApp efface le data au premier crash inattendu et
  désinstalle au second — d'où la gestion d'erreurs partout, le watchdog
  overlay et l'anti-boucle. [à tester] comportement réel sur son unité.

## Licences

- Notre code (`apps/f40_widgets/*.js`) : original, MIT (voir `LICENSE`).
  Aucun code Speed Shift (fermé), aucun code eroobeeroo/Raslin repris.
- Kit MGU App Kit intégré : MIT (cauliflowermossgrape/idrive7-apps, via
  le `kit/` d'eroobeeroo au commit épinglé) — licence conservée dans
  `kit/LICENSE-MIT.txt`.
- Protocole cluster-render : notre client est une réimplémentation
  originale d'après `PROTOCOL.md` (MPL-2.0 pour le document/client
  amont) ; aucun fichier amont copié. Attribution dans `NOTICE.md`.
- Polices : celles du kit (leurs licences voyagent avec `kit/`).
- Aucun SDK BMW, aucun catalogue SOME/IP, aucun VIN dans le dépôt.


## ID8 Road 0.2.0 (2026-12-22)

- Plein panel 1920x720 en classe overlay, yield, jamais exclusive :
  pop-ups BMW/Check Control et voyants gardent la main (à confirmer garé).
- Carte : host into=panel target=map seulement si le hello cluster-render
  annonce host_layers=1 ; layout f40_widgets/road seulement si
  host_layout=1, sinon image carte par défaut dans le rectangle central.
  Le fichier cluster-map-layouts.json est déclaré à côté de app.json ;
  le kit de build actuel ne le copie pas dans le package, donc le layout
  personnalisé peut ne pas être catalogué : repli carte par défaut,
  à vérifier au premier test garé. Reconnecter le téléphone après
  installation si un layout attend.
- Carburant/autonomie/température extérieure/rue/point mort : aucun
  signal vérifié branché en 0.2.0, donc non affichés en réel (jamais
  inventés) ; visibles en démo étiquetée. Mode de conduite FES optionnel.
- Non prouvé en voiture : installation, host carte, position Waze,
  voyants/pop-ups par-dessus, signaux KAFAS. Premier test garé obligatoire.

## ID8 Road 0.2.1 (2026-12-22)

- Carte plein hexagone : host 1632×720 à (144,0) au lieu de 1120×524 à
  (400,78). Même géométrie que le layout `f40_widgets/road` (1:1, aucune
  déformation), safe area 1000×520 centrée panel. La carte hébergée est
  dessinée juste sous notre layer (PROTOCOL.md « Hosting from layers ») :
  bandes, noir hors cadre et barre basse opaques la découpent en
  hexagone jusqu'aux pointes des chevrons, instruments par-dessus.
- Packaging layout corrigé : mécanisme vérifié dans la doc locale
  waze-on-cluster (README « Map layouts », `patch/layouts.js`) — une app
  déclare `cluster-map-layouts.json` à côté de son `package.json`
  installé, listé dans ses `files` ; patchd le catalogue depuis le
  dossier `source/` installé. `kit/tools/build.py` copie donc désormais
  le fichier à la racine du package (à côté du `package.json` généré,
  pas dans `javascript/`) et liste toutes les entrées de premier niveau
  dans `files`. Avant, le fichier restait dans le dépôt et n'entrait pas
  dans le package : layout non catalogué, repli carte par défaut.
- Le catalogue s'applique à la prochaine connexion du téléphone :
  reconnecter l'iPhone (CarPlay) après installation/mise à jour, puis
  tester garé. Si le téléphone était connecté avant, la session en cours
  peut servir le layout depuis `woc/panel` en attendant.
- Toujours non prouvé en voiture : host_layers/host_layout de son
  cluster-render 0.10.1, catalogage effectif, position réelle de Waze,
  voyants/pop-ups. Premier test garé obligatoire, photo compteur +
  Diagnostic.
