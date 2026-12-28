import { useState } from 'react';
import { TriangleAlert, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import { useScheduler } from '@/store';
import type { Account, Platform } from '@/lib/types';
import { PLATFORMS, PLATFORM_LABELS } from '@/lib/platforms';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ViewHeader } from '@/components/ui/view-header';
import { PlatformAvatar } from './PlatformAvatar';

const STATUS_PILL: Record<Account['status'], { label: string; cls: string }> = {
  active: { label: 'Conectada', cls: 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300' },
  needs_reauth: { label: 'Reautenticar', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' },
  disabled: { label: 'Desativada', cls: 'bg-muted text-muted-foreground' },
};

const TITULO = 'mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground';

// Instagram e Facebook são autenticados juntos pelo mesmo consentimento da Meta.
function ehMeta(platform: Platform): boolean {
  return platform === 'instagram' || platform === 'facebook';
}

function conectar(platform: Platform): void {
  window.location.href = `/api/connect/${ehMeta(platform) ? 'meta' : platform}`;
}

// A seleção do Facebook substitui a anterior em vez de somar (ver AcessoPerdidoDialog).
function AvisoMarqueTodas() {
  return (
    <>
      {' '}
      No Facebook, <b>marque também as que já estão aqui</b>: a que ficar desmarcada perde o acesso.
    </>
  );
}

export function ConnectionsView({ onBack }: { onBack: () => void }) {
  const { accounts, reload } = useScheduler();
  const [busy, setBusy] = useState<string | null>(null);
  const temMeta = accounts.some((a) => ehMeta(a.platform) && a.status !== 'disabled');
  const conectadas = PLATFORMS.filter((p) => accounts.some((a) => a.platform === p));
  const disponiveis = PLATFORMS.filter((p) => !conectadas.includes(p));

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


  return (
    <Card className="h-full">
      <ViewHeader title="Conexões" description="Conecte as contas onde você vai publicar." onBack={onBack} />

      <CardContent className="min-h-0 flex-1 overflow-auto">
        <div className="space-y-6 pb-2">
          {conectadas.length > 0 && (
            <section>
              <h3 className={TITULO}>Conectadas</h3>
              {/* `items-start`: cada card tem a altura do que lista. Esticar todos até o maior da linha
                  abria um vão no meio de quem tem menos contas. */}
              <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {conectadas.map((platform) => {
                  const platformAccounts = accounts.filter((a) => a.platform === platform);
                  return (
                    <Card key={platform} size="sm" className="gap-3">
                      {/* `flex` explícito: o CardHeader é grid, e só `flex-row` deixava o ícone em cima do nome. */}
                      <CardHeader className="flex items-center gap-2">
                        <PlatformAvatar platform={platform} />
                        <CardTitle className="text-sm">{PLATFORM_LABELS[platform]}</CardTitle>
                      </CardHeader>

                      <CardContent className="flex flex-col gap-2">
                        {platformAccounts.map((a) => (
                          <div key={a.id} className="group flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2">
                            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm">
                              {a.display_name}
                              {/* O aviso que faltava: uma conta conectada antes dos escopos de métrica
                                  volta vazia na coleta, e "vazio" é indistinguível de "ainda sem
                                  números". Foi assim que o post_metrics ficou zerado sem ninguém ver. */}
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
                              {/* Sempre visível no toque, revelado no hover no mouse: ação destrutiva
                                  escondida atrás de hover é inalcançável em tela sensível ao toque. */}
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
                        ))}

                        <div className="space-y-2 pt-1">
                          {ehMeta(platform) && (
                            <p className="text-xs text-muted-foreground">
                              Instagram e Facebook conectam juntos pela Meta.
                              {/* Só com conta já conectada: é aí que existe algo a perder, e o botão ao lado
                                  diz "Conectar outra", que convida a marcar só a nova. */}
                              {temMeta && <AvisoMarqueTodas />}
                            </p>
                          )}
                          <Button variant="outline" className="w-full" onClick={() => conectar(platform)}>
                            Conectar outra
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          {/* Rede sem conta não tem o que listar: é uma linha com o botão ao lado do nome, não um card
              alto com um vão no meio. */}
          {disponiveis.length > 0 && (
            <section>
              {conectadas.length > 0 && <h3 className={TITULO}>Conectar outra rede</h3>}
              <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {disponiveis.map((platform) => (
                  <Card key={platform} size="sm">
                    <CardContent className="flex items-center gap-2">
                      <PlatformAvatar platform={platform} />
                      <div className="min-w-0 flex-1">
                        <CardTitle className="text-sm">{PLATFORM_LABELS[platform]}</CardTitle>
                        {ehMeta(platform) && (
                          <p className="text-xs text-muted-foreground">
                            Junto com o {platform === 'instagram' ? 'Facebook' : 'Instagram'}.
                            {temMeta && <AvisoMarqueTodas />}
                          </p>
                        )}
                      </div>
                      <Button className="shrink-0" onClick={() => conectar(platform)}>
                        Conectar
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
