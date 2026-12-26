# Notices

- Code de cette application (`apps/arcana/`, `archive/f40-widgets/`, `tools/`) : original,
  Copyright (C) 2026 Alex,
  licence GNU GPL v3 ou ultérieure (GPL-3.0-or-later, voir `LICENSE`) depuis le
  25 décembre 2026. Les versions publiées avant cette date l'étaient sous MIT.
- `kit/` : MGU App Kit de cauliflowermossgrape/idrive7-apps, licence MIT
  (voir `kit/LICENSE-MIT.txt`), intégré depuis le dossier `kit/`
  d'eroobeeroo/idrive7-cluster-info au commit
  `9c4553532b1f5a1cf1e19d42ad2a614ff0c7f691` épinglé dans
  `tools/vendor_kit.sh`. Ses polices gardent leurs licences propres dans
  `kit/runtime/fonts`. Seule modification : lettres accentuées, grecques et
  cyrilliques ajoutées à `label.json`, `bold.json` et `light.json` (dont la
  taille 110, limitée aux chiffres, est retirée) par
  `tools/ajoute_accents.py`, depuis Ubuntu Sans (Copyright 2011, 2022, 2023
  Canonical Ltd, Ubuntu Font Licence 1.0), la police déjà utilisée par le kit.
- `apps/arcana/jpeg_js.js` : décodeur de jpeg-js 0.4.4, copié sans
  modification. Copyright (c) 2014 Eugene Ware, licence BSD-3-Clause ;
  décodeur d'origine Copyright 2011 notmasteryet, licence Apache-2.0
  (http://www.apache.org/licenses/LICENSE-2.0). Texte BSD dans
  `apps/arcana/NOTICE`.
- Protocole cluster-render : `cluster_client.js` est une
  réimplémentation originale d'après `native/cluster-render/PROTOCOL.md`
  de robertnisipeanu/idrive-apps (document et client amont sous
  MPL-2.0). Aucun fichier amont n'est copié.
- Noms de signaux SOME/IP : faits d'interface observés dans les projets
  ouverts Road Sight / HUD Blindspot (Raslin777), Cluster Info
  (eroobeeroo), Cluster functions (TheoneLT83) et Meridian (Drake1804) ; aucun code de ces
  projets n'est repris. Speed Shift (code fermé) n'a pas été utilisé.
- Réglage de la carte : `centre.js` est écrit d'après le protocole de l'outil
  waze-on-cluster de robertnisipeanu/idrive-apps (GPL-3.0). Aucun fichier
  n'est copié.
- Projet non affilié à BMW AG. Usage sur sa propre voiture, à ses risques.

## 简体中文版本

2026 年 12 月 27 日在 ARCANA 0.20.0 基础上增加简体中文菜单、诊断提示和语言切换，并支持显示中文字形。

[原项目](https://github.com/alexbxl666/arcana) · [本版本源码](https://github.com/zhanyce/mgu-apps-zh/tree/main/sources/projects/alexbxl666--arcana)

### kit/LICENSE-MIT.txt

MIT License

Copyright (c) 2026 cauliflowermossgrape
Copyright (c) 2026 小白151 (GitHub: JackieZ123430), Chinese translation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### apps/arcana/NOTICE

Copyright (c) 2014, Eugene Ware
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
3. Neither the name of Eugene Ware nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY EUGENE WARE ''AS IS'' AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL EUGENE WARE BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
