# Design system — Social Scheduler dashboard

O frontend (`web/`) é um app Vite + React + TypeScript + Tailwind v4 + shadcn/ui (preset **Nova**:
Radix primitives, ícones Lucide, fonte Geist) com animações via **motion** (motion.dev). Build sai
em `../dist`, servido pelos static assets do Cloudflare Worker. Este documento é a referência de
design — leia antes de criar telas ou componentes novos, pra manter tudo coerente.

## Princípios

1. **A pré-visualização é o herói.** O usuário decide o que postar olhando como fica, não lendo
   campos. Todo fluxo de criação/edição mostra o `PostPreview` da plataforma alvo.
2. **Feedback imediato, validação em duas camadas.** Dicas no composer avisam antes do envio
   (limite de caracteres, mídia obrigatória, limite de carrossel); o servidor continua sendo a
   autoridade (`validate()` de cada adapter). Nunca confie só no cliente.
3. **Status legível num relance.** Cor por plataforma + badge de status + tratamento visual na
   própria peça (linha vermelha = falhou, borda tracejada = rascunho). Ver `STATUS_META`.
4. **Movimento com propósito.** Animações comunicam mudança de estado (troca de view, item novo na
   fila, reordenação do grid), nunca decoram à toa. Duração curta (120–200ms).
5. **Falar a língua do app que a pessoa já usa.** Quem chega ao ATENTA já sabe usar o Instagram, e
   é isso que ensina a usar o ATENTA sem tutorial. Quando uma funcionalidade tem par no app, ela
   leva o **mesmo nome, o mesmo ícone, a mesma ordem e o mesmo gesto** — o Story que abre a galeria
   no toque, o visor com toque nas laterais e segurar pra pausar, o anel na foto do perfil, o
   **Layout** com os modelos na ordem da paleta do app. Diverge só onde a API obriga ou onde o app
   não tem como servir de régua (o anel diz o status, não "visto"), e o código diz por quê. Antes
   de batizar uma ferramenta, confira se o nome já não é OUTRA coisa no app: "Colagem" foi
   descartado porque, no Instagram, Colagem é a ferramenta animada, não a grade.

## Psicologia aplicada (referência: [growth.design/psychology](https://growth.design/psychology))

Estes não são enfeite — são o critério pra decidir se uma tela está pronta. **Toda lista, grade ou
bloco de números novo passa por eles antes de fechar.**

| Princípio | O que exige | Onde já vale |
| --- | --- | --- |
| **Lei de Miller** (7±2) | Nunca despejar mais que ~6 itens de uma vez. O resto fica atrás de "ver mais". | `Comentaristas` (1 + 5 + resto), `Summary.proximos` (teto de 5) |
| **Efeito Von Restorff** | Se um item é *estatisticamente* diferente, ele tem que **parecer** diferente. Lista onde tudo tem o mesmo peso visual não comunica nada. | 1º comentarista em destaque; pendência `grave` em vermelho |
| **Posição serial** | O que importa vai no começo. O meio de uma lista longa é onde a informação morre. | Pendências ordenadas da mais urgente; ranking explícito |
| **Lei de Hick** | Menos opções visíveis = decisão mais rápida. Cauda longa fica colapsada. | "Ver mais N pessoas"; filtros dentro do `FilterMenu`, não soltos na barra |
| **Chunking + proximidade** | Agrupar por algo que **signifique** — e o agrupamento tem que sobreviver aos dados reais, não só ao caso imaginado. | Ideias por pilar; lista da Agenda por dia |
| **Ancoragem** | Um número solto não tem escala. "20 pessoas" numa lista truncada mente; "102 pessoas comentaram" ancora. | Total em `Comentaristas`; "somando N publicações" no Painel |
| **Carga cognitiva** | Data absoluta obriga conta de cabeça. Tempo relativo já entrega a conclusão. | `fmtQuando` (futuro), `fmtHaQuantoTempo` (passado) |

**A regra que mais pega na prática**: agrupamento que parece óbvio no papel pode colapsar nos dados
reais. "Comentou nos últimos 30 dias" parecia o corte natural pra `Comentaristas` — mas o comentário
mais recente da conta real era de nove meses atrás, e *todo mundo* cairia num balde só. Antes de
escolher um agrupamento, **consulte a distribuição real no banco**.

## Tokens

Cores, raios e tipografia vêm do tema em `src/index.css` (variáveis CSS em `oklch`). A paleta é a da
marca **ATENTA!**: fundo branco, **texto preto**, a "tinta" brutalista (bordas e sombras deslocadas)
em **roxo #52277F** (`--brand`) e o destaque/ação em **amarelo #FCEC0E** (`--primary`, com texto
preto por cima, alto contraste — é o combo do próprio logo). O amarelo vivo fica **contido nos
realces** (botão, estado ativo, "hoje"); como fundo de área grande cansaria, o fundo é branco. Use
sempre as classes utilitárias semânticas — nunca hex solto:

- Superfícies: `bg-background` (branco), `bg-card`, `bg-muted`/`bg-secondary` (blocos cinza levemente arroxeados)
- Texto: `text-foreground` (**preto**), `text-muted-foreground` (roxo dessaturado)
- Ação primária: `bg-primary` / `text-primary-foreground` (amarelo, texto preto); destrutiva: `variant="destructive"`
- **Tinta brutalista**: `border-brand` + `shadow-[Npx_Npx_0_0_var(--brand)]` (roxo). É o `--brand`, **não** o `--foreground` — separados de propósito, pra borda ser roxa e texto continuar preto.
- Borda leve (inputs/divisórias): `border` (usa `--border`, levemente arroxeada)
- Links/ênfase: `text-accent-foreground` (roxo legível — amarelo como texto não tem contraste)
- Raio base `--radius` (**1rem**) e derivados `rounded-md/lg/xl/2xl`
- Fonte: Geist (variável `--font-sans`), já aplicada no `body`
- Logo: `web/public/atenta-logoetipo.png` (sticker roxo com traço amarelo, pra fundo claro) no
  header, em toda largura, e na tela de entrar; `atenta-wordmark-onpurple.png` (traço branco) pra
  superfície colorida; `atenta-icon.svg` no favicon. **PNG, não SVG, no wordmark** — o SVG deformava o
  "A" e o "N" em alguns renderizadores; a ressalva é das LETRAS, o selo é só path e vale em SVG. Não use
  `atenta-icon-256.png`: o arquivo está cortado.
- Ícone de app (`apple-touch-icon.png` e `icons/`, usados pelo iPhone e pelo manifesto do PWA): o
  desenho do `atenta-icon.svg` sobre um **quadrado amarelo inteiro**, sem canto arredondado nem
  transparência — quem arredonda é o sistema, e qualquer margem transparente vira faixa preta ou
  branca na tela de início (era o defeito do ícone antigo). O desenho ocupa 76% da largura no
  `icon-*` e 61% no `maskable-*`, que é o que cabe no círculo de 80% que o Android pode recortar.

**Segunda exceção — cores dos pilares de conteúdo.** `TAG_COLORS` (`src/lib/tags.ts`) tem seis tons que não significam nada no sistema; só precisam ser distinguíveis entre si. O banco guarda a CHAVE ('roxo'), nunca o hex, então mudar a paleta é editar um arquivo.

**Exceção deliberada — cores de marca das plataformas.** `PLATFORM_COLORS` (em
`src/lib/platforms.ts`) tem os hex oficiais (YouTube #FF0000, LinkedIn #0A66C2, Instagram #E1306C,
Facebook #1877F2, Pinterest #E60023, TikTok #111827). Use só nos indicadores de plataforma (o
pontinho, a borda-esquerda de chips/tiles, o avatar do preview) — nunca como cor de UI geral.

## Componentes-chave (`src/components/`)

| Componente | Papel |
| --- | --- |
| `PostComposer` | Formulário de criação, aberto num **modal amplo em split** (form à esquerda, preview ao vivo à direita) pelo item **Post** do `MenuCriar`. Campos em **cascata**: só mostra Contas de destino no início; o resto (legenda, quando, mídia) aparece após escolher ≥1 conta, e os específicos são gated por rede (Título só YouTube, board só Pinterest). O **formato** (`FormatPicker`) vem logo depois das contas, antes da mídia. **Em Story só de Instagram a legenda vira "Nota pra você"** (com a etiqueta "não é publicada" e sem o `LegendaIA`): o Story não exibe legenda, e um campo de legenda com contador de 2.200 convidava a escrever algo que ninguém ia ler. Com outra rede junto o campo continua legenda, e uma dica avisa que ela não aparece no Story. Story também ganha **"Quem publica o Story"** em Ajustes por rede (o ATENTA, ou você no app): `Select` como o "Quem vê primeiro", e a dica de cada opção é uma ressalva (o que a API não faz / o que o ATENTA faz no lugar), não uma descrição. |
| `MediaCropDialog` | Recorte com arrastar: a imagem entra em "cover" no quadro, **centralizada** (abria encostada à esquerda, e numa foto deitada levada pra 9:16 o objeto ficava de fora), a pessoa arrasta/aproxima e escolhe entre 4:5, 1:1 e 1.91:1 (as proporções que a API da Meta publica). Devolve um `File` novo — o original não é enviado. Abre sozinho quando uma foto fora da faixa entra na fila com Instagram/Facebook selecionados, e manualmente pelo ✂ no tile. `presets` restringe as proporções (o `StoryComposer` passa só `9:16`, e com uma só a escolha some) e `titulo` troca o cabeçalho. |
| `MediaQueueGrid` | Grade de thumbnails da fila de mídia do composer — arrastar reordena (o mesmo `usePressDrag` do `GridPlanner`), hover revela recortar/trocar/remover. O **tile pontilhado no fim** é quem abre o seletor de arquivos (`onAdd`); o `<input type=file>` fica escondido, porque cru ele comia uma linha inteira do formulário. Trocar substitui só aquele slot (mesma posição), sem desmontar a ordem dos outros. |
| `FormatPicker` | Escolha do formato dentro da rede (Post/Reel/Story no Instagram, Vídeo/Short no YouTube). Vem **antes da mídia** no composer: é o formato que define o que a rede aceita e, no Instagram, o `media_type` do container. Os formatos ficam em `PLATFORM_FORMATS` (`lib/platforms.ts`) — não hard-code plataforma no componente. **A `hint` não descreve o formato.** Descrever ("um vídeo só", "carrossel até 10", "até 60s") era repetir o que a validação já cobra na hora certa e com o texto certo — "Anexe um arquivo", "Deixe um arquivo só — Reel não aceita carrossel", "Corte o vídeo para no máximo 1min" —, e aviso que aparece antes de haver problema é texto que se aprende a pular. Sobra só o que a validação NUNCA vai dizer, porque não é erro: uma **possibilidade** que a pessoa não descobriria (o Reel de teste: "dá pra testar o engajamento com quem não segue") ou uma **ressalva** sobre o que a escolha não faz (o Short, que o YouTube classifica sozinho). Post, Story e Vídeo ficam **sem dica nenhuma** — e sem a linha, não só sem o texto. **O Reel de teste NÃO entra aqui**: ele não muda o `media_type` (é o mesmo container de Reel com um `trial_params` a mais), e o critério pra ser formato é justamente esse. Ele mora em "Ajustes por rede", como um `Select` ("Quem vê primeiro") ao lado dos da mesma natureza — a privacidade do TikTok e o "Quem pode ver" do YouTube. |
| `AccountPicker` | Seletor de contas de destino do composer — chips (`ToggleGroup` multi-seleção do shadcn) em vez de lista de checkbox; conta inativa fica desabilitada com `Tooltip` explicando o motivo. |
| `PostPreview` | Card que imita o formato de cada rede — a proporção vem do **formato** escolhido, não do arquivo. Vídeo tem play (com som e controles); com capa escolhida, a capa é o que aparece parado e o play toca o vídeo por baixo. Reusado no composer e no dialog. **Story não usa o card**: um card de feed com legenda embaixo prometia uma peça que o Story não é, então o formato Story delega pro `StoryPreview`. |
| `CollageDialog` | O **Layout** do `StoryComposer`: 2, 3, 4 ou 6 fotos num Story só. **Copia o Layout da câmera de Story do app** (princípio 5): o nome (não "Colagem", que no app é a ferramenta animada), o ícone (`LayoutPanelLeft`, o mesmo desenho), os seis modelos **na ordem da paleta do app** (4, 2 empilhadas, 3 em linhas, 1 + 2, 6, 2 lado a lado) e desenhados como lá — contorno e linhas, o escolhido num círculo (amarelo aqui, branco lá) —, e o resultado: fotos encostadas de borda a borda, sem linha, moldura nem escolha de fundo — que é como o app grava (conferido num Story feito no app). No editor, uma linha-guia fina entre as caixas, como a da câmera, que não sai no arquivo. Diverge onde não há câmera: abre já com as fotos da fita, e no modelo que o número delas enche (o app abre sempre no de 4). **Só foto** — vídeo exigiria gerar um vídeo novo no navegador. A geometria (as caixas de cada modelo, encostadas no quadro 1080×1920, e a janela de recorte de cada foto) vive em `src/lib/colagem.ts`, com teste (`test/colagem.test.ts`), e **a mesma janela desenha a caixa no editor e monta o arquivo**: se as duas contas divergissem, a prévia prometeria uma peça e subiria outra. O ajuste de cada foto é guardado em fração (centro e zoom), não em pixels, pra sobreviver à troca de layout, à troca de caixa e ao editor ser menor que o arquivo. Gestos numa caixa: arrastar enquadra; dois dedos aproximam (o segundo dedo vale em qualquer lugar do quadro); segurar parado 320ms (mais que no `usePressDrag`, porque aqui mexer antes disso é enquadrar) pega a foto, e soltar noutra caixa troca as duas — o destino é o último lugar por onde o dedo passou, não o ponto do `pointerup`, que nem todo navegador informa. Teclado: setas enquadram, + e − aproximam, e as setas ao lado de "Foto N" trocam com a vizinha. O quadro é o maior 9:16 que cabe no espaço que sobra (no celular, a altura): todos os controles ficam à vista, sem rolar. O tamanho é medido com **ref de callback**, não `useEffect`: o Radix só põe o conteúdo do diálogo na página depois do primeiro render, e um efeito de montagem achava o quadro nulo — as caixas ficavam com tamanho zero. Toque fora não fecha (um toque perdido jogaria fora seis enquadramentos). As fotos que o modelo não usa continuam como Stories e o editor diz isso; num modelo menor durante a edição, as que saem voltam como Stories logo depois do Layout. O selo no pé da prévia ("Layout de N fotos") oferece **Editar** e **Separar** (desfaz, devolvendo cada foto ao lugar); o Enquadrar, num Layout, abre este editor. O código guarda o nome antigo (`colagem.ts`, `CollageDialog`). |
| `StoryPreview` | Visor 9:16 de Story, como o app toca: uma barra de progresso por arquivo, foto 7s (o Instagram não publica o número; as fontes vão de 5 a 7, a maioria diz 7) e vídeo pela própria duração, toque no terço esquerdo volta e no resto avança, segurar pausa (e o clique que vem depois de segurar é engolido, senão soltar avançava). As zonas de toque são `<button>` de verdade, pra chegar pelo teclado, e há um botão visível de pausar — avanço automático sem pausa fere o WCAG 2.2.2. Com `prefers-reduced-motion` começa parado. "Mostrar o que o Instagram cobre" risca as faixas do @ (250px de 1920 no topo) e da caixa de resposta (340px na base), com "aprox." no rótulo porque a Meta não publica a medida. Sem legenda nenhuma: o que a pessoa escreveu é nota privada (ver `PostComposer`). Dois controles de fora, pro `StoryComposer`: `zonas` (as faixas cobertas comandadas pela ferramenta dele — presente, o botão daqui some, pra não haver dois controles da mesma coisa) e `irPara` (vai a um quadro e PARA nele, com um `pedido` que muda a cada toque pra tocar de novo no mesmo quadro também valer). |
| `StoryComposer` | **"Story primeiro"**: tocar em Story (no `MenuCriar` ou na foto do perfil do Planejar) abre a **galeria no mesmo toque**, e o que se escolhe já aparece tocando em tela cheia, como no app. Antes eram oito toques pelo compositor de post, com a prévia duas telas abaixo do formulário no celular. Sempre montado (como o compositor): ouve `requestStory` e clica no `<input type=file multiple>` NA HORA — o navegador ignora em silêncio um seletor pedido fora do gesto, então **quem chama `requestStory` não pode ter `await` antes**. Cancelar a galeria não abre nada. Tela cheia em fundo preto: o `StoryPreview` no centro, a **fita** de miniaturas embaixo (tocar seleciona e para a prévia ali; segurar e arrastar reordena, com o `usePressDrag`; o X remove o selecionado; o tile pontilhado acrescenta da galeria) e quatro **ferramentas** — Enquadrar, Layout, Nota, Cobertas — sobre a prévia no celular e ao lado dela no computador. **Foto fora de 9:16 entra inteira, com um degradê das cores dela atrás**, como o app faz (`src/lib/storyImage.ts`): o que a API faz com ela não está documentado, então o quadro é montado aqui e a prévia mostra o que sobe. Um selo no pé da prévia diz "Foto inteira, com fundo" e oferece "Preencher a tela" (o recorte 9:16, que é o pinçar do app) — e de volta. PNG vira JPEG, o único formato de imagem que a API aceita. O resto do formulário é o que o Story tem: **Quando sai** (Agora, dois atalhos e Escolher…), **Quem publica** (dois cartões de rádio com as mesmas ressalvas do compositor) e a **Nota**; no computador num painel à direita, no celular numa folha que sobe com "Próximo". O botão diz o que vai acontecer ("Publicar 3 agora", "Agendar 3 Stories", "Agendar 3 lembretes"). Fechar com Story montado pergunta antes. Só Instagram: quem quer o mesmo arquivo noutra rede ao mesmo tempo usa o compositor de post, onde o formato Story continua. |
| `HomeView` | **Painel** — a segunda tela, e a primeira de quem não tem Instagram (ver `telaDeEntrada` em *Navegação*), nesta ordem: *Precisa de você* (pendências acionáveis, cada uma leva à Agenda já filtrada), *Sai a seguir* (próximos posts de todas as redes, com a capa em destaque) e *Como foi* (UM cartão com os quatro números, que leva aos Insights: juntos eles são uma resposta só). O topo do perfil chegou a ser desenhado aqui dentro e saiu: mostrava a grade sem deixar mexer nela, e a tela que deixa virou a de entrada. A conta de pendências fica em `@/lib/pendencias` (`construirPendencias`), reusada pelo `NotificationsBell` — ver abaixo. Enquanto faltar um primeiro passo, entra o `PrimeirosPassos` e saem os blocos que só teriam vazio pra mostrar: "Tudo em dia" pra quem não conectou nada seria mentira. **Bloco vazio ocupa uma linha** (`EmptyState size="linha"`), não uma ilustração grande: os dois vazios juntos enchiam a tela do celular e "Como foi" começava logo abaixo do corte, então quem tinha meses de números abria o Painel e via só dois desenhos. Sem pendência e sem fila, os dois viram uma linha só. Enquanto os números não chegam, o lugar deles pisca em cinza; "Nenhuma métrica coletada" só aparece depois da resposta. |
| `PrimeirosPassos` | Conta nova: três passos com progresso, e **um botão só**, no passo atual; os seguintes ficam apagados. O primeiro já nasce feito. Ao lado, sem rede conectada, o caminho de quem ainda não quer conectar (Planejar). A regra está em `lib/primeirosPassos.ts`, com teste. |
| `BarraInferior` | A navegação no celular e no tablet: os quatro destinos e o **Novo** no meio, redondo, na cor de ação e saindo pra fora da barra. "Novo" e não "Novo post", porque abre Post ou Story. Ver *Navegação*. |
| `MenuCriar` | O que dá pra criar: **Post** (o compositor) ou **Story** (a galeria, no mesmo toque). O Criar do cabeçalho e o Novo da barra são a mesma porta, com o mesmo menu. |
| `NotificationsBell` | Sino no cabeçalho (substitui a antiga faixa vermelha, sempre visível): abre um `Popover` com as mesmas pendências do Painel. Um ponto vermelho liga só quando há pendência **grave** (falha, conta caída, fila atrasada) — rascunho esperando é acervo normal, não alarme, e um ponto ligado o tempo todo por causa dele treina a ignorá-lo. **Exceção: `chama`**, o Story do "eu posto no app" com a hora chegando — não é falha, mas o sino é o único aviso que ele tem, e se não acendesse o ponto o aviso não existiria. Acende em **roxo** (`bg-brand`), não em vermelho, e no Painel o card é amarelo (`bg-primary`): diferente de tudo em volta sem dizer "deu errado". Balança (rotação via `motion`) quando a pendência grave aparece e a cada 12s enquanto o popover estiver fechado; para de balançar assim que abre. Fica sempre visível, inclusive no Painel — ele não disputa espaço com o bloco "Precisa de você" como a faixa vermelha disputava. |
| `ViewHeader` | Cabeçalho das telas de segundo nível (título, descrição, voltar, ações). Existe porque cada tela montava o seu e eles divergiram. Isola a armadilha do `CardHeader` ser **grid**: passar `flex-row` muda a direção sem mudar o `display`, e cada filho vira uma linha. **Voltar é só pra drill-down de verdade** (Conexões e Configurações, chegadas pelo menu da conta; o detalhe de uma rede dentro do Insights) — nunca nos quatro destinos de primeiro nível do cabeçalho (Painel, Agenda, Planejar, Insights), que não têm "de onde voltar". |
| `EmptyState` | O vazio de qualquer tela, em três tamanhos: `md` quando ele é a tela inteira (ilustração grande), `sm` dentro de uma coluna que não tem mais nada, e `linha` quando ele divide a tela com conteúdo de verdade. |
| `ListView` | Lista agrupada por dia, thumbnail real, badge de status, ações inline. Os rascunhos **sem data** vêm num grupo próprio, no topo: esperam uma decisão, e nenhum dia os mostraria. |
| `SchedulePicker` | "Quando publicar?": faixa de dias, horário e atalhos. **Abre na data que o post já tem**, e pra isso o miolo é um componente à parte, montado a cada abertura: com o estado no componente de fora, que fica montado, valia a data da primeira vez, e um post de 31/12 às 15:30 abria em hoje, sem hora. Data vencida abre em hoje com a mesma hora, e o aviso pede outra. `nota` é uma linha abaixo do título, pra quando a escolha tem uma consequência que não é óbvia (vale pra sequência toda; a data marcada já passou). |
| `PraFila` (`useMandarPraFila`) | "p/ fila", o mesmo na Lista e no `PostDialog`. Com data que ainda vai chegar, um clique; sem data ou com ela vencida, abre o `SchedulePicker` antes. O toast diz **quando** sai ("Na fila: sai amanhã 9:00"), que é o que a pessoa precisa conferir. |
| `ExcluirPostDialog` (`useExcluirPost`) | Confirmação de excluir um post, na Lista e no `PostDialog`. O texto diz o **alcance**, não "tem certeza?": o publicado continua na rede, o rascunho se perde (`src/lib/excluirPost.ts`, com teste). O botão repete ("Excluir do ATENTA") e o outro é "Voltar", porque Cancelar é outra ação do mesmo post. **Cancelar segue sem confirmação**: é reversível, e confirmar o reversível ensina a confirmar sem ler. |
| `WeekView` | Vista "Semana". A partir de `lg`, a grade horas × 7 dias, cada post na sua hora agendada; clique em slot vazio pré-preenche data/hora. Abaixo de `lg`, o `SemanaNoCelular`: a grade mostrava três dias por vez, quase sempre vazios, e o resto da semana ficava pro lado. |
| `SemanaNoCelular` | A semana em tela de toque: os sete dias em cima, com a foto (o mesmo `Dia` do Mês), e embaixo **a semana inteira, dia por dia**. É o que a separa do Mês, que lista só o dia escolhido: aqui o dia vazio aparece escrito ("Sexta, 1 · Nada marcado"), e é ele que diz onde falta post. Abre em hoje; tocar num dia rola a lista até ele e escurece o nome dele, que é o que mostra onde ele está quando a lista já chegou ao fim. O **+** de cada dia leva a data e é `ghost`: com o contorno e a sombra dos outros botões, sete deles brigavam com o Novo. A barra de cima é a do Mês, com as setas no mesmo lugar. |
| `DiaNoCelular` | As peças que o Mês e a Semana dividem no celular: `Dia` (a foto, a borda do estado, o número de posts), `LinhaDoPost` e `NomesDosDias`. |
| `CalendarView` | Vista "Mês". A partir de `lg`, a grade com um chip por post (cor = plataforma, tracejado = rascunho, ⚠ = falhou), arrastável entre dias; as semanas dividem a altura que sobra, e clicar num dia que ainda vem abre o editor com ele. Abaixo de `lg`, o `MesNoCelular`. As regras (o que o dia mostra, a hora sugerida, o dia que abre escolhido) ficam em `src/lib/calendario.ts`, com teste. |
| `MesNoCelular` | O mês em tela de toque: **o mês inteiro à vista**, a foto do post dentro do dia, e embaixo a lista do dia escolhido, que abre em hoje. É o calendário do iPhone com a foto no dia, que é como o Instagram mostra o arquivo de Stories (princípio 5) — daí o círculo no celular; no tablet vira quadrado, que mostra mais da foto. O chip do computador não cabia em 45px: cada dia era uma cápsula alta com as primeiras letras do nome da conta, e a última semana ficava fora da tela. A borda diz o estado, com o vocabulário do anel de Stories (roxo vai sair, tracejado é rascunho, vermelho falhou, sem borda já saiu); com vários no dia vale o mais urgente, a foto é a dele, e um número diz quantos. Amarelo é **hoje**; o dia escolhido leva um contorno. Sem foto (post de texto, arquivo apagado depois de 30 dias, post trazido do Instagram) fica o bloco de cor. O **Criar** do dia já leva a data, e não aparece em dia que passou. |
| `GridPlanner` | A tela **Planejar** — destino de primeiro nível, não uma aba da Agenda. **É onde o app abre pra quem tem Instagram.** Quando nada novo está planejado, o primeiro quadrado é o lugar da **próxima peça** (amarelo, tracejado): sem ele, um perfil sem agenda fica igual ao próprio Instagram e a tela não diz o que se faz aqui. Tocar abre um menu com **Criar Reel** e **Criar Post** (o compositor, já com a conta e o formato) e, separada e apagada, **Só ver uma foto na grade** (a galeria; a foto entra como ideia, e o **Agendar** dela continua dali). Já foi só a galeria, e quem tocava esperando criar recebia uma imagem parada na grade: o lugar que diz "próxima peça" tem que levar a uma peça. Sem Story no menu, porque ele não ocupa lugar no perfil. O "+" do fim da grade abre o mesmo menu (`MenuDaPeca`); sem conta, ele só põe a foto. Ele só aparece depois que a agenda e as ideias chegaram, senão apareceria e sumiria em toda visita. Enquanto o Instagram responde, os quadrados piscam em cinza. O feed ao vivo fica 5 minutos na memória da página (`lib/feedDoPerfil.ts`), senão cada ida e volta pela navegação seria outra rodada de consultas à Meta, e se atualiza sozinho quando o app volta do segundo plano. Com mais de um Instagram, abre no último escolhido (`lib/perfilEscolhido.ts`, guardado no aparelho). **No toque, a ideia na grade mostra só o Agendar**, sempre à vista: não existe hover, e os dois botões ficavam invisíveis mas respondendo, então um toque no pé da ideia podia removê-la. Remover, no celular, é segurando a peça (ver `PecaGrande`) ou na aba Ideias. **Imita a tela de perfil do app do Instagram**: barra com o @ (presa no topo, com o ícone de pôr foto na grade, Desfazer e o `?`), `InstagramProfileHeader`, abas e a grade 3:4 de ponta a ponta — a pergunta da tela é "como o meu PERFIL vai ficar", e a pessoa reconhece o próprio perfil pelo conjunto, não pelos quadradinhos. **No celular ocupa a tela inteira, sem moldura** (o `<main>` tira o recuo só nesta tela) e as ideias viram a aba **Ideias** ao lado da **Grade**, como Reels/Marcados no app; empilhadas embaixo da grade elas começavam depois de 24+ quadrados. Do `sm` ao `lg` o perfil é um card centralizado (`max-w-xl`); a partir do `lg` é um painel da largura de um celular (440/480px) e as ideias saem pra um card próprio ao lado. Quem decide onde a lista fica montada é `useMediaQuery` (`src/lib/useMediaQuery.ts`), não `hidden lg:block`: a lista tem estado, e esconder por CSS deixaria duas cópias vivas. Com mais de um Instagram, **o @ da barra é o seletor de perfil** (`Select`), como tocar no nome troca de conta no app — uma grade é UM perfil; dois no mesmo quadriculado desenhariam um feed que nenhum dos dois vai ter. A barra do topo fica presa e as abas não: com o cabeçalho do ATENTA acima, as duas presas comeriam um terço da tela do celular, e das duas a que precisa estar à mão no fundo da grade é a do Desfazer. O publicado continua etiquetado ("no perfil" / "publicado"), e os ícones de canto são os do Instagram (carrossel, vídeo). **Busca os próprios posts** (`getPosts({platform:'instagram'})`, todos os status) em vez de receber a lista do store: os filtros da Agenda vão pra query do servidor, e filtrar por "rascunho" apagava os PUBLICADOS — que são justamente as âncoras contra as quais se planeja. Grade 3-colunas do Instagram, arrastável (`usePressDrag`: a ordem muda na hora e grava por trás), com Desfazer. As regras da grade (horários permutam, ideia não ocupa horário, corte 3:4) vivem num **`Popover` atrás de um `?`** na barra do topo, não num parágrafo fixo: eram quatro linhas acima da grade, quase uma tela de celular gasta a cada visita por uma explicação que se lê uma vez (mesma régua do ponto vermelho do `NotificationsBell` e do `UsoIA`). No celular isso levou o começo da grade de 244px pra 136px do topo do card. Três espécies de tile: **agendado**, **publicado** (âncoras; a capa cai pro feed real quando a nossa cópia já foi apagada pelo purge de 30 dias) e **ideia com arte**. **Dois blocos que não se misturam**: o que ainda vai sair, e depois o que já está no perfil, porque no Instagram a peça nova entra na frente de tudo. Por data de criação, cada post publicado empurrava a ideia pra trás. Soltar num publicado põe a peça encostada nele em vez de dar erro, e a ideia cuja arte já virou post da grade sai dela (continua na lista). **Story não entra** — ele nunca aparece no perfil, e um Story publicado virava âncora imóvel no meio do feed planejado. **Reel de teste só entra quando o feed real confirma**: enquanto está em teste ele não está no perfil, e a graduação acontece sem nos avisar — o feed é a única autoridade sobre isso. Fora da janela que a API do feed devolve, a grade MOSTRA: esconder um post que existe é o erro pior. Só renderiza: a montagem da grade fica em `src/lib/gridTiles.ts` e a matemática de reordenação em `src/lib/gridOrder.ts`, ambas fora do componente e ambas com teste (`test/gridTiles.test.ts`, `test/gridOrder.test.ts`) — são as duas partes que erram em silêncio. **Aba Reels**, ao lado da Grade: só os Reels, em 9:16, montados por `buildReelTiles` (a mesma montagem da grade com a entrada filtrada, pra herdar o Story fora, a deduplicação do feed e a regra do Reel de teste). Quem é Reel: o agendado como Reel, o post anterior ao seletor com um vídeo só, e o publicado que o feed marca como `is_reel` (`media_product_type` da Meta). **Não arrasta** — no app a ordem dela é a da publicação, e dois lugares permutando os mesmos horários convidariam a desfazer sem querer o que se arranjou na Grade. O tile pontilhado no fim abre o compositor já como Reel. **Sem Instagram conectado a tela continua**: no lugar do perfil entra o `PerfilSemConta`, somem a aba Reels e o que é da conta, e ficam a grade (só com as ideias que têm arte, com os lugares vazios desenhados) e as Ideias, que no celular são a aba de entrada. |
| `PecaGrande` | **Segurar uma peça da grade**: ela cresce a partir do lugar dela até quase o tamanho da tela, inteira (a grade corta em 3:4), com uma **barra de ações** embaixo. É o segurar do perfil no app do Instagram. Foram desenhados três jeitos: um menu ao lado deixava "ver grande" a mais um toque; uma lista embaixo da foto, que é a forma do app, roubava dela ~170px, um terço da largura de um Reel em pé; a barra custa 76px com uma opção ou com quatro e fica perto do polegar. **No máximo quatro ações, uma palavra cada** (`opcoesDaPeca`, `src/lib/opcoesDaPeca.ts`, com teste): só o que o servidor aceitaria naquele estado, a que apaga por último e em vermelho. **"Cancelar" não entra**: numa janela por cima da tela a palavra quer dizer "fechar", e o toque tiraria o post da fila; ele continua no detalhe, que é o toque simples. Vídeo toca sozinho e mudo (abre por tempo de toque, não por clique, e com som o navegador barra); carrossel desliza, com setas no mouse. Vale pro publicado, pro que veio do feed e pra aba Reels. Tudo o que não é a foto nem a barra fecha, o vão entre as duas incluído. **Abrir é um movimento só**, do encostar do dedo até ela ficar grande, e isso depende de cinco coisas: ela sai de cima da própria peça, no tamanho e no recorte da grade; já nasce com a imagem que a grade mostrava (`capaDaGrade`; do vídeo, o quadro que estava parado lá); anima com `element.animate`, que segue no processador gráfico mesmo com o JavaScript ocupado (o `x`/`y`/`scale` do motion não); o fundo é escuro **sem desfoque**, que era o que mais pesava; e o estado mora nela, com o Planejar chamando `abrir` por ref, senão a grade inteira se redesenhava. Medido no Chromium com o processador 6× mais lento: do toque até grande, de 829 pra 561ms, sem quadro travado. Fechar pelo X, por fora ou pelo Esc devolve ela pro lugar. |
| `InstagramProfileHeader` | O topo do perfil no Planejar, como o app desenha: foto, nome, posts/seguidores/seguindo, bio e a fileira de dois botões cinza (`variant="secondary"`) — **Agenda** e **Ver meus insights** no lugar de "Editar perfil"/"Compartilhar": o que está marcado pra sair, e como foi o que já saiu. Eram "Adicionar arte" e "Abrir no Instagram", de quando esta não era a tela de entrada; agora são os dois lugares pra onde se vai a partir dela, e a barra de baixo do celular, que veio depois, tem os mesmos dois. Os dados vêm ao vivo no `profile` do `GET /api/feed/:accountId`. Três estados: buscando (esqueleto no lugar dos números, pra nada pular), `null` (a Meta não respondeu: fica o nome da conta, **sem números** — "0 seguidores" inventado seria pior que nenhum) e o perfil. Números no formato do app ("1.234", "12,3 mil"). A foto é do CDN da Meta e expira, então o `onError` cai pro logo da rede. **A foto é a porta do criar**, como no app: um "+" amarelo no canto e, ao tocar, um `DropdownMenu` com Reel, Post e Story: Reel e Post abrem o compositor via `requestCompose` já com a conta daquele perfil e o formato; Story abre a galeria direto, via `requestStory` (ver `StoryComposer`). Menu e não compositor direto porque a primeira decisão é o formato, e é ele que muda o que o compositor pede. **Com Story nas últimas/próximas 24h, a foto ganha o anel** (`montarAnel`, `src/lib/storyRing.ts`, com teste) e tocar nela abre o `StoryViewer`; o "+" vira um botão IRMÃO da foto, no canto, e continua abrindo o menu de criar — sem Story, tocar na foto abre o mesmo menu, como antes. O anel não usa o gradiente do Instagram (`PLATFORM_COLORS` só em indicador de plataforma) nem diz "visto/não visto", que é a pergunta de quem assiste: diz o status, com o vocabulário do resto do app — um arco por quadro, na ordem de saída, roxo (`--brand`) na fila, roxo apagado e tracejado em rascunho, vermelho (`--destructive`) se falhou, cinza (`--border`) se já está no ar. Acima de 10 quadros os arcos ficam finos demais pra contar e o anel vira contínuo, na cor do estado mais urgente (falhou > fila > rascunho > no ar). É `conic-gradient` no fundo de um `padding`, não `border` nem SVG: escala junto com o resto sem distorcer. O `aria-label` da foto conta o que o anel desenha ("Ver Stories de @x: 1 Story falhou, 2 na fila, o próximo sai hoje 8:24"), porque cor de arco não chega a leitor de tela. |
| `IdeaSidebar` | A lista de **ideias** ao lado da grade (aba **Ideias** no celular): um post que ainda não tem data. **Não tem título próprio** — quem a monta é que a nomeia (a aba, ou o cabeçalho do card no desktop). Campo rápido (Enter cria), card com capa/texto, e as ações **anexar arte**, **Agendar** (abre o compositor com o que a ideia tem) e **Remover**. Ideia só de texto **não** entra na grade — a grade mostra como o feed vai ficar, e um quadrado cinza atrapalha essa leitura. Agrupada por pilar (não filtrada): um FILTRO esconde o desbalanço — você vê "viagem" e nunca fica sabendo que "depoimento" está zerado. Agrupar mostra os dois, com todo pilar aparecendo mesmo em 0 posts; é a linha vazia que revela o buraco. |
| `StoryViewer` | O que a foto com anel abre no Planejar: o `StoryPreview` em tamanho de tela, crescendo a partir da foto (a origem é medida no toque) como o app faz, com um cartão embaixo dizendo qual quadro é, em que estado está, quando sai ou saiu, e **Detalhes** (abre o `PostDialog` daquele post). Todos os quadros da janela, de todos os estados, na ordem de saída — é a sequência como o seguidor vai ver, com o que já está no ar costurado ao que vem. A etiqueta de estado vai no cabeçalho de cada quadro ("na fila", "você posta", "rascunho", "falhou", "no ar"). Largura limitada pela altura da tela (`calc((100dvh - 10rem) * 9 / 16)`), senão num notebook deitado o 9:16 empurra o cartão pra fora. Radix `Dialog` (Esc e foco preso de graça), **mas a devolução do foco não**: o Radix devolve ao `DialogTrigger`, e aqui quem abre é a foto, por estado — sem o `retorno`, fechar deixava o foco no `<body>`. Fechar pelo Detalhes não devolve: o foco é do `PostDialog` que abre. |
| `PostHoverCard` | Cartão que aparece ao passar o mouse num chip do calendário (Mês e Semana): thumbnail da peça na proporção do formato, legenda/título, conta, horário e status. Substitui o `title=` do navegador — o chip só cabe o nome da conta, e é a imagem que faz reconhecer o post. |
| `PostarNoApp` | O painel do Story do "eu posto no app", dentro do `PostDialog`: arquivo, nota com "Copiar" e **Já postei**. O arquivo é baixado **ao abrir**, não no toque: o `navigator.share` só abre a folha dentro do gesto que o chamou, e no iPhone esse gesto expira enquanto um `fetch` espera. "Compartilhar no Instagram" só aparece com `pointer: coarse` — no computador a folha do sistema não tem o Instagram, e o botão honesto ali é "Baixar arquivo". Marcado, o modal passa pro próximo Story que espera (`proximoParaPostar`: o da mesma sequência, ou um cuja hora chegou) em vez de fechar — postar cinco Stories não pode custar cinco voltas ao Painel. **No app de iPhone** o painel troca de botões: **Abrir no Instagram** (leva o arquivo ao editor de Story de lá, com a nota junto como texto copiado) quando o Instagram está instalado e o arquivo cabe — foto, ou vídeo de até 20s —, e **Compartilhar** (a folha do sistema, pelo lado nativo) ao lado ou no lugar. Some o **Baixar**, porque um download dentro do app troca a tela pelo arquivo sem caminho de volta, e some o download ao abrir: quem baixa é o lado nativo, no toque, sem o prazo do gesto. Vídeo acima de 20s ganha uma linha dizendo por que não vai direto. |
| `PostDialog` | Detalhe do post em **split** (dados/ações à esquerda, preview "Como vai ficar" à direita). Num **Reel de teste** publicado, mostra um `InlineAlert tone="info"` dizendo que ele está saindo só pra quem não segue, desde quando, e que abrir pra todo mundo é um passo dentro do app do Instagram — a API não expõe a graduação. Sem essa linha a pendência do Painel abriria um post idêntico a qualquer outro, e a pessoa procuraria aqui um botão que não pode existir. |
| `ConfiguracoesView` | Tela **Configurações**, pelo menu da conta: a conta (avatar, nome, e-mail, Personalizar avatar, Conexões) e, **no fim e num bloco de borda vermelha**, Excluir conta. A exclusão chegou a ser um item vermelho solto no menu do avatar, ao lado do Sair, e saiu de lá: não é atalho do dia a dia, é ajuste que se procura quando se quer, como nas configurações de qualquer app. A App Store pede que seja fácil de achar, não que esteja a um toque. Mesma família de Conexões (segundo nível, com Voltar, sem acender destino nenhum), mas o Voltar leva pra tela de onde se veio, porque ela se abre de qualquer lugar. |
| `ExcluirContaDialog` | Excluir a conta, pelo fim da tela de Configurações. Duas listas curtas em vez de um parágrafo, porque são as duas perguntas da hora: **o que some do ATENTA** e **o que fica nas redes**. A segunda é a que assusta: sem ela, quem tem anos de posts acharia que eles somem do Instagram junto. Pede a senha de novo, e o erro aparece junto do campo (`InlineAlert`), não num toast — é ali que se corrige. Não fecha no meio do envio, e reabrir começa do zero. |
| `ConnectionsView` | Tela "Conexões" (botão no header). **Uma forma só pra tudo** (`CartaoLinha`: logo, nome, uma linha de apoio, ação à direita), numa grade de fileiras iguais (`auto-rows-fr`): em cima **Suas contas**, um card por conta com status e desconectar; embaixo as seis redes, sempre no mesmo lugar, com "Conectar" ou "Conectar outra". Card por rede com as contas dentro foi descartado: a altura variava com o número de contas e abria vão ao lado. Pelo mesmo motivo **nada de texto longo entra no card**: o que a rede pede, e o aviso da Meta (marcar também as que já estão), ficam no `AntesDeConectarDialog`, que o Conectar abre. Instagram vem primeiro (`PLATFORMS`). Rede sem credencial no servidor diz "Ainda não dá para conectar" e fica sem botão. |
| `AntesDeConectarDialog` | O que a pessoa autoriza, **antes** de sair pra página da rede: o benefício em uma frase, o que precisa ter, o que o ATENTA vai poder fazer (com o motivo das permissões que assustam) e como desfazer. Só o miolo rola; os botões ficam sempre à vista. O texto vem de `lib/permissoes.ts`, e o teste compara com os escopos pedidos. "Conectar de novo" nos diálogos de erro não passa por aqui: a pessoa acabou de ler. No app de iPhone quem mostra é o Safari. |
| `AcessoPerdidoDialog` | Volta da Meta em que conectar um perfil derrubou outro (`?perdidas=N`). Entra no lugar do modal verde e lista as contas que caíram pelo nome, com "Conectar de novo". Tem precedência sobre o `InstagramAusenteDialog`: algo que funcionava quebrou. |
| `ConexaoFalhouDialog` | Volta do consentimento sem conta conectada (`?connect_error=<rede>&reason=<motivo>`). Modal e não toast: depois de login, código e tela de permissões, um aviso que some sozinho não é resposta. Diz o que houve em uma frase, sem termo técnico, e oferece "Conectar de novo". O detalhe do erro fica no log do Worker. |
| `LegendaIA` | Botão "Sugerir legenda" ao lado do rótulo do campo. **O campo de legenda É o briefing**: a pessoa escreve uma linha do que quer dizer e gera, em vez de preencher um segundo campo com a mesma coisa. Por isso o botão nasce desabilitado, com o motivo no `Tooltip` (princípio 3: o aviso diz o que fazer). A sugestão SUBSTITUI o rascunho, então o texto anterior fica guardado e o botão vira "Desfazer a sugestão" (mesmo padrão do `GridPlanner`). O rodapé do popover diz se o histórico entrou; é o que explica por que a sugestão melhora conforme a pessoa publica. |
| `UsoIA` | Quanto sobrou da cota diária de IA. **Só aparece nas últimas 5**: mostrar "20 de 20" em toda geração transforma uma funcionalidade generosa numa medida, e aviso que aparece sempre é aviso que ninguém lê no dia em que importa (mesma régua do ponto vermelho do `NotificationsBell`). Sempre com o teto junto ("restam 4 de 20"), porque número solto não tem escala. Componente próprio e não uma linha dentro do `LegendaIA`: a IA não para na legenda, e o segundo consumidor da cota tem que herdar esta régua em vez de inventar outra. |
| `TagPicker` / `TagChip` | Escolher (ou **criar na hora**) o pilar de conteúdo. Criar no mesmo lugar de escolher é o que faz isto ser usado: uma tela separada de "gerenciar pilares" custaria sair do fluxo, e pilar que ninguém marca não vira insight. A cor vem de `proximaCor` (a primeira não usada), nunca sorteada — sortear repetiria tons no terceiro pilar. |
| `PlatformIcon` | Logo oficial de cada rede (SVG inline), colorido por `PLATFORM_COLORS`. Use onde a rede precisa ficar clara (lista, semana, chips, header, preview, dialog). |
| `AlertBanner` | Card recuado de falhas/reautenticação no topo. |
| `Thumb` | Thumbnail pequeno com fallback pra glyph quando a URL não resolve. |

## Padrões

- **Estado global**: `SchedulerProvider` (`src/store.tsx`) expõe `accounts`, `posts`, `filters`,
  `reload`. Poll de 60s via `GET /api/state` (uma requisição com contas+agenda+pilares+resumo, não
  quatro), pausado enquanto a aba está oculta e disparado na hora ao voltar — requisição é o recurso
  contado do plano grátis do Workers, e a aba de fundo era quem mais gastava. Componentes chamam
  `reload()` após mutações.
- **Pendência que abre UM post**: `PainelDestino` tem, além de `agenda`/`conexoes`/`insights`, o
  `{ tipo: 'post' }` — usado pelo Reel de teste. Filtrar a Agenda por "published" devolveria tudo que
  já saiu e o teste sumiria no meio; abrir o post leva direto ao que explica o estado e ao link. Em
  `App.tsx`, `abrirPost` é declarado **antes** de `irPara`: aquele depende deste, e `const` não é
  içado — invertido, a lista de dependências lê na zona morta temporal e derruba o render.
- **Comunicação composer ⇄ views**: bus pub-sub minúsculo (`src/lib/composer-bus.ts`) —
  `requestPrefill` (duplicar), `requestEdit` (editar o post inteiro: o compositor o **busca de novo** pelo id,
  porque quem pede pode ter só os destinos que passaram num filtro, e salvar apagaria os outros), `requestPrefillDate` (clicar
  num dia/slot vazio), `requestPrefillMedia` (agendar uma prévia do grid — só a mídia) e
  `requestStory` (o Story: abre a galeria no toque, ver `StoryComposer`) e
  `requestCompose` (a foto do perfil no Planejar, pra Post e Reel: conta e formato do Instagram já escolhidos, o resto
  do formulário fica como estava). O modal do
  composer fica sempre montado (translate/opacity, não desmonta) pra
  manter as assinaturas vivas e abrir já com o payload aplicado. Evita prop-drilling.
- **Aviso do compositor: orientação antes, cobrança depois.** Uma `Hint` com `falta` (anexar o arquivo,
  escolher a privacidade do TikTok) é só algo que ainda não foi preenchido: aparece em cinza até a
  pessoa tentar agendar, e aí fica vermelha e rola pra dentro da tela. O que já está **errado** (vídeo
  longo demais, legenda acima do limite) fica vermelho na hora. O botão de agendar não se apaga por
  isso: botão apagado não diz o que falta, e é o toque nele que mostra.
- **Modal que fica montado precisa de `inert` quando fechado.** O do compositor (`ComposerModal`, no
  `App.tsx`) fecha com opacidade e `pointer-events`, o que não tira nada da ordem do Tab nem do leitor
  de tela. Ele também não é o `Dialog` do Radix, então cuida do próprio foco (entra ao abrir, volta ao
  fechar) e ignora o Esc que um diálogo de cima já usou (`defaultPrevented`). Enquanto está aberto, foco
  que cai no `<main>`, no cabeçalho ou na barra volta pro editor: um `DropdownMenu` que abre o editor devolve o foco
  ao próprio botão só depois da animação de fechar, e o teclado ficava na página de trás.
- **Data de post passa por `quandoDoPost`** (`src/lib/quando.ts`), nunca `fmtDateTime(scheduled_for)`
  direto numa tela que mostra rascunho: sem data, o campo guarda uma reserva no ano 9026.
- **Modais em split**: prefira layout horizontal (dados/form à esquerda, preview à direita) a scroll
  vertical longo; limite a altura de mídia/preview (`PostPreview` cabe em ~340px de altura — pela
  largura, ver "Aspects do preview" — e mostra faixa
  "sem mídia" em vez de estourar formatos verticais). Ver `PostDialog` e `PostComposer`.
  **Quem rola muda com o breakpoint, e errar isso CORTA conteúdo.** Empilhado (abaixo de `md`) quem
  rola é o modal INTEIRO — `overflow-y-auto md:overflow-hidden` no envelope, e as colunas com
  `md:flex-1 md:overflow-y-auto` em vez de scroll próprio desde o celular. Duas colunas com scroll
  próprio dentro de um envelope `max-h-[88vh]` que não rola deixam o excedente da de baixo
  inalcançável: no `PostDialog` o rodapé da pré-visualização ficava atrás da borda, e girar o
  aparelho não salva (a orientação costuma estar travada).
- **Padrão de tamanho de botão** — três níveis, e nada fora deles:
  - `size="lg"` (h-11, uppercase): **CTA primário** de fluxo — "Criar", "Agendar post", "Usar
    este recorte". Um por contexto; o secundário ao lado fica `variant="outline"`.
  - `size="default"` (h-8): **controles de barra e de navegação** — o botão de Filtros, "Hoje"/"Esta
    semana", as setas ‹ › do calendário (no celular, no canto direito e sem se mexer de um mês pro outro; via `size="icon" className="size-8"`). **Bate com a altura
    da pílula de abas (`TabsList` é h-8)**, então a fileira do topo fica alinhada.
  - `size="sm"` (h-7): **ações terciárias inline** numa linha de lista (Duplicar/Cancelar/Excluir).
  Regra: se está na mesma fileira das abas, é `default` (h-8) — não misture `sm`/`lg` ali.
- **Onde o app abre**: `telaDeEntrada` (`lib/perfilEscolhido.ts`, com teste). Com um Instagram ativo, no
  Planejar; sem ele, ou com ele caído, no Painel, onde estão os primeiros passos e o "reconectar". O
  Painel conta o que passou pelo ATENTA, e isso é quase nada pra quem ainda publica pelo app do Instagram;
  o perfil já nasce cheio. A tela é `null` até as contas chegarem, em vez de mostrar uma e trocar por outra,
  e é decidida uma vez só: conta que cai no meio da visita não arranca a pessoa de onde ela está. O logo
  leva pra ela. Quem acaba de conectar o Instagram volta em Conexões, e o botão do modal de sucesso é
  **Ver meu perfil**.
- **Navegação: sempre à vista, em cima ou embaixo.** Os quatro destinos (Planejar, Painel, Agenda,
  Insights; `NAV`, em `src/lib/telas.ts`) têm dois lugares, com o corte em `lg` (1024px). **A partir de
  `lg`**, quatro `Button size="lg"` ao lado do logo, na mesma fileira das ações. **Abaixo de `lg`**, a
  `BarraInferior`: os quatro no pé da tela e, no meio e maior, o **Novo**. Em cima ficam só o logo, o sino e a
  conta. Já houve uma fileira própria no cabeçalho (44px a menos de conteúdo em toda tela) e depois um menu
  atrás de um ☰, que devolvia o espaço escondendo pra onde se pode ir. A barra custa 64px e põe os quatro a
  um toque, no alcance do polegar, como nos apps que a pessoa já usa (princípio 5).
  Em Conexões e em Configurações **nenhum destino acende**: são ajustes da conta. Ícone repetido conta como
  erro aqui: `Planejar` usa `Grid3x3` e não `LayoutGrid`, que ficava quase igual ao `LayoutDashboard` do Painel.
- **O que a barra de baixo pede do resto da tela.** O Novo sobe 22px pra fora dela, então: o `<main>` leva
  `max-lg:pb-8`, senão o botão encosta no card; o que rola até a borda (a grade do Planejar) leva folga no
  fim; e o que se prende no pé da tela soma `var(--barra-inferior)` (`index.css`), como o aviso faz. Ela vale
  zero onde a barra não existe. A linha da barra é presa nos 64px (`grid-rows-1`): solta, crescia com o Novo e
  empurrava a página inteira pra cima, cortando o cabeçalho.
- **Uma fileira em toda largura**: o que entra no cabeçalho tem que caber — **de 360 a 1920, com 1 conta ou com
  6**. O respiro dos botões cede primeiro (`px-3 xl:px-5`), e os **avatares de conta** só aparecem em `2xl`: são
  o item mais elástico, crescem a cada conta conectada. Nenhum caminho se perde: Conexões está no menu da conta,
  nos estados vazios e na pendência do Painel; "precisa reautenticar" é o sino.
- **Responsivo dos controles do topo**: header e barra da Agenda usam `px-3 sm:px-6` (aproveita a lateral no
  mobile). No mobile o botão de Filtros vira **só ícone**. Os filtros moram num popover (`FilterMenu`), não
  soltos na barra.
- **Card quadrado, não faixa**: numa tela larga, um card de largura total vira uma faixa com o texto
  num canto e o resto vazio — o olho atravessa a tela pra ligar duas pontas que cabiam num palmo.
  Grade de cards altos resolve os dois lados: ocupa a largura em colunas e abre espaço pra
  **hierarquia dentro do card** (número em corpo grande, rótulo, detalhe apagado), coisa que numa
  faixa era tudo texto do mesmo tamanho na mesma linha. Ver `HomeView`. Grades de leitura levam teto
  de largura (`max-w-[1500px]`); sem ele a grade continua esticando e os cards viram faixas de novo.
- **Card clicável vs estático**: no sistema brutalista, o sinal de "clicável" é **levantar no hover e
  afundar no clique** (como os botões). Card de navegação/drill usa
  `transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_0_var(--brand)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none cursor-pointer`;
  card expansível (não navega) usa só `cursor-pointer hover:bg-muted/40`. Card **estático** (stat,
  destaque) não tem hover nenhum — é assim que se distingue um do outro num relance.
- **Scroll**: o container das views é `overflow-hidden` — **quem rola é cada view por dentro**. Nas
  vistas de calendário (Semana/Mês) a barra de navegação é `shrink-0` (fixa) e só a grade rola, com
  o cabeçalho de dias `sticky top-0`. Sem isso, rolar levava a nav junto.
- **Conexão de contas (OAuth pelo app)**: o botão "Conectar" navega o top-level pra
  `/api/connect/:rede` (o Worker monta a URL de consentimento e redireciona); ao voltar, o callback
  redireciona pra `/app?connected=<rede>` (ou `connect_error=<rede>&reason=<motivo>`, que abre o
  `ConexaoFalhouDialog`) e o `Dashboard` (efeito no mount) lê o param, dá `reload()` e
  abre o modal de sucesso. Meta cobre Instagram+Facebook juntos; várias contas por rede convivem
  (o schema é único por dono, rede e `external_account_id`, ver migrações 0002 e 0022).
- **Superfícies flutuantes** (`Tooltip`, `HoverCard`, `DropdownMenu`, `Select`, `Popover`): mesma linguagem
  dos botões e cards — `border-2 border-foreground` + `shadow-[3px_3px_0_0_var(--foreground)]`, sem
  sombra difusa nem `ring`. O tooltip é claro (`bg-card`), não a pílula escura do preset, e não tem
  seta: um losango girado não carrega a borda de 2px sem emendar torto.
- **Avisos: onde, quanto tempo, quantos.** Antes de escrever um, a pergunta é onde a pessoa está olhando.
  Do mais perto pro mais longe:
  1. **Nenhum**, se a tela já mostra o resultado: a peça mudou de lugar na grade, o editor abriu preenchido,
     o item sumiu da lista. "Ordem atualizada." era uma frase repetindo o que o olho acabou de ver.
  2. **Na própria coisa**: o botão Copiar vira "Copiada"; a peça na mão diz "Fica antes dos publicados"
     enquanto está sobre um publicado (`motivoDaFixa`, no `usePressDrag`), e não depois de soltar.
  3. **No formulário** (`InlineAlert` com `role="alert"`), pra todo erro dentro de um editor ou do login: o de
     arquivo embaixo da mídia, o do envio em cima do botão. No pé da tela ele taparia o botão de tentar de
     novo e, no celular, ficaria atrás do teclado.
  4. **No pé da tela** (`aviso`, de `src/lib/aviso.ts`), pro resto: o que aconteceu com algo que já saiu da
     vista ("Na fila: sai amanhã 9:00"). Nunca `alert()`, e nunca o `toast` do sonner direto.

  O `aviso` garante as três regras: **um por vez** (o novo tira o anterior, empilhado ninguém lê); **de 6 a
  10 segundos**, conforme o tamanho do texto (`tempoDoAviso`, com teste), sempre 10 quando há botão; e **erro
  não some sozinho**, fica com um X até a pessoa fechar. Fica **embaixo** porque em cima tapava o que é preso
  lá (o @ do perfil, o Desfazer, o cabeçalho). Quem monta um diálogo com o Radix direto, sem o
  `DialogContent`, passa `onInteractOutside={ignorarAvisos}`, senão tocar no X do aviso fecha a janela.
- **Aparência do aviso**: `sonner`. Mesma
  estética das outras superfícies — fundo claro, borda preta de 2px, sombra deslocada sólida. O
  `richColors` fica só no ícone e no texto (verde/vermelho); o bloco pastel de fundo foi trocado
  por `var(--card)`. As classes precisam de `!`: o sonner traz o próprio `box-shadow` difuso na
  folha de estilo dele, com especificidade maior que a das utilitárias.
- **Aspects do preview**: no **feed** quem manda é o ARQUIVO, limitado à faixa que a rede aceita
  (`PLATFORM_ASPECT_RANGE`) — uma foto deitada no Facebook aparece deitada, porque é assim que ela
  vai sair; uma panorâmica 5:1 aparece em 1.91:1, que é o recorte que a Meta vai aplicar. Nos
  formatos de proporção **cravada** (Reel, Story, Short, TikTok) o arquivo não tem voz e quem manda é
  o `shape` do formato. O que separa os dois é `seguirArquivo` em `PLATFORM_FORMATS`;
  `PLATFORM_PREVIEW_SHAPE` é o fallback de quem não tem formatos.
  O teto de altura se aplica limitando a **largura** (`larguraDaMidia`), nunca com `max-height`:
  `max-height` não encolhe a largura junto, então a caixa virava 300×340 tanto pro 9:16 quanto pro
  3:4 e **Reel, Story, TikTok e Pinterest apareciam todos na mesma proporção** (0,88), nenhum na sua.
  Numa tela cujo trabalho é dizer "é assim que vai ficar", errar a proporção é errar a única coisa
  que ela promete. A mídia fica centralizada (`mx-auto`) quando é mais estreita que o card.
- **Motion**: entradas de lista com stagger sutil (`delay: i*0.015`, teto 0.3s); troca de view com
  fade+slide de 150ms (evite `AnimatePresence mode="wait"` numa view que também sofre poll —
  já causou um freeze real, ver `App.tsx`: prefira remount-and-fade via `key`); itens da fila de
  mídia com `layout`. O app inteiro está dentro de `<MotionConfig reducedMotion="user">` (`main.tsx`): com
  `prefers-reduced-motion`, o motion corta transformações (o visor do Story não "cresce" da foto, só aparece)
  e mantém opacidade. Não precisa repetir o teste em cada componente.
- **Drag-and-drop: um gesto só, lib nenhuma.** `GridPlanner`, `MediaQueueGrid` e a fita do `StoryComposer`
  usam o mesmo `usePressDrag` (`src/lib/usePressDrag.ts`), no dedo e no mouse. Reaproveite-o em vez de
  introduzir uma dependência de DnD: `ref={arraste.containerRef}` no container e
  `{...arraste.itemProps(key, movable)}` em cada peça. O que ele garante, e uma lista nova herda:
  - **A tela mostra o resultado antes de soltar.** A peça sai do lugar e segue o dedo, as outras abrem
    espaço (180ms), o lugar dela fica tracejado, e perto da borda a lista rola sozinha. Esc devolve.
  - **Segurar parado é outro gesto** (`aoSegurar`, 350ms; eram 500, e a peça ficava erguida no dedo sem nada acontecer): abre a peça, também a que não se move, e no mouse vale
    o clique direito. Ele devolve como fechar, porque o dedo ainda está na tela: andou 18px, a peça aberta some
    e o arraste segue, como o ícone na tela do iPhone. O clique que viria do mesmo toque é engolido, senão o
    detalhe abriria por cima.
  - **O que não se move se apaga** (`[data-drag-fixa]`) enquanto uma peça está na mão, e `motivoDaFixa` é o que
    ela diz quando passa por cima: escrito NELA, porque a de baixo está tapada pelo dedo.
  - **Pegar é rápido.** No toque, 200ms parado, com a peça afundando desde o encostar; no mouse, mover 4px
    com o botão apertado. O segurar não é enfeite: pra a página não rolar junto é preciso
    `preventDefault()` no `touchmove`, e isso não desfaz uma rolagem já começada. `touch-action: none` nas
    peças resolveria e mataria a rolagem da grade, que ocupa a tela inteira no celular.
  - **Soltar muda a lista NA HORA.** `onDrop` devolve se a ordem mudou, e muda o estado ali mesmo; o servidor
    é avisado depois (na grade, `applyArrangement`: gravações em fila, e o arranjo volta com o motivo se
    ele recusar). Esperar a resposta fazia a peça voltar pro lugar antigo antes de ir pro novo.
  - **Nada pesado enquanto o dedo está parado.** As outras só se apagam e ganham transição quando a peça SAI do
    lugar (`comecouAMover`): ligado já ao pegar, eram dezenas de transições no instante em que ela ia abrir.
  - **Nada passa pelo React durante o arraste**: são estilos postos direto nos elementos, e a ordem deles na
    página só muda ao soltar. Peça arrastável não leva `transition-transform` (as transições moram no
    `index.css` e só existem durante o arraste), e peça com `layout` do motion leva `layoutDependency` com
    a ordem.
  - **A geometria é medida uma vez, ao pegar** (`src/lib/arraste.ts`, com teste). Perguntar o que está
    embaixo do dedo com as peças em movimento faria a vizinha ir e voltar sem parar.
  - **Nunca ponha `draggable`.** O iPhone tem gestos próprios pro mesmo segurar: num elemento `draggable` ele
    levanta a peça pro arraste do sistema, e numa imagem abre o menu de salvar/copiar. Os dois cancelam o
    toque logo depois do "pegou". O `[data-drag-key]` que o hook põe em cada peça é o que o `index.css` usa
    pra desligar o menu da imagem e a seleção de texto. Teste em Chromium com toque simulado **não pega
    isso**: ele não tem esses gestos.
- **Dentro do app de iPhone** (`web/ios`, Capacitor carregando o site): a pergunta é sempre
  `noApp` (`src/lib/nativo.ts`), que lê o `window.Capacitor` que o app injeta antes de qualquer script
  — nunca `navigator.userAgent`, nunca `(pointer: coarse)`, que é o PWA e o Safari também. As
  bibliotecas do Capacitor só entram por `import()` dinâmico, pra o navegador comum não pagar por
  elas. Quatro regras:
  - **O plugin nativo nunca vai sozinho numa Promise.** O plugin do Capacitor é um Proxy que trata
    qualquer propriedade como método nativo, `then` incluído: `return plugin` dentro de um `.then`
    ou de uma função `async` faz o JavaScript chamar `plugin.then()`, que não existe no iPhone, e a
    chamada morre antes de sair (foi o defeito pego na primeira conferência). Ele mora num objeto e
    quem usa desestrutura: `const { plugin } = await nativo()`.
  - **As bordas do iPhone são do site.** O app usa `contentInset: 'never'` e a página tem
    `viewport-fit=cover`; quem afasta o conteúdo do relógio e da barra de início é a utilitária
    `area-segura` (`index.css`, os quatro `env(safe-area-inset-*)`) na raiz de cada tela inteira, e o
    `offset` do `Toaster` (o aviso sobe o tanto da barra de início). Tela nova que ocupe a tela toda (fora do `App`) leva `area-segura` na raiz.
    Os modais ficam fora dessa raiz (portal), então o `DialogContent` centraliza na área livre, e não
    na tela; modal com altura perto de 100% desconta os dois `env()` da altura (ver `CollageDialog`),
    senão o título e o X nascem embaixo do relógio. Em `calc()` de classe, `_` em volta de `+` e `-`
    (`h-[calc(94dvh_-_env(safe-area-inset-top))]`), e confira o CSS gerado.
    No navegador comum os `env()` valem 0, então nada muda lá.
  - **Tela de fundo preto troca a cor do relógio**: `barraDeStatusClara(true)` ao abrir e `(false)`
    ao fechar, como o `StoryComposer` faz. Sem isso, relógio e bateria pretos somem no fundo.
  - **Conectar uma rede passa por `conectarRede`** (`src/lib/conectar.ts`), nunca por
    `window.location.href = '/api/connect/…'` solto: no app ele abre o Safari, porque o Google recusa
    login dentro de app que mostra página e a volta do consentimento cairia no Safari sem o cookie
    da conexão. `?tela=conexoes` abre direto em Conexões.
- **PWA: o service worker não guarda o site.** `public/sw.js` só serve a página "Sem conexão"
  (`public/offline.html`, tudo embutido, sem script) quando uma navegação falha; cada navegação vai
  à rede como se ele não existisse. Guardar o `index.html` ou o bundle prenderia quem tem o app
  instalado na versão velha depois de cada publicação, sem nada na tela dizendo isso. Ele também não
  encosta em `/api/*` nem em `/oauth/*` (o código de autorização do conectar vale uma vez só), e por
  isso não usa `navigationPreload`, que faria a navegação ignorada ir à rede duas vezes. Mudou a
  página offline? Troque `VERSAO` no `sw.js`. Registrado em `main.tsx`, só no build.
  **A página offline é guardada como cópia nova, não como a resposta do `fetch`**: na Cloudflare,
  `/offline.html` responde 307 pra `/offline`, a resposta que segue o redirecionamento sai marcada
  como redirecionada, e o navegador recusa usá-la no lugar de uma navegação — a página "Sem
  conexão" virava o erro do navegador. O `vite preview` não redireciona, então só aparece no ar.
- **`useMediaUrl`** (`src/lib/useMediaUrl.ts`): resolve um `QueuedMedia` pra URL exibível (object
  URL pro `File` ainda não enviado, com revoke no cleanup; `public_url` pro que já foi upload).
  Compartilhado por `PostPreview` e `MediaQueueGrid` — não duplicar essa lógica.
- **`videoPosterUrl`** (mesmo arquivo): todo `<video>` usado como thumbnail parado tem que passar
  por ela. `preload="metadata"` carrega duração/dimensão mas **não decodifica frame nenhum** — na
  tela vira um retângulo vazio (foi o bug de "o vídeo não aparece"). Ela acrescenta o media fragment
  `#t=0.1`, que força o navegador a buscar aquele instante e desenhá-lo.

## Ao adicionar algo novo

1. Precisa de um componente shadcn ainda não instalado? `npx shadcn@latest add <nome>` dentro de `web/`.
2. Cor nova de UI? Não invente hex — use um token existente ou estenda o tema no `index.css`.
3. Nova plataforma? Adicione em `PLATFORM_*` (labels, cores, limites, shape) — os componentes leem
   desses mapas, não têm plataforma hard-coded.
4. **Imagem de origem externa? Ela precisa entrar no `img-src` do `CSP_APP`** (`src/lib/csp.ts`). A
   CSP do app é uma lista fechada, e host fora dela é recusado **em silêncio**: o TypeScript não liga
   uma `<img>` a uma linha da política, o console do navegador reclama e a tela não, e o resultado é
   um quadrado cinza igual ao de "não tem capa" — foi assim que as capas do feed do Instagram sumiram
   por duas semanas. Hoje passam por lá o R2 e os CDNs de Instagram/Facebook e do YouTube; o resto é
   `public_url`, `data:` ou `blob:`, já liberados.
5. Rode `npm run build` em `web/` (typecheck + bundle) antes de considerar pronto.
