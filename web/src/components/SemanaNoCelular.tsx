import { useLayoutEffect, useRef } from 'react';
import { Plus } from 'lucide-react';
import { dayKey, fmtDayHeader } from '@/lib/format';
import { requestPrefillDate } from '@/lib/composer-bus';
import { MESES, horaSugerida, type Entrada } from '@/lib/calendario';
import { Button } from '@/components/ui/button';
import { Dia, LinhaDoPost, NomesDosDias } from './DiaNoCelular';
import type { DialogSelection } from './PostDialog';

const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/**
 * A semana em tela de toque: os sete dias em cima, com a foto (os mesmos do Mês), e embaixo a semana inteira,
 * dia por dia. Tocar num dia leva a lista até ele.
 *
 * O Mês mostra só o dia escolhido; aqui os sete cabem quase sempre na tela, e o dia vazio aparece escrito: é
 * ele que diz onde falta post.
 */
export function SemanaNoCelular({
  dias,
  escolhido,
  onDia,
  entradasDo,
  onOpen,
}: {
  dias: Date[];
  escolhido: number;
  onDia: (i: number) => void;
  entradasDo: (d: Date) => Entrada[];
  onOpen: (s: DialogSelection) => void;
}) {
  const agora = new Date();
  const lista = useRef<HTMLDivElement>(null);
  const secoes = useRef<(HTMLElement | null)[]>([]);

  function irPara(i: number, comMovimento: boolean) {
    const suave = comMovimento && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    lista.current?.scrollTo({ top: secoes.current[i]?.offsetTop ?? 0, behavior: suave ? 'smooth' : 'auto' });
  }

  // A lista já nasce no dia escolhido. Só ao montar (o WeekView remonta a cada semana e a cada "Hoje"): um post
  // que chega na atualização de 60 em 60 segundos não pode puxar a lista de quem está lendo.
  useLayoutEffect(() => {
    irPara(escolhido, false);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="grid shrink-0 grid-cols-7 gap-1.5 px-1 pb-3">
        <NomesDosDias />
        {dias.map((d, i) => (
          <Dia
            key={dayKey(d)}
            dia={d.getDate()}
            rotulo={`${d.getDate()} de ${MESES[d.getMonth()]}`}
            entradas={entradasDo(d)}
            hoje={dayKey(d) === dayKey(agora)}
            escolhido={i === escolhido}
            aoEscolher={() => {
              onDia(i);
              irPara(i, true);
            }}
          />
        ))}
      </div>

      <div ref={lista} className="relative min-h-0 flex-1 overflow-y-auto border-t">
        {dias.map((d, i) => {
          const entradas = entradasDo(d);
          const sugerida = horaSugerida(d, agora);
          const nome = fmtDayHeader(d.toISOString());
          const hoje = dayKey(d) === dayKey(agora);
          return (
            <section
              key={dayKey(d)}
              ref={(el) => {
                secoes.current[i] = el;
              }}
              aria-label={nome}
              className="border-b py-2 last:border-b-0"
            >
              <div className="flex min-h-8 items-center gap-2">
                <h3 className={`text-sm font-semibold ${i === escolhido ? '' : 'text-muted-foreground'}`}>
                  {hoje ? 'Hoje' : SEMANA[d.getDay()]}, {d.getDate()}
                </h3>
                {entradas.length === 0 && (
                  <span className="text-sm text-muted-foreground">{sugerida ? 'Nada marcado' : 'Nada saiu'}</span>
                )}
                {sugerida && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="relative ml-auto size-8 text-accent-foreground after:absolute after:-inset-1.5 after:content-['']"
                    aria-label={`Criar em ${nome}`}
                    onClick={() => requestPrefillDate(sugerida)}
                  >
                    <Plus className="size-5" />
                  </Button>
                )}
              </div>
              {entradas.length > 0 && (
                <ul className="mt-1.5 space-y-2">
                  {entradas.map((e) => (
                    <LinhaDoPost key={e.target.id} entrada={e} onOpen={onOpen} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
