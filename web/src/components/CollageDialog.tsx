import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, ArrowRight, ImagePlus, LayoutPanelLeft, Plus, ScanLine } from 'lucide-react';
import { textoDoErro } from '@/lib/aviso';
import { InlineAlert } from '@/components/ui/inline-alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Slider } from '@/components/ui/slider';
import {
  AJUSTE_PADRAO,
  LAYOUTS,
  ZOOM_MAX,
  arrastar,
  caixasDe,
  comporColagem,
  janela,
  layoutPadrao,
  prender,
} from '@/lib/colagem';
import type { Ajuste, Caixa, FotoDaColagem, LayoutId } from '@/lib/colagem';
import { readMediaMetadata } from '@/lib/mediaMetadata';
import { STORY_H, STORY_W } from '@/lib/storyImage';
import type { QueuedMedia } from '@/lib/types';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { FAIXA_BASE, FAIXA_TOPO, FaixaCoberta } from './StoryPreview';

/** Uma foto que pode ir pro layout. `quadro` é o Story de onde ela saiu, pra poder voltar a ser um. */
export interface FotoColagem extends FotoDaColagem {
  id: string;
  quadro?: QueuedMedia;
}

/** O que basta pra reabrir o layout do jeito que ficou: é guardado junto do quadro montado. */
export interface EstadoColagem {
  layout: LayoutId;
  fotos: FotoColagem[];
  ajustes: Ajuste[];
}

interface Item {
  foto: FotoColagem;
  ajuste: Ajuste;
}

// Segurar parado esse tempo pega a foto pra trocar de caixa. Mais que no usePressDrag, porque aqui mexer
// antes disso é ENQUADRAR: quem pousa o dedo e pensa um instante pegaria a foto sem querer.
const SEGURAR_MS = 320;
const TOLERANCIA_PX = 6;
const PASSO_TECLADO = 0.05;

/**
 * O Layout do Story (ver o porquê do nome em lib/colagem): várias fotos num Story só, no quadro 9:16 de verdade (com as faixas que o
 * Instagram cobre, se pedidas). Cada caixa enquadra por arrastar e aproxima pelo controle ou com
 * pinça; segurar e levar pra outra caixa troca as duas de lugar. Caixa vazia escolhe da galeria.
 *
 * As fotos entram na ordem da fita, e só as que cabem no layout vão: as outras continuam como
 * Stories separados, e o editor diz isso — nada some sem aviso.
 *
 * Montado só enquanto aberto: o estado nasce das props, e fechar descarta tudo.
 */
export function CollageDialog({
  inicial,
  disponiveis,
  onCancelar,
  onPronto,
}: {
  /** Layout que já existe (editar). Sem ela, começa do zero com `disponiveis`. */
  inicial: EstadoColagem | null;
  /** As fotos do Story, na ordem da fita. */
  disponiveis: FotoColagem[];
  onCancelar: () => void;
  /** `sobras`: fotos que estavam no layout e saíram dele (modelo menor, foto trocada). */
  onPronto: (estado: EstadoColagem, arquivo: File, sobras: FotoColagem[]) => void;
}) {
  const [layout, setLayout] = useState<LayoutId>(() => inicial?.layout ?? layoutPadrao(disponiveis.length));
  const [itens, setItens] = useState<(Item | null)[]>(() =>
    inicial
      ? inicial.fotos.map((foto, i) => ({ foto, ajuste: inicial.ajustes[i] ?? AJUSTE_PADRAO }))
      : disponiveis.map((foto) => ({ foto, ajuste: AJUSTE_PADRAO }))
  );
  const [sel, setSel] = useState(0);
  const [zonas, setZonas] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [pegou, setPegou] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [largura, setLargura] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const toque = useMediaQuery('(pointer: coarse)');

  const caixas = caixasDe(layout);
  const n = caixas.length;
  const usados = Array.from({ length: n }, (_, i) => itens[i] ?? null);
  const faltam = usados.filter((it) => !it).length;
  // Quem fica de fora e veio de um Story da fita: é desses que a pessoa precisa saber o destino.
  const sobras = itens.slice(n).flatMap((it) => (it?.foto.quadro ? [it.foto] : []));
  const k = largura / STORY_W;
  const selAtual = Math.min(sel, n - 1);
  const itemSel = usados[selAtual];

  // Refs pros gestos: os handlers de ponteiro leem o estado de AGORA, não o do render em que o dedo
  // encostou.
  const itensRef = useRef(itens);
  itensRef.current = itens;
  const pegouRef = useRef(pegou);
  pegouRef.current = pegou;
  // Onde a foto pegada vai cair: o último lugar em que o dedo passou. O ponto do pointerup não serve —
  // nem todo navegador o informa quando o dedo sai da tela.
  const sobreRef = useRef<number | null>(null);
  function marcarSobre(i: number | null) {
    sobreRef.current = i;
    setSobre(i);
  }

  // Ref de callback, não useEffect: o Radix só põe o conteúdo do diálogo na página depois do primeiro
  // render, e um efeito de montagem acharia o quadro ainda nulo — as caixas ficavam com tamanho zero.
  const observador = useRef<ResizeObserver | null>(null);
  const palcoRef = useCallback((el: HTMLDivElement | null) => {
    observador.current?.disconnect();
    observador.current = null;
    if (!el) return;
    // O quadro é o maior 9:16 que cabe no espaço que sobra: no celular quem limita é a altura (o
    // diálogo ocupa a tela e os controles ficam todos à vista, sem rolar), no computador é a largura.
    const obs = new ResizeObserver(([e]) =>
      // Os 4px são a borda de 2px do quadro, que fica do lado de fora da medida.
      setLargura(Math.max(0, Math.floor(Math.min(e.contentRect.width - 4, ((e.contentRect.height - 4) * 9) / 16))))
    );
    obs.observe(el);
    observador.current = obs;
  }, []);

  function mudarAjuste(i: number, f: (a: Ajuste, foto: FotoColagem, c: Caixa) => Ajuste) {
    const c = caixas[i];
    setItens((lista) =>
      lista.map((it, j) => (j === i && it && c ? { ...it, ajuste: f(it.ajuste, it.foto, c) } : it))
    );
  }

  function zoomEm(i: number, zoom: number) {
    mudarAjuste(i, (a, foto, c) => prender({ ...a, zoom }, foto.width, foto.height, c.w, c.h));
  }

  function trocarCaixas(a: number, b: number) {
    setItens((lista) => {
      const prox = lista.slice();
      while (prox.length <= Math.max(a, b)) prox.push(null);
      [prox[a], prox[b]] = [prox[b], prox[a]];
      return prox;
    });
  }

  // ---- Galeria: caixa vazia, ou "Trocar foto" na selecionada.
  const inputRef = useRef<HTMLInputElement>(null);
  const escolhendoPara = useRef(0);
  function abrirGaleria(i: number) {
    escolhendoPara.current = i;
    inputRef.current?.click();
  }
  async function aoEscolher(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
      setErro('No Layout entra só foto (JPEG ou PNG).');
      return;
    }
    const meta = await readMediaMetadata(file);
    if (!meta.width || !meta.height) {
      setErro(`Não deu pra ler ${file.name}.`);
      return;
    }
    setErro(null);
    const i = escolhendoPara.current;
    const nova: Item = { foto: { id: crypto.randomUUID(), file, width: meta.width, height: meta.height }, ajuste: AJUSTE_PADRAO };
    setItens((lista) => {
      const prox = lista.slice();
      while (prox.length <= i) prox.push(null);
      const antiga = prox[i];
      prox[i] = nova;
      // A foto trocada não some: se veio de um Story, vai pro fim e sai como Story separado.
      if (antiga?.foto.quadro) prox.push({ ...antiga, ajuste: AJUSTE_PADRAO });
      return prox;
    });
    setSel(i);
  }

  // ---- Gestos numa caixa: arrastar enquadra; dois dedos aproximam; segurar parado pega pra trocar.
  const gesto = useRef<{
    i: number;
    ponteiros: Map<number, { x: number; y: number }>;
    inicio: { x: number; y: number };
    ajuste0: Ajuste;
    moveu: boolean;
    segurar?: ReturnType<typeof setTimeout>;
    pinca?: { dist0: number; zoom0: number };
  } | null>(null);

  function caixaSob(x: number, y: number): number | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-caixa]');
    return el ? Number(el.dataset.caixa) : null;
  }

  function distancia(g: NonNullable<typeof gesto.current>) {
    const [a, b] = [...g.ponteiros.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (g) {
      // Segundo dedo, em qualquer lugar do quadro: vira pinça na caixa que o primeiro pegou.
      if (g.ponteiros.size >= 2) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      g.ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      clearTimeout(g.segurar);
      g.moveu = true;
      g.pinca = { dist0: distancia(g), zoom0: itensRef.current[g.i]?.ajuste.zoom ?? 1 };
      return;
    }
    const i = caixaSob(e.clientX, e.clientY);
    if (i === null || !itensRef.current[i]) return; // caixa vazia: quem age é o clique dela
    e.currentTarget.setPointerCapture(e.pointerId);
    setSel(i);
    gesto.current = {
      i,
      ponteiros: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]),
      inicio: { x: e.clientX, y: e.clientY },
      ajuste0: itensRef.current[i]!.ajuste,
      moveu: false,
      segurar: setTimeout(() => {
        const atual = gesto.current;
        if (atual && !atual.moveu && atual.ponteiros.size === 1) {
          setPegou(i);
          marcarSobre(i);
        }
      }, SEGURAR_MS),
    };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (!g || !g.ponteiros.has(e.pointerId)) return;
    g.ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pegouRef.current !== null) {
      marcarSobre(caixaSob(e.clientX, e.clientY));
      return;
    }
    const c = caixas[g.i];
    if (!c || !k) return;
    if (g.pinca && g.ponteiros.size >= 2) {
      zoomEm(g.i, (g.pinca.zoom0 * distancia(g)) / g.pinca.dist0);
      return;
    }
    const dx = e.clientX - g.inicio.x;
    const dy = e.clientY - g.inicio.y;
    if (!g.moveu && Math.hypot(dx, dy) > TOLERANCIA_PX) {
      g.moveu = true;
      clearTimeout(g.segurar);
    }
    if (!g.moveu) return;
    const a0 = g.ajuste0;
    mudarAjuste(g.i, (_, foto) => arrastar(a0, dx / (c.w * k), dy / (c.h * k), foto.width, foto.height, c.w, c.h));
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (!g || !g.ponteiros.has(e.pointerId)) return;
    g.ponteiros.delete(e.pointerId);
    if (g.ponteiros.size > 0) {
      // Saiu um dos dois dedos: o que ficou continua arrastando de onde está, sem pular.
      const [resto] = [...g.ponteiros.values()];
      g.inicio = resto;
      g.ajuste0 = itensRef.current[g.i]?.ajuste ?? g.ajuste0;
      g.pinca = undefined;
      return;
    }
    clearTimeout(g.segurar);
    const de = pegouRef.current;
    if (de !== null) {
      const para = e.type === 'pointerup' ? sobreRef.current : null;
      if (para !== null && para !== de) {
        trocarCaixas(de, para);
        setSel(para);
      }
      setPegou(null);
      marcarSobre(null);
    }
    gesto.current = null;
  }

  function onTeclaNaCaixa(i: number, e: ReactKeyboardEvent) {
    const it = itens[i];
    const c = caixas[i];
    if (!it || !c) return;
    const passos: Record<string, [number, number]> = {
      ArrowLeft: [-PASSO_TECLADO, 0],
      ArrowRight: [PASSO_TECLADO, 0],
      ArrowUp: [0, -PASSO_TECLADO],
      ArrowDown: [0, PASSO_TECLADO],
    };
    if (passos[e.key]) {
      e.preventDefault();
      const [dx, dy] = passos[e.key];
      mudarAjuste(i, (a, foto) => arrastar(a, dx, dy, foto.width, foto.height, c.w, c.h));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomEm(i, it.ajuste.zoom + 0.1);
    } else if (e.key === '-') {
      e.preventDefault();
      zoomEm(i, it.ajuste.zoom - 0.1);
    }
  }

  async function usar() {
    if (faltam) return;
    setErro(null);
    setGerando(true);
    try {
      const prontos = usados as Item[];
      const fotos = prontos.map((it) => it.foto);
      const ajustes = prontos.map((it) => it.ajuste);
      const arquivo = await comporColagem(layout, fotos, ajustes);
      onPronto({ layout, fotos, ajustes }, arquivo, sobras);
    } catch (err) {
      setErro(textoDoErro(err));
      setGerando(false);
    }
  }

  const avisoSobras = sobras.length
    ? inicial
      ? sobras.length === 1
        ? '1 foto sai do layout e volta como Story separado.'
        : `${sobras.length} fotos saem do layout e voltam como Stories separados.`
      : sobras.length === 1
        ? 'A outra foto continua como Story separado.'
        : `As outras ${sobras.length} fotos continuam como Stories separados.`
    : null;

  return (
    <Dialog open onOpenChange={(o) => !o && !gerando && onCancelar()}>
      <DialogContent
        // Fora do quadro não fecha: um toque perdido ao lado não pode jogar fora seis enquadramentos.
        onInteractOutside={(e) => e.preventDefault()}
        className="flex h-[calc(94dvh_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] flex-col gap-3 overflow-y-auto sm:h-[min(94dvh,54rem)] sm:max-w-md"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <LayoutPanelLeft className="size-4" /> Layout
          </DialogTitle>
          <DialogDescription>{n} fotos num Story só, como o Layout da câmera do Instagram.</DialogDescription>
        </DialogHeader>

        {/* A paleta do app: os mesmos modelos, na mesma ordem e com o mesmo desenho de linha — é por ele
            que quem usa o Instagram acha o modelo, não por um nome. */}
        <div role="radiogroup" aria-label="Modelo do layout" className="flex shrink-0 justify-center gap-1">
          {LAYOUTS.map((l) => {
            const ativo = l.id === layout;
            return (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={ativo}
                aria-label={l.rotulo}
                title={l.rotulo}
                onClick={() => {
                  setLayout(l.id);
                  setSel(0);
                }}
                className={`grid size-11 shrink-0 place-items-center rounded-full transition-colors ${ativo ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}
              >
                <IconeDoModelo caixas={l.caixas} />
              </button>
            );
          })}
        </div>

        <div ref={palcoRef} className="flex min-h-48 flex-1 items-center justify-center">
          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{ width: largura, height: (largura * 16) / 9 }}
            className="relative box-content touch-none select-none overflow-hidden rounded-lg border-2 border-brand [-webkit-touch-callout:none]"
          >
            {caixas.map((c, i) => (
              <CaixaDaColagem
                key={i}
                indice={i}
                total={n}
                caixa={c}
                k={k}
                item={usados[i]}
                selecionada={i === selAtual}
                pegou={pegou === i}
                alvo={pegou !== null && pegou !== i && sobre === i}
                onEscolher={() => abrirGaleria(i)}
                onFocar={() => setSel(i)}
                onTecla={(e) => onTeclaNaCaixa(i, e)}
              />
            ))}
            {/* A linha-guia da câmera do app: mostra onde uma caixa acaba enquanto se monta, e não sai
                no arquivo — lá, como aqui, as fotos saem encostadas. */}
            <svg
              aria-hidden
              viewBox={`0 0 ${STORY_W} ${STORY_H}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 size-full"
              stroke="white"
              strokeOpacity={0.7}
            >
              <LinhasDoModelo caixas={caixas} />
            </svg>
            {zonas && (
              <>
                <FaixaCoberta lado="topo" fracao={FAIXA_TOPO} />
                <FaixaCoberta lado="base" fracao={FAIXA_BASE} />
              </>
            )}
          </div>
        </div>
        <p className="shrink-0 text-center text-xs text-muted-foreground">
          {faltam
            ? `Toque ${faltam === 1 ? 'na caixa vazia' : 'nas caixas vazias'} pra escolher ${faltam === 1 ? 'a foto' : 'as fotos'}.`
            : toque
              ? 'Arraste pra enquadrar, pinça pra aproximar, segure e leve pra outra caixa pra trocar.'
              : 'Arraste pra enquadrar, segure e leve pra outra caixa pra trocar.'}
        </p>

        {itemSel && (
          <div className="shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Foto {selAtual + 1}</span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={`Trocar a foto ${selAtual + 1} com a ${selAtual}`}
                  title="Trocar com a anterior"
                  disabled={selAtual === 0}
                  onClick={() => {
                    trocarCaixas(selAtual, selAtual - 1);
                    setSel(selAtual - 1);
                  }}
                >
                  <ArrowLeft className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={`Trocar a foto ${selAtual + 1} com a ${selAtual + 2}`}
                  title="Trocar com a seguinte"
                  disabled={selAtual >= n - 1}
                  onClick={() => {
                    trocarCaixas(selAtual, selAtual + 1);
                    setSel(selAtual + 1);
                  }}
                >
                  <ArrowRight className="size-4" />
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => abrirGaleria(selAtual)}>
                  <ImagePlus className="size-3.5" /> Trocar foto
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <span id="layout-zoom" className="text-xs text-muted-foreground">
                Aproximar
              </span>
              <Slider
                aria-labelledby="layout-zoom"
                value={[itemSel.ajuste.zoom]}
                min={1}
                max={ZOOM_MAX}
                step={0.01}
                onValueChange={([v]) => zoomEm(selAtual, v)}
              />
            </div>
          </div>
        )}

        <div className="flex shrink-0 items-start justify-between gap-3">
          <p className="text-xs text-muted-foreground">{avisoSobras}</p>
          <Button
            type="button"
            variant={zonas ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={zonas}
            onClick={() => setZonas((z) => !z)}
            title="Mostrar o que o Instagram cobre"
            className="shrink-0"
          >
            <ScanLine className="size-3.5" /> Cobertas
          </Button>
        </div>

        <input
          ref={inputRef}
          type="file"
          hidden
          accept="image/jpeg,image/png"
          onChange={(e) => aoEscolher(e.target.files?.[0])}
        />

        {erro && (
          <InlineAlert role="alert" className="shrink-0">
            {erro}
          </InlineAlert>
        )}
        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={onCancelar} disabled={gerando}>
            Cancelar
          </Button>
          <Button onClick={usar} disabled={!!faltam || gerando}>
            {gerando ? 'Montando…' : faltam ? `Falta${faltam > 1 ? 'm' : ''} ${faltam} foto${faltam > 1 ? 's' : ''}` : 'Usar este layout'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * O ícone de um modelo, desenhado como o app desenha: contorno arredondado e as linhas entre as
 * caixas, sem preenchimento. Sai das próprias caixas, então não diverge do que o modelo monta.
 */
function IconeDoModelo({ caixas }: { caixas: readonly Caixa[] }) {
  return (
    <svg aria-hidden viewBox={`0 0 ${STORY_W} ${STORY_H}`} className="h-7 w-auto overflow-visible" fill="none" stroke="currentColor">
      <rect x={0} y={0} width={STORY_W} height={STORY_H} rx={230} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <LinhasDoModelo caixas={caixas} largura={2} />
    </svg>
  );
}

/** As divisas entre as caixas (a borda de fora não): o desenho do ícone e a guia do editor. */
function LinhasDoModelo({ caixas, largura = 1 }: { caixas: readonly Caixa[]; largura?: number }) {
  return (
    <>
      {caixas.flatMap((c, i) => [
        c.x > 0 && (
          <line key={`v${i}`} x1={c.x} y1={c.y} x2={c.x} y2={c.y + c.h} strokeWidth={largura} vectorEffect="non-scaling-stroke" />
        ),
        c.y > 0 && (
          <line key={`h${i}`} x1={c.x} y1={c.y} x2={c.x + c.w} y2={c.y} strokeWidth={largura} vectorEffect="non-scaling-stroke" />
        ),
      ])}
    </>
  );
}

function CaixaDaColagem({
  indice,
  total,
  caixa,
  k,
  item,
  selecionada,
  pegou,
  alvo,
  onEscolher,
  onFocar,
  onTecla,
}: {
  indice: number;
  total: number;
  caixa: Caixa;
  k: number;
  item: Item | null;
  selecionada: boolean;
  pegou: boolean;
  alvo: boolean;
  onEscolher: () => void;
  onFocar: () => void;
  onTecla: (e: ReactKeyboardEvent) => void;
}) {
  const url = useUrlDoArquivo(item?.foto.file);
  const estilo = { left: caixa.x * k, top: caixa.y * k, width: caixa.w * k, height: caixa.h * k };

  if (!item) {
    return (
      <button
        type="button"
        data-caixa={indice}
        onClick={onEscolher}
        aria-label={`Escolher a foto ${indice + 1} de ${total}`}
        style={estilo}
        className="absolute flex flex-col items-center justify-center gap-0.5 rounded-[2px] border-2 border-dashed border-border bg-muted text-muted-foreground transition-colors hover:border-brand hover:text-foreground"
      >
        <Plus className="size-5" />
        <span className="text-[11px]">foto</span>
      </button>
    );
  }

  // A mesma janela que monta o arquivo (comporColagem): o que se vê na caixa é o que sobe.
  const { sx, sy, sw } = janela(item.foto.width, item.foto.height, caixa.w, caixa.h, item.ajuste);
  const s = (caixa.w * k) / sw;

  return (
    <div
      data-caixa={indice}
      tabIndex={0}
      role="group"
      aria-roledescription="caixa do layout"
      aria-label={`Foto ${indice + 1} de ${total}. Setas movem o enquadramento, mais e menos aproximam.`}
      onFocus={onFocar}
      onKeyDown={onTecla}
      style={estilo}
      className={`absolute cursor-grab overflow-hidden rounded-[2px] transition-[opacity,transform] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:cursor-grabbing ${pegou ? 'scale-95 opacity-60' : ''}`}
    >
      {url && (
        <img
          src={url}
          alt=""
          draggable={false}
          style={{
            width: item.foto.width * s,
            height: item.foto.height * s,
            transform: `translate(${-sx * s}px, ${-sy * s}px)`,
          }}
          className="pointer-events-none max-w-none origin-top-left select-none"
        />
      )}
      <span className="pointer-events-none absolute top-1 left-1 grid size-5 place-items-center rounded-full bg-black/65 text-[10px] font-bold text-white">
        {indice + 1}
      </span>
      {(selecionada || alvo) && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-0 ${alvo ? 'shadow-[inset_0_0_0_3px_var(--primary)]' : 'shadow-[inset_0_0_0_3px_var(--brand)]'}`}
        />
      )}
    </div>
  );
}

function useUrlDoArquivo(file: File | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}
