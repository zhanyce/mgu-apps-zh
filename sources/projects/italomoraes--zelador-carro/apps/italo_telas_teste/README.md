# Teste de telas

Um app à parte, só para experimentar, sem mexer no Mapas no painel
([idrive-apps](https://github.com/robertnisipeanu/idrive-apps)). A ideia é
dar ao menu do Mapas no painel as explicações que alguns menus da BMW
mostram: uma lista estreita à esquerda e, à direita, o texto e o desenho do
item que o seletor destaca.

A interface da central conhece telas com essa prévia e peças próprias para
ela. Não sabemos se um app de fora pode usá-las, nem em que grupo da tela as
peças vão; cada variante tenta uma combinação.

**0.0.1 (26/11):** as telas abriram e o foco nos itens chega ao app.
`LT_State_Regular_ContentHidden` é a lista estreita das configurações da BMW,
com a direita vazia; `LT_State_Wide_1List_Static_Preview` é a lista larga com
uma faixa vazia à direita; `LT_State_Regular_ContentHidden_PreviewLeft` põe a
lista à direita. Um label comum nos grupos `ContentPreview` e `Content` não
apareceu, e os desenhos falharam por não estarem registrados na interface.

**0.0.2 (26/11):** as peças de prévia da interface em vários grupos. Só o
grupo `PreviewMap`, na `LT_State_Regular_ContentHidden`, desenhou à direita:
o desenho do item no alto e uma linha de texto embaixo, cortada. Os outros
grupos deixaram a direita vazia.

**0.0.4:** em vez de adivinhar, o caminho que os apps da própria BMW usam
(o `x_call`, que vem instalado na central). A tela aponta, pela propriedade
`Preview` (id 4), um componente do tipo `preview` com uma peça
`LT_PreviewTable_*` no grupo `ContentPreview`. O app escreve a explicação na
célula `Description` e o desenho na `Illustration`.

| Variante | Tela | Peça |
|---|---|---|
| 1 | `Regular_ContentHidden` | `LT_PreviewTable_Left_1Graphic_1Text_Bottom` (a do `x_call`) |
| 2 | `Regular_ContentHidden` | `LT_PreviewTable_Left_1Graphic_1Text_Top` |
| 3 | `Regular_ContentHidden` | `LT_PreviewTable_1Graphic_1TextBottom` |
| 4 | `Regular_ContentHidden` | `LT_PreviewTable_1Graphic_1Text2Row` |
| 5 | `Regular_ContentHidden` | `LT_PreviewTable_1Graphic_1Text3Row` |
| 6 | `Regular_ContentHidden` | `LT_PreviewTable_1Text` |
| 7 | `Wide_1List_Static_Preview` | `LT_PreviewTable_Left_1Graphic_1Text_Bottom` |
| 8 | `CallScreen` (a tela do `x_call`) | `LT_PreviewTable_Left_1Graphic_1Text_Bottom` |

A 0.0.3 (labels no `PreviewMap`) foi substituída antes de ir ao carro.

**0.0.4 (26/11):** funciona nas 8 variantes, com a troca animada. As peças
`1Graphic_*` põem o desenho de fundo na área inteira da prévia e o texto por
cima (como nas configurações da BMW); as `Left_*` reservam um lugar pequeno
para o desenho e cortam o texto na 3ª linha.

**0.0.5:** desenhos no tamanho da área. Pelas definições da interface, a
prévia dessa tela tem 957×639 em unidades de 1920×720, e as telas menores
(1600×600, 1440×540, 1280×480) reduzem tudo por igual; um desenho nesse
tamanho deve servir a todas. `tools/desenhos.swift` desenha cada imagem
nesse tamanho, com a faixa do texto livre, e uma régua.

| Variante | Peça | Desenho | Dica |
|---|---|---|---|
| 1 | `1Graphic_1TextBottom` | 957×639, texto embaixo | completa |
| 2 | `1Graphic_1Text2Row` | 957×639, texto em cima | completa |
| 3 | `1Graphic_1Text3Row` | 957×639, texto em cima | completa |
| 4 | `Left_1Graphic_1Text_Bottom` | pequeno (300×220) | curta |
| 5 | `1Graphic_1TextBottom` | régua | completa |
| 6 | `Left_1Graphic_1Text_Bottom` | régua | curta |

**0.0.5 (26/11):** a variante 1 (`1Graphic_1TextBottom` com o desenho de
957×639) fica como nas configurações da BMW, e a régua confirmou a área. O
texto tem no máximo 3 linhas, de 791 de largura com letra 42: o que sobra
vai para a 3ª linha e é cortado no meio da letra.

**0.0.6:** as dicas encurtadas para caber em 3 linhas, e peças que podem
mostrar mais texto:

| Variante | Peça | Desenho | Texto |
|---|---|---|---|
| 1 | `1Graphic_1TextBottom` | 957×639, texto embaixo | dica (3 linhas) |
| 2 | `1Text` | sem desenho | longa |
| 3 | `Speller_6Row_1TextDyn` | sem desenho | longa |
| 4 | `1Graphic_2Text2Row` (título em `Text1`, texto em `Text2`) | régua | dica |
| 5 | `1Graphic_2Text2Row` | 957×639, texto embaixo | longa |
| 6 | `1Graphic_1TextTop_1TextBottom` (`Title_Text`, `Description_Text`) | régua | longa |

**O tamanho dos textos:** `tools/cabe.js` quebra o texto como a central,
com a fonte da própria interface (o `BMWTALG.ttf` de
`/mnt/dataro/data/hmi/common/font` na central, que não vem neste
repositório), e as linhas batem com as fotos. Com `BMW_FONT` apontando para
ela, `tools/teste.js` confere que cada dica cabe em 3 linhas.

**0.0.6 (26/11):** a `1Text` mostra a explicação longa inteira (8 linhas, a
área comporta ~10); as peças com título só mostram 1 ou 2 linhas.

**0.0.7:** o menu como os da BMW (Attention Assist, modo manobrista), sem
texto no topo da lista. "Mostrar em" é uma lista de opções
(`dropDownMenu`, como no Mapas no painel) com a explicação longa à direita,
só texto (`1Text`); os outros itens são caixas de marcar e um botão, com
desenho e 3 linhas (`1Graphic_1TextBottom`). A prévia troca de peça entre
os itens:

| Variante | Lista de opções | Como a prévia troca de peça |
|---|---|---|
| 1 | `LT_DropDownMenu_2Row` (nome e valor embaixo) | a tela aponta a outra peça (propriedade `Preview`) |
| 2 | `LT_DropDownMenu_2Row` | as duas peças no grupo, uma escondida (`Visible`) |
| 3 | `LT_DropDownMenu_2Row` | uma peça só (desenho e 3 linhas para todos) |
| 4 | `LT_DropDownMenu_1Row_2Col3070` (a de hoje no Mapas no painel) | propriedade `Preview` |

**0.0.7 (26/11):** o `dropDownMenu` (2Row e 1Row) abre as opções numa janela
por cima, como no Mapas no painel hoje. Trocar a peça da prévia pela
propriedade `Preview` funciona, mas a direita fica vazia por ~0,6 s;
`Visible` numa peça de prévia é recusado (`INVALID_PROPERTYID`).

**0.0.8:** a lista de opções que abre no lugar, com bolinhas, como no
Attention Assist: o tipo `valueList` com a peça `LT_ValueList_Regular`
(células `HeaderText`, `SelectedItem` e `ItemText`, as que a interface
aceita para ele).

| Variante | Prévia |
|---|---|
| 1 | desenho e 3 linhas para todos os itens (`1Graphic_1TextBottom`) |
| 2 | só texto, a explicação longa, para todos (`1Text`) |
| 3 | troca de peça como na 0.0.7, mas com a peça nova preenchida antes da troca |

**0.0.8 (26/11):** o `valueList` abre as opções no lugar, com bolinhas,
mas fechado não mostra a opção escolhida embaixo do nome. Trocar o tipo da
prévia deixa a direita vazia mesmo com a peça nova preenchida antes.

**0.0.9:** um tipo de prévia por menu e o valor embaixo do nome:

| Variante | Valor embaixo do nome | Prévia |
|---|---|---|
| 1 | as opções levam `ItemSelectionText` | só texto (longa) |
| 2 | o app escreve `SelectedItem` ao abrir e a cada escolha | só texto (longa) |
| 3 | os dois | desenho e 3 linhas |

O app anota os eventos crus da lista, para ver se o foco nas opções chega.

**0.0.9 (27/11):** o valor escolhido aparece embaixo do nome quando as
opções levam `ItemSelectionText`; escrever `SelectedItem` pelo app não
basta. A lista aberta manda o foco com o número da opção
(`parameterMap[2]`, e 4294967295 quando o foco está no nome).

**0.1.0:** cada opção do "Mostrar em" tem a sua explicação e o seu
desenho, com um tipo de prévia só no menu:

| Variante | Prévia |
|---|---|
| 1 | desenho e 3 linhas em tudo, opções incluídas |
| 2 | só texto em tudo; a explicação longa nos itens e a curta nas opções |

**0.1.0 (27/11):** ficou como queríamos: desenho e 3 linhas em tudo, uma
explicação e um desenho por opção.

**0.1.1:** a animação das configurações da BMW. Nos vídeos, o desenho novo
entra em ~0,8 s: o traço fino se desenha aos pedaços, engrossa e acende,
com um brilho vermelho atrás e uma grade de pontos. A peça de prévia só
recebe imagens paradas, então `tools/desenhos.swift` desenha 8 quadros
(`<nome>-anim0` a `7`) e o app troca o desenho quadro a quadro:

| Variante | Desenho |
|---|---|
| 1 | parado (o último quadro, com o brilho) |
| 2 | 8 quadros, um a cada 80 ms |
| 3 | 4 quadros, um a cada 160 ms |

A 0.1.1 não instalou: com os desenhos de todos os formatos, o pacote passou
do limite de disco que o próprio app declara (`maxDiskUsage` no
`package.json`, que estava em 5 MB), e a central recusou com
`E_APP_MANAGER_MAX_DISK_USAGE_EXCEEDED`. A **0.1.2** leva só os quadros da
animação (5,4 MB) e declara 16 MB; o Mapas no painel e a loja declaram 25 MB.

**0.1.2 (27/11):** instalou, mas trocar os quadros pisca: a peça esmaece
cada imagem nova a partir do vazio, e a animação parece um defeito. Os
desenhos parados com o brilho (o último quadro) ficaram como queríamos.

**0.1.3, o formato escolhido:** uma variante só. A lista no estilo dos
menus da BMW (`valueList` com `ItemSelectionText`, o valor escolhido embaixo
do nome), desenho e 3 linhas na prévia de todos os itens, uma explicação e
um desenho por opção do "Mostrar em", e os desenhos parados com o brilho
(`<nome>-previa.png`, 957×639, 1 MB ao todo).

Os itens são os do Mapas no painel, com dicas de exemplo. Apertar um item
não faz nada: o app só mostra.

**0.2.0: a grade de medição no painel de instrumentos.** Para saber que
parte do quadro o painel mostra e quanto mede cada pixel, antes de mexer no
tamanho que o patch do CarPlay anuncia ao celular (1088×480 px, 138×61 mm,
área segura 504×368 em 286,72). Três botões no alto da entrada:

| Botão | O que desenha |
|---|---|
| Grade no mapa do painel (1088x480) | o alvo `map` do cluster-render, o mesmo quadro do vídeo do CarPlay no painel, por cima do mapa; marca a área segura (azul-claro) e os dois lugares do nosso card de manobra (rosa) |
| Grade no painel inteiro (1920x720) | o alvo `panel`, o painel inteiro, por cima dos mostradores |
| Apagar a grade | tira a grade |

A grade tem linhas a cada 10 pixels, mais fortes a cada 50 e amarelas, com
números, a cada 100; a beirada da imagem é vermelha e o centro tem uma cruz
verde. O fundo é escuro e meio transparente. A grade some sozinha em 5
minutos e quando o app fecha.

Ela é desenhada pelo `cluster-render`, que o Mapas no painel instala, pelo
cliente dele para apps (`src/cluster_render_client.js`, MPL-2.0, copiado
sem mudança do idrive-apps). Uma grade nova tira a anterior.
`tools/grade_png.js <pasta>` salva as duas como PNG, para ver no computador.

## Como testar a grade

1. Carro **parado**, ignição ligada e **portas fechadas**: com uma porta
   aberta, o painel tira o mapa da tela.
2. Instale ou atualize **Teste de telas** pela loja (fonte
   `italomoraes/zelador-carro`) e abra o app.
3. Toque em **Grade no mapa do painel** e fotografe o painel de frente, com o
   painel inteiro na foto. Se der, com o CarPlay mostrando o mapa por baixo.
4. Meça com uma régua ou trena, no vidro do painel, a distância entre duas
   linhas amarelas afastadas, por exemplo a do 300 e a do 800 (500 pixels),
   e anote em milímetros.
5. Toque em **Grade no painel inteiro** e fotografe de novo.
6. **Apagar a grade**.

**0.3.0: o teste do card do iPhone no painel.** O iPhone desenha no mapa do
painel um card de manobra próprio, para qualquer app de navegação, Waze
incluído, quando acha lugar para ele no tamanho de tela que o patch do
CarPlay anuncia; com 1088×480 px em 138×61 mm e a área segura de 504×368,
não acha. Três botões pedem ao Mapas no painel (o comando `phone-card` do
patchd, da waze-on-cluster 0.14.15 em diante) um teste:

| Botão | O que o patch passa a anunciar ao iPhone |
|---|---|
| Card do iPhone: teste A (em cima) | a URL do painel com `maneuverLayout=topaligned`: o card no alto da área segura, mesmo sem lugar pela regra dele |
| Card do iPhone: teste C (área alta) | a área segura com a altura inteira do mapa (504×480 em 286,0), onde a regra dele acha lugar |
| Card do iPhone: desligar o teste | o patch de antes |

A cada pedido o CarPlay reconecta (onde o Mapas no painel pode reiniciá-lo;
senão, na próxima partida da central). O texto da entrada diz se o pedido
foi aceito, e o registro anota o que o patchd respondeu. Durante o teste C,
o Mapas no painel mostra "Atualização necessária" (outra área segura); não
precisa apertar nada. Com o nosso card de manobra ligado, os dois aparecem.

**0.4.0: o tamanho do card do iPhone.** No teste A (28/11), o card do
iPhone apareceu com o Waze e com o Google, mas grande: 504×151 px, ~76×23
mm, com a seta, a distância e a rua só na metade esquerda. Pelo código do
iOS 27.2.1 (`CPSInstrumentClusterCardViewController`), em cima o iPhone faz o
card **da largura da área segura** (até 300 pontos, ~600 px) e com **41 % da
altura dela**; a seta e as letras não mudam de tamanho. O card de lado
(`leftaligned`/`rightaligned`) não é menor: ~330 px de largura e a altura
da área menos ~84 px (284 px na de hoje). Três botões pedem o card em cima com uma área
segura menor (o `safe` do `phone-card`, da waze-on-cluster 0.14.17 em
diante), centrada onde a de hoje está e a partir do mesmo y 72:

| Botão | Área segura | Card previsto |
|---|---|---|
| Card do iPhone: estreito (400 px) | 400×368 em 338,72 | 400×151 px, ~60×23 mm |
| Card do iPhone: mais estreito (336 px) | 336×368 em 370,72 | 336×151 px, ~50×23 mm |
| Card do iPhone: estreito e baixo (400x320) | 400×320 em 338,72 | 400×131 px, ~60×20 mm; a chegada sobe 48 px |

Depois de um deles, a **grade do mapa** marca a área pedida (laranja) e o
card previsto (verde), para comparar com a foto. Um Mapas no painel de
antes aceita o pedido sem a área: o texto da entrada avisa que o card ficou
do tamanho de antes. Como no teste C, o Mapas no painel mostra "Atualização
necessária" durante o teste.

**0.5.0: o card do iPhone no topo.** No teste de tamanho (29/11), o
estreito (400×368) mostrou a seta, a distância e a rua; o estreito e baixo
(400×320) virou um card de uma linha só, com a seta e a distância; o mais
estreito (336×368) cortou a rua. O Mapas no painel 0.14.18 ganhou a escolha
"Do celular, compacto" com a área do estreito e baixo, e os três botões de
tamanho saíram. Para subir o card: em cima, o iPhone põe o card no alto da
moldura e a chegada no pé dela; a moldura vai do alto ao pé da área segura,
4 pontos (8 px) para dentro onde a área encosta no alto ou no pé da tela
(iOS 27.2.1, `_setupConstraintsForPlatterView`). A área de hoje começa em y
72. Quatro botões pedem uma área que começa em y 0, centrada onde a de hoje
está; os três primeiros mantêm a altura da moldura já testada, então o card
sai do mesmo tamanho, só mais alto:

| Botão | Área segura | Card previsto | Chegada |
|---|---|---|---|
| Card do iPhone: no topo (504) | 504×376 em 286,0 | 504×151 px em y 8 | sobe 64 px (pé em y 376) |
| Card do iPhone: no topo, estreito (400) | 400×376 em 338,0 | 400×151 px em y 8 | sobe 64 px (pé em y 376) |
| Card do iPhone: no topo, compacto (uma linha) | 400×328 em 338,0 | 400×131 px em y 8, uma linha | sobe 64 px (pé em y 328) |
| Card do iPhone: no topo, chegada no lugar | 504×440 em 286,0 | 504×177 px em y 8 (mais alto) | no lugar (pé em y 440) |

O ponto do carro no mapa também acompanha o pé da área: com a de 400×320,
ele subiu. A grade do mapa marca a área pedida e o card previsto, como na
0.4.0.

**0.6.0: as áreas do painel, sem reconectar.** Hoje cada troca do card
refaz o patch e reconecta o CarPlay. O CarPlay da Apple prevê mais de uma
*view area* por tela e a troca entre elas com a sessão no ar; a Cinemo, que
a BMW usa, tem a chamada (`UpdateViewArea`), mas o CarPlay da BMW anuncia uma
área só no painel e nunca troca. Com o Mapas no painel da versão de teste,
**Áreas do painel: ligar o teste** pede o card do iPhone em cima e um painel
com três áreas, todas do tamanho do mapa, cada uma com a sua área segura; o
CarPlay reconecta essa vez. Depois, cada botão de área pede ao CarPlay que
troque, sem reconectar:

| Botão | Área | Área segura | Card previsto |
|---|---|---|---|
| Áreas do painel: Do celular | 0 | 504×440 em 286,0 | 504×177 px em y 8 |
| Áreas do painel: compacto | 1 | 400×328 em 338,0 | 400×131 px em y 8, uma linha |
| Áreas do painel: a padrão | 2 | 504×368 em 286,72 | o card no meio do mapa |

O que não se sabe: se o iPhone aceita trocar de área no painel (o recurso
nasceu para a tela central). Se o card mudar de tamanho sem o CarPlay
reconectar, aceita.

**0.7.0: o endereço, sem reconectar.** Cada opção do card no Mapas no
painel pede ao iPhone um endereço diferente para o painel (com a hora de
chegada, só o mapa, ou o card do iPhone em cima), e trocar de endereço hoje
reconecta o CarPlay. Com o teste das áreas ligado, os três botões
**Endereço** pedem ao CarPlay que mande ao iPhone o endereço de novo
(`ShowUI` da Cinemo, como o CarPlay faz ao abrir o painel), com a última
área pedida, sem reconectar. **Endereço: card do iPhone, reenviar** manda o
mesmo endereço do teste: serve para ver se os cards do Waze, que somem
depois de trocar de área, voltam sem fechar o Waze.

## Como testar o endereço (0.7.0)

1. Atualize o **Mapas no painel** (a versão com o teste do endereço) e o
   **Teste de telas** pela loja.
2. Carro parado, CarPlay conectado, uma rota no **Waze** (e, se der, no
   Google Maps ou no Apple Maps, que desenham a hora de chegada).
3. **Áreas do painel: ligar o teste** (o CarPlay reconecta uma vez, se o
   teste ainda não estava ligado).
4. **Endereço: só o mapa**: o card do iPhone deve sumir em alguns segundos,
   sem reconectar. Fotografe.
5. **Endereço: com a hora de chegada**, depois **card do iPhone,
   reenviar**: fotografe cada um.
6. Troque de área (**compacto**) e, se os cards do Waze sumirem, toque em
   **card do iPhone, reenviar**: anote se eles voltam.
7. **Card do iPhone: desligar o teste** no fim (o CarPlay reconecta).

## Como testar as áreas do painel (0.6.0)

1. Atualize o **Mapas no painel** (a versão com o teste das áreas) e o
   **Teste de telas** pela loja.
2. Carro parado, CarPlay conectado, uma rota no **Waze**.
3. Toque em **Áreas do painel: ligar o teste** e espere o CarPlay reconectar.
   O card do iPhone deve estar em cima, grande.
4. Toque em **compacto**: se o card virar uma linha em alguns segundos, sem
   o CarPlay reconectar, a troca funciona. Fotografe.
5. **a padrão**, depois **Do celular**: fotografe cada uma.
6. **Card do iPhone: desligar o teste** no fim (o CarPlay reconecta).

## Como testar o card do iPhone

1. Atualize o **Mapas no painel** (a versão com o teste) e o **Teste de
   telas** pela loja.
2. Carro parado, CarPlay conectado, uma rota no **Waze** e outra no
   **Google Maps**.
3. Toque em **Card do iPhone: teste A**, espere o CarPlay reconectar e
   fotografe o painel com cada app. Se der, com a grade do mapa por cima.
4. O mesmo com o **teste C**.
5. **Desligar o teste** no fim.

O topo (0.5.0, com a waze-on-cluster 0.14.17 ou mais nova): toque em **no
topo (504)**, espere o CarPlay reconectar, ponha a **grade no mapa**,
fotografe; apague a grade e fotografe o card sozinho, com uma rua de nome
comprido se der. O mesmo com os outros três botões "no topo". **Desligar o
teste** no fim; escolher a Posição do card no Mapas no painel também o
desliga.

## Como testar as telas de dicas

1. Com o carro **parado**, instale **Teste de telas** pela loja (fonte
   `italomoraes/zelador-carro`).
2. Abra o app e entre em cada variante. Gire o seletor sobre os itens e veja
   se a direita mostra a explicação e o desenho, e se troca com animação.
3. Fotografe ou filme cada variante.
4. Remova o app pela loja.

O que o app anota (início, telas abertas, focos, erros) fica em
`/dev/shm/italo_telas_teste/registro.txt`, na RAM da central, até ela
desligar.

## Arquivos

- `src/variantes.js`: os itens, as dicas e as variantes.
- `src/telas_teste.js`: o app.
- `src/grade.js`: a grade de medição e o pedido dela ao cluster-render.
- `src/cartao_iphone.js`: o teste do card do iPhone, pedido ao patchd.
- `src/cluster_render_client.js`: o cliente do cluster-render para apps
  (MPL-2.0, `LICENSES/MPL-2.0.txt`).
- `tools/gerar.js`: escreve o uiDescription, os textos e o `application.json`
  a partir de `src/variantes.js` (`node tools/gerar.js`).
- `tools/desenhos.swift`: as imagens de `package/imagens` (`swift tools/desenhos.swift package/imagens`).
- `tools/cabe.js`: em quantas linhas um texto quebra na prévia (`BMW_FONT=... node tools/cabe.js "texto"`).
- `tools/grade_png.js`: as grades em PNG, para ver no computador, também com
  uma área pedida (`node tools/grade_png.js <pasta> 400x368+338+72`).
- `tools/teste.js`: testa o app no computador, com um oap-sdk de mentira
  (`node tools/teste.js`).

O ciclo de vida do app segue o do Mapas no painel e o da loja, de Robert
Nisipeanu; por isso esta pasta é GPL-3.0-or-later (`LICENSE`). O resto do
repositório é MIT.
