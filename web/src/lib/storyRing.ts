// Imports RELATIVOS, não pelo alias `@/`, pelo mesmo motivo de `gridTiles.ts`: este módulo é coberto
// por teste, e o vitest da raiz não conhece os aliases do Vite do `web/`.
import type { Post, Target } from './types';
import { igFormatOf } from './platforms';

// O anel de Stories em volta da foto do perfil, no Planejar.
//
// No app o anel diz a quem ASSISTE se aquilo já foi visto. Quem planeja precisa de outra coisa: se o
// Story está na fila, em rascunho, se falhou ou se já está no ar. Por isso o anel fala o vocabulário
// de status do resto do app (tracejado = rascunho, vermelho = falhou) com as cores da ATENTA!, e não
// o gradiente do Instagram — que nem poderia (PLATFORM_COLORS só em indicador de plataforma).
//
// Fica fora do componente, e com teste, pelo motivo de sempre: é a parte que erra em silêncio. Um
// Story que some do anel não quebra nada, só deixa de ser visto.

/** O estado de UM quadro, já reduzido ao que o anel distingue. */
export type EstadoQuadro = 'fila' | 'rascunho' | 'falhou' | 'no_ar';

export interface QuadroDoAnel {
  post: Post;
  target: Target;
  estado: EstadoQuadro;
  /** Quando sai, ou quando saiu. É a ordem do anel e do visualizador. */
  at: string;
}

export interface Anel {
  /** O estado que pinta o anel inteiro quando ele não cabe em arcos. Falha prevalece sobre tudo. */
  estado: EstadoQuadro | 'nenhum';
  quadros: QuadroDoAnel[];
  /** O próximo a sair (ISO), se houver algo na fila. */
  proximo: string | null;
}

/**
 * A janela do anel: 24h pra trás (o que ainda está no ar, ou o que falhou e precisa de você) e 24h
 * pra frente (o que vem aí). É a vida de um Story. O que vai além disso é planejamento de semana, e
 * o lugar dele não é um anel em volta de uma foto.
 */
export const JANELA_ANEL_MS = 24 * 3_600_000;

/** Acima disto os arcos ficam finos demais pra contar; o anel vira contínuo e o número vai pro rótulo. */
export const ARCOS_MAX = 10;

function estadoDe(t: Target): EstadoQuadro | null {
  switch (t.status) {
    case 'queued':
    case 'publishing':
    case 'processing':
      return 'fila';
    case 'draft':
      return 'rascunho';
    case 'failed':
    case 'ambiguous':
      return 'falhou';
    case 'published':
      return 'no_ar';
    default:
      // Cancelado não vai sair, e não precisa de você: fora do anel.
      return null;
  }
}

/** Os Stories desta conta que o anel mostra, na ordem em que saem. */
export function montarAnel(posts: Post[], accountId: string, agora: number): Anel {
  const quadros: QuadroDoAnel[] = [];
  for (const post of posts) {
    for (const target of post.targets) {
      if (target.platform !== 'instagram' || target.account_id !== accountId) continue;
      if (igFormatOf(target.options) !== 'story') continue;
      const estado = estadoDe(target);
      if (!estado) continue;
      // O publicado conta do momento em que saiu (pode ter sido bem depois do horário, numa
      // sequência que esperou a vez); o resto, do horário marcado.
      const at = estado === 'no_ar' ? (target.published_at ?? post.scheduled_for) : post.scheduled_for;
      const t = Date.parse(at);
      if (estado === 'no_ar') {
        // Story some em 24h: publicado há mais que isso já não está no ar.
        if (t < agora - JANELA_ANEL_MS || t > agora) continue;
      } else if (t < agora - JANELA_ANEL_MS || t > agora + JANELA_ANEL_MS) {
        continue;
      }
      quadros.push({ post, target, estado, at });
    }
  }
  quadros.sort((a, b) => a.at.localeCompare(b.at) || a.post.id.localeCompare(b.post.id));

  const tem = (e: EstadoQuadro) => quadros.some((q) => q.estado === e);
  const estado: Anel['estado'] = tem('falhou')
    ? 'falhou'
    : tem('fila')
      ? 'fila'
      : tem('rascunho')
        ? 'rascunho'
        : tem('no_ar')
          ? 'no_ar'
          : 'nenhum';
  const proximo = quadros.find((q) => q.estado === 'fila')?.at ?? null;
  return { estado, quadros, proximo };
}

// As cores são tokens do tema, nunca hex: o rascunho é o roxo apagado (o "tracejado" de um arco é
// o próprio espaço entre eles), e o que já saiu é o cinza da borda, como o "visto" do app — nada a
// fazer ali.
const COR: Record<EstadoQuadro, string> = {
  fila: 'var(--brand)',
  rascunho: 'color-mix(in oklch, var(--brand) 35%, transparent)',
  falhou: 'var(--destructive)',
  no_ar: 'var(--border)',
};

/**
 * O fundo do anel, em `conic-gradient`. É fundo e não `border` nem SVG porque o anel precisa
 * atravessar a animação de abertura sem esticar, e o motion só corrige a escala de `borderRadius` e
 * `boxShadow` — borda e SVG distorcem (motion.dev, "Layout animations").
 *
 * Um arco por quadro, começando no topo e andando no sentido do relógio, que é a ordem em que saem:
 * de relance, "quantos" e "até onde já foi".
 */
export function fundoDoAnel(anel: Anel): string | undefined {
  const n = anel.quadros.length;
  if (n === 0 || anel.estado === 'nenhum') return undefined;
  // Só rascunho: tracejado, como o rascunho em todo o resto do app.
  if (anel.estado === 'rascunho') {
    return `repeating-conic-gradient(${COR.fila} 0deg 14deg, transparent 14deg 24deg)`;
  }
  if (n > ARCOS_MAX) return COR[anel.estado];
  if (n === 1) return COR[anel.quadros[0].estado];

  const fatia = 360 / n;
  const folga = 5; // graus de vão entre dois arcos
  const paradas: string[] = [];
  anel.quadros.forEach((q, i) => {
    const ini = i * fatia + folga / 2;
    const fim = (i + 1) * fatia - folga / 2;
    paradas.push(`transparent ${(i * fatia).toFixed(2)}deg ${ini.toFixed(2)}deg`);
    paradas.push(`${COR[q.estado]} ${ini.toFixed(2)}deg ${fim.toFixed(2)}deg`);
    paradas.push(`transparent ${fim.toFixed(2)}deg ${((i + 1) * fatia).toFixed(2)}deg`);
  });
  return `conic-gradient(${paradas.join(', ')})`;
}

const plural = (q: number, um: string, muitos: string) => `${q} ${q === 1 ? um : muitos}`;

/**
 * O nome acessível da foto. A cor do anel nunca é o único sinal: quem não enxerga o anel (ou não
 * distingue roxo de vermelho) ouve o mesmo que ele diz. `quando` formata o horário — vem de fora
 * pra a função continuar pura.
 */
export function rotuloDoAnel(anel: Anel, conta: string, quando: (iso: string) => string): string {
  if (!anel.quadros.length) return `Criar para ${conta}`;
  const conta_ = (e: EstadoQuadro) => anel.quadros.filter((q) => q.estado === e).length;
  const partes: string[] = [];
  if (conta_('falhou')) partes.push(plural(conta_('falhou'), 'Story falhou', 'Stories falharam'));
  if (conta_('fila')) {
    partes.push(`${conta_('fila')} na fila${anel.proximo ? `, o próximo sai ${quando(anel.proximo)}` : ''}`);
  }
  if (conta_('rascunho')) partes.push(plural(conta_('rascunho'), 'rascunho', 'rascunhos'));
  if (conta_('no_ar')) partes.push(`${conta_('no_ar')} no ar`);
  return `Ver Stories de ${conta}: ${partes.join(', ')}`;
}
