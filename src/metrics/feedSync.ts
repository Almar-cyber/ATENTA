// Varredura automática do feed do Instagram: o que foi postado DIRETO NO APP entra na medição
// sozinho.
//
// O DEFEITO QUE ISTO FECHA. A coleta de métricas só mede o que existe em `post_targets` — o que
// saiu pelo ATENTA, ou o que o botão "Importar histórico" trouxe. Post feito no app do Instagram
// não existia pra ela até alguém apertar o botão de novo. Pra quem alterna entre agendar aqui e
// postar no celular, o Insights parava no dia da última importação e parecia quebrado.
//
// O CUSTO. Uma chamada por conta por intervalo: a primeira página de `/media`, o mesmo endpoint e
// o mesmo `instagram_basic` que o feed do Planejar já usa. Nenhuma permissão nova. Os insights do
// post NÃO são lidos aqui — o post entra com `next_metrics_at` nulo, que é "devido agora" pra
// `stepCollectMetrics`, e a partir daí segue a mesma cadência de qualquer post publicado daqui.
//
// O RELÓGIO mora em `accounts.extra.feed_sync_at`, e não numa coluna: uma coluna nova exigiria
// migração aplicada antes do deploy, e esquecê-la derrubaria a etapa inteira. Reconectar a conta
// regrava o `extra` e apaga a marca — o efeito é só sincronizar mais cedo.
import { rowToAccount } from '../lib/db.js';
import { getAccountTokens } from '../lib/tokens.js';
import { fetchWithRetry } from '../lib/http.js';
import { desligarSePerdeuAcesso } from '../lib/metaAcesso.js';
import { gravar, mapearFormatoIg } from './backfill.js';
import type { PostExterno, ResultadoImportacao } from './backfill.js';
import type { Env } from '../lib/env.js';
import type { Account } from '../lib/types.js';

const GRAPH = 'https://graph.facebook.com/v21.0';

/** De quanto em quanto tempo cada conta é olhada. Mesmo grão do primeiro degrau da cadência de
 *  métrica (1h): sincronizar mais devagar que isso perderia justamente as primeiras leituras. */
export const FEED_SYNC_INTERVAL_MS = 60 * 60_000;

/** Contas por tique. Um: o tique do cron já gasta chamadas externas publicando e medindo, e no
 *  plano gratuito do Workers elas têm teto por execução. Com o cron de minuto em minuto, isso
 *  ainda cobre 60 contas por hora. */
const CONTAS_POR_TIQUE = 1;

/**
 * Post mais novo que isto fica pra próxima volta. É a guarda contra a CORRIDA com a publicação: entre
 * o Instagram responder o `media_publish` e o poller gravar o `external_post_id`, o post já está no
 * feed e ainda não é "nosso" no banco — importá-lo nesse intervalo criaria um segundo registro do
 * mesmo post, e o Insights contaria em dobro. Quinze minutos sobram; a próxima volta pega o resto.
 */
const RECENTE_DEMAIS_MS = 15 * 60_000;

export async function sincronizarFeeds(env: Env, agora: Date = new Date()): Promise<void> {
  const corte = new Date(agora.getTime() - FEED_SYNC_INTERVAL_MS).toISOString();
  const { results } = await env.DB.prepare(
    // Só conta com dono de verdade: a linha legada com owner_id 'owner' (anterior ao login) é
    // invisível pra todo mundo, e importar pra ela seria trabalho que ninguém vê.
    `select a.*, a.owner_id as dono from accounts a
      where a.platform = 'instagram' and a.status = 'active' and a.external_account_id is not null
        and exists (select 1 from "user" u where u.id = a.owner_id)
        and coalesce(json_extract(a.extra, '$.feed_sync_at'), '') < ?
      order by coalesce(json_extract(a.extra, '$.feed_sync_at'), '') asc
      limit ?`
  )
    .bind(corte, CONTAS_POR_TIQUE)
    .all<any>();

  for (const row of results ?? []) {
    // Marca ANTES de buscar. Se a busca falhar (token revogado, Meta fora do ar), a conta espera o
    // intervalo inteiro em vez de ser martelada a cada minuto.
    await env.DB.prepare(
      `update accounts set extra = json_set(coalesce(nullif(extra, ''), '{}'), '$.feed_sync_at', ?) where id = ?`
    )
      .bind(agora.toISOString(), row.id)
      .run();
    try {
      const r = await sincronizarConta(rowToAccount(row), row.dono as string, env, agora);
      if (r.importados) console.log(`[feed-sync] ${row.id}: ${r.importados} post(s) novo(s) do app`);
    } catch (err) {
      console.error(`[feed-sync] ${row.id} falhou:`, err);
      // De hora em hora, então percebe a perda de acesso bem antes da leitura diária da conta.
      await desligarSePerdeuAcesso(rowToAccount(row), env);
    }
  }
}

/** A primeira página do feed, com o que ainda não está no banco registrado como publicado. */
export async function sincronizarConta(
  account: Account,
  owner: string,
  env: Env,
  agora: Date = new Date()
): Promise<ResultadoImportacao> {
  const tokens = await getAccountTokens<{ access_token: string }>(env.DB, account.id, env.TOKEN_ENCRYPTION_KEY);
  if (!tokens?.access_token || !account.external_account_id) throw new Error('conta do Instagram sem token');

  const res = await fetchWithRetry(
    `${GRAPH}/${account.external_account_id}/media` +
      `?fields=id,timestamp,caption,permalink,media_type,media_product_type&limit=25` +
      `&access_token=${encodeURIComponent(tokens.access_token)}`
  );
  if (!res.ok) throw new Error(`instagram feed: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as {
    data?: Array<{
      id: string;
      timestamp?: string;
      caption?: string;
      permalink?: string;
      media_type?: string;
      media_product_type?: string;
    }>;
  };

  // O que a pessoa excluiu do ATENTA continua no perfil, e por isso continua vindo aqui. Quem quiser de
  // volta usa "Importar histórico", que não olha esta lista.
  const ignorar = new Set(Array.isArray(account.extra.feed_ignorar) ? (account.extra.feed_ignorar as string[]) : []);

  const limite = agora.getTime() - RECENTE_DEMAIS_MS;
  const candidatos = (json.data ?? []).filter(
    (m) =>
      !ignorar.has(m.id) &&
      // Sem data não dá pra medir (a cadência é pela idade do post) nem aplicar a guarda acima.
      !!m.timestamp &&
      Date.parse(m.timestamp) <= limite &&
      // Story não vem por `/media`, mas se vier não é peça do perfil nem tem as métricas de post.
      m.media_product_type !== 'STORY'
  );

  // `gravar` já não duplica, mas consulta um por um. A maioria da página já é conhecida (só o que é
  // novo desde a última volta não é), então filtrar numa consulta só poupa ~25 leituras por conta.
  const conhecidos = new Set<string>();
  if (candidatos.length) {
    const { results } = await env.DB.prepare(
      `select external_post_id from post_targets
        where account_id = ? and external_post_id in (${candidatos.map(() => '?').join(',')})`
    )
      .bind(account.id, ...candidatos.map((m) => m.id))
      .all<{ external_post_id: string }>();
    for (const r of results ?? []) conhecidos.add(r.external_post_id);
  }

  const novos: PostExterno[] = candidatos
    .filter((m) => !conhecidos.has(m.id))
    .map((m) => ({
      external_id: m.id,
      publicado_em: new Date(m.timestamp!).toISOString(),
      legenda: m.caption ?? '',
      url: m.permalink ?? null,
      formato: formatoIg(m.media_type, m.media_product_type),
      // A coleta mede depois, pela cadência — ver o topo do arquivo.
      metricas: null,
    }));

  const r = await gravar(novos, account, owner, env);
  return { ...r, encontrados_na_rede: json.data?.length ?? 0, ja_existiam: r.ja_existiam + conhecidos.size };
}

/**
 * O formato pelo que a Meta diz da SUPERFÍCIE (`media_product_type`), e só na falta dela pelo tipo
 * de arquivo. Vídeo de feed anterior a 2022 é VIDEO e não é Reel; a regra antiga (vídeo = Reel)
 * erraria justamente nele.
 */
function formatoIg(mediaType: string | undefined, produto: string | undefined): string | null {
  if (produto === 'REELS') return 'reel';
  if (produto === 'FEED') return 'post';
  return mapearFormatoIg(mediaType);
}
