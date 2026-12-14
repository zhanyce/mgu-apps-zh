// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A grade de medição no painel de instrumentos (0.2.0): mostra que parte do
 * quadro o painel deixa ver e quanto mede cada pixel. Uma imagem com linhas
 * a cada 10 pixels, mais fortes a cada 50 e com números a cada 100,
 * desenhada pelo cluster-render, o renderizador que o Mapas no painel instala,
 * pelo cliente dele para apps (cluster_render_client.js, copiado do
 * idrive-apps sem mudança, como o README do cluster-render pede).
 *
 *   mapa:   o alvo map, 1088x480, o mesmo quadro do vídeo do CarPlay no
 *           painel, por cima do mapa (classe overlay). Marca também a área
 *           segura que o patch anuncia ao celular (504x368 em 286,72) e os
 *           dois lugares do nosso card de manobra (em cima e embaixo).
 *   painel: o alvo panel, 1920x720, o painel inteiro, por cima dos
 *           mostradores.
 *
 * Com o teste de tamanho do card do iPhone (0.4.0) e o de posição (0.5.0),
 * a grade do mapa marca também a área segura pedida (laranja) e onde o card
 * do iPhone deve aparecer nela (verde): em cima, da largura da área (até
 * 300 pontos, 600 px) e com 41 % da altura da moldura, pelo código do iOS
 * 27.2.1.
 *
 * A imagem vai uma vez só. A grade some sozinha depois de DURACAO_MS, com
 * "Apagar a grade" ou quando o app fecha: a conexão leva as camadas junto.
 * Uma grade nova tira a anterior.
 */
'use strict';

const DURACAO_MS = 5 * 60 * 1000;
const ALVOS = {
    mapa: { target: 'map', w: 1088, h: 480, titulo: 'GRADE DO MAPA 1088x480' },
    painel: { target: 'panel', w: 1920, h: 720, titulo: 'GRADE DO PAINEL 1920x720' }
};
/* Os números da área segura e do card, como o Mapas no painel os usa
 * (carplay_patch.js SAFE_DEFAULT; turn_card.h kTurnCardX, kTurnCardTopY e
 * kTurnCardBottomY, kTurnCardW, kTurnCardH e kTurnCardCompactH). */
const SEGURA = { x: 286, y: 72, w: 504, h: 368 };
const CARD_CIMA = { x: 364, y: 16, w: 360, h: 56 };
const CARD_BAIXO = { x: 364, y: 418, w: 360, h: 34 };

/* Uma área "LxA+X+Y" como retângulo, ou null. */
function lerArea(s) {
    const m = /^([0-9]+)x([0-9]+)\+([0-9]+)\+([0-9]+)$/.exec(typeof s === 'string' ? s : '');
    return m ? { w: Number(m[1]), h: Number(m[2]), x: Number(m[3]), y: Number(m[4]) } : null;
}

/* Onde o iPhone põe o card dele em cima, numa área segura (iOS 27.2.1,
 * CPSInstrumentClusterCardViewController _setupConstraintsForPlatterView e
 * _setupConstraintsForTurnCard): centrado na área, da largura dela até 300
 * pontos (600 px, com 2 px por ponto, como as fotos de 28/11 mostram), no
 * alto da moldura, com 41 % da altura dela. A moldura vai do alto ao pé da
 * área, 4 pontos (8 px) para dentro onde a área encosta no alto ou no pé
 * da tela (ALTURA). */
const ALTURA = 480;
function cardPrevisto(a) {
    const w = Math.min(a.w, 600), cima = a.y === 0 ? 8 : 0, baixo = a.y + a.h === ALTURA ? 8 : 0;
    return { x: a.x + Math.round((a.w - w) / 2), y: a.y + cima, w, h: Math.round((a.h - cima - baixo) * 0.41) };
}

const COR = {
    fundo: [0, 0, 0, 120],
    fina: [255, 255, 255, 70],      // a cada 10
    media: [255, 255, 255, 160],    // a cada 50
    forte: [255, 220, 0, 255],      // a cada 100
    borda: [255, 40, 40, 255],      // a beirada da imagem
    segura: [0, 230, 255, 255],
    card: [255, 70, 255, 255],
    pedida: [255, 150, 0, 255],
    previsto: [150, 255, 150, 255],
    centro: [70, 255, 70, 255],
    texto: [255, 255, 255, 255],
    caixa: [0, 0, 0, 230]
};

/* Uma fonte 5x7: 7 linhas de 5 pontos por letra ('#' aceso). Só maiúsculas,
 * algarismos, o x de 504x368 e alguns sinais; sem acentos. */
const FONTE = {
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
    '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
    'A': ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    'B': ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    'C': ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    'D': ['###..', '#..#.', '#...#', '#...#', '#...#', '#..#.', '###..'],
    'E': ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    'F': ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    'G': ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
    'H': ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    'I': ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    'J': ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    'K': ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    'L': ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    'M': ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
    'N': ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
    'O': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    'P': ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    'Q': ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
    'R': ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    'S': ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    'T': ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    'U': ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    'V': ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    'W': ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
    'X': ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    'Y': ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    'Z': ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    'x': ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
    '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
    ':': ['.....', '..#..', '.....', '.....', '.....', '..#..', '.....'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.....', '..#..'],
    ',': ['.....', '.....', '.....', '.....', '.....', '..#..', '.#...'],
    '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
    '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
    ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
    '/': ['.....', '....#', '...#.', '..#..', '.#...', '#....', '.....'],
    '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
    '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....']
};

class Tela {
    constructor(w, h) {
        this.w = w;
        this.h = h;
        this.px = Buffer.alloc(w * h * 4);
    }

    /* Um pixel, por cima do que havia (sem misturar). */
    ponto(x, y, c) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) {
            return;
        }
        const o = (y * this.w + x) * 4;
        this.px[o] = c[0];
        this.px[o + 1] = c[1];
        this.px[o + 2] = c[2];
        this.px[o + 3] = c[3];
    }

    cheio(x, y, w, h, c) {
        for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) {
            for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) {
                this.ponto(i, j, c);
            }
        }
    }

    /* O contorno de um retângulo, de dentro para fora: e pixels de largura a
     * partir das suas bordas, para fora. */
    contorno(r, c, e) {
        for (let k = 0; k < e; k++) {
            this.cheio(r.x - k, r.y - k, r.w + 2 * k, 1, c);
            this.cheio(r.x - k, r.y + r.h - 1 + k, r.w + 2 * k, 1, c);
            this.cheio(r.x - k, r.y - k, 1, r.h + 2 * k, c);
            this.cheio(r.x + r.w - 1 + k, r.y - k, 1, r.h + 2 * k, c);
        }
    }

    /* Largura de um texto na escala s, com a margem da caixa. */
    static largura(t, s) {
        return t.length * 6 * s + 2 * s;
    }

    /* Um texto numa caixa escura, a partir do canto x, y; a caixa fica dentro
     * da imagem. Letras sem desenho viram espaço. */
    texto(x, y, t, s, c) {
        const w = Tela.largura(t, s), h = 7 * s + 4 * s;
        x = Math.max(0, Math.min(this.w - w, x));
        y = Math.max(0, Math.min(this.h - h, y));
        this.cheio(x, y, w, h, COR.caixa);
        for (let k = 0; k < t.length; k++) {
            const g = FONTE[t[k]] || FONTE[' '];
            for (let j = 0; j < 7; j++) {
                for (let i = 0; i < 5; i++) {
                    if (g[j][i] === '#') {
                        this.cheio(x + 2 * s + (k * 6 + i) * s, y + 2 * s + j * s, s, s, c);
                    }
                }
            }
        }
        return { x, y, w, h };
    }
}

/* As linhas da grade e os números a cada 100, nas fileiras e colunas dadas. */
function grade(t, fileiras, colunas, s) {
    t.cheio(0, 0, t.w, t.h, COR.fundo);
    [[10, COR.fina], [50, COR.media], [100, COR.forte]].forEach((p) => {
        for (let x = 0; x < t.w; x += p[0]) {
            t.cheio(x, 0, 1, t.h, p[1]);
        }
        for (let y = 0; y < t.h; y += p[0]) {
            t.cheio(0, y, t.w, 1, p[1]);
        }
    });
    t.contorno({ x: 0, y: 0, w: t.w, h: t.h }, COR.borda, 1);
    t.contorno({ x: 1, y: 1, w: t.w - 2, h: t.h - 2 }, COR.borda, 1);
    /* sem os números que encostariam nos da beirada direita e de baixo */
    for (let x = 100; x <= t.w - 60; x += 100) {
        fileiras.forEach((y) => t.texto(x + 3, y, String(x), s, COR.forte));
    }
    for (let y = 100; y <= t.h - 50; y += 100) {
        colunas.forEach((x) => t.texto(x, y + 3, String(y), s, COR.forte));
    }
}

/* A imagem da grade "mapa" ou "painel": w * h * 4 bytes de RGBA (alfa
 * direto), como o cluster-render recebe uma camada image. area: a área
 * segura pedida no teste de tamanho ("LxA+X+Y"), que a grade do mapa marca
 * com o card previsto nela. */
function desenha(nome, area) {
    const a = ALVOS[nome];
    if (!a) {
        return null;
    }
    const t = new Tela(a.w, a.h);
    const s = 2;
    const p = nome === 'mapa' ? lerArea(area) : null;
    if (nome === 'mapa') {
        grade(t, [4, 236, t.h - 22], [4, t.w / 2 + 4, t.w - 44], s);
        t.contorno(SEGURA, COR.segura, 2);
        /* Com uma área pedida, o nome da de antes encurta, para caber o do card. */
        t.texto(SEGURA.x + 4, SEGURA.y + 4, p ? 'ANTES 504x368' : 'AREA SEGURA 504x368 EM X 286 Y 72', s, COR.segura);
        if (p) {
            const c = cardPrevisto(p);
            t.contorno(p, COR.pedida, 2);
            t.contorno(c, COR.previsto, 2);
            t.texto(c.x + c.w - Tela.largura('CARD PREVISTO', s) - 4, c.y + 4, 'CARD PREVISTO', s, COR.previsto);
            t.texto(p.x + 4, p.y + Math.round(p.h * 0.6), `PEDIDA ${p.w}x${p.h}`, s, COR.pedida);
        }
        t.contorno(CARD_CIMA, COR.card, 1);
        t.texto(CARD_CIMA.x + 4, CARD_CIMA.y + 6, 'CARD EM CIMA', s, COR.card);
        t.contorno(CARD_BAIXO, COR.card, 1);
        t.texto(CARD_BAIXO.x + 4, CARD_BAIXO.y + 6, 'CARD EMBAIXO', s, COR.card);
        t.texto(SEGURA.x + 4, 150, a.titulo, s, COR.texto);
    } else {
        grade(t, [4, t.h / 2 - 4, t.h - 22], [4, t.w / 2 + 4, t.w - 44], s);
        t.texto(t.w / 2 + 40, 140, a.titulo, s, COR.texto);
    }
    const cx = Math.floor(t.w / 2), cy = Math.floor(t.h / 2);
    t.cheio(cx - 12, cy, 25, 1, COR.centro);
    t.cheio(cx, cy - 12, 1, 25, COR.centro);
    return t.px;
}

class Grade {
    /* anota(msg): o registro do app. opcoes.ClusterRender, opcoes.socket e
     * opcoes.duracaoMs: outro cliente, outro socket e outra duração (os
     * testes). */
    constructor(anota, opcoes) {
        this._anota = anota;
        this._classe = opcoes && opcoes.ClusterRender;
        this._socket = opcoes && opcoes.socket;
        this._duracao = (opcoes && opcoes.duracaoMs) || DURACAO_MS;
        this._cr = null;
        this._camada = 0;
        this._timer = null;
    }

    _cliente() {
        if (this._cr) {
            return this._cr;
        }
        const ClusterRender = this._classe || require('./cluster_render_client.js').ClusterRender;
        const cr = new ClusterRender('italo_telas_teste', this._socket);
        cr.on('ready', () => this._anota(`grade: conectado ao cluster-render (${cr.backend}, alvos ${cr.targets})`));
        cr.on('layer', (ref, state, reason) => this._anota(`grade: camada ${ref} ${state}${reason ? ` (${reason})` : ''}`));
        cr.on('target', (nome, state, holder, reason) =>
            this._anota(`grade: alvo ${nome} ${state}${holder ? `, ocupado por ${holder}` : ''}${reason ? ` (${reason})` : ''}`));
        cr.on('refused', (op, ref, reason) => this._anota(`grade: o cluster-render recusou ${op} ${ref}: ${reason}`));
        cr.on('disconnected', () => this._anota('grade: o cluster-render desconectou'));
        cr.connect();
        this._cr = cr;
        return cr;
    }

    /* A grade "mapa" ou "painel" no painel, com a área pedida no teste de
     * tamanho (desenha); false quando não deu. */
    mostrar(nome, area) {
        const a = ALVOS[nome];
        if (!a) {
            return false;
        }
        const cr = this._cliente();
        this._tirar();
        const ref = cr.image({ target: a.target, klass: 'overlay', z: 1000, x: 0, y: 0, w: a.w, h: a.h, iw: a.w, ih: a.h, contend: 1 });
        if (!ref || !cr.pixels(ref, null, desenha(nome, area))) {
            this._anota(`grade: o cliente recusou a imagem de ${a.w}x${a.h}`);
            if (ref) {
                cr.drop(ref);
            }
            return false;
        }
        this._camada = ref;
        this._timer = setTimeout(() => {
            this._anota('grade: apagada sozinha');
            this.apagar();
        }, this._duracao);
        this._anota(`grade: ${nome} pedida (alvo ${a.target}, ${a.w}x${a.h}, camada ${ref}${nome === 'mapa' && lerArea(area) ? `, área pedida ${area}` : ''})`);
        return true;
    }

    _tirar() {
        if (this._timer) {
            clearTimeout(this._timer);
        }
        this._timer = null;
        if (this._camada && this._cr) {
            this._cr.drop(this._camada);
        }
        this._camada = 0;
    }

    /* Tira a grade e fecha a conexão (a camada vai junto, de qualquer jeito). */
    apagar() {
        const tinha = this._camada !== 0;
        this._tirar();
        if (this._cr) {
            this._cr.close();
            this._cr = null;
        }
        if (tinha) {
            this._anota('grade: apagada');
        }
    }

    mostrando() {
        return this._camada !== 0;
    }
}

module.exports = { Grade, desenha, cardPrevisto, lerArea, ALVOS, SEGURA, CARD_CIMA, CARD_BAIXO, COR, DURACAO_MS };
