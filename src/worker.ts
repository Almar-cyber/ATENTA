import { adapters } from './adapters/index.js';
import { igTrialGraduation } from './adapters/instagram.js';
import { handleApiRequest, handlePublicApiRequest } from './api.js';
import { hashesDasPaginasLegais, renderDataDeletion, renderPrivacyPolicy, renderTermsOfService } from './legalPages.js';
import { hashesDaLanding, renderLandingPage } from './landingPage.js';
import { CSP_APP, cspPaginaServida } from './lib/csp.js';
import { nowIso, rowToAccount, rowToMediaAsset, rowToPostTarget } from './lib/db.js';
import { createAuth } from './lib/auth-server.js';
import { encryptJSON } from './lib/crypto.js';
import { mensagemAmigavel } from './lib/errors.js';
import { fetchWithRetry } from './lib/http.js';
import { desligarSePerdeuAcesso } from './lib/metaAcesso.js';
import { notify } from './lib/notify.js';
import { metricsFetchers } from './metrics/index.js';
import { METRICS_NEVER, nextMetricsAt, nextCommentsAt } from './metrics/cadence.js';
import { sincronizarFeeds } from './metrics/feedSync.js';
import type { PostMetricsSnapshot, ComentarioColetado } from './metrics/index.js';
import { OAUTH_STATE_COOKIE, clearStateCookie, decodeState, getCookie } from './lib/oauth-state.js';
import { sessionUser } from './lib/identity.js';
import type { Env } from './lib/env.js';
import type { Account, ErrorClass, MediaAsset, PlatformAdapter, Platform, PostTarget, PublishResult } from './lib/types.js';

// Arquivos que a landing pública usa. Lista explícita em vez de liberar tudo em /assets: o resto
// do bundle é do painel, que continua atrás do gate.
const LANDING_PUBLIC_ASSETS = new Set([
  '/heroi-3d.webp',
  '/heroi-3d.png',
  '/atenta-wordmark.png',
  '/atenta-logoetipo.png',
  '/favicon-32.png',
  '/apple-touch-icon.png',
  '/atenta-icon.svg',
  // Doodles (Open Doodles, CC0, recoloridos — ver web/doodles-license.md). Os cinco primeiros são
  // os passos da landing; os três últimos só aparecem nos estados vazios do app, mas ficam aqui
  // pela mesma regra — asset que o navegador busca sozinho não pode depender de sessão.
  '/doodles/unboxing.svg',
  '/doodles/sitting-reading.svg',
  '/doodles/selfie.svg',
  '/doodles/levitate.svg',
  '/doodles/dancing.svg',
  '/doodles/chilling.svg',
  '/doodles/meditating.svg',
  '/doodles/zombieing.svg',
]);

const CLAIM_BATCH_SIZE = 5;
const PROCESSING_RECHECK_BATCH_SIZE = 10;
const PUBLISHING_STALE_MINUTES = 30;
const PROCESSING_TIMEOUT_HOURS = 6;
const MAX_ATTEMPTS = 5;

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runPoller(env));
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    return comCabecalhosDeSeguranca(await roteia(request, env));
  },
};

/**
 * Cabeçalhos de segurança em TODA resposta.
 *
 * Auditoria de 2026-08-06: nenhum deles existia. Aplicados no ponto único de saída porque o
 * handler tem uma dúzia de returns — pendurar em cada um garantiria esquecer no próximo.
 *
 * A CSP tem tratamento próprio: as páginas que renderizamos (landing e legais) definem a delas com
 * o hash dos blocos embutidos que servem, e o que não trouxer política cai na do app. Ver
 * src/lib/csp.ts.
 */
function comCabecalhosDeSeguranca(res: Response): Response {
  // Headers de uma Response já construída são imutáveis — daí a cópia.
  const out = new Response(res.body, res);
  // As páginas que renderizamos definem a própria CSP (com os hashes dos blocos embutidos delas);
  // todo o resto — SPA, assets, respostas de API — cai na política do app.
  if (!out.headers.has('Content-Security-Policy')) {
    out.headers.set('Content-Security-Policy', CSP_APP);
  }
  // Impede o navegador de "adivinhar" o tipo de um arquivo do R2 e executá-lo como outra coisa.
  out.headers.set('X-Content-Type-Options', 'nosniff');
  // SAMEORIGIN e não DENY: o app não é embutido em lugar nenhum hoje, mas DENY também bloquearia
  // um preview interno no futuro sem ganho de segurança real sobre o ataque que importa (o
  // clickjacking vem de outra origem).
  out.headers.set('X-Frame-Options', 'SAMEORIGIN');
  // Não vaza o caminho interno (ex.: /app?connected=instagram) pra sites de terceiros.
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // O redirect pra HTTPS vive no toggle da zona (ver nota abaixo); o HSTS é o que impede a PRIMEIRA
  // requisição em HTTP de existir nas visitas seguintes.
  out.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  return out;
}

/** Cabeçalhos de uma página HTML nossa, já com a CSP que autoriza os blocos embutidos dela. */
function htmlComCsp(hashes: string[]): Record<string, string> {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': cspPaginaServida(hashes),
  };
}

async function roteia(request: Request, env: Env): Promise<Response> {
  {
    const url = new URL(request.url);

    // NOTA: forçar HTTPS fica no toggle "Always Use HTTPS" da zona (SSL/TLS → Edge Certificates no
    // dashboard), não aqui. Tentar redirecionar no Worker pegava o `wrangler dev` junto — ele
    // apresenta o host como atenta.omangue.co (por causa da rota custom), então não dá pra
    // distinguir dev de produção pelo host, e o redirect quebrava o desenvolvimento local.

    // Unauthenticated: these are cross-site redirects landing here straight from each platform's
    // consent screen, not a browser tab that's already presented dashboard credentials.
    const oauthMatch = /^\/oauth\/callback\/(linkedin|meta|pinterest|tiktok|youtube)$/.exec(url.pathname);
    if (oauthMatch) {
      return handleOAuthCallback(oauthMatch[1] as OAuthCallbackPlatform, request, url, env);
    }

    // Unauthenticated: platform app-review processes (Pinterest, TikTok, ...) fetch this
    // directly, with no way to present dashboard credentials. Accepts an optional trailing
    // segment (e.g. /privacy/almar) — some app-review forms require the company/app name to
    // literally appear in the URL to prove ownership; the suffix is otherwise ignored.
    if (/^\/privacy(\/.*)?$/.test(url.pathname)) {
      return new Response(await renderPrivacyPolicy(env), { headers: htmlComCsp(await hashesDasPaginasLegais()) });
    }
    if (/^\/terms(\/.*)?$/.test(url.pathname)) {
      return new Response(await renderTermsOfService(env), { headers: htmlComCsp(await hashesDasPaginasLegais()) });
    }
    // Exigida pelo Meta no campo "Exclusão de dados do usuário" — sem uma URL de instruções (ou um
    // callback de exclusão), o app fica inelegível para submissão.
    if (/^\/data-deletion(\/.*)?$/.test(url.pathname)) {
      return new Response(await renderDataDeletion(env), { headers: htmlComCsp(await hashesDasPaginasLegais()) });
    }

    // Página pública do produto na raiz, ANTES do gate: o App Review de cada plataforma exige um
    // site que mostre o serviço, e o dashboard fica atrás de senha — um revisor batia em 401 e
    // reprovava sem ver o que o app faz. O painel em si mora em /app pra baixo.
    if (url.pathname === '/' && !url.searchParams.has('connected') && !url.searchParams.has('connect_error')) {
      return new Response(await renderLandingPage(env), { headers: htmlComCsp(await hashesDaLanding()) });
    }

    // Assets que a landing referencia precisam ser públicos junto com ela — senão a página abre
    // sem a imagem e o revisor vê um quadro quebrado (o gate abaixo devolvia 401 no /hero.jpg).
    if (LANDING_PUBLIC_ASSETS.has(url.pathname)) {
      return env.ASSETS.fetch(request);
    }

    // Rotas de autenticação (entrar, criar conta, sair, recuperar senha). Públicas por definição —
    // é por elas que se obtém a credencial, então não podem ficar atrás do gate que elas destravam.
    if (url.pathname.startsWith('/api/auth/')) {
      // Freio de força bruta ANTES do better-auth. Ele tem rate limit próprio, mas inerte aqui:
      // só liga com NODE_ENV=production (que não existe no Worker) e guarda o contador em memória
      // do isolate. Ver o comentário do LOGIN_LIMITE em wrangler.toml.
      //
      // Só nas rotas que gastam ou entregam credencial — /get-session é chamada em toda navegação
      // do SPA e limitá-la derrubaria uso normal.
      const gastaCredencial =
        url.pathname.includes('/sign-in') ||
        url.pathname.includes('/sign-up') ||
        url.pathname.includes('/forget-password') ||
        url.pathname.includes('/reset-password');
      if (gastaCredencial && env.LOGIN_LIMITE) {
        // CF-Connecting-IP é preenchido pela Cloudflare e o cliente não consegue forjar; o
        // X-Forwarded-For, que seria o palpite óbvio, é cabeçalho de request e aceita qualquer coisa.
        const ip = request.headers.get('CF-Connecting-IP') ?? 'sem-ip';
        const { success } = await env.LOGIN_LIMITE.limit({ key: `auth:${ip}` });
        if (!success) {
          return new Response(
            JSON.stringify({ message: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.' }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
      return createAuth(request, env).handler(request);
    }

    // O SPA e seus assets são PÚBLICOS. Não há segredo no bundle: sem sessão ele renderiza a tela
    // de entrar, e todo dado vem do /api, que é o que precisa de guarda. Antes daqui rodava o gate
    // de Basic Auth, e era ele que deixava a própria tela de entrar inalcançável — /app respondia
    // 401 e a caixa do navegador aparecia por cima da marca.
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    // Duas rotas de API que precisam viver antes do gate: quem pergunta se o cadastro está aberto,
    // ou pede pra entrar na lista de espera, por definição ainda não tem sessão.
    const publica = await handlePublicApiRequest(request, url, env);
    if (publica) return publica;

    // Daqui pra baixo é API, e API exige sessão. 401 em JSON e SEM WWW-Authenticate de propósito:
    // aquele header é o que faz o navegador abrir a caixa de senha dele por cima do app.
    const user = await sessionUser(request, env);
    if (!user) {
      return new Response(JSON.stringify({ error: 'Sessão expirada. Entre de novo.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return handleApiRequest(request, url, env, user.id);
  }
}

// Cron entrypoint. NOTE: unlike the original GitHub Actions design, Cron Triggers have no
// built-in "run failed" email — failures here only show up in `wrangler tail` / the dashboard
// Logs tab. TODO (Phase 1+): push failures to a free webhook (e.g. a Discord/ntfy.sh URL) if you
// want push alerting instead of checking logs manually.
async function runPoller(env: Env): Promise<void> {
  await stepTokenHealthScan(env);
  await stepClaimAndPublishDue(env);
  await stepRecheckProcessing(env);
  await stepSweeps(env);
  // O que foi postado direto no app do Instagram entra na fila de medição. Antes da coleta de
  // propósito: o post registrado agora já é medido neste mesmo tique. E num try próprio, pra uma
  // falha aqui não levar a coleta junto.
  try {
    await sincronizarFeeds(env);
  } catch (err) {
    console.error('[feed-sync] varredura falhou:', err);
  }
  // Coleta de métricas é estritamente secundária à publicação: qualquer erro dela (schema, rede,
  // etc.) fica contido aqui e nunca derruba as etapas de publish acima.
  try {
    await stepCollectMetrics(env);
    await stepCollectAccountMetrics(env);
  } catch (err) {
    console.error('[metrics] coleta falhou:', err);
  }
  // Cadência própria — ver o comentário em stepCollectComments pro porquê de não estar junto da
  // coleta de métrica acima.
  try {
    await stepCollectComments(env);
  } catch (err) {
    console.error('[comments] coleta falhou:', err);
  }
  // Também secundária: limpar mídia velha nunca pode impedir uma publicação.
  try {
    await stepPurgeOldMedia(env);
  } catch (err) {
    console.error('[purge] limpeza de mídia falhou:', err);
  }
}

// Mídia de post publicado só ocupa espaço: o arquivo já está na rede social, e é de lá que a
// grade/preview do publicado carrega. Sem esta limpeza o R2 cresce pra sempre e o free tier (10 GB)
// vira o teto de usuários; com ela, o storage estabiliza no que foi publicado nos últimos dias.
//
// Os metadados (mime, dimensões, duração) FICAM — só o objeto no R2 e o public_url somem, então a
// listagem continua funcionando e o Thumb cai no glyph de fallback.
const MEDIA_RETENTION_DAYS = 30;
const PURGE_BATCH = 20;

async function stepPurgeOldMedia(env: Env): Promise<void> {
  const cutoff = new Date(Date.now() - MEDIA_RETENTION_DAYS * 24 * 3_600_000).toISOString();
  const { results } = await env.DB.prepare(
    // Só mídia cujos destinos TODOS já publicaram há mais que a retenção — se o mesmo arquivo ainda
    // está em algum post não publicado (ou numa prévia da grade), ele continua sendo necessário.
    `select ma.id, ma.storage_key from media_assets ma
      where ma.public_url is not null
        and exists (
          select 1 from post_target_media ptm
            join post_targets pt on pt.id = ptm.post_target_id
           where ptm.media_asset_id = ma.id and pt.status = 'published' and pt.published_at < ?
        )
        and not exists (
          select 1 from post_target_media ptm2
            join post_targets pt2 on pt2.id = ptm2.post_target_id
           where ptm2.media_asset_id = ma.id and (pt2.status != 'published' or pt2.published_at >= ?)
        )
        and not exists (select 1 from grid_previews gp where gp.media_asset_id = ma.id)
      limit ?`
  )
    .bind(cutoff, cutoff, PURGE_BATCH)
    .all<{ id: string; storage_key: string }>();

  for (const row of results ?? []) {
    try {
      await env.MEDIA.delete(row.storage_key);
      // public_url = null é o que marca "já foi limpa" e tira a linha da próxima varredura.
      await env.DB.prepare(`update media_assets set public_url = null where id = ?`).bind(row.id).run();
    } catch (err) {
      console.error(`[purge] ${row.storage_key}:`, err);
    }
  }
}

const METRICS_COLLECT_BATCH = 10;

// Step 4 — coleta de métricas dos posts publicados (Fase A, design-analytics.md). Aditivo e
// tolerante: erro de coleta nunca derruba a varredura (mesma regra do notify). A cadência (quão
// espaçado é o próximo snapshot) vem de metrics/cadence.ts pela idade do post.
async function stepCollectMetrics(env: Env): Promise<void> {
  const now = nowIso();
  const { results } = await env.DB.prepare(
    `select pt.* from post_targets pt
     join accounts a on a.id = pt.account_id
     where pt.status = 'published' and a.status = 'active'
       and (pt.next_metrics_at is null or pt.next_metrics_at <= ?)
     order by pt.next_metrics_at asc
     limit ?`
  )
    .bind(now, METRICS_COLLECT_BATCH)
    .all<any>();

  for (const row of results ?? []) {
    const target = rowToPostTarget(row);
    const fetcher = metricsFetchers[target.platform];
    if (!fetcher || !target.published_at) {
      await setNextMetricsAt(env, target.id, METRICS_NEVER);
      continue;
    }
    const account = await getAccount(env, target.account_id);
    if (!account) {
      await setNextMetricsAt(env, target.id, METRICS_NEVER);
      continue;
    }

    try {
      const snap = await fetcher.fetchPostMetrics(target, account, env);
      if (snap) await insertPostMetrics(env, target, snap);
    } catch (err) {
      console.error(`[metrics] ${target.platform}/${target.id} falhou:`, err);
    }

    const next = nextMetricsAt(new Date(target.published_at), new Date(now));
    await setNextMetricsAt(env, target.id, next ?? METRICS_NEVER);
  }
}

// Coleta de COMENTÁRIO tem cadência PRÓPRIA, separada da de métrica acima — de propósito. Reach e
// views congelam depois de 60 dias (COLLECT_HORIZON_MS) porque não mudam mais; comentário pode
// chegar em post de meses atrás, e "quem comenta com você" é justamente sobre continuar
// enxergando esse engajamento tardio. Prender as duas na mesma cadência faria todo post antigo
// (o backlog inteiro de quem ativou o escopo hoje, com anos de posts já publicados) nunca ser
// revisitado — foi exatamente o defeito descoberto ao testar contra a conta real.
const COMMENTS_COLLECT_BATCH = 30;

async function stepCollectComments(env: Env): Promise<void> {
  const now = nowIso();
  const { results } = await env.DB.prepare(
    `select pt.* from post_targets pt
     join accounts a on a.id = pt.account_id
     where pt.status = 'published' and a.status = 'active'
       and (pt.next_comments_at is null or pt.next_comments_at <= ?)
     order by pt.next_comments_at asc
     limit ?`
  )
    .bind(now, COMMENTS_COLLECT_BATCH)
    .all<any>();

  for (const row of results ?? []) {
    const target = rowToPostTarget(row);
    const fetcher = metricsFetchers[target.platform];

    // Rede sem fetchComments (LinkedIn, Pinterest, ...) nunca vai ter o que coletar aqui — marca
    // como NUNCA de uma vez, senão a linha volta pra esta consulta em todo tick só pra a gente
    // redescobrir a mesma coisa (mesmo truque que stepCollectMetrics já usa com METRICS_NEVER).
    if (!fetcher?.fetchComments) {
      await env.DB.prepare(`update post_targets set next_comments_at = ? where id = ?`).bind(METRICS_NEVER, target.id).run();
      continue;
    }

    const account = await getAccount(env, target.account_id);
    if (account) {
      try {
        const comentarios = await fetcher.fetchComments(target, account, env);
        if (comentarios) await insertPostComments(env, target, comentarios);
      } catch (err) {
        console.error(`[comments] ${target.platform}/${target.id} falhou:`, err);
      }
    }
    await env.DB.prepare(`update post_targets set next_comments_at = ? where id = ?`)
      .bind(nextCommentsAt(new Date(now)), target.id)
      .run();
  }
}

/**
 * Grava os comentários lidos nesta passagem. `insert or ignore`, pela CHAVE PRIMÁRIA (o id do
 * comentário na rede) — é o que faz a mesma leitura repetida pela cadência não contar de novo.
 * Ver o comentário na migração 0015 pro raciocínio completo.
 */
async function insertPostComments(env: Env, target: PostTarget, comentarios: ComentarioColetado[]): Promise<void> {
  for (const c of comentarios) {
    await env.DB.prepare(
      `insert or ignore into post_comments (id, post_target_id, account_id, external_user_id, username, created_at)
       values (?, ?, ?, ?, ?, ?)`
    )
      .bind(c.external_id, target.id, target.account_id, c.external_user_id, c.username, c.created_at)
      .run();
  }
}

async function setNextMetricsAt(env: Env, targetId: string, at: string): Promise<void> {
  await env.DB.prepare(`update post_targets set next_metrics_at = ? where id = ?`).bind(at, targetId).run();
}

// Seguidores mudam devagar — 1 snapshot por dia por conta basta pra ver a tendência de "novos
// seguidores". Coleta se não há snapshot de conta nas últimas ~20h.
const ACCOUNT_METRICS_INTERVAL_HOURS = 20;

async function stepCollectAccountMetrics(env: Env): Promise<void> {
  const cutoff = new Date(Date.now() - ACCOUNT_METRICS_INTERVAL_HOURS * 3_600_000).toISOString();
  const { results } = await env.DB.prepare(
    `select * from accounts a where a.status = 'active'
       and not exists (select 1 from account_metrics m where m.account_id = a.id and m.fetched_at > ?)`
  )
    .bind(cutoff)
    .all<any>();

  for (const row of results ?? []) {
    const account = rowToAccount(row);
    const fetcher = metricsFetchers[account.platform];
    if (!fetcher?.fetchAccountMetrics) continue;
    try {
      const snap = await fetcher.fetchAccountMetrics(account, env);
      if (snap) {
        await env.DB.prepare(
          `insert into account_metrics
             (id, account_id, fetched_at, followers, reach, profile_views, link_clicks,
              online_followers, demographics, raw)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            crypto.randomUUID(),
            account.id,
            nowIso(),
            snap.followers ?? null,
            snap.reach ?? null,
            snap.profile_views ?? null,
            snap.link_clicks ?? null,
            snap.online_followers ? JSON.stringify(snap.online_followers) : null,
            snap.demographics ? JSON.stringify(snap.demographics) : null,
            JSON.stringify(snap.raw ?? {})
          )
          .run();
      }
    } catch (err) {
      console.error(`[metrics] conta ${account.platform}/${account.id} falhou:`, err);
      // Na Meta, "não consegui ler" pode ser "não tenho mais acesso", e o token de Página não vence:
      // se ninguém perguntar aqui, a conta fica "Conectada" sem trazer nada (foi de agosto a dezembro
      // de 2026 assim, em quatro contas). Só desliga em recusa definitiva; nas outras redes não faz nada.
      await desligarSePerdeuAcesso(account, env);
    }
  }
}

async function insertPostMetrics(env: Env, target: PostTarget, snap: PostMetricsSnapshot): Promise<void> {
  await env.DB.prepare(
    `insert into post_metrics
       (id, post_target_id, external_post_id, platform, fetched_at,
        impressions, reach, likes, comments, shares, saves, video_views, avg_watch_seconds,
        follows, profile_visits, interactions, raw)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      target.id,
      target.external_post_id ?? '',
      target.platform,
      nowIso(),
      snap.impressions ?? null,
      snap.reach ?? null,
      snap.likes ?? null,
      snap.comments ?? null,
      snap.shares ?? null,
      snap.saves ?? null,
      snap.video_views ?? null,
      snap.avg_watch_seconds ?? null,
      snap.follows ?? null,
      snap.profile_visits ?? null,
      snap.interactions ?? null,
      JSON.stringify(snap.raw ?? {})
    )
    .run();
}

// Step 0 — unconditional token-health scan. Runs every invocation, independent of whether
// anything is due, so a quiet platform can't silently sail past its refresh window.
//
// DESCONECTAR É DECISÃO CARA, e por muito tempo esta função a tomava por qualquer motivo: um
// `catch` só, e QUALQUER falha da renovação virava `needs_reauth`. Como o cron roda de minuto em
// minuto e a janela de renovação dura minutos (YouTube) ou horas (TikTok), bastava UM tropeço —
// um 500 do Google, um 429 da TikTok, uma conexão que caiu — pra derrubar uma conta cujo
// refresh_token estava perfeitamente vivo. A pessoa reconectava na mão sem nada ter quebrado.
// (Era esse o sintoma de "YouTube e TikTok ficam desconectando".)
//
// Agora quem decide é o `classifyError` do adapter, com a régua: só desconecta quando a recusa é
// DEFINITIVA — a plataforma disse não ao refresh_token ('auth'), ou a resposta é um 4xx que não
// muda tentando de novo ('permanent'), ou a rede simplesmente não tem renovação automática
// (LinkedIn e Meta, que marcam o erro com `no_refresh_mechanism`). Passageiro ('retryable',
// 'quota') não desconecta: a conta segue ativa e a próxima varredura tenta de novo, daqui a um
// minuto.
//
// O risco do outro lado é conhecido e menor: se a plataforma ficar fora do ar até o token expirar,
// a conta continua 'active' com um token vencido — e aí quem marca é a falha na publicação
// (handleFailure, mais abaixo), que também classifica. Ninguém fica sem aviso; o que muda é que o
// aviso passa a exigir uma recusa de verdade.
async function stepTokenHealthScan(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(`select * from accounts where status = 'active'`).all<any>();
  for (const row of results ?? []) {
    const account = rowToAccount(row);
    const adapter = adapters[account.platform];
    if (!adapter.needsRefresh(account)) continue;
    try {
      await adapter.ensureFreshToken(account, env);
    } catch (err) {
      const classe = adapter.classifyError(err);
      if (classe === 'retryable' || classe === 'quota' || classe === 'ambiguous') {
        console.error(
          `[token-refresh] ${account.platform}/${account.display_name} falhou por agora (${classe}), conta segue ativa:`,
          err
        );
        continue;
      }
      console.error(`[token-refresh] ${account.platform}/${account.display_name} failed (${classe}):`, err);
      await env.DB.prepare(`update accounts set status = 'needs_reauth', updated_at = ? where id = ?`)
        .bind(nowIso(), account.id)
        .run();
      await notify(
        env,
        `🔑 ${account.platform} (${account.display_name}) precisa de reauth — reconecte em Conexões. Nada será publicado nela até lá.`
      );
    }
  }
}

// Step 1 — claim and publish due posts. Atomic claim via UPDATE ... WHERE status='queued'
// RETURNING id, so two overlapping runs never double-publish.
async function stepClaimAndPublishDue(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    // sp.body/sp.title entram no SELECT pra rowToPostTarget resolver a legenda e o título — o
    // adapter só lê target.caption_override/target.title, e a legenda canônica mora em sp.body.
    // next_attempt_at é o backoff de retry (migração 0004): null até o destino falhar a 1ª vez.
    // O `not exists` tira da consulta o Story que ainda não tem a vez na sequência (ver
    // vezNaSequencia) — da CONSULTA, e não só do laço: o lote é de CLAIM_BATCH_SIZE (5), e uma
    // sequência de seis esperando ocuparia todas as vagas, travando a fila inteira atrás dela.
    // O Story com `lembrete` sai pelo mesmo motivo e pra sempre: é o "eu posto no app", que quem
    // publica é a pessoa, e quem o tira da fila é o "Já postei" (marcarPostadoNoApp em api.ts).
    `select pt.*, sp.body, sp.title from post_targets pt
     join accounts a on a.id = pt.account_id
     join scheduled_posts sp on sp.id = pt.scheduled_post_id
     where pt.status = 'queued' and sp.scheduled_for <= ? and a.status = 'active'
       and json_extract(pt.options, '$.lembrete') is not 1
       and (pt.next_attempt_at is null or pt.next_attempt_at <= ?)
       and not exists (
         select 1 from post_targets ant join scheduled_posts ants on ants.id = ant.scheduled_post_id
          where ${anteriorNaSequencia('ant', 'ants', 'pt', 'sp')}
            and ant.status in ('draft', 'queued', 'publishing', 'processing'))
     order by sp.scheduled_for asc
     limit ?`
  )
    .bind(nowIso(), nowIso(), CLAIM_BATCH_SIZE)
    .all<any>();

  for (const row of results ?? []) {
    const target = rowToPostTarget(row);
    const vez = await vezNaSequencia(env, target);
    // A consulta já tira quem espera; isto cobre a corrida de o quadro anterior mudar entre ela e
    // aqui. Fica na fila, sem claim e sem criar container, e o tique seguinte pergunta de novo.
    if (vez === 'esperar') continue;
    const claimed = await claim(env, target.id, 'queued', 'publishing');
    if (!claimed) continue; // another run already grabbed it
    if (typeof vez === 'object') {
      await handleFailure(env, target, 'permanent', vez.parar);
      continue;
    }

    const account = await getAccount(env, target.account_id);
    if (!account) throw new Error(`account not found: ${target.account_id}`);
    const media = await getMediaForTarget(env, target.id);

    const adapter = adapters[target.platform];
    try {
      try {
        adapter.validate(target, media, account);
      } catch (err) {
        // validate() só olha o target, a mídia e a conta — sem rede, sem relógio. Dadas as mesmas
        // linhas, falha igual toda vez; mandar isso pela escada de retry queimaria as 5 tentativas
        // em 75min pra chegar ao mesmo veredito. Corrigir exige editar o post (ou configurar o
        // domínio do R2) e reenfileirar — por isso é permanente, não retryable.
        await handleFailure(env, target, 'permanent', err instanceof Error ? err.message : String(err));
        continue;
      }
      const result = await adapter.publish(target, media, account, env);
      await applyPublishResult(env, target, result);
    } catch (err) {
      await handlePublishError(env, target, adapter, err);
    }
  }
}

/**
 * Condição SQL: o destino `ant` é um quadro ANTERIOR ao destino `eu` na mesma sequência de Stories
 * (mesma conta, mesmo `options.sequencia`, horário mais cedo ou, no empate, id de post menor).
 * `antPost`/`euPost` são os aliases dos `scheduled_posts` de cada um, onde mora o horário.
 *
 * Um lugar só porque dois leitores precisam concordar ao pé da letra: a consulta de claim, que tira
 * da fila quem ainda não tem a vez, e vezNaSequencia, que decide entre esperar e parar. Divergindo,
 * um quadro podia sumir da consulta sem nunca ser parado, ou ser parado sem ter sumido.
 */
function anteriorNaSequencia(ant: string, antPost: string, eu: string, euPost: string): string {
  return `${ant}.account_id = ${eu}.account_id
    and ${ant}.id != ${eu}.id
    and json_type(${eu}.options, '$.sequencia') = 'text'
    and json_extract(${ant}.options, '$.sequencia') = json_extract(${eu}.options, '$.sequencia')
    and (${antPost}.scheduled_for < ${euPost}.scheduled_for
         or (${antPost}.scheduled_for = ${euPost}.scheduled_for and ${antPost}.id < ${euPost}.id))`;
}

/**
 * Se este Story pode sair agora, sem furar a ordem da sequência a que ele pertence.
 *
 * Uma sequência de Stories é um post por arquivo (a API publica um arquivo por Story), espaçados
 * de 1 minuto, e o horário sozinho NÃO garantia a ordem. Uma falha passageira devolve o quadro pra
 * fila com 15 minutos de espera enquanto os seguintes saem no horário deles (quatro quadros com
 * falha no segundo publicavam 1, 3, 4, 2), e todo Instagram passa por `processing` — um vídeo
 * seguido de uma foto podia perder a corrida pra ela.
 *
 * Por isso a vez é decidida aqui, ANTES do claim: um quadro só começa quando os anteriores da
 * mesma sequência, na mesma conta, já saíram. Custa ~2 tiques por quadro, o que ninguém que assiste
 * percebe (Stories aparecem em ordem na bolinha, não pelo horário), e não deixa container órfão nem
 * quadro preso em `processing` esperando o vizinho até o prazo de 6h.
 *
 * - anterior publicado ou cancelado → `livre` (cancelar um quadro é tirá-lo da sequência);
 * - anterior na fila, publicando, processando ou em rascunho → `esperar`. Rascunho também espera:
 *   é o caso de quem manda os quadros pra fila um por um, e falhar o segundo só porque o primeiro
 *   ainda não foi mandado seria punir a ordem dos cliques;
 * - anterior falhou de vez ou ficou ambíguo → `parar`: este falha com o motivo, e pode ser
 *   reativado. Publicar o resto pularia um quadro, que é sair fora de ordem do mesmo jeito.
 *
 * "Anterior" é pelo horário (e pelo id do post no empate), não por uma posição gravada: reordenar
 * pela grade permuta os horários (`/api/posts/reschedule`), e uma posição gravada ficaria velha.
 */
async function vezNaSequencia(env: Env, target: PostTarget): Promise<'livre' | 'esperar' | { parar: string }> {
  const sequencia = (target.options as { sequencia?: unknown }).sequencia;
  if (typeof sequencia !== 'string' || !sequencia) return 'livre';

  const { results } = await env.DB.prepare(
    `select ant.status from post_targets ant
       join scheduled_posts ants on ants.id = ant.scheduled_post_id
       join post_targets eu on eu.id = ?
       join scheduled_posts eus on eus.id = eu.scheduled_post_id
      where ${anteriorNaSequencia('ant', 'ants', 'eu', 'eus')}
        and ant.status in ('draft', 'queued', 'publishing', 'processing', 'failed', 'ambiguous')`
    // Lista positiva, e não `not in ('published', 'canceled')`: assim o SQLite lê pelo índice de
    // status só os destinos ainda em aberto, em vez de varrer o histórico publicado da conta —
    // que, com a importação do feed, pode ter milhares de linhas, e linha lida é o que o D1 cobra.
  )
    .bind(target.id)
    .all<{ status: string }>();
  const anteriores = (results ?? []).map((r) => r.status);

  if (anteriores.includes('ambiguous')) {
    return {
      parar:
        'Sequência parada: não dá pra saber se o Story anterior saiu, então este não foi publicado, pra não sair fora de ordem. Confira o anterior no Instagram e reative este.',
    };
  }
  if (anteriores.includes('failed')) {
    return {
      parar:
        'Sequência parada: o Story anterior falhou, então este não foi publicado, pra não sair fora de ordem. Reative os dois (o anterior primeiro) pra mandar de novo.',
    };
  }
  return anteriores.length ? 'esperar' : 'livre';
}

// Step 2 — recheck anything left processing. Processing rows must be actively re-queried here,
// not just assumed to be "picked up again by the next run."
async function stepRecheckProcessing(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    // Mesma resolução de legenda/título da query de claim: um retry no meio do processamento
    // recria containers (Instagram), então o target ainda precisa da legenda resolvida aqui também.
    `select pt.*, sp.body, sp.title from post_targets pt
     join accounts a on a.id = pt.account_id
     join scheduled_posts sp on sp.id = pt.scheduled_post_id
     where pt.status = 'processing' and a.status = 'active'
       and (pt.next_check_after is null or pt.next_check_after <= ?)
     order by pt.next_check_after asc
     limit ?`
  )
    .bind(nowIso(), PROCESSING_RECHECK_BATCH_SIZE)
    .all<any>();

  for (const row of results ?? []) {
    const target = rowToPostTarget(row);
    const account = await getAccount(env, target.account_id);
    if (!account) continue;
    const adapter = adapters[target.platform];
    try {
      const result = await adapter.checkStatus(target, account, env);
      await applyPublishResult(env, target, result);
    } catch (err) {
      await handlePublishError(env, target, adapter, err);
    }
  }
}

// Step 3 — two sweeps: crashed-mid-publish, and processing that never resolves.
async function stepSweeps(env: Env): Promise<void> {
  const publishingCutoff = new Date(Date.now() - PUBLISHING_STALE_MINUTES * 60_000).toISOString();
  await env.DB.prepare(`update post_targets set status = 'queued', updated_at = ? where status = 'publishing' and updated_at < ?`)
    .bind(nowIso(), publishingCutoff)
    .run();

  const processingCutoff = new Date(Date.now() - PROCESSING_TIMEOUT_HOURS * 3_600_000).toISOString();
  const { results: timedOut } = await env.DB.prepare(
    `update post_targets set status = 'failed', last_error = 'timed out waiting on platform processing', updated_at = ?
     where status = 'processing' and updated_at < ? returning platform`
  )
    .bind(nowIso(), processingCutoff)
    .all<{ platform: string }>();

  if (timedOut?.length) {
    const platforms = timedOut.map((r) => r.platform).join(', ');
    await notify(env, `❌ ${timedOut.length} post(s) desistiram esperando o processamento da plataforma: ${platforms}`);
  }
}

// Quanto esperar até rechecar um destino que a plataforma ainda está processando.
//
// Upload normal resolve em bem menos de um minuto, então os primeiros minutos são consultados na
// velocidade do cron: o sentido de ter cron de 1 em 1 minuto é o post aparecer como publicado assim
// que ele publica. O intervalo só abre depois que a coisa claramente empacou, o que transforma o
// pior caso de 6h em ~30 rechecks em vez de 360, com uma chamada à API da plataforma em cada um.
function proximoRecheckMs(processandoDesde: string): number {
  const idadeMs = Date.now() - new Date(processandoDesde).getTime();
  // Zero, e não 60s: o tique do cron já é o piso, e pedir "agora + 1min" cairia logo DEPOIS do
  // próximo tique, custando ao post um minuto inteiro a mais aparecendo como não publicado.
  if (idadeMs < 5 * 60_000) return 0;
  if (idadeMs < 30 * 60_000) return 5 * 60_000;
  return 15 * 60_000;
}

async function claim(env: Env, id: string, fromStatus: string, toStatus: string): Promise<boolean> {
  const { results } = await env.DB.prepare(
    // next_check_after zerado junto: sair de 'processing' encerra aquela fase, e um relógio herdado
    // faria a fase seguinte já nascer devendo espera.
    `update post_targets set status = ?, next_check_after = null, updated_at = ? where id = ? and status = ? returning id`
  )
    .bind(toStatus, nowIso(), id, fromStatus)
    .all<{ id: string }>();
  return (results?.length ?? 0) > 0;
}

async function getAccount(env: Env, accountId: string): Promise<Account | null> {
  const row = await env.DB.prepare(`select * from accounts where id = ?`).bind(accountId).first<any>();
  return row ? rowToAccount(row) : null;
}

async function getMediaForTarget(env: Env, postTargetId: string): Promise<MediaAsset[]> {
  const { results } = await env.DB.prepare(
    `select ma.* from post_target_media ptm
     join media_assets ma on ma.id = ptm.media_asset_id
     where ptm.post_target_id = ?
     order by ptm.position asc`
  )
    .bind(postTargetId)
    .all<any>();
  return (results ?? []).map(rowToMediaAsset);
}

async function applyPublishResult(env: Env, target: PostTarget, result: PublishResult): Promise<void> {
  const ts = nowIso();

  if (result.state === 'published') {
    // `last_error = null` junto: o erro é da tentativa que FALHOU, e quem publicou na retentativa
    // seguinte não tem erro nenhum. Sem limpar, o post saía de verdade e continuava exibindo uma
    // faixa vermelha pra sempre — foi o que aconteceu com o vídeo de 126 MB do YouTube, que
    // publicou mas seguiu mostrando "Network connection lost". Estado que sobrevive à própria causa
    // é pior que estado nenhum: ensina a pessoa a ignorar o vermelho.
    await env.DB.prepare(
      `update post_targets set status = 'published', external_post_id = ?, external_url = ?, published_at = ?, last_error = null, updated_at = ? where id = ?`
    )
      .bind(result.externalId, result.externalUrl ?? null, ts, ts, target.id)
      .run();
    return;
  }

  if (result.state === 'processing') {
    // updated_at só é carimbado na transição PARA processing, nunca num recheck que a encontra
    // ainda processando. O sweep de 6h mede a idade por essa coluna — bumpá-la a cada 10min
    // empurraria o prazo pra sempre e o sweep nunca dispararia justamente no caso que ele existe
    // pra pegar (um container que travou no processamento da plataforma).
    // O processando-desde é o updated_at congelado acima: na primeira transição ele é `ts`, e daí
    // em diante fica parado, que é exatamente a idade que o backoff quer medir.
    const processandoDesde = target.status === 'processing' ? target.updated_at : ts;
    await env.DB.prepare(
      `update post_targets set status = 'processing', adapter_state = ?, last_error = null,
         next_check_after = ?,
         updated_at = case when status = 'processing' then updated_at else ? end
       where id = ?`
    )
      .bind(
        JSON.stringify(result.adapterState ?? target.adapter_state),
        new Date(Date.now() + proximoRecheckMs(processandoDesde)).toISOString(),
        ts,
        target.id
      )
      .run();
    return;
  }

  await handleFailure(env, target, result.class, result.message);
}

async function handlePublishError(env: Env, target: PostTarget, adapter: PlatformAdapter, err: unknown): Promise<void> {
  const errorClass = adapter.classifyError(err, target);
  const message = err instanceof Error ? err.message : String(err);
  await handleFailure(env, target, errorClass, message);
}

// Error classification (architecture doc): each class maps to a distinct poller action.
async function handleFailure(env: Env, target: PostTarget, errorClass: ErrorClass, message: string): Promise<void> {
  const ts = nowIso();

  // O que vai pro `last_error` é o que a PESSOA lê no detalhe do post. Antes ia o texto cru da API,
  // que na prática era um despejo de JSON com log_id de suporte dentro — sem dizer nem o que houve
  // nem o que fazer. Traduzimos quando reconhecemos o erro; quando não, o técnico segue íntegro, de
  // propósito: erro desconhecido escondido atrás de um "algo deu errado" é como a coleta do Facebook
  // ficou quebrada em silêncio por semanas.
  //
  // A mensagem técnica não se perde nos casos traduzidos: ela continua indo pro notify() e pro log
  // do Worker, que é onde se depura.
  //
  // Reel de teste recusado: `errorClass` só chega 'permanent' aqui quando classifyError() do
  // Instagram já decidiu que o `OAuthException` não tinha um código conhecido (não é throttling
  // nem token morto de verdade — ver o comentário lá) NUM destino com trial_graduation. Combinar os
  // dois de novo aqui é só pra decidir a MENSAGEM, e tem que casar com a classe: sem este caso, a
  // regra genérica de OAuthException mais abaixo em TRADUCOES diria "reconecte a conta", o que
  // seria falso — a conta não foi tocada, é por isso que a classe já chegou 'permanent'.
  const igTesteRecusado =
    target.platform === 'instagram' &&
    errorClass === 'permanent' &&
    Boolean(igTrialGraduation(target.options)) &&
    /OAuthException/i.test(message);

  const amigavel = igTesteRecusado
    ? 'O Instagram recusou este Reel de teste — a rede não publica o critério de elegibilidade, então pode ser a conta, os seguidores ou outro motivo que não dá pra saber daqui. A conexão continua normal. Publique como Reel comum (sem teste) e tente de novo.'
    : mensagemAmigavel(message);
  const paraPessoa = amigavel ?? message;
  if (amigavel) console.error(`[publish] ${target.platform}/${target.id}: ${message}`);

  if (errorClass === 'auth') {
    // Flip the account directly rather than relying on Step 0 to catch it next run: some
    // adapters (e.g. Meta page tokens, which don't track an expiry) never trip needsRefresh()
    // on their own, so a publish-time auth error is the only signal that ever arrives. Without
    // this, the target would requeue forever against a token that's already dead (auth errors
    // don't increment attempt_count, by design, since they aren't the target's fault).
    await env.DB.prepare(`update accounts set status = 'needs_reauth', updated_at = ? where id = ?`)
      .bind(ts, target.account_id)
      .run();
    await env.DB.prepare(
      `update post_targets set status = 'queued', last_error = ?, next_attempt_at = null, updated_at = ? where id = ?`
    )
      .bind(paraPessoa, ts, target.id)
      .run();
    await notify(env, `🔑 ${target.platform} precisa de reauth (falha na publicação): ${message}`);
    return;
  }

  if (errorClass === 'ambiguous') {
    await env.DB.prepare(`update post_targets set status = 'ambiguous', last_error = ?, updated_at = ? where id = ?`)
      .bind(paraPessoa, ts, target.id)
      .run();
    await notify(env, `⚠️ ${target.platform}: publicação AMBÍGUA, confira na plataforma se saiu. ${message}`);
    return;
  }

  if (errorClass === 'permanent') {
    await env.DB.prepare(`update post_targets set status = 'failed', last_error = ?, updated_at = ? where id = ?`)
      .bind(paraPessoa, ts, target.id)
      .run();
    await notify(env, `❌ ${target.platform}: falhou definitivamente. ${message}`);
    return;
  }

  // retryable or quota
  const attemptCount = target.attempt_count + 1;
  if (attemptCount >= MAX_ATTEMPTS) {
    await env.DB.prepare(`update post_targets set status = 'failed', last_error = ?, attempt_count = ?, updated_at = ? where id = ?`)
      .bind(paraPessoa, attemptCount, ts, target.id)
      .run();
    await notify(env, `❌ ${target.platform}: desistiu após ${attemptCount} tentativas. ${message}`);
    return;
  }

  // O backoff vai em post_targets.next_attempt_at (migração 0004), NÃO em scheduled_posts.scheduled_for:
  // scheduled_for é o horário que você escolheu e é compartilhado por todos os destinos do post, então
  // atrasar um destino que falhou ali empurraria os irmãos junto. A versão anterior escrevia numa
  // coluna post_targets.scheduled_for que nunca existiu — o UPDATE estourava dentro do handler de
  // falha e o retry nunca rodava.
  // TODO (per adapter, Phase 1+): use the platform's real quota-reset boundary instead of a flat 24h.
  const delayMs = errorClass === 'quota' ? 24 * 3_600_000 : 15 * 60_000;
  const nextAttemptAt = new Date(Date.now() + delayMs).toISOString();
  await env.DB.prepare(
    `update post_targets set status = 'queued', last_error = ?, attempt_count = ?, next_attempt_at = ?, updated_at = ? where id = ?`
  )
    .bind(paraPessoa, attemptCount, nextAttemptAt, ts, target.id)
    .run();
}

// OAuth callback — LinkedIn, Meta, Pinterest, TikTok only (their dev consoles require a
// registered HTTPS redirect_uri with no loopback exception). YouTube uses the local loopback
// flow instead (see adapters/youtube.ts + cli/youtube-auth.ts), so it never hits this Worker.
type OAuthCallbackPlatform = 'linkedin' | 'meta' | 'pinterest' | 'tiktok' | 'youtube';

// Campos que cada provedor usa pra reportar recusa no redirect (OAuth 2.0 padrão + os próprios do
// TikTok e da Meta). É daqui que sai o motivo quando a autorização falha.
// Cada provedor nomeia o campo do motivo de um jeito, e capturar o conjunto todo é o que evita
// receber um número solto sem explicação. `error_message` é da Meta e faltava — foi assim que um
// "error_code=1349187" chegou na tela sem uma linha de texto junto, impossível de diagnosticar.
// `error_user_title`/`error_user_msg` são o texto que a própria Meta escreveu PARA a pessoa: quando
// existem, dizem mais que qualquer código.
const OAUTH_ERROR_FIELDS = [
  'error',
  'error_description',
  'error_message',
  'error_reason',
  'error_user_title',
  'error_user_msg',
  'error_code',
  'error_subcode',
  'errCode',
  'errMsg',
  'log_id',
] as const;

/** Resumo legível de uma recusa reportada pelo provedor, ou null se não houver. */
function describeProviderError(platform: string, url: URL): string | null {
  const detail = OAUTH_ERROR_FIELDS.map((field) => {
    const value = url.searchParams.get(field);
    return value ? `${field}=${value}` : null;
  })
    .filter((entry) => entry !== null)
    .join(' | ');
  return detail ? `${platform} recusou a autorização: ${detail}` : null;
}

/** A query com o `code` redigido — é uma credencial de curta duração e não pode ir pra tela nem log. */
function safeQuery(url: URL): string {
  const params = new URLSearchParams(url.search);
  if (params.has('code')) params.set('code', '<redacted>');
  return params.toString() || '(nenhum)';
}

async function handleOAuthCallback(platform: OAuthCallbackPlatform, request: Request, url: URL, env: Env): Promise<Response> {
  // Checa uma recusa reportada pelo provedor ANTES de procurar o ?code=. Ao recusar a autorização,
  // todos esses provedores redirecionam de volta com o motivo na query e SEM code — responder um
  // "missing ?code=" seco jogava fora a única explicação disponível, que era exatamente o que
  // deixava a falha do TikTok impossível de diagnosticar.
  const providerError = describeProviderError(platform, url);
  if (providerError) {
    console.error(`[oauth/${platform}] ${providerError}`);
    return new Response(providerError, { status: 400 });
  }

  const code = url.searchParams.get('code');
  if (!code) {
    // Sem code e sem erro reconhecido: despeja o que chegou, pra um nome de parâmetro inesperado
    // não se esconder do mesmo jeito.
    return new Response(
      `${platform}: callback sem ?code= e sem erro reconhecido. Parâmetros recebidos: ${safeQuery(url)}`,
      { status: 400 }
    );
  }

  // Sem isto, qualquer exceção aqui vira a página "Error 1101 — Worker threw exception" da
  // Cloudflare, que não diz nada e ainda por cima aparece DEPOIS do consentimento, quando a pessoa
  // já autorizou.
  let res: Response;
  try {
    res = await CALLBACKS[platform](code, request, url, env);
  } catch (err) {
    console.error(`oauth callback ${platform} falhou:`, err instanceof Error ? err.message : String(err));
    return falhaRedirect(url, platform, 'falhou');
  }
  if (res.status < 400) return res;

  // DEPOIS DE AUTORIZAR, NADA TERMINA NUMA PÁGINA EM BRANCO. O texto do erro (resposta crua da
  // plataforma, mensagem do banco) vai pro log; quem estava conectando volta pro app, que explica em
  // português e oferece tentar de novo. Já aconteceu de "UNIQUE constraint failed: accounts…" ser a
  // última coisa que a pessoa via, sem botão nenhum.
  console.error(`oauth callback ${platform} recusado (${res.status}):`, await res.text());
  return falhaRedirect(url, platform, res.headers.get(MOTIVO_HEADER) ?? (res.status >= 500 ? 'rede' : 'sessao'));
}

const CALLBACKS: Record<
  OAuthCallbackPlatform,
  (code: string, request: Request, url: URL, env: Env) => Promise<Response>
> = {
  linkedin: handleLinkedinCallback,
  meta: handleMetaCallback,
  pinterest: handlePinterestCallback,
  tiktok: handleTiktokCallback,
  youtube: handleYoutubeCallback,
};

// Como um handler de callback diz QUAL recusa foi, quando o status não basta. Só circula aqui dentro:
// a resposta que o carrega é trocada pelo redirect antes de sair do Worker.
const MOTIVO_HEADER = 'X-Motivo-Conexao';

/**
 * Volta pro app com o motivo, no mesmo esquema do `reason=limite_contas`: a frase mora no cliente
 * (`ConexaoFalhouDialog.tsx`) porque um redirect não tem corpo onde carregá-la.
 *
 * - `rede`: a plataforma recusou a troca do código ou a leitura da conta.
 * - `sessao`: o `state` não confere (cookie vencido, outra aba, fluxo antigo).
 * - `sem_pagina`: autorizou, mas não liberou Página nenhuma na tela do Facebook.
 * - `google_revogar`: o Google só manda o refresh_token na primeira autorização.
 * - `falhou`: erro nosso.
 */
function falhaRedirect(url: URL, platform: string, motivo: string): Response {
  const query = new URLSearchParams({ connect_error: platform, reason: motivo });
  return new Response(null, {
    status: 302,
    headers: { Location: `${url.origin}/app?${query.toString()}`, 'Set-Cookie': clearStateCookie() },
  });
}

// Valida o `state`. Fluxo pelo navegador (endpoint /api/connect) manda `{ n: nonce }` e um cookie
// oauth_state igual — comparamos os dois (CSRF). Fluxo antigo do CLI manda `{ displayName }` sem
// cookie — aceito e usado como nome de fallback. Retorna o nome de fallback, ou uma Response de erro.
function checkState(request: Request, url: URL): { owner: string } | Response {
  const parsed = decodeState(url.searchParams.get('state'));
  if (parsed.n) {
    const cookie = getCookie(request, OAUTH_STATE_COOKIE);
    if (!cookie || cookie !== parsed.n) return new Response('state inválido (csrf)', { status: 400 });
    // `o` é o dono que iniciou a conexão (gravado por /api/connect). O callback vem da plataforma,
    // sem sessão nossa — é o state que diz de quem é a conta que está sendo conectada.
    //
    // SEM DONO A CONEXÃO É RECUSADA, e isso não é rigor à toa: a conta seria gravada com token
    // válido e ninguém conseguiria vê-la nunca, porque toda consulta filtra por owner_id. O poller
    // continuaria publicando por um dono fantasma. Falhar aqui, com a plataforma ainda na tela, é
    // muito melhor que criar esse buraco em silêncio.
    if (!parsed.o) {
      return new Response(
        'conexão sem dono: recomece pelo botão Conectar dentro do app, com a sessão aberta.',
        { status: 400 }
      );
    }
    return { owner: parsed.o };
  }
  // Fluxo antigo dos CLIs (`npm run <rede>-auth-url`): mandava só `{ displayName }`, de quando havia
  // um operador só e todo dado nascia com owner_id='owner'. Com login de verdade não há como saber
  // de quem seria a conta, então ele sai de cena em vez de virar o buraco descrito acima.
  return new Response(
    'este fluxo de linha de comando não vale mais: conecte pelo botão Conectar em Conexões, dentro do app.',
    { status: 400 }
  );
}

// Sucesso: volta pro SPA (`/?connected=<plataforma>`), que abre o modal de "conta conectada".
// Limpa o cookie de state de quebra.
// Volta pra /app, não pra raiz. A raiz é a LANDING pública (ver o handler de fetch): mandar o
// retorno do OAuth pra lá deixava a pessoa numa URL que, no primeiro F5, servia a página de vendas
// em vez do painel — o app seguia funcionando até alguém recarregar, e aí "sumia".
//
// `extra` carrega o que o app precisa saber além de "deu certo" — hoje só o `instagram=<motivo>` da
// Meta. A frase fica no cliente (é um redirect 302, não há corpo onde levar texto), o motivo viaja
// na query, mesmo esquema do `reason=limite_contas`.
function connectedRedirect(url: URL, platform: string, extra: Record<string, string> = {}): Response {
  const query = new URLSearchParams({ connected: platform, ...extra });
  return new Response(null, {
    status: 302,
    headers: { Location: `${url.origin}/app?${query.toString()}`, 'Set-Cookie': clearStateCookie() },
  });
}

// O nome é puxado do próprio LinkedIn (userinfo.name); o `state` só carrega o nonce de CSRF (fluxo
// pelo app) ou um displayName de fallback (fluxo antigo do CLI).
async function handleLinkedinCallback(code: string, request: Request, url: URL, env: Env): Promise<Response> {
  const checked = checkState(request, url);
  if (checked instanceof Response) return checked;

  // Must match the redirect_uri used to request `code` exactly (LinkedIn requires an exact match).
  const redirectUri = `${url.origin}${url.pathname}`;

  const tokenRes = await fetchWithRetry('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: env.LINKEDIN_CLIENT_ID,
      client_secret: env.LINKEDIN_CLIENT_SECRET,
      redirect_uri: redirectUri,
    }),
  });
  if (!tokenRes.ok) {
    return new Response(`linkedin token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`, { status: 502 });
  }
  const tokenJson = (await tokenRes.json()) as { access_token: string; expires_in: number; scope?: string };

  const userinfoRes = await fetchWithRetry('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  if (!userinfoRes.ok) return new Response(`linkedin userinfo failed: ${userinfoRes.status}`, { status: 502 });
  const userinfo = (await userinfoRes.json()) as { sub: string; name?: string };
  const memberUrn = `urn:li:person:${userinfo.sub}`;
  const displayName = userinfo.name || 'LinkedIn';

  const { ciphertext, iv } = await encryptJSON(
    { access_token: tokenJson.access_token, member_urn: memberUrn },
    env.TOKEN_ENCRYPTION_KEY
  );
  const expiresAt = new Date(Date.now() + tokenJson.expires_in * 1000).toISOString();
  await upsertAccount(env, 'linkedin', displayName, memberUrn, ciphertext, iv, nowIso(), {}, expiresAt, checked.owner, tokenJson.scope ?? null);

  return connectedRedirect(url, 'linkedin');
}

const GRAPH_VERSION = 'v21.0';

// Conecta TODAS as Pages que o usuário autorizou no consentimento (ele escolhe quais lá) — assim
// dá pra ter, por ex., dois Instagrams. Cada Page vira uma linha 'facebook' e, se tiver Instagram
// Business vinculado, uma linha 'instagram', ambas com o token da própria Page. Nomes puxados da
// API (page.name para o Facebook, username para o Instagram).
async function handleMetaCallback(code: string, request: Request, url: URL, env: Env): Promise<Response> {
  const checked = checkState(request, url);
  if (checked instanceof Response) return checked;

  const redirectUri = `${url.origin}${url.pathname}`;

  const shortLivedRes = await fetchWithRetry(
    `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?` +
      new URLSearchParams({
        client_id: env.META_APP_ID,
        client_secret: env.META_APP_SECRET,
        redirect_uri: redirectUri,
        code,
      })
  );
  if (!shortLivedRes.ok) {
    return new Response(`meta token exchange failed: ${shortLivedRes.status} ${await shortLivedRes.text()}`, { status: 502 });
  }
  const shortLived = (await shortLivedRes.json()) as { access_token: string };

  const longLivedRes = await fetchWithRetry(
    `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?` +
      new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: env.META_APP_ID,
        client_secret: env.META_APP_SECRET,
        fb_exchange_token: shortLived.access_token,
      })
  );
  if (!longLivedRes.ok) {
    return new Response(`meta long-lived exchange failed: ${longLivedRes.status} ${await longLivedRes.text()}`, { status: 502 });
  }
  const longLived = (await longLivedRes.json()) as { access_token: string };

  const pagesRes = await fetchWithRetry(
    `https://graph.facebook.com/${GRAPH_VERSION}/me/accounts?access_token=${encodeURIComponent(longLived.access_token)}`
  );
  if (!pagesRes.ok) return new Response(`meta /me/accounts failed: ${pagesRes.status} ${await pagesRes.text()}`, { status: 502 });
  const pagesJson = (await pagesRes.json()) as { data: Array<{ id: string; name: string; access_token: string }> };
  if (pagesJson.data.length === 0) {
    // A mensagem antiga ("confirme que você é admin de uma Page") mandava a pessoa conferir algo
    // que ela JÁ tinha — uma testadora administrava duas Páginas e recebeu isso. Lista vazia aqui
    // quase nunca significa "não tem Página": significa que nenhuma foi CONCEDIDA. O consentimento
    // do Facebook tem um passo de seleção de Páginas, com caixas desmarcadas, que não parece
    // obrigatório e é fácil de atravessar sem marcar nada.
    //
    // O escopo concedido entra na mensagem porque distingue os dois casos: se pages_show_list nem
    // está lá, o problema é a permissão, não a seleção.
    const escopos = await fetchMetaGrantedScope(longLived.access_token, env);
    return new Response(
      'O Facebook não liberou nenhuma Página para o ATENTA!. Refaça a conexão e, na tela do ' +
        'Facebook, MARQUE as Páginas que você quer usar — elas vêm desmarcadas por padrão. ' +
        `(permissões concedidas: ${escopos ?? 'não foi possível ler'})`,
      { status: 400, headers: { [MOTIVO_HEADER]: 'sem_pagina' } }
    );
  }

  const ts = nowIso();

  // O Meta é o único que NÃO devolve a lista de escopos junto com o token — só o /debug_token
  // conta. Vale a chamada extra: sem ela, uma permissão que o Meta descartou em silêncio (por não
  // estar em nenhum caso de uso do app) fica invisível até alguém investigar por que a métrica
  // não vem. Foi exatamente o que aconteceu com instagram_manage_insights.
  const metaScope = await fetchMetaGrantedScope(longLived.access_token, env);

  let instagramsConectados = 0;
  let buscaDoInstagramFalhou = false;
  const vieramAgora = new Set<string>();
  for (const page of pagesJson.data) {
    const { ciphertext, iv } = await encryptJSON({ access_token: page.access_token }, env.TOKEN_ENCRYPTION_KEY);
    await upsertAccount(env, 'facebook', page.name, page.id, ciphertext, iv, ts, {}, null, checked.owner, metaScope);
    vieramAgora.add(page.id);

    const igRes = await fetchWithRetry(
      `https://graph.facebook.com/${GRAPH_VERSION}/${page.id}?fields=instagram_business_account{username}&access_token=${encodeURIComponent(page.access_token)}`
    );
    if (!igRes.ok) {
      // Antes isto virava `{}` calado, indistinguível de "a Página não tem Instagram". Fica no log
      // (o corpo da Meta diz QUAL permissão faltou) e vira motivo no retorno.
      buscaDoInstagramFalhou = true;
      console.error(`[oauth/meta] Instagram da Página ${page.id} não veio: ${igRes.status} ${await igRes.text()}`);
      continue;
    }
    const igJson = (await igRes.json()) as { instagram_business_account?: { id: string; username?: string } };
    const ig = igJson.instagram_business_account;
    if (ig?.id) {
      await upsertAccount(env, 'instagram', ig.username || page.name, ig.id, ciphertext, iv, ts, {}, null, checked.owner, metaScope);
      vieramAgora.add(ig.id);
      instagramsConectados++;
    }
  }

  // Quem já estava aqui e NÃO veio desta vez pode ter acabado de perder o acesso: a seleção de
  // Páginas do Facebook substitui a anterior em vez de somar. Avisar agora, com a pessoa ainda no
  // fluxo, é a diferença entre refazer em dez segundos e descobrir dias depois que um dos perfis
  // parou. Vem antes do aviso de Instagram ausente porque aqui algo que funcionava quebrou.
  const perdidas = await contasMetaPerdidas(checked.owner, vieramAgora, env);
  if (perdidas > 0) return connectedRedirect(url, 'meta', { perdidas: String(perdidas) });

  // A Página conecta sozinha, o Instagram não: ele só existe pra nós se for conta profissional,
  // vinculada à Página, e liberada na tela do Facebook. Faltando qualquer um dos três, o fluxo
  // terminava em "Conta conectada com sucesso!" com o Instagram ausente da tela, sem uma palavra
  // sobre o porquê — quem foi conectar o Instagram via só que "nada aparece". O motivo vai junto
  // pro app explicar o que conferir.
  if (instagramsConectados === 0) {
    return connectedRedirect(url, 'meta', { instagram: motivoSemInstagram(metaScope, buscaDoInstagramFalhou) });
  }

  return connectedRedirect(url, 'meta');
}

/**
 * Das contas da Meta que este dono já tinha e que não vieram neste consentimento, quantas perderam o
 * acesso (e foram marcadas pra reconectar).
 *
 * PERGUNTA uma por uma em vez de presumir: quem conecta as Páginas por dois perfis de Facebook
 * diferentes nunca as vê juntas no `/me/accounts`, e as duas seguem valendo.
 */
async function contasMetaPerdidas(owner: string, vieramAgora: Set<string>, env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `select * from accounts where owner_id = ? and platform in ('facebook', 'instagram') and status = 'active'`
  )
    .bind(owner)
    .all<any>();
  const ausentes = (results ?? []).map(rowToAccount).filter((a) => !vieramAgora.has(a.external_account_id ?? ''));
  const perdeu = await Promise.all(ausentes.map((a) => desligarSePerdeuAcesso(a, env)));
  return perdeu.filter(Boolean).length;
}

/**
 * Por que nenhuma conta do Instagram veio no consentimento da Meta.
 *
 * - `sem_permissao`: o `instagram_basic` não está entre os escopos concedidos — a pessoa desligou o
 *   Instagram em "Editar acesso" na tela do Facebook. Só afirma isso com o escopo EM MÃOS: escopo
 *   ilegível (null) não prova ausência nenhuma.
 * - `erro`: a Meta recusou a busca do Instagram de alguma Página (detalhe no log).
 * - `sem_vinculo`: a busca respondeu, e nenhuma Página tem Instagram profissional ligado a ela
 *   (ou ele não foi marcado na tela de consentimento — do nosso lado os dois são indistinguíveis).
 */
function motivoSemInstagram(scope: string | null, buscaFalhou: boolean): 'sem_permissao' | 'erro' | 'sem_vinculo' {
  if (scope !== null && !scope.split(',').includes('instagram_basic')) return 'sem_permissao';
  if (buscaFalhou) return 'erro';
  return 'sem_vinculo';
}

// Chaveia por (dono, platform, external_account_id) — várias contas por rede convivem, mas reconectar a
// MESMA conta (mesmo external id) atualiza a linha em vez de duplicar. `access_token_expires_at`
// entra aqui em vez de um UPDATE separado por plataforma (que não servia mais no mundo multi-conta).
/**
 * Escopos que este token do Meta carrega, via /debug_token. Devolve null se não der pra saber —
 * null significa "não registrado", que a UI trata como benefício da dúvida (ver lib/scopes.ts).
 */
async function fetchMetaGrantedScope(token: string, env: Env): Promise<string | null> {
  try {
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const res = await fetchWithRetry(
      `https://graph.facebook.com/${GRAPH_VERSION}/debug_token` +
        `?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appToken)}`
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { scopes?: string[] } };
    const scopes = json.data?.scopes;
    return scopes?.length ? scopes.join(',') : null;
  } catch {
    return null;
  }
}

async function upsertAccount(
  env: Env,
  platform: Platform,
  displayName: string,
  externalAccountId: string,
  ciphertext: string,
  iv: string,
  ts: string,
  extra: Record<string, unknown> = {},
  expiresAt: string | null = null,
  owner: string,
  // O escopo REALMENTE concedido (não o pedido). Ver src/lib/scopes.ts: é o que permite o painel
  // avisar "esta conta não traz métrica" em vez de a coleta falhar em silêncio.
  grantedScope: string | null = null
): Promise<void> {
  // O `and owner_id = ?` mantém contas de donos diferentes separadas mesmo quando é a MESMA conta
  // da rede (duas pessoas podem conectar o mesmo Instagram nas suas próprias áreas).
  const existing =
    (await env.DB.prepare(`select id from accounts where platform = ? and external_account_id = ? and owner_id = ?`)
      .bind(platform, externalAccountId, owner)
      .first<{ id: string }>()) ??
    // Linha antiga criada por CLI, que gravava a conta sem o external id (o YouTube via
    // `npm run youtube-auth` é assim). É a MESMA conta — adota a linha e preenche o id, em vez de
    // tentar inserir uma segunda, que esbarraria no `unique(platform)` de 0001 e derrubava o
    // callback com exceção não tratada (Cloudflare 1101) no meio do fluxo de consentimento.
    (await env.DB.prepare(`select id from accounts where platform = ? and external_account_id is null and owner_id = ?`)
      .bind(platform, owner)
      .first<{ id: string }>());
  const extraJson = JSON.stringify(extra);
  if (existing) {
    await env.DB.prepare(
      // Dois cuidados aqui, pelo MESMO motivo: reconectar não pode apagar o que já se sabia.
      //
      // `coalesce` no scope: reconexão que não conseguiu descobrir o escopo (grantedScope null) não
      // deve zerar o da conexão anterior.
      //
      // `json_patch` no extra (em vez de sobrescrever): o extra acumula coisas descobertas em
      // chamadas SEPARADAS e falíveis — `default_board_id` do Pinterest, `avatar_url` do TikTok. Com
      // `extra = ?`, uma reconexão em que a busca de boards falhasse gravaria `{}` e apagaria o
      // board padrão, sem erro nenhum. json_patch mescla: chave nova entra, chave existente é
      // preservada quando não vem no payload, e `{}` não mexe em nada.
      `update accounts set display_name = ?, token_ciphertext = ?, token_iv = ?, extra = json_patch(extra, ?), access_token_expires_at = ?, scope = coalesce(?, scope), status = 'active', updated_at = ? where id = ?`
    )
      .bind(displayName, ciphertext, iv, extraJson, expiresAt, grantedScope, ts, existing.id)
      .run();
  } else {
    await env.DB.prepare(
      `insert into accounts (id, platform, display_name, external_account_id, status, token_ciphertext, token_iv, extra, access_token_expires_at, owner_id, scope) values (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`
    )
      .bind(crypto.randomUUID(), platform, displayName, externalAccountId, ciphertext, iv, extraJson, expiresAt, owner, grantedScope)
      .run();
  }
}

// Nome + external id puxados de /v5/user_account (username). Auto-seleciona o primeiro board em
// extra.default_board_id (um post ainda pode sobrescrever com options.board_id).
async function handlePinterestCallback(code: string, request: Request, url: URL, env: Env): Promise<Response> {
  const checked = checkState(request, url);
  if (checked instanceof Response) return checked;

  const redirectUri = `${url.origin}${url.pathname}`;
  const basicAuth = `Basic ${Buffer.from(`${env.PINTEREST_CLIENT_ID}:${env.PINTEREST_CLIENT_SECRET}`).toString('base64')}`;

  const tokenRes = await fetchWithRetry('https://api.pinterest.com/v5/oauth/token', {
    method: 'POST',
    headers: { Authorization: basicAuth, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
  });
  if (!tokenRes.ok) return new Response(`pinterest token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`, { status: 502 });
  const tokenJson = (await tokenRes.json()) as { access_token: string; refresh_token: string; expires_in: number; scope?: string };

  const userRes = await fetchWithRetry('https://api.pinterest.com/v5/user_account', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const userJson = userRes.ok ? ((await userRes.json()) as { username?: string }) : {};
  const username = userJson.username || 'Pinterest';

  const boardsRes = await fetchWithRetry('https://api.pinterest.com/v5/boards', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const boardsJson = boardsRes.ok ? ((await boardsRes.json()) as { items: Array<{ id: string; name: string }> }) : { items: [] };
  const defaultBoard = boardsJson.items[0];

  const { ciphertext, iv } = await encryptJSON(
    { access_token: tokenJson.access_token, refresh_token: tokenJson.refresh_token },
    env.TOKEN_ENCRYPTION_KEY
  );
  const expiresAt = new Date(Date.now() + tokenJson.expires_in * 1000).toISOString();

  await upsertAccount(
    env,
    'pinterest',
    username,
    username, // external id = username (único no Pinterest)
    ciphertext,
    iv,
    nowIso(),
    defaultBoard ? { default_board_id: defaultBoard.id } : {},
    expiresAt,
    checked.owner
  );

  return connectedRedirect(url, 'pinterest');
}

// Nome puxado de /v2/user/info/ (display_name); external id = open_id do token.
async function handleTiktokCallback(code: string, request: Request, url: URL, env: Env): Promise<Response> {
  const checked = checkState(request, url);
  if (checked instanceof Response) return checked;

  const redirectUri = `${url.origin}${url.pathname}`;

  const tokenRes = await fetchWithRetry('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY,
      client_secret: env.TIKTOK_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  if (!tokenRes.ok) return new Response(`tiktok token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`, { status: 502 });
  const tokenJson = (await tokenRes.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    open_id: string;
    scope?: string;
  };

  // `avatar_url` vem junto no MESMO escopo `user.info.basic` que já pedíamos — não custa permissão
  // nova. Capturamos aqui, na conexão, porque um campo novo depois obrigaria a reconectar a conta
  // só pra buscá-lo. Guardado em `extra`, ainda sem tela que o exiba (ver Pendências no README).
  const infoRes = await fetchWithRetry(
    'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url',
    { headers: { Authorization: `Bearer ${tokenJson.access_token}` } }
  );
  const infoJson = infoRes.ok
    ? ((await infoRes.json()) as { data?: { user?: { display_name?: string; avatar_url?: string } } })
    : {};
  const displayName = infoJson.data?.user?.display_name || 'TikTok';
  const avatarUrl = infoJson.data?.user?.avatar_url;

  const { ciphertext, iv } = await encryptJSON(
    { access_token: tokenJson.access_token, refresh_token: tokenJson.refresh_token },
    env.TOKEN_ENCRYPTION_KEY
  );
  const expiresAt = new Date(Date.now() + tokenJson.expires_in * 1000).toISOString();
  await upsertAccount(
    env,
    'tiktok',
    displayName,
    tokenJson.open_id,
    ciphertext,
    iv,
    nowIso(),
    avatarUrl ? { avatar_url: avatarUrl } : {},
    expiresAt,
    checked.owner,
    tokenJson.scope ?? null
  );

  return connectedRedirect(url, 'tiktok');
}

// YouTube pelo navegador. O CLI (cli/youtube-auth.ts) usa credencial "Desktop app" com redirect
// loopback, que só funciona na máquina do dono; aqui o app é do tipo "Web application" e o redirect
// aponta pro próprio Worker, igual às outras redes. Grava o mesmo formato de token que o adapter
// espera ({access_token, refresh_token}) e puxa o nome do canal da API.
async function handleYoutubeCallback(code: string, request: Request, url: URL, env: Env): Promise<Response> {
  const checked = checkState(request, url);
  if (checked instanceof Response) return checked;

  const redirectUri = `${url.origin}${url.pathname}`;

  const tokenRes = await fetchWithRetry('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  if (!tokenRes.ok) {
    return new Response(`youtube token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`, { status: 502 });
  }
  const tokenJson = (await tokenRes.json()) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };

  // Sem refresh_token o poller não consegue renovar e a conta morre em 1h. Acontece quando essa
  // conta Google já autorizou o app antes — o jeito é revogar e reconectar.
  if (!tokenJson.refresh_token) {
    return new Response(
      'O Google não devolveu refresh_token. Revogue o acesso em https://myaccount.google.com/permissions e conecte de novo.',
      { status: 400, headers: { [MOTIVO_HEADER]: 'google_revogar' } }
    );
  }

  // Nome e id do canal (o escopo youtube.readonly cobre esta chamada).
  const chRes = await fetchWithRetry('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const chJson = chRes.ok
    ? ((await chRes.json()) as { items?: Array<{ id: string; snippet?: { title?: string } }> })
    : {};
  const channel = chJson.items?.[0];
  const displayName = channel?.snippet?.title || 'YouTube';

  const { ciphertext, iv } = await encryptJSON(
    { access_token: tokenJson.access_token, refresh_token: tokenJson.refresh_token },
    env.TOKEN_ENCRYPTION_KEY
  );
  const expiresAt = new Date(Date.now() + tokenJson.expires_in * 1000).toISOString();
  await upsertAccount(env, 'youtube', displayName, channel?.id ?? '', ciphertext, iv, nowIso(), {}, expiresAt, checked.owner, tokenJson.scope ?? null);

  return connectedRedirect(url, 'youtube');
}
