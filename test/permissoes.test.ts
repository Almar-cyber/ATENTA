import { describe, expect, it } from 'vitest';
import { buildAuthUrl, OAUTH_PLATFORMS } from '../src/lib/oauth-urls.js';
import { PLATFORMS } from '../web/src/lib/platforms';
import { EXPLICACOES, REDE_DE_CONEXAO } from '../web/src/lib/permissoes';

// Nenhuma permissão sem explicação na tela, e nenhuma explicação de permissão que não se pede. Quem
// acrescentar um escopo em oauth-urls.ts descobre aqui que falta dizer pra que ele serve.

function escoposPedidos(rede: (typeof OAUTH_PLATFORMS)[number]): string[] {
  const url = new URL(buildAuthUrl(rede, { clientId: 'c', redirectUri: 'https://x.test/cb', state: 's' }));
  return (url.searchParams.get('scope') ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((e) => e.replace('https://www.googleapis.com/auth/', ''))
    .sort();
}

describe('o que se explica antes de conectar', () => {
  it.each(OAUTH_PLATFORMS.map((r) => [r]))('%s: explica exatamente os escopos que pede', (rede) => {
    const explicados = EXPLICACOES[rede].acessos.flatMap((a) => a.escopos).sort();
    expect(explicados).toEqual(escoposPedidos(rede));
  });

  it('toda rede da tela leva a uma explicação', () => {
    for (const p of PLATFORMS) expect(EXPLICACOES[REDE_DE_CONEXAO[p]].precisa.length).toBeGreaterThan(0);
  });

  it('Instagram vem primeiro', () => {
    expect(PLATFORMS[0]).toBe('instagram');
    expect([...PLATFORMS].sort()).toEqual(['facebook', 'instagram', 'linkedin', 'pinterest', 'tiktok', 'youtube']);
  });
});
