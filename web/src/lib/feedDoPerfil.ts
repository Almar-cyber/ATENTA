import { useEffect, useState } from 'react';
import type { FeedItem, FeedProfile } from './api';
import { getAccountFeed } from './api';

/**
 * O feed e o perfil do Instagram, ao vivo, com a última resposta boa guardada por 5 minutos na memória
 * da página.
 *
 * O Planejar é a tela em que o app abre e a que mais se reabre: sem isto, cada ida e volta pela navegação
 * seria outra rodada de consultas à Meta, com a grade piscando. Fica só na memória e por pouco tempo
 * porque os endereços das imagens do Instagram expiram.
 */
const VALE_MS = 5 * 60_000;

export interface FeedDoPerfil {
  items: FeedItem[];
  /** `undefined` enquanto busca, `null` quando a Meta não respondeu. */
  profile: FeedProfile | null | undefined;
  erro: string | null;
}

const BUSCANDO: FeedDoPerfil = { items: [], profile: undefined, erro: null };
const guardado = new Map<string, { em: number; feed: FeedDoPerfil }>();

const vencido = (accountId: string) => Date.now() - (guardado.get(accountId)?.em ?? 0) >= VALE_MS;

async function buscar(accountId: string): Promise<FeedDoPerfil> {
  try {
    const r = await getAccountFeed(accountId);
    const feed: FeedDoPerfil = { items: r.items ?? [], profile: r.profile ?? null, erro: r.error ?? null };
    // Só a resposta inteira é guardada: uma recusa guardada deixaria o perfil sem número por 5 minutos.
    if (!feed.erro && feed.profile) guardado.set(accountId, { em: Date.now(), feed });
    return feed;
  } catch (e) {
    return { items: [], profile: null, erro: e instanceof Error ? e.message : String(e) };
  }
}

export function useFeedDoPerfil(accountId: string | undefined): FeedDoPerfil {
  const [estado, setEstado] = useState<{ de: string | undefined; feed: FeedDoPerfil }>(() => ({
    de: accountId,
    feed: (accountId && guardado.get(accountId)?.feed) || BUSCANDO,
  }));

  useEffect(() => {
    if (!accountId) return;
    let vivo = true;
    const atualizar = () =>
      void buscar(accountId).then((feed) => {
        if (!vivo) return;
        // Quem já está vendo o perfil não o perde porque UMA atualização falhou.
        setEstado((antes) => (!feed.profile && antes.de === accountId && antes.feed.profile ? antes : { de: accountId, feed }));
      });

    if (vencido(accountId)) {
      setEstado({ de: accountId, feed: BUSCANDO });
      atualizar();
    } else setEstado({ de: accountId, feed: guardado.get(accountId)!.feed });

    // O app instalado fica dias aberto em segundo plano, e voltava mostrando o perfil de ontem, já com
    // imagens vencidas. Atualiza sem apagar o que está na tela.
    const aoVoltar = () => {
      if (!document.hidden && vencido(accountId)) atualizar();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      vivo = false;
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [accountId]);

  // Trocou de perfil: até o efeito rodar, o estado ainda é do anterior.
  return estado.de === accountId ? estado.feed : BUSCANDO;
}
