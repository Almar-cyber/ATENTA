import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InlineAlert } from '@/components/ui/inline-alert';
import { conectarRede } from '@/lib/conectar';
import { EXPLICACOES } from '@/lib/permissoes';
import type { RedeDeConexao } from '@/lib/permissoes';

/**
 * O que a pessoa autoriza, antes de sair pra página da rede.
 *
 * A lista de permissões que a rede mostra é larga e escrita por ela ("gerenciar negócios", "gerenciar
 * comentários"), e chegava sem aviso, na hora em que mais se desiste. Aqui a mesma lista vem em palavras
 * de gente, com o motivo das que assustam, o que é preciso ter e como desfazer.
 *
 * É um diálogo, e não texto nos cards de Conexões, porque eles são todos do mesmo tamanho de propósito
 * e porque a explicação só interessa na hora de conectar aquela rede.
 *
 * Quem reconecta a partir de um erro (`ConexaoFalhouDialog` e irmãos) não passa por aqui: acabou de ler.
 */
export function AntesDeConectarDialog({
  rede,
  open,
  temContaDaMeta,
  onClose,
  onFechou,
}: {
  rede: RedeDeConexao;
  open: boolean;
  /** Já há Instagram ou Facebook aqui: a escolha nova na tela do Facebook substitui a anterior. */
  temContaDaMeta: boolean;
  onClose: () => void;
  /** Depois de fechar: devolve o foco ao botão que abriu (o Radix só faz isso pelo DialogTrigger). */
  onFechou: () => void;
}) {
  const e = EXPLICACOES[rede];
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100dvh_-_2rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] flex-col sm:max-w-md"
        onCloseAutoFocus={(ev) => {
          ev.preventDefault();
          onFechou();
        }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="text-lg">Conectar {e.nome}</DialogTitle>
          <DialogDescription>{e.beneficio}</DialogDescription>
        </DialogHeader>

        {/* Só o miolo rola: numa tela baixa, os botões continuam à vista. */}
        <div className="-mx-4 min-h-0 space-y-4 overflow-y-auto px-4">
          {rede === 'meta' && temContaDaMeta && (
            <InlineAlert tone="info">
              Na tela do Facebook, <b>marque também os que já estão aqui</b>. O que ficar desmarcado perde o acesso.
            </InlineAlert>
          )}

          <Bloco titulo="O que você precisa ter">
            {e.precisa.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </Bloco>

          <Bloco titulo="O que o ATENTA vai poder fazer">
            {e.acessos.map((a) => (
              <li key={a.pode}>
                {a.pode}
                {a.porque && <span className="block text-xs text-muted-foreground">{a.porque}</span>}
              </li>
            ))}
          </Bloco>

          {e.aviso && <p className="text-muted-foreground">{e.aviso}</p>}

          <p className="border-t pt-3 text-muted-foreground">
            Você entra na página do {e.onde}, e o ATENTA não vê sua senha. Para desconectar, é aqui em Conexões, quando
            quiser.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={() => conectarRede(rede)}>
            Continuar no {e.onde}
          </Button>
          <Button variant="outline" onClick={onClose}>
            Agora não
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-semibold">{titulo}</h3>
      <ul className="mt-1.5 list-disc space-y-1.5 pl-5 marker:text-brand">{children}</ul>
    </section>
  );
}
