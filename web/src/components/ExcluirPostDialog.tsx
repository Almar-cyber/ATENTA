import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { deleteTarget } from '@/lib/api';
import { oQueAconteceAoExcluir } from '@/lib/excluirPost';
import { PLATFORM_LABELS } from '@/lib/platforms';
import { quandoDoPost } from '@/lib/quando';
import type { Post, Target } from '@/lib/types';
import { useScheduler } from '@/store';

interface Pedido {
  post: Post;
  target: Target;
  depois?: () => void;
}

/**
 * Excluir um post, com confirmação. Era um clique só, ao lado do "Duplicar", e valia até pro histórico
 * importado.
 *
 * O que a confirmação precisa dizer não é "tem certeza?", é o ALCANCE: excluir tira do ATENTA e não
 * tira da rede. Quem quer apagar o post do Instagram precisa saber que não é aqui, e quem só quer
 * limpar a lista precisa saber que o perfil não muda. O botão repete isso ("Excluir do ATENTA").
 *
 * Cancelar continua num clique: é reversível (Reativar), e confirmação em ação reversível é a que
 * ensina a confirmar sem ler.
 */
export function useExcluirPost() {
  const { reload } = useScheduler();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  // O diálogo fecha com animação: sem guardar o último pedido, o texto sumiria antes da caixa.
  const [ultimo, setUltimo] = useState<Pedido | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  function excluir(post: Post, target: Target, depois?: () => void) {
    const novo = { post, target, depois };
    setUltimo(novo);
    setPedido(novo);
  }

  async function confirmar() {
    if (!pedido || excluindo) return;
    setExcluindo(true);
    try {
      await deleteTarget(pedido.target.id);
      toast.success(pedido.target.status === 'published' ? 'Excluído do ATENTA.' : 'Excluído.');
      setPedido(null);
      pedido.depois?.();
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setExcluindo(false);
    }
  }

  const confirmacao = (
    <Dialog open={pedido !== null} onOpenChange={(aberto) => !aberto && !excluindo && setPedido(null)}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        {ultimo && (
          <>
            <DialogHeader>
              <DialogTitle>Excluir este post do ATENTA?</DialogTitle>
              <DialogDescription>
                {PLATFORM_LABELS[ultimo.target.platform]} — {ultimo.target.account_name} · {quandoDoPost(ultimo.post)}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              {oQueAconteceAoExcluir(ultimo.post, ultimo.target).map((frase) => (
                <p key={frase}>{frase}</p>
              ))}
            </div>
            <DialogFooter>
              {/* "Voltar" e não "Cancelar": cancelar é outra ação deste mesmo post. */}
              <Button type="button" variant="outline" onClick={() => setPedido(null)} disabled={excluindo}>
                Voltar
              </Button>
              <Button type="button" variant="destructive" onClick={confirmar} disabled={excluindo}>
                <Trash2 className="size-4" />
                {excluindo ? 'Excluindo…' : 'Excluir do ATENTA'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );

  return { excluir, confirmacao };
}
