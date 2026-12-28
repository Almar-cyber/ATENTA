import type { Account, GridPreview, Media, Platform, Post, PostStatus } from './types';
import type { MediaMetadata } from './mediaMetadata';

async function req<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, opts);
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const msg = (json as { error?: string } | null)?.error ?? `Erro ${res.status}`;
    throw new Error(msg);
  }
  return json as T;
}

export function getAccounts(): Promise<{ accounts: Account[] }> {
  return req('/api/accounts');
}

/**
 * Estado do cadastro, perguntado ANTES de a pessoa digitar qualquer coisa.
 *
 * Enquanto o App Review da Meta não aprova, o cadastro é só por convite (SIGNUP_MODE em
 * src/lib/env.ts) — e a tela precisa saber disso pra oferecer a lista de espera em vez de deixar
 * alguém preencher nome, e-mail e senha pra só então tomar um "cadastro fechado".
 */
export function getPublicConfig(): Promise<{ signup_open: boolean }> {
  return req('/api/config');
}

export function joinWaitlist(email: string, name?: string): Promise<{ ok: true }> {
  return req('/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, name }),
  });
}

/**
 * Um pilar de conteúdo ("bastidores", "produto", "viagem").
 *
 * Tabela própria e não texto livre: o destino delas é um agrupamento no Insights, e agrupar por
 * texto digitado quebraria "Viagem" e "viagem" em dois pilares com metade da amostra cada.
 */
export interface Tag {
  id: string;
  name: string;
  /** Chave da paleta (ver `lib/tags.ts`), nunca um hex. */
  color: string;
  /** Quantas peças usam este pilar — pra tela avisar antes de apagar. Só vem na listagem. */
  uso?: number;
}

export function getTags(): Promise<{ tags: Tag[] }> {
  return req('/api/tags');
}

/** Nome repetido (ignorando caixa e espaços) devolve o pilar que já existe, não um erro. */
export function createTag(payload: { name: string; color?: string }): Promise<Tag> {
  return req('/api/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateTag(id: string, patch: { name?: string; color?: string }): Promise<Tag> {
  return req(`/api/tags/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

/** Apaga o pilar; as peças dele voltam a "sem pilar" e não são perdidas. */
export function deleteTag(id: string): Promise<{ ok: true }> {
  return req(`/api/tags/${id}`, { method: 'DELETE' });
}

/** Um destino que vai sair, no bloco "Sai a seguir" do painel. */
export interface ProximoPost {
  post_id: string;
  target_id: string;
  platform: Platform;
  status: PostStatus;
  account_name: string;
  scheduled_for: string;
  titulo: string | null;
  formato: string | null;
  /** Story do "eu posto no app": sai pela sua mão, não pelo poller. */
  voce_posta: boolean;
  media: Media | null;
}

/**
 * O resumo do painel, calculado no servidor.
 *
 * Não dá pra derivar isso de `getPosts()`: aquela chamada é filtrada por status/plataforma e
 * limitada a 300 linhas, então os números mudariam conforme o filtro que ficou ligado na Agenda e
 * o total de publicados seria o teto da página. Ver o comentário de `getSummary` em `src/api.ts`.
 */
export interface Summary {
  /** Destinos por status. Status sem nenhum destino simplesmente não aparece na chave. */
  por_status: Partial<Record<PostStatus, number>>;
  /** Já mandou algum post pra fila por aqui (importado não conta). Ver `lib/primeirosPassos.ts`. */
  ja_agendou: boolean;
  atencao: {
    /** Rascunhos cuja data já passou — não vão publicar sozinhos, e ninguém vai procurá-los. */
    rascunhos_vencidos: number;
    /** Na fila e já passou da tolerância: a varredura devia ter pego. */
    atrasados: number;
    /**
     * Na fila, mas JÁ tentou publicar e falhou (volta pro retry automático).
     *
     * Separado de `atrasados` porque é o estado mais enganoso do app: na lista fica idêntico a um
     * post que só está esperando a hora, e o erro só aparece abrindo o detalhe. Sem contar isto, a
     * pessoa só descobriria a falha 30min depois (a tolerância de `atrasados`) ou quando as
     * tentativas esgotassem e virasse `failed`, o que leva horas.
     */
    retentando: number;
    /**
     * Reels de teste (`trial_graduation: MANUAL`) publicados há mais de 72h — o prazo que o
     * Instagram usa pra medir — e há menos de 7 dias. A janela fecha porque a graduação acontece
     * DENTRO do app e não nos avisa: sem teto, este seria o único número do painel impossível de
     * zerar. Ver `TESTE_DECISAO_*` em `src/api.ts`.
     */
    testes_para_decidir: number;
    /**
     * Stories do "eu posto no app" cuja hora chegou. O poller nunca os publica — o aviso É o que
     * acontece na hora marcada, e eles só saem da conta com "Já postei" ou cancelando. Não entram
     * em `atrasados`: o atraso ali é da varredura, e aqui não há varredura nenhuma.
     */
    stories_para_postar: number;
  };
  proximos: ProximoPost[];
  /** O teste mais antigo esperando decisão — é nele que a pendência abre. */
  teste_a_decidir: { post_id: string; target_id: string } | null;
  /** O Story mais cedo esperando você postar — numa sequência, o primeiro quadro. */
  story_a_postar: { post_id: string; target_id: string } | null;
}

/**
 * As redes que este Worker tem credencial pra conectar ('meta' cobre Instagram e Facebook), ou `null`
 * se não deu pra saber. Sem resposta a tela oferece todas, como sempre fez.
 */
export async function getRedesDisponiveis(): Promise<string[] | null> {
  try {
    const r = await req<{ redes?: string[] }>('/api/app');
    return r.redes ?? null;
  } catch {
    return null;
  }
}

export function getSummary(): Promise<Summary> {
  return req('/api/summary');
}

/**
 * As quatro leituras do poll (contas, agenda, pilares e resumo) numa requisição só.
 *
 * É o que o store usa em vez de quatro chamadas paralelas: requisição é o recurso contado do
 * plano gratuito do Workers, e o poll é de longe quem mais gasta. Os filtros valem como em
 * getPosts.
 */
export function getState(params: { status?: string; platform?: string } = {}): Promise<{
  accounts: Account[];
  posts: Post[];
  tags: Tag[];
  summary: Summary;
}> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.platform) q.set('platform', params.platform);
  q.set('limit', '300');
  return req(`/api/state?${q.toString()}`);
}

// Métricas coletadas (Fase A). `null` = a rede não expõe aquela métrica pra esse post.
export interface PostMetricRow {
  target_id: string;
  /** Id do post na própria rede — é por ele que a miniatura ao vivo casa com a métrica. */
  external_post_id: string | null;
  platform: Platform;
  external_url: string | null;
  published_at: string | null;
  account_id: string;
  account_name: string;
  caption: string | null;
  format: string | null;
  /** Pilar de conteúdo — é o que permite agrupar desempenho por assunto. */
  tag_id: string | null;
  tag_name: string | null;
  tag_color: string | null;
  duration_seconds: number | null;
  fetched_at: string;
  impressions: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  video_views: number | null;
  /** Seguidores que ESTE post trouxe. */
  follows: number | null;
  /** Visitas ao perfil originadas nele. */
  profile_visits: number | null;
  interactions: number | null;
  avg_watch_seconds: number | null;
}

export function getMetrics(): Promise<{ metrics: PostMetricRow[] }> {
  return req('/api/metrics');
}

export interface FollowerRow {
  account_id: string;
  platform: Platform;
  display_name: string;
  followers: number | null; // snapshot mais recente
  followers_first: number | null; // primeiro snapshot (pro delta)
  since: string | null;
  /** JSON: seguidores online por hora ('0'..'23'). Null enquanto a rede não devolver. */
  online_followers: string | null;
  /** JSON: faixa etária, gênero, cidade e país de quem segue. */
  demographics: string | null;
}

export function getFollowers(): Promise<{ followers: FollowerRow[] }> {
  return req('/api/metrics/followers');
}

/** Um post com todos os destinos dele, seja qual for o filtro da lista de onde ele veio. */
export async function getPostInteiro(id: string): Promise<Post> {
  const { posts } = await req<{ posts: Post[] }>(`/api/posts?post_id=${encodeURIComponent(id)}`);
  if (!posts[0]) throw new Error('Este post não existe mais.');
  return posts[0];
}

export function getPosts(params: { status?: string; platform?: string; limit?: number } = {}): Promise<{ posts: Post[] }> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.platform) q.set('platform', params.platform);
  q.set('limit', String(params.limit ?? 300));
  return req(`/api/posts?${q.toString()}`);
}

export interface CreatePostPayload {
  title?: string;
  body: string;
  /** Só pode faltar em rascunho: aí ele fica sem data. */
  scheduled_for?: string;
  target_account_ids: string[];
  media_asset_ids?: string[];
  youtube_privacy_status?: string;
  pinterest_board_id?: string;
  tiktok_privacy_level?: string;
  instagram_format?: string;
  /** 'MANUAL' | 'SS_PERFORMANCE' — publica o Reel como teste, só pra quem não segue a conta. */
  instagram_trial_graduation?: string;
  /** Mesmo id em todos os posts de uma sequência de Stories: é o que faz o servidor publicar um
   *  quadro só depois que o anterior saiu. */
  instagram_story_sequence?: string;
  /** Story do Instagram que você posta no app: o poller não publica, o sino avisa na hora. */
  instagram_story_lembrete?: boolean;
  cover_media_id?: string;
  cover_timestamp_ms?: number;
  save_as?: 'draft';
  /** Pilar de conteúdo. `null` tira. */
  tag_id?: string | null;
  target_caption_overrides?: Record<string, string>;
  /** Mídia própria de uma conta, por account_id: o recorte daquela rede. Ausente = usa media_asset_ids. */
  target_media_asset_ids?: Record<string, string[]>;
}

export function createPost(payload: CreatePostPayload): Promise<{ id: string; target_count: number }> {
  return req('/api/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updatePost(id: string, payload: Partial<CreatePostPayload>): Promise<{ ok: true }> {
  return req(`/api/posts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export interface UploadedMedia {
  id: string;
  public_url: string | null;
  mime_type: string;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
}

// Acima disso o upload vai em partes. O Worker tem limite de corpo por requisição (100MB no plano
// free) e de memória (128MB); mandar um vídeo inteiro numa requisição só estourava os dois e a
// criação do post falhava antes de chegar ao banco.
const MULTIPART_THRESHOLD_BYTES = 60 * 1024 * 1024;
// R2 exige que toda parte, menos a última, tenha o mesmo tamanho — e no mínimo 5MB.
const PART_SIZE_BYTES = 10 * 1024 * 1024;

export async function uploadMedia(
  file: File,
  meta: MediaMetadata = {},
  onProgress?: (fraction: number) => void
): Promise<UploadedMedia> {
  if (file.size <= MULTIPART_THRESHOLD_BYTES) {
    const form = new FormData();
    form.append('file', file);
    if (meta.duration_seconds != null) form.append('duration_seconds', String(meta.duration_seconds));
    if (meta.width != null) form.append('width', String(meta.width));
    if (meta.height != null) form.append('height', String(meta.height));
    const res = await req<UploadedMedia>('/api/media', { method: 'POST', body: form });
    onProgress?.(1);
    return res;
  }

  const started = await req<{ id: string; storage_key: string; upload_id: string }>(
    '/api/media/multipart/start',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name, mime_type: file.type }),
    }
  );

  const total = Math.ceil(file.size / PART_SIZE_BYTES);
  const parts: Array<{ part_number: number; etag: string }> = new Array(total);

  // Partes sobem EM PARALELO, não uma esperando a outra.
  //
  // O R2 aceita as partes em qualquer ordem (a ordem final vem do part_number que mandamos junto),
  // então serializar era desperdício puro: um vídeo de 1min sobe em 10-20 partes, e sequencialmente
  // isso vira minutos de espera com a tela parada em "Agendando...". Com 4 em voo o tempo cai perto
  // de um quarto — o teto real passa a ser a banda de subida, não a latência somada.
  //
  // Por que 4 e não "todas de uma vez": o navegador já limita conexões por host (6 no Chrome), e
  // estourar esse limite só enfileira no nível do socket, sem ganho — e ainda concorre com as outras
  // chamadas do app. 4 deixa folga.
  const EM_PARALELO = 4;
  let concluidas = 0;
  let proxima = 0;

  async function trabalhador(): Promise<void> {
    for (;;) {
      const i = proxima++;
      if (i >= total) return;
      const chunk = file.slice(i * PART_SIZE_BYTES, (i + 1) * PART_SIZE_BYTES);
      const query = new URLSearchParams({
        key: started.storage_key,
        upload_id: started.upload_id,
        part: String(i + 1),
      });
      parts[i] = await req<{ part_number: number; etag: string }>(`/api/media/multipart/part?${query}`, {
        method: 'PUT',
        body: chunk,
      });
      // Progresso por partes CONCLUÍDAS, não pelo índice: em paralelo elas terminam fora de ordem, e
      // usar o índice faria a barra pular pra frente e voltar.
      concluidas++;
      onProgress?.(concluidas / total);
    }
  }

  // Se uma parte falhar, o Promise.all rejeita e o erro sobe — o upload inteiro é abortado em vez de
  // completar com um buraco no meio do arquivo.
  await Promise.all(Array.from({ length: Math.min(EM_PARALELO, total) }, () => trabalhador()));

  return req<UploadedMedia>('/api/media/multipart/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: started.id,
      storage_key: started.storage_key,
      upload_id: started.upload_id,
      mime_type: file.type,
      size_bytes: file.size,
      parts,
      duration_seconds: meta.duration_seconds ?? null,
      width: meta.width ?? null,
      height: meta.height ?? null,
    }),
  });
}

// Baixa uma mídia já enviada como File, pela nossa origem (o domínio do R2 não manda CORS, e um
// <img> de lá suja o canvas — o recorte no navegador não funcionaria).
export async function fetchMediaFile(id: string, name: string): Promise<File> {
  const res = await fetch(`/api/media/${id}/bytes`);
  if (!res.ok) throw new Error('não consegui baixar a mídia para recortar');
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type });
}

export interface FeedItem {
  id: string;
  thumbnail_url: string | null;
  permalink: string | null;
  caption: string | null;
  published_at: string | null;
  is_video: boolean;
  /** Reel no perfil (`media_product_type` da Meta) — é o que entra na aba Reels do Planejar. */
  is_reel: boolean;
  is_carousel: boolean;
}

/**
 * O cabeçalho do perfil do Instagram (foto, nome, bio, contagens), ao vivo como o feed. `null` =
 * a Meta não respondeu: a tela mostra o que sabe da conta e segue, porque a grade não depende disso.
 */
export interface FeedProfile {
  username: string | null;
  name: string | null;
  biography: string | null;
  profile_picture_url: string | null;
  followers_count: number | null;
  follows_count: number | null;
  media_count: number | null;
}

// Feed real da conta (busca ao vivo na API da rede). Só Instagram e YouTube; o perfil, só Instagram.
export function getAccountFeed(
  accountId: string
): Promise<{ items: FeedItem[]; profile?: FeedProfile | null; error?: string }> {
  return req(`/api/feed/${accountId}`);
}

/**
 * Quem comentou nos posts desta conta, agregado do que o poller já coletou — ao contrário do feed
 * acima, isto NÃO busca ao vivo: comentário não expira como URL de mídia, então guardar e agregar
 * é seguro (e mais rápido).
 */
export interface Commenter {
  external_user_id: string;
  username: string | null;
  comentarios: number;
  desde: string;
  ultimo: string;
}

export function getCommenters(
  accountId: string
): Promise<{ commenters: Commenter[]; total: { pessoas: number; comentarios: number } }> {
  return req(`/api/accounts/${accountId}/commenters`);
}

// Ideias: um post que ainda não tem data. Ocupa um lugar no planejamento sem virar post agendado.
export function getGridPreviews(platform: Platform): Promise<{ previews: GridPreview[] }> {
  return req(`/api/grid-previews?platform=${platform}`);
}

// Uma das duas — imagem ou texto — precisa vir; o servidor recusa as duas vazias.
export function createGridPreview(payload: {
  platform: Platform;
  media_asset_id?: string;
  note?: string;
  tag_id?: string | null;
  sort_at: string;
}): Promise<GridPreview> {
  return req('/api/grid-previews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** Campo ausente = não mexe (é como a reordenação da grade manda só o `sort_at`). */
export function updateGridPreview(
  id: string,
  patch: { sort_at?: string; note?: string | null; media_asset_id?: string | null; tag_id?: string | null }
): Promise<GridPreview> {
  return req(`/api/grid-previews/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteGridPreview(id: string): Promise<{ ok: true }> {
  return req(`/api/grid-previews/${id}`, { method: 'DELETE' });
}

export function cancelTarget(id: string): Promise<{ ok: true }> {
  return req(`/api/post-targets/${id}/cancel`, { method: 'POST' });
}

/** "Já postei": o Story que você ia postar no app saiu. Só vale pra destino marcado como lembrete. */
export function marcarPostado(id: string): Promise<{ ok: true }> {
  return req(`/api/post-targets/${id}/postei`, { method: 'POST' });
}

// Rascunho → fila. Sem data, ou com a data vencida, o servidor recusa se não vier uma aqui. Devolve a
// que ficou: num quadro de uma sequência de Stories, pode ser alguns minutos depois da pedida.
export function queueTarget(id: string, scheduledFor?: string): Promise<{ ok: true; scheduled_for: string }> {
  return req(`/api/post-targets/${id}/queue`, {
    method: 'POST',
    ...(scheduledFor && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduled_for: scheduledFor }),
    }),
  });
}

// Cancelado/falhou volta pra rascunho (não pra fila — a data original pode já ter passado).
export function reactivateTarget(id: string): Promise<{ ok: true }> {
  return req(`/api/post-targets/${id}/reactivate`, { method: 'POST' });
}

// Apaga o destino; se era o último do post, o post some junto (`post_deleted`).
export function deleteTarget(id: string): Promise<{ ok: true; post_deleted: boolean }> {
  return req(`/api/post-targets/${id}`, { method: 'DELETE' });
}

export function reschedule(orderedPostIds: string[]): Promise<{ ok: true; reordered: number }> {
  return req('/api/posts/reschedule', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ordered_post_ids: orderedPostIds }),
  });
}

// Sugestão de legenda pelo Workers AI. `assunto` é o que a pessoa já digitou no campo — o rascunho
// dela É o briefing, então não existe um segundo campo pra preencher.
export function sugerirLegenda(input: {
  assunto: string;
  plataforma: string;
  tag_id?: string | null;
}): Promise<{ sugestoes: string[]; restam: number; teto: number; usou_historico: boolean }> {
  return req('/api/legenda', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
