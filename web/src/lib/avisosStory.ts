import type { Post, Target } from './types';

/**
 * Quais avisos do "eu posto no app" o iPhone deveria ter marcados agora. Pura, pra ter teste: quem
 * marca e desmarca no aparelho é `avisosNoAparelho.ts`.
 *
 * As regras:
 * - Só Story do "eu posto no app" (`options.lembrete`) que está na fila. Rascunho não avisa (é a
 *   mesma regra do sino), e o que o ATENTA publica sozinho não precisa da pessoa.
 * - **Uma sequência avisa uma vez**, no primeiro quadro. Cinco Stories seguidos são cinco avisos
 *   num minuto, e o painel já passa de um quadro pro seguinte no "Já postei".
 * - Só o que ainda vai chegar. O que já passou da hora está no sino e no Painel.
 * - No máximo `AVISOS_MAX`: o iPhone guarda até 64 avisos marcados por app e descarta o resto em
 *   silêncio. Ficam os mais próximos; os outros entram conforme estes saem.
 */
export const AVISOS_MAX = 60;

export interface AvisoDeStory {
  /** Número estável por destino: é por ele que o aviso é trocado ou desmarcado depois. */
  id: number;
  at: Date;
  postId: string;
  targetId: string;
  conta: string;
}

export function avisosDesejados(posts: Post[], agora: number): AvisoDeStory[] {
  const primeiro = new Map<string, { post: Post; target: Target }>();
  for (const post of posts) {
    for (const target of post.targets) {
      if (target.options?.lembrete !== true || target.status !== 'queued') continue;
      const sequencia = target.options?.sequencia;
      const grupo = typeof sequencia === 'string' ? `seq:${target.account_id}:${sequencia}` : `t:${target.id}`;
      const atual = primeiro.get(grupo);
      if (!atual || post.scheduled_for < atual.post.scheduled_for) primeiro.set(grupo, { post, target });
    }
  }
  return [...primeiro.values()]
    .map(({ post, target }) => ({
      id: idDoAviso(target.id),
      at: new Date(post.scheduled_for),
      postId: post.id,
      targetId: target.id,
      conta: target.account_name,
    }))
    .filter((a) => a.at.getTime() > agora)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, AVISOS_MAX);
}

/**
 * O iPhone identifica cada aviso por um inteiro de 32 bits, e o destino tem id de texto. FNV-1a,
 * positivo: o mesmo destino dá sempre o mesmo número, entre aberturas do app.
 */
export function idDoAviso(targetId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < targetId.length; i++) {
    h ^= targetId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 1) || 1;
}
