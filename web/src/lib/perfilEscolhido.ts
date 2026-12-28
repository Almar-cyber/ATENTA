import type { Account } from './types';

/**
 * Qual Instagram a pessoa está olhando, lembrado entre visitas neste aparelho.
 *
 * O Planejar é a tela em que o app abre, e mostra UM perfil. Sem lembrar, ele voltava sempre pro primeiro
 * da lista, e quem cuida de quatro perfis teria que escolher o seu em toda visita.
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

/**
 * Onde o app abre: no perfil de quem tem Instagram, no Painel de quem não tem.
 *
 * O Painel conta o que passou pelo ATENTA, e pra quem chega (ou ainda publica pelo app do Instagram)
 * isso é quase nada. O perfil já nasce cheio, e é nele que se vê onde entra a próxima peça. Quem não tem
 * Instagram, ou está com ele caído, abre no Painel: é lá que estão os primeiros passos e a pendência
 * que manda reconectar.
 */
export function telaDeEntrada(accounts: Account[]): 'planner' | 'home' {
  return perfilDaVez(accounts, '') ? 'planner' : 'home';
}
