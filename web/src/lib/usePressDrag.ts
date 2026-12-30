import { useCallback, useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { lugarEm, passoDeRolagem, posicaoDepois } from './arraste';
import type { Caixa } from './arraste';

// Arrastar pra reordenar: UM gesto, o mesmo no dedo e no mouse. A grade do Planejar, a fila de mídia do
// compositor e a fita de Stories usam este.
//
// O que a pessoa vê: a peça sai do lugar e segue o dedo, as outras abrem espaço na hora, e soltar assenta a
// peça no lugar aberto. O que está na tela antes de soltar é o resultado.
//
// NADA DISSO PASSA PELO REACT durante o arraste: são estilos postos direto nos elementos. Re-renderizar a
// grade inteira a cada movimento do dedo é o que faria a peça ficar pra trás num celular. A lista só muda
// quando a peça é solta, e a ORDEM DOS ELEMENTOS NA PÁGINA também: mover no meio do gesto o elemento em que
// o dedo encostou pode cortar o toque.
//
// POR QUE SEGURAR NO TOQUE, e não arrastar direto. Pra o navegador não rolar a página junto, é preciso
// `preventDefault()` no `touchmove`, e isso não desfaz uma rolagem JÁ começada. Então nada acontece enquanto
// o dedo não fica parado um instante; passado ele, a peça é pega, e o primeiro `touchmove` seguinte já chega
// com o preventDefault posto. Mexeu ANTES disso, era rolagem: cancela. (`touch-action: none` nas peças
// resolveria e mataria a rolagem da grade, que ocupa a tela quase inteira no celular.) No mouse não há
// rolagem pra confundir: basta mover uns pixels com o botão apertado.
//
// SEM O DRAG-AND-DROP DO HTML (`draggable`). Ele não dispara a partir do dedo, no mouse não deixa desenhar o
// que está acontecendo, e no iPhone ligá-lo faz o sistema levantar a peça e cancelar este gesto. Pelo mesmo
// motivo as peças levam `[data-drag-key]`, que o index.css usa pra desligar o menu de salvar/copiar da
// imagem e a seleção de texto: os dois também cancelam o toque no meio.

/**
 * Quanto o dedo precisa ficar parado pra pegar a peça. Já foi 320ms, e parecia que o app demorava pra
 * responder. Uma rolagem começa antes disto, e a peça afunda no toque pra mostrar que foi sentida.
 */
const ESPERA_MS = 200;
/** Folga do dedo antes de pegar: acima dela era rolagem. */
const TOLERANCIA_PX = 10;
/** Quanto o mouse anda, com o botão apertado, pra ser arraste e não clique. */
const LIMIAR_MOUSE_PX = 4;
/**
 * Segurar PARADO até aqui abre a peça (`aoSegurar`). Foi 500ms, o segurar padrão do iPhone, e parecia
 * demora: a peça subia no dedo aos 200 e ficava ali, sem nada acontecer. Agora ela abre quando termina de
 * subir, e do encostar até ficar grande é um movimento só.
 */
const SEGURAR_MS = 350;
/** Com a peça aberta, quanto o dedo anda pra ela voltar a ser arraste. Mais que a folga normal: o dedo
 *  parado escorrega um pouco, e a peça fecharia sozinha. */
const VOLTA_AO_ARRASTE_PX = 18;
/** Peças abrindo espaço e assentando. Igual ao `--arraste-ms` do index.css. */
const ASSENTAR_MS = 180;
const CURVA = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

export interface PressDrag {
  /** Vai no elemento que ENVOLVE as peças. */
  containerRef: (el: HTMLElement | null) => void;
  /** Vai em cada peça. `movable` false não se move, mas recebe: soltar nela leva pro fim das que se movem. */
  itemProps: (key: string, movable: boolean) => {
    'data-drag-key': string;
    'data-drag-fixa'?: '';
    onPointerDown?: (e: ReactPointerEvent) => void;
    onContextMenu?: (e: ReactMouseEvent) => void;
  };
}

/** A peça na mão. Coordenadas dos lugares: relativas ao conteúdo do container, pra a rolagem não mexer nelas. */
interface NaMao {
  moveis: HTMLElement[];
  lugares: Caixa[];
  fixas: HTMLElement[];
  lugaresFixos: Caixa[];
  de: number;
  pra: number;
  /** A chave da peça cujo lugar está sob o dedo. */
  sobre: string;
  copia: HTMLElement;
  /** Onde, dentro da peça, o dedo pegou. */
  pegaX: number;
  pegaY: number;
  andou: boolean;
  /** O arraste está valendo na tela: as outras abrem espaço e as fixas se apagam. */
  movendo: boolean;
  rolaY: HTMLElement | null;
  rolaX: HTMLElement | null;
  quadro: number;
}

interface Gesto {
  id: number;
  mouse: boolean;
  el: HTMLElement;
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** Não se move: dela só sai o `aoSegurar`. */
  fixa: boolean;
  timer?: ReturnType<typeof setTimeout>;
  timerDeSegurar?: ReturnType<typeof setTimeout>;
  mao: NaMao | null;
  /** A peça foi aberta por este gesto, e é assim que se fecha. */
  fechar: (() => void) | null;
}

const semMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * O lugar da peça dentro do container, pelo LAYOUT (`offsetLeft`) e não pela tela: quem pega uma peça com
 * as outras ainda assentando do arraste anterior mediria lugares no meio do caminho.
 */
function caixaDe(el: HTMLElement, cont: HTMLElement): Caixa {
  const dentro = el.offsetParent === cont;
  return {
    x: el.offsetLeft + (dentro ? cont.clientLeft : -cont.offsetLeft),
    y: el.offsetTop + (dentro ? cont.clientTop : -cont.offsetTop),
    w: el.offsetWidth,
    h: el.offsetHeight,
  };
}

function quemRola(el: HTMLElement, eixo: 'x' | 'y'): HTMLElement | null {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const estilo = getComputedStyle(n);
    const rola = /auto|scroll/.test(eixo === 'y' ? estilo.overflowY : estilo.overflowX);
    if (rola && (eixo === 'y' ? n.scrollHeight > n.clientHeight + 1 : n.scrollWidth > n.clientWidth + 1)) return n;
  }
  return null;
}

/** A peça que segue o dedo: uma cópia solta por cima de tudo. A de verdade fica no lugar, apagada. */
function copiar(el: HTMLElement): HTMLElement {
  const r = el.getBoundingClientRect();
  const canto = (e: Element | null) => (e ? getComputedStyle(e).borderRadius : '0px');
  const copia = el.cloneNode(true) as HTMLElement;
  copia.removeAttribute('data-drag-key');
  copia.setAttribute('aria-hidden', 'true');
  copia.setAttribute('data-drag-copia', '');
  Object.assign(copia.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${r.width}px`,
    height: `${r.height}px`,
    margin: '0',
    opacity: '1',
    // A sombra acompanha o canto de quem é redondo, mesmo que o redondo seja o miolo da peça.
    borderRadius: canto(el) !== '0px' ? canto(el) : canto(el.firstElementChild),
    // A posição vai em `translate`, não em `transform`: o `scale` do index.css multiplicaria um `transform`, e
    // a peça escaparia do dedo quanto mais longe do canto da tela.
    transform: 'none',
    color: getComputedStyle(el).color,
  });
  copia.querySelectorAll('img').forEach((img) => {
    img.loading = 'eager';
    img.decoding = 'sync';
  });
  // Um `<video>` copiado nasce sem quadro nenhum e viraria um retângulo vazio na mão da pessoa.
  const videos = el.querySelectorAll('video');
  copia.querySelectorAll('video').forEach((v, i) => {
    const original = videos[i];
    const tela = document.createElement('canvas');
    tela.className = v.className;
    tela.width = original.videoWidth || 1;
    tela.height = original.videoHeight || 1;
    if (original.readyState >= 2) tela.getContext('2d')?.drawImage(original, 0, 0);
    v.replaceWith(tela);
  });
  return copia;
}

/** Terminar um arraste não é clicar na peça. Só o clique que nasce deste gesto é engolido, nunca o próximo. */
function engolirClique() {
  const engole = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    solta();
  };
  const solta = () => {
    window.removeEventListener('click', engole, true);
    window.removeEventListener('pointerdown', solta, true);
    clearTimeout(fim);
  };
  const fim = setTimeout(solta, 350);
  window.addEventListener('click', engole, true);
  window.addEventListener('pointerdown', solta, true);
}

/**
 * `onDrop(de, para)` recebe as chaves da peça e do lugar onde ela caiu, e devolve se a ordem MUDOU. Quem
 * muda a lista tem que mudar na hora (não depois de o servidor responder): é ela que segura as peças onde
 * o arraste as deixou. Devolvendo `false`, tudo volta pro lugar.
 *
 * `motivoDaFixa` é o que a peça na mão diz enquanto está sobre uma que não se move. É escrito NELA, e não na
 * de baixo, que o dedo e a própria peça estão tapando; e durante o gesto, e não num aviso depois dele, que é
 * quando a pessoa ainda pode escolher outro lugar.
 *
 * `aoSegurar` abre a peça quando o dedo (ou o botão do mouse) fica PARADO nela, e no clique direito. Vale
 * também pra que não se move. `caixa` é onde a peça está NA TELA agora, já erguida pelo dedo: é de lá que ela
 * cresce. Devolve como fechar, porque o gesto ainda não acabou: se o dedo sair do lugar, a peça aberta some e
 * o arraste segue, como o ícone na tela do iPhone. `null` = esta peça não abre.
 *
 * `aoPreparar` avisa um instante antes, quando já se sabe que não é rolagem: é a hora de adiantar o que a
 * abertura vai precisar.
 */
export function usePressDrag(
  onDrop: (de: string, para: string) => boolean,
  opcoes: {
    motivoDaFixa?: string;
    aoSegurar?: (key: string, el: HTMLElement, caixa: DOMRect) => (() => void) | null;
    aoPreparar?: (el: HTMLElement) => void;
  } = {}
): PressDrag {
  const container = useRef<HTMLElement | null>(null);
  const gesto = useRef<Gesto | null>(null);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const opcoesRef = useRef(opcoes);
  opcoesRef.current = opcoes;

  // As funções do gesto falam entre si e com listeners nativos, então são criadas uma vez só e leem tudo de
  // refs: estado do React chegaria velho aqui dentro.
  const acoes = useRef<{ comecar: (e: ReactPointerEvent, el: HTMLElement) => void; abandonar: () => void } | null>(null);
  if (!acoes.current) {
    const doConteudo = (cont: HTMLElement, x: number, y: number) => {
      const r = cont.getBoundingClientRect();
      return { x: x - r.left + cont.scrollLeft, y: y - r.top + cont.scrollTop };
    };

    const abrirEspaco = (m: NaMao) => {
      m.moveis.forEach((el, i) => {
        const para = m.lugares[posicaoDepois(i, m.de, m.pra)];
        const x = para.x - m.lugares[i].x;
        const y = para.y - m.lugares[i].y;
        el.style.translate = x || y ? `${x}px ${y}px` : '';
      });
    };

    const seguir = (g: Gesto) => {
      const m = g.mao;
      const cont = container.current;
      if (!m || !cont) return;
      m.copia.style.translate = `${g.x - m.pegaX}px ${g.y - m.pegaY}px`;
      const p = doConteudo(cont, g.x, g.y);
      const movel = lugarEm(m.lugares, p.x, p.y);
      const fixo = movel === -1 ? lugarEm(m.lugaresFixos, p.x, p.y) : -1;
      // Fora de todos os lugares, fica valendo o último: soltar faz o que a tela está mostrando.
      if (movel === -1 && fixo === -1) return;
      const motivo = opcoesRef.current.motivoDaFixa;
      if (movel === -1 && motivo) m.copia.setAttribute('data-motivo', motivo);
      else m.copia.removeAttribute('data-motivo');
      m.sobre = (movel === -1 ? m.fixas[fixo] : m.moveis[movel]).dataset.dragKey ?? '';
      const pra = movel === -1 ? m.moveis.length - 1 : movel;
      if (pra === m.pra) return;
      m.pra = pra;
      comecouAMover(m);
      abrirEspaco(m);
    };

    // Só quando a peça sai do lugar. Ligar isto já ao pegar apagava dezenas de publicados, cada um com a sua
    // transição, justo no instante em que a peça segurada parada ia abrir.
    const comecouAMover = (m: NaMao) => {
      if (m.movendo) return;
      m.movendo = true;
      container.current?.setAttribute('data-arrastando', '');
      document.documentElement.setAttribute('data-arrastando', '');
    };

    const rolarNasBordas = (g: Gesto) => {
      const m = g.mao;
      const cont = container.current;
      if (!m || !cont) return;
      if (g.fechar) {
        m.quadro = requestAnimationFrame(() => rolarNasBordas(g));
        return;
      }
      const r = cont.getBoundingClientRect();
      const topo = Math.min(...m.lugares.map((c) => c.y)) + r.top - cont.scrollTop;
      const pe = Math.max(...m.lugares.map((c) => c.y + c.h)) + r.top - cont.scrollTop;
      const esq = Math.min(...m.lugares.map((c) => c.x)) + r.left - cont.scrollLeft;
      const dir = Math.max(...m.lugares.map((c) => c.x + c.w)) + r.left - cont.scrollLeft;
      let rolou = false;
      if (m.rolaY && Math.abs(g.y - g.y0) > TOLERANCIA_PX) {
        const v = m.rolaY.getBoundingClientRect();
        const passo = passoDeRolagem(g.y, v.top, v.bottom, topo, pe);
        if (passo) {
          m.rolaY.scrollTop += passo;
          rolou = true;
        }
      }
      if (m.rolaX && Math.abs(g.x - g.x0) > TOLERANCIA_PX) {
        const v = m.rolaX.getBoundingClientRect();
        const passo = passoDeRolagem(g.x, v.left, v.right, esq, dir);
        if (passo) {
          m.rolaX.scrollLeft += passo;
          rolou = true;
        }
      }
      // O dedo parou na borda, mas o que está embaixo dele mudou.
      if (rolou) seguir(g);
      m.quadro = requestAnimationFrame(() => rolarNasBordas(g));
    };

    const pegar = (g: Gesto) => {
      const cont = container.current;
      const el = g.el;
      if (!cont || !cont.contains(el)) return abandonar();
      const todas = Array.from(cont.querySelectorAll<HTMLElement>('[data-drag-key]'));
      const moveis = todas.filter((e) => !('dragFixa' in e.dataset));
      const fixas = todas.filter((e) => 'dragFixa' in e.dataset);
      const de = moveis.indexOf(el);
      if (de === -1) return abandonar();
      el.removeAttribute('data-drag-tocando');
      const r = el.getBoundingClientRect();
      const copia = copiar(el);
      g.mao = {
        moveis,
        lugares: moveis.map((e) => caixaDe(e, cont)),
        fixas,
        lugaresFixos: fixas.map((e) => caixaDe(e, cont)),
        de,
        pra: de,
        sobre: el.dataset.dragKey ?? '',
        copia,
        pegaX: g.x0 - r.left,
        pegaY: g.y0 - r.top,
        andou: false,
        movendo: false,
        rolaY: quemRola(cont, 'y'),
        rolaX: quemRola(cont, 'x'),
        quadro: 0,
      };
      copia.style.translate = `${r.left}px ${r.top}px`;
      document.body.appendChild(copia);
      el.setAttribute('data-drag-lugar', '');
      // O estado de partida precisa ir pra tela antes: é dele que a peça "sai do lugar".
      void copia.offsetWidth;
      copia.setAttribute('data-na-mao', '');
      // A confirmação física, onde existe (o Safari do iPhone não tem).
      navigator.vibrate?.(10);
      seguir(g);
      g.mao.quadro = requestAnimationFrame(() => rolarNasBordas(g));
    };

    const abrir = (g: Gesto) => {
      const el = g.el;
      if (!container.current?.contains(el)) return;
      const caixa = (g.mao?.copia ?? el).getBoundingClientRect();
      g.fechar = opcoesRef.current.aoSegurar?.(el.dataset.dragKey ?? '', el, caixa) ?? null;
      baixar(el);
      if (!g.fechar) return;
      // A peça agora está grande no meio da tela: a da mão, por cima, seria uma segunda.
      if (g.mao) g.mao.copia.style.visibility = 'hidden';
      navigator.vibrate?.(10);
    };

    const ouvir = (liga: boolean) => {
      const f = liga ? window.addEventListener : window.removeEventListener;
      f('pointermove', mover as EventListener);
      f('pointerup', soltar as EventListener);
      f('pointercancel', cancelar as EventListener);
      f('blur', cancelar);
      f('keydown', tecla as EventListener, true);
    };

    const baixar = (el: HTMLElement) => {
      el.removeAttribute('data-drag-tocando');
      el.removeAttribute('data-drag-erguida');
    };

    const encerrar = (g: Gesto) => {
      clearTimeout(g.timer);
      clearTimeout(g.timerDeSegurar);
      if (g.mao) cancelAnimationFrame(g.mao.quadro);
      baixar(g.el);
      gesto.current = null;
      ouvir(false);
    };

    /** Assenta a cópia sobre o lugar final da peça, e só então mostra a de verdade. */
    const assentar = (g: Gesto, m: NaMao) => {
      const cont = container.current;
      const fim = () => {
        m.copia.remove();
        g.el.removeAttribute('data-drag-lugar');
      };
      if (!cont || !cont.contains(g.el) || g.fechar || semMovimento()) return fim();
      const r = cont.getBoundingClientRect();
      const c = caixaDe(g.el, cont);
      const x = c.x + r.left - cont.scrollLeft;
      const y = c.y + r.top - cont.scrollTop;
      m.copia.removeAttribute('data-na-mao');
      m.copia.removeAttribute('data-motivo');
      const voo = m.copia.animate(
        [{ translate: m.copia.style.translate }, { translate: `${x}px ${y}px` }],
        { duration: ASSENTAR_MS, easing: CURVA, fill: 'forwards' }
      );
      voo.onfinish = fim;
      voo.oncancel = fim;
    };

    const terminar = (g: Gesto, vale: boolean) => {
      const m = g.mao;
      encerrar(g);
      // Soltar deixa a peça aberta. O clique que viria do mesmo toque abriria o detalhe por cima dela.
      if (g.fechar) engolirClique();
      if (!m) return;
      const cont = container.current;
      const de = g.el.dataset.dragKey ?? '';
      let mudou = false;
      if (vale && m.sobre !== de) {
        // `flushSync`: a lista nova tem que estar na página ANTES de as peças perderem o deslocamento, no
        // mesmo quadro. Um quadro de diferença e a grade pisca na ordem antiga.
        flushSync(() => {
          mudou = onDropRef.current(de, m.sobre);
        });
      }
      document.documentElement.removeAttribute('data-arrastando');
      const limpar = () => m.moveis.forEach((e) => (e.style.translate = ''));
      if (mudou) {
        // As peças já estão onde a lista nova as põe: some o deslocamento sem animar.
        cont?.removeAttribute('data-arrastando');
        limpar();
      } else {
        limpar();
        setTimeout(() => !gesto.current?.mao && cont?.removeAttribute('data-arrastando'), ASSENTAR_MS);
      }
      assentar(g, m);
      if (m.andou && !g.fechar) engolirClique();
    };

    const mover = (e: PointerEvent) => {
      const g = gesto.current;
      if (!g || e.pointerId !== g.id) return;
      // O botão foi solto fora da janela, e ninguém avisou.
      if (g.mouse && e.buttons === 0) return terminar(g, false);
      g.x = e.clientX;
      g.y = e.clientY;
      const andou = Math.hypot(g.x - g.x0, g.y - g.y0);
      if (g.fechar) {
        if (g.fixa || andou <= VOLTA_AO_ARRASTE_PX) return;
        g.fechar();
        g.fechar = null;
        if (g.mao) g.mao.copia.style.visibility = '';
      }
      const saiu = andou > (g.mouse ? LIMIAR_MOUSE_PX : TOLERANCIA_PX);
      if (saiu) clearTimeout(g.timerDeSegurar);
      if (!g.mao) {
        // No toque, sair do lugar antes de a peça ser pega é rolagem. A fixa nunca é pega.
        if (saiu && g.mouse && !g.fixa) pegar(g);
        else if (saiu) return encerrar(g);
        if (!g.mao) return;
      }
      if (saiu) {
        g.mao.andou = true;
        comecouAMover(g.mao);
      }
      seguir(g);
    };
    const soltar = (e: PointerEvent) => {
      const g = gesto.current;
      if (g && e.pointerId === g.id) terminar(g, true);
    };
    const cancelar = (e: Event) => {
      const g = gesto.current;
      if (g && (!('pointerId' in e) || e.pointerId === g.id)) terminar(g, false);
    };
    // Esc devolve a peça. Fica só com o arraste: o mesmo Esc não fecha o editor que está por baixo.
    const tecla = (e: KeyboardEvent) => {
      const g = gesto.current;
      if (e.key !== 'Escape' || !g?.mao || g.fechar) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      terminar(g, false);
    };
    function abandonar() {
      const g = gesto.current;
      if (!g) return;
      const m = g.mao;
      encerrar(g);
      m?.copia.remove();
      if (m) document.documentElement.removeAttribute('data-arrastando');
    }

    acoes.current = {
      abandonar,
      comecar: (e, el) => {
        if (gesto.current || !e.isPrimary || e.button !== 0) return;
        const fixa = 'dragFixa' in el.dataset;
        if (fixa && !opcoesRef.current.aoSegurar) return;
        const g: Gesto = {
          id: e.pointerId,
          mouse: e.pointerType === 'mouse',
          el,
          x0: e.clientX,
          y0: e.clientY,
          x: e.clientX,
          y: e.clientY,
          fixa,
          mao: null,
          fechar: null,
        };
        gesto.current = g;
        if (!g.mouse) {
          el.setAttribute('data-drag-tocando', '');
          // A que não se move sobe no lugar dela: sem isso, nada diria que ela também está respondendo.
          g.timer = setTimeout(() => {
            opcoesRef.current.aoPreparar?.(el);
            if (!fixa) return pegar(g);
            el.removeAttribute('data-drag-tocando');
            el.setAttribute('data-drag-erguida', '');
          }, ESPERA_MS);
        }
        if (opcoesRef.current.aoSegurar) g.timerDeSegurar = setTimeout(() => abrir(g), SEGURAR_MS);
        ouvir(true);
      },
    };
  }

  // Registrado à mão, e não pelo `onTouchMove` do React, porque precisa ser NÃO-PASSIVO: num listener
  // passivo o preventDefault é ignorado e a página rola por baixo do arraste.
  const naoRole = useRef((e: TouchEvent) => {
    if (gesto.current?.mao || gesto.current?.fechar) e.preventDefault();
  });
  const containerRef = useCallback((el: HTMLElement | null) => {
    container.current?.removeEventListener('touchmove', naoRole.current);
    container.current = el;
    el?.addEventListener('touchmove', naoRole.current, { passive: false });
  }, []);

  useEffect(() => () => acoes.current?.abandonar(), []);

  const itemProps = useCallback(
    (key: string, movable: boolean) => ({
      'data-drag-key': key,
      ...(movable ? {} : { 'data-drag-fixa': '' as const }),
      onPointerDown: (e: ReactPointerEvent) => acoes.current?.comecar(e, e.currentTarget as HTMLElement),
      onContextMenu: (e: ReactMouseEvent) => {
        // No Android, segurar o dedo abre o menu de contexto do navegador, por cima deste gesto.
        const toque = (e.nativeEvent as PointerEvent).pointerType === 'touch';
        if (toque || (gesto.current && !gesto.current.mouse)) return e.preventDefault();
        // O clique direito é o segurar de quem está no mouse. Sem `aoSegurar`, é o menu normal.
        if (!opcoesRef.current.aoSegurar) return;
        acoes.current?.abandonar();
        const el = e.currentTarget as HTMLElement;
        if (opcoesRef.current.aoSegurar(key, el, el.getBoundingClientRect())) e.preventDefault();
      },
    }),
    []
  );

  return { containerRef, itemProps };
}
