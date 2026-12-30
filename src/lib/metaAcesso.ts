// A conta da Meta ainda está ao nosso alcance?
//
// POR QUE ISSO EXISTE. No consentimento do Facebook, a seleção de Páginas não SOMA com a anterior:
// ela a SUBSTITUI. Quem conecta o perfil A e depois volta pra conectar o B, marcando só o B, tira o
// nosso acesso ao A na mesma hora, e a Meta não avisa ninguém. Em 28/12/2026 foi assim que duas
// contas com 1 minuto de diferença ficaram uma lendo e a outra muda, as duas como "Conectada" na
// tela. O token de Página também não tem prazo, então a varredura de saúde (needsRefresh) nunca olha
// pra ele: sem uma pergunta explícita, só uma publicação falhando revelaria a perda.
import type { Env } from './env.js';
import type { Account } from './types.js';
import { nowIso } from './db.js';
import { decryptJSON } from './crypto.js';
import { safeParseJson } from './errors.js';
import { fetchWithRetry } from './http.js';
import { notify } from './notify.js';

const GRAPH = 'https://graph.facebook.com/v21.0';

/**
 * Esta recusa diz "você não tem mais acesso", e não "agora não"?
 *
 * Pelo NÚMERO, nunca pelo `type`: a Meta manda limite de requisição (4, 17, 32, 613) com o mesmo
 * `OAuthException` de token morto, e desconectar por limite derruba conta viva.
 *
 * - 190 / 102: token expirado, revogado ou inválido.
 * - 10 e 200–299: permissão não concedida ou retirada.
 * - 100 com subcódigo 33: o objeto "não existe ou falta permissão". Aqui o objeto é a própria conta,
 *   que existia quando foi conectada; sobra a permissão.
 */
export function recusaDefinitivaDaMeta(status: number, corpo: string): boolean {
  if (status === 429 || status >= 500) return false;
  const { code, error_subcode } = erroDaMeta(corpo);
  if (code === undefined) return false;
  return code === 190 || code === 102 || code === 10 || (code >= 200 && code <= 299) || (code === 100 && error_subcode === 33);
}

export function erroDaMeta(corpo: string): { code?: number; error_subcode?: number } {
  const erro = (safeParseJson(corpo) as { error?: { code?: unknown; error_subcode?: unknown } } | undefined)?.error;
  return {
    code: typeof erro?.code === 'number' ? erro.code : undefined,
    error_subcode: typeof erro?.error_subcode === 'number' ? erro.error_subcode : undefined,
  };
}

/**
 * Pergunta à Meta pela conta e, se o acesso acabou, marca `needs_reauth`. Devolve `true` só quando
 * marcou.
 *
 * DUAS recusas seguidas, não uma: desconectar é caro (nada publica até a pessoa refazer o
 * consentimento) e o 100/33 tem relato de aparecer de passagem. Qualquer outra resposta (sucesso,
 * limite, 5xx, rede caída) deixa a conta como está.
 *
 * O campo pedido é o mesmo da coleta (`followers_count`), e não `id`: ele exige a permissão de
 * leitura de verdade, a mesma de que a publicação depende.
 */
export async function desligarSePerdeuAcesso(account: Account, env: Env): Promise<boolean> {
  if (account.platform !== 'facebook' && account.platform !== 'instagram') return false;
  if (!account.external_account_id || !account.token_ciphertext || !account.token_iv) return false;

  let recusa = '';
  try {
    const { access_token } = await decryptJSON<{ access_token: string }>(
      account.token_ciphertext,
      account.token_iv,
      env.TOKEN_ENCRYPTION_KEY
    );
    const url = `${GRAPH}/${account.external_account_id}?fields=followers_count&access_token=${encodeURIComponent(access_token)}`;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const res = await fetchWithRetry(url, {}, { retries: 1 });
      if (res.ok) return false;
      const corpo = await res.text();
      const { code, error_subcode } = erroDaMeta(corpo);
      recusa = `${code ?? `http ${res.status}`}${error_subcode ? `/${error_subcode}` : ''}`;
      console.error(`[meta-acesso] ${account.platform}/${account.id} recusada (${recusa}): ${corpo}`);
      if (!recusaDefinitivaDaMeta(res.status, corpo)) {
        await anotarRecusa(account.id, recusa, env);
        return false;
      }
    }
  } catch (err) {
    console.error(`[meta-acesso] ${account.platform}/${account.id}: não deu pra conferir:`, err);
    return false;
  }

  await anotarRecusa(account.id, recusa, env);
  // `token_iv` no where: se a pessoa reconectou enquanto a gente perguntava, o token conferido já não
  // é o que está gravado, e o veredito não vale pro novo.
  const { meta } = await env.DB.prepare(
    `update accounts set status = 'needs_reauth', updated_at = ? where id = ? and status = 'active' and token_iv = ?`
  )
    .bind(nowIso(), account.id, account.token_iv)
    .run();
  if (!meta.changes) return false;
  await notify(
    env,
    `🔑 ${account.platform} (${account.display_name}) perdeu o acesso na Meta (${recusa}). Reconecte em Conexões, marcando todas as Páginas.`
  );
  return true;
}

/**
 * Guarda o código da recusa em `extra.recusa_meta`, sem texto nem id.
 *
 * É o que o workflow Inspecionar consegue ler: o token do deploy não alcança os logs do Worker, e
 * uma recusa com código fora da lista acima voltaria a ser silêncio. Só escreve quando muda, porque
 * a coleta pode passar por aqui a cada minuto.
 */
async function anotarRecusa(accountId: string, recusa: string, env: Env): Promise<void> {
  await env.DB.prepare(
    `update accounts set extra = json_set(coalesce(nullif(extra, ''), '{}'), '$.recusa_meta', ?)
      where id = ? and json_extract(coalesce(nullif(extra, ''), '{}'), '$.recusa_meta') is not ?`
  )
    .bind(recusa, accountId, recusa)
    .run();
}
