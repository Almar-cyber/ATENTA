import { describe, expect, it } from 'vitest';
import { lugarEm, passoDeRolagem, posicaoDepois } from '../web/src/lib/arraste.js';
import type { Caixa } from '../web/src/lib/arraste.js';
import { moveItem } from '../web/src/lib/gridOrder.js';

// A conta do arrastar. O que a pessoa vê com a peça na mão (as outras abrindo espaço) tem que ser o que a lista
// vira ao soltar; se as duas contas divergirem, a peça "pula" depois de solta, e nada mais acusa.

describe('posicaoDepois', () => {
  it('é a mesma ordem que moveItem grava, de qualquer lugar pra qualquer lugar', () => {
    const pecas = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    for (let de = 0; de < pecas.length; de++) {
      for (let pra = 0; pra < pecas.length; pra++) {
        const naTela: string[] = [];
        pecas.forEach((p, i) => (naTela[posicaoDepois(i, de, pra)] = p));
        expect(naTela, `${de} -> ${pra}`).toEqual(moveItem(pecas, de, pra));
      }
    }
  });
});

describe('lugarEm', () => {
  // Grade de 3 colunas, 100x130, com 2px de vão.
  const grade: Caixa[] = Array.from({ length: 6 }, (_, i) => ({ x: (i % 3) * 102, y: Math.floor(i / 3) * 132, w: 100, h: 130 }));

  it('acha o lugar sob o dedo', () => {
    expect(lugarEm(grade, 50, 60)).toBe(0);
    expect(lugarEm(grade, 250, 60)).toBe(2);
    expect(lugarEm(grade, 110, 200)).toBe(4);
  });

  it('no vão e fora da grade não é lugar nenhum', () => {
    expect(lugarEm(grade, 101, 60)).toBe(-1);
    expect(lugarEm(grade, -5, 60)).toBe(-1);
    expect(lugarEm(grade, 50, 900)).toBe(-1);
  });
});

describe('passoDeRolagem', () => {
  // Janela visível de 100 a 700.
  it('no meio da tela não rola', () => {
    expect(passoDeRolagem(400, 100, 700, -500, 2000)).toBe(0);
  });

  it('perto da borda rola pro lado certo, mais rápido quanto mais perto', () => {
    const longe = passoDeRolagem(660, 100, 700, -500, 2000);
    const perto = passoDeRolagem(695, 100, 700, -500, 2000);
    expect(longe).toBeGreaterThan(0);
    expect(perto).toBeGreaterThan(longe);
    expect(passoDeRolagem(110, 100, 700, -500, 2000)).toBeLessThan(0);
  });

  it('o dedo fora da janela não dispara a velocidade', () => {
    expect(passoDeRolagem(5000, 100, 700, -500, 2000)).toBe(passoDeRolagem(700, 100, 700, -500, 2000));
  });

  it('sem nenhum lugar escondido daquele lado, fica parado', () => {
    expect(passoDeRolagem(695, 100, 700, 120, 650)).toBe(0);
    expect(passoDeRolagem(105, 100, 700, 120, 650)).toBe(0);
  });
});
