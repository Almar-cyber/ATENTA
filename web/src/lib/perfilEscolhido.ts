import type { Account } from './types';

/**
 * Qual Instagram a pessoa está olhando, lembrado entre visitas neste aparelho.
 *
 * O Planejar deixa trocar de perfil, e o Painel mostra o topo de UM deles. Sem lembrar, os dois
 * voltavam sempre pro primeiro da lista, e quem cuida de quatro perfis via no Painel o que não era o seu.
 */
const CHAVE = 'atenta:perfil';

export function lembrarPerfil(accountId: string): void {
  try {
    localStorage.setItem(CHAVE, accountId);
  } catch {
    // Navegação privada pode recusar. A escolha só não sobrevive ao recarregar.
  }
}

export function perfilLembrado(): string {
  try {
    return localStorage.getItem(CHAVE) ?? '';
  } catch {
    return '';
  }
}

/** O Instagram ativo da vez: o lembrado, se ainda existe e funciona, ou o primeiro. */
export function perfilDaVez(accounts: Account[], preferido: string): Account | undefined {
  const ativos = accounts.filter((a) => a.platform === 'instagram' && a.status === 'active');
  return ativos.find((a) => a.id === preferido) ?? ativos[0];
}
