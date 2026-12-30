import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import type { Env } from '../src/lib/env.js';
import { resetDb } from './helpers.js';

// GET /api/app: o que o app de iPhone pergunta ao servidor. O "Abrir no Instagram" depende do ID do
// app da Meta, e sem ele o Instagram responde que o app "não aceita compartilhar no Story".

const ORIGIN = 'https://atenta.omangue.co';

async function call(request: Request, extra: Partial<Env> = {}): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, { ...env, ...extra } as Env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function register(email: string): Promise<string> {
  await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(email.toLowerCase()).run();
  const res = await call(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'senha-de-teste-123', name: email }),
    })
  );
  if (!res.ok) throw new Error(`sign-up falhou (${res.status}): ${await res.text()}`);
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('sign-up não devolveu cookie de sessão');
  return cookie;
}

describe('GET /api/app', () => {
  let cookie: string;
  beforeEach(async () => {
    await resetDb();
    cookie = await register('alice@exemplo.com');
  });

  it('exige sessão, como o resto da API', async () => {
    const res = await call(new Request(`${ORIGIN}/api/app`), { META_APP_ID: '1234567890' });
    expect(res.status).toBe(401);
  });

  it('devolve o ID do app da Meta que está no Worker', async () => {
    const res = await call(new Request(`${ORIGIN}/api/app`, { headers: { Cookie: cookie } }), { META_APP_ID: '1234567890' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ meta_app_id: '1234567890' });
  });

  it('sem o secret gravado, diz que não há (e o app esconde o botão)', async () => {
    const res = await call(new Request(`${ORIGIN}/api/app`, { headers: { Cookie: cookie } }), { META_APP_ID: '' });
    expect(await res.json()).toMatchObject({ meta_app_id: null });
  });

  it('lista só as redes que têm credencial, que são as que Conexões oferece', async () => {
    const res = await call(new Request(`${ORIGIN}/api/app`, { headers: { Cookie: cookie } }), {
      META_APP_ID: '123',
      YOUTUBE_CLIENT_ID: 'yt',
      LINKEDIN_CLIENT_ID: '',
      TIKTOK_CLIENT_KEY: undefined,
      PINTEREST_CLIENT_ID: undefined,
    } as Partial<Env>);
    const { redes } = (await res.json()) as { redes: string[] };
    expect(redes.sort()).toEqual(['meta', 'youtube']);
  });
});
