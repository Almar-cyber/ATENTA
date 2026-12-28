import { describe, expect, it } from 'vitest';
import { perfilDaVez, telaDeEntrada } from '../web/src/lib/perfilEscolhido.js';
import type { Account } from '../web/src/lib/types.js';

// Em que tela o app abre, e qual Instagram o Planejar mostra pra quem tem mais de um.
const conta = (id: string, over: Partial<Account> = {}) =>
  ({ id, platform: 'instagram', display_name: id, status: 'active', ...over }) as Account;

describe('perfilDaVez', () => {
  it('mostra o último que a pessoa escolheu', () => {
    expect(perfilDaVez([conta('a'), conta('b')], 'b')?.id).toBe('b');
  });

  it('sem escolha, ou com a escolhida fora do ar, cai no primeiro que funciona', () => {
    expect(perfilDaVez([conta('a'), conta('b')], '')?.id).toBe('a');
    expect(perfilDaVez([conta('a'), conta('b', { status: 'needs_reauth' })], 'b')?.id).toBe('a');
    expect(perfilDaVez([conta('a')], 'apagada')?.id).toBe('a');
  });

  it('ignora outra rede, e sem Instagram ativo não inventa perfil', () => {
    expect(perfilDaVez([conta('tt', { platform: 'tiktok' }), conta('a')], 'tt')?.id).toBe('a');
    expect(perfilDaVez([conta('a', { status: 'disabled' })], 'a')).toBeUndefined();
  });
});

describe('telaDeEntrada', () => {
  it('quem tem Instagram funcionando abre no perfil, com ou sem outras redes', () => {
    expect(telaDeEntrada([conta('a')])).toBe('planner');
    expect(telaDeEntrada([conta('tt', { platform: 'tiktok' }), conta('a')])).toBe('planner');
    expect(telaDeEntrada([conta('a', { status: 'needs_reauth' }), conta('b')])).toBe('planner');
  });

  it('sem perfil pra mostrar, abre no Painel, onde estão os primeiros passos e o "reconectar"', () => {
    expect(telaDeEntrada([])).toBe('home');
    expect(telaDeEntrada([conta('tt', { platform: 'tiktok' })])).toBe('home');
    expect(telaDeEntrada([conta('a', { status: 'needs_reauth' })])).toBe('home');
    expect(telaDeEntrada([conta('a', { status: 'disabled' })])).toBe('home');
  });
});
