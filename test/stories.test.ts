import { afterEach, describe, expect, it } from 'vitest';
import {
  STORY_GAP_MINUTES,
  atalhosDeQuando,
  criarSequenciaDeStories,
  horaLocal,
  problemaDoStory,
  subirFila,
} from '../web/src/lib/stories.js';
import { eh916, encaixeInteiro } from '../web/src/lib/storyImage.js';
import type { QueuedMedia } from '../web/src/lib/types.js';

// O editor de Story ("Story primeiro") e o compositor de post criam a sequência pelo MESMO código.
// O que pode errar em silêncio aqui: um Story que sai fora de ordem, sem o id que garante a ordem,
// ou uma foto que a prévia mostra de um jeito e sobe de outro.

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Um fetch falso que guarda o que foi enviado pra /api/posts e /api/media. */
function capturar() {
  const posts: Record<string, unknown>[] = [];
  let midias = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/posts') {
      posts.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: `p${posts.length}`, target_count: 1 }), { status: 201 });
    }
    if (url === '/api/media') {
      midias++;
      return new Response(JSON.stringify({ id: `md-novo-${midias}` }), { status: 201 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { posts, enviadas: () => midias };
}

function midia(over: Partial<QueuedMedia> = {}): QueuedMedia {
  return { key: crypto.randomUUID(), name: 'x.jpg', mime_type: 'image/jpeg', ...over };
}

describe('criarSequenciaDeStories', () => {
  it('um post por arquivo, na ordem, espaçados, todos com o mesmo id de sequência', async () => {
    const { posts } = capturar();
    const inicio = Date.parse('2026-12-19T12:00:00Z');
    await criarSequenciaDeStories({ base: { body: 'nota' }, contas: ['a1'], midias: ['m1', 'm2', 'm3'], inicio });

    expect(posts.map((p) => p.media_asset_ids)).toEqual([['m1'], ['m2'], ['m3']]);
    expect(posts.map((p) => p.scheduled_for)).toEqual([
      '2026-12-19T12:00:00.000Z',
      new Date(inicio + STORY_GAP_MINUTES * 60_000).toISOString(),
      new Date(inicio + 2 * STORY_GAP_MINUTES * 60_000).toISOString(),
    ]);
    const ids = new Set(posts.map((p) => p.instagram_story_sequence));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toBeTruthy();
    // Sem formato o adapter cai na regra antiga, e uma foto sairia como post de feed.
    expect(posts.every((p) => p.instagram_format === 'story')).toBe(true);
    expect(posts.every((p) => p.body === 'nota')).toBe(true);
  });

  it('um Story só não leva id de sequência — sai como sempre saiu', async () => {
    const { posts } = capturar();
    await criarSequenciaDeStories({ base: { body: '' }, contas: ['a1'], midias: ['m1'], inicio: Date.now() });
    expect(posts).toHaveLength(1);
    expect(posts[0].instagram_story_sequence).toBeUndefined();
  });

  it('o "eu posto no app" e o rascunho viajam em todos os quadros', async () => {
    const { posts } = capturar();
    await criarSequenciaDeStories({
      base: { body: '', instagram_story_lembrete: true, save_as: 'draft' },
      contas: ['a1'],
      midias: ['m1', 'm2'],
      inicio: Date.now(),
    });
    expect(posts.every((p) => p.instagram_story_lembrete === true && p.save_as === 'draft')).toBe(true);
  });

  it('rascunho sem hora escolhida vai sem data nenhuma, em ordem', async () => {
    const { posts } = capturar();
    await criarSequenciaDeStories({ base: { body: '', save_as: 'draft' }, contas: ['a1'], midias: ['m1', 'm2'], inicio: null });
    // Sem a chave, e não com uma data inventada: é a ausência que o servidor lê como "sem data".
    expect(posts.every((p) => p.scheduled_for === undefined)).toBe(true);
    expect(posts.map((p) => p.media_asset_ids)).toEqual([['m1'], ['m2']]);
  });
});

describe('subirFila', () => {
  it('reaproveita o que já está no R2 e sobe o resto, na ordem da fila', async () => {
    const { enviadas } = capturar();
    const arquivo = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const progresso: { atual: number; total: number }[] = [];
    const ids = await subirFila(
      [midia({ assetId: 'md-velho' }), midia({ file: arquivo }), midia({ file: arquivo })],
      ({ atual, total }) => progresso.push({ atual, total })
    );
    expect(ids).toEqual(['md-velho', 'md-novo-1', 'md-novo-2']);
    expect(enviadas()).toBe(2);
    // "arquivo 2 de 2": o denominador conta só o que sobe.
    expect(progresso.at(-1)).toEqual({ atual: 2, total: 2 });
  });
});

describe('problemaDoStory', () => {
  it('foto não tem limite de duração', () => {
    expect(problemaDoStory(midia())).toBeNull();
  });

  it('vídeo acima de 60s diz o que fazer', () => {
    expect(problemaDoStory(midia({ mime_type: 'video/mp4', duration_seconds: 75 }))).toBe('Corte o vídeo para no máximo 1min');
  });

  it('vídeo abaixo de 3s também', () => {
    expect(problemaDoStory(midia({ mime_type: 'video/mp4', duration_seconds: 2 }))).toMatch(/pelo menos 3s/);
  });

  it('sem a duração lida, não inventa problema — quem decide é o servidor', () => {
    expect(problemaDoStory(midia({ mime_type: 'video/mp4' }))).toBeNull();
  });
});

describe('foto inteira em 9:16', () => {
  it('foto deitada fica com a largura toda, centralizada na altura', () => {
    expect(encaixeInteiro(1600, 1200)).toEqual({ dx: 0, dy: 555, dw: 1080, dh: 810 });
  });

  it('foto 4:5 do feed sobra em cima e embaixo, por igual', () => {
    const { dx, dy, dw, dh } = encaixeInteiro(1080, 1350);
    expect([dx, dw, dh]).toEqual([0, 1080, 1350]);
    expect(dy * 2 + dh).toBe(1920);
  });

  it('foto mais alta que 9:16 fica com a altura toda', () => {
    const { dx, dy, dh } = encaixeInteiro(1000, 3000);
    expect(dy).toBe(0);
    expect(dh).toBe(1920);
    expect(dx).toBeGreaterThan(0);
  });

  it('9:16 com a folga de 2% do resto do app', () => {
    expect(eh916(1080, 1920)).toBe(true);
    expect(eh916(720, 1280)).toBe(true);
    expect(eh916(1080, 1350)).toBe(false);
    expect(eh916(undefined, 1920)).toBe(false);
  });
});

describe('atalhos de "Quando sai"', () => {
  it('de manhã: hoje 18:00 e amanhã 9:00', () => {
    const agora = new Date(2026, 11, 18, 10, 0);
    expect(atalhosDeQuando(agora)).toEqual([
      { rotulo: 'Hoje 18:00', local: '2026-12-18T18:00' },
      { rotulo: 'Amanhã 9:00', local: '2026-12-19T09:00' },
    ]);
  });

  it('a 15 minutos das 18h, o "hoje" sai — seria quase o Agora', () => {
    const agora = new Date(2026, 11, 18, 17, 50);
    expect(atalhosDeQuando(agora).map((a) => a.rotulo)).toEqual(['Amanhã 9:00', 'Amanhã 18:00']);
  });

  it('virada de mês e de ano', () => {
    expect(horaLocal(new Date(2026, 11, 31, 22, 0), 1, 9)).toBe('2027-01-01T09:00');
  });
});
