import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { CalendarPlus, ChevronLeft, ChevronRight, Copy, ExternalLink, Pencil, Send, Trash2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { fmtDateTime, fmtHaQuantoTempo, fmtQuando } from '@/lib/format';
import type { Tile } from '@/lib/gridTiles';
import { arquivosDaPeca, opcoesDaPeca } from '@/lib/opcoesDaPeca';
import type { ArquivoGrande, Opcao } from '@/lib/opcoesDaPeca';
import { statusMetaDe } from '@/lib/platforms';
import { videoPosterUrl } from '@/lib/useMediaUrl';

export interface PecaAberta {
  tile: Tile;
  /** Onde a peça está na grade: é de lá que ela cresce. */
  caixa: { left: number; top: number; width: number; height: number };
}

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
 */
export function PecaGrande({
  peca,
  aberta,
  onFechar,
  onOpcao,
}: {
  /** Fica valendo durante a animação de fechar, por isso é separada de `aberta`. */
  peca: PecaAberta | null;
  aberta: boolean;
  onFechar: () => void;
  onOpcao: (opcao: Opcao, tile: Tile) => void;
}) {
  const conteudo = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={aberta && !!peca} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent
        ref={conteudo}
        showCloseButton={false}
        overlayClassName="bg-black/45 supports-backdrop-filter:backdrop-blur-md"
        // O vão entre a foto e a barra é "fora": o toque ali atravessa até o fundo, e fecha.
        style={{ pointerEvents: 'none' }}
        // O foco vai pra janela, não pro primeiro botão: ela abre com o dedo ainda na tela, e um botão aceso
        // pareceria já escolhido.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          conteudo.current?.focus();
        }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="w-auto max-w-none justify-items-center gap-4 border-0 bg-transparent p-0 shadow-none sm:max-w-none data-open:zoom-in-100 data-closed:zoom-out-100"
      >
        {peca && <Miolo key={peca.tile.key} peca={peca} onFechar={onFechar} onOpcao={onOpcao} />}
      </DialogContent>
    </Dialog>
  );
}

function Miolo({ peca, onFechar, onOpcao }: { peca: PecaAberta; onFechar: () => void; onOpcao: (o: Opcao, t: Tile) => void }) {
  const { tile, caixa } = peca;
  const arquivos = arquivosDaPeca(tile);
  const opcoes = opcoesDaPeca(tile);
  const texto = legenda(tile);
  const [proporcao, setProporcao] = useState(() => proporcaoConhecida(tile) ?? caixa.width / caixa.height);
  const medir = (w: number, h: number) => w && h && setProporcao(w / h);

  // Do centro da tela (onde a janela fica) até o centro da peça na grade.
  const dx = caixa.left + caixa.width / 2 - window.innerWidth / 2;
  const dy = caixa.top + caixa.height / 2 - window.innerHeight / 2;
  // O que sobra pra foto na altura: as margens, a barra e o vão.
  const altura = `(100dvh - ${opcoes.length ? '9.5rem' : '4rem'} - env(safe-area-inset-top) - env(safe-area-inset-bottom))`;
  const largura = `min(92vw, 30rem, calc(${altura} * ${proporcao}))`;

  return (
    <>
      <DialogTitle className="sr-only">{situacao(tile)}</DialogTitle>
      <DialogDescription className="sr-only">{texto || 'Peça em tamanho grande.'}</DialogDescription>
      <motion.div
        initial={{ opacity: 0.4, scale: 0.35, x: dx, y: dy }}
        animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
        style={{ aspectRatio: proporcao, width: largura }}
        className="pointer-events-auto relative overflow-hidden rounded-2xl border-2 border-brand bg-black shadow-[5px_5px_0_0_var(--brand)]"
      >
        {arquivos.length > 1 ? (
          <Carrossel arquivos={arquivos} medir={medir} />
        ) : arquivos.length === 1 ? (
          <Arquivo arquivo={arquivos[0]} tocar medir={medir} />
        ) : (
          <div className="grid size-full place-items-center overflow-y-auto bg-card p-6 text-base">
            <p className="whitespace-pre-wrap break-words">{texto || 'Sem arte ainda.'}</p>
          </div>
        )}
        <span className="pointer-events-none absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-1 text-xs font-medium text-white">
          {situacao(tile)}
        </span>
        <Redondo rotulo="Fechar" onClick={onFechar} className="right-2 top-2">
          <X className="size-4" />
        </Redondo>
      </motion.div>

      {opcoes.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.05 }}
          role="group"
          aria-label="O que fazer com esta peça"
          // Da largura da foto, com um piso pra quatro botões caberem embaixo de um Reel em pé.
          style={{ width: `max(${largura}, min(92vw, 18rem))` }}
          className="pointer-events-auto flex rounded-2xl border-2 border-brand bg-card p-1 shadow-[4px_4px_0_0_var(--brand)]"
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
        </motion.div>
      )}
    </>
  );
}

function Redondo({ rotulo, onClick, className, children }: { rotulo: string; onClick: () => void; className: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      onClick={onClick}
      className={`absolute z-10 grid size-9 place-items-center rounded-full bg-black/60 text-white outline-none hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-primary ${className}`}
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
  if (arquivo.video && !caiu) {
    // Mudo, senão o navegador não deixa começar sozinho: a janela abre por tempo de toque, não por um clique.
    return (
      <video
        src={videoPosterUrl(arquivo.url)}
        autoPlay={tocar}
        muted
        loop
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => medir?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
        onError={() => arquivo.reserva && setCaiu(true)}
        className={`size-full ${encaixe}`}
      />
    );
  }
  return (
    <img
      src={caiu && arquivo.reserva ? arquivo.reserva : arquivo.url}
      alt=""
      draggable={false}
      onLoad={(e) => medir?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      onError={() => arquivo.reserva && setCaiu(true)}
      className={`size-full ${encaixe}`}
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
        className="flex size-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
