import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { resetDb } from './helpers.js';

// Excluir um post JÁ PUBLICADO tira ele do ATENTA e deixa ele na rede. Só que a varredura do feed do
// Instagram registra tudo que está no perfil e não está no banco: o excluído voltava sozinho em até uma
// hora, e a confirmação que diz "sai do ATENTA" estaria mentindo.

const ORIGIN = 'https://atenta.omangue.co';
const EMAIL = 'excluir@exemplo.com';
const IG_USER = '17841400000000009';

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function tique(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled({} as ScheduledEvent, env, ctx);
  await waitOnExecutionContext(ctx);
}

describe('excluir um post que já está no Instagram', () => {
  const originalFetch = globalThis.fetch;
  let cookie: string;

  beforeEach(async () => {
    await resetDb();
    await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(EMAIL).run();
    const res = await call(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: EMAIL, password: 'senha-de-teste-123', name: 'Dona' }),
      })
    );
    cookie = res.headers.get('set-cookie')!.split(';')[0];

    const { encryptJSON } = await import('../src/lib/crypto.js');
    const { ciphertext, iv } = await encryptJSON({ access_token: 'tok' }, env.TOKEN_ENCRYPTION_KEY);
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id, token_ciphertext, token_iv)
       values ('acc-ig', 'instagram', 'estudio', ?, 'active', '{}', (select id from user where email = ?), ?, ?)`
    )
      .bind(IG_USER, EMAIL, ciphertext, iv)
      .run();

    const haUmaHora = new Date(Date.now() - 3_600_000).toISOString();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      const corpo = url.includes(`/${IG_USER}/media?`)
        ? { data: [{ id: 'ig-1', timestamp: haUmaHora }, { id: 'ig-2', timestamp: haUmaHora }] }
        : { data: [] };
      return new Response(JSON.stringify(corpo), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const noBanco = async () =>
    ((await env.DB.prepare(`select id, external_post_id from post_targets order by external_post_id`).all<{ id: string; external_post_id: string }>())
      .results ?? []);

  it('não volta na varredura seguinte do perfil', async () => {
    await tique();
    const antes = await noBanco();
    expect(antes.map((t) => t.external_post_id)).toEqual(['ig-1', 'ig-2']);

    const res = await call(new Request(`${ORIGIN}/api/post-targets/${antes[0].id}`, { method: 'DELETE', headers: { Cookie: cookie } }));
    expect(res.status).toBe(200);

    // Uma hora depois: a conta volta a ser olhada, e a Meta continua devolvendo os dois.
    await env.DB.prepare(`update accounts set extra = json_remove(extra, '$.feed_sync_at')`).run();
    await tique();
    expect((await noBanco()).map((t) => t.external_post_id)).toEqual(['ig-2']);

    // A lista é interna: não viaja no poll do painel.
    const { accounts } = (await (await call(new Request(`${ORIGIN}/api/accounts`, { headers: { Cookie: cookie } }))).json()) as {
      accounts: Array<{ extra: Record<string, unknown> }>;
    };
    expect(accounts[0].extra).not.toHaveProperty('feed_ignorar');
  });
});
