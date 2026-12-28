export type Platform = 'youtube' | 'linkedin' | 'instagram' | 'facebook' | 'pinterest' | 'tiktok';

export type PostStatus =
  | 'draft'
  | 'queued'
  | 'publishing'
  | 'processing'
  | 'published'
  | 'failed'
  | 'canceled'
  | 'ambiguous';

export interface Account {
  /** A conta consegue trazer métrica? false = foi conectada sem os escopos de insights. */
  metrics_ready?: boolean;
  /** Quais permissões faltam, pra mensagem poder nomeá-las. */
  missing_scopes?: string[];
  id: string;
  platform: Platform;
  display_name: string;
  status: 'active' | 'needs_reauth' | 'disabled';
  extra: Record<string, unknown>;
}

export interface Media {
  id: string;
  public_url: string | null;
  mime_type: string;
  storage_key: string;
  duration_seconds?: number | null;
  width?: number | null;
  height?: number | null;
}

export interface Target {
  id: string;
  platform: Platform;
  account_id: string;
  account_name: string;
  status: PostStatus;
  caption_override: string | null;
  options: Record<string, unknown>;
  external_url: string | null;
  external_post_id: string | null;
  attempt_count: number;
  last_error: string | null;
  published_at: string | null;
  updated_at: string;
  media: Media[];
}

export interface Post {
  id: string;
  title: string | null;
  body: string | null;
  /** Sem data (`sem_data`), é uma reserva que só serve pra ordenar. Pra mostrar, `quandoDoPost`. */
  scheduled_for: string;
  /** Rascunho salvo sem escolher quando. Só entra na fila depois que alguém escolher. */
  sem_data: boolean;
  created_at: string;
  /**
   * O pilar de conteúdo. Vive na PEÇA e não no destino: o assunto é do conteúdo, não da rede — o
   * mesmo post no Instagram e no LinkedIn é sobre a mesma coisa.
   */
  tag: TagRef | null;
  targets: Target[];
}

/** O pilar como ele viaja junto de uma peça: já resolvido, pra a UI não precisar cruzar listas. */
export interface TagRef {
  id: string;
  name: string;
  color: string;
}

/**
 * Uma **ideia**: um post que ainda não tem data.
 *
 * Ocupa uma posição na grade no mesmo eixo de tempo dos posts (`sort_at`), mas não tem horário de
 * publicação e o poller nunca a enxerga. Quando ganha data, vira post — é o caminho do "Agendar".
 *
 * Nasceu como "prévia" (imagem solta, só pra ver a capa do feed) e por isso a tabela ainda se chama
 * `grid_previews`. A migração 0013 acrescentou a `note` e tornou a imagem opcional: ideia começa em
 * palavras e ganha arte depois, e exigir a arte primeiro invertia a ordem em que as coisas
 * acontecem. Uma das duas sempre existe — nunca as duas vazias.
 */
export interface GridPreview {
  id: string;
  platform: Platform;
  media_asset_id: string | null;
  /** O que é a ideia, em palavras. `null` quando é só uma imagem. */
  note: string | null;
  /** O pilar de conteúdo, que a ideia leva consigo quando vira post. */
  tag_id: string | null;
  tag_name: string | null;
  tag_color: string | null;
  sort_at: string;
  public_url: string | null;
  mime_type: string | null;
  width: number | null;
  height: number | null;
}

// A media item queued in the composer: either a File not yet uploaded, or an already-uploaded
// asset (reused when duplicating a post) identified by assetId.
export interface QueuedMedia {
  key: string;
  file?: File;
  assetId?: string;
  name: string;
  mime_type: string;
  public_url?: string | null;
  duration_seconds?: number;
  width?: number;
  height?: number;
}
