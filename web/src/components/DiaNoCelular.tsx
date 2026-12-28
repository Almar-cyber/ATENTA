import { useState } from 'react';
import { AlertTriangle, PenLine } from 'lucide-react';
import type { Media } from '@/lib/types';
import { PLATFORM_COLORS, isVideoMime, statusMetaDe } from '@/lib/platforms';
import { videoPosterUrl } from '@/lib/useMediaUrl';
import { resumoDoDia, type Entrada, type EstadoDoDia } from '@/lib/calendario';
import { Badge } from '@/components/ui/badge';
import { PlatformIcon } from './PlatformIcon';
import { Thumb } from './Thumb';
import type { DialogSelection } from './PostDialog';

// As peças que o Mês e a Semana dividem na tela de toque: o dia com a foto e a linha do post.

const INICIAIS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function NomesDosDias() {
  return INICIAIS.map((w) => (
    <div key={w} className="pb-0.5 text-center text-[11px] font-semibold uppercase text-muted-foreground">
      {w}
    </div>
  ));
}

// O estado na borda, com o vocabulário do anel de Stories: roxo vai sair, tracejado é rascunho, vermelho
// falhou. O que já saiu fica sem borda.
const BORDA: Record<EstadoDoDia, string> = {
  falhou: 'border-2 border-destructive',
  fila: 'border-2 border-brand',
  rascunho: 'border-2 border-dashed border-brand/70',
  publicado: '',
  cancelado: 'opacity-25 grayscale',
};

/** A foto do dia. Sem foto (post de texto, arquivo já apagado), fica o bloco de cor por baixo. */
function Capa({ media, aoFalhar }: { media: Media; aoFalhar: () => void }) {
  const cls = 'absolute inset-0 size-full object-cover';
  return isVideoMime(media.mime_type) ? (
    <video src={videoPosterUrl(media.public_url)} muted playsInline preload="metadata" className={cls} onError={aoFalhar} />
  ) : (
    <img src={media.public_url ?? undefined} alt="" loading="lazy" decoding="async" className={cls} onError={aoFalhar} />
  );
}

/** Um dia da grade: a foto do post, a borda com o estado e quantos são. Igual no Mês e na Semana. */
export function Dia({
  dia,
  rotulo,
  entradas,
  hoje,
  escolhido,
  aoEscolher,
}: {
  dia: number;
  rotulo: string;
  entradas: Entrada[];
  hoje: boolean;
  escolhido: boolean;
  aoEscolher: () => void;
}) {
  const resumo = resumoDoDia(entradas);
  const [quebrou, setQuebrou] = useState<string | null>(null);
  const capa = resumo?.capa && resumo.capa.id !== quebrou ? resumo.capa : null;
  const cancelado = resumo?.estado === 'cancelado';
  const numero = hoje
    ? 'bg-primary font-bold text-primary-foreground'
    : cancelado
      ? 'font-medium text-muted-foreground line-through'
      : capa
        ? 'font-bold text-white'
        : resumo
          ? 'font-bold'
          : 'font-medium';

  // O `after:` leva o toque até o meio do vão entre os dias: numa tela de 360px o círculo tem 38px.
  return (
    <button
      type="button"
      onClick={aoEscolher}
      aria-pressed={escolhido}
      aria-current={hoje ? 'date' : undefined}
      aria-label={`${rotulo}${hoje ? ', hoje' : ''}, ${resumo ? `${resumo.quantos} ${resumo.quantos === 1 ? 'post' : 'posts'}` : 'nenhum post'}${resumo?.estado === 'falhou' ? ', com falha' : ''}`}
      className={`relative grid aspect-square max-h-28 w-full place-items-center rounded-full sm:rounded-xl outline-offset-2 transition-colors after:absolute after:-inset-[3px] after:content-[''] ${escolhido ? 'outline-2 outline-foreground' : ''} ${resumo ? '' : 'active:bg-muted'}`}
    >
      {resumo && (
        <span className={`absolute inset-0 overflow-hidden rounded-full bg-brand/10 sm:rounded-xl ${BORDA[resumo.estado]}`}>
          {capa && <Capa media={capa} aoFalhar={() => setQuebrou(capa.id)} />}
          {/* Sem este véu o número some numa foto clara. */}
          {capa && !cancelado && <span className="absolute inset-0 bg-black/30" />}
        </span>
      )}
      <span className={`relative grid size-7 place-items-center rounded-full text-sm ${numero}`}>{dia}</span>
      {resumo && resumo.quantos > 1 && (
        <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full border border-brand bg-card px-1 text-[10px] font-bold leading-none">
          {resumo.quantos}
        </span>
      )}
    </button>
  );
}

/** Um post na lista do dia: foto, legenda, hora, conta e estado. */
export function LinhaDoPost({ entrada: { post, target }, onOpen }: { entrada: Entrada; onOpen: (s: DialogSelection) => void }) {
  const falhou = target.status === 'failed' || target.status === 'ambiguous';
  const status = statusMetaDe(target);
  const texto = target.caption_override ?? post.body;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen({ post, target })}
        className={`flex w-full items-center gap-3 rounded-xl p-2 text-left ${falhou ? 'bg-destructive/10 active:bg-destructive/15' : 'bg-muted/60 active:bg-muted'}`}
      >
        {target.media[0] ? (
          <Thumb media={target.media[0]} size={48} />
        ) : (
          <span className="grid size-12 shrink-0 place-items-center rounded-sm bg-muted text-muted-foreground">
            <PenLine className="size-4" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {post.title || texto || <span className="text-muted-foreground">Sem legenda</span>}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              {new Date(post.scheduled_for).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </span>
            <PlatformIcon platform={target.platform} className="size-3 shrink-0" style={{ color: PLATFORM_COLORS[target.platform] }} />
            <span className="truncate">{target.account_name}</span>
          </span>
        </span>
        <Badge variant="secondary" className={`${status.className} shrink-0`}>
          {falhou && <AlertTriangle className="size-3" />}
          {status.label}
        </Badge>
      </button>
    </li>
  );
}
