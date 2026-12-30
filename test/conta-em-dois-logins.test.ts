import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { encodeState } from '../src/lib/oauth-state.js';
import migration0022 from '../migrations/0022_conta_por_dono.sql?raw';
import { resetDb } from './helpers.js';

// A mesma conta de rede em dois logins do ATENTA (a agência e o cliente, ou a mesma pessoa com dois
// e-mails). A trava de unicidade era do banco inteiro: o segundo login autorizava tudo no Facebook e
// voltava pra uma página em branco com "UNIQUE constraint failed: accounts…".

const ORIGIN = 'https://atenta.omangue.co';
const originalFetch = globalThis.fetch;

interface Graph {
  paginas?: Array<{ id: string; name: string; access_token: string }>;
  trocaDoCodigo?: { status: number; corpo: unknown };
}

function graph(g: Graph): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const json = (corpo: unknown, status = 200) =>
      new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname.endsWith('/oauth/access_token')) {
      return g.trocaDoCodigo ? json(g.trocaDoCodigo.corpo, g.trocaDoCodigo.status) : json({ access_token: 'token-usuario' });
    }
    if (url.pathname.endsWith('/debug_token')) return json({ data: { scopes: ['pages_show_list', 'instagram_basic'] } });
    if (url.pathname.endsWith('/me/accounts')) {
      return json({ data: g.paginas ?? [{ id: 'pagina-1', name: 'Página', access_token: 'token-pagina' }] });
    }
    if (url.pathname.endsWith('/pagina-1')) return json({ instagram_business_account: { id: 'ig-1', username: 'perfil' } });
    throw new Error(`chamada inesperada à Graph: ${url.pathname}`);
  }) as typeof fetch;
}

async function conectar(dono: string, g: Graph = {}, cookie = 'oauth_state=n1'): Promise<Response> {
  globalThis.fetch = graph(g);
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${ORIGIN}/oauth/callback/meta?code=abc&state=${encodeState({ n: 'n1', o: dono })}`, {
      headers: { Cookie: cookie },
    }),
    env,
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

const contas = async (dono: string) =>
  (
    await env.DB.prepare(`select id, platform, external_account_id, status from accounts where owner_id = ? order by platform`)
      .bind(dono)
      .all<{ id: string; platform: string; external_account_id: string; status: string }>()
  ).results;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('a mesma conta em dois logins', () => {
  beforeEach(resetDb);

  it('o segundo login conecta, e a conta do primeiro continua como estava', async () => {
    await conectar('dono-a');
    const antes = await contas('dono-a');

    const res = await conectar('dono-b');

    expect(res.status, await res.clone().text()).toBe(302);
    const destino = new URL(res.headers.get('location') ?? '');
    expect(destino.pathname).toBe('/app');
    expect(destino.searchParams.get('connected')).toBe('meta');
    expect((await contas('dono-b')).map((c) => c.external_account_id)).toEqual(['pagina-1', 'ig-1']);
    expect(await contas('dono-a')).toEqual(antes);
  });

  it('reconectar no mesmo login atualiza a linha em vez de criar outra', async () => {
    await conectar('dono-a');
    const antes = await contas('dono-a');
    await conectar('dono-a');
    expect(await contas('dono-a')).toEqual(antes);
  });

  it('a mesma conta duas vezes no MESMO login segue proibida pelo banco', async () => {
    await conectar('dono-a');
    await expect(
      env.DB.prepare(
        `insert into accounts (id, platform, display_name, external_account_id, owner_id) values ('x', 'instagram', 'x', 'ig-1', 'dono-a')`
      ).run()
    ).rejects.toThrow(/UNIQUE/);
  });

  it('o mesmo comentário é guardado nas duas contas', async () => {
    await conectar('dono-a');
    await conectar('dono-b');
    for (const dono of ['dono-a', 'dono-b']) {
      const ig = (await contas(dono)).find((c) => c.platform === 'instagram')!;
      await env.DB.prepare(
        `insert or ignore into post_comments (id, account_id, external_user_id, created_at) values ('coment-1', ?, 'u1', '2026-12-01')`
      )
        .bind(ig.id)
        .run();
    }
    const n = await env.DB.prepare(`select count(*) as n from post_comments`).first<{ n: number }>();
    expect(n?.n).toBe(2);
  });
});

describe('falha depois de autorizar', () => {
  beforeEach(resetDb);

  async function motivo(res: Response): Promise<string | null> {
    expect(res.status).toBe(302);
    // Nada do erro pode ir junto: nem no corpo, nem na URL.
    expect(await res.text()).toBe('');
    const destino = new URL(res.headers.get('location') ?? '');
    expect(destino.pathname).toBe('/app');
    expect([...destino.searchParams.keys()].sort()).toEqual(['connect_error', 'reason']);
    expect(destino.searchParams.get('connect_error')).toBe('meta');
    expect(res.headers.get('set-cookie')).toContain('oauth_state=');
    return destino.searchParams.get('reason');
  }

  it('erro do banco volta pro app sem a mensagem técnica', async () => {
    // Uma trava qualquer que estoure na gravação — é a classe do defeito, não o caso.
    await env.DB.prepare(`create unique index trava_teste on accounts (platform)`).run();
    await conectar('dono-a');
    expect(await motivo(await conectar('dono-b'))).toBe('falhou');
  });

  it('recusa da plataforma na troca do código', async () => {
    const res = await conectar('dono-a', { trocaDoCodigo: { status: 400, corpo: { error: { message: 'segredo' } } } });
    expect(await motivo(res)).toBe('rede');
  });

  it('nenhuma Página marcada', async () => {
    expect(await motivo(await conectar('dono-a', { paginas: [] }))).toBe('sem_pagina');
  });

  it('cookie de state vencido', async () => {
    expect(await motivo(await conectar('dono-a', {}, 'outro=1'))).toBe('sessao');
  });
});

// A migração sobre um banco COM dados, que é o caso de produção: aqui os filhos existem na hora de
// aplicar, e nada deles pode mudar.
describe('migração 0022 com dados', () => {
  it('preserva contas, posts, métricas e comentários, e solta a trava antiga', async () => {
    await resetDb();
    // Volta ao esquema de antes da 0022, com a trava do banco inteiro.
    for (const sql of [
      `drop table post_comments`,
      `drop index idx_accounts_conta_por_dono`,
      `alter table accounts drop column external_account_id`,
      `alter table accounts rename column external_account_id_antigo to external_account_id`,
      `create table post_comments (id text primary key, post_target_id text references post_targets(id) on delete set null,
         account_id text not null references accounts(id) on delete cascade, external_user_id text not null, username text,
         created_at text not null, fetched_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))`,
      `create index idx_post_comments_account_user on post_comments (account_id, external_user_id)`,
      `insert into accounts (id, platform, display_name, external_account_id, owner_id, token_ciphertext, extra) values
         ('c1', 'instagram', 'um', 'ig-1', 'dono-a', 'cifra', '{"k":1}'), ('c2', 'youtube', 'sem id', null, 'dono-a', null, '{}')`,
      `insert into scheduled_posts (id, body, scheduled_for, owner_id) values ('p1', 'oi', '2026-12-01T00:00:00.000Z', 'dono-a')`,
      `insert into post_targets (id, scheduled_post_id, account_id, platform, status, external_post_id) values ('t1', 'p1', 'c1', 'instagram', 'published', 'm1')`,
      `insert into post_metrics (id, post_target_id, external_post_id, platform, fetched_at, likes) values ('pm1', 't1', 'm1', 'instagram', '2026-12-02', 7)`,
      `insert into account_metrics (id, account_id, fetched_at, followers) values ('am1', 'c1', '2026-12-02', 99)`,
      `insert into post_comments (id, post_target_id, account_id, external_user_id, username, created_at, fetched_at) values ('k1', 't1', 'c1', 'u1', 'ana', '2026-12-02', '2026-12-03')`,
    ]) {
      await env.DB.prepare(sql).run();
    }
    const repetida = `insert into accounts (id, platform, display_name, external_account_id, owner_id) values ('c3', 'instagram', 'dois', 'ig-1', 'dono-b')`;
    await expect(env.DB.prepare(repetida).run(), 'a trava antiga precisa existir pro teste valer').rejects.toThrow(/UNIQUE/);

    const foto = async () => {
      const tabelas: Record<string, unknown[]> = {};
      for (const t of ['accounts', 'scheduled_posts', 'post_targets', 'post_metrics', 'account_metrics', 'post_comments']) {
        const { results } = await env.DB.prepare(`select * from ${t} order by id`).all<Record<string, unknown>>();
        tabelas[t] = results.map(({ external_account_id_antigo, ...resto }) => {
          expect(external_account_id_antigo ?? null).toBeNull();
          return resto;
        });
      }
      return tabelas;
    };
    const antes = await foto();

    const comandos = migration0022.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    await env.DB.batch(comandos.map((sql) => env.DB.prepare(sql)));

    expect(await foto()).toEqual(antes);
    await env.DB.prepare(repetida).run();
    const fk = await env.DB.prepare(`pragma foreign_key_check`).all();
    expect(fk.results).toEqual([]);
    // Apagar a conta segue levando junto os filhos em cascata, e a de outro login fica.
    await env.DB.prepare(`delete from post_targets where account_id = 'c1'`).run();
    await env.DB.prepare(`delete from accounts where id = 'c1'`).run();
    expect((await env.DB.prepare(`select id from post_comments`).all()).results).toEqual([]);
    expect((await env.DB.prepare(`select id from accounts order by id`).all()).results).toEqual([{ id: 'c2' }, { id: 'c3' }]);
  });
});
