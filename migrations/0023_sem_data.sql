-- Rascunho SEM DATA.
--
-- `scheduled_for` é `not null` desde a 0001, e o SQLite não tira um NOT NULL sem reconstruir a tabela
-- (com `post_targets` viva apontando pra ela, a armadilha de FK descrita na 0002). Por isso quem
-- salvava um rascunho sem escolher data ganhava uma inventada, "amanhã às 9h", que a tela mostrava
-- como se fosse escolha da pessoa e que "p/ fila" aceitava com um clique.
--
-- Agora o post diz que não tem data. A coluna antiga continua preenchida, com uma RESERVA no ano 9026
-- (ver `reservaSemData` em src/api.ts): nunca vence, então nem um código que ignore esta marca publica
-- o post, e guarda a ordem em que os rascunhos foram criados, que é a ordem de uma sequência de Stories.
--
-- Os rascunhos que já existem ficam com a data que têm: não há como saber quais foram inventadas.
--
-- APLICAR ANTES de publicar o código: ele lê a coluna. Actions → Deploy, com `0023_sem_data.sql` no
-- campo de migrations. O código que já está no ar não a conhece e segue funcionando.

alter table scheduled_posts add column sem_data integer not null default 0;
