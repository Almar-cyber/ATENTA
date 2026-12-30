import { describe, expect, it } from 'vitest';
import {
  diaDeEntrada,
  diaDeEntradaDaSemana,
  diasDaSemana,
  horaSugerida,
  nomeDaSemana,
  porDia,
  quadrosDoMes,
  resumoDoDia,
  type Entrada,
} from '../web/src/lib/calendario';
import type { Post } from '../web/src/lib/types';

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

describe('a semana', () => {
  const dias = (y: number, m: number, d: number, semanas = 0) => diasDaSemana(new Date(y, m, d, 15, 30), semanas).map((x) => `${x.getDate()}/${x.getMonth() + 1}`);
  it('vai de domingo a sábado e atravessa a virada do ano', () => {
    expect(dias(2026, 11, 28)).toEqual(['27/12', '28/12', '29/12', '30/12', '31/12', '1/1', '2/1']);
  });
  it('domingo abre a própria semana, sábado fecha a dele', () => {
    expect(dias(2026, 11, 27)[0]).toBe('27/12');
    expect(dias(2026, 11, 26)).toEqual(['20/12', '21/12', '22/12', '23/12', '24/12', '25/12', '26/12']);
  });
  it('anda de semana em semana, pros dois lados', () => {
    expect(dias(2026, 11, 28, 1)[0]).toBe('3/1');
    expect(dias(2026, 11, 28, -1)[0]).toBe('20/12');
  });
  it('o nome diz os dois meses só quando a semana pega dois', () => {
    expect(nomeDaSemana(diasDaSemana(new Date(2027, 0, 6)))).toBe('3 a 9 de janeiro');
    expect(nomeDaSemana(diasDaSemana(new Date(2026, 11, 28)))).toBe('27 dez a 2 jan');
  });
  it('abre em hoje; noutra semana, no primeiro dia com post; sem post, no domingo', () => {
    const hoje = new Date(2026, 11, 28, 20, 0);
    const temQuarta = (d: Date) => d.getDay() === 3;
    expect(diaDeEntradaDaSemana(diasDaSemana(hoje), hoje, temQuarta)).toBe(1);
    expect(diaDeEntradaDaSemana(diasDaSemana(hoje, 1), hoje, temQuarta)).toBe(3);
    expect(diaDeEntradaDaSemana(diasDaSemana(hoje, 1), hoje, () => false)).toBe(0);
  });
});

describe('os posts de cada dia', () => {
  it('junta por dia, na ordem em que saem, com um item por destino', () => {
    const post = (id: string, d: number, h: number, destinos: string[]) =>
      ({ id, scheduled_for: new Date(2026, 11, d, h).toISOString(), targets: destinos.map((t) => ({ id: t })) }) as unknown as Post;
    const dias = porDia([post('tarde', 28, 18, ['a']), post('cedo', 28, 9, ['b', 'c']), post('outro', 29, 9, ['d'])]);
    expect(dias.get('2026-12-28')?.map((e) => e.target.id)).toEqual(['b', 'c', 'a']);
    expect(dias.get('2026-12-29')?.map((e) => e.target.id)).toEqual(['d']);
    expect(dias.get('2026-12-30')).toBeUndefined();
  });
});
