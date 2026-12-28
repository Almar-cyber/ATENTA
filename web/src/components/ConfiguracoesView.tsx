import { useState } from 'react';
import { Link2, Smile, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ViewHeader } from '@/components/ui/view-header';
import { AvatarDialog } from '@/components/AvatarDialog';
import { AvatarUsuario } from '@/components/AvatarUsuario';
import { ExcluirContaDialog } from '@/components/ExcluirContaDialog';
import type { SessionUser } from '@/lib/auth';

/**
 * Configurações da conta: quem você é aqui e, no fim, excluir a conta.
 *
 * Existe porque "Excluir conta" estava solto no menu do avatar, ao lado de "Sair", e uma ação
 * dessas não é atalho do dia a dia: é um ajuste que se procura quando se quer, como nas
 * configurações de qualquer app. Fica no FIM da tela, num bloco próprio, e a App Store continua
 * satisfeita: ela pede que seja fácil de achar, não que esteja a um toque.
 *
 * Mesma família de Conexões: tela de segundo nível, com Voltar, que não acende nenhum dos quatro
 * destinos do cabeçalho.
 */
export function ConfiguracoesView({
  user,
  onBack,
  onOpenConnections,
  onProfileChanged,
  onSignedOut,
}: {
  user: SessionUser;
  onBack: () => void;
  onOpenConnections: () => void;
  onProfileChanged: () => void;
  onSignedOut: () => void;
}) {
  const [avatarAberto, setAvatarAberto] = useState(false);
  const [excluirAberto, setExcluirAberto] = useState(false);

  return (
    <Card className="h-full">
      <ViewHeader title="Configurações" description="A sua conta no ATENTA." onBack={onBack} />
      <CardContent className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          <section aria-labelledby="config-conta" className="rounded-xl border p-4">
            <h3 id="config-conta" className="text-sm font-semibold">
              Conta
            </h3>
            <div className="mt-3 flex items-center gap-3">
              <span className="size-12 shrink-0 overflow-hidden rounded-full border-2 border-brand">
                <AvatarUsuario user={user} size={44} />
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium">{user.name}</p>
                <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setAvatarAberto(true)}>
                <Smile className="size-4" />
                Personalizar avatar
              </Button>
              <Button variant="outline" onClick={onOpenConnections}>
                <Link2 className="size-4" />
                Conexões
              </Button>
            </div>
          </section>

          <section aria-labelledby="config-excluir" className="rounded-xl border border-destructive/40 p-4">
            <h3 id="config-excluir" className="text-sm font-semibold">
              Excluir conta
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Apaga a sua conta e tudo o que está no ATENTA, na hora e sem volta. O que já foi publicado continua nas
              redes.
            </p>
            <Button variant="destructive" className="mt-3" onClick={() => setExcluirAberto(true)}>
              <Trash2 className="size-4" />
              Excluir conta
            </Button>
          </section>
        </div>
      </CardContent>

      <AvatarDialog user={user} open={avatarAberto} onClose={() => setAvatarAberto(false)} onSaved={onProfileChanged} />
      <ExcluirContaDialog
        email={user.email}
        open={excluirAberto}
        onClose={() => setExcluirAberto(false)}
        // A sessão já caiu no servidor; revalidar é o que leva à tela de entrar.
        onExcluida={onSignedOut}
      />
    </Card>
  );
}
