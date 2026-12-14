// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Testa o app no computador, com um oap-sdk de mentira: o uiDescription
 * gerado bate com src/variantes.js, o app acha tudo, a entrada abre cada
 * variante e o foco num item troca a explicação e o desenho.
 *
 *   node tools/teste.js
 */
'use strict';
const assert = require('assert');
const EventEmitter = require('events');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const net = require('net');
const { ITENS, VARIANTES, GRADE, IPHONE, INFO, estado, botao, conteudo, pecaDoItem, quadros } = require('../src/variantes.js');
const { ACEITO, aceitoArea, aceitoIndice, aceitoEndereco, SEM_ENDERECO, SEM_TAMANHO } = require('../src/cartao_iphone.js');
const grade = require('../src/grade.js');
const gerar = require('./gerar.js');

let ok = 0;
const confere = (cond, msg) => { assert.ok(cond, msg); ok++; };

/* 1. O uiDescription gerado. */
const PKG = path.join(__dirname, '..', 'package');
const ui = JSON.parse(fs.readFileSync(path.join(PKG, 'rhmiData/uiDescriptions/ID7/uiDescription.json'), 'utf8'));
const xml = fs.readFileSync(path.join(PKG, 'rhmiData/uiDescriptions/ID7/application.xml'), 'utf8');
confere(JSON.stringify(ui) === JSON.stringify(gerar.uiDescription()) && xml === gerar.xml(), 'arquivos gerados em dia (rode tools/gerar.js)');
const ids = [];
const nomes = {};
Object.keys(ui.containers).forEach((cid) => {
    ids.push(Number(cid));
    Object.keys(ui.containers[cid].components).forEach((id) => {
        ids.push(Number(id));
        nomes[ui.containers[cid].components[id].name] = Number(id);
        confere(xml.includes(`<component id="${id}" `), `componente ${id} no application.xml`);
    });
});
confere(new Set(ids).size === ids.length, 'ids sem repetição');
VARIANTES.forEach((v) => {
    const e = estado(v);
    confere(xml.includes(`<container id="${e.id}" type="state" widget="${v.widget}">`), `variante ${v.n} com a tela ${v.widget}`);
    confere(xml.includes(`name="${v.previa}"`), `variante ${v.n} com o grupo ${v.previa}`);
    e.pecas.forEach((p) => confere(xml.includes(`<component id="${p.id}" type="${p.componente || 'label'}" widget="${p.widget}"`), `variante ${v.n}: peça ${p.widget}`));
    const prev = e.pecas.find((p) => p.componente === 'preview');
    if (prev) {
        confere(ui.containers[e.id].properties.Preview.value === prev.id && xml.includes(`<property id="4" value="${prev.id}"/>`), `variante ${v.n}: a tela aponta a prévia`);
    }
});
const app = JSON.parse(fs.readFileSync(path.join(PKG, 'rhmiData/application.json'), 'utf8')).application;
confere(fs.existsSync(path.join(PKG, 'rhmiData/variantGroups/Common/images', app.entryPoints[0].icon)), 'ícone do ponto de entrada existe');
VARIANTES.forEach((v) => ITENS.forEach((it, i) => [undefined, -1, 0, 1, 2, 3].forEach((r) => quadros(v, conteudo(v, i, r).imagem).forEach((n) => confere(fs.existsSync(path.join(PKG, 'imagens', `${n}.png`)), `imagem ${n}.png`)))));
const PNGS = fs.readdirSync(path.join(PKG, 'imagens')).filter((n) => /\.png$/.test(n));

/* As dicas cabem nas 3 linhas da prévia (a central corta o resto no meio da
 * letra). Precisa da fonte da interface em BMW_FONT; sem ela, só avisa. */
if (process.env.BMW_FONT) {
    const cabe = require('./cabe.js');
    const fonte = cabe.carregaFonte(process.env.BMW_FONT);
    ITENS.forEach((it) => {
        const q = cabe.quebra(fonte, it.dica);
        confere(q.linhas.length <= 3 && !q.faltam.length, `a dica de "${it.nome}" cabe em 3 linhas (tem ${q.linhas.length}: ${q.linhas.join(' | ')})`);
        (it.opcoesDica || []).concat(it.cabecalho || []).forEach((d) => {
            const q2 = cabe.quebra(fonte, d);
            confere(q2.linhas.length <= 3 && !q2.faltam.length, `a explicação "${d.slice(0, 30)}…" cabe em 3 linhas (tem ${q2.linhas.length})`);
        });
        const l = cabe.quebra(fonte, it.longa);
        confere(l.linhas.length <= 9 && !l.faltam.length, `a explicação longa de "${it.nome}" cabe em 9 linhas (tem ${l.linhas.length})`);
    });
} else {
    console.log('BMW_FONT não definido: o tamanho das dicas não foi conferido');
}

/* A grade: os botões na entrada e a imagem de cada alvo. */
GRADE.concat(IPHONE).forEach((g) => {
    const c = ui.containers[1].components[g.id];
    confere(c && c.type === 'button' && c.name === g.nome && c.rows[0].Text.value === g.texto, `botão "${g.texto}" na entrada`);
});
confere(ui.containers[1].components[INFO.id].rows[0].Text.value === INFO.texto, 'o texto da entrada');
const cor = (px, w, x, y) => Array.from(px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)).join(',');
Object.keys(grade.ALVOS).forEach((nome) => {
    const a = grade.ALVOS[nome], px = grade.desenha(nome);
    confere(px.length === a.w * a.h * 4, `grade ${nome}: ${a.w}x${a.h} em RGBA`);
    confere(cor(px, a.w, 0, 0) === '255,40,40,255' && cor(px, a.w, a.w - 1, a.h - 1) === '255,40,40,255', `grade ${nome}: a beirada em vermelho`);
    confere(cor(px, a.w, 100, 300) === '255,220,0,255' && cor(px, a.w, 50, 330) === '255,255,255,160' && cor(px, a.w, 20, 330) === '255,255,255,70',
        `grade ${nome}: linhas a cada 100, 50 e 10`);
    confere(cor(px, a.w, 33, 335) === '0,0,0,120', `grade ${nome}: o fundo escuro e transparente entre as linhas`);
});
const pxMapa = grade.desenha('mapa');
confere(cor(pxMapa, 1088, grade.SEGURA.x, 300) === '0,230,255,255' && cor(pxMapa, 1088, grade.SEGURA.x + grade.SEGURA.w - 1, 300) === '0,230,255,255',
    'grade mapa: a área segura marcada nas suas bordas');
confere(cor(pxMapa, 1088, grade.CARD_CIMA.x, 60) === '255,70,255,255' && cor(pxMapa, 1088, grade.CARD_BAIXO.x + grade.CARD_BAIXO.w - 1, 445) === '255,70,255,255',
    'grade mapa: os dois lugares do card marcados');
/* Com uma área pedida (o teste de tamanho e o de posição): ela em laranja e
 * o card previsto em verde, da largura dela e com 41 % da altura da
 * moldura, 8 px para dentro onde a área encosta no alto ou no pé; o painel
 * não muda. */
const pedida = grade.lerArea('400x368+338+72'), previsto = grade.cardPrevisto(pedida);
confere(JSON.stringify(previsto) === JSON.stringify({ x: 338, y: 72, w: 400, h: 151 }) &&
    JSON.stringify(grade.cardPrevisto(grade.lerArea('800x300+100+0'))) === JSON.stringify({ x: 200, y: 8, w: 600, h: 120 }) &&
    JSON.stringify(grade.cardPrevisto(grade.lerArea('400x480+338+0'))) === JSON.stringify({ x: 338, y: 8, w: 400, h: 190 }) &&
    JSON.stringify(grade.cardPrevisto(grade.lerArea('504x376+286+0'))) === JSON.stringify({ x: 286, y: 8, w: 504, h: 151 }) &&
    grade.lerArea('400x368') === null && grade.lerArea(null) === null,
    'o card previsto: largura da área até 600 px, 41 % da altura da moldura, centrado, 8 px para dentro no alto e no pé da tela');
const pxPedida = grade.desenha('mapa', '400x368+338+72');
confere(cor(pxPedida, 1088, 338, 400) === '255,150,0,255' && cor(pxPedida, 1088, 737, 400) === '255,150,0,255' && cor(pxPedida, 1088, 730, 439) === '255,150,0,255',
    'grade mapa com área pedida: a área em laranja nas suas bordas');
confere(cor(pxPedida, 1088, 500, 222) === '150,255,150,255' && cor(pxPedida, 1088, 338, 180) === '150,255,150,255',
    'grade mapa com área pedida: o card previsto em verde (embaixo em y 222, do lado em x 338)');
const pxTopo = grade.desenha('mapa', '504x376+286+0');
confere(cor(pxTopo, 1088, 700, 8) === '150,255,150,255' && cor(pxTopo, 1088, 700, 158) === '150,255,150,255' && cor(pxTopo, 1088, 600, 375) === '255,150,0,255',
    'grade mapa com área no alto: o card previsto de y 8 a 158, a área até y 375');
confere(cor(pxPedida, 1088, grade.SEGURA.x, 300) === '0,230,255,255' && cor(grade.desenha('mapa', 'x'), 1088, 500, 222) === cor(pxMapa, 1088, 500, 222) &&
    Buffer.compare(grade.desenha('painel', '400x368+338+72'), grade.desenha('painel')) === 0,
    'grade mapa com área pedida: a de antes continua marcada; área que não se lê e o painel não mudam');

/* 2. O app com um oap-sdk de mentira. */
const chamadas = [];
class Comp extends EventEmitter {
    constructor(nome, id) { super(); this.nome = nome; this.id = id; }
    getId() { return this.id; }
    setValue(row, cell, value, type) { chamadas.push({ nome: this.nome, cell, value, type }); return Promise.resolve(); }
    setProperty(prop, value, type) { chamadas.push({ nome: this.nome, prop, value, type }); return Promise.resolve(); }
    updateResources() { return Promise.resolve(); }
}
const comps = {};
Object.keys(ui.containers).forEach((cid) => {
    const c = ui.containers[cid];
    comps[c.name] = new Comp(c.name, Number(cid));
    Object.keys(c.components).forEach((id) => { comps[c.components[id].name] = new Comp(c.components[id].name, Number(id)); });
});
const registrados = [];
const rhmi = Object.assign(new EventEmitter(), {
    getByName: (n) => comps[n] || null,
    getResourceBundle: () => ({ createResourceHandles: (arqs) => { registrados.push(...arqs); return Promise.resolve(); } }),
    flush: () => { chamadas.push({ flush: true }); return Promise.resolve(); },
    openState: (n) => { chamadas.push({ abre: n }); return Promise.resolve(); },
    openEntryState: () => Promise.resolve(),
    mapEntryState: () => Promise.resolve()
});
let instancia = null;
class OnlineApp extends EventEmitter {
    constructor() { super(); instancia = this; this.rhmiApplication = rhmi; this.startReason = 'ENTRY_POINT'; this._packageJson = { version: 'teste' };
        this.appDescription = { application: app }; }
    start() { return Promise.resolve(); }
    initialized() { this._initialized = true; return Promise.resolve(); }
    registerActive() { return Promise.resolve(); }
    getEntryPoints() { return [{ getDescription: () => app.entryPoints[0], init: () => Promise.resolve(), setAvailability: () => Promise.resolve() }]; }
}
const sdk = {
    'oap-sdk/src/core/OnlineApp.js': OnlineApp,
    'oap-sdk/src/logging/logging': { getSDKLogger: () => ({ info() {}, warn() {}, error() {} }) }
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...resto) { return sdk[req] ? req : resolve.call(this, req, ...resto); };
Object.keys(sdk).forEach((k) => { require.cache[k] = { id: k, filename: k, loaded: true, exports: sdk[k] }; });

/* As imagens vão para /dev/shm, que o macOS não tem: o teste aponta para uma pasta temporária. */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'telas-'));
/* O cluster-render de mentira, para a grade: anota o que o app pede. */
const render = [];
class RenderFalso extends EventEmitter {
    constructor(app) { super(); this.app = app; this.ref = 0; render.push({ novo: app }); }
    connect() { render.push({ conecta: true }); }
    image(o) { this.ref++; render.push({ imagem: o, ref: this.ref }); return this.ref; }
    pixels(ref, rects, px) { render.push({ pixels: ref, rects, bytes: px.length }); return true; }
    drop(ref) { render.push({ tira: ref }); }
    close() { render.push({ fecha: true }); }
}
global.gradeDoTeste = { ClusterRender: RenderFalso, duracaoMs: 150 };
/* O patchd de mentira, para o card do iPhone: responde como o da waze-on-cluster
 * 0.14.15 (novo) ou não responde, como um antigo. */
const patchd = { modo: 'novo', pedidos: [] };
const tmpSock = fs.mkdtempSync(path.join(os.tmpdir(), 'patchd-'));
const SOCK = path.join(tmpSock, 'patch.sock');
const servidor = net.createServer((c) => {
    c.write(JSON.stringify({ ev: 'log', line: 'uma linha velha' }) + '\n' + JSON.stringify({ ev: 'status', state: 'patched', mapurl: 'eta', phoneCard: 'off' }) + '\n');
    let buf = '';
    c.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const m = JSON.parse(buf.slice(0, i));
            buf = buf.slice(i + 1);
            patchd.pedidos.push(m);
            if (m.cmd === 'view-area') {
                /* o do teste das áreas: escreve a área para o CarPlay */
                if (patchd.modo === 'novo') {
                    c.write(JSON.stringify({ ev: 'view-area-reply', ok: m.value !== 9, value: m.value, url: patchd.semEndereco ? undefined : m.url || null,
                        reason: m.value === 9 ? 'value must be 0 to 2' : undefined }) + '\n');
                }
            } else if (patchd.modo === 'novo') {
                /* o da 0.14.17: a área segura com o top */
                const area = m.value === 'top' && m.safe ? m.safe : null;
                c.write(JSON.stringify({ ev: 'phone-card-reply', ok: true, value: m.value, safe: area }) + '\n' +
                    JSON.stringify({ ev: 'log', line: 'phone card test: ' + m.value + (area ? ', safe area ' + area : '') }) + '\n' +
                    JSON.stringify({ ev: 'status', state: 'patched', mapurl: m.value === 'top' ? 'phone-card' : 'eta', phoneCard: m.value, phoneCardSafe: area,
                        safe: m.value === 'tall' ? '504x480+286+0' : area || '504x368+286+72', carplay: 'restarted' }) + '\n');
            } else if (patchd.modo === 'sem-tamanho') {
                /* o da 0.14.15/0.14.16: aceita o top e não sabe da área */
                c.write(JSON.stringify({ ev: 'phone-card-reply', ok: true, value: m.value }) + '\n');
            }
        }
    });
    c.on('error', () => {});
});
servidor.listen(SOCK);
global.cartaoDoTeste = { socket: SOCK, respostaMs: 300, segueMs: 2000 };
const fonte = fs.readFileSync(path.join(__dirname, '..', 'src', 'telas_teste.js'), 'utf8')
    .replace('new Grade(anota)', 'new Grade(anota, global.gradeDoTeste)')
    .replace('new CartaoIphone(anota)', 'new CartaoIphone(anota, global.cartaoDoTeste)')
    .replace("'/dev/shm/italo_telas_teste'", JSON.stringify(tmp))
    .replace("path.join(__dirname, '..', 'imagens')", JSON.stringify(path.join(PKG, 'imagens')));
const m = new Module(path.join(__dirname, '..', 'src', 'telas_teste.js'));
m.paths = Module._nodeModulePaths(path.join(__dirname, '..', 'src'));
m.filename = path.join(__dirname, '..', 'src', 'telas_teste.js');
m._compile(fonte, m.filename);

const espera = () => new Promise((r) => setTimeout(r, 30));
(async () => {
    instancia.emit('initialized');
    await espera();
    const registro = fs.readFileSync(path.join(tmp, 'registro.txt'), 'utf8');
    if (!registro.includes('telas prontas') || /FALTANDO|ERRO/.test(registro)) console.log(registro);
    confere(registro.includes('telas prontas') && !registro.includes('FALTANDO') && !registro.includes('ERRO'), 'o app achou tudo');
    confere(PNGS.every((n) => fs.existsSync(path.join(tmp, n))), 'imagens copiadas');
    confere(registrados.length === PNGS.length && registrados.every((a) => a.startsWith(tmp)), 'imagens registradas na interface antes de usar');
    for (const v of VARIANTES) {
        const e = estado(v);
        chamadas.length = 0;
        rhmi.emit('userEvent', { eventType: 'ACTION', sourceId: nomes[botao(v).nome], parameterMap: {} });
        await espera();
        confere(chamadas.some((c) => c.abre === e.nome), `o botão abre a variante ${v.n}`);
        for (let i = 0; i < ITENS.length; i++) {
            chamadas.length = 0;
            const lista = v.porOpcao && ITENS[i].tipo === 'lista';
            if (lista) {
                /* como no carro (0.0.9): a lista manda a opção em parameterMap[2], 4294967295 é o nome */
                for (let r = 0; r < ITENS[i].opcoes.length; r++) {
                    chamadas.length = 0;
                    rhmi.emit('userEvent', { eventType: 'FOCUS', sourceId: nomes[e.item(i).nome], parameterMap: { 2: r } });
                    await espera();
                    const p = e.pecas[0];
                    const t = chamadas.find((c) => c.nome === p.nome && c.cell === p.celTexto);
                    confere(t && t.value === ITENS[i].opcoesDica[r], `variante ${v.n}: opção ${r} mostra a sua explicação`);
                    const g = chamadas.find((c) => c.nome === p.nome && c.cell === p.celDesenho);
                    confere(p.desenho ? g && g.value === path.join(tmp, `${conteudo(v, i, r).imagem}.png`) : !g, `variante ${v.n}: opção ${r} mostra o seu desenho`);
                }
                chamadas.length = 0;
                rhmi.emit('userEvent', { eventType: 'FOCUS', sourceId: nomes[e.item(i).nome], parameterMap: { 2: 4294967295 } });
            } else if (i % 2) {
                comps[e.item(i).nome].emit('focus', { value: true });
            } else {
                rhmi.emit('userEvent', { eventType: 'FOCUS', sourceId: nomes[e.item(i).nome], parameterMap: { 0: true } });
            }
            await espera();
            const esperado = lista ? conteudo(v, i, -1) : conteudo(v, i);
            const usada = pecaDoItem(v, i);
            if (v.troca === 'preview') {
                const ultimaTroca = chamadas.filter((c) => c.nome === e.nome && c.prop === 'Preview').pop();
                const antes = i === 0 ? null : pecaDoItem(v, i - 1);
                confere(antes === usada || i === 0 ? !ultimaTroca || ultimaTroca.value === e.pecas[usada].id : ultimaTroca && ultimaTroca.value === e.pecas[usada].id,
                    `variante ${v.n}, item ${i}: a tela aponta a peça ${e.pecas[usada].widget}`);
            }
            if (v.troca === 'visivel' && (i === 0 || pecaDoItem(v, i - 1) !== usada)) {
                e.pecas.forEach((p, k) => {
                    const vis = chamadas.find((c) => c.nome === p.nome && c.prop === 'Visible');
                    confere(i === 0 || (vis && vis.value === (k === usada ? 1 : 0)), `variante ${v.n}, item ${i}: ${p.widget} ${k === usada ? 'visível' : 'escondida'}`);
                });
            }
            e.pecas.forEach((p, k) => {
                if (k !== usada) {
                    confere(!chamadas.some((c) => c.nome === p.nome && c.cell), `variante ${v.n}, item ${i}: ${p.widget} não recebe nada`);
                    return;
                }
                const t = chamadas.find((c) => c.nome === p.nome && c.cell === (p.celTexto || 'Text'));
                confere(p.texto ? t && t.value.includes(esperado.texto) : !t, `variante ${v.n}, item ${i}, ${p.widget}: texto`);
                if (p.celTitulo) {
                    const ti = chamadas.find((c) => c.nome === p.nome && c.cell === p.celTitulo);
                    confere(ti && ti.value === ITENS[i].nome, `variante ${v.n}, item ${i}, ${p.widget}: título`);
                }
                const g = chamadas.find((c) => c.nome === p.nome && c.cell === (p.celDesenho || 'Graphic'));
                confere(p.desenho ? g && g.type === 'ResourceId' && g.value === path.join(tmp, `${esperado.imagem}.png`) : !g,
                    `variante ${v.n}, item ${i}, ${p.widget}: desenho`);
            });
            const ultimo = chamadas.map((c) => !!c.flush).lastIndexOf(true);
            confere(ultimo === chamadas.length - 1, `variante ${v.n}, item ${i}: flush depois das escritas`);
        }
        if (v.animacao) {
            /* a animação: depois do primeiro quadro, os outros chegam em ordem */
            chamadas.length = 0;
            rhmi.emit('userEvent', { eventType: 'FOCUS', sourceId: nomes[e.item(1).nome], parameterMap: { 0: true } });
            await new Promise((r) => setTimeout(r, v.animacao.ms * (v.animacao.quadros.length + 2)));
            const p = e.pecas[0];
            const vistos = chamadas.filter((c) => c.nome === p.nome && c.cell === p.celDesenho).map((c) => path.basename(c.value, '.png'));
            confere(JSON.stringify(vistos) === JSON.stringify(quadros(v, conteudo(v, 1).imagem)), `variante ${v.n}: os ${v.animacao.quadros.length} quadros da animação em ordem (${vistos.join(', ')})`);
        }
        chamadas.length = 0;
        comps[e.item(0).nome].emit('focus', { value: false });
        await espera();
        confere(!chamadas.length, `variante ${v.n}: perder o foco não muda nada`);
    }
    /* A grade: cada botão pede a sua, a nova tira a anterior, Apagar fecha a
     * conexão e ela some sozinha depois da duração. */
    const aperta = (g) => rhmi.emit('userEvent', { eventType: 'ACTION', sourceId: nomes[g.nome], parameterMap: {} });
    const [gMapa, gPainel, gApaga] = GRADE;
    render.length = 0;
    aperta(gMapa);
    await espera();
    const im1 = render.find((r) => r.imagem);
    confere(render.some((r) => r.conecta) && im1 && im1.imagem.target === 'map' && im1.imagem.klass === 'overlay' && im1.imagem.contend === 1 &&
        im1.imagem.w === 1088 && im1.imagem.h === 480 && im1.imagem.iw === 1088 && im1.imagem.ih === 480,
        'grade no mapa: uma camada de 1088x480 por cima do mapa');
    confere(render.some((r) => r.pixels === im1.ref && !r.rects && r.bytes === 1088 * 480 * 4), 'grade no mapa: a imagem inteira enviada');
    render.length = 0;
    aperta(gPainel);
    await espera();
    const im2 = render.find((r) => r.imagem);
    confere(render[0].tira === im1.ref && im2 && im2.imagem.target === 'panel' && im2.imagem.w === 1920 && im2.imagem.h === 720 &&
        render.some((r) => r.pixels === im2.ref && r.bytes === 1920 * 720 * 4) && !render.some((r) => r.novo),
        'grade no painel: tira a do mapa e põe a de 1920x720, na mesma conexão');
    render.length = 0;
    aperta(gApaga);
    await espera();
    confere(render.some((r) => r.tira === im2.ref) && render.some((r) => r.fecha), 'Apagar a grade tira a camada e fecha a conexão');
    await new Promise((r) => setTimeout(r, 450));   // o app ignora o mesmo botão de novo em menos de 400 ms
    render.length = 0;
    aperta(gMapa);
    await new Promise((r) => setTimeout(r, 250));
    const reg = fs.readFileSync(path.join(tmp, 'registro.txt'), 'utf8');
    confere(render.some((r) => r.novo) && render.some((r) => r.fecha) && reg.includes('grade: apagada sozinha'), 'a grade some sozinha depois da duração');
    /* O card do iPhone: cada botão pede o seu valor ao patchd e o texto da
     * entrada diz o que houve; um patchd que não responde, ou nenhum, também. */
    const textos = () => chamadas.filter((c) => c.nome === INFO.nome && c.cell === 'Text').map((c) => c.value);
    let ultimaArea = 0;
    for (const b of IPHONE) {
        chamadas.length = 0;
        patchd.pedidos.length = 0;
        aperta(b);
        await new Promise((r) => setTimeout(r, 150));
        const pedido = b.endereco !== undefined ? { cmd: 'view-area', value: ultimaArea, url: b.endereco } :
            b.indice !== undefined ? { cmd: 'view-area', value: b.indice } :
            b.area ? { cmd: 'phone-card', value: b.valor, safe: b.area } : { cmd: 'phone-card', value: b.valor };
        confere(JSON.stringify(patchd.pedidos) === JSON.stringify([pedido]),
            `"${b.texto}" pede ${b.endereco !== undefined ? `o endereço ${b.endereco} com a área ${ultimaArea}` : b.indice !== undefined ? `a área ${b.indice}` : b.valor}${b.area ? ` com a área ${b.area}` : ''} ao patchd`,
            JSON.stringify(patchd.pedidos));
        confere(JSON.stringify(textos()) === JSON.stringify(['Pedindo ao Mapas no painel…',
            b.endereco !== undefined ? aceitoEndereco(b.endereco, ultimaArea) : b.indice !== undefined ? aceitoIndice(b.indice) : b.area ? aceitoArea(b.area) : ACEITO[b.valor]]),
            `"${b.texto}": o texto da entrada diz que foi aceito`, JSON.stringify(textos()));
        if (b.indice !== undefined) {
            ultimaArea = b.indice;
        }
    }
    const comArea = IPHONE.filter((b) => b.area);
    confere(comArea.length === 4 && comArea.every((b) => {
        const a = grade.lerArea(b.area);
        return a && b.valor === 'top' && a.x + a.w / 2 === 538 && a.y === 0 && a.x + a.w <= 1088 && a.y + a.h <= 480 && a.w >= 160 && a.h >= 160;
    }), 'os botões de posição: top, áreas centradas em x 538, a partir de y 0, dentro do quadro');
    confere(JSON.stringify(comArea.map((b) => grade.cardPrevisto(grade.lerArea(b.area)).h)) === JSON.stringify([151, 151, 131, 177]) &&
        grade.lerArea(comArea[3].area).y + grade.lerArea(comArea[3].area).h === 440,
        'os três primeiros com a moldura já testada (card de 151, 151 e 131 px), o último com a chegada no lugar (pé em y 440)');
    const reg2 = fs.readFileSync(path.join(tmp, 'registro.txt'), 'utf8');
    confere(reg2.includes('card do iPhone: estado patched, URL phone-card, teste top') && reg2.includes('área segura 504x480+286+0') &&
        reg2.includes('card do iPhone: patchd: phone card test: tall') && !reg2.includes('uma linha velha'),
        'o registro anota a resposta e o status depois dela, não o que veio antes');
    confere(reg2.includes(`card do iPhone: pedido top, área segura ${IPHONE[1].area}`) &&
        reg2.includes(`card do iPhone: estado patched, URL phone-card, teste top ${IPHONE[1].area}, área segura ${IPHONE[1].area}`),
        'o registro anota a área pedida e a que o status diz');
    /* A grade do mapa marca a área do último pedido de tamanho aceito, e
     * nenhuma depois de desligar o teste. */
    const [, noTopo] = IPHONE;
    await new Promise((r) => setTimeout(r, 450));
    aperta(noTopo);
    await new Promise((r) => setTimeout(r, 150));
    await new Promise((r) => setTimeout(r, 450));
    aperta(gMapa);
    await espera();
    /* a última linha do registro sobre a grade do mapa */
    const ultimaGrade = () => fs.readFileSync(path.join(tmp, 'registro.txt'), 'utf8').split('\n').filter((l) => l.includes('grade: mapa pedida')).pop() || '';
    confere(ultimaGrade().includes(`área pedida ${noTopo.area}`), 'depois do "no topo", a grade do mapa marca a área pedida', ultimaGrade());
    const nGrades = () => fs.readFileSync(path.join(tmp, 'registro.txt'), 'utf8').split('\n').filter((l) => l.includes('grade: mapa pedida')).length;
    const antes = nGrades();
    await new Promise((r) => setTimeout(r, 450));
    aperta(IPHONE[IPHONE.length - 1]);
    await new Promise((r) => setTimeout(r, 150));
    await new Promise((r) => setTimeout(r, 450));
    aperta(gMapa);
    await espera();
    confere(nGrades() === antes + 1 && !ultimaGrade().includes('área pedida'), 'depois de desligar o teste, a grade sem área pedida', ultimaGrade());
    await new Promise((r) => setTimeout(r, 450));
    aperta(gApaga);
    await espera();
    /* Um patchd de antes do teste de tamanho: aceita o top sem a área, e a
     * tela diz que o card ficou do tamanho de antes; a grade não marca nada. */
    patchd.modo = 'sem-tamanho';
    chamadas.length = 0;
    await new Promise((r) => setTimeout(r, 450));
    aperta(noTopo);
    await new Promise((r) => setTimeout(r, 150));
    confere(textos().pop() === SEM_TAMANHO, 'um patchd sem o teste de tamanho: o texto diz que o card ficou do tamanho de antes', JSON.stringify(textos()));
    await new Promise((r) => setTimeout(r, 450));
    aperta(gMapa);
    await espera();
    confere(nGrades() === antes + 2 && !ultimaGrade().includes('área pedida'), 'e a grade não marca a área que ele não pôs', ultimaGrade());
    await new Promise((r) => setTimeout(r, 450));
    aperta(gApaga);
    await espera();
    /* Um patchd de antes do teste do endereço: aceita a área e ignora o
     * endereço; a tela diz para atualizar. */
    patchd.modo = 'novo';
    patchd.semEndereco = true;
    chamadas.length = 0;
    await new Promise((r) => setTimeout(r, 450));
    aperta(IPHONE.find((b) => b.endereco === 'map'));
    await new Promise((r) => setTimeout(r, 150));
    confere(textos().pop() === SEM_ENDERECO, 'um patchd sem o teste do endereço: o texto pede para atualizar', JSON.stringify(textos()));
    patchd.semEndereco = false;
    patchd.modo = 'antigo';
    chamadas.length = 0;
    await new Promise((r) => setTimeout(r, 450));
    aperta(IPHONE[0]);
    await new Promise((r) => setTimeout(r, 450));
    confere(textos().pop() === 'O Mapas no painel não respondeu: ele ainda não tem o teste. Atualize-o pela loja.', 'um patchd sem o teste: o texto pede para atualizar',
        JSON.stringify(textos()));
    await new Promise((r) => servidor.close(r));
    chamadas.length = 0;
    await new Promise((r) => setTimeout(r, 450));
    aperta(IPHONE[1]);
    await new Promise((r) => setTimeout(r, 150));
    confere(/^Não achei o Mapas no painel \(ENOENT\)\.$/.test(textos().pop()), 'sem o patchd: o texto diz que não achou', JSON.stringify(textos()));
    fs.rmSync(tmpSock, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`${ok} conferências ok`);
    process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
