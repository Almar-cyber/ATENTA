import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { conectarRede } from '@/lib/conectar';

// O motivo vem do callback da Meta (`motivoSemInstagram` em src/worker.ts) na query de retorno.
export type MotivoSemInstagram = 'sem_vinculo' | 'sem_permissao' | 'erro';

export function lerMotivoSemInstagram(valor: string | null): MotivoSemInstagram | null {
  if (valor === null) return null;
  if (valor === 'sem_permissao' || valor === 'erro') return valor;
  // Valor desconhecido (versão nova do Worker com app antigo em cache): os três pontos de conferir
  // são a resposta que serve pra mais casos.
  return 'sem_vinculo';
}

const TEXTO: Record<MotivoSemInstagram, { titulo: string; intro: string }> = {
  sem_vinculo: {
    titulo: 'A Página entrou, o Instagram não',
    intro: 'O Facebook liberou a Página, mas nenhum Instagram ligado a ela. Confira os três pontos e conecte de novo:',
  },
  sem_permissao: {
    titulo: 'O acesso ao Instagram ficou desligado',
    intro:
      'Na tela do Facebook, a permissão do Instagram foi desmarcada — sem ela não dá nem pra ver a conta. ' +
      'Conecte de novo e, se abrir "Editar acesso", deixe tudo do Instagram ligado.',
  },
  erro: {
    titulo: 'O Facebook não entregou o Instagram',
    intro:
      'A Página entrou, mas o Facebook recusou quando pedimos o Instagram dela. Costuma ser passageiro: ' +
      'conecte de novo daqui a alguns minutos.',
  },
};

/**
 * Retorno da Meta em que a Página conectou e o Instagram não.
 *
 * Existe porque esse caso terminava em "Conta conectada com sucesso!" — a pessoa tinha ido conectar
 * o Instagram, via o modal verde, e na tela de Conexões o Instagram simplesmente não estava. Nada
 * dizia o que faltou. Os três pontos da lista são, nessa ordem, o que mais barra: conta pessoal,
 * conta sem Página, e conta não marcada no consentimento.
 */
export function InstagramAusenteDialog({
  motivo,
  onClose,
}: {
  motivo: MotivoSemInstagram | null;
  onClose: () => void;
}) {
  const texto = motivo ? TEXTO[motivo] : null;
  return (
    <Dialog open={motivo !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        {texto && (
          <>
            <DialogHeader className="items-center gap-3 text-center">
              <TriangleAlert className="size-12 text-amber-500" />
              <DialogTitle className="text-lg">{texto.titulo}</DialogTitle>
              <DialogDescription>{texto.intro}</DialogDescription>
            </DialogHeader>

            {motivo === 'sem_vinculo' && (
              <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
                <li>
                  <strong>É conta profissional.</strong> Conta pessoal não aparece pra nenhum agendador. No
                  Instagram: Configurações → Tipo de conta e ferramentas → mudar para Criador ou Empresa (é grátis).
                </li>
                <li>
                  <strong>Está ligada à Página.</strong> No Instagram: Editar perfil → Página, e escolha a Página
                  do Facebook que você acabou de conectar.
                </li>
                <li>
                  <strong>Está marcada na tela do Facebook.</strong> Quando ele perguntar quais contas do
                  Instagram liberar, marque a sua.
                </li>
              </ol>
            )}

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
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
