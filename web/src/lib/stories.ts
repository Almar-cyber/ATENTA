import { createPost, uploadMedia } from './api';
import type { CreatePostPayload } from './api';
import { fmtBytes, fmtDuration, isoToLocalInput } from './format';
import { INSTAGRAM_STORY_VIDEO_LIMITS, isVideoMime } from './platforms';
import type { QueuedMedia } from './types';

// O que o compositor de post e o editor de Story fazem IGUAL — e que não pode divergir entre os
// dois: subir a fila de mídia e transformar uma fila de arquivos numa sequência de Stories.

/** Intervalo entre os Stories de uma sequência. O espaçamento dá a ordem no perfil, mas quem a
 *  GARANTE é o id da sequência: o servidor só publica um quadro depois que o anterior saiu. */
export const STORY_GAP_MINUTES = 1;

export interface ProgressoUpload {
  /** Qual arquivo está subindo (1 = o primeiro a enviar). */
  atual: number;
  /** Quantos precisam subir — os que já têm `assetId` vieram do R2 e não sobem de novo. */
  total: number;
  /** Quanto do arquivo atual já foi. */
  fracao: number;
}

/**
 * Sobe o que ainda não está no R2 e devolve os ids de mídia na ordem da fila.
 *
 * O progresso existe porque, sem ele, o botão ficava em "Agendando..." parado durante todo o upload:
 * num vídeo de um minuto isso é tempo bastante pra parecer travado e a pessoa recarregar a página —
 * o que aí sim aborta o envio.
 */
export async function subirFila(fila: QueuedMedia[], onProgresso?: (p: ProgressoUpload) => void): Promise<string[]> {
  const ids: string[] = [];
  const total = fila.filter((i) => !i.assetId && i.file).length;
  let enviados = 0;
  for (const item of fila) {
    if (item.assetId) ids.push(item.assetId);
    else if (item.file) {
      const meta = { duration_seconds: item.duration_seconds, width: item.width, height: item.height };
      const atual = enviados + 1;
      ids.push((await uploadMedia(item.file, meta, (fracao) => onProgresso?.({ atual, total, fracao }))).id);
      enviados++;
    }
  }
  return ids;
}

/**
 * Uma sequência de Stories: a API da Meta publica UM arquivo por Story (não existe Story em
 * carrossel), então cada arquivo vira um post próprio, espaçado de `STORY_GAP_MINUTES`, todos com o
 * mesmo id de sequência. Com um arquivo só, é um post só.
 */
export async function criarSequenciaDeStories({
  base,
  contas,
  midias,
  inicio,
}: {
  base: Omit<CreatePostPayload, 'scheduled_for' | 'target_account_ids' | 'media_asset_ids'>;
  contas: string[];
  midias: string[];
  /** Quando sai o primeiro, em ms. `null` só em rascunho: a sequência fica sem data, e a ordem dela é
   *  a de criação (por isso um de cada vez, e não em paralelo). */
  inicio: number | null;
}): Promise<void> {
  // Um Story só não é sequência: sai sem o id, como sempre saiu pelo compositor.
  const sequencia = midias.length > 1 ? crypto.randomUUID() : undefined;
  for (let i = 0; i < midias.length; i++) {
    await createPost({
      ...base,
      instagram_format: 'story',
      scheduled_for: inicio === null ? undefined : new Date(inicio + i * STORY_GAP_MINUTES * 60_000).toISOString(),
      target_account_ids: contas,
      media_asset_ids: [midias[i]],
      instagram_story_sequence: sequencia,
    });
  }
}

/**
 * O que impede ESTE arquivo de sair como Story, no texto que diz o que fazer. Espelho do `validate()`
 * do adapter do Instagram — que continua sendo a autoridade e recusa do mesmo jeito na criação.
 * `null` = nada a dizer (ou a duração ainda não foi lida: aí quem decide é o servidor).
 */
export function problemaDoStory(item: QueuedMedia): string | null {
  if (!isVideoMime(item.mime_type)) return null;
  const { minDurationSeconds, maxDurationSeconds, maxSizeBytes } = INSTAGRAM_STORY_VIDEO_LIMITS;
  const dur = item.duration_seconds;
  if (dur != null && maxDurationSeconds != null && dur > maxDurationSeconds) {
    return `Corte o vídeo para no máximo ${fmtDuration(maxDurationSeconds)}`;
  }
  if (dur != null && minDurationSeconds != null && dur < minDurationSeconds) {
    return `Use um vídeo de pelo menos ${fmtDuration(minDurationSeconds)}`;
  }
  const size = item.file?.size;
  if (size != null && maxSizeBytes != null && size > maxSizeBytes) {
    return `Comprima o vídeo para menos de ${fmtBytes(maxSizeBytes)}`;
  }
  return null;
}

/** Uma hora redonda a `dias` de `agora`, no formato do `<input type=datetime-local>`. */
export function horaLocal(agora: Date, dias: number, hora: number): string {
  const d = new Date(agora);
  d.setDate(d.getDate() + dias);
  d.setHours(hora, 0, 0, 0);
  return isoToLocalInput(d.toISOString());
}

/**
 * Os atalhos de "Quando sai" do editor de Story, além do Agora. "Hoje 18:00" só enquanto faltar
 * mais de 15 minutos — depois disso ele seria quase o Agora, e no lugar dele entra o fim de tarde de
 * amanhã. Sempre dois, pra a fileira não mudar de tamanho conforme a hora do dia.
 */
export function atalhosDeQuando(agora: Date): { rotulo: string; local: string }[] {
  const hoje18 = horaLocal(agora, 0, 18);
  const falta = new Date(hoje18).getTime() - agora.getTime();
  return falta > 15 * 60_000
    ? [
        { rotulo: 'Hoje 18:00', local: hoje18 },
        { rotulo: 'Amanhã 9:00', local: horaLocal(agora, 1, 9) },
      ]
    : [
        { rotulo: 'Amanhã 9:00', local: horaLocal(agora, 1, 9) },
        { rotulo: 'Amanhã 18:00', local: horaLocal(agora, 1, 18) },
      ];
}
