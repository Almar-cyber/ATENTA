import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useScheduler } from '@/store';
import { PlatformIcon } from './PlatformIcon';
import { conectarRede } from '@/lib/conectar';

/**
 * Retorno da Meta em que conectar um perfil derrubou outro.
 *
 * A seleção de Páginas do Facebook substitui a anterior em vez de somar: quem volta pra conectar o
 * segundo perfil e marca só ele perde o primeiro na hora. O modal verde escondia isso, e a pessoa só
 * notava dias depois que um dos perfis não trazia mais número nenhum.
 *
 * Os nomes vêm das contas que o Worker acabou de marcar (`needs_reauth`), não da URL.
 */
export function AcessoPerdidoDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { accounts } = useScheduler();
  const caidas = accounts.filter(
    (a) => a.status === 'needs_reauth' && (a.platform === 'facebook' || a.platform === 'instagram')
  );
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="items-center gap-3 text-center">
          <TriangleAlert className="size-12 text-amber-500" />
          <DialogTitle className="text-lg">Entrou uma conta, caiu outra</DialogTitle>
          <DialogDescription>
            O Facebook não soma as escolhas: vale só a última. O que ficou desmarcado agora perdeu o acesso:
          </DialogDescription>
        </DialogHeader>

        <ul className="flex flex-col gap-2">
          {caidas.map((a) => (
            <li key={a.id} className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <PlatformIcon platform={a.platform} className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{a.display_name}</span>
            </li>
          ))}
        </ul>

        <p className="text-sm">
          Conecte de novo e, na tela do Facebook, <strong>marque todas as Páginas e todos os Instagrams</strong> que
          você usa aqui, os de antes e os novos.
        </p>

        <div className="mt-2 flex flex-col gap-2">
          <Button
            size="lg"
            onClick={() => {
              conectarRede('meta');
            }}
          >
            Conectar de novo
          </Button>
          <Button variant="outline" onClick={onClose}>
            Agora não
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
