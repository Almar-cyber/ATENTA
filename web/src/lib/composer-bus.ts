import type { Post, Target } from './types';

// Tiny pub-sub so the detail dialog / views can ask the composer to prefill itself with an
// existing post ("duplicar") without threading callbacks through every component.
export interface PrefillPayload {
  post: Post;
  target: Target;
}

type Listener = (p: PrefillPayload) => void;
const listeners = new Set<Listener>();

export function onPrefill(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function requestPrefill(payload: PrefillPayload): void {
  for (const fn of listeners) fn(payload);
}

// Separate channel for "clicked an empty calendar day" → set the composer's datetime only.
type DateListener = (localDateTime: string) => void;
const dateListeners = new Set<DateListener>();

export function onPrefillDate(fn: DateListener): () => void {
  dateListeners.add(fn);
  return () => dateListeners.delete(fn);
}

export function requestPrefillDate(localDateTime: string): void {
  for (const fn of dateListeners) fn(localDateTime);
}

// Separate channel for "editar" — operates on the WHOLE POST (every target), unlike onPrefill
// (duplicar) which only carries the single target that was clicked, since editing needs to
// show/preserve all of a post's destination accounts.
export interface EditPayload {
  post: Post;
}

type EditListener = (p: EditPayload) => void;
const editListeners = new Set<EditListener>();

export function onEdit(fn: EditListener): () => void {
  editListeners.add(fn);
  return () => editListeners.delete(fn);
}

export function requestEdit(payload: EditPayload): void {
  for (const fn of editListeners) fn(payload);
}

// Canal do planejador de grade: "esta ideia vira post". Leva o que a ideia tem — a arte (já no R2)
// e/ou o texto; data e contas continuam sendo escolhidas no compositor, porque ideia não tem
// nenhum dos dois.
//
// Os dois campos são opcionais porque a ideia pode ser só imagem ou só texto (migração 0013), mas
// nunca nenhum dos dois — quem garante isso é o `check` da tabela.
export interface PrefillMediaPayload {
  /** A nota da ideia, que vira o rascunho da legenda. */
  body?: string;
  /** O pilar de conteúdo. Vai junto porque é o que fecha o ciclo até o Insights: uma ideia marcada
   *  que perde o pilar ao virar post não conta pra nenhuma estatística de assunto. */
  tagId?: string | null;
  media?: {
    assetId: string;
    name: string;
    mime_type: string;
    public_url: string | null;
    width?: number;
    height?: number;
  };
}

type MediaListener = (p: PrefillMediaPayload) => void;
const mediaListeners = new Set<MediaListener>();

export function onPrefillMedia(fn: MediaListener): () => void {
  mediaListeners.add(fn);
  return () => mediaListeners.delete(fn);
}

export function requestPrefillMedia(payload: PrefillMediaPayload): void {
  for (const fn of mediaListeners) fn(payload);
}

// ---------------------------------------------------------------------------
// "Quero conectar uma conta"
//
// Nasce do estado vazio do AccountPicker, que fica DENTRO do modal do compositor: pra levar a
// pessoa até Conexões é preciso fechar o modal e trocar a tela, e as duas coisas moram no App.
// Passar callback por prop atravessaria PostComposer só de passagem — o mesmo prop-drilling que
// este barramento existe pra evitar.
// ---------------------------------------------------------------------------

type ConnectListener = () => void;
const connectListeners = new Set<ConnectListener>();

export function onConnectRequest(fn: ConnectListener): () => void {
  connectListeners.add(fn);
  return () => connectListeners.delete(fn);
}

export function requestConnections(): void {
  connectListeners.forEach((fn) => fn());
}

// ---------------------------------------------------------------------------
// "Criar a partir do perfil"
//
// Tocar na foto do perfil, no Planejar, abre o criar do app do Instagram: Post, Reel ou Story. Aqui
// isso vira o compositor já com a conta daquele perfil marcada e o formato escolhido — as duas
// decisões que a pessoa acabou de tomar ao tocar ali, e que seria descortês fazê-la tomar de novo.
// ---------------------------------------------------------------------------

export interface ComposePayload {
  accountId: string;
  /** Formato do Instagram (`PLATFORM_FORMATS.instagram`). */
  format: 'post' | 'reel' | 'story';
}

type ComposeListener = (p: ComposePayload) => void;
const composeListeners = new Set<ComposeListener>();

export function onCompose(fn: ComposeListener): () => void {
  composeListeners.add(fn);
  return () => composeListeners.delete(fn);
}

export function requestCompose(payload: ComposePayload): void {
  composeListeners.forEach((fn) => fn(payload));
}

// ---------------------------------------------------------------------------
// "Story primeiro"
//
// Tocar em Story abre a GALERIA no mesmo toque, como no app do Instagram — e não um formulário que
// pede conta, formato e só então o arquivo. O editor de Story (StoryComposer) fica sempre montado
// e, ao ouvir este pedido, clica no seu <input type=file> NA HORA.
//
// Por isso `requestStory` tem que ser chamado direto do handler do toque, nunca depois de um
// `await`: o navegador só abre o seletor de arquivos dentro do gesto que o pediu (no iPhone, de
// forma estrita), e um pedido que chega fora dele é ignorado sem erro nenhum.
// ---------------------------------------------------------------------------

export interface StoryPayload {
  /** A conta do perfil de onde se tocou. Ausente (o "+" do cabeçalho), vale a primeira ativa. */
  accountId?: string;
}

type StoryListener = (p: StoryPayload) => void;
const storyListeners = new Set<StoryListener>();

export function onStory(fn: StoryListener): () => void {
  storyListeners.add(fn);
  return () => storyListeners.delete(fn);
}

export function requestStory(payload: StoryPayload = {}): void {
  storyListeners.forEach((fn) => fn(payload));
}
