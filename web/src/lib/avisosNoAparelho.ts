/**
 * O aviso no iPhone na hora de postar um Story do "eu posto no app", com o app fechado.
 *
 * É um aviso MARCADO NO APARELHO (notificação local), não um que o servidor manda: não precisa de
 * servidor nem de conta na Apple pra enviar, e o texto não sai do celular. O preço, dito no plano
 * do app: o aviso mora só no iPhone onde foi marcado. Se a hora mudar pelo computador, o iPhone só
 * fica sabendo quando o app abrir de novo, que é quando esta sincronização roda.
 *
 * Quais avisos devem existir é `avisosStory.ts` (puro, com teste). Aqui só se compara com o que o
 * iPhone já tem e se acerta a diferença.
 */
import { getPosts } from './api';
import { avisosDesejados } from './avisosStory';
import { noApp } from './nativo';

/** Marca nos avisos do ATENTA, pra nunca mexer num aviso que não é deste fluxo. */
const TIPO = 'story-no-app';

type Extra = { tipo?: string; at?: string; postId?: string; targetId?: string };

let fila: Promise<void> = Promise.resolve();

/** Acerta os avisos marcados com a agenda. Chamadas seguidas entram em fila, nunca em paralelo. */
export function sincronizarAvisos(): Promise<void> {
  if (!noApp) return Promise.resolve();
  fila = fila.then(sincronizar).catch(() => {
    // Sem aviso o app funciona igual (o sino e o Painel continuam avisando com ele aberto).
  });
  return fila;
}

async function sincronizar(): Promise<void> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  // A própria busca, sem os filtros da Agenda: com "rascunho" ligado lá, a lista do app não teria
  // os Stories na fila, e esta sincronização desmarcaria todos os avisos.
  const { posts } = await getPosts({ status: 'queued', platform: 'instagram' });
  const desejados = avisosDesejados(posts, Date.now());

  const pendentes = (await LocalNotifications.getPending()).notifications.filter(
    (n) => (n.extra as Extra | undefined)?.tipo === TIPO
  );

  // A permissão é pedida aqui, e só quando já existe um Story pra avisar: é o momento em que o
  // pedido faz sentido pra quem lê ("você tem um Story pra postar mais tarde").
  if (desejados.length > 0) {
    let permissao = await LocalNotifications.checkPermissions();
    if (permissao.display === 'prompt' || permissao.display === 'prompt-with-rationale') {
      permissao = await LocalNotifications.requestPermissions();
    }
    if (permissao.display !== 'granted') return;
  }

  const porId = new Map(desejados.map((d) => [d.id, d]));
  const sobram = pendentes.filter((n) => {
    const d = porId.get(n.id);
    return d && (n.extra as Extra).at === d.at.toISOString();
  });
  const cancelar = pendentes.filter((n) => !sobram.includes(n));
  if (cancelar.length) await LocalNotifications.cancel({ notifications: cancelar.map((n) => ({ id: n.id })) });

  const marcados = new Set(sobram.map((n) => n.id));
  const novos = desejados.filter((d) => !marcados.has(d.id));
  if (!novos.length) return;
  await LocalNotifications.schedule({
    notifications: novos.map((d) => ({
      id: d.id,
      title: 'Hora de postar um Story',
      body: `Story de ${d.conta}. Toque pra abrir e mandar pro Instagram.`,
      schedule: { at: d.at, allowWhileIdle: true },
      extra: { tipo: TIPO, at: d.at.toISOString(), postId: d.postId, targetId: d.targetId } satisfies Extra,
    })),
  });
}

/**
 * Tocar no aviso abre o Story no app, no painel do "eu posto no app". Funciona também quando o
 * toque é o que abre o app: o plugin guarda o toque até alguém ouvir.
 */
export function aoTocarNoAviso(abrir: (postId: string, targetId: string) => void): () => void {
  if (!noApp) return () => {};
  let remover: (() => void) | null = null;
  let vivo = true;
  import('@capacitor/local-notifications')
    .then(({ LocalNotifications }) =>
      LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
        const extra = notification.extra as Extra | undefined;
        if (extra?.tipo === TIPO && extra.postId && extra.targetId) abrir(extra.postId, extra.targetId);
      })
    )
    .then((h) => {
      if (vivo) remover = () => void h.remove();
      else void h.remove();
    })
    .catch(() => {});
  return () => {
    vivo = false;
    remover?.();
  };
}
