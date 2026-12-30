// Layout: várias fotos num Story só, montadas em 9:16 no navegador antes de subir.
//
// É o "Layout" da câmera de Story do app (grade de até 6 fotos), e se chama assim aqui pelo mesmo
// motivo: quem já usa o Instagram reconhece a ferramenta pelo nome, pelo ícone e pelos modelos. O
// nome "Colagem" ficou de fora de propósito — no app, Colagem é OUTRA ferramenta (animada, 5+ fotos),
// e quem a conhece esperaria aquilo. O código guarda o nome antigo (colagem.ts, CollageDialog).
//
// Montado aqui pelo mesmo motivo da foto inteira com degradê (ver storyImage): a API publica um
// arquivo por Story e não monta nada, então o quadro sai pronto daqui e a prévia mostra exatamente o
// que sobe. Só foto — juntar vídeos exigiria gerar um vídeo novo no navegador, e isso ainda não é
// confiável no iPhone.
//
// A geometria fica aqui, sem DOM, porque é ela que erra em silêncio: a mesma janela de recorte serve
// pra desenhar a caixa no editor e pra montar o arquivo, e se as duas contas divergissem a prévia
// prometeria uma coisa e subiria outra.

import { STORY_H, STORY_W } from './storyImage';

// Como o arquivo que o app grava: as fotos ENCOSTADAS, de borda a borda, sem linha entre elas, sem
// moldura e sem cor de fundo. (A câmera do app mostra uma linha fina enquanto se monta, e o editor
// daqui também; ela é guia, não sai no Story.)

export interface Caixa {
  x: number;
  y: number;
  w: number;
  h: number;
}

function grade(linhas: number, colunas: number): Caixa[] {
  const w = STORY_W / colunas;
  const h = STORY_H / linhas;
  const caixas: Caixa[] = [];
  for (let l = 0; l < linhas; l++) {
    for (let c = 0; c < colunas; c++) {
      // Arredondar as duas bordas (e não a largura) é o que garante que uma caixa começa exatamente
      // onde a vizinha acaba: nem fresta de 1px, nem sobreposição.
      const x = Math.round(c * w);
      const y = Math.round(l * h);
      caixas.push({ x, y, w: Math.round((c + 1) * w) - x, h: Math.round((l + 1) * h) - y });
    }
  }
  return caixas;
}

/** Uma em cima, da largura toda, e duas embaixo — meio a meio na altura, como o ícone do app desenha. */
function umEmCimaDoisEmbaixo(): Caixa[] {
  const [topo] = grade(2, 1);
  const [, , esq, dir] = grade(2, 2);
  return [topo, esq, dir];
}

/**
 * Os modelos do Layout do app, NA ORDEM em que a paleta dele os mostra (duas colunas, lidas linha a
 * linha): 4, 2 empilhadas, 3 em linhas, 1 + 2, 6, 2 lado a lado. Mesma ordem pra quem procura pela
 * posição achar onde já sabe que está.
 */
export const LAYOUTS = [
  { id: 'quatro', rotulo: '4 fotos, em grade', caixas: grade(2, 2) },
  { id: 'dupla', rotulo: '2 fotos, uma em cima da outra', caixas: grade(2, 1) },
  { id: 'linhas3', rotulo: '3 fotos, uma embaixo da outra', caixas: grade(3, 1) },
  { id: 'um_dois', rotulo: '3 fotos, uma em cima e duas embaixo', caixas: umEmCimaDoisEmbaixo() },
  { id: 'seis', rotulo: '6 fotos, em grade', caixas: grade(3, 2) },
  { id: 'lado', rotulo: '2 fotos, lado a lado', caixas: grade(1, 2) },
] as const;

export type LayoutId = (typeof LAYOUTS)[number]['id'];

export function caixasDe(layout: LayoutId): readonly Caixa[] {
  return LAYOUTS.find((l) => l.id === layout)!.caixas;
}

/**
 * O layout que abre o editor: o maior que as fotos escolhidas enchem sem sobrar caixa vazia. Com
 * cinco fotos abre o de quatro, e a quinta continua como Story separado — caixa vazia travaria o
 * "Usar este layout" até a pessoa achar outra foto. (O app abre sempre no de quatro, mas lá se
 * começa pela câmera; aqui as fotos já foram escolhidas e o número delas diz o modelo.) Com uma foto só abre o de duas, pra completar.
 */
export function layoutPadrao(fotos: number): LayoutId {
  if (fotos >= 6) return 'seis';
  if (fotos >= 4) return 'quatro';
  if (fotos === 3) return 'um_dois';
  return 'dupla';
}

/**
 * Como a foto está posta na caixa: o ponto da foto que fica no centro (em fração da largura e da
 * altura, 0,5 = meio) e o quanto se aproximou (1 = só o suficiente pra cobrir a caixa).
 *
 * Em fração e não em pixels da tela pra sobreviver a três coisas que mudam o tamanho em pixels: a
 * caixa trocar de forma (outro layout), a foto trocar de caixa, e a tela do editor ser menor que o
 * arquivo que sai.
 */
export interface Ajuste {
  cx: number;
  cy: number;
  zoom: number;
}

export const AJUSTE_PADRAO: Ajuste = { cx: 0.5, cy: 0.5, zoom: 1 };
export const ZOOM_MAX = 3;

/**
 * O pedaço da foto que aparece na caixa, em pixels da foto. A foto sempre COBRE a caixa (nunca
 * sobra borda dentro dela), e o centro é empurrado pra dentro quando a janela passaria da borda.
 */
export function janela(fotoW: number, fotoH: number, caixaW: number, caixaH: number, ajuste: Ajuste) {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, ajuste.zoom));
  const escala = Math.max(caixaW / fotoW, caixaH / fotoH) * zoom;
  const sw = Math.min(fotoW, caixaW / escala);
  const sh = Math.min(fotoH, caixaH / escala);
  const sx = Math.min(fotoW - sw, Math.max(0, ajuste.cx * fotoW - sw / 2));
  const sy = Math.min(fotoH - sh, Math.max(0, ajuste.cy * fotoH - sh / 2));
  return { sx, sy, sw, sh };
}

/** O ajuste trazido pra dentro do possível: zoom entre 1 e o máximo, e o centro sem passar da borda. */
export function prender(ajuste: Ajuste, fotoW: number, fotoH: number, caixaW: number, caixaH: number): Ajuste {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, ajuste.zoom));
  const { sx, sy, sw, sh } = janela(fotoW, fotoH, caixaW, caixaH, { ...ajuste, zoom });
  return { cx: (sx + sw / 2) / fotoW, cy: (sy + sh / 2) / fotoH, zoom };
}

/**
 * Arrastar a foto dentro da caixa. `dx`/`dy` são o deslocamento do dedo em fração da caixa (meia
 * caixa pra direita = 0,5): a foto anda junto com o dedo, então o centro anda pro lado contrário.
 */
export function arrastar(
  ajuste: Ajuste,
  dx: number,
  dy: number,
  fotoW: number,
  fotoH: number,
  caixaW: number,
  caixaH: number
): Ajuste {
  const { sw, sh } = janela(fotoW, fotoH, caixaW, caixaH, ajuste);
  return prender(
    { ...ajuste, cx: ajuste.cx - (dx * sw) / fotoW, cy: ajuste.cy - (dy * sh) / fotoH },
    fotoW,
    fotoH,
    caixaW,
    caixaH
  );
}

export interface FotoDaColagem {
  file: File;
  width: number;
  height: number;
}

/** Monta o quadro 1080×1920 em JPEG — o único formato de imagem que a publicação do Instagram aceita. */
export async function comporColagem(
  layout: LayoutId,
  fotos: readonly FotoDaColagem[],
  ajustes: readonly Ajuste[]
): Promise<File> {
  const caixas = caixasDe(layout);
  const canvas = document.createElement('canvas');
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador não deixou montar o layout.');
  ctx.imageSmoothingQuality = 'high';

  for (let i = 0; i < caixas.length; i++) {
    const foto = fotos[i];
    if (!foto) throw new Error('Falta foto numa das caixas.');
    const bitmap = await createImageBitmap(foto.file);
    try {
      // As medidas do próprio bitmap, não as guardadas: são elas que o drawImage usa, e assim uma foto
      // com a rotação do celular gravada à parte não sai esticada.
      const c = caixas[i];
      const { sx, sy, sw, sh } = janela(bitmap.width, bitmap.height, c.w, c.h, ajustes[i] ?? AJUSTE_PADRAO);
      ctx.drawImage(bitmap, sx, sy, sw, sh, c.x, c.y, c.w, c.h);
    } finally {
      bitmap.close();
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Não deu pra gerar o layout.');
  return new File([blob], `layout-${caixas.length}-fotos.jpg`, { type: 'image/jpeg' });
}
