import type { Env } from './env.js';

/**
 * Excluir a conta inteira: o cadastro e tudo o que pertence a ele, no D1 e no R2.
 *
 * Existe porque a exclusão era só por e-mail ("escreva para contato@…"), e a App Store e o Google
 * Play exigem que ela comece dentro do próprio app — a Apple diz com todas as letras que pedir
 * e-mail não serve, e que desativar a conta também não. A página /data-deletion promete apagar
 * "cadastro, tokens, posts, arquivos e métricas", e é esta função que cumpre a promessa.
 *
 * O R2 vai ANTES do banco, e a ordem não é detalhe. Os arquivos são gravados como `<uuid>-<nome>`,
 * sem o dono na chave: a única coisa que liga um objeto do R2 a uma pessoa é a linha de
 * `media_assets`. Apagando o banco primeiro, uma falha no R2 deixaria as fotos da pessoa no bucket
 * sem nenhum registro que permitisse achá-las de novo — dado pessoal guardado pra sempre, depois de
 * prometer apagar. Na ordem inversa, o pior caso é o R2 sair e o banco falhar: a conta continua lá,
 * com os arquivos já apagados, e tentar de novo termina o serviço.
 *
 * O banco sai num `batch`, que no D1 é uma transação: ou tudo some, ou nada.
 *
 * O que NÃO é apagado aqui: o que já foi publicado nas redes. Aquilo pertence à conta da pessoa na
 * rede social, e nós não temos permissão pra apagar conteúdo do perfil de ninguém.
 */
export async function apagarTudoDoDono(owner: string, email: string, env: Env): Promise<{ arquivos: number }> {
  // Os arquivos de `media_assets` com purge (public_url nulo) já saíram do R2 há tempo. Apagar uma
  // chave que não existe é inofensivo, então não vale filtrar — a lista inteira vai.
  const { results: midias } = await env.DB.prepare(`select storage_key from media_assets where owner_id = ?`)
    .bind(owner)
    .all<{ storage_key: string }>();
  const chaves = (midias ?? []).map((m) => m.storage_key);
  // O R2 apaga até 1.000 chaves por chamada.
  for (let i = 0; i < chaves.length; i += 1000) {
    await env.MEDIA.delete(chaves.slice(i, i + 1000));
  }

  // Upload em partes pela metade: as partes já enviadas ficam no R2 até alguém abortar. Erro aqui
  // não para a exclusão — o upload pode ter acabado de terminar ou já ter vencido, e nos dois casos
  // não sobra parte nenhuma pra apagar.
  const { results: uploads } = await env.DB.prepare(`select storage_key, upload_id from media_uploads where owner_id = ?`)
    .bind(owner)
    .all<{ storage_key: string; upload_id: string }>();
  for (const u of uploads ?? []) {
    try {
      await env.MEDIA.resumeMultipartUpload(u.storage_key, u.upload_id).abort();
    } catch {
      // ver acima
    }
  }

  const emailNormalizado = email.trim().toLowerCase();
  await env.DB.batch([
    // Antes de tudo, o que é de OUTRO dono e aponta pra cá. Não deveria existir — desde a
    // auditoria de 06/08/2026 a criação de post recusa mídia de outro dono —, mas uma linha dessas
    // vinda de antes faria a chave estrangeira (sem cascade) derrubar a transação inteira, e a
    // conta não seria apagada por causa de um dado que nem é dela.
    env.DB.prepare(
      `delete from post_target_media where media_asset_id in (select id from media_assets where owner_id = ?)`
    ).bind(owner),
    env.DB.prepare(
      `delete from post_targets where account_id in (select id from accounts where owner_id = ?)`
    ).bind(owner),
    // Os posts levam junto, por cascade, os destinos, a ordem da mídia de cada destino e as
    // métricas de cada post (migrações 0001 e 0005).
    env.DB.prepare(`delete from scheduled_posts where owner_id = ?`).bind(owner),
    env.DB.prepare(`delete from grid_previews where owner_id = ?`).bind(owner),
    // As contas conectadas levam os tokens (cifrados, na própria linha), as métricas da conta e os
    // comentários lidos (migrações 0005 e 0015). Só depois dos posts: post_targets aponta pra cá
    // sem cascade.
    env.DB.prepare(`delete from accounts where owner_id = ?`).bind(owner),
    env.DB.prepare(`delete from tags where owner_id = ?`).bind(owner),
    env.DB.prepare(`delete from media_assets where owner_id = ?`).bind(owner),
    env.DB.prepare(`delete from media_uploads where owner_id = ?`).bind(owner),
    env.DB.prepare(`delete from ai_usage where owner_id = ?`).bind(owner),
    // O e-mail também aparece no convite e na lista de espera. São as duas únicas tabelas que
    // guardam a pessoa pelo endereço, e não pelo id.
    env.DB.prepare(`delete from signup_invites where email = ?`).bind(emailNormalizado),
    env.DB.prepare(`delete from signup_waitlist where email = ?`).bind(emailNormalizado),
    // Link de redefinir senha ainda válido: o better-auth guarda o id do usuário no `value`.
    env.DB.prepare(`delete from verification where value = ?`).bind(owner),
    // Por último o cadastro, que leva por cascade as sessões e a senha (tabelas `session` e
    // `account` do better-auth, migração 0009).
    //
    // `subscriptions` (0008) fica de fora porque não existe em produção — a migração nunca foi
    // aplicada, e citar a tabela aqui derrubaria a transação. Quando a cobrança entrar, ela entra
    // nesta lista.
    env.DB.prepare(`delete from "user" where id = ?`).bind(owner),
  ]);

  return { arquivos: chaves.length };
}
