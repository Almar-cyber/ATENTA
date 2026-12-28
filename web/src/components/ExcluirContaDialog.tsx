import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InlineAlert } from '@/components/ui/inline-alert';
import { excluirConta } from '@/lib/auth';

/**
 * Excluir a conta, pelo fim da tela de Configurações (ver ConfiguracoesView).
 *
 * Antes era só por e-mail. A App Store e o Google Play exigem que a exclusão comece dentro do app,
 * e é também o que a página /data-deletion promete.
 *
 * Duas listas curtas em vez de um parágrafo, porque são duas perguntas diferentes que a pessoa faz
 * nesta hora: "o que eu perco aqui?" e "o que acontece com o que já publiquei?". A segunda é a que
 * assusta — sem ela, quem tem anos de posts acharia que eles somem do Instagram junto.
 *
 * A senha é pedida de novo de propósito (ver `excluirConta` em src/api.ts), e o erro aparece junto
 * do campo, não num toast: é ali que a pessoa vai corrigir.
 */
export function ExcluirContaDialog({
  email,
  open,
  onClose,
  onExcluida,
}: {
  email: string;
  open: boolean;
  onClose: () => void;
  onExcluida: () => void;
}) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Reabrir começa do zero: senha digitada não deve ficar esperando num diálogo fechado.
  useEffect(() => {
    if (!open) {
      setSenha('');
      setErro(null);
    }
  }, [open]);

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (!senha || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await excluirConta(senha);
      toast.success('Sua conta foi excluída.');
      onExcluida();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível excluir a conta.');
      setEnviando(false);
    }
  }

  return (
    // Fechar no meio do envio deixaria a pessoa sem saber se a conta foi apagada.
    <Dialog open={open} onOpenChange={(o) => !o && !enviando && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={confirmar} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Excluir sua conta</DialogTitle>
            <DialogDescription>
              A conta <span className="font-medium text-foreground">{email}</span> é apagada na hora, e não tem volta.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 text-sm">
            <div>
              <p className="font-medium">Some do ATENTA</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                <li>os posts agendados e os rascunhos — o que está na fila não sai mais</li>
                <li>as contas conectadas e o acesso a elas</li>
                <li>ideias, pilares e arquivos</li>
                <li>as métricas e os comentários lidos</li>
              </ul>
            </div>
            <div>
              <p className="font-medium">Fica nas redes</p>
              <p className="mt-1 text-muted-foreground">
                O que já foi publicado continua no seu perfil de cada rede. O ATENTA não tem permissão para apagar
                lá. Para tirar o ATENTA também da lista de apps de cada rede,{' '}
                <a
                  href="/data-deletion"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-accent-foreground underline-offset-4 hover:underline"
                >
                  veja onde fica em cada uma
                </a>
                .
              </p>
            </div>
          </div>

          <div>
            <Label htmlFor="excluir-senha">Digite sua senha para confirmar</Label>
            <Input
              id="excluir-senha"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => {
                setSenha(e.target.value);
                setErro(null);
              }}
              aria-invalid={erro ? true : undefined}
              aria-describedby={erro ? 'excluir-erro' : undefined}
              className="mt-1.5"
            />
            {erro && (
              <div id="excluir-erro" className="mt-2">
                <InlineAlert>{erro}</InlineAlert>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={enviando}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={!senha || enviando}>
              <Trash2 className="size-4" />
              {enviando ? 'Excluindo…' : 'Excluir minha conta'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
