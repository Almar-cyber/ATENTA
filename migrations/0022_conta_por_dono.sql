-- A MESMA conta de rede em dois logins.
--
-- O `unique (platform, external_account_id)` da 0002 é anterior ao `owner_id` (0006) e nunca passou a
-- incluí-lo: valia pro banco inteiro. Quem conectava uma conta que já estava em outro login (a
-- agência e o cliente, ou a mesma pessoa com dois e-mails) recebia "UNIQUE constraint failed" na
-- volta do consentimento e não tinha saída. A unicidade certa é por dono.
--
-- SEM RECONSTRUIR `accounts`. O SQLite não remove um UNIQUE da tabela, e refazê-la obrigaria a tirar e
-- devolver post_targets, post_target_media, post_metrics, account_metrics e post_comments (a armadilha
-- de FK descrita na 0002). Em vez disso a trava fica onde está e para de valer: a coluna presa a ela
-- é renomeada (o UNIQUE vai junto) e esvaziada — no SQLite, nulo nunca conflita com nulo —, e uma
-- coluna nova assume o nome. `external_account_id_antigo` sobra nula pra sempre; não use.
--
-- O código que já está no ar lê e grava `external_account_id` pelo nome, então funciona igual antes e
-- depois: a ordem entre migrar e publicar não importa.
--
-- APLICAR: Actions → Deploy, com `0022_conta_por_dono.sql` no campo de migrations. Uma vez só.

alter table accounts rename column external_account_id to external_account_id_antigo;
alter table accounts add column external_account_id text;
update accounts set external_account_id = external_account_id_antigo;
update accounts set external_account_id_antigo = null;
create unique index idx_accounts_conta_por_dono on accounts (owner_id, platform, external_account_id);

-- O mesmo defeito, calado: o id do comentário é o da REDE e era a chave da tabela. Com a conta em
-- dois logins, o segundo leria os mesmos comentários e o `insert or ignore` descartaria todos —
-- "Quem comenta com você" ficaria vazio sem erro nenhum. Ninguém aponta pra esta tabela, então aqui
-- reconstruir é seguro.
create table post_comments_nova (
  id text not null,
  post_target_id text references post_targets(id) on delete set null,
  account_id text not null references accounts(id) on delete cascade,
  external_user_id text not null,
  username text,
  created_at text not null,
  fetched_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (account_id, id)
);
insert into post_comments_nova (id, post_target_id, account_id, external_user_id, username, created_at, fetched_at)
  select id, post_target_id, account_id, external_user_id, username, created_at, fetched_at from post_comments;
drop table post_comments;
alter table post_comments_nova rename to post_comments;
create index idx_post_comments_account_user on post_comments (account_id, external_user_id);
