import { useState } from 'react';
import { TriangleAlert, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import { useScheduler } from '@/store';
import type { Account, Platform } from '@/lib/types';
import { PLATFORMS, PLATFORM_COLORS, PLATFORM_LABELS } from '@/lib/platforms';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ViewHeader } from '@/components/ui/view-header';
import { PlatformAvatar } from './PlatformAvatar';
import { PlatformIcon } from './PlatformIcon';

const STATUS_PILL: Record<Account['status'], { label: string; cls: string }> = {
  active: { label: 'Conectada', cls: 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300' },
  needs_reauth: { label: 'Reautenticar', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' },
  disabled: { label: 'Desativada', cls: 'bg-muted text-muted-foreground' },
};

// O que se conecta de uma vez só. Instagram e Facebook são um grupo porque passam pelo MESMO
// consentimento da Meta: dois cards prometiam duas conexões separadas e repetiam o mesmo aviso.
interface Grupo {
  rota: string;
  nome: string;
  redes: Platform[];
}

const GRUPOS: Grupo[] = [
  { rota: 'meta', nome: 'Instagram e Facebook', redes: ['instagram', 'facebook'] },
  ...PLATFORMS.filter((p) => p !== 'instagram' && p !== 'facebook').map((p) => ({
    rota: p,
    nome: PLATFORM_LABELS[p],
    redes: [p],
  })),
];

function conectar(grupo: Grupo): void {
  window.location.href = `/api/connect/${grupo.rota}`;
}

function Logos({ grupo }: { grupo: Grupo }) {
  return (
    <span className="flex shrink-0 gap-1">
      {grupo.redes.map((p) => (
        <PlatformAvatar key={p} platform={p} size="md" />
      ))}
    </span>
  );
}

export function ConnectionsView({ onBack }: { onBack: () => void }) {
  const { accounts, reload } = useScheduler();
  const [busy, setBusy] = useState<string | null>(null);
  const contasDe = (g: Grupo) => g.redes.flatMap((p) => accounts.filter((a) => a.platform === p));
  const conectados = GRUPOS.filter((g) => contasDe(g).length > 0);
  const disponiveis = GRUPOS.filter((g) => !conectados.includes(g));
  // A Meta tem coluna própria: é o card mais alto, e ao lado de um curto abria um vão embaixo dele.
  const colunas = [conectados.filter((g) => g.rota === 'meta'), conectados.filter((g) => g.rota !== 'meta')].filter(
    (c) => c.length > 0
  );

  // Desconectar apaga o token no servidor. A confirmação existe porque a ação é irreversível pelo
  // app — voltar exige passar pelo consentimento da rede social de novo.
  async function disconnect(id: string, nome: string) {
    if (!window.confirm(`Desconectar "${nome}"? O acesso é apagado agora, e reconectar exige passar pelo consentimento da rede de novo.`)) return;
    setBusy(id);
    try {
      const res = await fetch(`/api/accounts/${id}`, { method: 'DELETE', credentials: 'include' });
      const json = (await res.json().catch(() => null)) as { error?: string; removida?: boolean } | null;
      if (!res.ok) throw new Error(json?.error ?? 'Não foi possível desconectar.');
      toast.success(
        json?.removida
          ? `${nome} desconectada.`
          : `${nome} desconectada — o histórico do que já foi publicado continua no painel.`
      );
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível desconectar.');
    } finally {
      setBusy(null);
    }
  }

  function linhaDaConta(a: Account, comLogo: boolean) {
    return (
      <div key={a.id} className="group flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          {comLogo && (
            <PlatformIcon platform={a.platform} className="size-4 shrink-0" style={{ color: PLATFORM_COLORS[a.platform] }} />
          )}
          <span className="truncate" title={a.display_name}>{a.display_name}</span>
          {/* O aviso que faltava: uma conta conectada antes dos escopos de métrica volta vazia na
              coleta, e "vazio" é indistinguível de "ainda sem números". Foi assim que o post_metrics
              ficou zerado sem ninguém ver. */}
          {a.metrics_ready === false && (
            <span
              title={`Sem métricas: falta ${(a.missing_scopes ?? []).join(', ')}. Reconecte esta conta para ativar.`}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
            >
              <TriangleAlert className="size-3" />
              sem métricas
            </span>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant="secondary" className={STATUS_PILL[a.status].cls}>
            {STATUS_PILL[a.status].label}
          </Badge>
          {/* Sempre visível no toque, revelado no hover no mouse: ação destrutiva escondida atrás de
              hover é inalcançável em tela sensível ao toque. */}
          <button
            type="button"
            aria-label={`Desconectar ${a.display_name}`}
            title="Desconectar"
            disabled={busy === a.id}
            onClick={() => void disconnect(a.id, a.display_name)}
            className="rounded-md p-1 text-muted-foreground transition-opacity hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            <Unlink className="size-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <Card className="h-full">
      <ViewHeader title="Conexões" description="Conecte as contas onde você vai publicar." onBack={onBack} />

      <CardContent className="min-h-0 flex-1 overflow-auto">
        {/* Colunas, não uma grade de cards: cada uma empilha os seus, então altura diferente não deixa
            buraco no meio nem card sobrando numa linha. Coluna vazia não é desenhada. */}
        <div className="grid items-start gap-4 pb-2 sm:grid-cols-2 xl:grid-cols-3">
          {colunas.map((grupos) => (
            <div key={grupos[0].rota} className="flex min-w-0 flex-col gap-4">
              {grupos.map((g) => (
                <Card key={g.rota} size="sm" className="gap-3">
                  {/* `flex` explícito: o CardHeader é grid, e só `flex-row` deixava o ícone em cima do nome. */}
                  <CardHeader className="flex items-center gap-2">
                    <Logos grupo={g} />
                    <CardTitle className="text-sm">{g.nome}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {contasDe(g).map((a) => linhaDaConta(a, g.redes.length > 1))}
                    {/* Na Meta a rede que faltou não tem card próprio, então a falta é dita aqui. */}
                    {g.redes
                      .filter((p) => !accounts.some((a) => a.platform === p))
                      .map((p) => (
                        <p key={p} className="px-3 py-1 text-xs text-muted-foreground">
                          Nenhuma conta do {PLATFORM_LABELS[p]} ainda.
                        </p>
                      ))}
                    {/* A seleção do Facebook substitui a anterior em vez de somar (ver AcessoPerdidoDialog),
                        e "Conectar outra" convida a marcar só a nova. */}
                    {g.rota === 'meta' && (
                      <p className="text-xs text-muted-foreground">
                        Na tela do Facebook, <b>marque também as que já estão aqui</b>: a que ficar desmarcada perde o
                        acesso.
                      </p>
                    )}
                    <Button variant="outline" className="mt-1 w-full" onClick={() => conectar(g)}>
                      Conectar outra
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          ))}

          {/* Rede sem conta não tem o que listar: uma linha cada, todas no mesmo card. */}
          {disponiveis.length > 0 && (
            <Card size="sm" className="gap-1">
              <CardHeader>
                <CardTitle className="text-sm">{conectados.length > 0 ? 'Conectar outra rede' : 'Escolha uma rede'}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {disponiveis.map((g) => (
                    <li key={g.rota} className="flex items-center gap-2 py-2.5">
                      <Logos grupo={g} />
                      <span className="min-w-0 flex-1 text-sm">{g.nome}</span>
                      <Button className="shrink-0" aria-label={`Conectar ${g.nome}`} onClick={() => conectar(g)}>
                        Conectar
                      </Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
