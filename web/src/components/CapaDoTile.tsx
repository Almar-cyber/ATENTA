import { useState } from 'react';
import { ImageIcon, PenLine } from 'lucide-react';
import type { Target } from '@/lib/types';
import type { Tile } from '@/lib/gridTiles';
import { isVideoMime } from '@/lib/platforms';
import { videoPosterUrl } from '@/lib/useMediaUrl';

/**
 * A capa de uma peça nossa. Ordem de queda: nossa cópia → capa do feed → glyph. O meio existe
 * porque a nossa cópia some depois de 30 dias (purge), e sem ele todo post com mais de um mês era
 * um quadrado cinza — numa tela cuja única função é mostrar como o feed fica.
 */
export function CapaDoPost({ target, feedThumb }: { target: Target; feedThumb?: string | null }) {
  const m = target.media[0];
  if (m?.public_url) {
    return isVideoMime(m.mime_type) ? (
      <video src={videoPosterUrl(m.public_url)} muted preload="metadata" className="size-full object-cover" />
    ) : (
      <img src={m.public_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
    );
  }
  if (feedThumb) return <img src={feedThumb} alt="" loading="lazy" decoding="async" className="size-full object-cover" />;
  return (
    <div className="grid size-full place-items-center text-muted-foreground">
      {target.media.length ? <ImageIcon className="size-5" /> : <PenLine className="size-5" />}
    </div>
  );
}

/** A capa de qualquer peça da grade, sem etiqueta nem ação: é o que o Painel mostra. */
export function CapaDoTile({ tile }: { tile: Tile }) {
  const [quebrou, setQuebrou] = useState(false);
  if (tile.kind === 'post') return <CapaDoPost target={tile.target} feedThumb={tile.feedThumb} />;
  const url = tile.kind === 'feed' ? tile.item.thumbnail_url : tile.preview.public_url;
  if (!url || quebrou) {
    return (
      <div className="grid size-full place-items-center text-muted-foreground">
        <ImageIcon className="size-5" />
      </div>
    );
  }
  if (tile.kind === 'preview' && isVideoMime(tile.preview.mime_type)) {
    return <video src={videoPosterUrl(url)} muted preload="metadata" className="size-full object-cover" />;
  }
  return <img src={url} alt="" decoding="async" className="size-full object-cover" onError={() => setQuebrou(true)} />;
}
