import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import type { Post, Target } from '@/lib/types';
import { PLATFORM_COLORS } from '@/lib/platforms';
import { dayKey } from '@/lib/format';
import { requestPrefillDate } from '@/lib/composer-bus';
import { diaDeEntradaDaSemana, diasDaSemana, nomeDaSemana, porDia } from '@/lib/calendario';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { Button } from '@/components/ui/button';
import { PlatformIcon } from './PlatformIcon';
import { PostHoverCard } from './PostHoverCard';
import { SemanaNoCelular } from './SemanaNoCelular';
import type { DialogSelection } from './PostDialog';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface Entry {
  post: Post;
  target: Target;
  hour: number;
  minute: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function WeekView({ posts, onOpen }: { posts: Post[]; onOpen: (s: DialogSelection) => void }) {
  const now = new Date();
  const hoje = dayKey(now);
  // Quantas semanas pra frente (ou pra trás) da de hoje.
  const [semana, setSemana] = useState(0);
  // O mesmo corte do Mês: abaixo dele a grade de horas mostrava três dias por vez e rolava pros lados.
  const largo = useMediaQuery('(min-width: 1024px)');
  // O dia tocado no celular (0 é domingo). `null` é o de entrada da semana.
  const [diaTocado, setDiaTocado] = useState<number | null>(null);
  // Conta as idas pelas setas e pelo Hoje: a lista do celular remonta, e volta pro dia de entrada mesmo quando a
  // semana já era esta.
  const [idas, setIdas] = useState(0);

  const days = useMemo(() => diasDaSemana(new Date(), semana), [semana, hoje]);
  const byDay = useMemo(() => porDia(posts), [posts]);
  const entradasDo = (d: Date) => byDay.get(dayKey(d)) ?? [];

  // entries[dayIndex] → Entry[] for that day of the current week.
  const { byCell, startHour, endHour } = useMemo(() => {
    const map = new Map<string, Entry[]>(); // key: `${dayIndex}-${hour}`
    const dayKeys = days.map(dayKey);
    let min = 8;
    let max = 19;
    for (const post of posts) {
      const d = new Date(post.scheduled_for);
      const di = dayKeys.indexOf(dayKey(d));
      if (di === -1) continue;
      const hour = d.getHours();
      min = Math.min(min, hour);
      max = Math.max(max, hour);
      for (const target of post.targets) {
        const key = `${di}-${hour}`;
        const list = map.get(key) ?? [];
        list.push({ post, target, hour, minute: d.getMinutes() });
        map.set(key, list);
      }
    }
    return { byCell: map, startHour: Math.max(0, min), endHour: Math.min(23, max) };
  }, [posts, days]);

  const hours = useMemo(
    () => Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i),
    [startHour, endHour]
  );

  const rangeLabel = `${pad(days[0].getDate())}/${pad(days[0].getMonth() + 1)} – ${pad(days[6].getDate())}/${pad(days[6].getMonth() + 1)}`;

  function irParaSemana(n: number) {
    setSemana(n);
    setDiaTocado(null);
    setIdas((n) => n + 1);
  }

  const anterior = (
    <Button size="icon" variant="outline" className="size-8" aria-label="Semana anterior" onClick={() => irParaSemana(semana - 1)}>
      <ChevronLeft className="size-4" />
    </Button>
  );
  const proxima = (
    <Button size="icon" variant="outline" className="size-8" aria-label="Próxima semana" onClick={() => irParaSemana(semana + 1)}>
      <ChevronRight className="size-4" />
    </Button>
  );

  if (!largo) {
    return (
      <div className="flex h-full flex-col">
        {/* A mesma barra do Mês, com as setas no mesmo lugar: trocar de aba não pode mudar os botões de lugar. */}
        <div className="mb-3 flex shrink-0 items-center gap-2 pr-1">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold min-[360px]:text-base">{nomeDaSemana(days)}</h3>
          {anterior}
          <Button size="default" variant="outline" onClick={() => irParaSemana(0)}>
            Hoje
          </Button>
          {proxima}
        </div>
        <div className="min-h-0 flex-1">
          <SemanaNoCelular
            key={idas}
            dias={days}
            escolhido={diaTocado ?? diaDeEntradaDaSemana(days, now, (d) => entradasDo(d).length > 0)}
            onDia={setDiaTocado}
            entradasDo={entradasDo}
            onOpen={onOpen}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        {anterior}
        <span className="min-w-0 whitespace-nowrap text-center text-sm font-semibold sm:min-w-32">{rangeLabel}</span>
        {proxima}
        <Button size="default" variant="outline" onClick={() => irParaSemana(0)}>
          Esta semana
        </Button>
      </div>

      {/* Container que rola (X e Y). A nav acima fica fixa; aqui dentro, o cabeçalho de dias gruda
          no topo (sticky) e só as linhas de hora deslizam por baixo. */}
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border">
        <div className="min-w-[720px]">
        {/* Header: corner + 7 day headers — sticky no topo do scroll (bg sólido pra cobrir as linhas). */}
        <div className="sticky top-0 z-10 grid grid-cols-[56px_repeat(7,1fr)] border-b bg-muted">
          <div />
          {days.map((d) => {
            const isToday = d.toDateString() === now.toDateString();
            return (
              <div key={d.toISOString()} className="border-l py-2 text-center">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{WEEKDAYS[d.getDay()]}</div>
                <div
                  className={`mx-auto mt-0.5 grid size-6 place-items-center rounded-full text-xs font-semibold ${isToday ? 'bg-primary text-primary-foreground' : ''}`}
                >
                  {d.getDate()}
                </div>
              </div>
            );
          })}
        </div>

        {/* Hour rows */}
        {hours.map((hour) => (
          <div key={hour} className="grid grid-cols-[56px_repeat(7,1fr)] border-b last:border-b-0">
            <div className="py-1 pr-2 text-right text-xs text-muted-foreground">{pad(hour)}:00</div>
            {days.map((d, di) => {
              const entries = byCell.get(`${di}-${hour}`) ?? [];
              const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
              return (
                <button
                  key={di}
                  onClick={() => requestPrefillDate(local)}
                  className="min-h-12 space-y-1 border-l p-1 text-left align-top transition-colors hover:bg-muted/50"
                >
                  {entries.map(({ post, target, minute }) => {
                    const failed = target.status === 'failed' || target.status === 'ambiguous';
                    const color = PLATFORM_COLORS[target.platform];
                    return (
                      <PostHoverCard key={target.id} post={post} target={target}>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen({ post, target });
                        }}
                        className={`block cursor-pointer truncate rounded-md px-1.5 py-1 text-xs leading-tight ${target.status === 'draft' ? 'opacity-70' : ''}`}
                        style={{ backgroundColor: `${color}1f`, borderLeft: `3px solid ${color}` }}
                      >
                        <span className="flex items-center gap-1">
                          {failed ? (
                            <AlertTriangle className="size-2.5 shrink-0 text-destructive" />
                          ) : (
                            <PlatformIcon platform={target.platform} className="size-2.5 shrink-0" style={{ color }} />
                          )}
                          <span className="font-medium">{pad(hour)}:{pad(minute)}</span>
                        </span>
                        <span className="truncate text-muted-foreground">{target.account_name}</span>
                      </span>
                      </PostHoverCard>
                    );
                  })}
                </button>
              );
            })}
          </div>
        ))}
        </div>
      </div>
    </div>
  );
}
