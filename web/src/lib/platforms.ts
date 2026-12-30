import type { Platform, PostStatus } from './types';

// A ordem em que as redes aparecem em Conexões. Instagram primeiro: é onde o ATENTA entrega mais (a
// grade do Planejar, o Story, os números), e é por ele que a pessoa costuma chegar.
export const PLATFORMS: Platform[] = ['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'pinterest'];

export const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
};

export const PLATFORM_COLORS: Record<Platform, string> = {
  youtube: '#FF0000',
  linkedin: '#0A66C2',
  instagram: '#E1306C',
  facebook: '#1877F2',
  pinterest: '#E60023',
  tiktok: '#111827',
};

export const PLATFORM_CAPTION_LIMITS: Partial<Record<Platform, number>> = {
  facebook: 5000,
  instagram: 2200,
  linkedin: 3000,
  pinterest: 500,
  tiktok: 2200,
  youtube: 5000,
};

// Max media items per post, mirroring each adapter's validate() on the Worker.
export const PLATFORM_MEDIA_MAX: Record<Platform, number> = {
  instagram: 10,
  facebook: 10,
  linkedin: 20,
  pinterest: 5,
  youtube: 1,
  tiktok: 1,
};

// Platforms that require media, and whether that media must be video.
export const PLATFORM_REQUIRES_MEDIA: Partial<Record<Platform, 'vídeo' | 'mídia'>> = {
  youtube: 'vídeo',
  tiktok: 'vídeo',
  instagram: 'mídia',
  pinterest: 'mídia',
};

// Only Instagram allows video mixed with images in a carousel; the rest are image-only.
export const PLATFORM_MULTI_IMAGE_ONLY: Partial<Record<Platform, boolean>> = {
  facebook: true,
  linkedin: true,
  pinterest: true,
};

export type PreviewShape = 'square' | 'story' | 'wide' | 'tall';
/**
 * A faixa de proporção que o FEED da rede aceita (largura ÷ altura).
 *
 * Serve pra pré-visualização seguir o arquivo de verdade em vez de encaixá-lo numa forma fixa: uma
 * foto deitada publicada no Facebook aparece deitada, que é como ela vai sair. Sem isto, todo post
 * de feed era desenhado quadrado e a tela mentia sobre o resultado.
 *
 * Quem NÃO está aqui tem proporção cravada pela própria rede (Reel, Story, Short, TikTok são 9:16;
 * vídeo do YouTube é 16:9) — ali o arquivo não manda, o formato manda.
 *
 * A faixa da Meta (4:5 a 1.91:1) é regra dura de API, não estética: fora dela o container é
 * RECUSADO (design.md §5). Este mapa é espelho de cliente, como os outros PLATFORM_* — quem decide
 * de verdade continua sendo o `validate()` do adapter.
 */
export const PLATFORM_ASPECT_RANGE: Partial<Record<Platform, { min: number; max: number }>> = {
  instagram: { min: 4 / 5, max: 1.91 },
  facebook: { min: 4 / 5, max: 1.91 },
  linkedin: { min: 4 / 5, max: 1.91 },
  // Pinterest é uma rede vertical: deitado cabe, mas some no feed. O teto em 1:1 evita prometer um
  // enquadramento que a rede não vai favorecer.
  pinterest: { min: 0.5, max: 1 },
};

export const PLATFORM_PREVIEW_SHAPE: Record<Platform, PreviewShape> = {
  instagram: 'square',
  facebook: 'square',
  linkedin: 'square',
  pinterest: 'tall',
  youtube: 'wide',
  tiktok: 'story',
};

// Tamanho recomendado por rede (dica de cliente, como os outros mapas PLATFORM_*). Serve pra
// avisar no preview qual resolução render melhor e se o arquivo atual vai ser cortado.
export interface MediaSpec {
  width: number;
  height: number;
  ratio: string;
}

export const PLATFORM_RECOMMENDED_MEDIA: Record<Platform, MediaSpec> = {
  instagram: { width: 1080, height: 1350, ratio: '4:5' },
  facebook: { width: 1200, height: 1200, ratio: '1:1' },
  linkedin: { width: 1200, height: 1200, ratio: '1:1' },
  pinterest: { width: 1000, height: 1500, ratio: '2:3' },
  youtube: { width: 1920, height: 1080, ratio: '16:9' },
  tiktok: { width: 1080, height: 1920, ratio: '9:16' },
};

export const INSTAGRAM_STORY_RECOMMENDED: MediaSpec = { width: 1080, height: 1920, ratio: '9:16' };

// Vídeo no feed do Instagram **é Reel** — não existe "vídeo de feed" separado na API de publicação
// (o adapter manda `media_type: 'REELS'`, ver src/adapters/instagram.ts). Por isso vídeo pro
// Instagram é previsto em 9:16, não no 4:5 das fotos.
export const INSTAGRAM_REELS_RECOMMENDED: MediaSpec = { width: 1080, height: 1920, ratio: '9:16' };

export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'];

export interface VideoLimits {
  minDurationSeconds?: number;
  maxDurationSeconds?: number;
  maxSizeBytes?: number;
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

// Client-side hints only — the adapter's validate() on the Worker is the authority (design.md
// principle #2). Sourced from each platform's official docs; confidence varies (Pinterest's file
// size isn't documented anywhere, so it's omitted rather than guessed; Meta's own docs disagree
// with themselves across endpoints, so facebook uses the more conservative figure).
export const PLATFORM_VIDEO_LIMITS: Partial<Record<Platform, VideoLimits>> = {
  instagram: { minDurationSeconds: 3, maxDurationSeconds: 900, maxSizeBytes: 300 * MB },
  facebook: { maxDurationSeconds: 1200, maxSizeBytes: 1 * GB },
  linkedin: { minDurationSeconds: 3, maxDurationSeconds: 1800, maxSizeBytes: 500 * MB },
  pinterest: { minDurationSeconds: 4, maxDurationSeconds: 300 },
  // Absolute ceiling only — the real per-creator duration limit is live data from TikTok's
  // creator_info endpoint, checked server-side in tiktok.ts (varies by account, not knowable here).
  tiktok: { maxDurationSeconds: 600, maxSizeBytes: 4 * GB },
  // Hard ceiling only; the 15min soft-warning (verified accounts can exceed it) is a separate
  // check below, not a validate()-enforced limit.
  youtube: { maxDurationSeconds: 43200, maxSizeBytes: 256 * GB },
};

// Instagram Stories have a much tighter window than a feed/Reels video — checked separately
// since the composer's "publicar como Story" toggle changes which limit applies.
export const INSTAGRAM_STORY_VIDEO_LIMITS: VideoLimits = { minDurationSeconds: 3, maxDurationSeconds: 60, maxSizeBytes: 100 * MB };

export const YOUTUBE_LONG_VIDEO_WARN_SECONDS = 900;

export const STATUS_META: Record<PostStatus, { label: string; className: string }> = {
  draft: { label: 'Rascunho', className: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200' },
  queued: { label: 'Na fila', className: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300' },
  publishing: { label: 'Publicando', className: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300' },
  processing: { label: 'Processando', className: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300' },
  published: { label: 'Publicado', className: 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300' },
  failed: { label: 'Falhou', className: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300' },
  canceled: { label: 'Cancelado', className: 'bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400' },
  ambiguous: { label: 'Indefinido', className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-300' },
};

/**
 * O rótulo de status de UM destino. Igual a STATUS_META, menos o Story do "eu posto no app" na fila:
 * "Na fila" diz que vai sair sozinho, e ele não vai — quem publica é a pessoa. Amarelo como o painel
 * dele no detalhe do post, pra os dois se reconhecerem.
 */
export function statusMetaDe(t: { status: PostStatus; options?: Record<string, unknown> | null }): {
  label: string;
  className: string;
} {
  if (t.status === 'queued' && t.options?.lembrete === true) {
    return { label: 'Você posta', className: 'bg-primary/40 text-foreground' };
  }
  return STATUS_META[t.status];
}

export function isVideoMime(mime: string | undefined | null): boolean {
  return !!mime && mime.indexOf('video/') === 0;
}

// Faixa de proporção que a API de publicação da Meta aceita para foto de feed/carrossel. Espelha
// MIN/MAX_FEED_ASPECT_RATIO de `src/adapters/instagram.ts` — a autoridade continua sendo o
// `validate()` do adapter; aqui é só pra oferecer o recorte antes do upload.
//
// Cuidado com a confusão fácil: a grade do PERFIL corta tudo em 3:4, mas isso é só o recorte da
// capa. Quem recusa 2:3 é a API na hora de publicar, não a grade.
export const FEED_MIN_ASPECT_RATIO = 4 / 5;
export const FEED_MAX_ASPECT_RATIO = 1.91;

export function isFeedRatioOk(width?: number | null, height?: number | null): boolean {
  if (!width || !height) return true; // sem medida, deixa o servidor decidir
  const ratio = width / height;
  return ratio >= FEED_MIN_ASPECT_RATIO && ratio <= FEED_MAX_ASPECT_RATIO;
}

// ---------------------------------------------------------------------------
// Formato do post dentro da rede
//
// Uma mesma conta publica coisas diferentes, e a diferença é real na API: no Instagram o
// `media_type` do container muda (VIDEO / REELS / STORIES) e cada um tem regra e capa própria.
// Por isso o formato é ESCOLHIDO no compositor, não adivinhado a partir do arquivo.
//
// No YouTube não há escolha na API: ele classifica como Short sozinho (vertical, até 3min). A
// opção aqui só ajusta a pré-visualização e os avisos.
export interface PostFormat {
  id: string;
  label: string;
  /**
   * A dica sob o seletor — e ela NÃO descreve o formato.
   *
   * Descrever ("um vídeo só", "carrossel até 10", "até 60s") era repetir o que a validação já cobra
   * na hora certa, com o texto certo: "Anexe um arquivo", "Deixe um arquivo só — Reel não aceita
   * carrossel", "Corte o vídeo para no máximo 1min". Aviso que aparece antes de haver problema é
   * texto que a pessoa aprende a pular, e ela já sabe que precisa anexar alguma coisa.
   *
   * Sobra só o que a validação NUNCA vai dizer, porque não é erro: uma possibilidade que a pessoa
   * não descobriria (o Reel de teste) ou uma ressalva sobre o que a escolha não faz (o Short, que o
   * YouTube classifica sozinho). Formato sem nada disso fica sem dica.
   */
  hint?: string;
  shape: PreviewShape;
  recommended: MediaSpec;
  /** Vídeo obrigatório, imagem proibida, ou tanto faz. */
  media: 'video' | 'image' | 'any';
  /** Aceita mais de um arquivo (carrossel). */
  multiple: boolean;
  /** Aceita imagem de capa própria. */
  coverImage: boolean;
  /**
   * A proporção segue o ARQUIVO (dentro de `PLATFORM_ASPECT_RANGE`) em vez do `shape`.
   *
   * Só vale pro feed: Reel, Story e Short saem 9:16 doa a quem doer, então neles o arquivo não tem
   * voz e a pré-visualização mostra o recorte que a rede vai aplicar.
   */
  seguirArquivo?: boolean;
}

export const PLATFORM_FORMATS: Partial<Record<Platform, PostFormat[]>> = {
  instagram: [
    {
      id: 'post',
      label: 'Post',
      shape: 'square',
      recommended: { width: 1080, height: 1350, ratio: '4:5' },
      media: 'any',
      multiple: true,
      coverImage: false,
      seguirArquivo: true,
    },
    {
      id: 'reel',
      label: 'Reel',
      // A última frase é o convite pro Reel de teste, e ela mora AQUI e não na dica do Post: quem
      // vai testar é quem já cogitou um Reel. Dito no Post, seria texto fixo na tela de todo mundo
      // que agenda uma foto — pela ausência de um campo que aquela pessoa não estava procurando.
      hint: 'Dá pra testar o engajamento com quem não segue.',
      shape: 'story',
      recommended: { width: 1080, height: 1920, ratio: '9:16' },
      media: 'video',
      multiple: false,
      coverImage: true,
    },
    {
      id: 'story',
      label: 'Story',
      shape: 'story',
      recommended: { width: 1080, height: 1920, ratio: '9:16' },
      media: 'any',
      multiple: false,
      coverImage: false,
    },
  ],
  youtube: [
    {
      id: 'video',
      label: 'Vídeo',
      shape: 'wide',
      recommended: { width: 1920, height: 1080, ratio: '16:9' },
      media: 'video',
      multiple: false,
      coverImage: true,
    },
    {
      id: 'short',
      label: 'Short',
      hint: 'Quem classifica é o YouTube (vertical, até 3min) — aqui é só a previsão.',
      shape: 'story',
      recommended: { width: 1080, height: 1920, ratio: '9:16' },
      media: 'video',
      multiple: false,
      coverImage: true,
    },
  ],
};

export function findFormat(platform: Platform, id: string | undefined): PostFormat | undefined {
  return PLATFORM_FORMATS[platform]?.find((f) => f.id === id);
}

/**
 * Reel de TESTE do Instagram: sai só pra quem NÃO segue a conta, pra você medir o desempenho antes
 * de mostrar aos seguidores. Depois ele "gradua" — vira Reel normal, entra no feed de quem segue e
 * aparece no perfil.
 *
 * NÃO é um formato à parte, e sim uma opção do Reel: na API é o mesmo container
 * (`media_type=REELS`) com um `trial_params` a mais. O critério do design.md pra ser formato é
 * mudar o `media_type`, e este não muda.
 *
 * Espelho do cliente, como todo o resto deste arquivo — a autoridade é o `validate()` do adapter.
 *
 * POR QUE NÃO HÁ AVISO DE EXIGÊNCIA JUNTO DESTA LISTA. Havia um, com duas partes, e as duas caíram:
 *
 * - "precisa de conta profissional" — garantido pela CONEXÃO, não pelo compositor. A conta do
 *   Instagram é descoberta em `page?fields=instagram_business_account` (src/worker.ts), campo que
 *   só existe para conta Business ou Criador ligada a uma Página. Conta pessoal não conecta, então
 *   toda conta no seletor já cumpre isso — avisar era repetir uma condição já resolvida.
 * - "piso de ~1.000 seguidores" — a Meta não publica piso nenhum (o anúncio dela diz só "eligible
 *   creators"), e as fontes de terceiros DIVERGEM entre si, de 200 a 1.000. Escrever um dos dois
 *   números dava a ele uma precisão que ele não tem, e mandava desistir quem talvez pudesse.
 *
 * Sobrou o que é consequência do teste, não requisito dele: sai só pra quem não segue, e não
 * aparece no perfil enquanto durar. Quem recusa, se for o caso, é o Instagram na publicação.
 */
export const INSTAGRAM_TRIAL_GRADUATIONS: { id: string; label: string; hint: string }[] = [
  { id: '', label: 'Todo mundo', hint: 'Sai pra todo mundo na hora.' },
  {
    id: 'MANUAL',
    label: 'Teste — eu abro depois',
    hint: 'Só quem não te segue vê, e ele não aparece no seu perfil. Você abre pra todos depois, no app do Instagram.',
  },
  {
    id: 'SS_PERFORMANCE',
    label: 'Teste — abre sozinho se render',
    hint: 'Só quem não te segue vê, e ele não aparece no seu perfil. O Instagram abre sozinho se render.',
  },
];

/**
 * A graduação gravada num destino, ou `undefined` quando o Reel é comum.
 *
 * Vale pra qualquer formato porque a leitura é literal: quem decide se a combinação é legal é o
 * `validate()` do adapter, não este espelho.
 */
export function igTrialOf(options: Record<string, unknown> | undefined | null): string | undefined {
  const value = options?.trial_graduation;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * O formato gravado num destino do Instagram, ou `undefined` quando não dá pra saber.
 *
 * Posts criados antes do seletor de formato não têm `options.format` — neles vale o
 * `options.as_story` antigo. A regra mais antiga ainda (vídeo virava Reel) depende da mídia e por
 * isso NÃO entra aqui: quem precisa dela decide no lugar em que tem o arquivo à mão, e a autoridade
 * continua sendo o `igFormat()` do adapter no Worker.
 *
 * Vive aqui, e não em cada tela, porque três já liam esse campo com fallbacks ligeiramente
 * diferentes — e um deles (a grade) simplesmente não lia, que foi como um Story foi parar no meio
 * do feed.
 */
export function igFormatOf(
  options: Record<string, unknown> | undefined | null
): 'post' | 'reel' | 'story' | undefined {
  const format = options?.format;
  if (format === 'post' || format === 'reel' || format === 'story') return format;
  return options?.as_story ? 'story' : undefined;
}
