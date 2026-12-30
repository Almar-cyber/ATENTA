// A geometria do arrastar, separada do gesto (`usePressDrag`) pra poder ser testada sem navegador.
//
// Os LUGARES são medidos uma vez, quando a peça é pega, e não mudam até ela ser solta: as peças deslizam
// entre eles. Perguntar "quem está embaixo do dedo?" com as peças em movimento faria a vizinha que acabou
// de abrir espaço voltar pra baixo do dedo e desfazer a troca, num vaivém sem fim.

export interface Caixa {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Em que lugar o ponto cai, ou -1 fora de todos (o vão entre duas peças, a tela em volta). */
export function lugarEm(lugares: Caixa[], x: number, y: number): number {
  return lugares.findIndex((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);
}

/** Pra que posição vai a peça `i` quando a de `de` passa pra `pra`. É o `moveItem` visto de cada peça. */
export function posicaoDepois(i: number, de: number, pra: number): number {
  if (i === de) return pra;
  if (de < i && i <= pra) return i - 1;
  if (pra <= i && i < de) return i + 1;
  return i;
}

/** Perto desta distância da borda, a lista rola sozinha. */
const BORDA_PX = 56;
const ROLAGEM_MAX_PX = 14;

/**
 * Quanto rolar neste quadro: negativo pra cima, positivo pra baixo, 0 fora das bordas. Cresce quanto mais
 * perto da borda. Só rola se há lugar escondido daquele lado (`primeiro` e `ultimo` são onde os lugares
 * começam e terminam, nas mesmas coordenadas da janela visível).
 */
export function passoDeRolagem(p: number, inicio: number, fim: number, primeiro: number, ultimo: number): number {
  const forca = (distancia: number) => Math.min(1, 1 - distancia / BORDA_PX) * ROLAGEM_MAX_PX;
  if (ultimo > fim && fim - p < BORDA_PX) return forca(fim - p);
  if (primeiro < inicio && p - inicio < BORDA_PX) return -forca(p - inicio);
  return 0;
}
