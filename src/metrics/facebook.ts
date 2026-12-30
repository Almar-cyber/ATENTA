import type { Account, PostTarget } from '../lib/types.js';
import type { Env } from '../lib/env.js';
import { getAccountTokens } from '../lib/tokens.js';
import { fetchWithRetry } from '../lib/http.js';
import { apiError, safeParseJson } from '../lib/errors.js';
import type { AccountMetricsSnapshot, MetricsFetcher, PostMetricsSnapshot } from './index.js';

const GRAPH_VERSION = 'v21.0';

interface MetaTokens {
  access_token: string;
}

interface PostFields {
  likes?: { summary?: { total_count?: number } };
  comments?: { summary?: { total_count?: number } };
  shares?: { count?: number };
}

interface InsightsResponse {
  data?: Array<{ name: string; values?: Array<{ value?: number }> }>;
}

// Facebook: engajamento (likes/comments/shares) sai dos CAMPOS do próprio post, sem escopo de
// insights. As chamadas a /insights (alcance, impressões, demografia) continuam no código, cada uma
// no seu try/catch, mas hoje não trazem nada: `read_insights` saiu do pedido de escopo em
// 2026-08-05 porque nunca devolveu dado e a Meta passou a recusá-lo (ver oauth-urls.ts). Elas ficam
// como caminho pronto caso a permissão volte a valer a pena; a coleta não depende delas.
export const facebookMetrics: MetricsFetcher = {
  async fetchPostMetrics(target: PostTarget, account: Account, env: Env): Promise<PostMetricsSnapshot | null> {
    // Os três `return null` desta função eram todos mudos, e por isso a coleta do Facebook ficou
    // falhando sem deixar rastro. Cada um agora diz QUAL foi o motivo: sem isso, "nenhuma métrica"
    // é indistinguível de "post sem engajamento" (o mesmo incidente descrito em lib/scopes.ts).
    if (!target.external_post_id) {
      console.error(`[metrics] facebook target ${target.id}: sem external_post_id`);
      return null;
    }
    const tokens = await getAccountTokens<MetaTokens>(env.DB, account.id, env.TOKEN_ENCRYPTION_KEY);
    if (!tokens?.access_token) {
      console.error(`[metrics] facebook conta ${account.id} (${account.display_name}): sem access_token`);
      return null;
    }
    const token = encodeURIComponent(tokens.access_token);
    const id = target.external_post_id;

    // `shares` só existe em POST de Página. Quando publicamos uma foto, a Meta devolve o id da FOTO
    // (o `post_id` nem sempre vem), e foto não tem esse campo — a Graph API então recusa a chamada
    // INTEIRA com "(#100) Tried accessing nonexisting field (shares)", levando junto curtidas e
    // comentários, que funcionariam. Por isso a segunda tentativa sem `shares`: melhor perder um
    // número que perder os três.
    const base = `https://graph.facebook.com/${GRAPH_VERSION}/${id}`;
    const comShares = 'likes.summary(true),comments.summary(true),shares';
    const semShares = 'likes.summary(true),comments.summary(true)';

    let fieldsRes = await fetchWithRetry(`${base}?fields=${comShares}&access_token=${token}`, { method: 'GET' });
    let fieldsBody = await fieldsRes.text();
    if (!fieldsRes.ok && fieldsBody.includes('nonexisting field')) {
      fieldsRes = await fetchWithRetry(`${base}?fields=${semShares}&access_token=${token}`, { method: 'GET' });
      fieldsBody = await fieldsRes.text();
    }
    if (!fieldsRes.ok) {
      // Antes isto era um `return null` mudo, e foi exatamente o que escondeu o defeito do id: a
      // coleta falhava a cada varredura, `next_metrics_at` avançava como se tivesse dado certo, e a
      // tela ficava vazia sem nenhum erro em lugar nenhum. Mesmo motivo do incidente registrado em
      // lib/scopes.ts — "vazio" e "quebrado" precisam ser distinguíveis.
      console.error(`[metrics] facebook post ${id}: ${fieldsRes.status} ${fieldsBody}`);
      return null;
    }
    const fields = safeParseJson(fieldsBody) as PostFields | undefined;
    if (!fields) {
      console.error(`[metrics] facebook post ${id}: resposta 200 mas não é JSON: ${fieldsBody.slice(0, 300)}`);
      return null;
    }

    const snapshot: PostMetricsSnapshot = {
      likes: fields.likes?.summary?.total_count,
      comments: fields.comments?.summary?.total_count,
      shares: fields.shares?.count,
      raw: { fields },
    };

    // Insights são opcionais: falha de escopo não invalida o snapshot de engajamento acima.
    try {
      const insRes = await fetchWithRetry(
        `https://graph.facebook.com/${GRAPH_VERSION}/${id}/insights?metric=post_impressions,post_impressions_unique&access_token=${token}`,
        { method: 'GET' }
      );
      if (insRes.ok) {
        const ins = safeParseJson(await insRes.text()) as InsightsResponse | undefined;
        const pick = (n: string) => ins?.data?.find((d) => d.name === n)?.values?.[0]?.value;
        snapshot.impressions = typeof pick('post_impressions') === 'number' ? (pick('post_impressions') as number) : undefined;
        snapshot.reach = typeof pick('post_impressions_unique') === 'number' ? (pick('post_impressions_unique') as number) : undefined;
        (snapshot.raw as { insights?: unknown }).insights = ins?.data;
      }
    } catch {
      // segue só com os campos do post
    }

    return snapshot;
  },

  /**
   * Métricas da PÁGINA. Não existia — o Facebook era a única rede conectada sem coletor de conta,
   * então nunca houve uma linha de account_metrics dele. Fãs, alcance, visitas e de onde vem o
   * público.
   *
   * Cada bloco é tolerante por conta própria: a contagem de fãs é o dado que não pode faltar, e uma
   * falha nos insights (escopo ainda não concedido, Página nova demais) não pode levá-la junto.
   */
  async fetchAccountMetrics(account: Account, env: Env): Promise<AccountMetricsSnapshot | null> {
    if (!account.external_account_id) return null;
    const tokens = await getAccountTokens<MetaTokens>(env.DB, account.id, env.TOKEN_ENCRYPTION_KEY);
    if (!tokens?.access_token) return null;
    const token = encodeURIComponent(tokens.access_token);
    const base = `https://graph.facebook.com/${GRAPH_VERSION}/${account.external_account_id}`;

    const fansRes = await fetchWithRetry(`${base}?fields=fan_count,followers_count&access_token=${token}`);
    // Lança pelo mesmo motivo do Instagram: recusa muda deixava a Página "Conectada" sem ler nada.
    if (!fansRes.ok) throw await apiError('facebook: leitura da Página', fansRes);
    const fans = safeParseJson(await fansRes.text()) as
      | { fan_count?: number; followers_count?: number }
      | undefined;
    if (!fans) return null;

    const snapshot: AccountMetricsSnapshot = {
      // followers_count é o número que a Página mostra hoje; fan_count é o "curtidas", herdado.
      followers: fans.followers_count ?? fans.fan_count,
      raw: fans,
    };

    const ler = (data: InsightsResponse['data'], nome: string) => {
      const v = data?.find((d) => d.name === nome)?.values?.[0]?.value;
      return typeof v === 'number' ? v : undefined;
    };

    try {
      const res = await fetchWithRetry(
        `${base}/insights?metric=page_impressions_unique,page_views_total&period=day&access_token=${token}`
      );
      if (res.ok) {
        const ins = safeParseJson(await res.text()) as InsightsResponse | undefined;
        snapshot.reach = ler(ins?.data, 'page_impressions_unique');
        snapshot.profile_views = ler(ins?.data, 'page_views_total');
      }
    } catch {
      /* segue só com a contagem de fãs */
    }

    try {
      const res = await fetchWithRetry(
        `${base}/insights?metric=page_fans_country,page_fans_city&period=lifetime&access_token=${token}`
      );
      if (res.ok) {
        const ins = safeParseJson(await res.text()) as { data?: unknown[] } | undefined;
        if (ins?.data?.length) snapshot.demographics = ins as Record<string, unknown>;
      }
    } catch {
      /* demografia é opcional: Página pequena não recebe */
    }

    return snapshot;
  },
};
