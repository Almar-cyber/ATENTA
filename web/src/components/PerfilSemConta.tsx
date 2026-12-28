import { ImagePlus, Loader2 } from 'lucide-react';
import { PLATFORM_COLORS } from '@/lib/platforms';
import { Button } from '@/components/ui/button';
import { PlatformIcon } from './PlatformIcon';

/**
 * O topo do Planejar quando não há Instagram pra mostrar: no lugar do perfil (`InstagramProfileHeader`),
 * o que dá pra fazer já e o que muda conectando.
 *
 * Antes a tela inteira era trocada por "Nenhum Instagram conectado", e com ela iam a lista de Ideias e a
 * grade, que não dependem de conta nenhuma. É também onde se vê o produto antes de autorizar qualquer
 * coisa: com as próprias fotos, arrastando.
 */
export function PerfilSemConta({
  caiu,
  adding,
  onAddArt,
  onOpenConnections,
}: {
  /** Existe um Instagram, mas sem acesso: o passo é reconectar, e dizer "conecte" pareceria que ele sumiu. */
  caiu: boolean;
  adding: boolean;
  onAddArt: () => void;
  onOpenConnections: () => void;
}) {
  return (
    <div className="px-4 pb-4 pt-4">
      <div className="flex items-center gap-4">
        <span className="grid size-16 shrink-0 place-items-center rounded-full border-2 border-dashed border-border bg-muted/40">
          {/* Cor de marca é permitida aqui: é indicador de plataforma (web/design.md). */}
          <PlatformIcon platform="instagram" className="size-7" style={{ color: PLATFORM_COLORS.instagram }} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold leading-tight">
            {caiu ? 'Seu Instagram perdeu o acesso' : 'Monte sua grade antes de conectar'}
          </h2>
          <p className="mt-1 text-sm leading-snug text-muted-foreground">
            {caiu
              ? 'Reconecte para a grade voltar a mostrar seu perfil. As ideias continuam aqui.'
              : 'Ponha suas fotos e arraste para testar a ordem. Com o Instagram conectado, elas aparecem junto do que já está no seu perfil.'}
          </p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={adding} onClick={onAddArt}>
          {adding ? <Loader2 className="animate-spin" /> : <ImagePlus />}
          Adicionar arte
        </Button>
        <Button className="flex-1" onClick={onOpenConnections}>
          {caiu ? 'Reconectar' : 'Conectar Instagram'}
        </Button>
      </div>
    </div>
  );
}
