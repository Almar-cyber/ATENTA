import { describe, expect, it } from 'vitest';
import { primeirosPassos } from '../web/src/lib/primeirosPassos';
import type { Account } from '../web/src/lib/types';

const conta = (status: Account['status']) => ({ status });
const atual = (passos: ReturnType<typeof primeirosPassos>) => passos?.filter((p) => p.atual).map((p) => p.id);

describe('primeiros passos do Painel', () => {
  it('conta nova: o primeiro já vem feito e o próximo é conectar', () => {
    const passos = primeirosPassos([], false);
    expect(passos?.map((p) => p.feito)).toEqual([true, false, false]);
    expect(atual(passos)).toEqual(['conectar']);
  });

  it('com rede e sem post: o próximo é agendar', () => {
    expect(atual(primeirosPassos([conta('active')], false))).toEqual(['agendar']);
  });

  it('some quando não falta nada', () => {
    expect(primeirosPassos([conta('active')], true)).toBeNull();
  });

  it('conta que caiu conta como conectada: quem chama pra reconectar é a pendência', () => {
    expect(primeirosPassos([conta('needs_reauth')], true)).toBeNull();
  });

  it('conta desconectada não conta, e quem já agendou volta só ao passo de conectar', () => {
    const passos = primeirosPassos([conta('disabled')], true);
    expect(atual(passos)).toEqual(['conectar']);
    expect(passos?.find((p) => p.id === 'agendar')?.feito).toBe(true);
  });
});
