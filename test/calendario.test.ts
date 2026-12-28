import { describe, expect, it } from 'vitest';
import { diaDeEntrada, horaSugerida, quadrosDoMes, resumoDoDia, type Entrada } from '../web/src/lib/calendario';

const entrada = (status: string, foto?: string): Entrada =>
  ({
    post: { id: `p-${status}-${foto ?? ''}` },
    target: { status, media: foto ? [{ id: foto, public_url: `https://m/${foto}`, mime_type: 'image/jpeg' }] : [] },
  }) as unknown as Entrada;

describe('quadros do mês', () => {
  it('dezembro de 2026 começa numa terça e tem 31 dias', () => {
    const q = quadrosDoMes(2026, 11);
    expect(q.slice(0, 4)).toEqual([null, null, 1, 2]);
    expect(q).toHaveLength(33);
  });
  it('fevereiro de ano bissexto tem 29', () => {
    expect(quadrosDoMes(2028, 1).at(-1)).toBe(29);
  });
});

describe('o que o dia mostra', () => {
  it('dia sem post não mostra nada', () => {
    expect(resumoDoDia([])).toBeNull();
  });
  it('a falha prevalece, e a foto é a do post que falhou', () => {
    const r = resumoDoDia([entrada('published', 'saiu'), entrada('failed', 'quebrou'), entrada('queued', 'fila')]);
    expect(r).toMatchObject({ estado: 'falhou', quantos: 3, capa: { id: 'quebrou' } });
  });
  it('ambíguo conta como falha: também pede conferência', () => {
    expect(resumoDoDia([entrada('ambiguous')])?.estado).toBe('falhou');
  });
  it('sem foto no mais urgente, usa a de outro post do dia', () => {
    expect(resumoDoDia([entrada('queued'), entrada('published', 'saiu')])).toMatchObject({ estado: 'fila', capa: { id: 'saiu' } });
  });
  it('dia só de texto não tem foto, mas aparece', () => {
    expect(resumoDoDia([entrada('draft')])).toEqual({ estado: 'rascunho', capa: null, quantos: 1 });
  });
  it('cancelado só define o dia quando não há mais nada', () => {
    expect(resumoDoDia([entrada('canceled', 'x'), entrada('published', 'y')])).toMatchObject({ estado: 'publicado', capa: { id: 'y' } });
    expect(resumoDoDia([entrada('canceled', 'x')])?.estado).toBe('cancelado');
  });
});

describe('a hora sugerida ao criar num dia', () => {
  const dia = (d: number) => new Date(2026, 11, d);
  it('dia que ainda vem: 9h', () => {
    expect(horaSugerida(dia(30), new Date(2026, 11, 28, 13, 6))).toBe('2026-12-30T09:00');
  });
  it('hoje antes das 9h: 9h', () => {
    expect(horaSugerida(dia(28), new Date(2026, 11, 28, 7, 0))).toBe('2026-12-28T09:00');
  });
  it('hoje depois das 9h: a próxima hora cheia, nunca uma que já passou', () => {
    expect(horaSugerida(dia(28), new Date(2026, 11, 28, 13, 6))).toBe('2026-12-28T14:00');
  });
  it('hoje depois das 23h continua sendo hoje', () => {
    expect(horaSugerida(dia(28), new Date(2026, 11, 28, 23, 20))).toBe('2026-12-28T23:59');
  });
  it('dia que já foi não tem hora', () => {
    expect(horaSugerida(dia(27), new Date(2026, 11, 28, 0, 1))).toBeNull();
  });
});

describe('o dia que abre escolhido', () => {
  const hoje = new Date(2026, 11, 28);
  it('no mês de hoje, hoje', () => {
    expect(diaDeEntrada(2026, 11, hoje, (d) => d === 3)).toBe(28);
  });
  it('noutro mês, o primeiro com post; sem nenhum, o dia 1', () => {
    expect(diaDeEntrada(2027, 0, hoje, (d) => d === 12 || d === 20)).toBe(12);
    expect(diaDeEntrada(2027, 0, hoje, () => false)).toBe(1);
  });
});
