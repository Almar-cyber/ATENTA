import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { encodeState } from '../src/lib/oauth-state.js';
import { resetDb } from './helpers.js';

// Retorno do consentimento da Meta quando a Página entra e o Instagram não.
//
// Era o "fui conectar o Instagram e nada aparece": a Página do Facebook é gravada sozinha, o
// Instagram só vem se for conta profissional, ligada à Página e liberada na tela do Facebook. Faltando
// qualquer um dos três, o callback respondia o mesmo redirect de sucesso, e o app abria o modal
// verde. Estes testes travam que o motivo volta junto.

const ORIGIN = 'https://atenta.omangue.co';
const DONO = 'dono-meta';
const TODOS_OS_ESCOPOS = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
  'business_management',
];

interface Cenario {
  escopos?: string[];
  /** O que a Graph devolve pra `/{page}?fields=instagram_business_account{username}`. */
  pagina: { status: number; corpo: unknown };
}

const originalFetch = globalThis.fetch;

function graph(c: Cenario): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const json = (corpo: unknown, status = 200) =>
      new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'token-usuario' });
    if (url.pathname.endsWith('/debug_token')) return json({ data: { scopes: c.escopos ?? TODOS_OS_ESCOPOS } });
    if (url.pathname.endsWith('/me/accounts')) {
      return json({ data: [{ id: 'pagina-1', name: 'Página da Marca', access_token: 'token-pagina' }] });
    }
    if (url.pathname.endsWith('/pagina-1')) return json(c.pagina.corpo, c.pagina.status);
    throw new Error(`chamada inesperada à Graph: ${url.pathname}`);
  }) as typeof fetch;
}

async function voltarDoConsentimento(c: Cenario): Promise<URL> {
  globalThis.fetch = graph(c);
  const state = encodeState({ n: 'nonce-1', o: DONO });
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${ORIGIN}/oauth/callback/meta?code=abc&state=${state}`, { headers: { Cookie: 'oauth_state=nonce-1' } }),
    env,
    ctx
  );
  await waitOnExecutionContext(ctx);
  expect(res.status, await res.clone().text()).toBe(302);
  return new URL(res.headers.get('location') ?? '');
}

async function redesGravadas(): Promise<string[]> {
  const { results } = await env.DB.prepare(`select platform from accounts where owner_id = ? order by platform`)
    .bind(DONO)
    .all<{ platform: string }>();
  return results.map((r) => r.platform);
}

describe('callback da Meta sem Instagram', () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('com Instagram vinculado, volta com sucesso puro e grava as duas contas', async () => {
    const destino = await voltarDoConsentimento({
      pagina: { status: 200, corpo: { instagram_business_account: { id: 'ig-1', username: 'marca' } } },
    });

    expect(destino.pathname).toBe('/app');
    expect(destino.searchParams.get('connected')).toBe('meta');
    expect(destino.searchParams.has('instagram')).toBe(false);
    expect(await redesGravadas()).toEqual(['facebook', 'instagram']);
  });

  it('Página sem Instagram profissional ligado: avisa em vez de comemorar', async () => {
    const destino = await voltarDoConsentimento({ pagina: { status: 200, corpo: { id: 'pagina-1' } } });

    expect(destino.searchParams.get('connected')).toBe('meta');
    expect(destino.searchParams.get('instagram')).toBe('sem_vinculo');
    // A Página continua conectada — ela é válida, e é por ela que a segunda tentativa reconecta.
    expect(await redesGravadas()).toEqual(['facebook']);
  });

  it('instagram_basic desligado no consentimento: diz que foi a permissão', async () => {
    const destino = await voltarDoConsentimento({
      escopos: TODOS_OS_ESCOPOS.filter((s) => s !== 'instagram_basic'),
      pagina: { status: 200, corpo: { id: 'pagina-1' } },
    });

    expect(destino.searchParams.get('instagram')).toBe('sem_permissao');
  });

  it('a Graph recusa a busca do Instagram: não finge que a Página não tem um', async () => {
    // Antes a recusa virava `{}` calado — o mesmo que "não tem Instagram".
    const destino = await voltarDoConsentimento({
      pagina: { status: 400, corpo: { error: { message: 'boom', type: 'OAuthException', code: 100 } } },
    });

    expect(destino.searchParams.get('instagram')).toBe('erro');
    expect(await redesGravadas()).toEqual(['facebook']);
  });
});
