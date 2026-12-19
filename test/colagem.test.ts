import { describe, expect, it } from 'vitest';
import {
  AJUSTE_PADRAO,
  LAYOUTS,
  VAO,
  ZOOM_MAX,
  arrastar,
  caixasDe,
  janela,
  layoutPadrao,
  prender,
} from '../web/src/lib/colagem.js';
import { STORY_H, STORY_W } from '../web/src/lib/storyImage.js';

// A colagem é montada no navegador e a prévia desenha cada caixa com a MESMA janela que monta o
// arquivo. O que erra em silêncio aqui: caixa vazando do quadro ou sobrepondo outra, foto que não
// cobre a caixa (borda vazia no Story publicado), ou arrastar que leva a janela pra fora da foto.

describe('layouts da colagem', () => {
  it.each(LAYOUTS.map((l) => [l.id, l.caixas] as const))('%s: caixas dentro do quadro, sem se sobrepor, com o vão', (_, caixas) => {
    for (const c of caixas) {
      expect(c.x).toBeGreaterThanOrEqual(VAO);
      expect(c.y).toBeGreaterThanOrEqual(VAO);
      expect(c.x + c.w).toBeLessThanOrEqual(STORY_W - VAO);
      expect(c.y + c.h).toBeLessThanOrEqual(STORY_H - VAO);
    }
    for (let i = 0; i < caixas.length; i++) {
      for (let j = i + 1; j < caixas.length; j++) {
        const a = caixas[i];
        const b = caixas[j];
        const separadas =
          a.x + a.w + VAO <= b.x || b.x + b.w + VAO <= a.x || a.y + a.h + VAO <= b.y || b.y + b.h + VAO <= a.y;
        expect(separadas).toBe(true);
      }
    }
  });

  it('ocupam o quadro de ponta a ponta (a última caixa encosta no vão da borda)', () => {
    for (const l of LAYOUTS) {
      expect(Math.max(...l.caixas.map((c) => c.x + c.w))).toBe(STORY_W - VAO);
      expect(Math.max(...l.caixas.map((c) => c.y + c.h))).toBe(STORY_H - VAO);
    }
  });

  it('têm o número de fotos que o rótulo promete', () => {
    expect(LAYOUTS.map((l) => caixasDe(l.id).length)).toEqual([2, 2, 3, 3, 4, 6]);
  });
});

describe('layoutPadrao', () => {
  it('abre no maior layout que as fotos enchem, sem caixa vazia', () => {
    expect(layoutPadrao(2)).toBe('dupla');
    expect(layoutPadrao(3)).toBe('um_dois');
    expect(layoutPadrao(4)).toBe('quatro');
    // Cinco fotos: quatro na colagem, e a quinta continua como Story separado.
    expect(layoutPadrao(5)).toBe('quatro');
    expect(layoutPadrao(6)).toBe('seis');
    expect(layoutPadrao(9)).toBe('seis');
  });

  it('com uma foto só, abre o de duas pra completar', () => {
    expect(layoutPadrao(1)).toBe('dupla');
    expect(layoutPadrao(0)).toBe('dupla');
  });
});

describe('janela', () => {
  it('sem ajuste, a foto cobre a caixa e fica centralizada', () => {
    // Foto deitada 4000×3000 numa caixa de 1032×924: cobre pela altura e corta as laterais por igual.
    const j = janela(4000, 3000, 1032, 924, AJUSTE_PADRAO);
    expect(j.sh).toBeCloseTo(3000);
    expect(j.sw / j.sh).toBeCloseTo(1032 / 924);
    expect(j.sx).toBeCloseTo((4000 - j.sw) / 2);
    expect(j.sy).toBe(0);
  });

  it('nunca sai da foto, por mais que o centro peça', () => {
    const j = janela(1000, 1000, 500, 900, { cx: 5, cy: -3, zoom: 1 });
    expect(j.sx + j.sw).toBeLessThanOrEqual(1000);
    expect(j.sx).toBeGreaterThanOrEqual(0);
    expect(j.sy).toBe(0);
  });

  it('aproximar encolhe a janela, sem passar do máximo', () => {
    const longe = janela(2000, 2000, 500, 500, AJUSTE_PADRAO);
    const perto = janela(2000, 2000, 500, 500, { cx: 0.5, cy: 0.5, zoom: 2 });
    expect(perto.sw).toBeCloseTo(longe.sw / 2);
    const alem = janela(2000, 2000, 500, 500, { cx: 0.5, cy: 0.5, zoom: 50 });
    expect(alem.sw).toBeCloseTo(longe.sw / ZOOM_MAX);
  });
});

describe('arrastar', () => {
  it('a foto anda com o dedo: arrastar pra direita mostra mais da esquerda', () => {
    const a = arrastar(AJUSTE_PADRAO, 0.1, 0, 4000, 3000, 1032, 924);
    expect(a.cx).toBeLessThan(0.5);
    expect(a.cy).toBeCloseTo(0.5);
  });

  it('para na borda da foto em vez de mostrar o fundo dentro da caixa', () => {
    const a = arrastar(AJUSTE_PADRAO, 10, 0, 4000, 3000, 1032, 924);
    expect(janela(4000, 3000, 1032, 924, a).sx).toBe(0);
    // A foto cobre a caixa na altura exata: arrastar na vertical não tem pra onde ir.
    const b = arrastar(AJUSTE_PADRAO, 0, 10, 4000, 3000, 1032, 924);
    expect(b.cy).toBeCloseTo(0.5);
  });
});

describe('prender', () => {
  it('traz o centro pra dentro e o zoom pra faixa permitida', () => {
    const p = prender({ cx: 0, cy: 1, zoom: 0.2 }, 2000, 1000, 500, 500);
    expect(p.zoom).toBe(1);
    expect(p.cx).toBeCloseTo(0.25);
    expect(p.cy).toBeCloseTo(0.5);
  });

  it('não mexe num ajuste que já cabe', () => {
    const ok = { cx: 0.5, cy: 0.4, zoom: 2 };
    expect(prender(ok, 2000, 2000, 500, 500)).toEqual(ok);
  });
});
