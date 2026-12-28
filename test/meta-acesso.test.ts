import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { encryptJSON } from '../src/lib/crypto.js';
import { recusaDefinitivaDaMeta } from '../src/lib/metaAcesso.js';
import { encodeState } from '../src/lib/oauth-state.js';
import { getAccountStatus, insertAccount, resetDb } from './helpers.js';

// Conectar o perfil B não pode derrubar o A em silêncio.
//
// A seleção de Páginas do Facebook substitui a anterior. Em 28/12/2026 uma pessoa conectou um perfil
// às 01:31 e o outro às 01:32: só o segundo voltou a trazer número, e os dois apareciam como
// "Conectada". Estes testes prendem os dois lados: a perda é percebida, e um tropeço da Meta não
// desconecta conta viva.

const ORIGIN = 'https://atenta.omangue.co';
const DONO = 'dono-meta';

const TOKEN_MORTO = { error: { message: 'Error validating access token', type: 'OAuthException', code: 190, error_subcode: 458 } };
const SEM_ALCANCE = { error: { message: 'Unsupported get request', type: 'GraphMethodException', code: 100, error_subcode: 33 } };
const LIMITE = { error: { message: 'Application request limit reached', type: 'OAuthException', code: 4 } };

type Resposta = { status: number; corpo: unknown };
const originalFetch = globalThis.fetch;

/** Uma Meta que entrega a Página `pg-b` no consentimento e responde por `pg-a`/`ig-a` o que o caso pedir. */
function meta(contaAntiga: () => Resposta): { chamadas: string[] } {
  const chamadas: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const json = (corpo: unknown, status = 200) =>
      new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
    const no = url.pathname.replace('/v21.0/', '');
    chamadas.push(no);
    if (no === 'oauth/access_token') return json({ access_token: 'token-usuario' });
    if (no === 'debug_token') return json({ data: { scopes: ['pages_show_list', 'instagram_basic'] } });
    if (no === 'me/accounts') return json({ data: [{ id: 'pg-b', name: 'Página B', access_token: 'token-b' }] });
    if (no === 'pg-b') return json({ instagram_business_account: { id: 'ig-b', username: 'b' } });
    if (no.startsWith('pg-a') || no.startsWith('ig-a')) {
      const r = contaAntiga();
      return json(r.corpo, r.status);
    }
    return json({ data: [] });
  }) as typeof fetch;
  return { chamadas };
}

async function contaAntiga(platform: 'facebook' | 'instagram', owner = DONO): Promise<string> {
  const id = await insertAccount({ platform, external_account_id: platform === 'facebook' ? 'pg-a' : 'ig-a' });
  const { ciphertext, iv } = await encryptJSON({ access_token: 'token-a' }, env.TOKEN_ENCRYPTION_KEY);
  await env.DB.prepare(`update accounts set token_ciphertext = ?, token_iv = ?, owner_id = ? where id = ?`)
    .bind(ciphertext, iv, owner, id)
    .run();
  return id;
}

async function conectarSoB(): Promise<URL> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${ORIGIN}/oauth/callback/meta?code=abc&state=${encodeState({ n: 'n', o: DONO })}`, {
      headers: { Cookie: 'oauth_state=n' },
    }),
    env,
    ctx
  );
  await waitOnExecutionContext(ctx);
  expect(res.status, await res.clone().text()).toBe(302);
  return new URL(res.headers.get('location') ?? '');
}

async function rodarCron(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled({} as ScheduledEvent, env, ctx);
  await waitOnExecutionContext(ctx);
}

beforeEach(async () => {
  await resetDb();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('conectar outro perfil da Meta', () => {
  it.each([
    ['token revogado (190)', TOKEN_MORTO],
    ['objeto fora de alcance (100/33)', SEM_ALCANCE],
  ])('o que ficou desmarcado cai e a volta avisa: %s', async (_nome, corpo) => {
    const pagina = await contaAntiga('facebook');
    const insta = await contaAntiga('instagram');
    meta(() => ({ status: 400, corpo }));

    const destino = await conectarSoB();

    expect(destino.searchParams.get('connected')).toBe('meta');
    expect(destino.searchParams.get('perdidas')).toBe('2');
    expect(await getAccountStatus(pagina)).toBe('needs_reauth');
    expect(await getAccountStatus(insta)).toBe('needs_reauth');
    // As que acabaram de entrar não são tocadas.
    const { results } = await env.DB.prepare(`select status from accounts where external_account_id in ('pg-b', 'ig-b')`).all();
    expect(results).toEqual([{ status: 'active' }, { status: 'active' }]);
  });

  it('conta antiga que ainda responde (outro perfil do Facebook) continua ativa, sem aviso', async () => {
    const pagina = await contaAntiga('facebook');
    meta(() => ({ status: 200, corpo: { id: 'pg-a', followers_count: 10 } }));

    const destino = await conectarSoB();

    expect(destino.searchParams.has('perdidas')).toBe(false);
    expect(await getAccountStatus(pagina)).toBe('active');
  });

  it('limite de requisição não derruba conta, mesmo vindo como OAuthException', async () => {
    const pagina = await contaAntiga('facebook');
    meta(() => ({ status: 400, corpo: LIMITE }));

    const destino = await conectarSoB();

    expect(destino.searchParams.has('perdidas')).toBe(false);
    expect(await getAccountStatus(pagina)).toBe('active');
  });

  it('uma recusa só não basta: se a segunda pergunta responde, a conta fica', async () => {
    const pagina = await contaAntiga('facebook');
    let n = 0;
    meta(() => (n++ === 0 ? { status: 400, corpo: SEM_ALCANCE } : { status: 200, corpo: { followers_count: 1 } }));

    await conectarSoB();

    expect(await getAccountStatus(pagina)).toBe('active');
  });

  it('não confere nem mexe em conta de outro dono', async () => {
    const alheia = await contaAntiga('facebook', 'outra-pessoa');
    const { chamadas } = meta(() => ({ status: 400, corpo: TOKEN_MORTO }));

    const destino = await conectarSoB();

    expect(destino.searchParams.has('perdidas')).toBe(false);
    expect(chamadas).not.toContain('pg-a');
    expect(await getAccountStatus(alheia)).toBe('active');
  });
});

describe('leitura diária da conta', () => {
  it.each(['facebook', 'instagram'] as const)('%s sem acesso vira "reautenticar" em vez de seguir muda', async (rede) => {
    const id = await contaAntiga(rede);
    meta(() => ({ status: 400, corpo: TOKEN_MORTO }));

    await rodarCron();

    expect(await getAccountStatus(id)).toBe('needs_reauth');
    const row = await env.DB.prepare(`select json_extract(extra, '$.recusa_meta') as r from accounts where id = ?`).bind(id).first();
    expect(row).toEqual({ r: '190/458' });
  });

  it('limite de requisição na leitura não desconecta, e o código fica anotado', async () => {
    const id = await contaAntiga('instagram');
    meta(() => ({ status: 400, corpo: LIMITE }));

    await rodarCron();

    expect(await getAccountStatus(id)).toBe('active');
    const row = await env.DB.prepare(`select json_extract(extra, '$.recusa_meta') as r from accounts where id = ?`).bind(id).first();
    expect(row).toEqual({ r: '4' });
  });
});

describe('recusaDefinitivaDaMeta', () => {
  const corpo = (code: number, error_subcode?: number) => JSON.stringify({ error: { type: 'OAuthException', code, error_subcode } });

  it.each([[190], [102], [10], [200], [299]])('código %i é perda de acesso', (code) => {
    expect(recusaDefinitivaDaMeta(400, corpo(code))).toBe(true);
  });
  it.each([[4], [17], [32], [613], [1], [2], [100]])('código %i não é', (code) => {
    expect(recusaDefinitivaDaMeta(400, corpo(code))).toBe(false);
  });
  it('5xx, 429 e corpo ilegível nunca são', () => {
    expect(recusaDefinitivaDaMeta(500, corpo(190))).toBe(false);
    expect(recusaDefinitivaDaMeta(429, corpo(190))).toBe(false);
    expect(recusaDefinitivaDaMeta(400, '<html>')).toBe(false);
  });
});
