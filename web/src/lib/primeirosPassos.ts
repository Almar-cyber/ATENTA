import type { Account } from './types';

/**
 * Os primeiros passos, no Painel de quem acabou de chegar.
 *
 * Uma conta nova caía num Painel que dizia "Tudo em dia", quando faltava justamente o principal. Aqui
 * o que falta tem nome, e UM passo é o próximo: é ele que leva o botão. O primeiro já nasce feito, que
 * é verdade (a conta existe) e mostra que a lista anda.
 */
export type PassoId = 'conta' | 'conectar' | 'agendar';

export interface Passo {
  id: PassoId;
  titulo: string;
  detalhe: string;
  feito: boolean;
  /** O próximo a fazer. No máximo um. */
  atual: boolean;
}

/**
 * Os três passos, ou `null` quando não falta nenhum (e o Painel volta a ser só o Painel).
 *
 * Conta desativada não vale: ela fica só pelo histórico, sem acesso, e não publica. Conta que caiu
 * (`needs_reauth`) vale: a pessoa já deu este passo, e quem chama pra reconectar é a pendência.
 *
 * Trazer o histórico não é um passo de propósito. Os posts recentes do Instagram entram sozinhos pela
 * varredura do feed, então seria uma tarefa que se marca sem ninguém fazer nada.
 */
export function primeirosPassos(accounts: Pick<Account, 'status'>[], jaAgendou: boolean): Passo[] | null {
  const conectou = accounts.some((a) => a.status !== 'disabled');
  if (conectou && jaAgendou) return null;

  const passos = [
    { id: 'conta' as const, titulo: 'Criar sua conta', detalhe: '', feito: true },
    {
      id: 'conectar' as const,
      titulo: 'Conectar uma rede',
      detalhe: 'Você entra na página da própria rede. O ATENTA não vê sua senha.',
      feito: conectou,
    },
    {
      id: 'agendar' as const,
      titulo: 'Agendar o primeiro post',
      detalhe: 'Escolha a foto ou o vídeo, escreva a legenda e marque a hora. Ele sai sozinho.',
      feito: jaAgendou,
    },
  ];
  const atual = passos.find((p) => !p.feito)?.id;
  return passos.map((p) => ({ ...p, atual: p.id === atual }));
}
