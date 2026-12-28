import { useState } from 'react';
import { toast } from 'sonner';
import { queueTarget } from '@/lib/api';
import { fmtDateTime, fmtQuando, isoToLocalInput, localToIso } from '@/lib/format';
import { precisaDeData } from '@/lib/quando';
import type { Post, Target } from '@/lib/types';
import { useScheduler } from '@/store';
import { SchedulePicker } from './SchedulePicker';

interface Pedido {
  post: Post;
  target: Target;
  depois?: () => void;
}

/**
 * "p/ fila", o mesmo na Lista e no detalhe do post.
 *
 * Com uma data que ainda vai chegar, é um clique. Sem data, ou com a data vencida, abre o seletor
 * antes: a fila cobra a data, e o clique publicaria na hora um post que a pessoa só queria agendar.
 * O aviso final diz QUANDO sai, que é o que ela precisa conferir.
 *
 * Renderize o `seletor` devolvido em qualquer lugar do componente; ele só aparece quando precisa.
 */
export function useMandarPraFila() {
  const { reload } = useScheduler();
  const [pedido, setPedido] = useState<Pedido | null>(null);

  async function enviar({ target, depois }: Pedido, iso?: string) {
    try {
      const { scheduled_for } = await queueTarget(target.id, iso);
      const quando = fmtQuando(scheduled_for);
      toast.success(target.options?.lembrete === true ? `Marcado: ${quando} o sino avisa pra você postar.` : `Na fila: sai ${quando}.`);
      depois?.();
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  function mandar(post: Post, target: Target, depois?: () => void) {
    const novo = { post, target, depois };
    if (precisaDeData(post)) setPedido(novo);
    else void enviar(novo);
  }

  const notas: string[] = [];
  if (pedido && !pedido.post.sem_data) notas.push(`A data que estava marcada (${fmtDateTime(pedido.post.scheduled_for)}) já passou.`);
  if (typeof pedido?.target.options?.sequencia === 'string') {
    notas.push(
      'Vale pra sequência toda: um Story por minuto a partir desta hora. Os outros continuam como rascunho até você mandar cada um pra fila.'
    );
  }

  const seletor = (
    <SchedulePicker
      open={pedido !== null}
      initial={pedido && !pedido.post.sem_data ? isoToLocalInput(pedido.post.scheduled_for) : undefined}
      nota={notas.join(' ') || undefined}
      confirmLabel="Mandar pra fila"
      onOpenChange={(aberto) => !aberto && setPedido(null)}
      onConfirm={(local) => {
        if (!pedido) return;
        setPedido(null);
        void enviar(pedido, localToIso(local));
      }}
    />
  );

  return { mandar, seletor };
}
