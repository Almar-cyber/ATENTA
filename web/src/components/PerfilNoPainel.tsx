import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import type { Account, GridPreview, Post } from '@/lib/types';
import type { FeedItem } from '@/lib/api';
import { getAccountFeed, getGridPreviews, getPosts } from '@/lib/api';
import { buildTiles, soDaConta, topoDaGrade } from '@/lib/gridTiles';
import type { Tile } from '@/lib/gridTiles';
import { PLATFORM_COLORS } from '@/lib/platforms';
import { CapaDoTile } from './CapaDoTile';
import { PlatformIcon } from './PlatformIcon';

/** Quantos lugares da grade o cartão desenha: uma fileira no celular, duas do `md` pra cima. */
const LUGARES = 6;
const FILEIRA = 3;

/**
 * O feed ao vivo, guardado por 5 minutos na memória da página. O Painel é a tela de entrada e a que mais
 * se reabre: sem isto, cada ida e volta pela navegação seria outra rodada de consultas à Meta, com a
 * grade piscando. Só a resposta boa é guardada, e as URLs da Meta duram bem mais que isso.
 */
const FEED_VALE_MS = 5 * 60_000;
const feedGuardado = new Map<string, { em: number; items: FeedItem[] }>();

async function buscarFeed(accountId: string): Promise<{ items: FeedItem[]; falhou: boolean }> {
  const guardado = feedGuardado.get(accountId);
  if (guardado && Date.now() - guardado.em < FEED_VALE_MS) return { items: guardado.items, falhou: false };
  try {
    const r = await getAccountFeed(accountId);
    if (r.error) return { items: [], falhou: true };
    feedGuardado.set(accountId, { em: Date.now(), items: r.items ?? [] });
    return { items: r.items ?? [], falhou: false };
  } catch {
    return { items: [], falhou: true };
  }
}

/**
 * O topo do perfil no Painel, com o que já está no ar e o que ainda vai sair: é a porta do Planejar.
 *
 * Ver a peça no próprio perfil ANTES de publicar é o que o ATENTA tem de mais próprio, e ficava atrás de
 * um item do menu, atrás de uma palavra ("Planejar") que não mostra nada. Aqui a pessoa vê a própria
 * grade assim que entra, com o lugar da próxima peça esperando.
 *
 * O cartão INTEIRO leva ao Planejar: na miniatura não há o que arrastar nem abrir, e seis alvos pequenos
 * levando a seis lugares seriam piores que um grande. Usa a mesma montagem da grade de lá
 * (`buildTiles`), então as duas telas nunca discordam sobre o que está no perfil.
 */
export function PerfilNoPainel({
  account,
  versao,
  className = '',
  onAbrir,
}: {
  account: Account;
  /** Muda quando a agenda muda; é o que faz a grade se atualizar sem um relógio próprio. */
  versao: string;
  /** O cartão clicável do Painel (levantar no hover, afundar no clique). */
  className?: string;
  onAbrir: () => void;
}) {
  const [dados, setDados] = useState<{
    posts: Post[];
    previews: GridPreview[];
    feed: FeedItem[];
    falhou: boolean;
  } | null>(null);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      // Só o topo interessa, e a lista já vem do mais novo pro mais antigo.
      getPosts({ platform: 'instagram', limit: 120 }).then(
        (r) => r.posts ?? [],
        () => []
      ),
      getGridPreviews('instagram').then(
        (r) => r.previews ?? [],
        () => []
      ),
      buscarFeed(account.id),
    ]).then(([posts, previews, feed]) => {
      if (vivo) setDados({ posts, previews, feed: feed.items, falhou: feed.falhou });
    });
    return () => {
      vivo = false;
    };
  }, [account.id, versao]);

  const topo = useMemo(
    () => (dados ? topoDaGrade(buildTiles(soDaConta(dados.posts, account.id), dados.feed, dados.previews), LUGARES) : null),
    [dados, account.id]
  );

  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-label={`Planejar a grade de ${account.display_name}`}
      className={`${className} block overflow-hidden border-brand bg-card text-left`}
    >
      <span className="flex h-11 items-center gap-2 px-3">
        {/* Cor de marca é permitida aqui: é indicador de plataforma (web/design.md). */}
        <PlatformIcon platform="instagram" className="size-4 shrink-0" style={{ color: PLATFORM_COLORS.instagram }} />
        <span className="min-w-0 truncate text-sm font-bold">{account.display_name}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-sm font-medium text-accent-foreground">
          Planejar
          <ArrowRight className="size-3.5" />
        </span>
      </span>
      <span className="grid grid-cols-3 gap-0.5" aria-busy={!topo}>
        {!topo
          ? Array.from({ length: LUGARES }, (_, i) => <Lugar key={i} i={i} className="animate-pulse bg-muted" />)
          : topo.map((tile, i) =>
              tile === 'proxima' ? (
                <Lugar key="proxima" i={i} className="grid place-items-center border-2 border-dashed border-brand bg-primary/25">
                  <span className="text-center text-xs font-semibold leading-tight">
                    <Plus className="mx-auto mb-1 size-5" />
                    próxima
                  </span>
                </Lugar>
              ) : tile === 'vazio' ? (
                <Lugar key={`vazio-${i}`} i={i} className="bg-muted/40" />
              ) : (
                <Lugar key={tile.key} i={i} className="bg-muted">
                  <CapaDoTile tile={tile} />
                  <Estado tile={tile} />
                </Lugar>
              )
            )}
      </span>
      {dados?.falhou && (
        <span className="block px-3 py-2 text-xs text-muted-foreground">
          O Instagram não respondeu agora. Aqui aparece só o que passou pelo ATENTA.
        </span>
      )}
    </button>
  );
}

/** Um lugar da grade, no 3:4 do perfil. A segunda fileira só existe onde ela não empurra os números. */
function Lugar({ i, className, children }: { i: number; className: string; children?: React.ReactNode }) {
  return (
    <span className={`relative aspect-[3/4] overflow-hidden ${i >= FILEIRA ? 'max-md:hidden' : ''} ${className}`}>
      {children}
    </span>
  );
}

/** Só o que AINDA NÃO saiu leva etiqueta: é o que separa o perfil de hoje do perfil planejado. */
function Estado({ tile }: { tile: Tile }) {
  const texto =
    tile.kind === 'preview' ? 'ideia' : tile.kind === 'post' && tile.movable ? (tile.target.status === 'draft' ? 'rascunho' : 'na fila') : null;
  if (!texto) return null;
  return (
    <span className="absolute left-1 top-1 rounded-md bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">{texto}</span>
  );
}
