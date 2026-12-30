# Estado do produto — ATENTA!

Inventário do que **existe**, do que existe **pela metade** e do que **não existe**, com o motivo de
cada lacuna. Levantado do código e do ambiente publicado em 06/08/2026, não de memória.

Os outros três documentos respondem outras perguntas:

| Pergunta | Arquivo |
| --- | --- |
| Como monto o ambiente e conecto cada rede? | [`README.md`](README.md) |
| Qual é a regra do produto (modelo de dados, ciclo de vida, limites, API)? | [`design.md`](design.md) |
| Como uma tela nova deve parecer? | [`web/design.md`](web/design.md) |
| **O que está pronto, o que falta e por quê?** | **este arquivo** |

Legenda de estado:

- ✅ **funciona** — exercitado contra a API real ou coberto por teste que pega regressão
- ⚠️ **não verificado** — o código existe e passa no typecheck, mas nunca rodou contra o mundo real
- 🚧 **bloqueado** — depende de terceiro (aprovação, credencial) e não de trabalho nosso
- ❌ **não existe**

---

## 1. Publicação

| O que | Onde mora | Estado |
| --- | --- | --- |
| Fila, claim atômico, sweep de travados, retry com backoff | `src/worker.ts` (`runPoller`) | ✅ |
| Renovação de token (YouTube, TikTok, Pinterest) | `ensureFreshToken` de cada adapter + `stepTokenHealthScan` | ✅ — desde 09/2026 só desconecta em recusa definitiva. Antes qualquer falha da renovação marcava `needs_reauth`, e com o cron de 1 em 1 minuto um 500/429 passageiro derrubava conta com token vivo (era o "YouTube e TikTok ficam desconectando"). Coberto em `test/token-refresh.test.ts` |
| Cron de 1 em 1 minuto | `wrangler.toml [triggers]` | ✅ |
| YouTube | `src/adapters/youtube.ts` | ✅ |
| LinkedIn | `src/adapters/linkedin.ts` | ✅ |
| Instagram (post, reel, story) | `src/adapters/instagram.ts` | ✅ — e desde 09/2026 as recusas da Meta carregam o status HTTP, então um 4xx de conteúdo falha de primeira em vez de gastar 5 tentativas (`test/instagram-erros.test.ts`) |
| Facebook | `src/adapters/facebook.ts` | ✅ |
| TikTok | `src/adapters/tiktok.ts` | ✅ desde a correção do upload em partes. Publica público desde 18/08/2026 |
| Pinterest | `src/adapters/pinterest.ts` | 🚧 **sem credencial em produção** (ver §6) |
| Carrossel (IG, FB, LinkedIn, Pinterest) | os quatro adapters | ⚠️ escrito a partir da doc, **nenhum publicado de verdade** |
| Vários Stories seguidos (1 post por arquivo, 1min de intervalo) | `PostComposer.tsx`, `vezNaSequencia` em `src/worker.ts` | ✅ — e desde 18/12/2026 **na ordem garantida**. Antes só o horário ordenava, e uma falha passageira (15min de espera) deixava os quadros seguintes passarem na frente: quatro com falha no segundo saíam 1, 3, 4, 2. Agora a sequência tem um id (`options.sequencia`), e um quadro só começa quando o anterior saiu; anterior que falhou de vez ou ficou ambíguo para os seguintes, com o motivo. Coberto em `test/story-sequencia.test.ts`, rodando o cron. Custa ~2 minutos por quadro em vez de 1. Sequências criadas antes disso não têm o id e seguem só pelo horário. Ressalva: um quadro esperando um anterior que está em rascunho aparece como "atrasado" no Painel |
| **Story "eu posto no app"** (o poller não publica; sino e Painel avisam na hora; "Já postei" marca) | `options.lembrete`, `marcarPostadoNoApp` em `src/api.ts`, `PostarNoApp.tsx`, `lib/pendencias.tsx` | ⚠️ desde 18/12/2026. Servidor coberto em `test/story-lembrete.test.ts` (o poller não pega nem ocupa vaga no lote, o resumo conta sem chamar de atraso, "Já postei" recusa destino comum e de outro dono). Front conferido no navegador com a API simulada, em tamanho de iPhone e de computador: pendência, ponto roxo no sino, painel, "Já postei" passando pro próximo Story. **A folha de compartilhamento foi simulada**: falta conferir num iPhone de verdade que o Instagram aparece nela com a foto e com o vídeo. Story postado assim não tem métrica — sem id da rede não há o que buscar. Aviso só com o dashboard aberto (sem e-mail nem push, por escolha) |
| **Reel de teste** (só pra quem não segue, gradua depois) | `src/adapters/instagram.ts` (`trial_params`), `PostComposer.tsx`, `lib/pendencias.tsx` | ⚠️ coberto por teste de ponta a ponta do nosso lado (escolha → `options` → corpo do container; o lembrete de decidir, no `/api/summary`; e a classificação de uma recusa da Meta — ver abaixo), mas **nunca publicado de verdade**. A exigência de conta profissional já é garantida pela conexão (`instagram_business_account` só existe pra Business/Criador ligada a uma Página); o piso de seguidores que circula não é publicado pela Meta e as fontes divergem entre si, de 200 a 1.000. **Se a conta não for elegível, a recusa só se sabe na publicação** — `validate()` não tem como checar isso de antemão — e `classifyError()` trata a recusa genérica (`OAuthException` sem código conhecido) como falha do POST, não da conta: falha o destino sem desconectar nem tocar na conexão (design.md, "Ciclo de vida"). Ver §6.5 |
| `external_url` do Instagram (permalink) | `src/adapters/instagram.ts` | ⚠️ era a única rede que publicava sem link; agora o adapter busca o `permalink` após o `media_publish`, sem nunca deixar um erro dessa busca derrubar a publicação (com teste). Não exercitado contra a API real |
| Upload em partes do YouTube | `src/adapters/youtube.ts` | ✅ partes de 16 MB com `Content-Range`, verificado publicando um vídeo de 126 MB que antes falhava |
| Upload de vídeo do Pinterest | `src/adapters/pinterest.ts` | ⚠️ o formato de `upload_url`/`upload_parameters` veio da doc, não de teste |

**A regra de cada rede é do servidor.** `validate()` de cada adapter decide o que é publicável;
`web/src/lib/platforms.ts` é só espelho pra avisar antes de enviar. Mover regra pro front quebra a
promessa de "falhar na criação, não na publicação".

## 2. Planejamento

| O que | Onde mora | Estado |
| --- | --- | --- |
| Compositor com campos em cascata e pré-visualização por rede | `web/src/components/PostComposer.tsx`, `PostPreview.tsx` | ✅ |
| Story no compositor: visor 9:16 que toca a sequência, e nota privada no lugar da legenda | `StoryPreview.tsx`, `PostComposer.tsx`, `src/adapters/instagram.ts` | ✅ desde 18/12/2026 — conferido no navegador em tamanho de iPhone e de computador (três Stories, avanço por toque, pausa, faixas cobertas). O adapter deixou de mandar `caption` no container de Story, com teste (`test/instagram-trial.test.ts`): a nota é privada e não sai pra terceiro. As faixas do @ e da resposta são aproximadas — a Meta não publica a medida |
| **Story primeiro** — tocar em Story abre a galeria e o Story em tela cheia, como no app | `StoryComposer.tsx`, `src/lib/stories.ts`, `src/lib/storyImage.ts` | ⚠️ desde 18/12/2026. Conferido no navegador com a API simulada, em tamanho de iPhone e de computador, pelas duas portas (menu Criar e foto do perfil): a galeria abre no mesmo toque, cancelar não abre nada, reordenar por toque e por mouse, tirar, acrescentar, enquadrar e voltar à foto inteira, a nota, os horários, "eu posto no app", troca de conta, recusa do vídeo de 75s apontando o quadro, e o que chega em `/api/posts` (ordem, horários, id de sequência, conta). A sequência sai pelo mesmo código do compositor de post, com teste (`test/stories.test.ts`). **Não conferido num iPhone de verdade**: que o seletor abre dentro do toque no Safari (no Chromium abre), e como o menu de "Fototeca / Tirar foto" do iOS aparece antes da galeria. **Foto fora de 9:16** sobe montada em 9:16 (inteira, com o degradê do app), porque o que a API faz com ela não está documentado — nunca publicada de verdade. Vídeo fora de 9:16 não é montado e o selo avisa que pode sair cortado |
| **Layout de fotos no Story** — 2, 3, 4 ou 6 fotos num Story só, como o Layout da câmera do app | `CollageDialog.tsx`, `src/lib/colagem.ts`, `StoryComposer.tsx` | ⚠️ publicado em 20/12/2026 (como "Colagem", com vão e escolha de fundo); no mesmo dia passou a copiar o Layout do app — nome, ícone, os modelos na ordem da paleta de lá, fotos encostadas de borda a borda, sem linha, como o app grava. A geometria tem teste (`test/colagem.test.ts`: caixas dentro do quadro e sem se sobrepor, de borda a borda sem fresta, a ordem do app, a foto sempre cobrindo a caixa, arrastar parando na borda). Conferido no navegador com a API simulada, em tamanho de iPhone e de computador: abrir com as fotos da fita (o vídeo fica de fora), enquadrar arrastando, pinça com toque de verdade (CDP), segurar e trocar de caixa (toque e mouse), setas e +/− no teclado, caixa vazia escolhida da galeria, editar (modelo menor devolve as fotos que saem), separar, e o que sobe (`layout-4-fotos.jpg`, JPEG, um Story na sequência). **Nunca publicada de verdade**, e não conferida num iPhone. **Só foto**: Layout com vídeo exigiria gerar um vídeo novo no navegador — no iPhone, com som só a partir do iOS 26 |
| Recorte 4:5 / 1:1 / 1.91:1 pra faixa que a Meta aceita | `MediaCropDialog.tsx` | ✅ |
| Grade 3 colunas arrastável, com permutação de horários (tela **Planejar**) | `GridPlanner.tsx`, `web/src/lib/gridOrder.ts`, `gridTiles.ts` | ✅ com teste. Destino próprio desde 08/09/2026 — era a 4ª aba da Agenda, e de lá herdava os filtros dela (ver §6.5) |
| **Arrastar que responde na hora** — a peça segue o dedo, as outras abrem espaço, e a ordem vale ao soltar | `usePressDrag.ts`, `arraste.ts`, `applyArrangement` em `GridPlanner.tsx`, `reschedulePosts` em `src/api.ts` | ⚠️ desde 28/12/2026. Antes a grade só mudava depois de o servidor gravar post por post e de três buscas voltarem. Vale na grade, na fila de mídia do compositor e na fita de Stories. Com teste a conta das posições (`test/arraste.test.ts`), a ordem mostrada ser a que o servidor grava (`test/gridOrder.test.ts`) e a troca de horários (`test/sem-data.test.ts`). Conferido no navegador com a API simulada, por toque e por mouse, com o servidor levando 2,5s: nada pisca ao soltar, dois arrastes seguidos, recusa que volta com o motivo, Esc, rolagem na borda, deslizar ainda rola a página. **Não conferido num iPhone de verdade** |
| **Segurar uma peça da grade** — ela aparece grande e inteira, com editar, pra fila, duplicar e excluir embaixo | `PecaGrande.tsx`, `opcoesDaPeca.ts`, `aoSegurar` em `usePressDrag.ts` | ⚠️ desde 28/12/2026. Vale pra agendado, rascunho, publicado, ideia, o que veio do Instagram e a aba Reels; no computador, também o clique direito. Quais opções cada peça tem, com teste (`test/opcoesDaPeca.test.ts`). Conferido no navegador com a API simulada, em 393 e 360px de largura e no computador: abre com o dedo ainda na tela, soltar mantém aberta, mexer volta a ser arraste e reordena, toque simples abre o detalhe, deslizar rola, foto, Reel em pé, vídeo e carrossel cabem inteiros, e segurar o que veio do Instagram não abre o link. No mesmo dia a abertura ficou mais rápida (de 829 pra 561ms do toque até grande, medido com o processador 6× mais lento) e passou a sair de cima da própria peça. **Não conferido num iPhone de verdade** |
| Planejar com cara de perfil do Instagram (tela inteira no celular, ideias numa aba) | `GridPlanner.tsx`, `InstagramProfileHeader.tsx`, `profile` em `GET /api/feed/:accountId` | ⚠️ desde 11/12/2026. Busca do perfil coberta por teste (`test/feed-profile.test.ts`: perfil e feed falham um sem o outro), layout e arraste por toque conferidos no navegador com a API simulada. **A busca do perfil nunca rodou contra a Meta real** — os campos (`username`, `profile_picture_url`, `followers_count`, `follows_count`, `media_count`, `biography`) são do nó do usuário no `instagram_basic`, o mesmo que o coletor de métrica já lê |
| Aba Reels no perfil do Planejar, e a foto do perfil como porta do criar (Reel/Post/Story) | `GridPlanner.tsx`, `buildReelTiles` em `gridTiles.ts`, `InstagramProfileHeader.tsx`, `requestCompose` | ⚠️ desde 11/12/2026. Quem entra na aba coberto por teste (`test/gridTiles.test.ts`), e a leitura do `media_product_type` também (`test/feed-profile.test.ts`, com a Meta falsa devolvendo só os campos pedidos). Menu e compositor pré-preenchido conferidos no navegador com a API simulada. A Meta real aceita o campo (a varredura do feed o pede e funcionou em produção), mas **o valor dele nunca foi conferido contra um Reel de verdade** |
| Anel de Stories na foto do perfil do Planejar, que abre os Stories em sequência | `storyRing.ts`, `StoryViewer.tsx`, `InstagramProfileHeader.tsx` | ⚠️ desde 18/12/2026. Quem entra no anel e em que ordem coberto por teste (`test/storyRing.test.ts`: janela de 24h pros dois lados, cancelado fora, publicado pela hora em que saiu, falha prevalecendo no estado, rótulo pra leitor de tela). Conferido no navegador com a API simulada, em tamanho de iPhone e de computador: arcos por estado, o visor crescendo da foto, avançar, Detalhes abrindo o post, Esc devolvendo o foco à foto, e sem Story a foto abrindo o menu de criar como antes. O anel só conhece o que passou pelo ATENTA — Story postado direto no app não aparece, porque a varredura do feed lê `/media`, que não devolve Story |
| Ideias (post sem data), com pilar e arte opcional | `IdeaSidebar.tsx`, migrações 0003 e 0013 | ✅ |
| **Planejar sem Instagram conectado** — a grade com as próprias fotos, arrastável, e as Ideias | `PerfilSemConta.tsx`, `GridPlanner.tsx` | ✅ desde 28/12/2026. Antes a tela inteira virava "Nenhum Instagram conectado" e levava junto a lista de Ideias, que não depende de conta. Conferido no navegador com a API simulada, em tamanho de iPhone e de computador: criar ideia, pôr três artes, arrastar, e Agendar abrindo o editor, que pede a rede. **O post continua exigindo uma conta** (`post_targets.account_id`), rascunho incluído: sem conta, o que se guarda é a ideia |
| Pilares de conteúdo | `TagPicker.tsx`, migração 0014 | ✅ |
| Agenda em lista, semana e mês | `ListView` / `WeekView` / `CalendarView` | ✅ |
| **Mês no celular** — o mês inteiro na tela, a foto do post dentro do dia, e a lista do dia tocado embaixo | `MesNoCelular.tsx`, `web/src/lib/calendario.ts` | ✅ com teste (`test/calendario.test.ts`), desde 28/12/2026. Conferido no navegador com a API simulada, de 320 a 768px de largura: mês de 5 e de 6 semanas, trocar de dia e de mês, voltar pra hoje, abrir o post, e Criar já com a data. No computador, o número do dia foi pro canto e as semanas passaram a preencher a altura. Não conferido num iPhone de verdade |
| **Semana no celular** — os sete dias na tela, com a foto, e embaixo a semana inteira, dia por dia, com o que está vazio | `SemanaNoCelular.tsx`, `DiaNoCelular.tsx`, `web/src/lib/calendario.ts` | ✅ com teste (`test/calendario.test.ts`), desde 28/12/2026. Antes era a grade de horas do computador, com três dias por vez. Conferido no navegador com a API simulada, de 320 a 768px de largura: abrir em hoje, tocar num dia, trocar de semana, voltar pra hoje, semana vazia, abrir o post, e o + já com a data. No computador a grade de horas continua igual. Não conferido num iPhone de verdade |
| **Rascunho sem data** — salvar sem escolher quando, e "p/ fila" perguntando a hora | migração 0023, `src/lib/dataDoPost.ts`, `PraFila.tsx`, `SchedulePicker.tsx` | ✅ com teste (`test/sem-data.test.ts`, `test/quando.test.ts`), desde 28/12/2026. Conferido no navegador com a API simulada, em tamanho de iPhone e de computador. Rascunho sem data não aparece no calendário nem no Planejar. Os salvos antes ficaram com a data que tinham: não há como separar as inventadas das escolhidas |
| **Confirmação ao excluir um post**, dizendo que o publicado continua na rede | `ExcluirPostDialog.tsx`, `web/src/lib/excluirPost.ts` | ✅ com teste, desde 28/12/2026. O excluído do Instagram também parou de voltar pela varredura do feed (`test/excluir-post.test.ts`) |
| Painel com pendências, "sai a seguir" e "como foi" | `HomeView.tsx`, `lib/pendencias.tsx` | ✅ — desde 28/12/2026 os números aparecem ao abrir no celular mesmo sem nada pendente nem na fila. Antes os dois blocos vazios ocupavam a tela inteira e "Como foi" ficava escondido abaixo do corte |
| **Barra de navegação embaixo, no celular e no tablet** — Planejar, Painel, Novo, Agenda e Insights; em cima ficam só o logo, as notificações e a conta | `BarraInferior.tsx`, `MenuCriar.tsx`, `lib/telas.ts` | ✅ desde 28/12/2026. O Novo abre Post ou Story. Conferido no navegador com a API simulada, de 360 a 1536px de largura: uma fileira só no cabeçalho com 1 e com 6 contas, a barra some a partir de 1024px, cada destino acende, nada é empurrado nem tapado, e o Story abre a galeria no toque. Não conferido num iPhone de verdade |
| **O app abre no seu perfil** — com Instagram conectado, no Planejar; sem ele, no Painel. O Painel vem em segundo no menu, e o lugar da **próxima peça** abre a grade: tocar nele cria um Reel ou um Post | `telaDeEntrada` em `lib/perfilEscolhido.ts`, `lib/feedDoPerfil.ts`, `GridPlanner.tsx`, `App.tsx` | ✅ com teste a regra de onde abrir e qual perfil mostrar (`test/perfilEscolhido.test.ts`), desde 28/12/2026. Conferido no navegador com a API simulada, em 393 e 360px de largura, em tablet e no computador: abrir, criar um Reel e um Post pela próxima peça, pôr só uma foto, agendar a partir dela, voltar sem buscar o Instagram de novo, Instagram caído, conta nova, conta recém-conectada e servidor fora do ar. Não conferido num iPhone de verdade. **Que abrir no perfil ajude a pessoa a entender o produto mais cedo é uma aposta**: não há medição de uso das telas pra confirmar |
| **Primeiros passos no Painel** — criar a conta, conectar uma rede, agendar o primeiro post | `web/src/lib/primeirosPassos.ts`, `PrimeirosPassos.tsx`, `ja_agendou` em `GET /api/summary` | ✅ com teste (`test/primeirosPassos.test.ts`, `test/summary.test.ts`), desde 28/12/2026. Some sozinho quando não falta nada, e enquanto falta o Painel não diz "Tudo em dia". Quem já agendou alguma vez nunca vê. Post importado não conta como agendado: ele entra sozinho |
| **O que cada rede pede, antes de sair pra ela** | `AntesDeConectarDialog.tsx`, `web/src/lib/permissoes.ts` | ✅ com teste, desde 28/12/2026: `test/permissoes.test.ts` compara as explicações com os escopos que `oauth-urls.ts` manda, então permissão nova sem explicação não passa. Instagram vem primeiro em Conexões. No app de iPhone o texto aparece no Safari, que é onde o consentimento acontece |
| Sino de notificações | `NotificationsBell.tsx` | ✅ |
| **Recorte por rede** | `PostComposer.tsx` | ❌ **defeito conhecido**, ver §6 |

## 3. Métricas

| O que | Onde mora | Estado |
| --- | --- | --- |
| Coleta com cadência crescente (1h, 6h, 1d, 7d) | `src/metrics/cadence.ts` | ✅ |
| Instagram | `src/metrics/instagram.ts` | ✅ |
| YouTube | `src/metrics/youtube.ts` | ✅ |
| TikTok | `src/metrics/tiktok.ts` | ⚠️ só enxerga vídeo público. Com a auditoria aprovada (18/08/2026) os posts passaram a sair `PUBLIC_TO_EVERYONE`, então a consulta deve responder. Ainda não conferido contra um post real |
| Facebook | `src/metrics/facebook.ts` | 🚧 curtidas/comentários vêm dos campos do post; **alcance e demografia devolvem 403** até a Meta aprovar |
| "Quem comenta com você" | `post_comments`, migrações 0015 e 0016 | ✅ |
| Insights por assunto (pilar) | `InsightsView.tsx` | ✅ |
| Importação de histórico | `src/metrics/backfill.ts` | ✅ Instagram e YouTube |
| **Varredura automática do feed** (o que foi postado direto no app entra na medição) | `src/metrics/feedSync.ts`, etapa do `runPoller` | ✅ desde 13/12/2026, conferido em produção: no primeiro minuto depois do deploy a varredura passou pelas três contas de Instagram, registrou o post feito direto no app que faltava numa delas, e no mesmo tique ele foi medido e teve os comentários lidos. Uma conta por tique, cada uma no máximo de hora em hora (`accounts.extra.feed_sync_at`, que o Inspecionar mostra): lê a primeira página de `/media` e registra como publicado importado o que ainda não existe. Ignora o post de menos de 15 minutos (pode ser um nosso ainda sem `external_post_id`). Coberto por teste rodando o cron contra uma Meta falsa (`test/feed-sync.test.ts`). **Conta com token morto não ganha nada com ela**: a varredura passa, a Meta recusa, e o post novo só entra depois de reconectar. Só Instagram — o YouTube tem o mesmo buraco e o mesmo remédio, mas custa duas chamadas por conta |
| Métrica de CANAL do YouTube (inscritos) | `src/metrics/youtube.ts` | ✅ implementada em 06/08/2026 (faltava: era a única rede com coletor de post e sem o de conta) |
| LinkedIn e Pinterest | — | ❌ **sem coletor nenhum**, nem registrados em `metricsFetchers` |

**LinkedIn e Pinterest, em detalhe** (levantado em 06/08/2026):

- **LinkedIn**: pedimos `openid profile w_member_social`, que serve pra publicar e não pra ler
  desempenho. Métrica de post de PERFIL exige a Member Post Analytics API (`memberCreatorPostAnalytics`)
  com escopo `r_member_social` — escopo novo, consentimento novo, e reconexão de todas as contas.
- **Pinterest**: `GET /v5/pins/{pin_id}/analytics` é coberto por `boards:read` + `pins:read`, que
  **já pedimos**. Então é o mais barato dos dois: dá pra implementar sem escopo novo. O que trava é
  outra coisa — os Pins hoje só existem em modo Sandbox (falta Standard Access), então não há
  desempenho real pra ler.

## 4. Inteligência artificial

| O que | Onde mora | Estado |
| --- | --- | --- |
| Sugestão de legenda no tom do histórico | `src/lib/legenda.ts`, `LegendaIA.tsx` | ✅ verificado contra o modelo real |
| Teto diário por dono, com devolução em caso de falha | migração 0018, `UsoIA.tsx` | ✅ com teste |
| Fallback entre modelos (Llama 4 Scout → 3.3 70B) | `src/lib/legenda.ts` | ⚠️ o caminho de fallback nunca disparou de verdade |
| Análise de concorrentes | — | ❌ ver §6 |

Roda no **Workers AI**, não numa API de IA de terceiro, porque a declaração de tratamento de dados
enviada à Meta diz que a Cloudflare é a única operadora. Custo: ~28 Neurons por legenda contra
10.000/dia gratuitos, ou seja ~350 legendas por dia sem custo.

## 5. Conta, acesso e cobrança

| O que | Onde mora | Estado |
| --- | --- | --- |
| Cadastro e login por e-mail e senha | `src/lib/auth-server.ts` (better-auth) | ✅ |
| Isolamento por dono (`owner_id` em toda consulta) | schema + `src/api.ts` | ✅ com teste de isolação |
| Cadastro por convite | `signup_invites`, `SIGNUP_MODE` | ✅ (hoje **aberto**: `SIGNUP_MODE=open` desde 13/08/2026, pelas revisões) |
| Lista de espera | `signup_waitlist`, migração 0017 | ✅ |
| Recuperação de senha por e-mail | `src/lib/email.ts` (Resend) | ✅ |
| **Excluir a conta pelo app** (menu da conta → Configurações → Excluir conta) | `POST /api/profile/excluir`, `src/lib/excluirConta.ts`, `ConfiguracoesView.tsx`, `ExcluirContaDialog.tsx` | ✅ com teste, desde 28/12/2026. Antes era só por e-mail, e a App Store (5.1.1(v)) e o Google Play exigem que a exclusão comece dentro do app — é a primeira peça do app de iPhone. Pede a senha de novo mesmo com a sessão aberta: o `/delete-user` do better-auth apagaria sem senha com sessão de menos de um dia. Apaga o R2 antes do banco (a chave do arquivo não tem o dono, e um arquivo sem a linha de `media_assets` ficaria impossível de achar) e o banco numa transação só. Coberto em `test/excluir-conta.test.ts`: tudo da pessoa some, nada de outra pessoa é tocado, senha errada ou ausente não apaga nada, o upload em partes pela metade é abortado. Conferido no navegador com a API simulada, em tamanho de iPhone e de computador. O e-mail continua como saída pra quem não consegue mais entrar |
| **Instalar como app (PWA)** — "Adicionar à Tela de Início" no iPhone, "Instalar app" no Android e no computador | `web/public/manifest.webmanifest`, `sw.js`, `offline.html`, `icons/` | ⚠️ desde 28/12/2026. Conferido no Chromium (computador e Android emulado) com o build de verdade: o navegador aceita instalar (nenhum erro de instalabilidade), lê o manifesto, o service worker assume a página, e sem rede a navegação mostra a página "Sem conexão" e volta ao app quando a rede volta. O service worker **não guarda o site**, só a página offline: um que guardasse o bundle prenderia a pessoa na versão velha depois de cada publicação. Ícones novos ocupando o quadrado inteiro (o antigo tinha faixas transparentes). **Não conferido num iPhone nem num Android de verdade.** No iPhone, o app instalado tem login separado do Safari (a pessoa entra de novo uma vez), e conectar o YouTube de dentro dele ainda precisa ser testado: o Google recusa login em navegador embutido, e não está confirmado como ele trata o app da tela de início. Notificação push ainda não existe — é o passo seguinte |
| **App de iPhone** (Capacitor carregando o site publicado) — "Abrir no Instagram" no Story do "eu posto no app", aviso no aparelho na hora do Story, Conectar pelo Safari | `web/ios/`, `web/capacitor.config.ts`, `web/src/lib/nativo.ts`, `avisosStory.ts`, `avisosNoAparelho.ts`, `GET /api/app`, `.github/workflows/ios.yml` | ⚠️ desde 28/12/2026, **nunca aberto num iPhone de verdade nem enviado ao TestFlight** (faltam os segredos do App Store Connect, ver README). Coberto por teste: quais avisos marcar (`test/avisosStory.test.ts`: só "eu posto no app" na fila, uma vez por sequência, só o futuro, no máximo 60) e o `GET /api/app` (`test/app-config.test.ts`). Conferido no navegador com um Capacitor falso, em tamanho de iPhone: o painel do Story mostra "Abrir no Instagram" com o Instagram instalado e só "Compartilhar" sem ele, some o "Baixar", o vídeo de 45s avisa do teto de 20s, a chamada nativa leva endereço, ID do app da Meta e a nota, os avisos são marcados (sequência de três = um aviso, rascunho fora) e não duplicam no recarregar, e Conectar abre o Safari na tela de Conexões. Essa conferência pegou um defeito que só aparece no app: o plugin do Capacitor resolvido direto numa Promise. **Compila e abre no simulador**: o workflow App iPhone compila nas máquinas Mac do GitHub (Xcode 26.6), instala num iPhone simulado e o app fica aberto mostrando a tela de entrar do site publicado. A primeira rodada pegou o app fechando ao abrir: o Capacitor exige o caminho inicial (`app`) entre os arquivos locais, e o `scripts/app-shell.mjs` passou a criá-lo; o workflow agora falha se o app não ficar aberto. **O que só o iPhone responde**: se o Instagram abre o editor com a foto e com o vídeo (a chave do vídeo não está no exemplo da Meta), se a nota cola no campo de texto de lá, se o ID do app da Meta é aceito sem cadastro do identificador do app, e se o aviso toca com o app fechado. |
| Avatar do usuário, personalizável (Open Peeps) | `/api/profile/avatar`, `web/src/components/AvatarDialog.tsx` | ✅ com teste |
| Login com Google | — | ❌ decisão adiada até as revisões responderem |
| **Cobrança** | `src/lib/billing.ts` | ❌ **código morto**, ver §6 |

---

## 6. Lacunas, agrupadas pelo que as destrava

### 6.1 Bloqueado por terceiro

| Lacuna | Quem destrava | Consequência hoje |
| --- | --- | --- |
| Alcance e demografia do Facebook | App Review da Meta | os cards de alcance ficam vazios pra Páginas |
| TikTok não publica foto | trabalho nosso, não mais auditoria | com a auditoria aprovada o Photo Mode virou implementável (`/post/publish/content/init/` com `media_type: PHOTO`, no MESMO escopo `video.publish`). Enquanto não entra, `PLATFORM_REQUIRES_MEDIA.tiktok: 'vídeo'` continua no front |
| Pins só em modo Sandbox | Standard Access do Pinterest | exige vídeo demonstrando o fluxo |

### 6.2 Depende só de configuração sua

| Lacuna | O que fazer |
| --- | --- |
| **Pinterest não conecta** | `PINTEREST_CLIENT_ID` e `PINTEREST_CLIENT_SECRET` **não estão gravados em produção**. Desde 28/12/2026 a tela de Conexões não oferece mais o botão: o card diz "Ainda não dá para conectar" (`redes` em `GET /api/app`), e o botão volta sozinho quando os dois segredos forem gravados. Antes, clicar levava a um erro técnico. É a única das cinco redes OAuth sem credencial |
| ~~**Revisor não consegue entrar**~~ | ✅ resolvido em 13/08/2026: `SIGNUP_MODE=open` no `wrangler.toml`, e qualquer um cria conta pelo fluxo normal (testado de ponta a ponta em produção). A conta `revisor.meta@omangue.co` continua existindo, mas deixou de ser o único caminho — ela está vazia, e o revisor precisa percorrer do cadastro à publicação. **Fechar de novo depois das aprovações**: apague a linha e publique |
| Alerta de falha não sai | `ALERT_WEBHOOK_URL` não está gravado; o código existe (`src/lib/notify.ts`) e hoje só registra em log |
| Dashboard sem senha | `DASHBOARD_PASSWORD` não está gravado — decisão deliberada, já que a autenticação por sessão substituiu o gate |

### 6.3 Não construído

| Lacuna | Nota |
| --- | --- |
| **Cobrança** | Não existe: a tabela `subscriptions` **não está em produção** (migração 0008 nunca aplicada) e ninguém cobra nada. O que passou a existir em 13/08/2026 são os **limites sem cobrança**: `FREE_LIMITS` é aplicado em contas conectadas (`/api/connect` — reconectar uma rede que a pessoa já tem não conta, e conta desativada não ocupa vaga) e posts por mês (`POST /api/posts`), com aviso dizendo que a assinatura ainda não saiu — em vez de "assine para liberar", que seria vender uma porta que não abre. Vale só para contas criadas a partir do corte (`LIMITES_DESDE`), porque as duas contas anteriores já usavam muito acima do anunciado e travá-las seria incidente. Quando a cobrança entrar, o corte por data sai junto |
| **Análise de concorrentes** | `business_discovery` exige `instagram_basic`, `instagram_manage_insights` e `pages_read_engagement` — os três já são pedidos hoje. Devolve seguidores, total de posts, curtidas e comentários do concorrente; **não** devolve alcance nem demografia. Adiado pra não acrescentar variável no meio da análise da Meta |
| Foto de perfil real das contas | o `PlatformAvatar` mostra o logo da rede tingido. O TikTok já grava `avatar_url`; as outras redes só passam a gravar quando a conta reconectar |
| Login com Google | resolve a falta de recuperação de conta sem contratar um segundo operador de dados |
| Domínio `atenta.co` | mexe em cinco consoles de plataforma e obriga TODAS as contas conectadas a reconectar |

### 6.4 Auditoria de segurança (06/08/2026)

Quatro lacunas encontradas e **corrigidas**, todas com teste de regressão em
`test/isolation.test.ts` (a última linha é de 28/12/2026, achada depois):

| Lacuna | O que permitia |
| --- | --- |
| `media_asset_id` sem filtro por dono | agendar post com a arte de outro dono, e publicá-la na sua conta (respondia 201) |
| `/api/media/:id/bytes` sem filtro por dono | ler o arquivo de qualquer dono sabendo o uuid |
| multipart `part`/`complete` sem dono | escrever num upload alheio (migração 0019 criou `media_uploads`) |
| Sem freio de força bruta no login | o rate limit do better-auth é inerte no Worker: exige `NODE_ENV=production` e guarda contador em memória de isolate. Confirmado em produção: 8 senhas erradas, nenhum 429 |
| ideia com `media_asset_id` sem filtro por dono (`/api/grid-previews`) | anexar à própria ideia o arquivo de outro dono sabendo o uuid, e receber na resposta o endereço público dele |

Também entraram os cabeçalhos que não existiam: CSP (por hash dos blocos embutidos, ver
`src/lib/csp.ts`), `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` e HSTS.

**O que a auditoria confirmou como correto:** injeção SQL (tudo em placeholder), isolação por dono
nas demais tabelas, CSRF do OAuth, ausência de vazamento de token, XSS, segredos não versionados,
CORS fechado, allowlist de MIME no upload, bucket sem listagem e `npm audit` limpo.

**Ressalva do freio de login:** o binding de rate limit da Cloudflare conta por localização, então
segura o atacante único e não um ataque distribuído. Contra o distribuído o que vale é senha forte
e, adiante, 2FA.

### 6.5 Defeitos conhecidos

| Defeito | Onde | Nota |
| --- | --- | --- |
| **Recorte vale pra todas as redes de uma vez** | `PostComposer.tsx` + `MediaCropDialog.tsx` | com Instagram e Facebook selecionados, recortar pra um aplica o mesmo recorte no outro. Cada rede tem proporção aceita diferente, então a peça sai errada em uma delas. **Relatado e ainda não corrigido** |
| **PNG no Instagram pelo compositor de post** | `src/api.ts` (`ALLOWED_MIME_TYPES`), `src/adapters/instagram.ts` | a referência da Graph API diz que **JPEG é o único formato de imagem** que a publicação aceita, e o upload aceita PNG sem converter. O editor de Story converte; o compositor de post (feed e carrossel) ainda manda o PNG como veio, e a recusa só apareceria na publicação. Nunca exercitado contra a API real — pode ser que a Meta tolere, mas a documentação não promete. O conserto é o do Story (converter no navegador quando o destino inclui Instagram), mais o `validate()` recusar PNG no Instagram |
| Meta usa só a primeira Página | `handleMetaCallback` em `src/worker.ts` | se `/me/accounts` devolver mais de uma Página concedida, as outras são ignoradas |
| ~~Worker duplicado publicando da mesma fila~~ | conta Cloudflare | ✅ não existe mais — conferido pela API em 18/12/2026. Era o `social-scheduler`, criado em 18/08/2026 pelos deploys da `main`, com cron de 1 em 1 minuto e o MESMO D1: publicava da fila com código de agosto, que não conhecia a ordem da sequência de Stories nem o "eu posto no app" (este, ele publicaria sozinho na hora marcada, porque o nosso poller nem disputa o destino). Na conferência ele já tinha sido apagado, e nenhum dos Workers da conta além do `atenta` usa o D1 da fila |
| **Facebook classifica erro sem o status HTTP** | `src/adapters/facebook.ts` | mesmo defeito que o Instagram tinha: joga `Error` com só um `code`, então toda recusa que não casa na tabela vira `retryable` e gasta 5 tentativas (~1h) antes de falhar. O conserto é o mesmo — trocar os `throw` por `apiError()`, que já existe em `src/lib/errors.js`. Não feito junto de propósito: muda o retry de outro adapter, e nenhum dos dois dá pra exercitar contra a API real aqui |
| Popover de sugestão cobre o compositor | `LegendaIA.tsx` | com o modal curto, o popover abre pra cima e tapa mídia e formato. Não impede o uso |
| **Reel de teste: a graduação é adivinhada, não sabida** | `web/src/lib/gridTiles.ts`, `src/api.ts` | o Instagram não avisa quando um Reel de teste gradua (acontece dentro do app, ou sozinho), e não há campo pra consultar. Duas consequências, cada uma com a sua aproximação declarada: (1) a GRADE usa o feed real como autoridade — ausente do feed dentro da janela que a API devolveu (24 itens) = ainda em teste; mais antigo que ela = mostra, porque ali a ausência não prova nada; (2) o LEMBRETE de decidir vive numa janela de 72h a 7 dias, porque não tem como se apagar sozinho ao ser atendido. Nos dois casos o erro possível é aparecer demais, nunca esconder — esconder um post que existe é o defeito do Story com o sinal trocado |
| ~~Instagram "não aparecia" ao conectar~~ | `handleMetaCallback` em `src/worker.ts`, `InstagramAusenteDialog.tsx` | ✅ corrigido em 18/12/2026 — a Página do Facebook é gravada sozinha, e o Instagram só vem se for conta profissional, ligada à Página e liberada na tela do Facebook. Faltando qualquer um dos três, o callback respondia o mesmo redirect de sucesso que o caso bom, o app abria "Conta conectada com sucesso!" e o Instagram simplesmente não estava em Conexões. Uma recusa da Graph na busca do Instagram também virava `{}` calado. Agora o retorno leva `instagram=sem_vinculo|sem_permissao|erro` e o app abre o que conferir, com "Conectar de novo". Pior no plano gratuito: a Página ocupava a única vaga e a segunda tentativa batia em `limite_contas` — reconectar a rede que já se tem deixou de contar como conta nova (o mesmo muro barrava reautenticar o LinkedIn depois dos 60 dias). Coberto em `test/meta-callback.test.ts` e `test/limites.test.ts`; nunca exercitado contra a Graph real |
| ~~Painel preso em "Carregando…" com mais de 100 posts~~ | `getMediaByTargetIds` e `reschedulePosts` em `src/api.ts`, `web/src/store.tsx` | ✅ corrigido em 28/12/2026 — a agenda pede até 300 destinos e buscava as mídias com um `?` por id, mas o D1 recusa consulta com mais de 100 parâmetros. Quem importou um Instagram grande recebia 500 em `/api/state` em toda tela: o Painel não saía de "Carregando…" e Conexões parecia não ter conta nenhuma, o que levava a conectar de novo o que já estava conectado. A lista agora vai como um parâmetro só (`json_each`), e falha ao carregar aparece escrita na tela. **Nunca monte `in (?, ?, …)` com um item por linha de resultado.** Regressão em `test/muitos-posts.test.ts`, com 239 posts |
| Conectar um perfil da Meta derrubava o outro, em silêncio | `src/lib/metaAcesso.ts`, `handleMetaCallback`, `AcessoPerdidoDialog.tsx` | ⚠️ corrigido em 28/12/2026, **não exercitado contra a Graph real**. A seleção de Páginas do Facebook substitui a anterior: quem voltava pra conectar o segundo perfil e marcava só ele perdia o primeiro, que seguia como "Conectada" sem trazer nada, porque a coleta descartava a recusa. Visto em produção: dois pares conectados com 1 minuto de diferença, e só o segundo voltou a ser lido; as mesmas quatro contas ficaram sem leitura de 04/08 a 18/12/2026 sem aviso nenhum. Agora a volta do consentimento confere as que não vieram e abre o aviso, e a coleta marca `needs_reauth` em recusa definitiva. O código que a Meta devolve nesse caso é o **190**, visto em produção no par que tinha sido cortado; a última recusa fica em `extra.recusa_meta`. Coberto em `test/meta-acesso.test.ts` |
| Colab publicada por outro perfil não aparecia no Planejar | `fetchInstagramColabs` em `src/api.ts` | ✅ corrigido em 28/12/2026 e conferido em produção no mesmo dia: a Meta entregou 10 colabs num perfil e 6 noutro, com o token de Página que já usamos. A grade era montada só com `/media`, que é o que a conta PUBLICOU; a colab aceita ocupa lugar no perfil do app e aqui faltava, deslocando todo o resto. Agora o feed soma o `/collaborative_media`, no mesmo `instagram_basic`. Se a Meta recusar, a grade segue como antes e o código fica em `extra.colabs`, que o Inspecionar mostra. Coberto em `test/feed-profile.test.ts`. **Colab continua fora dos Insights**: a varredura do feed só registra o que a conta publicou |
| Post fixado aparece na data dele | `web/src/lib/gridTiles.ts` | no app, até três posts fixados ficam no topo do perfil; a API da Meta não tem campo que diga quais são, então na grade do Planejar eles ficam na posição da data |
| Dois logins não conseguiam ter a mesma conta de rede | migração 0022, `falhaRedirect` em `src/worker.ts`, `ConexaoFalhouDialog.tsx` | ✅ corrigido em 28/12/2026 e conferido em produção no mesmo dia: um segundo login conectou o mesmo Instagram e a mesma Página pela Meta de verdade, com a conta do primeiro login intacta. O `unique (platform, external_account_id)` valia pro banco inteiro: quem conectava uma conta que já estava em outro login autorizava tudo e voltava pra uma página em branco com "UNIQUE constraint failed", sem conta e sem botão. Agora a unicidade é por dono, e a conta existe nos dois logins com token, posts e métricas separados; desconectar num não mexe no outro. O mesmo valia, calado, pro id de comentário (`post_comments`), que descartaria os do segundo login. A 0022 não reconstrói `accounts`: renomeia e esvazia a coluna presa à trava antiga (`external_account_id_antigo`, sempre nula). E nenhuma falha depois de autorizar aparece crua: volta pro app com o motivo e "Conectar de novo", e o detalhe vai pro log. Continua crua só a recusa da própria rede (quem cancela na tela dela). Coberto em `test/conta-em-dois-logins.test.ts` |
| ~~Rascunho sem hora virava "amanhã, 9h"~~ | `src/lib/dataDoPost.ts`, `queueTarget` em `src/api.ts` | ✅ corrigido em 28/12/2026 — o compositor inventava a data, a tela a mostrava como escolhida, e "p/ fila" a aceitava com um clique; se já tivesse passado, o post saía no minuto seguinte. Junto saíram dois vizinhos: conta acrescentada a um rascunho ia sozinha pra fila, e "Salvar como rascunho" na edição de um post da fila não tirava ele de lá. Regressão em `test/sem-data.test.ts` |
| ~~Seletor de data ignorava a data do post~~ | `SchedulePicker.tsx` | ✅ corrigido em 28/12/2026 — lia a data uma vez só, na primeira montagem, e editar um post de 31/12 às 15:30 abria em hoje, sem hora |
| ~~Editor fechado alcançável pelo teclado~~ | `ComposerModal` em `App.tsx` | ✅ corrigido em 28/12/2026 com `inert` — o formulário inteiro continuava na ordem do Tab e no leitor de tela, invisível. Aberto, agora recebe o foco e o devolve ao fechar |
| Arrastar ainda não funcionava no **iPhone** | `web/src/lib/usePressDrag.ts`, `web/src/index.css` | ⚠️ corrigido em 18/12/2026, **ainda não conferido num iPhone de verdade**. A correção de 08/09 foi verificada no Chromium com toque simulado, que não tem os gestos do iOS: segurar o dedo numa peça `draggable` levanta o arraste do sistema, e numa imagem abre o menu de salvar/copiar — os dois cancelam o toque logo depois do "pegou". Desde 28/12/2026 nenhuma peça usa o `draggable` nativo, e elas desligam o menu da imagem e a seleção de texto. Conferido no Chromium como iPhone (nenhuma peça `draggable`, segurar-e-arrastar reordena, soltar não abre o detalhe) e no desktop (arraste de mouse intacto) |
| ~~Editar pela grade apagava o post das outras redes~~ | `PostComposer.tsx`, `listPosts` em `src/api.ts` | ✅ corrigido em 28/12/2026 — o Planejar lista só os destinos daquele Instagram, e a Agenda só os do filtro ligado. O editor abria com o que a lista tinha, e salvar refaz os destinos a partir dele: editar pela grade um post de Instagram e Facebook tirava o do Facebook, sem nada na tela dizendo. Agora o editor busca o post inteiro antes de abrir, e avisa na hora se uma das redes já publicou. Regressão em `test/post-inteiro.test.ts` |
| ~~Avisos empilhados no topo, tapando a barra do perfil~~ | `web/src/lib/aviso.ts`, `tempoDoAviso.ts`, `sonner.tsx`, `GridPlanner.tsx` | ✅ corrigido em 28/12/2026 — cada vez que uma peça era solta num publicado nascia mais um aviso, no topo da tela, e três deles cobriam o @ e o Desfazer. Agora há um por vez, embaixo, de 6 a 10 segundos conforme o texto; erro fica até a pessoa fechar (antes sumia em 4 segundos, como o resto). Na grade não há aviso nenhum: os publicados se apagam durante o arraste e a própria peça diz "Fica antes dos publicados". Erro de editor e de login foi pra dentro do formulário. Junto saiu um vizinho: na importação de histórico, a rede cair no meio deixava "Importando…" na tela pra sempre. Tempo com teste (`test/tempoDoAviso.test.ts`); o resto conferido no navegador com a API simulada, em tamanho de iPhone e de computador. **Não conferido num iPhone de verdade** |
| ~~Ideia presa atrás de um post publicado~~ | `web/src/lib/gridTiles.ts`, `gridOrder.ts`, `reschedulePosts` em `src/api.ts` | ✅ corrigido em 28/12/2026 — a ideia ocupava na grade a data em que foi anotada, então todo post publicado depois a empurrava pra trás, e arrastá-la de volta dava "o publicado é âncora". Agora o que vai sair fica sempre na frente do que já saiu, e soltar num publicado encosta a peça nele. Junto saíram dois vizinhos: a ideia que já virou post aparecia duas vezes na grade, e trocar de lugar com um rascunho vencido passava a data dele pra um post da fila, que sairia no minuto seguinte (o servidor agora recusa). Regressão em `test/gridTiles.test.ts`, `test/gridOrder.test.ts` e `test/sem-data.test.ts`. Arraste conferido no navegador com a API simulada, por toque e por mouse |
| ~~Arrastar não funcionava no celular~~ | `web/src/lib/usePressDrag.ts` | ✅ corrigido em 08/09/2026 — o arraste era HTML5 drag-and-drop, que **não dispara a partir do dedo** em navegador nenhum de celular. A grade do Planejar dizia "arraste para reordenar" e no telefone o dedo só rolava a página; a fila de mídia do compositor tinha o mesmo defeito. Agora o toque tem caminho próprio: pressionar e segurar (200ms desde 28/12/2026) pega a peça, arrastar move, soltar aplica — mesma matemática de reordenação dos dois casos. Verificado com eventos de toque reais (CDP `Input.dispatchTouchEvent`) na grade e na fila de mídia: pega, marca o destino, chama o `reschedule`, e não abre o detalhe ao soltar |
| ~~Filtro da Agenda apagava as âncoras da grade~~ | `App.tsx`, `GridPlanner.tsx` | ✅ corrigido em 08/09/2026 — enquanto o Grid IG era a 4ª aba da Agenda, ele recebia a mesma lista de posts das outras três, e `filters.status`/`filters.platform` vão pra QUERY do servidor. Filtrar por "rascunho" apagava os PUBLICADOS, que são justamente as âncoras contra as quais se planeja; filtrar por outra rede esvaziava a grade. O botão de Filtros ficava na mesma fileira das abas, apagado, sem dizer que estava ligado. Agora a tela é destino próprio (**Planejar**) e busca os próprios posts: Instagram, todos os status |
| ~~Capa em branco em tudo que já foi publicado~~ | `src/lib/csp.ts` | ✅ corrigido em 08/09/2026 — o Grid IG virava um tabuleiro de quadrados cinzas e os Insights perdiam as miniaturas. A capa dessas peças vem do FEED AO VIVO da rede (única que existe depois do purge de 30 dias, e a única que existe SEMPRE pro post importado do histórico, que nunca teve arquivo nosso), e o `img-src` da CSP que entrou em 26/08 só listava a nossa origem e o R2. Sintoma exato de bloqueio de CSP: nada quebra, nada reclama na tela, a imagem só não vem. Regressão coberta em `test/csp.test.ts`, que checa a diretiva E que ela chega na resposta do SPA |
| ~~Story ocupava quadrado na grade do Instagram~~ | `web/src/lib/gridTiles.ts` | ✅ corrigido — a montagem da grade filtrava por rede e por status, nunca por formato, então um Story publicado virava âncora imóvel no meio do feed planejado (e um agendado entrava na permutação de horários do arrastar). Story nunca aparece no perfil. Regressão coberta em `test/gridTiles.test.ts` |
| ~~Insights parado pra quem posta direto no app~~ | `src/metrics/feedSync.ts` | ✅ corrigido em 11/12/2026 — a coleta só mede o que existe em `post_targets`, e post feito no app do Instagram só entrava pelo botão "Importar histórico". Pra quem alterna entre agendar aqui e postar no celular, os números paravam no dia da última importação. Agora a varredura automática do feed registra o que é novo (ver §3) |
| ~~Comentário de post novo nunca era lido~~ | `stepCollectComments` em `src/worker.ts` | ✅ corrigido em 11/12/2026 — a migração 0016 marcou os publicados de então como "devidos agora" e deixou o post NOVO nascer com `next_comments_at` nulo, que o próprio comentário dela descreve como "entra na fila". Mas a consulta exigia `is not null`, e nada preenchia a coluna na publicação: desde 04/08/2026 nenhum post publicado (nem importado) teve comentário lido, e "Quem comenta com você" parou naquele dia. Nulo agora é "devido agora", como já era pra métrica. Regressão em `test/feed-sync.test.ts`; em produção, o primeiro post novo depois do deploy (13/12/2026) teve os comentários lidos no mesmo minuto |
| ~~Post importado contava no teto do plano gratuito~~ | `postsNoMes` em `src/api.ts` | ✅ corrigido em 11/12/2026 — o teto contava toda linha de `scheduled_posts` do mês, e a importação de histórico grava até centenas de uma vez: quem importava ficava sem poder agendar até virar o mês. Com a varredura automática ficaria pior (todo post feito no app contaria). Importado (`options.imported`) não conta mais. Regressão em `test/limites.test.ts` |

### 6.6 Épicos pra decidir

Trabalho grande que depende de uma decisão antes de virar código.

**Plano grátis, limites e assinatura** — adiado em 28/12/2026. Nada muda no app nem na landing até a
decisão.

Como está hoje:

| O que a landing diz do grátis | O que o app faz |
| --- | --- |
| 1 conta conectada | barra a segunda **rede**, não a segunda conta. Quem tem um Instagram conecta quantos Instagrams e Páginas quiser, porque o `/api/connect` não distingue reconectar de somar. E Instagram e Página, que entram juntos, aparecem como 2 contas |
| 5 posts por mês | aplica (`POST /api/posts`) |
| 30 dias de métricas | não aplica: `metricsHistoryDays` existe em `src/lib/billing.ts` e ninguém lê |
| pilares e "quem comenta com você" só no Pro | libera pra todo mundo |

Os limites só valem pra conta criada desde 13/08/2026 (`LIMITES_DESDE`).

O que decidir, nesta ordem (uma resposta muda a seguinte):

1. **O que o limite conta**: conta, rede ou marca. Sugestão em aberto: **uma marca**, que é um Instagram e
   a Página do Facebook ligada a ele. Assim o par da Meta, que não dá pra conectar separado, não gasta
   duas vagas. Falta dizer o que é uma marca pra quem só tem TikTok ou YouTube.
2. **Quem já passou do limite novo**: mantém o que tem, ou escolhe o que fica.
3. **O que fica só no Pro**, já que hoje métricas, pilares e comentários estão liberados. E o espaço pra
   arquivos: são 5 GB pra todo mundo, e a landing anuncia 20 GB no Pro.
4. **Quando abrir a assinatura**, com que meio de pagamento, e se o teste de 7 dias volta.

O que entra depois da decisão:

- a mesma regra escrita na landing, em Conexões e no Painel, e aplicada no `/api/connect`;
- uma tela com o plano, o uso do mês e o que acontece no limite;
- ao bater no limite, o que se ganha e quanto custa, sem perder o rascunho;
- a cobrança em si (§6.3).

Pronto quando: uma pessoa nova sabe dizer, só lendo a tela, quantas contas pode conectar de graça e o
que acontece quando tenta passar disso.

---

## 7. O que eu conferiria primeiro

Em ordem de risco, não de esforço:

1. **Cobrança.** Continua não existindo. Desde 28/12/2026 a landing não oferece mais o que não há: saíram
   "Mais escolhido" e "Testar 7 dias grátis", e o Pro mostra o preço dizendo que a assinatura ainda não
   abriu. A regra do gratuito ainda não é a mesma na landing e no app; a decisão foi adiada e está em §6.6.
2. **Pinterest sem credencial.** A rede aparece em Conexões dizendo que ainda não dá para conectar, e a
   landing a anuncia como as outras.
3. **Acesso do revisor.** Sem isso, o material do App Review não chega a ser avaliado.
4. **Carrossel nunca publicado.** Quatro caminhos de código escritos a partir da documentação. O do
   Instagram cria os containers-filho e o pai numa tacada só, sem esperar o processamento de cada
   filho, e é justamente onde carrossel com vídeo tende a falhar.
5. **Recorte por rede.** Produz peça publicada errada, em silêncio.
