import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { resetDb } from './helpers.js';

// O Editar refaz os destinos do post a partir do que o compositor tem marcado. Uma lista filtrada por rede
// traz o post só com os destinos daquela rede, e editar a partir dela apagava os outros, sem aviso. É por
// isso que o compositor busca o post por aqui antes de abrir.

const ORIGIN = 'https://atenta.omangue.co';

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function register(email: string): Promise<{ id: string; cookie: string }> {
  await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(email).run();
  const res = await call(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'senha-de-teste-123', name: email }),
    })
  );
  if (!res.ok) throw new Error(`sign-up falhou (${res.status}): ${await res.text()}`);
  const body = (await res.json()) as { user: { id: string } };
  return { id: body.user.id, cookie: res.headers.get('set-cookie')!.split(';')[0] };
}

async function pedir(cookie: string, rota: string) {
  const res = await call(new Request(ORIGIN + rota, { headers: { Cookie: cookie } }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { posts: Array<{ id: string; targets: Array<{ platform: string }> }> }).posts;
}

describe('GET /api/posts?post_id=', () => {
  let ana: Awaited<ReturnType<typeof register>>;

  beforeEach(async () => {
    await resetDb();
    ana = await register('ana@teste.local');
    for (const rede of ['instagram', 'facebook']) {
      await env.DB.prepare(
        `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id) values (?, ?, ?, ?, 'active', '{}', ?)`
      )
        .bind(`acc-${rede}`, rede, rede, `ext-${rede}`, ana.id)
        .run();
    }
    for (const id of ['p-1', 'p-2']) {
      await env.DB.prepare(`insert into scheduled_posts (id, body, scheduled_for, owner_id) values (?, 'oi', '2027-01-01T12:00:00Z', ?)`)
        .bind(id, ana.id)
        .run();
      for (const rede of ['instagram', 'facebook']) {
        await env.DB.prepare(
          `insert into post_targets (id, scheduled_post_id, account_id, platform, status, options) values (?, ?, ?, ?, 'queued', '{}')`
        )
          .bind(`${id}-${rede}`, id, `acc-${rede}`, rede)
          .run();
      }
    }
  });

  it('a lista filtrada por rede traz o post pela metade; por id ele vem inteiro, e só ele', async () => {
    const filtrados = await pedir(ana.cookie, '/api/posts?platform=instagram');
    expect(filtrados.find((p) => p.id === 'p-1')!.targets.map((t) => t.platform)).toEqual(['instagram']);

    const inteiro = await pedir(ana.cookie, '/api/posts?post_id=p-1');
    expect(inteiro.map((p) => p.id)).toEqual(['p-1']);
    expect(inteiro[0].targets.map((t) => t.platform).sort()).toEqual(['facebook', 'instagram']);
  });

  it('não entrega o post de outra pessoa', async () => {
    const bia = await register('bia@teste.local');
    expect(await pedir(bia.cookie, '/api/posts?post_id=p-1')).toEqual([]);
  });
});
