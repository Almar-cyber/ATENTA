import { describe, expect, it } from 'vitest';
import { AVISOS_MAX, avisosDesejados, idDoAviso } from '../web/src/lib/avisosStory.js';
import type { Post, PostStatus, Target } from '../web/src/lib/types.js';

// Os avisos que o app de iPhone marca no aparelho pros Stories do "eu posto no app".
//
// Erra em silêncio pros dois lados: um aviso que falta é um Story que passa da hora sem ninguém
// lembrar, e um que sobra (rascunho, Story que o ATENTA publica sozinho, cinco por sequência) treina
// a pessoa a ignorar o aviso.

const AGORA = Date.parse('2026-12-28T12:00:00Z');
const min = (m: number) => new Date(AGORA + m * 60_000).toISOString();

function target(over: Partial<Target> = {}): Target {
  return {
    id: 't1',
    platform: 'instagram',
    account_id: 'a1',
    account_name: '@conta',
    status: 'queued' as PostStatus,
    caption_override: null,
    options: { format: 'story', lembrete: true },
    external_url: null,
    external_post_id: null,
    attempt_count: 0,
    last_error: null,
    published_at: null,
    updated_at: min(-60),
    media: [],
    ...over,
  };
}

function post(id: string, at: string, t: Partial<Target> = {}): Post {
  return { id, title: null, body: null, scheduled_for: at, created_at: at, tag: null, targets: [target({ id: `t-${id}`, ...t })] } as Post;
}

describe('avisosDesejados', () => {
  it('só o Story do "eu posto no app" que está na fila e ainda vai chegar', () => {
    const avisos = avisosDesejados(
      [
        post('sim', min(30)),
        post('rascunho', min(30), { status: 'draft' }),
        post('o-atenta-publica', min(30), { options: { format: 'story' } }),
        post('ja-passou', min(-5)),
        post('publicado', min(40), { status: 'published' }),
      ],
      AGORA
    );
    expect(avisos.map((a) => a.postId)).toEqual(['sim']);
    expect(avisos[0]).toMatchObject({ targetId: 't-sim', conta: '@conta', at: new Date(min(30)) });
  });

  it('uma sequência avisa uma vez, no primeiro quadro que ainda está na fila', () => {
    const seq = (id: string, m: number, status: PostStatus = 'queued') =>
      post(id, min(m), { status, options: { format: 'story', lembrete: true, sequencia: 's1' } });
    expect(avisosDesejados([seq('q3', 12), seq('q1', 10), seq('q2', 11)], AGORA).map((a) => a.postId)).toEqual(['q1']);
    // O primeiro já saiu ("Já postei"): o aviso passa pro seguinte.
    expect(avisosDesejados([seq('q1', 10, 'published'), seq('q2', 11), seq('q3', 12)], AGORA).map((a) => a.postId)).toEqual(['q2']);
  });

  it('com o primeiro quadro atrasado, a sequência não avisa: ela já está no sino', () => {
    const seq = (id: string, m: number) => post(id, min(m), { options: { format: 'story', lembrete: true, sequencia: 's1' } });
    expect(avisosDesejados([seq('q1', -1), seq('q2', 0.5)], AGORA)).toEqual([]);
  });

  it('a mesma sequência em duas contas são duas sequências', () => {
    const avisos = avisosDesejados(
      [
        post('a', min(10), { account_id: 'a1', options: { format: 'story', lembrete: true, sequencia: 's1' } }),
        post('b', min(10), { account_id: 'a2', options: { format: 'story', lembrete: true, sequencia: 's1' } }),
      ],
      AGORA
    );
    expect(avisos).toHaveLength(2);
  });

  it(`no máximo ${AVISOS_MAX}, os mais próximos primeiro (o iPhone descarta além de 64)`, () => {
    const muitos = Array.from({ length: AVISOS_MAX + 10 }, (_, i) => post(`p${i}`, min(AVISOS_MAX + 10 - i)));
    const avisos = avisosDesejados(muitos, AGORA);
    expect(avisos).toHaveLength(AVISOS_MAX);
    expect(avisos[0].at.getTime()).toBe(Date.parse(min(1)));
    expect(avisos.every((a, i) => i === 0 || a.at >= avisos[i - 1].at)).toBe(true);
  });
});

describe('idDoAviso', () => {
  it('é o mesmo pro mesmo destino, positivo e cabe em 32 bits', () => {
    expect(idDoAviso('abc')).toBe(idDoAviso('abc'));
    for (const id of ['abc', 'tgt_00000000-0000-0000-0000-000000000000', '', 'x'.repeat(200)]) {
      const n = idDoAviso(id);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(0x7fffffff);
    }
  });

  it('destinos diferentes não colidem numa agenda de tamanho real', () => {
    const ids = new Set(Array.from({ length: 5000 }, (_, i) => idDoAviso(`tgt-${i}-${(i * 7919).toString(36)}`)));
    expect(ids.size).toBe(5000);
  });
});
