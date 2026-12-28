import { PLATFORM_LABELS } from './platforms';
import { quandoDoPost } from './quando';
import type { Post, Target } from './types';

/** Redes em que o Insights tem "Importar histórico", o caminho de volta de um post publicado. */
const IMPORTA_HISTORICO = new Set<Target['platform']>(['instagram', 'youtube']);

/**
 * O que a confirmação de excluir diz, uma frase por linha. Depende do estado, porque é ele que decide
 * se existe alguma coisa na rede: dizer "continua no Instagram" de um rascunho seria mentira, e não
 * dizer de um publicado faria a pessoa achar que apagou o post do perfil.
 */
export function oQueAconteceAoExcluir(post: Post, target: Target): string[] {
  const rede = PLATFORM_LABELS[target.platform];
  const frases: string[] = [];
  switch (target.status) {
    case 'published':
      frases.push(`Ele continua publicado no ${rede}. Pra apagar de lá, é pelo próprio ${rede}.`);
      frases.push('Daqui somem o registro e as métricas dele.');
      if (target.external_post_id && IMPORTA_HISTORICO.has(target.platform)) {
        frases.push('Se mudar de ideia, dá pra trazer de volta em Insights, com Importar histórico.');
      }
      break;
    case 'ambiguous':
      frases.push(`Não deu pra confirmar se ele saiu. Confira no ${rede} antes: se saiu, continua lá.`);
      frases.push('Daqui o registro some, e não tem volta.');
      break;
    case 'queued':
      frases.push(`Ele sai da fila e não é publicado (${quandoDoPost(post)}).`);
      frases.push('Não tem volta. Pra só tirar da fila, use Cancelar.');
      break;
    case 'draft':
      frases.push('O rascunho se perde, e não tem volta.');
      break;
    default:
      frases.push('Ele não foi publicado. O que está aqui se perde, e não tem volta.');
  }
  if (post.targets.length > 1) frases.push('Os outros destinos deste post continuam.');
  return frases;
}
