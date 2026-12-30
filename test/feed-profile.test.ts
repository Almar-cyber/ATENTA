import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { resetDb } from './helpers.js';

// GET /api/feed/:accountId com o CABEÇALHO DO PERFIL (foto, nome, bio, contagens).
//
// O que importa provar é a independência das duas buscas: o perfil é enfeite do cabeçalho da tela
// Planejar, e a grade é a função dela. Uma recusa num não pode apagar o outro — nem a grade sumir
// porque a foto não veio, nem a foto sumir porque o feed falhou.

const ORIGIN = 'https://atenta.omangue.co';
const CONTA = 'acc-ig';
const IG_USER = '17841400000000000';

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function register(email: string): Promise<{ id: string; cookie: string }> {
  await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(email.toLowerCase()).run();
  const res = await call(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'senha-de-teste-123', name: email }),
    })
  );
  if (!res.ok) throw new Error(`sign-up falhou (${res.status}): ${await res.text()}`);
  const body = (await res.json()) as { user: { id: string } };
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('sign-up não devolveu cookie de sessão');
  return { id: body.user.id, cookie };
}

const MIDIA = {
  data: [
    {
      id: 'm1',
      media_type: 'IMAGE',
      media_url: 'https://scontent.cdninstagram.com/m1.jpg',
      permalink: 'https://www.instagram.com/p/abc/',
      timestamp: '2026-11-01T12:00:00+0000',
    },
    {
      id: 'm2',
      media_type: 'VIDEO',
      media_product_type: 'REELS',
      media_url: 'https://scontent.cdninstagram.com/m2.mp4',
      thumbnail_url: 'https://scontent.cdninstagram.com/m2.jpg',
      permalink: 'https://www.instagram.com/reel/def/',
      timestamp: '2026-10-30T12:00:00+0000',
    },
    {
      id: 'm3',
      media_type: 'CAROUSEL_ALBUM',
      media_product_type: 'FEED',
      media_url: 'https://scontent.cdninstagram.com/m3.jpg',
      permalink: 'https://www.instagram.com/p/ghi/',
      timestamp: '2026-10-29T12:00:00+0000',
    },
  ],
};

const PERFIL = {
  id: IG_USER,
  username: 'estudio.teste',
  name: 'Estúdio Teste',
  biography: 'Fotografia e bastidores.',
  profile_picture_url: 'https://scontent.cdninstagram.com/perfil.jpg',
  followers_count: 1234,
  follows_count: 56,
  media_count: 78,
};

type Resposta = [number, unknown];

/** Meta falsa: a lista de mídia, as colabs e o nó do usuário respondem cada um o que o caso pedir. */
function meta({ midia, perfil, colabs = [200, { data: [] }] }: { midia: Resposta; perfil: Resposta; colabs?: Resposta | 'cai' }) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    const ehColab = url.includes(`/${IG_USER}/collaborative_media?`);
    if (ehColab && colabs === 'cai') throw new Error('conexão caiu');
    const ehMidia = ehColab || url.includes(`/${IG_USER}/media?`);
    const [status, corpo] = ehColab ? (colabs as Resposta) : ehMidia ? midia : perfil;
    // Como a Meta: só volta o campo que foi PEDIDO em `fields`. Sem isto, tirar o
    // `media_product_type` da busca passaria aqui e a aba Reels ficaria vazia em produção.
    const pedidos = new Set((new URL(url).searchParams.get('fields') ?? '').split(','));
    const filtrado =
      ehMidia && status === 200
        ? {
            ...(corpo as object),
            data: ((corpo as { data: Array<Record<string, unknown>> }).data ?? []).map((m) =>
              Object.fromEntries(Object.entries(m).filter(([k]) => pedidos.has(k)))
            ),
          }
        : corpo;
    return new Response(JSON.stringify(filtrado), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

describe('GET /api/feed/:accountId — perfil do Instagram', () => {
  const originalFetch = globalThis.fetch;
  let dono: { id: string; cookie: string };

  beforeEach(async () => {
    await resetDb();
    dono = await register('perfil@exemplo.com');
    const { encryptJSON } = await import('../src/lib/crypto.js');
    const { ciphertext, iv } = await encryptJSON({ access_token: 'tok' }, env.TOKEN_ENCRYPTION_KEY);
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id, token_ciphertext, token_iv)
       values (?, 'instagram', 'estudio.teste', ?, 'active', '{}', ?, ?, ?)`
    )
      .bind(CONTA, IG_USER, dono.id, ciphertext, iv)
      .run();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  async function feed() {
    const res = await call(new Request(`${ORIGIN}/api/feed/${CONTA}`, { headers: { Cookie: dono.cookie } }));
    expect(res.status).toBe(200);
    return (await res.json()) as { items: unknown[]; profile: Record<string, unknown> | null; error?: string };
  }

  it('devolve o perfil junto do feed', async () => {
    meta({ midia: [200, MIDIA], perfil: [200, PERFIL] });
    const body = await feed();
    expect(body.items).toHaveLength(3);
    expect(body.error).toBeUndefined();
    expect(body.profile).toEqual({
      username: 'estudio.teste',
      name: 'Estúdio Teste',
      biography: 'Fotografia e bastidores.',
      profile_picture_url: 'https://scontent.cdninstagram.com/perfil.jpg',
      followers_count: 1234,
      follows_count: 56,
      media_count: 78,
    });
  });

  it('separa Reel e carrossel pelo que a Meta diz, não pelo tipo de arquivo', async () => {
    meta({ midia: [200, MIDIA], perfil: [200, PERFIL] });
    const body = await feed();
    const resumo = (body.items as Array<Record<string, unknown>>).map((i) => [i.id, i.is_reel, i.is_carousel, i.thumbnail_url]);
    expect(resumo).toEqual([
      ['m1', false, false, 'https://scontent.cdninstagram.com/m1.jpg'],
      ['m2', true, false, 'https://scontent.cdninstagram.com/m2.jpg'],
      ['m3', false, true, 'https://scontent.cdninstagram.com/m3.jpg'],
    ]);
  });

  it('perfil recusado não apaga a grade', async () => {
    meta({ midia: [200, MIDIA], perfil: [400, { error: { message: 'nope', code: 100 } }] });
    const body = await feed();
    expect(body.items).toHaveLength(3);
    expect(body.error).toBeUndefined();
    expect(body.profile).toBeNull();
  });

  it('feed recusado não apaga o perfil', async () => {
    meta({ midia: [400, { error: { message: 'nope', code: 100 } }], perfil: [200, PERFIL] });
    const body = await feed();
    expect(body.items).toEqual([]);
    expect(body.error).toMatch(/instagram feed: 400/);
    expect(body.profile?.username).toBe('estudio.teste');
  });

  it('campo ausente ou de tipo errado vira null, não lixo na tela', async () => {
    meta({ midia: [200, MIDIA], perfil: [200, { username: 'estudio.teste', biography: '   ', followers_count: '12' }] });
    const body = await feed();
    expect(body.profile).toEqual({
      username: 'estudio.teste',
      name: null,
      biography: null,
      profile_picture_url: null,
      followers_count: null,
      follows_count: null,
      media_count: null,
    });
  });

  // Colab publicada por OUTRO perfil: está na grade do app, e `/media` não a devolve. Foi relatado
  // como "o último Reels não aparece, a grade não está certa".
  describe('colabs', () => {
    const colab = (id: string, timestamp: string, extra: Record<string, unknown> = {}) => ({
      id,
      media_type: 'VIDEO',
      media_product_type: 'REELS',
      thumbnail_url: `https://scontent.cdninstagram.com/${id}.jpg`,
      permalink: `https://www.instagram.com/reel/${id}/`,
      timestamp,
      ...extra,
    });
    const ids = (body: { items: unknown[] }) => (body.items as Array<{ id: string }>).map((i) => i.id);
    const anotado = async () =>
      (await env.DB.prepare(`select json_extract(extra, '$.colabs') as v from accounts where id = ?`).bind(CONTA).first<{ v: string | null }>())?.v;

    it('entra na grade na data dela, como Reel e com capa', async () => {
      meta({
        midia: [200, MIDIA],
        perfil: [200, PERFIL],
        colabs: [200, { data: [colab('c1', '2026-11-05T12:00:00+0000'), colab('c2', '2026-10-31T12:00:00+0000')] }],
      });
      const body = await feed();
      expect(ids(body)).toEqual(['c1', 'm1', 'c2', 'm2', 'm3']);
      expect(body.items[0]).toMatchObject({ is_reel: true, thumbnail_url: 'https://scontent.cdninstagram.com/c1.jpg' });
      expect(await anotado()).toBe('2');
    });

    it('vídeo sem media_url (download desligado pelo dono) ainda tem capa', async () => {
      meta({ midia: [200, MIDIA], perfil: [200, PERFIL], colabs: [200, { data: [colab('c1', '2026-11-05T12:00:00+0000')] }] });
      expect((await feed()).items[0]).toMatchObject({ id: 'c1', thumbnail_url: 'https://scontent.cdninstagram.com/c1.jpg' });
    });

    it('a mesma mídia nas duas listas aparece uma vez', async () => {
      meta({ midia: [200, MIDIA], perfil: [200, PERFIL], colabs: [200, { data: [colab('m2', '2026-10-30T12:00:00+0000')] }] });
      expect(ids(await feed())).toEqual(['m1', 'm2', 'm3']);
    });

    it('com mais páginas em /media, colab mais antiga que a página fica de fora', async () => {
      const colabs: Resposta = [200, { data: [colab('nova', '2026-11-05T12:00:00+0000'), colab('velha', '2024-01-01T12:00:00+0000')] }];
      meta({ midia: [200, { ...MIDIA, paging: { next: 'https://graph.facebook.com/proxima' } }], perfil: [200, PERFIL], colabs });
      expect(ids(await feed())).toEqual(['nova', 'm1', 'm2', 'm3']);
      // Sem próxima página o perfil inteiro está ali: a antiga tem lugar certo no fim.
      meta({ midia: [200, MIDIA], perfil: [200, PERFIL], colabs });
      expect(ids(await feed())).toEqual(['nova', 'm1', 'm2', 'm3', 'velha']);
    });

    it('recusa não apaga a grade, e deixa o código anotado sem o texto', async () => {
      meta({ midia: [200, MIDIA], perfil: [200, PERFIL], colabs: [400, { error: { message: 'nope 1784', code: 10 } }] });
      const body = await feed();
      expect(ids(body)).toEqual(['m1', 'm2', 'm3']);
      expect(body.error).toBeUndefined();
      expect(await anotado()).toBe('erro 10');
    });

    it('conexão que cai não apaga a grade', async () => {
      meta({ midia: [200, MIDIA], perfil: [200, PERFIL], colabs: 'cai' });
      const body = await feed();
      expect(ids(body)).toEqual(['m1', 'm2', 'm3']);
      expect(body.error).toBeUndefined();
      expect(await anotado()).toBe('erro sem resposta');
    });
  });
});
