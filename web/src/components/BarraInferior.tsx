import { Plus } from 'lucide-react';
import { MenuCriar } from '@/components/MenuCriar';
import { NAV, SCREEN_META } from '@/lib/telas';
import type { Screen } from '@/lib/telas';

/**
 * A navegação no celular e no tablet: os quatro destinos no pé da tela e, no meio e maior, o Novo.
 *
 * "Novo" e não "Novo post": ele abre Post ou Story.
 *
 * Em Conexões e em Configurações nenhum destino acende: são ajustes da conta, e acender um diria que a
 * pessoa está num lugar onde não está.
 *
 * `data-barra-inferior` é o que faz o aviso do pé da tela subir pra cima dela (index.css).
 */
export function BarraInferior({
  screen,
  onNavigate,
  onNewPost,
}: {
  screen: Screen | null;
  onNavigate: (s: Screen) => void;
  onNewPost: () => void;
}) {
  const destino = (id: Screen) => {
    const { label, icon: Icon } = SCREEN_META[id];
    const ativo = screen === id;
    return (
      <button
        key={id}
        type="button"
        aria-current={ativo ? 'page' : undefined}
        onClick={() => onNavigate(id)}
        className={`flex flex-col items-center justify-center gap-1 rounded-lg text-[11px] leading-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring active:text-foreground ${
          ativo ? 'font-semibold text-accent-foreground' : 'font-medium text-muted-foreground'
        }`}
      >
        <Icon className="size-6" strokeWidth={ativo ? 2.4 : 1.9} />
        {label}
      </button>
    );
  };

  return (
    <nav
      aria-label="Principal"
      data-barra-inferior=""
      className="relative z-20 shrink-0 border-t border-border bg-background lg:hidden"
    >
      {/* `grid-rows-1` prende a linha nos 64px: solta, ela crescia com o Novo e empurrava a página pra cima. */}
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 grid-rows-1">
        {NAV.slice(0, 2).map(destino)}
        <MenuCriar onNewPost={onNewPost} side="top" align="center" sideOffset={32}>
          {/* O botão sobe 22px pra fora da barra (o `sideOffset` conta com isso); o nome fica na linha dos outros. */}
          <button
            type="button"
            className="group flex flex-col items-center justify-end gap-1 rounded-lg pb-2.5 text-[11px] font-semibold leading-4 outline-none"
          >
            <span className="grid size-14 shrink-0 place-items-center rounded-full border-2 border-brand bg-primary text-primary-foreground shadow-[3px_3px_0_0_var(--brand)] transition-all group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-active:translate-x-[3px] group-active:translate-y-[3px] group-active:shadow-none">
              <Plus className="size-7" />
            </span>
            Novo
          </button>
        </MenuCriar>
        {NAV.slice(2).map(destino)}
      </div>
    </nav>
  );
}
