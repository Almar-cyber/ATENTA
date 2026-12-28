import { useMemo, useRef, useState } from 'react';
import { aviso } from '@/lib/aviso';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Post } from '@/lib/types';
import { PLATFORM_COLORS } from '@/lib/platforms';
import { dayKey } from '@/lib/format';
import { requestPrefillDate } from '@/lib/composer-bus';
import { updatePost } from '@/lib/api';
import { diaDeEntrada, horaSugerida, quadrosDoMes, type Entrada } from '@/lib/calendario';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useScheduler } from '@/store';
import { Button } from '@/components/ui/button';
import { MesNoCelular } from './MesNoCelular';
import { PlatformIcon } from './PlatformIcon';
import { PostHoverCard } from './PostHoverCard';
import type { DialogSelection } from './PostDialog';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export function CalendarView({ posts, onOpen }: { posts: Post[]; onOpen: (s: DialogSelection) => void }) {
  const { reload } = useScheduler();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  // O corte é o da navegação (lg): abaixo dele não há mouse pra arrastar chip nem pra passar por cima.
  const largo = useMediaQuery('(min-width: 1024px)');
  // O dia tocado no celular. `null` é "o de entrada do mês", calculado na hora: num mês ainda sem posts
  // carregados ele mudaria assim que chegassem.
  const [diaTocado, setDiaTocado] = useState<number | null>(null);
  const dragId = useRef<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, Entrada[]>();
    for (const post of posts) {
      const k = dayKey(new Date(post.scheduled_for));
      for (const target of post.targets) {
        const list = map.get(k) ?? [];
        list.push({ post, target });
        map.set(k, list);
      }
    }
    for (const lista of map.values()) lista.sort((a, b) => a.post.scheduled_for.localeCompare(b.post.scheduled_for));
    return map;
  }, [posts]);
  const entradasDo = (dia: number) => byDay.get(dayKey(new Date(year, month, dia))) ?? [];

  const postsById = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);

  const cells = quadrosDoMes(year, month);

  function shift(delta: number) {
    let m = month + delta;
    let y = year;
    if (m < 0) {
      m = 11;
      y--;
    } else if (m > 11) {
      m = 0;
      y++;
    }
    setMonth(m);
    setYear(y);
    setDiaTocado(null);
  }

  function irParaHoje() {
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setDiaTocado(null);
  }

  async function movePost(post: Post, newIso: string): Promise<boolean> {
    try {
      await updatePost(post.id, { scheduled_for: newIso });
      await reload();
      return true;
    } catch (err) {
      aviso.erro(err);
      return false;
    }
  }

  async function handleDrop(day: number) {
    const id = dragId.current;
    dragId.current = null;
    if (!id) return;
    const post = postsById.get(id);
    if (!post) return;
    const original = new Date(post.scheduled_for);
    const next = new Date(year, month, day, original.getHours(), original.getMinutes());
    if (dayKey(next) === dayKey(original)) return;
    const previousIso = post.scheduled_for;
    const ok = await movePost(post, next.toISOString());
    if (!ok) return;
    aviso.ok('Post reagendado.', {
      acao: { rotulo: 'Desfazer', aoTocar: () => void movePost(post, previousIso) },
    });
  }

  const nomeDoMes = `${MONTHS[month]} de ${year}`;
  const anterior = (
    <Button size="icon" variant="outline" className="size-8" aria-label="Mês anterior" onClick={() => shift(-1)}>
      <ChevronLeft className="size-4" />
    </Button>
  );
  const proximo = (
    <Button size="icon" variant="outline" className="size-8" aria-label="Próximo mês" onClick={() => shift(1)}>
      <ChevronRight className="size-4" />
    </Button>
  );
  const hoje = (
    <Button size="default" variant="outline" onClick={irParaHoje}>
      Hoje
    </Button>
  );

  if (!largo) {
    return (
      <div className="flex h-full flex-col">
        {/* As setas no canto, sempre no mesmo lugar: ao lado do nome elas andavam a cada mês, porque
            "Maio" e "Fevereiro" não têm a mesma largura. */}
        <div className="mb-3 flex shrink-0 items-center gap-2 pr-1">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold min-[360px]:text-base">
            {MONTHS[month]} <span className="text-muted-foreground">{year}</span>
          </h3>
          {anterior}
          {hoje}
          {proximo}
        </div>
        <div className="min-h-0 flex-1">
          <MesNoCelular
            ano={year}
            mes={month}
            dia={diaTocado ?? diaDeEntrada(year, month, now, (d) => entradasDo(d).length > 0)}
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
        <span className="min-w-40 whitespace-nowrap text-center text-sm font-semibold">{nomeDoMes}</span>
        {proximo}
        {hoje}
      </div>

      {/* Só a grade rola; a nav acima fica fixa. Os nomes dos dias grudam no topo do scroll. As semanas
          dividem a altura que sobra, então o mês inteiro cabe sem rolar numa tela comum. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="grid min-h-full grid-cols-7 grid-rows-[auto] gap-1.5 [grid-auto-rows:minmax(6rem,1fr)]">
        {WEEKDAYS.map((w) => (
          <div key={w} className="sticky top-0 z-10 bg-card pb-1 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {w}
          </div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`b${i}`} />;
          const date = new Date(year, month, day);
          const isToday = date.toDateString() === now.toDateString();
          const entries = entradasDo(day);
          const local = horaSugerida(date, now);
          return (
            <button
              key={day}
              onClick={() => local && requestPrefillDate(local)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(day)}
              className={`flex min-w-0 flex-col items-stretch justify-start rounded-xl border p-1.5 text-left transition-colors ${local ? 'hover:border-brand' : 'cursor-default'}`}
            >
              {/* `flex-col` no botão: um <button> centraliza o conteúdo na vertical, e o número descia pro
                  meio do quadrado. */}
              <span className={`mb-1 grid size-6 place-items-center rounded-full text-xs font-semibold ${isToday ? 'bg-primary text-primary-foreground' : ''}`}>{day}</span>
              {entries.slice(0, 3).map(({ post, target }) => {
                const failed = target.status === 'failed' || target.status === 'ambiguous';
                const movable = target.status === 'draft' || target.status === 'queued';
                return (
                  <PostHoverCard key={target.id} post={post} target={target}>
                    <span
                      draggable={movable ? true : undefined}
                      onDragStart={movable ? () => (dragId.current = post.id) : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen({ post, target });
                      }}
                      className={`mb-0.5 flex items-center gap-1 truncate rounded px-1.5 py-0.5 text-xs ${failed ? 'bg-destructive/15' : 'bg-muted'} ${target.status === 'draft' ? 'opacity-70' : ''} ${movable ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      style={{ borderLeft: `3px ${target.status === 'draft' ? 'dashed' : 'solid'} ${PLATFORM_COLORS[target.platform]}` }}
                    >
                      {failed ? (
                        <AlertTriangle className="size-2.5 shrink-0 text-destructive" />
                      ) : (
                        <PlatformIcon platform={target.platform} className="size-2.5 shrink-0" style={{ color: PLATFORM_COLORS[target.platform] }} />
                      )}
                      <span className="truncate">{target.account_name}</span>
                    </span>
                  </PostHoverCard>
                );
              })}
              {entries.length > 3 && <span className="text-xs text-muted-foreground">+{entries.length - 3} mais</span>}
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
}
