// Imports relativos, sem o alias `@/`: este módulo é coberto por teste, que roda sem os aliases do Vite.
import type { Post, Target } from './types';
import type { Tile } from './gridTiles';
import { isVideoMime } from './platforms';

/** O que dá pra fazer com uma peça da grade sem abrir o detalhe dela. */
export type Opcao =
  | 'editar'
  | 'fila'
  | 'agendar'
  | 'duplicar'
  | 'instagram'
  | 'excluir'
  | 'remover';

// Espelha o guard do PATCH no servidor: cancelado e falhou continuam editáveis de propósito, que é o caso
// de reaproveitar a peça em vez de refazer. Um destino fora disto tranca o post inteiro.
const EDITAVEL = new Set<Target['status']>(['draft', 'queued', 'canceled', 'failed']);

export function podeEditar(post: Post): boolean {
  return post.targets.every((t) => EDITAVEL.has(t.status));
}

/** Um arquivo pra ver grande. `reserva` é a capa do Instagram, pra quando a nossa cópia já foi apagada. */
export interface ArquivoGrande {
  url: string;
  video: boolean;
  reserva?: string;
}

/** O que há pra ver em tamanho grande, na ordem do carrossel. Vazio = nada (post só de texto). */
export function arquivosDaPeca(tile: Tile): ArquivoGrande[] {
  if (tile.kind === 'preview') {
    const { public_url, mime_type } = tile.preview;
    return public_url ? [{ url: public_url, video: isVideoMime(mime_type) }] : [];
  }
  // Do que foi postado direto no app só existe a capa, inclusive de vídeo e de carrossel.
  if (tile.kind === 'feed') return tile.item.thumbnail_url ? [{ url: tile.item.thumbnail_url, video: false }] : [];
  const nossos = tile.target.media.flatMap((m) =>
    m.public_url ? [{ url: m.public_url, video: isVideoMime(m.mime_type), reserva: tile.feedThumb ?? undefined }] : []
  );
  if (nossos.length) return nossos;
  return tile.feedThumb ? [{ url: tile.feedThumb, video: false }] : [];
}

/** O endereço da peça no Instagram, se ela já saiu. */
export function linkDaPeca(tile: Tile): string | null {
  if (tile.kind === 'feed') return tile.item.permalink;
  return tile.kind === 'post' && tile.target.status === 'published' ? tile.target.external_url : null;
}

/**
 * As opções de uma peça, na ordem em que aparecem: mexer primeiro, e por último o que tira a peça dali.
 *
 * Só entra o que o servidor aceitaria naquele estado. O resto (reativar, o motivo de uma falha, o "Já
 * postei") continua no detalhe, que é o toque simples. Aqui são no máximo quatro, que é o que cabe lado a
 * lado num celular (ver PecaGrande). "Cancelar" fica de fora de propósito: numa janela que se abre por cima
 * da tela a palavra quer dizer "fechar", e o toque tiraria o post da fila.
 */
export function opcoesDaPeca(tile: Tile): Opcao[] {
  if (tile.kind === 'preview') return ['agendar', 'remover'];
  const opcoes: Opcao[] = [];
  if (linkDaPeca(tile)) opcoes.push('instagram');
  if (tile.kind === 'feed') return opcoes;

  const { post, target } = tile;
  // O poller está falando com a rede agora: mexer aqui seria corrida com ele.
  if (target.status === 'publishing' || target.status === 'processing') return opcoes;
  if (podeEditar(post)) opcoes.push('editar');
  if (target.status === 'draft') opcoes.push('fila');
  opcoes.push('duplicar');
  opcoes.push('excluir');
  return opcoes;
}
