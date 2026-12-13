import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { insertPost, resetDb } from './helpers.js';

// A varredura automática do feed: o que foi postado DIRETO NO APP do Instagram passa a ser medido
// sem ninguém apertar "Importar histórico". Era o motivo do Insights "não atualizar" pra quem
// alterna entre agendar aqui e postar no celular — a coleta só mede o que existe no banco.
//
// Roda o mesmo caminho do Cron Trigger, contra uma Meta falsa.

const IG_USER = '17841400000000001';
const DONO = 'dono-1';
const CONTA = 'acc-ig';

/** Timestamp no formato que a Meta devolve: "+0000", não "Z". */
function haMinutos(min: number): string {
  return new Date(Date.now() - min * 60_000).toISOString().replace(/\.\d{3}Z$/, '+0000');
}

let chamadas: string[] = [];
let respostaDoFeed: [number, unknown] = [200, { data: [] }];

function metaFalsa() {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    chamadas.push(url);
    const json = (status: number, corpo: unknown) =>
      new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.includes(`/${IG_USER}/media?`)) return json(...respostaDoFeed);
    if (url.includes('/comments?')) {
      return json(200, { data: [{ id: 'c-1', timestamp: haMinutos(30), from: { id: 'fa-1', username: 'fa' } }] });
    }
    if (url.includes('/insights?')) return json(200, { data: [{ name: 'reach', values: [{ value: 42 }] }] });
    // Nó da conta (seguidores etc.): recusa, pra o teste não depender dessa etapa.
    return json(400, { error: { message: 'fora do teste', code: 100 } });
  }) as typeof fetch;
}

async function tique(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled({} as ScheduledEvent, env, ctx);
  await waitOnExecutionContext(ctx);
}

const chamadasAoFeed = () => chamadas.filter((u) => u.includes(`/${IG_USER}/media?`)).length;

async function alvos() {
  const { results } = await env.DB.prepare(
    `select external_post_id, status, options, next_metrics_at, next_comments_at from post_targets where account_id = ?
      order by external_post_id`
  )
    .bind(CONTA)
    .all<{ external_post_id: string; status: string; options: string; next_metrics_at: string | null; next_comments_at: string | null }>();
  return results ?? [];
}

describe('varredura automática do feed do Instagram', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    await resetDb();
    chamadas = [];
    respostaDoFeed = [200, { data: [] }];
    const agora = new Date().toISOString();
    await env.DB.prepare(
      `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt) values (?, 'Dono', 'dono@exemplo.com', 1, ?, ?)`
    )
      .bind(DONO, agora, agora)
      .run();
    const { encryptJSON } = await import('../src/lib/crypto.js');
    const { ciphertext, iv } = await encryptJSON({ access_token: 'tok' }, env.TOKEN_ENCRYPTION_KEY);
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id, token_ciphertext, token_iv)
       values (?, 'instagram', 'estudio', ?, 'active', '{}', ?, ?, ?)`
    )
      .bind(CONTA, IG_USER, DONO, ciphertext, iv)
      .run();
    metaFalsa();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('registra o que foi postado no app, com o formato que a Meta diz, e já mede no mesmo tique', async () => {
    respostaDoFeed = [
      200,
      {
        data: [
          { id: 'ig-reel', timestamp: haMinutos(120), media_type: 'VIDEO', media_product_type: 'REELS', caption: 'reel do app' },
          { id: 'ig-foto', timestamp: haMinutos(600), media_type: 'IMAGE', media_product_type: 'FEED', caption: 'foto do app' },
          // Vídeo de feed anterior aos Reels: VIDEO, mas NÃO é Reel.
          { id: 'ig-video-antigo', timestamp: haMinutos(60 * 24 * 900), media_type: 'VIDEO', media_product_type: 'FEED' },
        ],
      },
    ];
    await tique();

    const linhas = await alvos();
    expect(linhas.map((l) => [l.external_post_id, l.status, JSON.parse(l.options).format, JSON.parse(l.options).imported])).toEqual([
      ['ig-foto', 'published', 'post', true],
      ['ig-reel', 'published', 'reel', true],
      ['ig-video-antigo', 'published', 'post', true],
    ]);
    // Entrou na fila de medição e foi medido: `next_metrics_at` deixou de ser nulo.
    expect(linhas.every((l) => l.next_metrics_at !== null)).toBe(true);
    const metricas = await env.DB.prepare(`select count(*) as n from post_metrics`).first<{ n: number }>();
    expect(metricas?.n).toBeGreaterThan(0);
  });

  it('não duplica o que saiu daqui, nem o que já foi importado', async () => {
    const nosso = await insertPost({ accountId: CONTA, platform: 'instagram', status: 'published' });
    await env.DB.prepare(`update post_targets set external_post_id = 'ig-nosso', published_at = ? where id = ?`)
      .bind(new Date(Date.now() - 3 * 3_600_000).toISOString(), nosso)
      .run();
    respostaDoFeed = [200, { data: [{ id: 'ig-nosso', timestamp: haMinutos(180), media_type: 'IMAGE', media_product_type: 'FEED' }] }];
    await tique();
    expect((await alvos()).map((l) => l.external_post_id)).toEqual(['ig-nosso']);
  });

  it('deixa pra próxima volta o post de menos de 15 minutos — pode ser um nosso ainda sem id gravado', async () => {
    respostaDoFeed = [200, { data: [{ id: 'ig-agora', timestamp: haMinutos(2), media_type: 'IMAGE', media_product_type: 'FEED' }] }];
    await tique();
    expect(await alvos()).toEqual([]);
  });

  it('olha cada conta uma vez por hora, não a cada tique', async () => {
    await tique();
    await tique();
    expect(chamadasAoFeed()).toBe(1);
    const conta = await env.DB.prepare(`select extra from accounts where id = ?`).bind(CONTA).first<{ extra: string }>();
    expect(JSON.parse(conta!.extra).feed_sync_at).toBeTruthy();
  });

  it('falhou (token revogado): espera a hora inteira em vez de martelar a Meta a cada minuto', async () => {
    respostaDoFeed = [400, { error: { message: 'Invalid OAuth access token', code: 190 } }];
    await tique();
    await tique();
    expect(chamadasAoFeed()).toBe(1);
  });

  it('conta sem dono de verdade (linha legada) fica de fora', async () => {
    await env.DB.prepare(`update accounts set owner_id = 'owner' where id = ?`).bind(CONTA).run();
    await tique();
    expect(chamadasAoFeed()).toBe(0);
  });
});

describe('comentários de post publicado depois da migração 0016', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // `next_comments_at` nasce NULO em todo post publicado depois da 0016 — nada o preenche na
  // publicação. A coleta exigia `is not null`, então desde 04/08/2026 nenhum post novo teve
  // comentário lido. Nulo tem que significar "devido agora", como já significa pra métrica.
  it('post publicado com next_comments_at nulo entra na coleta', async () => {
    await resetDb();
    chamadas = [];
    respostaDoFeed = [200, { data: [] }];
    metaFalsa();
    const agora = new Date().toISOString();
    await env.DB.prepare(
      `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt) values (?, 'Dono', 'dono@exemplo.com', 1, ?, ?)`
    )
      .bind(DONO, agora, agora)
      .run();
    const { encryptJSON } = await import('../src/lib/crypto.js');
    const { ciphertext, iv } = await encryptJSON({ access_token: 'tok' }, env.TOKEN_ENCRYPTION_KEY);
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id, token_ciphertext, token_iv)
       values (?, 'instagram', 'estudio', ?, 'active', '{}', ?, ?, ?)`
    )
      .bind(CONTA, IG_USER, DONO, ciphertext, iv)
      .run();
    const alvo = await insertPost({ accountId: CONTA, platform: 'instagram', status: 'published' });
    await env.DB.prepare(`update post_targets set external_post_id = 'ig-1', published_at = ? where id = ?`)
      .bind(new Date(Date.now() - 86_400_000).toISOString(), alvo)
      .run();

    await tique();

    const linha = await env.DB.prepare(`select next_comments_at from post_targets where id = ?`)
      .bind(alvo)
      .first<{ next_comments_at: string | null }>();
    expect(linha?.next_comments_at).not.toBeNull();
    const c = await env.DB.prepare(`select external_user_id from post_comments where post_target_id = ?`)
      .bind(alvo)
      .first<{ external_user_id: string }>();
    expect(c?.external_user_id).toBe('fa-1');
  });
});
