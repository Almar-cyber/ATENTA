import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Pause, Play, ScanLine } from 'lucide-react';
import type { Platform, QueuedMedia } from '@/lib/types';
import { PLATFORM_COLORS, findFormat, isVideoMime } from '@/lib/platforms';
import { fmtQuando } from '@/lib/format';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useMediaUrl } from '@/lib/useMediaUrl';

/**
 * A pré-visualização de um Story do jeito que ele RODA, e não como um cartão de feed.
 *
 * Antes o Story aparecia no mesmo cartão do post (cabeçalho, mídia, legenda), só com um aviso de
 * que a legenda não sai — e a pessoa via a peça num formato em que ela nunca vai aparecer. Aqui é o
 * visualizador: um quadro 9:16, uma barra por arquivo, tocar à direita avança, à esquerda volta,
 * segurar pausa. Com vários arquivos, é a sequência na ordem em que vai sair.
 *
 * Três cuidados que não são enfeite:
 * - **Pausar é um botão**, além do segurar. Avanço automático é conteúdo que se mexe sozinho, e o
 *   WCAG 2.2.2 pede um jeito de parar que não dependa de manter o dedo ou o foco (pausar só
 *   enquanto segura não conta). Com movimento reduzido no sistema, já começa pausado.
 * - **As faixas que o Instagram cobre** (o cabeçalho com o @ em cima, o campo de resposta embaixo)
 *   aparecem sob demanda. A API não publica figurinha nem texto nativo, então todo texto já vem
 *   gravado no arquivo — e o que cair ali some atrás da interface. Os números são a régua
 *   orgânica que circula (250px no topo, 340px na base de 1920); a Meta não publica a do Story
 *   comum, por isso o rótulo diz "aprox.".
 * - **O segurar não pode virar o menu de imagem do iPhone** (o mesmo problema do arrastar, ver
 *   usePressDrag): a mídia não recebe toque e o quadro desliga o callout.
 */

/** Quanto uma foto fica na tela. O Instagram não publica o número; as fontes divergem entre 5s e 7s,
 *  e a maioria diz 7. */
const FOTO_MS = 7000;
/** Segurar por mais que isto é pausar, não tocar. */
const SEGURAR_MS = 200;
/** Largura do quadro: 9:16 dentro do teto de ~340px de altura que todo preview respeita. */
const LARGURA = 191;
/** Faixas cobertas pela interface, em fração de 1920. */
export const FAIXA_TOPO = 250 / 1920;
export const FAIXA_BASE = 340 / 1920;

export function StoryPreview({
  platform,
  accountName,
  media,
  quando,
  quadros,
  largura = LARGURA,
  rodape = true,
  onIndice,
  zonas: zonasDeFora,
  irPara,
}: {
  platform: Platform;
  accountName: string;
  media: QueuedMedia[];
  /** Quando sai (ISO). Vai no cabeçalho no lugar do "há 3 h" do app. */
  quando?: string;
  /** Horário e etiqueta POR QUADRO — no visualizador do perfil cada Story é um post com hora e
   *  estado próprios. Ausente, vale `quando` pra todos (o compositor: uma hora, vários arquivos). */
  quadros?: { quando?: string; etiqueta?: string }[];
  /** Largura do quadro. O visualizador do perfil usa um bem maior que o do compositor. */
  largura?: number | string;
  /** O rodapé de medidas (ideal, seu arquivo). Serve pra quem está montando, não pra quem revisa. */
  rodape?: boolean;
  /** Avisa qual quadro está na tela, pra quem monta o visualizador mostrar ações daquele quadro. */
  onIndice?: (i: number) => void;
  /** As faixas cobertas, comandadas de fora (o editor de Story tem a ferramenta própria). Presente,
   *  o botão "Mostrar o que o Instagram cobre" daqui some — dois controles da mesma coisa brigariam. */
  zonas?: boolean;
  /** Ir a um quadro e PARAR nele: o editor, quando a pessoa toca numa miniatura pra olhar ou mexer
   *  naquele Story. `pedido` muda a cada toque, pra tocar de novo no mesmo quadro também valer. */
  irPara?: { indice: number; pedido: number };
}) {
  const reduzido = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [indice, setIndice] = useState(0);
  // Cada volta completa num quadro (inclusive repetir o MESMO, com um arquivo só) reinicia a barra.
  const [volta, setVolta] = useState(0);
  const [pausado, setPausado] = useState(reduzido);
  const [segurando, setSegurando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [zonasAqui, setZonas] = useState(false);
  const zonas = zonasDeFora ?? zonasAqui;

  const total = media.length;
  const atual = Math.min(indice, Math.max(0, total - 1));
  useEffect(() => {
    onIndice?.(atual);
  }, [atual, onIndice]);
  useEffect(() => {
    if (!irPara) return;
    setIndice(irPara.indice);
    setVolta((v) => v + 1);
    setPausado(true);
  }, [irPara]);
  const quandoAtual = quadros?.[atual]?.quando ?? quando;
  const etiqueta = quadros?.[atual]?.etiqueta;
  const item = media[atual];
  const url = useMediaUrl(item);
  const video = isVideoMime(item?.mime_type);
  const parado = pausado || segurando;
  const videoRef = useRef<HTMLVideoElement>(null);
  const decorrido = useRef(0);

  const avancar = useCallback(() => {
    setIndice((i) => (total ? (Math.min(i, total - 1) + 1) % total : 0));
    setVolta((v) => v + 1);
  }, [total]);
  const voltar = useCallback(() => {
    setIndice((i) => Math.max(0, Math.min(i, total - 1) - 1));
    setVolta((v) => v + 1);
  }, [total]);

  useEffect(() => {
    decorrido.current = 0;
    setProgresso(0);
  }, [atual, url, volta]);

  // A barra anda por quadro de animação: foto conta o tempo (e para quando pausada), vídeo segue o
  // próprio currentTime — a frequência do `timeupdate` não é garantida, e a barra pularia.
  useEffect(() => {
    if (!item) return;
    let raf = 0;
    let antes = performance.now();
    const tick = (agora: number) => {
      const dt = agora - antes;
      antes = agora;
      if (video) {
        const el = videoRef.current;
        if (el && el.duration > 0) setProgresso(el.currentTime / el.duration);
      } else if (!parado) {
        decorrido.current += dt;
        if (decorrido.current >= FOTO_MS) {
          avancar();
          return;
        }
        setProgresso(decorrido.current / FOTO_MS);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [item, video, parado, avancar]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (parado) el.pause();
    // Mudo e inline: é o único jeito de um vídeo tocar sozinho no iPhone.
    else void el.play().catch(() => {});
  }, [parado, url, volta]);

  // Toque curto navega; segurar pausa enquanto o dedo fica. O clique que o navegador dispara ao
  // soltar um "segurar" é engolido, senão soltar avançaria de quadro.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const segurou = useRef(false);
  const apertar = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    segurou.current = false;
    timer.current = setTimeout(() => {
      segurou.current = true;
      setSegurando(true);
    }, SEGURAR_MS);
  };
  const soltar = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setSegurando(false);
  };
  const tocar = (lado: 'voltar' | 'avancar') => {
    if (segurou.current) {
      segurou.current = false;
      return;
    }
    if (lado === 'voltar') voltar();
    else avancar();
  };

  const recomendado = findFormat(platform, 'story')?.recommended ?? { width: 1080, height: 1920, ratio: '9:16' };
  const corta =
    !!item?.width && !!item?.height && Math.abs(item.width / item.height - recomendado.width / recomendado.height) > 0.02;

  return (
    <div className="flex w-full flex-col items-center gap-2" style={{ maxWidth: rodape ? 300 : undefined }}>
      <div
        className="relative select-none overflow-hidden rounded-2xl border-2 border-brand bg-black [-webkit-touch-callout:none]"
        style={{ width: largura, aspectRatio: 9 / 16 }}
        onPointerDown={apertar}
        onPointerUp={soltar}
        onPointerLeave={soltar}
        onPointerCancel={soltar}
        onContextMenu={(e) => e.preventDefault()}
      >
        {item && url ? (
          video ? (
            <video
              key={`${url}-${volta}`}
              ref={videoRef}
              src={url}
              muted
              playsInline
              autoPlay={!parado}
              preload="auto"
              onEnded={avancar}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <img src={url} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
          )
        ) : (
          <div className="absolute inset-0 grid place-items-center text-xs text-white/70">sem mídia</div>
        )}

        {/* Sombra no topo pra as barras e o nome lerem sobre foto clara, como no app. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/45 to-transparent" />

        {zonas && (
          <>
            <FaixaCoberta lado="topo" fracao={FAIXA_TOPO} />
            <FaixaCoberta lado="base" fracao={FAIXA_BASE} />
          </>
        )}

        {/* Zonas de toque: botões de verdade, pra quem navega por teclado chegar nelas. */}
        <button
          type="button"
          aria-label="Story anterior"
          onClick={() => tocar('voltar')}
          className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
        />
        <button
          type="button"
          aria-label="Próximo Story"
          onClick={() => tocar('avancar')}
          className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
        />

        <div className="pointer-events-none absolute inset-x-0 top-0 space-y-2 px-2 pt-2">
          <div className="flex gap-1">
            {(total ? media : [undefined]).map((m, i) => (
              <div key={m?.key ?? i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/40">
                <div
                  className="h-full origin-left bg-white"
                  style={{ transform: `scaleX(${i < atual ? 1 : i === atual ? progresso : 0})` }}
                />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <div
              className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white ring-1 ring-white/70"
              style={{ background: PLATFORM_COLORS[platform] }}
            >
              {accountName.charAt(0).toUpperCase()}
            </div>
            <span className="truncate text-[11px] font-semibold text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
              {accountName}
            </span>
            {quandoAtual && (
              <span className="shrink-0 text-[11px] text-white/80 [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
                {fmtQuando(quandoAtual)}
              </span>
            )}
            {etiqueta && (
              <span className="mr-8 shrink-0 rounded bg-black/55 px-1 py-px text-[10px] font-medium text-white">
                {etiqueta}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          aria-label={pausado ? 'Continuar' : 'Pausar'}
          onClick={() => setPausado((p) => !p)}
          className="absolute right-1.5 top-6 z-10 grid size-7 place-items-center rounded-full text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
        >
          {pausado ? <Play className="size-3.5 fill-current" /> : <Pause className="size-3.5 fill-current" />}
        </button>

        {/* Leitor de tela: "2 de 4" quando muda de quadro com a prévia parada. Andando sozinha,
            anunciar a cada 5s seria barulho. */}
        <span className="sr-only" aria-live={parado ? 'polite' : 'off'}>
          {total ? `Story ${atual + 1} de ${total}` : 'Story sem mídia'}
        </span>
      </div>

      {zonasDeFora === undefined && (
        <button
          type="button"
          onClick={() => setZonas((z) => !z)}
          aria-pressed={zonas}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          <ScanLine className="size-3.5" />
          {zonas ? 'Esconder o que o Instagram cobre' : 'Mostrar o que o Instagram cobre'}
        </button>
      )}

      {rodape && (
      <div className="w-full border-t px-1 pt-2 text-center text-xs text-muted-foreground">
        <div>
          {total > 1 ? `${total} Stories em sequência · ` : ''}some em 24h · sem legenda
        </div>
        <div>
          Ideal: {recomendado.width}×{recomendado.height}px ({recomendado.ratio})
        </div>
        {item?.width && item?.height && (
          <div className={corta ? 'text-destructive' : ''}>
            Seu arquivo: {item.width}×{item.height}px{corta ? ' — será cortado' : ' ✓'}
          </div>
        )}
      </div>
      )}
    </div>
  );
}

export function FaixaCoberta({ lado, fracao }: { lado: 'topo' | 'base'; fracao: number }) {
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 grid place-items-center ${lado === 'topo' ? 'top-0 border-b' : 'bottom-0 border-t'} border-dashed border-white/80`}
      style={{
        height: `${fracao * 100}%`,
        backgroundImage: 'repeating-linear-gradient(45deg, rgb(255 255 255 / 0.22) 0 5px, transparent 5px 10px)',
      }}
    >
      {/* No topo a faixa é justamente onde o @ fica, então o rótulo vai logo abaixo da linha:
          dentro dela ele brigava com o nome da conta. */}
      <span
        className={`rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white ${lado === 'topo' ? 'absolute bottom-0 translate-y-[calc(100%+4px)]' : ''}`}
      >
        {lado === 'topo' ? 'o @ cobre até aqui (aprox.)' : 'a resposta cobre aqui (aprox.)'}
      </span>
    </div>
  );
}
