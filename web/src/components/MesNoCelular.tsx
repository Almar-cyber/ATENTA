import { Plus } from 'lucide-react';
import { fmtDayHeader } from '@/lib/format';
import { requestPrefillDate } from '@/lib/composer-bus';
import { MESES, horaSugerida, quadrosDoMes, type Entrada } from '@/lib/calendario';
import { Button } from '@/components/ui/button';
import { Dia, LinhaDoPost, NomesDosDias } from './DiaNoCelular';
import type { DialogSelection } from './PostDialog';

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
        <NomesDosDias />
        {quadrosDoMes(ano, mes).map((d, i) =>
          d === null ? (
            <div key={`b${i}`} />
          ) : (
            <Dia
              key={`${mes}-${d}`}
              dia={d}
              rotulo={`${d} de ${MESES[mes]}`}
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
            {ehHoje ? `Hoje, ${dia} de ${MESES[mes]}` : fmtDayHeader(escolhido.toISOString())}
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
            {entradas.map((e) => (
              <LinhaDoPost key={e.target.id} entrada={e} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
