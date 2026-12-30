import { toast } from 'sonner';
import { tempoDoAviso } from './tempoDoAviso';

// O ÚNICO jeito de mostrar um aviso passageiro. Ninguém importa o `toast` do sonner direto: é aqui que
// moram as três regras, e cada chamada solta as quebrava de um jeito.
//
//  1. UM POR VEZ. O novo tira o anterior. Empilhados, três avisos iguais cobriam o topo do perfil no
//     celular, e nenhum dos de baixo dava pra ler.
//  2. O TEMPO É O DO TEXTO (`tempoDoAviso`), entre 6 e 10 segundos.
//  3. ERRO NÃO SOME SOZINHO. Fica até a pessoa fechar, ou até outro aviso tomar o lugar: um erro que some
//     é um erro que ninguém viu, e a pessoa segue achando que deu certo.
//
// ANTES DE USAR, pergunte se a tela já não mostra o resultado. A peça que mudou de lugar na grade, o editor
// que abriu preenchido e o item que sumiu da lista não precisam de uma frase dizendo a mesma coisa. E erro
// de formulário não é aviso: fica no formulário, junto do botão (`InlineAlert`). Embaixo da tela ele taparia
// o próprio botão, ou ficaria atrás do teclado do celular.

interface Opcoes {
  /** Segunda linha, quando o que aconteceu tem uma consequência que não é óbvia. */
  detalhe?: string;
  acao?: { rotulo: string; aoTocar: () => void };
}

const ANDAMENTO = 'andamento';

function passageiro(mostrar: typeof toast.success, texto: string, { detalhe, acao }: Opcoes = {}) {
  toast.dismiss();
  mostrar(texto, {
    description: detalhe,
    action: acao && { label: acao.rotulo, onClick: acao.aoTocar },
    duration: tempoDoAviso(detalhe ? `${texto} ${detalhe}` : texto, !!acao),
  });
}

export const aviso = {
  ok: (texto: string, opcoes?: Opcoes) => passageiro(toast.success, texto, opcoes),

  /** `fica`: instrução longa demais pra dez segundos, que a pessoa fecha quando terminar de ler. */
  info(texto: string, { fica = false }: { fica?: boolean } = {}) {
    if (!fica) return passageiro(toast.info, texto);
    toast.dismiss();
    toast.info(texto, { duration: Infinity, closeButton: true });
  },

  /** Aceita o que veio num `catch`. */
  erro(erro: unknown) {
    toast.dismiss();
    toast.error(textoDoErro(erro), { duration: Infinity, closeButton: true });
  },

  /** Algo demorado, passo a passo: chamar de novo troca o texto. Termina com `ok` ou `erro`. */
  andamento(texto: string) {
    toast.loading(texto, { id: ANDAMENTO });
  },
};

/** O que dizer de um `catch`, aqui ou num `InlineAlert`. */
export function textoDoErro(erro: unknown, padrao?: string): string {
  if (erro instanceof Error && erro.message) return erro.message;
  if (typeof erro === 'string' && erro) return erro;
  return padrao ?? 'Não deu certo. Tente de novo.';
}
