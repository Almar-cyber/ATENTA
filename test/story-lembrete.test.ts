import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { getTarget, insertAccount, insertPost, installFakeAdapter, resetDb } from './helpers.js';
import { METRICS_NEVER } from '../src/metrics/cadence.js';

// "Eu posto no app": um Story que a PESSOA publica, porque a API não põe música, figurinha nem link
// e o app põe. O poller nunca o pega; na hora marcada ele vira pendência no sino e no Painel
// (`/api/summary`), e só sai da fila com "Já postei" (`POST /api/post-targets/:id/postei`) ou
// cancelando.

async function runPoller(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled({} as ScheduledEvent, env, ctx);
  await waitOnExecutionContext(ctx);
}

const restores: Array<() => void> = [];
afterEach(() => {
  while (restores.length) restores.pop()!();
});

const LEMBRETE = { format: 'story', as_story: true, lembrete: true };

describe('Story do "eu posto no app" no poller', () => {
  let conta: string;

  beforeEach(async () => {
    await resetDb();
    conta = await insertAccount({ platform: 'instagram' });
  });

  it('nunca é publicado, por mais que a data passe', async () => {
    const { spy, restore } = installFakeAdapter('instagram', {
      onPublish: () => ({ state: 'published', externalId: 'ig-1' }),
    });
    restores.push(restore);
    const alvo = await insertPost({ accountId: conta, platform: 'instagram', options: LEMBRETE });

    for (let i = 0; i < 3; i++) await runPoller();

    expect(spy.publishCalls).toHaveLength(0);
    expect((await getTarget(alvo)).status).toBe('queued');
  });

  it('não ocupa vaga no lote: o resto da fila continua saindo', async () => {
    // O lote do claim é de 5. Se os lembretes saíssem só no laço, seis deles vencidos travariam a fila.
    const { spy, restore } = installFakeAdapter('instagram', {
      onPublish: () => ({ state: 'published', externalId: 'ig-1' }),
    });
    restores.push(restore);
    for (let i = 0; i < 6; i++) {
      await insertPost({ accountId: conta, platform: 'instagram', scheduledFor: `2020-01-01T00:0${i}:00.000Z`, options: LEMBRETE });
    }
    const comum = await insertPost({
      accountId: conta,
      platform: 'instagram',
      scheduledFor: '2020-01-01T00:30:00.000Z',
      options: { format: 'post' },
    });

    await runPoller();

    expect(spy.publishCalls.map((c) => c.target.id)).toEqual([comum]);
  });
});

// ---------------------------------------------------------------------------------------------
// A API: quem grava a escolha, o resumo que acende o sino, e o "Já postei".

const ORIGIN = 'https://atenta.omangue.co';

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function register(email: string): Promise<{ cookie: string }> {
  await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(email.toLowerCase()).run();
  const res = await call(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'senha-de-teste-123', name: email }),
    })
  );
  if (!res.ok) throw new Error(`sign-up falhou (${res.status}): ${await res.text()}`);
  return { cookie: res.headers.get('set-cookie')!.split(';')[0] };
}

function asUser(user: { cookie: string }, path: string, init: RequestInit = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}), Cookie: user.cookie },
  });
}

interface TargetDb {
  id: string;
  status: string;
  options: string;
  published_at: string | null;
  external_post_id: string | null;
  next_metrics_at: string | null;
  next_comments_at: string | null;
}

async function destinoDe(postId: string): Promise<TargetDb> {
  const row = await env.DB.prepare(`select * from post_targets where scheduled_post_id = ?`).bind(postId).first<TargetDb>();
  return row!;
}

const horaAtras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const horaAFrente = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('Story do "eu posto no app" na API', () => {
  let user: { cookie: string };
  const EMAIL = 'lembrete@exemplo.com';

  beforeEach(async () => {
    await resetDb();
    user = await register(EMAIL);
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id)
       values ('acc-ig', 'instagram', 'conta.teste', 'ext-ig', 'active', '{}', (select id from user where email = ?))`
    )
      .bind(EMAIL)
      .run();
    for (const [id, w, h] of [
      ['md-story', 1080, 1920],
      ['md-feed', 1080, 1350],
    ] as const) {
      await env.DB.prepare(
        `insert into media_assets (id, storage_key, public_url, mime_type, size_bytes, width, height, owner_id)
         values (?, ?, ?, 'image/jpeg', 1000, ?, ?, (select id from user where email = ?))`
      )
        .bind(id, `k-${id}`, `https://scheduler-media.omangue.co/k-${id}`, w, h, EMAIL)
        .run();
    }
  });

  async function criar(extra: Record<string, unknown>, quem = user): Promise<string> {
    const res = await call(
      asUser(quem, '/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          body: 'pôr a música tal',
          scheduled_for: '2030-01-01T12:00:00Z',
          target_account_ids: ['acc-ig'],
          media_asset_ids: ['md-story'],
          instagram_format: 'story',
          ...extra,
        }),
      })
    );
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  const opcoes = async (postId: string) => JSON.parse((await destinoDe(postId)).options) as Record<string, unknown>;

  it('grava o lembrete só em Story, e só pelo campo próprio', async () => {
    expect(await opcoes(await criar({ instagram_story_lembrete: true }))).toMatchObject({ format: 'story', lembrete: true });
    expect((await opcoes(await criar({}))).lembrete).toBeUndefined();

    // Pelo options cru não entra: é ele que tira o post da fila do poller.
    expect((await opcoes(await criar({ options: { lembrete: true } }))).lembrete).toBeUndefined();

    // Post de feed sai pela API sem perder nada, então não tem "eu posto no app".
    const post = await criar({ instagram_format: 'post', media_asset_ids: ['md-feed'], instagram_story_lembrete: true });
    expect((await opcoes(post)).lembrete).toBeUndefined();
  });

  it('a edição mantém o lembrete quando o compositor o reenvia, e o tira quando não', async () => {
    const id = await criar({ instagram_story_lembrete: true });
    const editar = (extra: Record<string, unknown>) =>
      call(
        asUser(user, `/api/posts/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            body: 'nota nova',
            target_account_ids: ['acc-ig'],
            media_asset_ids: ['md-story'],
            instagram_format: 'story',
            ...extra,
          }),
        })
      );

    expect((await editar({ instagram_story_lembrete: true })).status).toBe(200);
    expect((await opcoes(id)).lembrete).toBe(true);
    expect((await editar({})).status).toBe(200);
    expect((await opcoes(id)).lembrete).toBeUndefined();
  });

  it('o resumo conta o Story cuja hora chegou, abre no mais cedo, e não o chama de atrasado', async () => {
    const segundo = await criar({ instagram_story_lembrete: true, scheduled_for: horaAtras(1) });
    const primeiro = await criar({ instagram_story_lembrete: true, scheduled_for: horaAtras(2) });
    await criar({ instagram_story_lembrete: true, scheduled_for: horaAFrente(3) });
    // Controle: um Story comum vencido há 1h É atraso da varredura.
    await criar({ scheduled_for: horaAtras(1) });

    const res = await call(asUser(user, '/api/summary'));
    const s = (await res.json()) as {
      atencao: { stories_para_postar: number; atrasados: number };
      story_a_postar: { post_id: string; target_id: string } | null;
      proximos: { post_id: string; voce_posta: boolean }[];
    };

    expect(s.atencao.stories_para_postar).toBe(2);
    expect(s.atencao.atrasados).toBe(1);
    expect(s.story_a_postar).toEqual({ post_id: primeiro, target_id: (await destinoDe(primeiro)).id });
    expect(s.story_a_postar?.post_id).not.toBe(segundo);
    // O que ainda vai chegar aparece em "Sai a seguir", dizendo que quem posta é você.
    expect(s.proximos).toHaveLength(1);
    expect(s.proximos[0].voce_posta).toBe(true);
  });

  it('"Já postei" publica sem id da rede e tira o destino das duas coletas', async () => {
    const id = await criar({ instagram_story_lembrete: true, scheduled_for: horaAtras(1) });
    const alvo = (await destinoDe(id)).id;

    const res = await call(asUser(user, `/api/post-targets/${alvo}/postei`, { method: 'POST' }));
    expect(res.status).toBe(200);

    const t = await destinoDe(id);
    expect(t.status).toBe('published');
    expect(t.published_at).not.toBeNull();
    expect(t.external_post_id).toBeNull();
    // Nulo nas duas é "devido agora": sem id, a linha voltaria pra coleta toda volta à toa.
    expect(t.next_metrics_at).toBe(METRICS_NEVER);
    expect(t.next_comments_at).toBe(METRICS_NEVER);

    // Saiu da conta do sino.
    const s = (await (await call(asUser(user, '/api/summary'))).json()) as { atencao: { stories_para_postar: number } };
    expect(s.atencao.stories_para_postar).toBe(0);

    // Duas vezes não: já saiu.
    expect((await call(asUser(user, `/api/post-targets/${alvo}/postei`, { method: 'POST' }))).status).toBe(409);
  });

  it('"Já postei" recusa destino comum — o poller também o publicaria, e sairia duas vezes', async () => {
    const id = await criar({});
    const res = await call(asUser(user, `/api/post-targets/${(await destinoDe(id)).id}/postei`, { method: 'POST' }));
    expect(res.status).toBe(409);
    expect((await destinoDe(id)).status).toBe('queued');
  });

  it('"Já postei" não alcança o destino de outro dono', async () => {
    const id = await criar({ instagram_story_lembrete: true });
    const outro = await register('outro@exemplo.com');
    const res = await call(asUser(outro, `/api/post-targets/${(await destinoDe(id)).id}/postei`, { method: 'POST' }));
    expect(res.status).toBe(409);
    expect((await destinoDe(id)).status).toBe('queued');
  });
});
