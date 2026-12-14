// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * O que o app de teste mostra: a página de entrada (uma tela larga comum, que
 * já sabemos que funciona) com um botão por variante, e cada variante numa
 * tela própria. Lido pelo app (src/telas_teste.js) e pelo gerador do
 * uiDescription (tools/gerar.js), para os ids e nomes andarem juntos.
 *
 * Todas usam o componente de prévia da BMW (tipo "preview"); cada variante
 * testa uma tela ou uma peça LT_PreviewTable_*.
 */
'use strict';

/* Os itens de exemplo, com as dicas que o Mapas no painel poderia dar. */
const ITENS = [
    {
        nome: 'Mostrar em',
        tipo: 'lista',
        opcoes: ['Painel de instrumentos', 'HUD', 'Painel e HUD', 'Nenhum'],
        /* A explicação e o desenho de cada opção, quando o foco está nela
         * (a lista aberta manda o foco com o número da opção). */
        opcoesDica: [
            'O mapa do celular aparece no painel de instrumentos, no lugar do mapa da BMW, enquanto a navegação está ativa.',
            'O mapa do celular aparece no HUD, a projeção no para-brisa. Ainda é experimental.',
            'O mapa aparece nos dois lugares: no painel de instrumentos e no HUD.',
            'O mapa do celular não aparece no painel nem no HUD; a BMW mostra o seu normalmente.'
        ],
        opcoesImagem: ['painel', 'hud', 'painel-hud', 'nenhum'],
        cabecalho: 'Escolhe onde o mapa do celular aparece. Gire o botão para ver o que cada opção faz.',
        previa: 'texto',
        dica: 'Escolhe onde o mapa do celular aparece: no painel de instrumentos, no HUD, nos dois ou em nenhum.',
        longa: 'Escolhe onde o mapa do celular aparece: no painel de instrumentos, no HUD (a projeção no para-brisa), nos dois ou em nenhum. No painel, o mapa ocupa o lugar do da BMW enquanto a navegação do celular está ativa; no HUD, aparece a seta da próxima manobra. Para voltar ao normal, escolha Nenhum.',
        curta: 'Onde o mapa do celular aparece: painel, HUD, os dois ou nenhum.',
        imagem: 'painel'
    },
    {
        nome: 'Ocultar a caixa de seta da BMW',
        tipo: 'marca',
        previa: 'desenho',
        dica: 'Esconde a seta de manobra da BMW enquanto o nosso mapa está no painel, para não aparecer em dobro.',
        longa: 'Esconde o quadro de manobra da navegação da BMW enquanto o nosso mapa está no painel, para a seta não aparecer em dobro. Quando o nosso mapa sai do painel, o quadro da BMW volta sozinho. Desligue se você prefere ver as duas setas ao mesmo tempo.',
        curta: 'Esconde a seta da BMW enquanto o nosso mapa está no painel.',
        imagem: 'seta'
    },
    {
        nome: 'CarPlay: Patch',
        tipo: 'marca',
        previa: 'desenho',
        dica: 'Libera o mapa do CarPlay no painel, para Google Maps e Waze. O Apple Maps tem o seu próprio mapa no painel.',
        longa: 'Libera o mapa do CarPlay no painel, para Google Maps e Waze. O Apple Maps já tem o seu próprio mapa no painel e não precisa disto. O patch muda o programa do CarPlay na central; para desfazer, desligue aqui e reinicie a central pelo app ou pela Loja.',
        curta: 'Mapa do CarPlay no painel, para Google Maps e Waze.',
        imagem: 'celular'
    },
    {
        nome: 'Android Auto',
        tipo: 'marca',
        previa: 'desenho',
        dica: 'O mesmo para o Android Auto: o patch põe o mapa no painel, e o zoom muda a escala.',
        longa: 'O mesmo para o Android Auto: o patch põe o mapa do celular no painel, e o zoom muda a escala do mapa. Funciona com Google Maps e Waze. Para desfazer, desligue aqui e reinicie a central pelo app ou pela Loja.',
        curta: 'O mesmo para o Android Auto, com zoom.',
        imagem: 'celular'
    },
    {
        nome: 'Salvar logs',
        tipo: 'botao',
        previa: 'desenho',
        dica: '"Salvar logs" guarda os últimos minutos. Toque logo depois de um problema; ele chega em casa sozinho.',
        longa: '"Salvar logs" guarda o que já aconteceu nos últimos minutos. Toque logo depois de um problema: os registros ficam no carro e chegam em casa sozinhos, pela internet do carro. Nada é enviado para outro lugar.',
        curta: 'Guarda os últimos minutos. Toque logo depois de um problema.',
        imagem: 'logs'
    }
];

/* As peças que vão na prévia. A 0.0.3 tentava labels; a 0.0.4 segue o que
 * os apps da própria BMW fazem (x_call, no backup da central): um componente
 * do tipo "preview" com uma peça LT_PreviewTable_*, apontado pela
 * propriedade Preview (id 4) da tela, com a explicação na célula Description
 * e o desenho na Illustration. */
const prev = (widget) => ({ widget, componente: 'preview', texto: true, desenho: true,
    celTexto: 'Description', celDesenho: 'Illustration' });
const PECAS = {
    esqBaixo: prev('LT_PreviewTable_Left_1Graphic_1Text_Bottom'),
    baixo: prev('LT_PreviewTable_1Graphic_1TextBottom'),
    duasLinhas: prev('LT_PreviewTable_1Graphic_1Text2Row'),
    tresLinhas: prev('LT_PreviewTable_1Graphic_1Text3Row'),
    soTexto: Object.assign(prev('LT_PreviewTable_1Text'), { desenho: false }),
    seisLinhas: Object.assign(prev('LT_PreviewTable_Speller_6Row_1TextDyn'), { desenho: false }),
    /* Título e texto, nas células que as definições da interface dão (Spec_PreviewTables). */
    tituloTexto: Object.assign(prev('LT_PreviewTable_1Graphic_2Text2Row'), { celTitulo: 'Text1', celTexto: 'Text2' }),
    cimaBaixo: Object.assign(prev('LT_PreviewTable_1Graphic_1TextTop_1TextBottom'),
        { celTitulo: 'Title_Text', celTexto: 'Description_Text', celDesenho: 'Illustration_Graphic' })
};

/* Cada variante: a tela, o grupo da prévia (ContentPreview, como no x_call),
 * as peças, os desenhos e a dica. Até a 0.0.6 os itens eram botões simples;
 * a 0.0.7 monta o menu como os da BMW (Attention Assist, modo manobrista):
 * "Mostrar em" é uma lista de opções (dropDownMenu, como no Mapas no painel)
 * e o resto são caixas de marcar e um botão. Sem texto no topo da lista: a
 * explicação fica toda à direita, só texto (1Text, até ~10 linhas) para o
 * "Mostrar em" e desenho com 3 linhas (1Graphic_1TextBottom) para os outros.
 *   menu: a peça da lista de opções;
 *   troca: como a prévia muda de peça entre os itens ('preview': a tela
 *     aponta outra peça pela propriedade Preview; 'visivel': as duas peças
 *     ficam no grupo e uma é escondida); sem troca, uma peça só.
 *   imagens: '' o desenho pequeno; 'baixo' / 'cima' 957×639 com a faixa do
 *   texto livre embaixo / em cima; 'regua' a régua.
 *   dica: '' a dica (até 3 linhas); 'curta'; 'longa'. Nas variantes com
 *   menu, cada item usa a longa se a prévia dele é só texto. */
const REGULAR = 'LT_State_Regular_ContentHidden';
/* O formato escolhido (0.1.0 a 0.1.2): a lista no estilo dos menus da BMW
 * (valueList com o valor embaixo do nome), desenho e 3 linhas na prévia de
 * todos os itens, uma explicação e um desenho por opção, e os desenhos
 * parados com o brilho (tools/desenhos.swift, <nome>-previa). A animação por
 * quadros (0.1.1/0.1.2, campo animacao: { quadros, ms }) piscava: a peça
 * esmaece cada imagem nova a partir do vazio. */
const VARIANTES = [
    { n: 1, widget: REGULAR, previa: 'ContentPreview', menu: 'LT_ValueList_Regular', valor: 'linhas', porOpcao: true, pecas: ['baixo'], imagens: 'previa' }
];

/* A peça da prévia que mostra o item i na variante v (o índice em pecas). */
const pecaDoItem = (v, i) => {
    if (!v.troca) {
        return 0;
    }
    return ITENS[i].previa === 'texto' ? v.pecas.indexOf('soTexto') : v.pecas.indexOf('baixo');
};

/* O que a variante v mostra para o item i (e a opção r, se o foco está numa
 * opção da lista; -1 é o nome da lista): o texto e o nome do desenho. */
const conteudo = (v, i, r) => {
    const it = ITENS[i];
    const desenho = (base) => (v.imagens === 'regua' ? 'regua' :
        (v.animacao ? `${base}-anim${v.animacao.quadros[0]}` : (v.imagens ? `${base}-${v.imagens}` : base)));
    if (v.porOpcao && it.opcoesDica && r !== undefined) {
        return r >= 0 && r < it.opcoesDica.length ?
            { titulo: it.opcoes[r], texto: it.opcoesDica[r], imagem: desenho(it.opcoesImagem[r]) } :
            { titulo: it.nome, texto: v.dica === 'longa' ? it.longa : it.cabecalho, imagem: desenho(it.imagem) };
    }
    return {
        titulo: it.nome,
        texto: v.dica ? it[v.dica] : (v.troca && it.previa === 'texto' ? it.longa : it.dica),
        imagem: desenho(it.imagem)
    };
};

/* Os quadros da animação de um desenho (o nome da imagem do primeiro quadro). */
const quadros = (v, imagem) => (v.animacao ? v.animacao.quadros.map((k) => imagem.replace(/-anim\d+$/, `-anim${k}`)) : [imagem]);

/* Ids: estados 1 (entrada) e 10 + n; grupos 100 + 2 * estado (título),
 * + 1 (lista) e 300 + estado (prévia); componentes 1000 + 100 * n + i
 * (itens a partir de + 1, peças a partir de + 20). */
const ENTRADA = { id: 1, nome: 'ST_ItaloTelas_Entrada', titulo: 2 };
const estado = (v) => ({
    id: 10 + v.n,
    nome: `ST_ItaloTelas_V${v.n}`,
    titulo: 1000 + 100 * v.n,
    item: (i) => ({ id: 1000 + 100 * v.n + 1 + i, nome: `telasV${v.n}Item${i}` }),
    pecas: v.pecas.map((k, i) => Object.assign({ id: 1000 + 100 * v.n + 20 + i, nome: `telasV${v.n}Peca${i}`, tipo: k }, PECAS[k]))
});
const botao = (v) => ({ id: 50 + v.n, nome: `telasAbre${v.n}` });
/* O texto da entrada; o teste do card do iPhone escreve nele o que houve. */
const INFO = { id: 40, nome: 'telasInfo',
    texto: 'Carro parado e portas fechadas. Grade: toque e fotografe o painel; ela some em 5 minutos. Card do iPhone: a cada teste o CarPlay reconecta; desligue o teste no fim.' };
/* Os botões da grade de medição no painel (src/grade.js), na entrada, antes
 * das variantes; alvo null apaga a grade. */
const GRADE = [
    { id: 41, nome: 'telasGradeMapa', texto: 'Grade no mapa do painel (1088x480)', alvo: 'mapa' },
    { id: 42, nome: 'telasGradePainel', texto: 'Grade no painel inteiro (1920x720)', alvo: 'painel' },
    { id: 43, nome: 'telasGradeApaga', texto: 'Apagar a grade', alvo: null }
];
/* Os botões do teste do card do iPhone (src/cartao_iphone.js), depois dos
 * da grade: o valor que cada um pede ao patchd e, nos de posição (0.5.0), a
 * área segura que vai junto. Em cima, o iPhone faz o card da largura da
 * área segura e com 41 % da altura da moldura dele, que vai do alto ao pé
 * da área, 4 pontos (8 px) para baixo quando a área encosta no alto da
 * tela. As áreas ficam centradas onde a de hoje está (x 538) e começam no
 * alto (y 0); as três primeiras têm a moldura da altura que já foi testada
 * (368 e 320 px), e a chegada, no pé da área, sobe 64 px; a última deixa a
 * chegada onde está, com uma moldura mais alta. */
const IPHONE = [
    { id: 44, nome: 'telasIphoneTop', texto: 'Card do iPhone: teste A (em cima)', valor: 'top' },
    { id: 60, nome: 'telasIphoneTopoGrande', texto: 'Card do iPhone: no topo (504)', valor: 'top', area: '504x376+286+0' },
    { id: 61, nome: 'telasIphoneTopoEstreito', texto: 'Card do iPhone: no topo, estreito (400)', valor: 'top', area: '400x376+338+0' },
    { id: 62, nome: 'telasIphoneTopoCompacto', texto: 'Card do iPhone: no topo, compacto (uma linha)', valor: 'top', area: '400x328+338+0' },
    { id: 63, nome: 'telasIphoneTopoChegada', texto: 'Card do iPhone: no topo, chegada no lugar', valor: 'top', area: '504x440+286+0' },
    { id: 45, nome: 'telasIphoneTall', texto: 'Card do iPhone: teste C (área alta)', valor: 'tall' },
    { id: 64, nome: 'telasIphoneAreas', texto: 'Áreas do painel: ligar o teste (reconecta uma vez)', valor: 'areas', marca: '504x440+286+0' },
    { id: 65, nome: 'telasAreaCelular', texto: 'Áreas do painel: Do celular (sem reconectar)', indice: 0, marca: '504x440+286+0' },
    { id: 66, nome: 'telasAreaCompacta', texto: 'Áreas do painel: compacto (sem reconectar)', indice: 1, marca: '400x328+338+0' },
    { id: 67, nome: 'telasAreaPadrao', texto: 'Áreas do painel: a padrão (sem reconectar)', indice: 2, marca: '504x368+286+72' },
    { id: 68, nome: 'telasEnderecoChegada', texto: 'Endereço: com a hora de chegada (sem reconectar)', endereco: 'eta' },
    { id: 69, nome: 'telasEnderecoMapa', texto: 'Endereço: só o mapa (sem reconectar)', endereco: 'map' },
    { id: 70, nome: 'telasEnderecoIphone', texto: 'Endereço: card do iPhone, reenviar (sem reconectar)', endereco: 'phone' },
    { id: 46, nome: 'telasIphoneOff', texto: 'Card do iPhone: desligar o teste', valor: 'off' }
];

module.exports = { ITENS, PECAS, VARIANTES, ENTRADA, estado, botao, INFO, GRADE, IPHONE, conteudo, pecaDoItem, quadros };
