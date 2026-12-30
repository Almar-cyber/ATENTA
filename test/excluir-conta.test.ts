import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { resetDb } from './helpers.js';

// Excluir a conta pelo próprio app (POST /api/profile/excluir). Duas promessas, e o teste cobre as
// duas: TUDO o que é da pessoa some (banco e R2) — é o que a página /data-deletion promete e o que a
// App Store e o Google Play exigem —, e NADA de outra pessoa é tocado. A segunda é a que dói se
// falhar: um `where owner_id = ?` esquecido num delete apaga a conta de outro dono sem erro nenhum.

const ORIGIN = 'https://atenta.omangue.co';
const SENHA = 'senha-de-teste-123';

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

/** Conta de verdade pelo /api/auth — ver o porquê em isolation.test.ts. */
async function register(email: string): Promise<{ id: string; cookie: string; email: string }> {
  await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(email.toLowerCase()).run();
  const res = await call(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: SENHA, name: email }),
    })
  );
  if (!res.ok) throw new Error(`sign-up falhou (${res.status}): ${await res.text()}`);
  const body = (await res.json()) as { user: { id: string } };
  return { id: body.user.id, cookie: res.headers.get('set-cookie')!.split(';')[0], email };
}

function excluir(user: { cookie: string } | null, body: unknown): Request {
  return new Request(`${ORIGIN}/api/profile/excluir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { Cookie: user.cookie } : {}) },
    body: JSON.stringify(body),
  });
}

/** Uma linha em cada tabela que guarda algo da pessoa, mais o arquivo no R2 e um upload pela metade. */
async function semear(owner: string, email: string, tag: string): Promise<void> {
  const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
  await env.MEDIA.put(`k-${tag}`, 'bytes');
  await run(
    `insert into media_assets (id, storage_key, public_url, mime_type, size_bytes, owner_id) values (?, ?, '', 'image/jpeg', 5, ?)`,
    `md-${tag}`, `k-${tag}`, owner
  );
  await run(
    `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id, token_ciphertext, token_iv)
     values (?, 'instagram', ?, ?, 'active', '{}', ?, 'cifrado', 'iv')`,
    `acc-${tag}`, `conta-${tag}`, `ext-${tag}`, owner
  );
  await run(`insert into account_metrics (id, account_id, fetched_at, followers) values (?, ?, '2026-12-01T00:00:00Z', 10)`, `am-${tag}`, `acc-${tag}`);
  await run(`insert into tags (id, owner_id, name, color) values (?, ?, ?, 'roxo')`, `tag-${tag}`, owner, `pilar-${tag}`);
  await run(
    `insert into scheduled_posts (id, title, body, scheduled_for, owner_id, tag_id) values (?, '', ?, '2026-01-01T12:00:00Z', ?, ?)`,
    `sp-${tag}`, `segredo de ${tag}`, owner, `tag-${tag}`
  );
  await run(
    `insert into post_targets (id, scheduled_post_id, account_id, platform, status, options, adapter_state, external_post_id)
     values (?, ?, ?, 'instagram', 'published', '{}', '{}', ?)`,
    `pt-${tag}`, `sp-${tag}`, `acc-${tag}`, `ig-${tag}`
  );
  await run(`insert into post_target_media (post_target_id, media_asset_id, position) values (?, ?, 0)`, `pt-${tag}`, `md-${tag}`);
  await run(
    `insert into post_metrics (id, post_target_id, external_post_id, platform, fetched_at) values (?, ?, ?, 'instagram', '2026-12-01T00:00:00Z')`,
    `pm-${tag}`, `pt-${tag}`, `ig-${tag}`
  );
  await run(
    `insert into post_comments (id, post_target_id, account_id, external_user_id, username, created_at) values (?, ?, ?, 'u1', 'fulano', '2026-12-01T00:00:00Z')`,
    `pc-${tag}`, `pt-${tag}`, `acc-${tag}`
  );
  await run(
    `insert into grid_previews (id, platform, media_asset_id, sort_at, owner_id) values (?, 'instagram', ?, '2026-01-01T12:00:00Z', ?)`,
    `gp-${tag}`, `md-${tag}`, owner
  );
  await run(`insert into ai_usage (owner_id, dia, usos) values (?, '2026-12-28', 3)`, owner);
  const upload = await env.MEDIA.createMultipartUpload(`mp-${tag}`);
  await run(
    `insert into media_uploads (storage_key, upload_id, owner_id, created_at) values (?, ?, ?, '2026-12-28T00:00:00Z')`,
    `mp-${tag}`, upload.uploadId, owner
  );
  await run(`insert into signup_waitlist (email, created_at) values (?, '2026-12-01T00:00:00Z')`, email);
}

/** Quantas linhas da pessoa sobram em cada tabela (e se o arquivo dela ainda está no R2). */
async function oQueSobra(owner: string, email: string, tag: string): Promise<Record<string, number>> {
  const n = async (sql: string, ...binds: unknown[]) =>
    (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? 0;
  return {
    user: await n(`select count(*) as n from "user" where id = ?`, owner),
    session: await n(`select count(*) as n from session where userId = ?`, owner),
    senha: await n(`select count(*) as n from account where userId = ?`, owner),
    accounts: await n(`select count(*) as n from accounts where owner_id = ?`, owner),
    account_metrics: await n(`select count(*) as n from account_metrics where id = ?`, `am-${tag}`),
    post_comments: await n(`select count(*) as n from post_comments where id = ?`, `pc-${tag}`),
    scheduled_posts: await n(`select count(*) as n from scheduled_posts where owner_id = ?`, owner),
    post_targets: await n(`select count(*) as n from post_targets where id = ?`, `pt-${tag}`),
    post_target_media: await n(`select count(*) as n from post_target_media where post_target_id = ?`, `pt-${tag}`),
    post_metrics: await n(`select count(*) as n from post_metrics where id = ?`, `pm-${tag}`),
    grid_previews: await n(`select count(*) as n from grid_previews where owner_id = ?`, owner),
    tags: await n(`select count(*) as n from tags where owner_id = ?`, owner),
    media_assets: await n(`select count(*) as n from media_assets where owner_id = ?`, owner),
    media_uploads: await n(`select count(*) as n from media_uploads where owner_id = ?`, owner),
    ai_usage: await n(`select count(*) as n from ai_usage where owner_id = ?`, owner),
    signup_invites: await n(`select count(*) as n from signup_invites where email = ?`, email),
    signup_waitlist: await n(`select count(*) as n from signup_waitlist where email = ?`, email),
    r2: (await env.MEDIA.head(`k-${tag}`)) ? 1 : 0,
  };
}

describe('excluir a conta pelo app', () => {
  let alice: Awaited<ReturnType<typeof register>>;
  let bob: Awaited<ReturnType<typeof register>>;

  beforeEach(async () => {
    await resetDb();
    alice = await register('alice@exemplo.com');
    bob = await register('bob@exemplo.com');
    await semear(alice.id, alice.email, 'alice');
    await semear(bob.id, bob.email, 'bob');
  });

  // Guarda do arnês: se a semeadura falhar em silêncio, "nada sobrou" passa por vazio.
  it('a semeadura põe a pessoa em toda tabela', async () => {
    const sobra = await oQueSobra(alice.id, alice.email, 'alice');
    for (const [tabela, linhas] of Object.entries(sobra)) expect(linhas, tabela).toBeGreaterThan(0);
  });

  it('apaga tudo da pessoa, no banco e no R2, e derruba a sessão', async () => {
    const res = await call(excluir(alice, { senha: SENHA }));
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('__Secure-better-auth.session_token=;');
    expect(setCookie).toContain('Max-Age=0');

    const sobra = await oQueSobra(alice.id, alice.email, 'alice');
    for (const [tabela, linhas] of Object.entries(sobra)) expect(linhas, tabela).toBe(0);

    // O cookie antigo não abre mais nada, e a senha antiga não entra.
    expect((await call(new Request(`${ORIGIN}/api/accounts`, { headers: { Cookie: alice.cookie } }))).status).toBe(401);
    const login = await call(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: alice.email, password: SENHA }),
      })
    );
    expect(login.ok).toBe(false);
  });

  it('o upload em partes pela metade é abortado no R2', async () => {
    const { upload_id } = (await env.DB.prepare(`select upload_id from media_uploads where owner_id = ?`)
      .bind(alice.id)
      .first<{ upload_id: string }>())!;
    expect((await call(excluir(alice, { senha: SENHA }))).status).toBe(200);
    await expect(env.MEDIA.resumeMultipartUpload('mp-alice', upload_id).uploadPart(1, 'mais bytes')).rejects.toThrow();
  });

  it('não toca em nada de outra pessoa', async () => {
    expect((await call(excluir(alice, { senha: SENHA }))).status).toBe(200);
    const sobra = await oQueSobra(bob.id, bob.email, 'bob');
    for (const [tabela, linhas] of Object.entries(sobra)) expect(linhas, tabela).toBeGreaterThan(0);
    // E a sessão do Bob continua valendo.
    const res = await call(new Request(`${ORIGIN}/api/accounts`, { headers: { Cookie: bob.cookie } }));
    expect(res.status).toBe(200);
  });

  it('senha errada não apaga nada', async () => {
    const res = await call(excluir(alice, { senha: 'outra-senha-999' }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Senha incorreta.');
    const sobra = await oQueSobra(alice.id, alice.email, 'alice');
    for (const [tabela, linhas] of Object.entries(sobra)) expect(linhas, tabela).toBeGreaterThan(0);
  });

  // O /delete-user do better-auth aceita sessão "fresca" sem senha. Este aqui não: a sessão recém
  // criada pelo cadastro, a mais fresca possível, não basta.
  it('sessão aberta sem a senha não apaga nada', async () => {
    const res = await call(excluir(alice, {}));
    expect(res.status).toBe(400);
    expect((await oQueSobra(alice.id, alice.email, 'alice')).user).toBe(1);
  });

  it('sem sessão é 401', async () => {
    expect((await call(excluir(null, { senha: SENHA }))).status).toBe(401);
    expect((await oQueSobra(alice.id, alice.email, 'alice')).user).toBe(1);
  });

  // Linha de antes da auditoria de 06/08/2026, quando dava pra pôr mídia de outro dono num post:
  // o post do Bob aponta pro arquivo da Alice. Sem tratar isso, a chave estrangeira derrubaria a
  // transação, e a Alice não conseguiria apagar a própria conta por causa de um dado do Bob.
  it('referência antiga de outra pessoa pra mídia dela não impede a exclusão', async () => {
    await env.DB.prepare(`insert into post_target_media (post_target_id, media_asset_id, position) values ('pt-bob', 'md-alice', 1)`).run();
    expect((await call(excluir(alice, { senha: SENHA }))).status).toBe(200);
    expect((await oQueSobra(alice.id, alice.email, 'alice')).media_assets).toBe(0);
    // O post do Bob continua, só sem a mídia que nunca foi dele.
    expect((await oQueSobra(bob.id, bob.email, 'bob')).post_target_media).toBe(1);
  });
});
