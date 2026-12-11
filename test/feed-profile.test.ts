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

/** Meta falsa: responde a lista de mídia e o nó do usuário cada um com o que o caso pedir. */
function meta({ midia, perfil }: { midia: [number, unknown]; perfil: [number, unknown] }) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    const [status, corpo] = url.includes(`/${IG_USER}/media?`) ? midia : perfil;
    return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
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
    expect(body.items).toHaveLength(1);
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

  it('perfil recusado não apaga a grade', async () => {
    meta({ midia: [200, MIDIA], perfil: [400, { error: { message: 'nope', code: 100 } }] });
    const body = await feed();
    expect(body.items).toHaveLength(1);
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
});
