import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { Passo } from '@/lib/primeirosPassos';
import { Button } from '@/components/ui/button';

/**
 * Os primeiros passos no Painel de quem acabou de chegar (a regra está em `lib/primeirosPassos.ts`).
 *
 * UM botão só, no passo atual. Os que vêm depois aparecem apagados: dizem o que falta sem pedir nada
 * agora. Ao lado, enquanto não há rede conectada, o caminho de quem ainda não quer conectar: a grade e
 * as ideias funcionam sem conta nenhuma, e é ali que dá pra ver o produto antes de autorizar qualquer
 * coisa.
 */
export function PrimeirosPassos({
  passos,
  perfil,
  onConectar,
  onAgendar,
  onPlanejar,
}: {
  passos: Passo[];
  /** A grade do Instagram recém-conectado, no lugar do convite de quem ainda não conectou. */
  perfil?: ReactNode;
  onConectar: () => void;
  onAgendar: () => void;
  onPlanejar: () => void;
}) {
  const feitos = passos.filter((p) => p.feito).length;
  const semRede = passos.some((p) => p.id === 'conectar' && !p.feito);

  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="rounded-xl border-2 border-brand bg-card p-4 shadow-[3px_3px_0_0_var(--brand)] sm:p-5">
        <p className="text-sm font-semibold tabular-nums">
          {feitos} de {passos.length} {feitos === 1 ? 'feito' : 'feitos'}
        </p>
        <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
          <div className="h-full rounded-full bg-brand" style={{ width: `${(feitos / passos.length) * 100}%` }} />
        </div>

        <ol className="mt-5 space-y-5">
          {passos.map((p, i) => (
            <li key={p.id} aria-current={p.atual ? 'step' : undefined} className="flex gap-3">
              <span
                aria-hidden
                className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${
                  p.feito
                    ? 'bg-brand text-white'
                    : p.atual
                      ? 'border-2 border-brand bg-primary text-primary-foreground'
                      : 'border-2 border-dashed border-border text-muted-foreground'
                }`}
              >
                {p.feito ? <Check className="size-4 stroke-[3]" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1 pt-1">
                <p className={p.atual ? 'text-lg font-bold leading-tight' : 'font-medium leading-tight text-muted-foreground'}>
                  {p.titulo}
                  {p.feito && <span className="sr-only"> (feito)</span>}
                </p>
                {p.atual && (
                  <>
                    <p className="mt-1 text-sm text-muted-foreground">{p.detalhe}</p>
                    <Button size="lg" className="mt-3" onClick={p.id === 'conectar' ? onConectar : onAgendar}>
                      {p.id === 'conectar' ? 'Escolher a rede' : 'Agendar post'}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>

      {perfil && <div className="md:max-lg:max-w-sm">{perfil}</div>}

      {semRede && (
        <div className="flex flex-col items-start rounded-xl border-2 border-dashed border-border p-4 sm:p-5">
          {/* A grade em miniatura: diz o que é o Planejar sem uma linha a mais, e ocupa a altura que o
              card ganha ao lado dos passos. No celular ele tem a altura do texto, e ela só empurraria. */}
          <div aria-hidden className="mb-4 hidden w-24 grid-cols-3 gap-1 lg:grid">
            {['bg-brand', 'bg-primary', 'bg-secondary', 'bg-secondary', 'bg-brand', 'bg-primary'].map((cor, i) => (
              <span key={i} className={`aspect-[3/4] rounded-sm ${cor}`} />
            ))}
          </div>
          <p className="font-semibold">Ainda não quer conectar?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Dá para começar pelo Planejar: ponha suas fotos na grade, arraste para testar a ordem e anote o que quer
            postar.
          </p>
          <Button variant="outline" className="mt-3" onClick={onPlanejar}>
            Abrir o Planejar
          </Button>
        </div>
      )}
    </div>
  );
}
