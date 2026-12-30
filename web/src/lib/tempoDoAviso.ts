// Quanto tempo um aviso passageiro fica na tela.
//
// Era 4 segundos pra qualquer texto, "Excluído." ou uma frase de vinte palavras. O piso e o teto vêm das
// recomendações pra esse tipo de aviso: abaixo de 6s quem lê devagar ou olhou pro lado não vê, e acima de
// 10s ele deixa de ser um recado e vira um obstáculo. Entre os dois, quem manda é o tamanho do texto: o
// tempo de notar que ele apareceu mais o de ler a 150 palavras por minuto.

const PISO_S = 6;
const TETO_S = 10;
const NOTAR_S = 3;
const PALAVRAS_POR_S = 2.5;

/** Em milissegundos. `comAcao` (o Desfazer) vai direto pro teto: além de ler, a pessoa tem que decidir. */
export function tempoDoAviso(texto: string, comAcao = false): number {
  if (comAcao) return TETO_S * 1000;
  const palavras = texto.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(TETO_S, Math.max(PISO_S, NOTAR_S + palavras / PALAVRAS_POR_S)) * 1000;
}
