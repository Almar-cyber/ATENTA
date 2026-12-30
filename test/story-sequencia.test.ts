import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { getTarget, insertAccount, insertPost, installFakeAdapter, resetDb } from './helpers.js';
import type { PostTarget } from '../src/lib/types.js';

// Uma sequência de Stories é UM post por arquivo, espaçados de 1 minuto — a API publica um arquivo
// por Story. O horário sozinho não garantia a ordem: uma falha passageira devolvia um quadro pra
// fila com 15min de espera e os seguintes saíam no horário deles (quatro quadros com falha no
// segundo publicavam 1, 3, 4, 2), e todo Instagram passa por `processing`, onde um vídeo pode
// perder a corrida pra foto que vem depois. O id da sequência (`options.sequencia`) é o que faz o
// poller segurar um quadro até o anterior sair.

async function runPoller(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled({} as ScheduledEvent, env, ctx);
  await waitOnExecutionContext(ctx);
}

const restores: Array<() => void> = [];
afterEach(() => {
  while (restores.length) restores.pop()!();
});

/** Instagram falso que se comporta como o real: publish() cria o container e devolve
 *  `processing`; checkStatus() é quem publica. Registra a ORDEM em que cada destino saiu. */
function instagramFalso(opts: { onPublish?: (t: PostTarget) => void } = {}) {
  const publicados: string[] = [];
  const { spy, restore } = installFakeAdapter('instagram', {
    onPublish: (t) => {
      opts.onPublish?.(t);
      return { state: 'processing', adapterState: { creation_id: `c-${t.id}` } };
    },
    onCheckStatus: (t) => {
      publicados.push(t.id);
      return { state: 'published', externalId: `ig-${t.id}` };
    },
  });
  restores.push(restore);
  return { spy, publicados };
}

const story = (sequencia: string) => ({ format: 'story', as_story: true, sequencia });

/** Uma sequência com N quadros, um minuto de intervalo, todos já vencidos. */
async function sequencia(accountId: string, n: number, id = 'seq-1', status = 'queued'): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(
      await insertPost({
        accountId,
        platform: 'instagram',
        status,
        scheduledFor: `2020-01-01T00:0${i}:00.000Z`,
        options: story(id),
      })
    );
  }
  return ids;
}

describe('sequência de Stories no poller', () => {
  let conta: string;

  beforeEach(async () => {
    await resetDb();
    conta = await insertAccount({ platform: 'instagram' });
  });

  it('publica os quadros na ordem, um só começando depois que o anterior saiu', async () => {
    const { spy, publicados } = instagramFalso();
    const [q1, q2, q3] = await sequencia(conta, 3);

    // Primeiro tique: só o primeiro quadro pode começar — os outros nem viram container.
    await runPoller();
    expect(spy.publishCalls.map((c) => c.target.id)).toEqual([q1]);
    expect((await getTarget(q2)).status).toBe('queued');

    for (let i = 0; i < 6; i++) await runPoller();
    expect(publicados).toEqual([q1, q2, q3]);
    expect((await getTarget(q3)).status).toBe('published');
  });

  it('falha passageira do 2º não deixa o 3º passar na frente', async () => {
    let primeiraVez = true;
    const { publicados } = instagramFalso({
      onPublish: (t) => {
        if (t.id === q2 && primeiraVez) {
          primeiraVez = false;
          throw new Error('instagram: 500 temporário');
        }
      },
    });
    const [q1, q2, q3] = await sequencia(conta, 3);

    for (let i = 0; i < 6; i++) await runPoller();
    // O 2º voltou pra fila com espera de 15min; o 3º segue esperando ele, mesmo já vencido.
    expect(publicados).toEqual([q1]);
    expect((await getTarget(q2)).status).toBe('queued');
    expect((await getTarget(q3)).status).toBe('queued');

    // Passou a espera do retry: sai o 2º, e só depois o 3º.
    await env.DB.prepare(`update post_targets set next_attempt_at = '2020-01-01T00:00:00.000Z' where id = ?`).bind(q2).run();
    for (let i = 0; i < 6; i++) await runPoller();
    expect(publicados).toEqual([q1, q2, q3]);
  });

  it('anterior que falhou de vez para a sequência, com o motivo, sem publicar o seguinte', async () => {
    const { spy } = instagramFalso();
    const [q1, q2] = await sequencia(conta, 2);
    await env.DB.prepare(`update post_targets set status = 'failed' where id = ?`).bind(q1).run();

    await runPoller();

    const t2 = await getTarget(q2);
    expect(t2.status).toBe('failed');
    expect(t2.last_error).toMatch(/Sequência parada.*anterior falhou/);
    expect(spy.publishCalls).toHaveLength(0);
  });

  it('anterior ambíguo também para — não dá pra saber se ele saiu', async () => {
    instagramFalso();
    const [q1, q2] = await sequencia(conta, 2);
    await env.DB.prepare(`update post_targets set status = 'ambiguous' where id = ?`).bind(q1).run();

    await runPoller();

    const t2 = await getTarget(q2);
    expect(t2.status).toBe('failed');
    expect(t2.last_error).toMatch(/Sequência parada.*não dá pra saber/);
  });

  it('anterior cancelado sai da sequência: o seguinte publica normalmente', async () => {
    const { publicados } = instagramFalso();
    const [q1, q2] = await sequencia(conta, 2);
    await env.DB.prepare(`update post_targets set status = 'canceled' where id = ?`).bind(q1).run();

    await runPoller();
    await runPoller();

    expect(publicados).toEqual([q2]);
  });

  it('anterior em rascunho faz esperar, não falhar — é quem manda os quadros pra fila um por um', async () => {
    const { spy } = instagramFalso();
    const [q1, q2] = await sequencia(conta, 2);
    await env.DB.prepare(`update post_targets set status = 'draft' where id = ?`).bind(q1).run();

    for (let i = 0; i < 3; i++) await runPoller();

    expect(spy.publishCalls).toHaveLength(0);
    expect((await getTarget(q2)).status).toBe('queued');
  });

  it('quem espera a vez não ocupa o lote: o resto da fila continua saindo', async () => {
    // O lote do claim é de 5. Com o 1º quadro em rascunho, os seis seguintes esperam — se eles
    // ocupassem as vagas, o post comum abaixo nunca seria pego.
    const { spy } = instagramFalso();
    const ids = await sequencia(conta, 7);
    await env.DB.prepare(`update post_targets set status = 'draft' where id = ?`).bind(ids[0]).run();
    const comum = await insertPost({
      accountId: conta,
      platform: 'instagram',
      scheduledFor: '2020-01-01T00:30:00.000Z',
      options: { format: 'post' },
    });

    await runPoller();

    expect(spy.publishCalls.map((c) => c.target.id)).toEqual([comum]);
  });

  it('outra sequência, outra conta e post sem sequência não esperam ninguém', async () => {
    const { spy } = instagramFalso();
    const outraConta = await insertAccount({ platform: 'instagram', external_account_id: 'ext-2' });
    const [a1] = await sequencia(conta, 1, 'seq-a', 'draft');
    const [b1] = await sequencia(conta, 1, 'seq-b');
    // Mesmo id de sequência, mas noutra conta: a ordem é por perfil.
    const [c1] = await sequencia(outraConta, 1, 'seq-a');
    const solto = await insertPost({ accountId: conta, platform: 'instagram', options: { format: 'story', as_story: true } });

    await runPoller();

    expect(spy.publishCalls.map((c) => c.target.id).sort()).toEqual([b1, c1, solto].sort());
    expect((await getTarget(a1)).status).toBe('draft');
  });
});

// ---------------------------------------------------------------------------------------------
// A API: quem grava a sequência, e quem não deixa ela se perder numa edição.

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

async function opcoesDe(postId: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare(`select options from post_targets where scheduled_post_id = ?`).bind(postId).first<{ options: string }>();
  return JSON.parse(row!.options);
}

describe('sequência de Stories na API', () => {
  let user: { cookie: string };
  const EMAIL = 'stories@exemplo.com';

  beforeEach(async () => {
    await resetDb();
    user = await register(EMAIL);
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id)
       values ('acc-ig', 'instagram', 'conta.teste', 'ext-ig', 'active', '{}', (select id from user where email = ?))`
    )
      .bind(EMAIL)
      .run();
    await env.DB.prepare(
      `insert into media_assets (id, storage_key, public_url, mime_type, size_bytes, width, height, owner_id)
       values ('md-1', 'k-1', 'https://scheduler-media.omangue.co/k-1', 'image/jpeg', 1000, 1080, 1920, (select id from user where email = ?))`
    )
      .bind(EMAIL)
      .run();
    // 4:5, pra caber num Post de feed.
    await env.DB.prepare(
      `insert into media_assets (id, storage_key, public_url, mime_type, size_bytes, width, height, owner_id)
       values ('md-feed', 'k-2', 'https://scheduler-media.omangue.co/k-2', 'image/jpeg', 1000, 1080, 1350, (select id from user where email = ?))`
    )
      .bind(EMAIL)
      .run();
  });

  async function criar(extra: Record<string, unknown>): Promise<Response> {
    return call(
      asUser(user, '/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          body: '',
          scheduled_for: '2030-01-01T12:00:00Z',
          target_account_ids: ['acc-ig'],
          media_asset_ids: ['md-1'],
          instagram_format: 'story',
          ...extra,
        }),
      })
    );
  }

  it('grava a sequência num Story, e ignora a que chega pelo options cru ou num formato que não é Story', async () => {
    const res = await criar({ instagram_story_sequence: 'b3c1f0a2-9d1e-4c55-8f00-123456789abc' });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(await opcoesDe(id)).toMatchObject({ format: 'story', sequencia: 'b3c1f0a2-9d1e-4c55-8f00-123456789abc' });

    // Pelo `options` cru ela não entra: é ela que faz o poller segurar um post.
    const cru = await criar({ options: { sequencia: 'qualquer-coisa-aqui' } });
    expect((await opcoesDe(((await cru.json()) as { id: string }).id)).sequencia).toBeUndefined();

    // Post de feed não tem sequência, mesmo que o id venha junto.
    const post = await criar({
      instagram_format: 'post',
      media_asset_ids: ['md-feed'],
      instagram_story_sequence: 'b3c1f0a2-9d1e-4c55-8f00-123456789abc',
    });
    expect(post.status).toBe(201);
    expect((await opcoesDe(((await post.json()) as { id: string }).id)).sequencia).toBeUndefined();
  });

  it('recusa um id de sequência torto', async () => {
    const res = await criar({ instagram_story_sequence: "x'; drop table post_targets; --" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('instagram_story_sequence inválido');
  });

  it('editar um quadro não o tira da sequência — e trocar pra Post, sim', async () => {
    const res = await criar({ instagram_story_sequence: 'seq-edicao-0001' });
    const { id } = (await res.json()) as { id: string };

    // Edição completa (com as contas), como o compositor faz: os destinos são reconstruídos.
    const edit = await call(
      asUser(user, `/api/posts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          body: 'nota nova',
          target_account_ids: ['acc-ig'],
          media_asset_ids: ['md-1'],
          instagram_format: 'story',
        }),
      })
    );
    expect(edit.status).toBe(200);
    expect((await opcoesDe(id)).sequencia).toBe('seq-edicao-0001');
  });
});
