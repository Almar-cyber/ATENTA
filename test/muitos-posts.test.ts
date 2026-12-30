import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { resetDb } from './helpers.js';

// Conta com histórico grande. O D1 aceita no máximo 100 parâmetros por consulta, e montar um
// `in (?, ?, …)` com um por linha funciona em todo teste pequeno e quebra na conta de quem importou
// o Instagram inteiro: com 239 posts, /api/state respondia 500 e o Painel ficava em "Carregando…".

const ORIGIN = 'https://atenta.omangue.co';
const QUANTOS = 239;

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

/** `quantos` posts do mesmo status, cada um com um arquivo. */
async function encher(owner: string, quantos: number, status: string): Promise<string[]> {
  await env.DB.prepare(
    `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id)
     values ('acc-1', 'instagram', 'perfil', 'ext-1', 'active', '{}', ?)`
  )
    .bind(owner)
    .run();
  const ids: string[] = [];
  const comandos: D1PreparedStatement[] = [];
  for (let i = 0; i < quantos; i++) {
    const quando = new Date(Date.now() + (i + 1) * 3_600_000).toISOString();
    ids.push(`p-${i}`);
    comandos.push(
      env.DB.prepare(`insert into scheduled_posts (id, body, scheduled_for, owner_id) values (?, ?, ?, ?)`).bind(
        `p-${i}`,
        `legenda ${i}`,
        quando,
        owner
      ),
      env.DB.prepare(
        `insert into post_targets (id, scheduled_post_id, account_id, platform, status, options)
         values (?, ?, 'acc-1', 'instagram', ?, '{}')`
      ).bind(`t-${i}`, `p-${i}`, status),
      env.DB.prepare(
        `insert into media_assets (id, storage_key, public_url, mime_type, size_bytes, owner_id)
         values (?, ?, ?, 'image/jpeg', 1, ?)`
      ).bind(`m-${i}`, `k-${i}`, `https://media.teste.local/k-${i}`, owner),
      env.DB.prepare(`insert into post_target_media (post_target_id, media_asset_id, position) values (?, ?, 0)`).bind(
        `t-${i}`,
        `m-${i}`
      )
    );
  }
  await env.DB.batch(comandos);
  return ids;
}

interface ComPosts {
  posts: Array<{ id: string; targets: Array<{ id: string; media: Array<{ id: string }> }> }>;
}

describe('conta com mais de 100 posts', () => {
  beforeEach(resetDb);

  it.each(['/api/state?limit=300', '/api/posts?platform=instagram&limit=300'])(
    '%s devolve todos os posts, cada um com a sua mídia',
    async (rota) => {
      const user = await register('muitos@teste.local');
      await encher(user.id, QUANTOS, 'published');

      const res = await call(new Request(ORIGIN + rota, { headers: { Cookie: user.cookie } }));
      expect(res.status).toBe(200);
      const { posts } = (await res.json()) as ComPosts;

      expect(posts).toHaveLength(QUANTOS);
      for (const p of posts) {
        expect(p.targets[0].media.map((m) => m.id)).toEqual([p.id.replace('p-', 'm-')]);
      }
    }
  );

  it.each(['/api/summary', '/api/metrics', '/api/metrics/followers', '/api/accounts/acc-1/commenters', '/api/grid-previews'])(
    '%s responde',
    async (rota) => {
      const user = await register('muitos@teste.local');
      await encher(user.id, QUANTOS, 'published');
      const res = await call(new Request(ORIGIN + rota, { headers: { Cookie: user.cookie } }));
      expect(res.status).toBe(200);
    }
  );

  it('reordena uma grade com mais de 100 agendados', async () => {
    const user = await register('muitos@teste.local');
    const ids = await encher(user.id, 120, 'queued');
    const res = await call(
      new Request(`${ORIGIN}/api/posts/reschedule`, {
        method: 'POST',
        headers: { Cookie: user.cookie, 'Content-Type': 'application/json', Origin: ORIGIN },
        body: JSON.stringify({ ordered_post_ids: [...ids].reverse() }),
      })
    );
    expect(res.status).toBe(200);
  });
});
