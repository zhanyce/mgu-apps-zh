// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * O teste do card de manobra do próprio iPhone no painel (0.3.0). O iPhone
 * desenha esse card para qualquer app de navegação, Waze incluído, quando
 * acha lugar para ele no tamanho de tela que o patch do CarPlay anuncia; com
 * o tamanho de hoje, não acha. O app pede ao patchd do Mapas no painel (o
 * ajudante do patch, no socket que todo app da loja pode usar) o comando
 * {"cmd":"phone-card"}, da waze-on-cluster 0.14.15 em diante:
 *
 *   top:  a URL do painel pede o card do iPhone no alto do mapa (teste A);
 *   tall: a área segura com a altura inteira do mapa (teste C);
 *   off:  o patch como antes.
 *
 * O patchd guarda a escolha e refaz o patch; o CarPlay reconecta onde o
 * patchd pode reiniciá-lo. O app anota a resposta e, por SEGUE_MS, o que o
 * status do patchd diz depois. Sem resposta em RESPOSTA_MS, o Mapas no
 * painel instalado não tem o teste (um patchd antigo não responde a um
 * comando que não conhece).
 *
 * O teste de tamanho (0.4.0) e o de posição (0.5.0): top com uma área segura ("safe", da
 * waze-on-cluster 0.14.17 em diante). Em cima, o iPhone faz o card da
 * largura da área segura e com 41 % da altura dela; seta e letras ficam do
 * mesmo tamanho. Um patchd de antes aceita o top e não diz a área (a
 * resposta vem sem "safe"): ele pôs o card do tamanho de antes.
 */
'use strict';

const net = require('net');

const SOCKET = '/dev/shm/waze-on-cluster/patch.sock';
const RESPOSTA_MS = 8000;
const SEGUE_MS = 90000;
/* O que a tela diz quando o patchd aceita cada pedido. */
const ACEITO = {
    top: 'Teste A pedido: o card do iPhone no alto do mapa. O CarPlay reconecta sozinho em alguns segundos.',
    tall: 'Teste C pedido: a área segura com a altura inteira do mapa. O CarPlay reconecta sozinho em alguns segundos.',
    off: 'Teste desligado: o patch volta ao de antes. O CarPlay reconecta sozinho em alguns segundos.',
    areas: 'Teste das áreas ligado: o card do iPhone em cima, e o painel com três áreas. O CarPlay reconecta uma vez; depois, os botões das áreas trocam sem reconectar.'
};
/* O que a tela diz quando o patchd escreve a área pedida. */
const NOMES_AREA = ['Do celular', 'compacto', 'a padrão'];
const aceitoIndice = (i) => `Área ${i} (${NOMES_AREA[i]}) pedida ao CarPlay, sem reconectar. Se o card do iPhone não mudar em alguns segundos, o iPhone não aceitou a troca.`;
/* O teste do endereço: o endereço que o CarPlay manda de novo ao iPhone
 * (ShowUI), com a última área pedida. */
const NOMES_ENDERECO = { eta: 'com a hora de chegada', map: 'só o mapa', phone: 'card do iPhone' };
const SEM_ENDERECO = 'O Mapas no painel instalado ainda não tem o teste do endereço: ele só trocou a área. Atualize-o pela loja.';
const aceitoEndereco = (e, i) => `Endereço ${NOMES_ENDERECO[e]} mandado ao iPhone, com a área ${i} (${NOMES_AREA[i]}), sem reconectar. Se o painel não mudar em alguns segundos, o iPhone não aceitou.`;
/* O que a tela diz quando o patchd aceita o card em cima com uma área. */
const aceitoArea = (area) =>
    `Card do iPhone em cima, com a área segura ${area}. O CarPlay reconecta sozinho em alguns segundos; a grade do mapa mostra onde ele deve ficar.`;
const SEM_TAMANHO = 'O Mapas no painel instalado ainda não tem o teste de tamanho: ele pôs o card em cima, do tamanho de antes. Atualize-o pela loja.';

class CartaoIphone {
    /* anota(msg): o registro do app. opcoes.socket, opcoes.respostaMs e
     * opcoes.segueMs: outro socket e outros tempos (os testes). */
    constructor(anota, opcoes) {
        this._anota = anota;
        this._socket = (opcoes && opcoes.socket) || SOCKET;
        this._respostaMs = (opcoes && opcoes.respostaMs) || RESPOSTA_MS;
        this._segueMs = (opcoes && opcoes.segueMs) || SEGUE_MS;
        this._con = null;
    }

    /* Pede o valor ('top', 'tall' ou 'off'), com a área segura area
     * ("LxA+X+Y", só com top) quando dada; fim(texto, aceito) recebe uma
     * vez, em uma frase, o que aconteceu, para a tela, e se o patchd fez o
     * que foi pedido. */
    pedir(valor, fim, area) {
        this.fechar();
        const c = net.connect(this._socket);
        this._con = c;
        let buf = '', respondeu = false, ultimo = '';
        const diz = (texto, aceito) => {
            if (fim) {
                fim(texto, !!aceito);
                fim = null;
            }
        };
        const semResposta = setTimeout(() => {
            if (!respondeu) {
                this._anota(`card do iPhone: o patchd não respondeu ao pedido ${valor}`);
                diz('O Mapas no painel não respondeu: ele ainda não tem o teste. Atualize-o pela loja.');
                this.fechar();
            }
        }, this._respostaMs);
        const segue = setTimeout(() => this.fechar(), this._segueMs);
        c.setEncoding('utf8');
        c.on('connect', () => {
            this._anota(`card do iPhone: pedido ${valor}${area ? `, área segura ${area}` : ''}`);
            c.write(JSON.stringify(area ? { cmd: 'phone-card', value: valor, safe: area } : { cmd: 'phone-card', value: valor }) + '\n');
        });
        c.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                let m = null;
                try {
                    m = JSON.parse(buf.slice(0, i));
                } catch (e) {
                    /* uma linha que não é JSON */
                }
                buf = buf.slice(i + 1);
                if (!m) {
                    continue;
                }
                if (m.ev === 'phone-card-reply' || (m.ev === 'refused' && m.cmd === 'phone-card')) {
                    respondeu = true;
                    this._anota(`card do iPhone: resposta ${JSON.stringify(m)}`);
                    if (!m.ok) {
                        diz(`O Mapas no painel recusou: ${m.reason}`);
                    } else if (area && m.safe !== area) {
                        diz(SEM_TAMANHO);
                    } else {
                        diz(area ? aceitoArea(area) : ACEITO[valor], true);
                    }
                } else if (m.ev === 'status' && respondeu) {
                    const t = `estado ${m.state}, URL ${m.mapurl}, teste ${m.phoneCard}${m.phoneCardSafe ? ` ${m.phoneCardSafe}` : ''}, área segura ${m.safe}` +
                        `${m.carplay ? `, carplay ${m.carplay}` : ''}${m.pending ? `, pendente ${m.pending}` : ''}${m.reason ? `, ${m.reason}` : ''}`;
                    if (t !== ultimo) {
                        ultimo = t;
                        this._anota(`card do iPhone: ${t}`);
                    }
                } else if (m.ev === 'log' && respondeu) {
                    this._anota(`card do iPhone: patchd: ${m.line}`);
                }
            }
        });
        c.on('error', (err) => {
            this._anota(`card do iPhone: ${err.message}`);
            diz(`Não achei o Mapas no painel (${err.code || err.message}).`);
        });
        c.on('close', () => {
            clearTimeout(semResposta);
            clearTimeout(segue);
            if (this._con === c) {
                this._con = null;
            }
        });
    }

    /* O teste das áreas (waze-on-cluster com {"cmd":"view-area"}): pede a
     * área indice, que o CarPlay troca sem reconectar; fim(texto, aceito)
     * como em pedir. */
    pedirArea(indice, fim, endereco) {
        this.fechar();
        /* o do endereço vai com a última área aceita (0 antes de qualquer uma) */
        const comEndereco = endereco !== undefined;
        if (indice === undefined) {
            indice = this._indice || 0;
        }
        const c = net.connect(this._socket);
        this._con = c;
        let buf = '', respondeu = false;
        const diz = (texto, aceito) => {
            if (fim) {
                fim(texto, !!aceito);
                fim = null;
            }
        };
        const semResposta = setTimeout(() => {
            if (!respondeu) {
                this._anota(`áreas: o patchd não respondeu ao pedido da área ${indice}`);
                diz('O Mapas no painel não respondeu: ele ainda não tem o teste das áreas. Atualize-o pela loja.');
                this.fechar();
            }
        }, this._respostaMs);
        c.setEncoding('utf8');
        c.on('connect', () => {
            this._anota(`áreas: pedido da área ${indice}`);
            if (comEndereco) {
                this._anota(`áreas: endereço ${endereco}`);
            }
            c.write(JSON.stringify(comEndereco ? { cmd: 'view-area', value: indice, url: endereco } : { cmd: 'view-area', value: indice }) + '\n');
        });
        c.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                let m = null;
                try {
                    m = JSON.parse(buf.slice(0, i));
                } catch (e) {
                    /* uma linha que não é JSON */
                }
                buf = buf.slice(i + 1);
                if (m && (m.ev === 'view-area-reply' || (m.ev === 'refused' && m.cmd === 'view-area'))) {
                    respondeu = true;
                    this._anota(`áreas: resposta ${JSON.stringify(m)}`);
                    if (m.ok && !comEndereco) {
                        this._indice = indice;
                    }
                    if (m.ok && comEndereco && m.url !== endereco) {
                        /* um patchd de antes do teste do endereço aceita a área e ignora o endereço */
                        diz(SEM_ENDERECO, false);
                    } else {
                        diz(m.ok ? (comEndereco ? aceitoEndereco(endereco, indice) : aceitoIndice(indice)) : `O Mapas no painel recusou: ${m.reason}`, m.ok);
                    }
                    this.fechar();
                    return;
                }
            }
        });
        c.on('error', (err) => {
            this._anota(`áreas: ${err.message}`);
            diz(`Não achei o Mapas no painel (${err.code || err.message}).`);
        });
        c.on('close', () => {
            clearTimeout(semResposta);
            if (this._con === c) {
                this._con = null;
            }
        });
    }

    fechar() {
        if (this._con) {
            this._con.destroy();
            this._con = null;
        }
    }
}

module.exports = { CartaoIphone, ACEITO, aceitoArea, aceitoIndice, aceitoEndereco, SEM_ENDERECO, SEM_TAMANHO, SOCKET };
