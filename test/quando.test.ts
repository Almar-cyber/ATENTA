import { describe, expect, it } from 'vitest';
import { oQueAconteceAoExcluir } from '../web/src/lib/excluirPost';
import { buildTiles } from '../web/src/lib/gridTiles';
import { precisaDeData, quandoDoPost } from '../web/src/lib/quando';
import { montarAnel } from '../web/src/lib/storyRing';
import type { Post, Target } from '../web/src/lib/types';

// O lado do navegador do rascunho sem data: nenhuma tela pode escrever a reserva (ano 9026) como se
// fosse uma data, e "p/ fila" precisa saber quando perguntar.

const RESERVA = '9026-12-28T10:00:00.000Z';
const AGORA = Date.parse('2026-12-28T12:00:00.000Z');

function post(p: Partial<Post> = {}, t: Partial<Target> = {}): Post {
  const target = {
    id: 't-1',
    platform: 'instagram',
    account_id: 'a-1',
    account_name: 'conta',
    status: 'draft',
    caption_override: null,
    options: { format: 'post' },
    external_url: null,
    external_post_id: null,
    media: [],
    ...t,
  } as unknown as Target;
  return { id: 'p-1', title: null, body: 'oi', scheduled_for: RESERVA, sem_data: true, created_at: '', tag: null, targets: [target], ...p };
}

describe('quando', () => {
  it('sem data não mostra a reserva', () => {
    expect(quandoDoPost(post())).toBe('Sem data');
    expect(quandoDoPost(post({ sem_data: false, scheduled_for: '2026-12-31T18:30:00.000Z' }))).toContain('/12/2026');
  });

  it('pergunta a hora de quem não tem data e de quem a data já passou', () => {
    expect(precisaDeData(post(), AGORA)).toBe(true);
    expect(precisaDeData(post({ sem_data: false, scheduled_for: '2026-12-28T11:59:00.000Z' }), AGORA)).toBe(true);
    expect(precisaDeData(post({ sem_data: false, scheduled_for: '2026-12-28T12:01:00.000Z' }), AGORA)).toBe(false);
  });

  it('fica fora da grade do Planejar e do anel de Stories', () => {
    expect(buildTiles([post()], [], [])).toHaveLength(0);
    expect(montarAnel([post({}, { options: { format: 'story' } })], 'a-1', AGORA).quadros).toHaveLength(0);
  });
});

describe('o que a confirmação de excluir diz', () => {
  const texto = (t: Partial<Target>, p: Partial<Post> = {}) => {
    const alvo = post(p, t);
    return oQueAconteceAoExcluir(alvo, alvo.targets[0]).join(' ');
  };

  it('publicado: continua na rede, e dá pra trazer de volta', () => {
    const t = texto({ status: 'published', external_post_id: 'ig-1' });
    expect(t).toContain('continua publicado no Instagram');
    expect(t).toContain('Importar histórico');
  });

  it('publicado numa rede sem importação não promete a volta', () => {
    expect(texto({ status: 'published', platform: 'linkedin', external_post_id: 'li-1' })).not.toContain('Importar');
  });

  it('o que nunca saiu não fala em continuar na rede', () => {
    for (const status of ['draft', 'queued', 'failed', 'canceled'] as const) {
      expect(texto({ status })).not.toContain('continua publicado');
      expect(texto({ status })).toMatch(/não tem volta/i);
    }
  });

  it('indefinido manda conferir antes', () => {
    expect(texto({ status: 'ambiguous' })).toContain('Confira no Instagram antes');
  });
});
