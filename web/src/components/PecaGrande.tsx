import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref, RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { CalendarPlus, ChevronLeft, ChevronRight, Copy, ExternalLink, Pencil, Send, Trash2, X } from 'lucide-react';
import { Dialog, DialogDescription, DialogPortal, DialogTitle, ignorarAvisos } from '@/components/ui/dialog';
import { fmtDateTime, fmtHaQuantoTempo, fmtQuando } from '@/lib/format';
import type { Tile } from '@/lib/gridTiles';
import { arquivosDaPeca, opcoesDaPeca } from '@/lib/opcoesDaPeca';
import type { ArquivoGrande, Opcao } from '@/lib/opcoesDaPeca';
import { statusMetaDe } from '@/lib/platforms';
import { videoPosterUrl } from '@/lib/useMediaUrl';

// Uma palavra cada: são botões lado a lado, e quatro têm que caber em 360px.
const ROTULO: Record<Opcao, { rotulo: string; icone: typeof Pencil; perigo?: boolean }> = {
  instagram: { rotulo: 'Instagram', icone: ExternalLink },
  editar: { rotulo: 'Editar', icone: Pencil },
  agendar: { rotulo: 'Agendar', icone: CalendarPlus },
  fila: { rotulo: 'Pra fila', icone: Send },
  duplicar: { rotulo: 'Duplicar', icone: Copy },
  excluir: { rotulo: 'Excluir', icone: Trash2, perigo: true },
  remover: { rotulo: 'Remover', icone: Trash2, perigo: true },
};

/** O que a peça é e quando: "Na fila · sai amanhã 9h". */
function situacao(tile: Tile): string {
  if (tile.kind === 'preview') return 'Ideia';
  if (tile.kind === 'feed') return tile.item.published_at ? `No perfil · ${fmtHaQuantoTempo(tile.item.published_at)}` : 'No perfil';
  const { post, target } = tile;
  const { label } = statusMetaDe(target);
  if (target.status === 'published') return `${label} · ${fmtHaQuantoTempo(target.published_at ?? post.scheduled_for)}`;
  if (target.status === 'queued') return `${label} · sai ${fmtQuando(post.scheduled_for)}`;
  return target.status === 'draft' ? `${label} · ${fmtDateTime(post.scheduled_for)}` : label;
}

function legenda(tile: Tile): string {
  if (tile.kind === 'preview') return tile.preview.note ?? '';
  if (tile.kind === 'feed') return tile.item.caption ?? '';
  return tile.target.caption_override ?? tile.post.body ?? '';
}

/** A proporção que o banco já sabe, pra a foto não pular de tamanho ao carregar. */
function proporcaoConhecida(tile: Tile): number | null {
  const m = tile.kind === 'preview' ? tile.preview : tile.kind === 'post' ? tile.target.media[0] : null;
  return m?.width && m?.height ? m.width / m.height : null;
}

/** O que o Planejar chama. Não é estado dele de propósito: abrir uma peça redesenharia a grade inteira. */
export interface ControleDaPeca {
  /**
   * `el` é a peça na grade, `caixa` onde ela está na tela. Devolve como fechar na hora, pro dedo que saiu do
   * lugar com a peça ainda aberta.
   */
  abrir: (tile: Tile, el: HTMLElement, caixa: DOMRect) => () => void;
}

interface Aberta {
  tile: Tile;
  caixa: DOMRect;
  capa: Capa | null;
}

/** A imagem que a grade já está mostrando, pra a peça grande nascer com ela em vez de um quadro vazio. */
interface Capa {
  no: HTMLElement;
  proporcao: number;
}

function capaDaGrade(el: HTMLElement): Capa | null {
  const m = el.querySelector<HTMLImageElement | HTMLVideoElement>('img, video');
  if (!m) return null;
  if (m instanceof HTMLImageElement) {
    if (!m.complete || !m.naturalWidth) return null;
    const no = m.cloneNode() as HTMLImageElement;
    no.loading = 'eager';
    no.decoding = 'sync';
    return { no, proporcao: m.naturalWidth / m.naturalHeight };
  }
  // Um `<video>` novo nasce sem quadro nenhum, e levaria o tempo da rede pra ter o primeiro.
  if (m.readyState < 2 || !m.videoWidth) return null;
  const no = document.createElement('canvas');
  no.width = Math.min(720, m.videoWidth);
  no.height = Math.round((no.width * m.videoHeight) / m.videoWidth);
  no.getContext('2d')?.drawImage(m, 0, 0, no.width, no.height);
  return { no, proporcao: m.videoWidth / m.videoHeight };
}

/** Um instante antes de abrir: a imagem que a grade desenhou pequena é decodificada no tamanho grande. */
export function prepararPeca(el: HTMLElement): void {
  const img = el.querySelector('img');
  if (!img?.currentSrc) return;
  const grande = new Image();
  grande.src = img.currentSrc;
  grande.decode().catch(() => {});
}

const ABRIR_MS = 260;
const CURVA = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * SEGURAR UMA PEÇA DA GRADE: ela cresce até quase o tamanho da tela, com o que dá pra fazer com ela numa
 * barra embaixo. É o segurar do perfil no app do Instagram.
 *
 * Foram desenhados três jeitos. Um menu ao lado da peça deixava ver grande a mais um toque de distância, e
 * uma lista embaixo da foto (a forma do app) roubava dela uns 170px, que num Reel em pé é um terço da
 * largura. A barra custa 76px com quatro opções ou com uma, e fica onde o polegar já está.
 *
 * A grade corta tudo em 3:4; aqui a peça aparece INTEIRA, na proporção em que foi feita.
 *
 * O toque simples continua abrindo o detalhe, com a legenda, o motivo de uma falha e o resto das ações.
 *
 * ABRIR É UM MOVIMENTO SÓ, e quatro coisas seguram isso num celular:
 * 1. Ela sai de cima da própria peça, no tamanho e no recorte da grade, com a imagem que já estava lá.
 * 2. A animação é da API do navegador (`element.animate`), que segue no processador gráfico mesmo com o
 *    JavaScript ocupado montando a janela. O `x`/`y`/`scale` do motion é escrito quadro a quadro por ele.
 * 3. O fundo é escuro, sem desfoque: desfocar a tela inteira a cada quadro era o que mais pesava.
 * 4. O estado mora aqui, e não no Planejar.
 */
export function PecaGrande({ ref, onOpcao }: { ref: Ref<ControleDaPeca>; onOpcao: (opcao: Opcao, tile: Tile) => void }) {
  const [aberta, setAberta] = useState(false);
  // Continua valendo enquanto a janela fecha, por isso é separada de `aberta`.
  const [peca, setPeca] = useState<Aberta | null>(null);
  const conteudo = useRef<HTMLDivElement>(null);
  const animacoes = useRef<Animation[]>([]);

  useImperativeHandle(ref, () => ({
    abrir: (tile, el, caixa) => {
      const capa = capaDaGrade(el);
      // Agora, e não quando o React quiser: a peça que estava na mão some neste mesmo quadro.
      flushSync(() => {
        setPeca({ tile, caixa, capa });
        setAberta(true);
      });
      return () => setAberta(false);
    },
  }));

  /** Volta pro lugar de onde saiu. Se ainda estava abrindo, volta de onde está. */
  async function voltar() {
    const todas = animacoes.current;
    todas.forEach((a) => {
      a.updatePlaybackRate(-1.4);
      a.play();
    });
    await Promise.allSettled(todas.map((a) => a.finished));
    // Já está em cima da peça da grade: o apagar de quem fecha por uma opção sobraria aqui.
    if (conteudo.current) conteudo.current.style.animation = 'none';
    setAberta(false);
  }

  return (
    <Dialog open={aberta && !!peca} onOpenChange={(v) => !v && void voltar()}>
      <DialogPortal>
        <DialogPrimitive.Content
          ref={conteudo}
          onInteractOutside={ignorarAvisos}
          // O foco vai pra janela, não pro primeiro botão: ela abre com o dedo ainda na tela, e um botão aceso
          // pareceria já escolhido.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            conteudo.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 grid touch-none place-content-center justify-items-center gap-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none duration-100 data-closed:animate-out data-closed:fade-out-0"
        >
          {peca && (
            <Miolo
              key={peca.tile.key}
              peca={peca}
              animacoes={animacoes}
              onFechar={() => void voltar()}
              onOpcao={(opcao, tile) => {
                setAberta(false);
                onOpcao(opcao, tile);
              }}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}

function Miolo({
  peca,
  animacoes,
  onFechar,
  onOpcao,
}: {
  peca: Aberta;
  animacoes: RefObject<Animation[]>;
  onFechar: () => void;
  onOpcao: (o: Opcao, t: Tile) => void;
}) {
  const { tile, caixa, capa } = peca;
  const arquivos = arquivosDaPeca(tile);
  const opcoes = opcoesDaPeca(tile);
  const texto = legenda(tile);
  const [proporcao, setProporcao] = useState(
    () => capa?.proporcao ?? proporcaoConhecida(tile) ?? caixa.width / caixa.height
  );
  // Quase sempre é a que já se sabia, e mexer no tamanho no meio da abertura daria um salto.
  const medir = (w: number, h: number) =>
    w && h && setProporcao((antes) => (Math.abs(w / h / antes - 1) > 0.01 ? w / h : antes));

  // O que sobra pra foto na altura: as margens, a barra e o vão.
  const altura = `(100dvh - ${opcoes.length ? '9.5rem' : '4rem'} - env(safe-area-inset-top) - env(safe-area-inset-bottom))`;
  const largura = `min(92vw, 30rem, calc(${altura} * ${proporcao}))`;

  const fundo = useRef<HTMLDivElement>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const recorte = useRef<HTMLDivElement>(null);
  const moldura = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const q = quadro.current;
    if (!q) return;
    const animar = (el: HTMLElement | null, ...quadros: Keyframe[]) =>
      el ? [el.animate(quadros, { duration: ABRIR_MS, easing: CURVA, fill: 'both' as const })] : [];
    const some = { opacity: 0 };
    const surge = { opacity: 1 };
    const lista = animar(fundo.current, some, surge);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      lista.push(...animar(q, some, surge), ...animar(barra.current, some, surge));
    } else {
      const r = q.getBoundingClientRect();
      // Cobre a peça da grade, como o `object-cover` de lá, e o recorte tira o que passa dela.
      const escala = Math.max(caixa.width / r.width, caixa.height / r.height);
      const dx = caixa.left + caixa.width / 2 - (r.left + r.width / 2);
      const dy = caixa.top + caixa.height / 2 - (r.top + r.height / 2);
      const sobraX = 50 * (1 - caixa.width / (r.width * escala));
      const sobraY = 50 * (1 - caixa.height / (r.height * escala));
      lista.push(
        ...animar(q, { transform: `translate(${dx}px, ${dy}px) scale(${escala})` }, { transform: 'translate(0, 0) scale(1)' }),
        ...animar(
          recorte.current,
          { clipPath: `inset(${sobraY}% ${sobraX}% round 0px)` },
          { clipPath: 'inset(0% 0% round 16px)' }
        ),
        // A borda é a da foto inteira, e só entra quando o recorte já quase chegou nela.
        ...animar(moldura.current, some, { opacity: 0, offset: 0.8 }, surge),
        ...animar(barra.current, { opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'translateY(0)' })
      );
    }
    animacoes.current = lista;
    return () => lista.forEach((a) => a.cancel());
    // Uma vez, ao abrir: a peça não muda de lugar enquanto a janela está aberta.
  }, []);

  return (
    <>
      <DialogTitle className="sr-only">{situacao(tile)}</DialogTitle>
      <DialogDescription className="sr-only">{texto || 'Peça em tamanho grande.'}</DialogDescription>
      {/* Tudo o que não é a foto nem a barra fecha, o vão entre as duas incluído. */}
      <div ref={fundo} onClick={onFechar} className="fixed inset-0 bg-black/70" />
      <div
        ref={quadro}
        data-foto-grande=""
        style={{ aspectRatio: proporcao, width: largura }}
        className="relative will-change-transform"
      >
        <div ref={recorte} className="absolute inset-0 overflow-hidden rounded-2xl bg-black">
          {capa && <CapaPronta no={capa.no} />}
          {arquivos.length > 1 ? (
            <Carrossel arquivos={arquivos} medir={medir} />
          ) : arquivos.length === 1 ? (
            <Arquivo arquivo={arquivos[0]} tocar medir={medir} />
          ) : (
            <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-card p-6 text-base">
              <p className="whitespace-pre-wrap break-words">{texto || 'Sem arte ainda.'}</p>
            </div>
          )}
        </div>
        <div
          ref={moldura}
          className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-brand shadow-[5px_5px_0_0_var(--brand)]"
        >
          <span className="absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-1 text-xs font-medium text-white">
            {situacao(tile)}
          </span>
          <Redondo rotulo="Fechar" onClick={onFechar} className="right-2 top-2">
            <X className="size-4" />
          </Redondo>
        </div>
      </div>

      {opcoes.length > 0 && (
        <div
          ref={barra}
          role="group"
          aria-label="O que fazer com esta peça"
          // Da largura da foto, com um piso pra quatro botões caberem embaixo de um Reel em pé.
          style={{ width: `max(${largura}, min(92vw, 18rem))` }}
          className="relative flex rounded-2xl border-2 border-brand bg-card p-1 shadow-[4px_4px_0_0_var(--brand)]"
        >
          {opcoes.map((opcao) => {
            const { rotulo, icone: Icone, perigo } = ROTULO[opcao];
            return (
              <button
                key={opcao}
                type="button"
                onClick={() => onOpcao(opcao, tile)}
                className={`flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1.5 rounded-xl text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                  perigo ? 'text-destructive hover:bg-destructive/10 active:bg-destructive/15' : 'hover:bg-muted active:bg-primary/40'
                }`}
              >
                <Icone className="size-5" />
                {rotulo}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/** O nó que veio da grade, por baixo do arquivo de verdade: é ele que se vê até o outro ter o que mostrar. */
function CapaPronta({ no }: { no: HTMLElement }) {
  return (
    <div
      aria-hidden
      className="absolute inset-0"
      ref={(el) => {
        no.className = 'size-full object-cover';
        el?.replaceChildren(no);
      }}
    />
  );
}

function Redondo({ rotulo, onClick, className, children }: { rotulo: string; onClick: () => void; className: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      onClick={onClick}
      className={`pointer-events-auto absolute z-10 grid size-9 place-items-center rounded-full bg-black/60 text-white outline-none hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-primary ${className}`}
    >
      {children}
    </button>
  );
}

function Arquivo({ arquivo, tocar, medir }: { arquivo: ArquivoGrande; tocar?: boolean; medir?: (w: number, h: number) => void }) {
  // A nossa cópia é apagada 30 dias depois de publicar; a capa do Instagram entra no lugar.
  const [caiu, setCaiu] = useState(false);
  // O quadro tem a proporção de quem o mede, então ele é preenchido: com `contain`, a borda do quadro
  // deixava um fio preto em cima e embaixo. Só as outras do carrossel entram com sobra.
  const encaixe = medir ? 'object-cover' : 'object-contain';
  // O vídeo só aparece quando tem quadro pra mostrar; até lá é a capa que se vê. O prazo é pra quando ele não
  // vai começar sozinho (o iPhone em modo de pouca energia): sem os controles, não haveria como dar o play.
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    const prazo = setTimeout(() => setPronto(true), 1000);
    return () => clearTimeout(prazo);
  }, []);
  if (arquivo.video && !caiu) {
    // Mudo, senão o navegador não deixa começar sozinho: a janela abre por tempo de toque, não por um clique.
    return (
      <video
        src={videoPosterUrl(arquivo.url)}
        autoPlay={tocar}
        muted
        loop
        controls={pronto}
        playsInline
        preload="metadata"
        onLoadedData={() => setPronto(true)}
        onLoadedMetadata={(e) => medir?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
        onError={() => arquivo.reserva && setCaiu(true)}
        className={`relative size-full ${encaixe} ${pronto ? '' : 'opacity-0'}`}
      />
    );
  }
  return (
    <img
      src={caiu && arquivo.reserva ? arquivo.reserva : arquivo.url}
      alt=""
      decoding="sync"
      draggable={false}
      onLoad={(e) => medir?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      onError={() => arquivo.reserva && setCaiu(true)}
      className={`relative size-full ${encaixe}`}
    />
  );
}

/** O carrossel como no app: desliza de lado. No mouse, que não desliza, há setas. */
function Carrossel({ arquivos, medir }: { arquivos: ArquivoGrande[]; medir: (w: number, h: number) => void }) {
  const trilho = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const ir = (n: number) => {
    const el = trilho.current;
    el?.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  };
  return (
    <>
      <div
        ref={trilho}
        onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="relative flex size-full touch-pan-x snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {arquivos.map((a, n) => (
          <div key={`${a.url}-${n}`} className="size-full shrink-0 snap-center">
            {/* A proporção do carrossel inteiro é a do primeiro, como no app. */}
            <Arquivo arquivo={a} medir={n === 0 ? medir : undefined} />
          </div>
        ))}
      </div>
      {i > 0 && (
        <Redondo rotulo="Anterior" onClick={() => ir(i - 1)} className="left-2 top-1/2 -translate-y-1/2 pointer-coarse:hidden">
          <ChevronLeft className="size-5" />
        </Redondo>
      )}
      {i < arquivos.length - 1 && (
        <Redondo rotulo="Próximo" onClick={() => ir(i + 1)} className="right-2 top-1/2 -translate-y-1/2 pointer-coarse:hidden">
          <ChevronRight className="size-5" />
        </Redondo>
      )}
      <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-lg bg-black/60 px-2 py-1 text-xs font-medium tabular-nums text-white">
        {i + 1} de {arquivos.length}
      </span>
    </>
  );
}
