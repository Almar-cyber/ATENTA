import { describe, expect, it } from 'vitest';
import { arquivosDaPeca, linkDaPeca, opcoesDaPeca } from '../web/src/lib/opcoesDaPeca.js';
import { buildTiles } from '../web/src/lib/gridTiles.js';
import type { GridPreview, Media, Post, PostStatus, Target } from '../web/src/lib/types.js';
import type { FeedItem } from '../web/src/lib/api.js';

// As opções que aparecem ao segurar uma peça da grade. Oferecer o que o servidor recusa é um beco sem
// saída, e oferecer Editar no que já está saindo é corrida com o poller.

const foto = (id: string, mime = 'image/jpeg'): Media =>
  ({ id, public_url: `https://m/${id}`, mime_type: mime, storage_key: id }) as Media;

function peca(status: PostStatus, over: Partial<Target> = {}, outros: PostStatus[] = []) {
  const alvo = (id: string, s: PostStatus, mais: Partial<Target> = {}) =>
    ({ id, platform: 'instagram', account_id: 'a1', status: s, options: { format: 'post' }, external_url: null, external_post_id: null, published_at: null, media: [foto('m1')], ...mais }) as Target;
  const post = {
    id: 'p1',
    scheduled_for: '2027-01-01T10:00:00Z',
    sem_data: false,
    targets: [alvo('t1', status, over), ...outros.map((s, i) => ({ ...alvo(`o${i}`, s), platform: 'facebook' }) as Target)],
  } as Post;
  return buildTiles([post], [], [])[0];
}

const doFeed = (over: Partial<FeedItem> = {}) =>
  buildTiles([], [{ id: 'f1', thumbnail_url: 'https://cdn/f1', permalink: 'https://ig/p/1', caption: null, published_at: '2026-12-01T10:00:00Z', is_video: false, is_reel: false, is_carousel: false, ...over }], [])[0];

describe('opcoesDaPeca', () => {
  it('na fila: editar, duplicar e excluir', () => {
    expect(opcoesDaPeca(peca('queued'))).toEqual(['editar', 'duplicar', 'excluir']);
  });

  it('rascunho também vai pra fila', () => {
    expect(opcoesDaPeca(peca('draft'))).toEqual(['editar', 'fila', 'duplicar', 'excluir']);
  });

  it('publicado não se edita, mas abre no Instagram', () => {
    const tile = peca('published', { external_url: 'https://ig/p/9', published_at: '2026-12-01T10:00:00Z' });
    expect(opcoesDaPeca(tile)).toEqual(['instagram', 'duplicar', 'excluir']);
    expect(linkDaPeca(tile)).toBe('https://ig/p/9');
  });

  it.each(['publishing', 'processing'] as PostStatus[])('%s: nada, porque está saindo agora', (status) => {
    expect(opcoesDaPeca(peca(status))).toEqual([]);
  });

  it('outro destino já publicado tranca a edição', () => {
    expect(opcoesDaPeca(peca('queued', {}, ['published']))).not.toContain('editar');
  });

  it('postado direto no app: só abrir lá', () => {
    expect(opcoesDaPeca(doFeed())).toEqual(['instagram']);
    expect(opcoesDaPeca(doFeed({ permalink: null, thumbnail_url: null }))).toEqual([]);
  });

  it('ideia: agendar e remover', () => {
    const ideia = { id: 'i1', media_asset_id: 'm', public_url: 'https://m/i1', mime_type: 'image/jpeg', sort_at: '2027-01-01T10:00:00Z' } as GridPreview;
    expect(opcoesDaPeca(buildTiles([], [], [ideia])[0])).toEqual(['agendar', 'remover']);
  });

  it('nunca passa de quatro, que é o que cabe lado a lado', () => {
    for (const s of ['draft', 'queued', 'publishing', 'processing', 'published', 'ambiguous'] as PostStatus[]) {
      expect(opcoesDaPeca(peca(s, { external_url: 'https://ig/p/9', published_at: '2026-12-01T10:00:00Z' })).length).toBeLessThanOrEqual(4);
    }
  });
});

describe('arquivosDaPeca', () => {
  it('traz o carrossel inteiro, na ordem, dizendo o que é vídeo', () => {
    const tile = peca('queued', { media: [foto('a'), foto('b', 'video/mp4')] });
    expect(arquivosDaPeca(tile).map((a) => [a.url, a.video])).toEqual([
      ['https://m/a', false],
      ['https://m/b', true],
    ]);
  });

  it('sem a nossa cópia, usa a capa do Instagram', () => {
    const tile = peca('published', { media: [], published_at: '2026-10-01T10:00:00Z' });
    if (tile.kind !== 'post') throw new Error('esperava um post');
    expect(arquivosDaPeca({ ...tile, feedThumb: 'https://cdn/capa' })).toEqual([{ url: 'https://cdn/capa', video: false }]);
  });
});
