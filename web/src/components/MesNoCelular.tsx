import { useState } from 'react';
import { AlertTriangle, PenLine, Plus } from 'lucide-react';
import type { Media } from '@/lib/types';
import { PLATFORM_COLORS, isVideoMime, statusMetaDe } from '@/lib/platforms';
import { fmtDayHeader } from '@/lib/format';
import { videoPosterUrl } from '@/lib/useMediaUrl';
import { requestPrefillDate } from '@/lib/composer-bus';
import { horaSugerida, quadrosDoMes, resumoDoDia, type Entrada, type EstadoDoDia } from '@/lib/calendario';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PlatformIcon } from './PlatformIcon';
import { Thumb } from './Thumb';
import type { DialogSelection } from './PostDialog';

const INICIAIS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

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

function Dia({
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

/**
 * O mês em tela de toque: o mês inteiro à vista, a foto do post dentro do dia, e embaixo o que tem no dia
 * escolhido. É o calendário do iPhone com a foto no dia, que é como o Instagram mostra o arquivo de Stories.
 *
 * A grade do computador, com um chip por post, não cabe aqui: cada dia tem 45px, e o chip mostrava só as
 * primeiras letras do nome da conta dentro de uma cápsula alta e vazia.
 */
export function MesNoCelular({
  ano,
  mes,
  dia,
  onDia,
  entradasDo,
  onOpen,
}: {
  ano: number;
  mes: number;
  dia: number;
  onDia: (d: number) => void;
  entradasDo: (d: number) => Entrada[];
  onOpen: (s: DialogSelection) => void;
}) {
  const agora = new Date();
  const escolhido = new Date(ano, mes, dia);
  const entradas = entradasDo(dia);
  const sugerida = horaSugerida(escolhido, agora);
  const ehHoje = escolhido.toDateString() === agora.toDateString();

  return (
    <div className="h-full overflow-y-auto pb-2 pr-1">
      <div className="grid grid-cols-7 gap-1.5 pl-1">
        {INICIAIS.map((w) => (
          <div key={w} className="pb-0.5 text-center text-[11px] font-semibold uppercase text-muted-foreground">
            {w}
          </div>
        ))}
        {quadrosDoMes(ano, mes).map((d, i) =>
          d === null ? (
            <div key={`b${i}`} />
          ) : (
            <Dia
              key={`${mes}-${d}`}
              dia={d}
              rotulo={`${d} de ${MES[mes]}`}
              entradas={entradasDo(d)}
              hoje={new Date(ano, mes, d).toDateString() === agora.toDateString()}
              escolhido={d === dia}
              aoEscolher={() => onDia(d)}
            />
          )
        )}
      </div>

      <section aria-live="polite" className="mt-4 border-t pt-3">
        <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {ehHoje ? `Hoje, ${dia} de ${MES[mes]}` : fmtDayHeader(escolhido.toISOString())}
          </h3>
          {sugerida && entradas.length > 0 && (
            <Button size="default" variant="outline" className="shrink-0" onClick={() => requestPrefillDate(sugerida)}>
              <Plus className="size-4" />
              Criar
            </Button>
          )}
        </div>

        {entradas.length === 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed px-3 py-3">
            <span className="text-sm text-muted-foreground">{sugerida ? 'Nada marcado neste dia.' : 'Nada saiu neste dia.'}</span>
            {sugerida && (
              <Button size="default" className="shrink-0" onClick={() => requestPrefillDate(sugerida)}>
                <Plus className="size-4" />
                Criar
              </Button>
            )}
          </div>
        ) : (
          <ul className="space-y-2">
            {entradas.map(({ post, target }) => {
              const falhou = target.status === 'failed' || target.status === 'ambiguous';
              const status = statusMetaDe(target);
              const texto = target.caption_override ?? post.body;
              return (
                <li key={target.id}>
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
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
