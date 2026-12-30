import type { Env } from './env.js';

// A data de um rascunho: não ter, já ter passado, e ganhar uma.
//
// Até a 0023, salvar um rascunho sem data gravava uma inventada ("amanhã, 9h"). A tela a mostrava como
// se fosse escolha da pessoa, "p/ fila" a aceitava com um clique, e se ela já tivesse passado o post
// saía na varredura seguinte. As duas regras que faltavam moram aqui: sem data não entra na fila, e
// data vencida também não — quem decide o horário é sempre a pessoa.

/** Intervalo entre os quadros de uma sequência de Stories ao dar data a ela. O mesmo do compositor
 *  (`STORY_GAP_MINUTES` em web/src/lib/platforms.ts). */
const INTERVALO_SEQUENCIA_MS = 60_000;

/** Folga entre escolher a hora na tela e o pedido chegar aqui: escolher "agora" às 12:07:58 não pode
 *  ser recusado às 12:08:01. */
export const FOLGA_DATA_ESCOLHIDA_MS = 5 * 60_000;

/**
 * O `scheduled_for` de quem não tem data: o instante da criação, sete mil anos à frente.
 *
 * Longe pra nunca vencer, mesmo num código que não conheça `sem_data`. Derivado da criação, e não um
 * valor fixo, porque a ordem dos quadros de uma sequência é a do horário (`anteriorNaSequencia` em
 * worker.ts): um valor igual pra todos cairia no desempate por id, que é sorteado. Quatro dígitos de
 * ano, porque o banco compara essas datas como texto.
 */
export function reservaSemData(criadoEm: number): string {
  const d = new Date(criadoEm);
  d.setUTCFullYear(d.getUTCFullYear() + 7000);
  return d.toISOString();
}

interface Quadro {
  target_id: string;
  post_id: string;
  status: string;
  scheduled_for: string;
  sem_data: number;
}

/**
 * Dá data ao post de um destino em rascunho.
 *
 * Numa SEQUÊNCIA de Stories, `iso` é a hora em que ela começa. Os quadros que ainda não saíram e não
 * têm um horário válido depois do anterior são datados junto, em ordem, um por minuto. Datar um só
 * quebraria a ordem: um quadro com data passaria na frente dos anteriores que continuam sem.
 *
 * Devolve a data que o destino pedido ficou — numa sequência, a dele pode ser alguns minutos depois.
 */
export async function darData(env: Env, targetId: string, iso: string, agora: number): Promise<string> {
  const { results } = await env.DB.prepare(
    `select pt.id as target_id, pt.scheduled_post_id as post_id, pt.status, sp.scheduled_for, sp.sem_data
       from post_targets eu
       join post_targets pt on pt.id = eu.id
         or (pt.account_id = eu.account_id and pt.status in ('draft', 'queued')
             and json_type(eu.options, '$.sequencia') = 'text'
             and json_extract(pt.options, '$.sequencia') = json_extract(eu.options, '$.sequencia'))
       join scheduled_posts sp on sp.id = pt.scheduled_post_id
      where eu.id = ?
      order by sp.scheduled_for asc, sp.id asc`
  )
    .bind(targetId)
    .all<Quadro>();
  const quadros = results ?? [];

  const semHorario = (q: Quadro) => q.sem_data === 1 || Date.parse(q.scheduled_for) <= agora;
  const primeiro = quadros.findIndex((q) => q.target_id === targetId || (q.status === 'draft' && semHorario(q)));

  let anterior = Number.NEGATIVE_INFINITY;
  let doPedido = iso;
  for (let i = Math.max(primeiro, 0); i < quadros.length; i++) {
    const q = quadros[i];
    const atual = Date.parse(q.scheduled_for);
    const nova =
      i === primeiro
        ? Date.parse(iso)
        : semHorario(q) || atual <= anterior
          ? anterior + INTERVALO_SEQUENCIA_MS
          : atual;
    const novaIso = new Date(nova).toISOString();
    if (nova !== atual || q.sem_data === 1) await gravarData(env, q, novaIso);
    if (q.target_id === targetId) doPedido = novaIso;
    anterior = nova;
  }
  return doPedido;
}

/**
 * O horário é do POST, compartilhado por todos os destinos dele. Se outro destino já saiu do rascunho
 * (o Instagram publicou ontem e o Facebook ficou pra trás), mudar o horário reescreveria a história do
 * que já foi, ou adiaria o que está na fila. Nesse caso este destino vai pra um post só dele, com o
 * mesmo conteúdo. A mídia é do destino (`post_target_media`), então vai junto.
 */
async function gravarData(env: Env, q: Quadro, iso: string): Promise<void> {
  const ts = new Date().toISOString();
  const outro = await env.DB.prepare(
    `select 1 as sim from post_targets
      where scheduled_post_id = ? and id != ? and status not in ('draft', 'canceled', 'failed') limit 1`
  )
    .bind(q.post_id, q.target_id)
    .first<{ sim: number }>();

  if (!outro) {
    await env.DB.prepare(`update scheduled_posts set scheduled_for = ?, sem_data = 0, updated_at = ? where id = ?`)
      .bind(iso, ts, q.post_id)
      .run();
    return;
  }

  const novoId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `insert into scheduled_posts (id, title, body, scheduled_for, sem_data, tag_id, owner_id, created_at, updated_at)
         select ?, title, body, ?, 0, tag_id, owner_id, created_at, ? from scheduled_posts where id = ?`
    ).bind(novoId, iso, ts, q.post_id),
    env.DB.prepare(`update post_targets set scheduled_post_id = ? where id = ?`).bind(novoId, q.target_id),
  ]);
}
