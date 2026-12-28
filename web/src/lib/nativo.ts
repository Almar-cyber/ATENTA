/**
 * O que o site faz diferente quando está dentro do app de iPhone (web/ios, Capacitor).
 *
 * O app carrega este mesmo site, e o Capacitor injeta `window.Capacitor` antes de qualquer script
 * da página. Por isso a pergunta "estou no app?" não importa nada, e as bibliotecas do Capacitor só
 * são baixadas por quem está no app (import dinâmico): o navegador comum não paga por elas.
 *
 * O lado nativo das funções daqui mora em web/ios/App/App/AtentaNativo.swift.
 */
import type { Media } from './types';

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

function capacitor(): CapacitorGlobal | undefined {
  return typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** Dentro do app de iPhone. No navegador, inclusive no PWA instalado, é false. */
export const noApp: boolean = capacitor()?.isNativePlatform?.() === true;

/** O endereço do site, pra abrir no Safari o que o app ainda não faz por dentro. */
const SITE = typeof window === 'undefined' ? '' : window.location.origin;

interface AtentaNativoPlugin {
  instagramDisponivel(): Promise<{ disponivel: boolean }>;
  abrirStoryNoInstagram(opcoes: { url: string; video: boolean; appId: string; nota?: string }): Promise<void>;
  compartilharArquivo(opcoes: { url: string; nome: string }): Promise<{ concluido: boolean }>;
}

// Sempre dentro de um objeto, nunca o plugin sozinho numa Promise: o plugin do Capacitor é um Proxy
// que trata QUALQUER propriedade como método nativo, `then` incluído. Uma Promise resolvida com ele
// chama esse "then" nativo, que não existe, e a chamada falha antes de chegar ao iPhone. Por isso
// quem usa desestrutura: `const { plugin } = await nativo()`.
let carregando: Promise<{ plugin: AtentaNativoPlugin }> | null = null;
function nativo(): Promise<{ plugin: AtentaNativoPlugin }> {
  carregando ??= import('@capacitor/core').then(({ registerPlugin }) => ({
    plugin: registerPlugin<AtentaNativoPlugin>('AtentaNativo'),
  }));
  return carregando;
}

/**
 * O Instagram abre o editor de Story com vídeo de até 20s ("Videos can be 1080p and up to 20
 * seconds in duration", na doc da Meta). Acima disso o caminho é a folha de compartilhar.
 * Duração desconhecida tenta: o pior caso é o Instagram recusar, e a pessoa ainda tem o
 * Compartilhar ao lado.
 */
export const VIDEO_MAX_NO_INSTAGRAM_S = 20;

export function cabeNoInstagram(m: Media): boolean {
  if (!m.public_url) return false;
  if (!m.mime_type.startsWith('video/')) return true;
  return !(m.duration_seconds && m.duration_seconds > VIDEO_MAX_NO_INSTAGRAM_S);
}

export async function instagramDisponivel(): Promise<boolean> {
  if (!noApp) return false;
  try {
    const { plugin } = await nativo();
    return (await plugin.instagramDisponivel()).disponivel;
  } catch {
    return false;
  }
}

let appIdDaMeta: Promise<string | null> | null = null;
/** O ID do app da Meta, perguntado ao servidor uma vez por abertura do app (ver GET /api/app). */
export function idDoAppDaMeta(): Promise<string | null> {
  appIdDaMeta ??= fetch('/api/app')
    .then((r) => (r.ok ? (r.json() as Promise<{ meta_app_id: string | null }>) : { meta_app_id: null }))
    .then((j) => j.meta_app_id)
    .catch(() => {
      appIdDaMeta = null; // sem rede agora não quer dizer sem rede depois
      return null;
    });
  return appIdDaMeta;
}

/** Erro do lado nativo, com o código que o Swift manda (SEM_INSTAGRAM, DOWNLOAD…). */
function codigo(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

/**
 * Leva o arquivo pro editor de Story do Instagram. Devolve uma frase pra mostrar quando não deu, ou
 * null quando abriu. A nota vai junto como texto copiado: o arquivo ocupa a área de transferência
 * do iPhone, e sem ela o que a pessoa tivesse copiado da nota se perderia.
 */
export async function abrirStoryNoInstagram(m: Media, nota?: string | null): Promise<string | null> {
  if (!m.public_url) return 'Este arquivo não tem endereço público. Use Compartilhar.';
  const appId = await idDoAppDaMeta();
  if (!appId) return 'O app ainda não sabe o ID do app da Meta. Use Compartilhar.';
  try {
    const { plugin } = await nativo();
    await plugin.abrirStoryNoInstagram({
      url: m.public_url,
      video: m.mime_type.startsWith('video/'),
      appId,
      nota: nota?.trim() || undefined,
    });
    return null;
  } catch (err) {
    switch (codigo(err)) {
      case 'SEM_INSTAGRAM':
        return 'O Instagram não está instalado neste iPhone.';
      case 'DOWNLOAD':
        return 'Não deu pra baixar o arquivo. Confira a internet e tente de novo.';
      default:
        return 'O Instagram não abriu. Use Compartilhar e escolha o Instagram.';
    }
  }
}

/** A folha de compartilhar do iPhone com o arquivo. Devolve a frase do erro, ou null. */
export async function compartilharArquivo(m: Media, nome: string): Promise<string | null> {
  if (!m.public_url) return 'Este arquivo não tem endereço público.';
  try {
    const { plugin } = await nativo();
    await plugin.compartilharArquivo({ url: m.public_url, nome });
    return null;
  } catch (err) {
    return codigo(err) === 'DOWNLOAD'
      ? 'Não deu pra baixar o arquivo. Confira a internet e tente de novo.'
      : 'Não deu pra abrir o compartilhamento.';
  }
}

/**
 * Abre uma página do ATENTA no Safari, fora do app.
 *
 * Por enquanto é o caminho do Conectar: o Google recusa login dentro de app que mostra página
 * (`disallowed_useragent`), e mesmo nas outras redes a volta do consentimento cai no Safari, onde o
 * cookie da conexão (criado dentro do app) não existe. A conexão feita lá aparece aqui no próximo
 * recarregar, porque a conta fica no servidor. O `window.open` sai do app: o Capacitor entrega todo
 * pedido de janela nova ao sistema.
 */
export function abrirNoSafari(caminho: string): void {
  window.open(`${SITE}${caminho}`, '_blank');
}

/**
 * A cor do relógio e da bateria no topo. Escura sobre o fundo branco do app; clara quando uma tela
 * de fundo preto (o Story) ocupa tudo, senão o relógio some.
 */
export async function barraDeStatusClara(clara: boolean): Promise<void> {
  if (!noApp) return;
  try {
    const { SystemBars, SystemBarsStyle } = await import('@capacitor/core');
    await SystemBars.setStyle({ style: clara ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  } catch {
    // Só cor do relógio. Falhar aqui não pode atrapalhar nada.
  }
}
