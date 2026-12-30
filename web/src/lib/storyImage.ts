// A foto do Story montada em 9:16 ANTES de subir, pra o que se vê na prévia ser o que sai.
//
// Duas razões, as duas da documentação da Meta:
// - **JPEG é o único formato de imagem que a API de publicação aceita.** PNG passa no upload (é um
//   formato que outras redes aceitam) e só seria recusado na hora de publicar. Aqui ele vira JPEG.
// - **O que a API faz com foto fora de 9:16 não está documentado.** A Meta só recomenda 9:16 "pra
//   evitar corte ou espaço em branco", e agendadores relatam corte. O app, ao contrário, mostra a
//   foto INTEIRA sobre um degradê tirado das cores dela. Montando esse quadro aqui, a peça sai como
//   no app e não depende de um comportamento que ninguém promete.
//
// Quem quiser a foto preenchendo a tela usa o Enquadrar (o recorte), como pinçar pra aumentar no app.

/** Medida do Story que a Meta recomenda. */
export const STORY_W = 1080;
export const STORY_H = 1920;

/** Onde a foto inteira fica dentro do quadro: o maior tamanho que cabe, centralizado. */
export function encaixeInteiro(w: number, h: number, W = STORY_W, H = STORY_H) {
  const escala = Math.min(W / w, H / h);
  const dw = Math.round(w * escala);
  const dh = Math.round(h * escala);
  return { dx: Math.round((W - dw) / 2), dy: Math.round((H - dh) / 2), dw, dh };
}

/** A foto já é 9:16 (com a mesma folga de 2% do resto do app). */
export function eh916(w?: number, h?: number): boolean {
  return !!w && !!h && Math.abs(w / h - 9 / 16) <= 0.02;
}

function carregar(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Não deu pra ler ${file.name}`));
    };
    img.src = url;
  });
}

/** A cor média de uma faixa da imagem — reduzir pra poucos pixels já tira a média. */
function corMedia(img: HTMLImageElement, faixa: 'topo' | 'base'): string {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 'rgb(0,0,0)';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, 4, 4);
  const linha = ctx.getImageData(0, faixa === 'topo' ? 0 : 3, 4, 1).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < 16; i += 4) {
    r += linha[i];
    g += linha[i + 1];
    b += linha[i + 2];
  }
  return `rgb(${Math.round(r / 4)},${Math.round(g / 4)},${Math.round(b / 4)})`;
}

function emJpeg(canvas: HTMLCanvasElement, nome: string): Promise<File> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(new File([blob], nome, { type: 'image/jpeg' })) : reject(new Error('Não deu pra gerar a imagem'))),
      'image/jpeg',
      0.92
    )
  );
}

function nomeJpeg(file: File, sufixo: string): string {
  return file.name.replace(/\.[^.]+$/, '') + `${sufixo}.jpg`;
}

/**
 * A foto inteira num quadro 9:16, com o degradê do app atrás (a cor do topo da foto em cima, a da
 * base embaixo). Já é JPEG.
 */
export async function fotoInteira(file: File): Promise<File> {
  const img = await carregar(file);
  const canvas = document.createElement('canvas');
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador não monta imagens');
  const degrade = ctx.createLinearGradient(0, 0, 0, STORY_H);
  degrade.addColorStop(0, corMedia(img, 'topo'));
  degrade.addColorStop(1, corMedia(img, 'base'));
  ctx.fillStyle = degrade;
  ctx.fillRect(0, 0, STORY_W, STORY_H);
  const { dx, dy, dw, dh } = encaixeInteiro(img.naturalWidth, img.naturalHeight);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, dw, dh);
  return emJpeg(canvas, nomeJpeg(file, '-story'));
}

/** PNG que já é 9:16: só troca o formato. Fundo branco por baixo, que é o que a transparência vira em JPEG. */
async function pngParaJpeg(file: File): Promise<File> {
  const img = await carregar(file);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador não monta imagens');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return emJpeg(canvas, nomeJpeg(file, ''));
}

/**
 * O arquivo que sobe pra esta foto, ou `null` quando a original já serve (JPEG em 9:16).
 */
export async function prepararFoto(file: File, w?: number, h?: number): Promise<File | null> {
  if (!file.type.startsWith('image/')) return null;
  if (eh916(w, h)) return file.type === 'image/jpeg' ? null : pngParaJpeg(file);
  return fotoInteira(file);
}
