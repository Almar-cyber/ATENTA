import { fmtDateTime } from './format';
import type { Post } from './types';

// A data de um post, com o caso que ela não existe. O `scheduled_for` de um rascunho sem data é uma
// reserva no ano 9026 (src/lib/dataDoPost.ts): serve pra ordenar, e mostrá-lo seria inventar uma data de
// novo. Tela que escreve "quando" passa por aqui.

/** Quando este post sai, por extenso, ou "Sem data". */
export function quandoDoPost(post: Pick<Post, 'scheduled_for' | 'sem_data'>): string {
  return post.sem_data ? 'Sem data' : fmtDateTime(post.scheduled_for);
}

/**
 * Pra entrar na fila, este post precisa que alguém escolha a hora? Sim se não tem data, e também se a
 * que tem já passou: a fila cobra a data, então ele sairia no minuto seguinte, e ninguém pediu "agora".
 * É só pra abrir o seletor antes de pedir; quem recusa é o servidor (`queueTarget`).
 */
export function precisaDeData(post: Pick<Post, 'scheduled_for' | 'sem_data'>, agora: number = Date.now()): boolean {
  return post.sem_data || Date.parse(post.scheduled_for) <= agora;
}
