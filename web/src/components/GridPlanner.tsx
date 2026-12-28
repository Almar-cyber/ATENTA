import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarPlus, Clapperboard, Grid3x3, HelpCircle, ImagePlus, ImageIcon, Layers, Lightbulb, Loader2, PenLine, Plus, Undo2, X } from 'lucide-react';
import { aviso } from '@/lib/aviso';
import type { Account, GridPreview, Post, Target } from '@/lib/types';
import { ALLOWED_MIME_TYPES, isVideoMime } from '@/lib/platforms';
import { fmtDateTime } from '@/lib/format';
import { readMediaMetadata } from '@/lib/mediaMetadata';
import { requestCompose, requestEdit, requestPrefill, requestPrefillMedia, requestStory } from '@/lib/composer-bus';
import {
  createGridPreview,
  deleteGridPreview,
  getGridPreviews,
  getPosts,
  reschedule,
  updateGridPreview,
  uploadMedia,
} from '@/lib/api';
import { videoPosterUrl } from '@/lib/useMediaUrl';
import { aplicarPlano, destinoDaPeca, planGridOrder, moveItem } from '@/lib/gridOrder';
import { usePressDrag } from '@/lib/usePressDrag';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { buildReelTiles, buildTiles } from '@/lib/gridTiles';
import type { Tile } from '@/lib/gridTiles';
import { linkDaPeca } from '@/lib/opcoesDaPeca';
import type { Opcao } from '@/lib/opcoesDaPeca';
import { useFeedDoPerfil } from '@/lib/feedDoPerfil';
import { lembrarPerfil, perfilDaVez, perfilLembrado } from '@/lib/perfilEscolhido';
import { montarAnel } from '@/lib/storyRing';
import type { Movable } from '@/lib/gridOrder';
import { useScheduler } from '@/store';
import { IdeaSidebar } from './IdeaSidebar';
import { InstagramProfileHeader } from './InstagramProfileHeader';
import { PerfilSemConta } from './PerfilSemConta';
import { PecaGrande } from './PecaGrande';
import type { PecaAberta } from './PecaGrande';
import { useExcluirPost } from './ExcluirPostDialog';
import { useMandarPraFila } from './PraFila';
import type { FormatoCriar } from './InstagramProfileHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ViewHeader } from '@/components/ui/view-header';
import { EmptyState } from '@/components/ui/empty-state';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { DialogSelection } from './PostDialog';

const HOUR_MS = 3_600_000;

/** O que a peça diz enquanto está sobre um publicado. Já foi um aviso no topo da tela, depois de soltar:
 *  chegava tarde, tapava a barra do perfil e se empilhava a cada tentativa. */
const MOTIVO_DO_PUBLICADO = 'Fica antes dos publicados';

export function GridPlanner({
  onOpen,
  onOpenConnections,
  onAgenda,
  onInsights,
}: {
  onOpen: (s: DialogSelection) => void;
  onOpenConnections: () => void;
  onAgenda: () => void;
  onInsights: () => void;
}) {
  const { reload, accounts, posts: postsDoStore, loading, erro } = useScheduler();

  // A CONTA DESTA GRADE. Uma grade é um PERFIL — mostrar dois Instagons no mesmo quadriculado
  // desenharia um feed que nenhum dos dois vai ter. Quando há mais de um, a escolha vira um Select
  // no cabeçalho; com um só, ele nem aparece.
  const igAccounts = useMemo(
    () => accounts.filter((a) => a.platform === 'instagram' && a.status === 'active'),
    [accounts]
  );
  const [contaId, setContaId] = useState<string>(perfilLembrado);
  // `undefined` = nenhum Instagram ativo. A conta desativada (desconectada, só pelo histórico) não conta
  // como caída: ali foi a pessoa que quis.
  const igAccount: Account | undefined = perfilDaVez(accounts, contaId);
  const caiu = accounts.some((a) => a.platform === 'instagram' && a.status === 'needs_reauth');

  // OS POSTS SÃO BUSCADOS AQUI, e não recebidos da Agenda. Os filtros da Agenda (status e
  // plataforma) vão pra QUERY do servidor, então a lista do store chega já cortada por eles — e a
  // grade lida com isso da pior forma possível: filtrar por "rascunho" apagava os PUBLICADOS, que
  // são justamente as âncoras contra as quais se planeja. Enquanto isto era uma aba da Agenda o
  // filtro ficava na mesma fileira, apagado, sem dizer que estava ligado. Aqui a grade é dona do
  // que mostra: Instagram, todos os status.
  // `null` = ainda não chegou, que é diferente de "não tem": é o que segura o lugar da próxima peça.
  const [posts, setPosts] = useState<Post[] | null>(null);
  // ARRASTAR MUDA A TELA NA HORA E GRAVA POR TRÁS. Uma resposta pedida antes do arraste traria a ordem
  // antiga de volta por um instante: `rodada` muda a cada arranjo, e resposta de outra rodada, ou que chega
  // com gravação pendente, é jogada fora. Quem termina de gravar busca de novo.
  const rodada = useRef(0);
  const gravando = useRef(0);
  const filaDeGravacao = useRef<Promise<void>>(Promise.resolve());
  const refreshPosts = useCallback(async () => {
    const minha = rodada.current;
    const r = await getPosts({ platform: 'instagram' });
    if (minha === rodada.current && !gravando.current) setPosts(r.posts ?? []);
  }, []);
  // `postsDoStore` na dependência é de propósito, e não é a lista que a grade usa: a identidade
  // dela muda a cada poll do store (60s, pausado com a aba oculta) e a cada mutação de qualquer
  // tela, então isto reaproveita aquele relógio em vez de criar um segundo aqui.
  useEffect(() => {
    refreshPosts().catch((e) => console.error(e));
  }, [refreshPosts, postsDoStore]);

  // Feed real do perfil, buscado ao vivo: é o que permite planejar a estética contra o que já existe.
  // O perfil (foto, nome, números) vem na MESMA resposta: `undefined` enquanto busca, `null` se a
  // Meta não respondeu — ver InstagramProfileHeader.
  const { items: feed, profile, erro: feedError } = useFeedDoPerfil(igAccount?.id);

  const [ideiasBuscadas, setPreviews] = useState<GridPreview[] | null>(null);
  const previews = useMemo(() => ideiasBuscadas ?? [], [ideiasBuscadas]);
  const refreshPreviews = useCallback(async () => {
    const minha = rodada.current;
    const r = await getGridPreviews('instagram');
    if (minha === rodada.current && !gravando.current) setPreviews(r.previews ?? []);
  }, []);
  useEffect(() => {
    refreshPreviews().catch((e) => console.error(e));
  }, [refreshPreviews]);

  const [adding, setAdding] = useState(false);
  // Abaixo do `lg` as ideias são uma ABA do perfil; dali pra cima, um card ao lado. É um hook e não
  // `hidden lg:block` porque a lista tem estado (o campo de texto, o input de arquivo): esconder
  // por CSS deixaria duas cópias vivas, cada uma com o seu.
  const largo = useMediaQuery('(min-width: 1024px)');
  // `null` até a pessoa escolher. Sem conta, no celular, a porta é a aba Ideias: a grade ainda não tem o
  // perfil pra mostrar, e escrever uma ideia é o que dá pra fazer já.
  const [aba, setAba] = useState<'grade' | 'reels' | 'ideias' | null>(null);
  // Do `lg` pra cima não existe aba Ideias (elas estão no card ao lado): quem estava nela ao
  // alargar a janela cai na Grade em vez de num perfil sem conteúdo embaixo das abas.
  const abaEscolhida = aba ?? (igAccount ? 'grade' : 'ideias');
  const abaAtual = (largo && abaEscolhida === 'ideias') || (!igAccount && abaEscolhida === 'reels') ? 'grade' : abaEscolhida;
  const [undo, setUndo] = useState<Movable[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Só os destinos da conta escolhida chegam na montagem: `buildTiles` filtra por REDE, não por
  // conta — com dois Instagrams, os dois perfis caíam no mesmo quadriculado.
  const postsDaConta = useMemo(() => {
    // Sem perfil não há de quem mostrar post: a grade fica só com as ideias.
    if (!igAccount) return [];
    const out: Post[] = [];
    for (const post of posts ?? []) {
      const targets = post.targets.filter((t) => t.account_id === igAccount.id);
      if (targets.length) out.push({ ...post, targets });
    }
    return out;
  }, [posts, igAccount?.id]);
  const tiles = useMemo(() => buildTiles(postsDaConta, feed, previews), [postsDaConta, feed, previews]);
  const reelTiles = useMemo(() => buildReelTiles(postsDaConta, feed), [postsDaConta, feed]);
  // O LUGAR DA PRÓXIMA PEÇA, na frente de tudo quando nada novo está planejado. Sem ele, um perfil sem
  // agenda fica igual ao próprio Instagram, e a tela não diz o que se faz aqui. Se o topo já é algo que
  // ainda vai sair, ele fala por si. Só depois que a agenda e as ideias chegaram, senão o lugar
  // apareceria e sumiria em toda visita.
  const mostraProxima = !!igAccount && !!posts && !!ideiasBuscadas && !tiles[0]?.movable;
  const buscandoFeed = !!igAccount && profile === undefined;
  // Os Stories que a grade descarta (Story nunca ocupa quadrado) viram o anel da foto. Mesma lista,
  // então o anel acompanha o poll da grade sem buscar nada a mais. O relógio é o do recálculo: o
  // anel só muda de verdade quando a lista muda, e ela é rebuscada a cada poll.
  const anel = useMemo(
    () => montarAnel(postsDaConta, igAccount?.id ?? '', Date.now()),
    [postsDaConta, igAccount?.id]
  );
  const movableTiles = useMemo(() => tiles.filter((t) => t.movable), [tiles]);
  const movable: Movable[] = useMemo(
    () => movableTiles.map((t) => ({ id: t.domainId, kind: t.kind === 'preview' ? 'preview' : 'post', at: t.at })),
    [movableTiles]
  );

  // Um arranjo novo: os posts só permutam entre si os horários que já tinham (é o servidor que faz isso, em
  // /api/posts/reschedule); as ideias, que não têm horário de publicação, só recebem um `sort_at`
  // interpolado entre os vizinhos.
  //
  // A tela muda JÁ, com o mesmo plano que vai pro servidor. Antes ela esperava a gravação e mais três
  // buscas, e a peça solta voltava pro lugar antigo por um ou dois segundos antes de ir pro novo.
  function applyArrangement(next: Movable[], snapshot: Movable[] | null) {
    const horaAtual = new Map((posts ?? []).map((p) => [p.id, p.scheduled_for]));
    const lugarAtual = new Map(previews.map((p) => [p.id, p.sort_at]));
    // O Desfazer guarda um arranjo de antes: vale a ORDEM dele, com os horários de agora, e sem o que saiu.
    const agora = next.flatMap((m) => {
      const at = (m.kind === 'post' ? horaAtual : lugarAtual).get(m.id);
      return at === undefined ? [] : [{ ...m, at }];
    });
    const plan = planGridOrder(agora);
    const mudouHorario = plan.postOrder.some((id) => plan.postAt[id] !== horaAtual.get(id));
    const mudaram = Object.entries(plan.previewAt).filter(([id, at]) => lugarAtual.get(id) !== at);

    const antes = { posts, ideias: ideiasBuscadas, undo };
    const depois = aplicarPlano(posts ?? [], previews, plan);
    rodada.current++;
    gravando.current++;
    if (posts) setPosts(depois.posts);
    if (ideiasBuscadas) setPreviews(depois.ideias);
    setUndo(snapshot);

    // Uma gravação de cada vez, na ordem dos arrastes: duas trocas ao mesmo tempo no servidor poderiam
    // terminar com a primeira valendo.
    filaDeGravacao.current = filaDeGravacao.current.then(async () => {
      try {
        // A grade é mais-novo-primeiro e o servidor dá o horário mais cedo ao primeiro id — daí o reverse.
        if (mudouHorario) await reschedule(plan.postOrder.slice().reverse());
        await Promise.all(mudaram.map(([id, at]) => updateGridPreview(id, { sort_at: at })));
        // Sem aviso de sucesso: a ordem nova já está na tela, e o Desfazer acende na barra.
      } catch (err) {
        // Não gravou, então a tela não pode dizer que gravou. Com outro arraste esperando a vez, quem acerta
        // a tela é a busca do fim.
        if (gravando.current === 1) {
          setPosts(antes.posts);
          setPreviews(antes.ideias);
          setUndo(antes.undo);
        }
        aviso.erro(err);
      } finally {
        gravando.current--;
      }
      // O `reload` renova o store, e é a mudança dele que rebusca os posts daqui.
      if (!gravando.current) await Promise.all([reload(), refreshPreviews()]).catch((e) => console.error(e));
    });
  }

  function mover(fromKey: string, toKey: string): boolean {
    const destino = destinoDaPeca(movableTiles.map((t) => t.key), fromKey, toKey);
    // Só acontece ao soltar num publicado a peça que já é a mais perto dele. Quem explica é o próprio
    // arraste, antes de soltar (`MOTIVO_DO_PUBLICADO`): a peça volta e não há mais o que dizer.
    if (!destino) return false;
    applyArrangement(moveItem(movable, destino.de, destino.pra), movable);
    return true;
  }
  // SEGURAR PARADO abre a peça grande, com o que dá pra fazer com ela (ver PecaGrande). Mexeu, volta a ser
  // arraste. Vale também pro publicado, que não se move, e pra aba Reels, que não reordena.
  const [grande, setGrande] = useState<PecaAberta | null>(null);
  const [grandeAberta, setGrandeAberta] = useState(false);
  function abrirGrande(key: string, el: HTMLElement) {
    const tile = [...tiles, ...reelTiles].find((t) => t.key === key);
    if (!tile) return null;
    const { left, top, width, height } = el.getBoundingClientRect();
    setGrande({ tile, caixa: { left, top, width, height } });
    setGrandeAberta(true);
    return () => setGrandeAberta(false);
  }
  const arraste = usePressDrag(mover, { motivoDaFixa: MOTIVO_DO_PUBLICADO, aoSegurar: abrirGrande });
  const segurarNosReels = usePressDrag(() => false, { aoSegurar: abrirGrande });
  const { mandar, seletor } = useMandarPraFila();
  const { excluir, confirmacao } = useExcluirPost();

  function fazer(opcao: Opcao, tile: Tile) {
    setGrandeAberta(false);
    if (opcao === 'instagram') {
      const link = linkDaPeca(tile);
      if (link) window.open(link, '_blank', 'noopener,noreferrer');
      return;
    }
    if (tile.kind === 'preview') {
      if (opcao === 'agendar') onSchedulePreview(tile.preview);
      else if (opcao === 'remover') void onRemovePreview(tile.preview);
      return;
    }
    if (tile.kind !== 'post') return;
    const { post, target } = tile;
    if (opcao === 'editar') requestEdit({ post });
    else if (opcao === 'duplicar') requestPrefill({ post, target });
    else if (opcao === 'fila') mandar(post, target);
    else if (opcao === 'excluir') excluir(post, target);
  }
  // O motion anima as peças quando a ORDEM muda (Desfazer, ideia nova), e só mede a página nesses momentos:
  // sem isto ele mediria todas a cada render. Durante o arraste quem move é o `usePressDrag`.
  const ordemNaTela = `${mostraProxima}|${tiles.map((t) => t.key).join('|')}`;

  async function onAddPreviews(files: FileList | null) {
    if (!files?.length) return;
    const accepted = Array.from(files).filter((f) => ALLOWED_MIME_TYPES.includes(f.type));
    const rejected = Array.from(files).filter((f) => !ALLOWED_MIME_TYPES.includes(f.type));
    if (rejected.length) {
      aviso.erro(`Formato não suportado: ${rejected.map((f) => f.name).join(', ')} — use JPEG, PNG, MP4 ou MOV.`);
    }
    if (!accepted.length) return;

    // Entra no topo da grade (mais novo primeiro), sem encostar em horário de post nenhum.
    const topAt = tiles.length ? Date.parse(tiles[0].at) : Date.now();
    const base = Math.max(topAt, Date.now()) + HOUR_MS;

    setAdding(true);
    try {
      for (let i = 0; i < accepted.length; i++) {
        const file = accepted[i];
        const meta = await readMediaMetadata(file);
        const uploaded = await uploadMedia(file, meta);
        await createGridPreview({
          platform: 'instagram',
          media_asset_id: uploaded.id,
          sort_at: new Date(base + (accepted.length - i) * HOUR_MS).toISOString(),
        });
      }
      await refreshPreviews();
      // Dá pra pôr foto com qualquer aba aberta (o ícone é na barra do topo): mostra onde ela foi parar.
      setAba('grade');
      aviso.ok(accepted.length > 1 ? `${accepted.length} ideias na grade.` : 'Ideia na grade.');
    } catch (err) {
      aviso.erro(err);
    } finally {
      setAdding(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function onRemovePreview(preview: GridPreview) {
    try {
      await deleteGridPreview(preview.id);
      await refreshPreviews();
    } catch (err) {
      aviso.erro(err);
    }
  }

  // Uma ideia só de texto não tem mídia pra levar pro compositor — o que ela leva é a NOTA, que
  // vira o rascunho da legenda. Sem isso, agendar uma ideia escrita abriria o compositor vazio e a
  // pessoa teria que copiar o próprio texto de volta na mão.
  function onSchedulePreview(preview: GridPreview) {
    requestPrefillMedia({
      body: preview.note ?? undefined,
      tagId: preview.tag_id,
      media: preview.media_asset_id
        ? {
            assetId: preview.media_asset_id,
            name: 'ideia',
            mime_type: preview.mime_type ?? 'image/jpeg',
            public_url: preview.public_url,
            width: preview.width ?? undefined,
            height: preview.height ?? undefined,
          }
        : undefined,
    });
  }

  // Tocar na foto do perfil (ou no + da aba Reels) abre o compositor já com ESTA conta e o formato.
  // Story é diferente: abre a galeria no mesmo toque, como no app (ver `requestStory`). Por isso a
  // chamada é síncrona aqui dentro do gesto — um `await` antes dela e o seletor não abre.
  function criar(format: FormatoCriar) {
    if (!igAccount) return;
    if (format === 'story') requestStory({ accountId: igAccount.id });
    else requestCompose({ accountId: igAccount.id, format });
  }

  // A GRADE, montada uma vez e posta onde a aba mandar.
  const grade = (
    <>
    <div ref={arraste.containerRef} className="grid grid-cols-3 gap-0.5" aria-busy={buscandoFeed}>
      {mostraProxima && (
        <MenuDaPeca onCriar={criar} onFoto={() => fileRef.current?.click()}>
          <button
            type="button"
            disabled={adding}
            className="grid aspect-[3/4] place-items-center border-2 border-dashed border-brand bg-primary/25 outline-none transition-colors hover:bg-primary/50 focus-visible:bg-primary/50 data-[state=open]:bg-primary/50"
          >
            <span className="text-center text-sm font-semibold leading-tight">
              {adding ? <Loader2 className="mx-auto mb-1 size-6 animate-spin" /> : <Plus className="mx-auto mb-1 size-6" />}
              próxima
              <br />
              peça
            </span>
          </button>
        </MenuDaPeca>
      )}
      {tiles.map((tile) => {
        if (tile.kind === 'preview') {
          const { preview } = tile;
          return (
            <motion.div
              layout
              layoutDependency={ordemNaTela}
              key={tile.key}
              {...arraste.itemProps(tile.key, tile.movable)}
              className="group relative aspect-[3/4] cursor-grab overflow-hidden border-2 border-dashed border-brand bg-muted"
            >
              {preview.public_url ? (
                isVideoMime(preview.mime_type) ? (
                  <video src={videoPosterUrl(preview.public_url)} muted preload="metadata" className="size-full object-cover" />
                ) : (
                  <img src={preview.public_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                )
              ) : (
                <div className="grid size-full place-items-center text-muted-foreground">
                  <ImageIcon className="size-5" />
                </div>
              )}
              <span className="absolute left-1 top-1 rounded-md bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
                ideia
              </span>
              {/* No toque não existe hover: os botões ficavam invisíveis e respondendo, e um toque no pé
                  da ideia podia removê-la. Lá fica à vista só o Agendar; remover é segurando a peça. */}
              <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 bg-gradient-to-t from-black/70 to-transparent px-1 pb-1 pt-4 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                <button
                  type="button"
                  title="Agendar esta mídia"
                  onClick={() => onSchedulePreview(preview)}
                  className="flex items-center gap-1 rounded-md bg-white/90 p-1 text-xs font-semibold text-foreground hover:bg-white pointer-coarse:min-h-8 pointer-coarse:px-2"
                >
                  <CalendarPlus className="size-3.5" />
                  <span className="sr-only pointer-coarse:not-sr-only">Agendar</span>
                </button>
                <button
                  type="button"
                  title="Remover ideia"
                  aria-label="Remover ideia"
                  onClick={() => onRemovePreview(preview)}
                  className="rounded-md bg-white/90 p-1 text-foreground hover:bg-white pointer-coarse:hidden"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </motion.div>
          );
        }

        if (tile.kind === 'feed') {
          const { item } = tile;
          return (
            <motion.a
              layout
              layoutDependency={ordemNaTela}
              key={tile.key}
              href={item.permalink ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              title={item.caption ?? 'Post publicado no Instagram'}
              {...arraste.itemProps(tile.key, tile.movable)}
              className="relative block aspect-[3/4] overflow-hidden bg-muted"
            >
              {item.thumbnail_url ? (
                <img src={item.thumbnail_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
              ) : (
                <div className="grid size-full place-items-center text-muted-foreground">
                  <ImageIcon className="size-5" />
                </div>
              )}
              <span className="absolute left-1 top-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white">
                no perfil
              </span>
              <IconeDeCanto carrossel={item.is_carousel} video={item.is_video} />
            </motion.a>
          );
        }

        const { post, target } = tile;
        const m = target.media[0];
        const published = target.status === 'published';
        return (
          <motion.div
            layout
            layoutDependency={ordemNaTela}
            key={tile.key}
            {...arraste.itemProps(tile.key, tile.movable)}
            onClick={() => onOpen({ post, target })}
            className={`group relative aspect-[3/4] overflow-hidden bg-muted ${published ? 'cursor-pointer' : 'cursor-grab'}`}
          >
            <CapaDoPost target={target} feedThumb={tile.feedThumb} buscando={buscandoFeed} />
            <IconeDeCanto carrossel={target.media.length > 1} video={!!m && isVideoMime(m.mime_type)} />
            <Etiqueta target={target} />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1 pb-0.5 pt-3 text-center text-xs text-white">
              {fmtDateTime(post.scheduled_for)}
            </div>
          </motion.div>
        );
      })}

      {/* Enquanto o Instagram responde, o lugar do que vem pisca em cinza: a tela em que o app abre não
          pode parecer um perfil vazio. */}
      {buscandoFeed &&
        Array.from({ length: Math.max(0, 8 - tiles.length) }, (_, i) => (
          <div key={`buscando-${i}`} aria-hidden className="aspect-[3/4] animate-pulse bg-muted" />
        ))}

      {/* Fica sempre no fim: ponto de entrada visível mesmo com a grade vazia. Com perfil, cria (o mesmo
          menu da próxima peça); sem ele não há conta pra postar, e o que dá pra pôr aqui é a foto. */}
      {igAccount ? (
        <MenuDaPeca onCriar={criar} onFoto={() => fileRef.current?.click()}>
          <button type="button" disabled={adding} aria-label="Criar uma peça" title="Criar uma peça" className={QUADRADO_DO_FIM}>
            {adding ? <Loader2 className="size-5 animate-spin" /> : <Plus className="size-5" />}
          </button>
        </MenuDaPeca>
      ) : (
        <button
          type="button"
          disabled={adding}
          aria-label="Pôr foto ou vídeo na grade"
          title="Pôr foto ou vídeo na grade"
          onClick={() => fileRef.current?.click()}
          className={QUADRADO_DO_FIM}
        >
          {adding ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
        </button>
      )}
      {/* Sem perfil, um quadrado sozinho no canto não parece uma grade. Os lugares vazios desenham as
          três fileiras que a pessoa vai preencher. */}
      {!igAccount &&
        Array.from({ length: Math.max(0, 8 - tiles.length) }, (_, i) => (
          <div key={`vago-${i}`} aria-hidden className="aspect-[3/4] bg-muted/40" />
        ))}
    </div>

      {feedError && (
        <p className="px-4 py-3 text-xs text-muted-foreground">
          Não consegui carregar o feed do Instagram ({feedError}). A grade mostra só os agendados e as ideias.
        </p>
      )}
    </>
  );

  // A ABA REELS: só os Reels, em 9:16, como o app mostra atrás da claquete. NÃO arrasta — no app
  // a ordem desta aba é a da publicação e ninguém a reordena; quem decide a ordem é a Grade, e
  // dois lugares mexendo nos mesmos horários seria um convite a desfazer sem querer o que se
  // arranjou no outro.
  const reels = (
    <>
      <div ref={segurarNosReels.containerRef} className="grid grid-cols-3 gap-0.5">
        {reelTiles.map((tile) => {
          if (tile.kind === 'feed') {
            const { item } = tile;
            return (
              <a
                key={tile.key}
                href={item.permalink ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                title={item.caption ?? 'Reel publicado no Instagram'}
                {...segurarNosReels.itemProps(tile.key, false)}
                className="relative block aspect-[9/16] overflow-hidden bg-muted"
              >
                {item.thumbnail_url ? (
                  <img src={item.thumbnail_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                ) : (
                  <div className="grid size-full place-items-center text-muted-foreground">
                    <Clapperboard className="size-5" />
                  </div>
                )}
                <span className="absolute left-1 top-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white">
                  no perfil
                </span>
              </a>
            );
          }
          if (tile.kind !== 'post') return null;
          const { post, target } = tile;
          return (
            <button
              type="button"
              key={tile.key}
              {...segurarNosReels.itemProps(tile.key, false)}
              onClick={() => onOpen({ post, target })}
              className="relative block aspect-[9/16] overflow-hidden bg-muted text-left"
            >
              <CapaDoPost target={target} feedThumb={tile.feedThumb} buscando={buscandoFeed} />
              <Etiqueta target={target} />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1 pb-0.5 pt-3 text-center text-xs text-white">
                {fmtDateTime(post.scheduled_for)}
              </div>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => criar('reel')}
          aria-label="Planejar um Reel"
          title="Planejar um Reel"
          className="grid aspect-[9/16] place-items-center border-2 border-dashed border-border bg-muted/40 text-muted-foreground transition-colors hover:border-brand hover:text-foreground"
        >
          <Plus className="size-5" />
        </button>
      </div>
      {reelTiles.length === 0 && (
        <p className="px-4 py-3 text-xs text-muted-foreground">
          Nenhum Reel no perfil nem na agenda. O + abre o compositor já no formato Reel.
        </p>
      )}
    </>
  );

  const ideias = (
    <IdeaSidebar ideias={previews} onRefresh={refreshPreviews} onAgendar={onSchedulePreview} onRemover={onRemovePreview} />
  );

  // Sem conta de Instagram ativa a tela CONTINUA: some o que é do perfil (números, Reels, Stories) e
  // ficam a grade e as Ideias, que são da pessoa e não da conta. Ver `PerfilSemConta`.
  // O `loading` é o que impede isto de PISCAR: `accounts` nasce vazio, então sem ele toda visita
  // abria sem perfil por uma fração de segundo — um vazio que mente é pior que nenhum.
  if (loading) return erro ? <EmptyState title="Não consegui carregar seu perfil">{erro}</EmptyState> : null;

  return (
    // O PERFIL TEM ESPAÇO PRÓPRIO: um painel da largura de um celular, que imita a tela de perfil do
    // app — @usuário no topo, foto e números, bio, abas, e a grade de ponta a ponta. A grade era um
    // quadriculado dentro de um card genérico, e a pergunta que a tela responde é "como o meu
    // PERFIL vai ficar": a pessoa reconhece o próprio perfil pelo conjunto, não pelos quadradinhos.
    //
    // No CELULAR ele é a tela inteira, sem moldura (o <main> tira o recuo nesta tela), e as ideias
    // viram uma aba do perfil, ao lado da Grade — como Reels e Marcados no app. Empilhar as ideias
    // embaixo da grade, como antes, deixava a lista inalcançável: com o feed real, ela começava
    // depois de 24+ quadrados. A partir do `lg` sobra largura, e as ideias saem pra um card ao lado.
    <div className="flex h-full gap-6">
      <section
        aria-label={igAccount ? `Perfil de ${igAccount.display_name}` : 'Sua grade'}
        className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-card max-sm:border-t sm:mx-auto sm:max-w-xl sm:rounded-2xl sm:border-2 sm:border-brand sm:shadow-[4px_4px_0_0_var(--brand)] lg:mx-0 lg:w-[440px] lg:max-w-none lg:shrink-0 xl:w-[480px]"
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* A barra do topo fica PRESA, as abas não. No app as duas ficam, mas aqui a barra do
              próprio ATENTA já ocupa o alto da tela, e no celular as duas juntas comeriam um terço
              dela. Das duas, a que precisa estar à mão no fundo da grade é esta: é nela que mora o
              Desfazer, e é lá embaixo que se arrasta. */}
          <div className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b bg-card/95 px-2 backdrop-blur">
            {/* O @ é o seletor de conta, como no app: tocar no nome do perfil troca de perfil. Com
                uma conta só ele é só o nome — uma seta que não abre nada é um convite falso. */}
            {!igAccount ? (
              <span className="truncate px-2 text-base font-bold">Sua grade</span>
            ) : igAccounts.length > 1 ? (
              <Select
                value={igAccount.id}
                onValueChange={(id) => {
                  setContaId(id);
                  lembrarPerfil(id);
                }}
              >
                <SelectTrigger
                  aria-label="Perfil desta grade"
                  className="h-9 min-w-0 border-0 px-2 text-base font-bold shadow-none hover:bg-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {igAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.display_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="truncate px-2 text-base font-bold">{profile?.username ?? igAccount.display_name}</span>
            )}
            <div className="ml-auto flex shrink-0 items-center">
              {/* Pôr uma foto na grade fica SEMPRE à mão, e na barra que não rola: o quadrado da próxima
                  peça só existe quando nada está planejado, e o do fim fica embaixo do perfil inteiro. Sem
                  conta, quem faz isso é o botão do `PerfilSemConta`. */}
              {igAccount && (
                <Button
                  size="icon-lg"
                  variant="ghost"
                  disabled={adding}
                  aria-label="Pôr foto ou vídeo na grade"
                  title="Pôr foto ou vídeo na grade"
                  onClick={() => fileRef.current?.click()}
                >
                  {adding ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
                </Button>
              )}
              <Button
                size="icon-lg"
                variant="ghost"
                disabled={!undo}
                aria-label="Desfazer a última mudança de ordem"
                title="Desfazer"
                onClick={() => undo && applyArrangement(undo, null)}
              >
                <Undo2 className="size-5" />
              </Button>
              {/* AS REGRAS DA GRADE FICAM AQUI DENTRO, e não num parágrafo fixo. Eram quatro linhas
                  de texto acima da grade — no celular, quase uma tela inteira gasta, toda visita, por
                  uma explicação que se lê UMA vez. Mesma régua do ponto vermelho do sino e do UsoIA:
                  aviso que aparece sempre é aviso que ninguém lê no dia em que importa. */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button size="icon-lg" variant="ghost" aria-label="Como esta grade funciona" title="Como esta grade funciona">
                    <HelpCircle className="size-5" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 space-y-2 text-xs text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">Segure uma peça pra ver grande</span> e editar, duplicar ou
                    excluir. No computador, vale o clique direito.
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Segure e arraste pra reordenar.</span> Os posts agendados só
                    trocam entre si os horários que já têm — nenhuma data nova é inventada.
                  </p>
                  <p>As ideias entram entre eles sem ocupar horário nenhum.</p>
                  <p>O que ainda vai sair fica sempre na frente do que já foi publicado, como no Instagram.</p>
                  <p>A grade do perfil corta tudo em 3:4. No feed, o post mantém a proporção original.</p>
                  <p>A aba Reels só mostra — a ordem dela é a da publicação, como no app. Quem decide a ordem é a Grade.</p>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {igAccount ? (
            <InstagramProfileHeader
              account={igAccount}
              profile={profile}
              onAgenda={onAgenda}
              onInsights={onInsights}
              onCriar={criar}
              anel={anel}
              onAbrirStory={(q) => onOpen({ post: q.post, target: q.target })}
            />
          ) : (
            <PerfilSemConta
              caiu={caiu}
              adding={adding}
              onAddArt={() => fileRef.current?.click()}
              onOpenConnections={onOpenConnections}
            />
          )}
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={ALLOWED_MIME_TYPES.join(',')}
            className="hidden"
            onChange={(e) => onAddPreviews(e.target.files)}
          />

          {/* As abas do perfil: Grade e Reels, como no app, e Ideias abaixo do `lg` — dali pra
              cima as ideias estão no card ao lado. */}
          <div role="tablist" aria-label="O que mostrar" className="flex border-b">
            <Aba ativa={abaAtual === 'grade'} onClick={() => setAba('grade')} icon={Grid3x3} rotulo="Grade" />
            {igAccount && <Aba ativa={abaAtual === 'reels'} onClick={() => setAba('reels')} icon={Clapperboard} rotulo="Reels" />}
            {!largo && (
              <Aba ativa={abaAtual === 'ideias'} onClick={() => setAba('ideias')} icon={Lightbulb} rotulo="Ideias" contagem={previews.length} />
            )}
          </div>

          {abaAtual === 'grade' ? grade : abaAtual === 'reels' ? reels : <div className="px-3 py-4">{ideias}</div>}
        </div>
      </section>

      {largo && (
        <Card className="min-w-0 flex-1">
          <ViewHeader
            title={
              <>
                Ideias
                {previews.length > 0 && <span className="ml-2 font-normal tabular-nums text-muted-foreground">{previews.length}</span>}
              </>
            }
            description="O que você quer postar, antes de decidir quando."
          />
          <CardContent className="min-h-0 flex-1 overflow-y-auto pb-2">{ideias}</CardContent>
        </Card>
      )}

      <PecaGrande peca={grande} aberta={grandeAberta} onFechar={() => setGrandeAberta(false)} onOpcao={fazer} />
      {seletor}
      {confirmacao}
    </div>
  );
}

/**
 * Uma aba do perfil, no desenho do instagram.com: ícone + rótulo em caixa alta, e um traço embaixo
 * da ativa. O app usa só o ícone, mas "Ideias" não é uma aba que o Instagram tenha — uma lâmpada
 * sozinha não diria o que tem atrás dela.
 */
function Aba({
  ativa,
  onClick,
  icon: Icon,
  rotulo,
  contagem,
}: {
  ativa: boolean;
  onClick: () => void;
  icon: typeof Grid3x3;
  rotulo: string;
  contagem?: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={ativa}
      onClick={onClick}
      className={`-mb-px flex h-11 flex-1 items-center justify-center gap-1.5 border-b-2 text-xs font-semibold uppercase tracking-widest transition-colors ${
        ativa ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
      }`}
    >
      <Icon className="size-4" />
      {rotulo}
      {!!contagem && <span className="font-normal tabular-nums tracking-normal">{contagem}</span>}
    </button>
  );
}

/**
 * A capa de uma peça nossa. Ordem de queda: nossa cópia → capa do feed → glyph. O meio existe
 * porque a nossa cópia some depois de 30 dias (purge), e sem ele todo post com mais de um mês era
 * um quadrado cinza — numa tela cuja única função é mostrar como o feed fica.
 */
function CapaDoPost({ target, feedThumb, buscando }: { target: Target; feedThumb?: string | null; buscando: boolean }) {
  const m = target.media[0];
  if (m?.public_url) {
    return isVideoMime(m.mime_type) ? (
      <video src={videoPosterUrl(m.public_url)} muted preload="metadata" className="size-full object-cover" />
    ) : (
      <img src={m.public_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
    );
  }
  if (feedThumb) return <img src={feedThumb} alt="" loading="lazy" decoding="async" className="size-full object-cover" />;
  // A capa ainda pode vir do feed: o desenho de "sem capa" antes disso seria mentira.
  if (buscando) return <div className="size-full animate-pulse bg-muted" />;
  return (
    <div className="grid size-full place-items-center text-muted-foreground">
      {target.media.length ? <ImageIcon className="size-5" /> : <PenLine className="size-5" />}
    </div>
  );
}

const QUADRADO_DO_FIM =
  'grid aspect-[3/4] place-items-center border-2 border-dashed border-border bg-muted/40 text-muted-foreground transition-colors hover:border-brand hover:text-foreground disabled:opacity-50';

/**
 * O que um lugar vago da grade oferece: criar o Reel ou o Post que vai ocupar aquele lugar (abre o
 * compositor com a conta e o formato), ou só pôr uma foto pra ver como o perfil fica.
 *
 * Já foi só a foto, e quem tocava em "próxima peça" esperando criar recebia uma imagem parada na grade.
 * Sem Story na lista: ele não ocupa lugar no perfil. Ele está no "+" da foto do perfil e no Criar.
 */
function MenuDaPeca({
  onCriar,
  onFoto,
  children,
}: {
  onCriar: (format: FormatoCriar) => void;
  onFoto: () => void;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuItem className="py-2" onSelect={() => onCriar('reel')}>
          <Clapperboard className="size-4" />
          Criar Reel
        </DropdownMenuItem>
        <DropdownMenuItem className="py-2" onSelect={() => onCriar('post')}>
          <Grid3x3 className="size-4" />
          Criar Post
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="py-2 text-muted-foreground" onSelect={onFoto}>
          <ImagePlus className="size-4" />
          Só ver uma foto na grade
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Os ícones de canto são os do próprio Instagram: carrossel ganha da claquete, como no app. */
function IconeDeCanto({ carrossel, video }: { carrossel: boolean; video: boolean }) {
  if (carrossel) return <Layers className="absolute right-1.5 top-1.5 size-4 text-white drop-shadow" />;
  if (video) return <Clapperboard className="absolute right-1.5 top-1.5 size-4 text-white drop-shadow" />;
  return null;
}

/** "rascunho" ou "publicado" no canto: o que ainda não saiu e o que já é âncora. */
function Etiqueta({ target }: { target: Target }) {
  const texto = target.status === 'draft' ? 'rascunho' : target.status === 'published' ? 'publicado' : null;
  if (!texto) return null;
  return <span className="absolute left-1 top-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white">{texto}</span>;
}
