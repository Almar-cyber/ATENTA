import { describe, expect, it } from 'vitest';
import { tempoDoAviso } from '../web/src/lib/tempoDoAviso.js';

const palavras = (n: number) => Array.from({ length: n }, () => 'palavra').join(' ');

describe('quanto tempo um aviso fica', () => {
  it('o mais curto fica 6 segundos: menos que isso, quem olhou pro lado não vê', () => {
    expect(tempoDoAviso('Excluído.')).toBe(6000);
    expect(tempoDoAviso('')).toBe(6000);
  });

  it('cresce com o texto, e nunca passa de 10 segundos', () => {
    expect(tempoDoAviso(palavras(10))).toBe(7000);
    expect(tempoDoAviso(palavras(15))).toBe(9000);
    expect(tempoDoAviso(palavras(200))).toBe(10000);
    for (let n = 1; n < 40; n++) expect(tempoDoAviso(palavras(n + 1))).toBeGreaterThanOrEqual(tempoDoAviso(palavras(n)));
  });

  it('com botão, fica o máximo: além de ler, a pessoa decide', () => {
    expect(tempoDoAviso('Post reagendado.', true)).toBe(10000);
  });

  it('espaço e quebra de linha a mais não contam como palavra', () => {
    expect(tempoDoAviso(`  ${palavras(5)} \n\n ${palavras(5)}  `)).toBe(tempoDoAviso(palavras(10)));
  });
});
