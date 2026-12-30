import { describe, expect, it } from 'vitest';
import { ARCOS_MAX, fundoDoAnel, montarAnel, rotuloDoAnel } from '../web/src/lib/storyRing.js';
import type { Post, PostStatus, Target } from '../web/src/lib/types.js';

// O anel de Stories na foto do Planejar: quem entra, em que ordem, e o que ele diz.
//
// Erra em silêncio do mesmo jeito que a grade: um Story que some do anel não quebra nada, só deixa
// de ser visto — e um que entra sem dever (de outra conta, um Reel, um cancelado) faz o anel dizer
// que tem algo saindo quando não tem.

const AGORA = Date.parse('2026-12-18T12:00:00Z');
const h = (horas: number) => new Date(AGORA + horas * 3_600_000).toISOString();

function target(over: Partial<Target> = {}): Target {
  return {
    id: 't1',
    platform: 'instagram',
    account_id: 'a1',
    account_name: 'conta',
    status: 'queued' as PostStatus,
    caption_override: null,
    options: { format: 'story' },
    external_url: null,
    external_post_id: null,
    attempt_count: 0,
    last_error: null,
    published_at: null,
    updated_at: h(-1),
    media: [],
    ...over,
  };
}

function post(id: string, at: string, t: Partial<Target> = {}): Post {
  return { id, title: null, body: null, scheduled_for: at, created_at: at, tag: null, targets: [target({ id: `t-${id}`, ...t })] } as Post;
}

describe('montarAnel — quem entra', () => {
  it('só Story desta conta, dentro da janela de 24h pra cada lado', () => {
    const anel = montarAnel(
      [
        post('fila', h(3)),
        post('outra-conta', h(3), { account_id: 'a2' }),
        post('reel', h(3), { options: { format: 'reel' } }),
        post('cancelado', h(3), { status: 'canceled' }),
        post('longe', h(30)),
        post('antigo', h(-30), { status: 'failed' }),
        // Post anterior ao seletor de formato: `as_story` sem `format` também é Story.
        post('legado', h(4), { options: { as_story: true } }),
      ],
      'a1',
      AGORA
    );
    expect(anel.quadros.map((q) => q.post.id)).toEqual(['fila', 'legado']);
  });

  it('publicado conta enquanto está no ar (24h depois de SAIR, não do horário marcado)', () => {
    const anel = montarAnel(
      [
        // Marcado há 30h, mas só saiu há 20h (esperou a vez numa sequência): ainda está no ar.
        post('saiu-tarde', h(-30), { status: 'published', published_at: h(-20) }),
        post('expirou', h(-26), { status: 'published', published_at: h(-25) }),
      ],
      'a1',
      AGORA
    );
    expect(anel.quadros.map((q) => q.post.id)).toEqual(['saiu-tarde']);
    expect(anel.estado).toBe('no_ar');
  });

  it('ordena pela hora em que sai, que é a ordem da sequência', () => {
    const anel = montarAnel([post('c', h(3)), post('a', h(1)), post('b', h(2))], 'a1', AGORA);
    expect(anel.quadros.map((q) => q.post.id)).toEqual(['a', 'b', 'c']);
    expect(anel.proximo).toBe(h(1));
  });
});

describe('montarAnel — o estado do anel inteiro', () => {
  it('falha prevalece sobre fila, que prevalece sobre rascunho, que prevalece sobre no ar', () => {
    const no_ar = post('no-ar', h(-2), { status: 'published', published_at: h(-2) });
    const rascunho = post('rascunho', h(2), { status: 'draft' });
    const fila = post('fila', h(3));
    const falhou = post('falhou', h(-1), { status: 'ambiguous' });
    expect(montarAnel([no_ar], 'a1', AGORA).estado).toBe('no_ar');
    expect(montarAnel([no_ar, rascunho], 'a1', AGORA).estado).toBe('rascunho');
    expect(montarAnel([no_ar, rascunho, fila], 'a1', AGORA).estado).toBe('fila');
    expect(montarAnel([no_ar, rascunho, fila, falhou], 'a1', AGORA).estado).toBe('falhou');
    expect(montarAnel([], 'a1', AGORA).estado).toBe('nenhum');
  });

  it('o "eu posto no app" na fila é fila: vai sair, só que pela sua mão', () => {
    const anel = montarAnel([post('lembrete', h(1), { options: { format: 'story', lembrete: true } })], 'a1', AGORA);
    expect(anel.estado).toBe('fila');
  });
});

describe('fundoDoAnel', () => {
  it('sem Story, sem anel', () => {
    expect(fundoDoAnel(montarAnel([], 'a1', AGORA))).toBeUndefined();
  });

  it('um arco por quadro, cada um na cor do seu estado — e só tokens, nunca hex', () => {
    const fundo = fundoDoAnel(
      montarAnel(
        [post('1', h(-2), { status: 'published', published_at: h(-2) }), post('2', h(1)), post('3', h(2), { status: 'failed' })],
        'a1',
        AGORA
      )
    )!;
    expect(fundo.startsWith('conic-gradient(')).toBe(true);
    // Na ordem: o que saiu (cinza), o da fila (roxo), o que falhou (vermelho).
    const cores = [...fundo.matchAll(/var\(--(border|brand|destructive)\)/g)].map((m) => m[1]);
    expect(cores).toEqual(['border', 'brand', 'destructive']);
    expect(fundo).not.toMatch(/#[0-9a-f]{3,6}/i);
  });

  it('só rascunho é tracejado, como o rascunho no resto do app', () => {
    expect(fundoDoAnel(montarAnel([post('r', h(2), { status: 'draft' })], 'a1', AGORA))).toMatch(/^repeating-conic-gradient/);
  });

  it(`acima de ${ARCOS_MAX} quadros o anel vira contínuo na cor do estado`, () => {
    const muitos = Array.from({ length: ARCOS_MAX + 1 }, (_, i) => post(`p${i}`, h(1 + i / 60)));
    expect(fundoDoAnel(montarAnel(muitos, 'a1', AGORA))).toBe('var(--brand)');
  });
});

describe('rotuloDoAnel — a cor nunca é o único sinal', () => {
  const quando = (iso: string) => `[${iso}]`;

  it('sem Story, a foto é a porta do criar', () => {
    expect(rotuloDoAnel(montarAnel([], 'a1', AGORA), '@conta', quando)).toBe('Criar para @conta');
  });

  it('diz o que falhou primeiro, depois a fila com o próximo horário', () => {
    const anel = montarAnel(
      [post('f', h(-1), { status: 'failed' }), post('a', h(1)), post('b', h(2)), post('r', h(3), { status: 'draft' })],
      'a1',
      AGORA
    );
    expect(rotuloDoAnel(anel, '@conta', quando)).toBe(
      `Ver Stories de @conta: 1 Story falhou, 2 na fila, o próximo sai [${h(1)}], 1 rascunho`
    );
  });
});
