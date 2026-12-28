import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TriangleAlert, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import { useScheduler } from '@/store';
import type { Account, Platform } from '@/lib/types';
import { PLATFORMS, PLATFORM_LABELS } from '@/lib/platforms';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ViewHeader } from '@/components/ui/view-header';
import { PlatformAvatar } from './PlatformAvatar';
import { AntesDeConectarDialog } from './AntesDeConectarDialog';
import { getRedesDisponiveis } from '@/lib/api';
import { conectarRede } from '@/lib/conectar';
import { noApp } from '@/lib/nativo';
import { REDE_DE_CONEXAO } from '@/lib/permissoes';
import type { RedeDeConexao } from '@/lib/permissoes';

const STATUS_PILL: Record<Account['status'], { label: string; cls: string }> = {
  active: { label: 'Conectada', cls: 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300' },
  needs_reauth: { label: 'Reautenticar', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' },
  disabled: { label: 'Desativada', cls: 'bg-muted text-muted-foreground' },
};

const TITULO = 'mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground';

// Uma forma só pra tudo na tela: logo, nome, uma linha de apoio e a ação à direita. `auto-rows-fr`
// iguala também as fileiras entre si, senão a que tem linha de apoio fica mais alta que a outra.
const GRADE = 'grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-3';

// Instagram e Facebook são autenticados juntos pelo mesmo consentimento da Meta.
const PAR_DA_META: Partial<Record<Platform, Platform>> = { instagram: 'facebook', facebook: 'instagram' };

function CartaoLinha({
  platform,
  nome,
  apoio,
  children,
}: {
  platform: Platform;
  nome: string;
  apoio?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card size="sm" className="justify-center">
      <CardContent className="flex items-center gap-2">
        <PlatformAvatar platform={platform} />
        <div className="min-w-0 flex-1">
          <CardTitle className="truncate text-sm" title={nome}>
            {nome}
          </CardTitle>
          {apoio && <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{apoio}</div>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

export function ConnectionsView({ onBack }: { onBack: () => void }) {
  const { accounts, reload, loading, erro } = useScheduler();
  const [busy, setBusy] = useState<string | null>(null);
  // A rede fica guardada depois de fechar, senão o texto sumiria no meio da saída do diálogo.
  const [antes, setAntes] = useState<{ rede: RedeDeConexao; open: boolean }>({ rede: 'meta', open: false });
  const quemAbriu = useRef<HTMLButtonElement | null>(null);

  // Rede sem credencial no servidor só levava a um erro técnico. `null` = não deu pra saber: oferece todas.
  const [redes, setRedes] = useState<string[] | null>(null);
  useEffect(() => {
    let vivo = true;
    void getRedesDisponiveis().then((r) => vivo && setRedes(r));
    return () => {
      vivo = false;
    };
  }, []);

  function conectar(platform: Platform, botao: HTMLButtonElement) {
    const rede = REDE_DE_CONEXAO[platform];
    // No app de iPhone o consentimento é no Safari, que abre esta mesma tela: a explicação é lida lá,
    // e não duas vezes.
    if (noApp) {
      conectarRede(rede);
      return;
    }
    quemAbriu.current = botao;
    setAntes({ rede, open: true });
  }

  const contas = PLATFORMS.flatMap((p) => accounts.filter((a) => a.platform === p));
  const temMeta = accounts.some((a) => PAR_DA_META[a.platform] && a.status !== 'disabled');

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
      <ViewHeader title="Conexões" description="Onde você vai publicar. Antes de sair daqui, mostramos o que cada rede pede." onBack={onBack} />

      <CardContent className="min-h-0 flex-1 overflow-auto">
        <div className="space-y-6 pb-2">
          {/* Sem isto, falha ao carregar era idêntica a "nenhuma conta conectada", e a pessoa
              conectava de novo o que já estava conectado. */}
          {loading && erro && (
            <EmptyState size="sm" title="Não consegui carregar suas contas">
              Elas continuam conectadas, não precisa conectar de novo. {erro}
            </EmptyState>
          )}

          {contas.length > 0 && (
            <section>
              <h3 className={TITULO}>Suas contas</h3>
              <div className={GRADE}>
                {contas.map((a) => (
                  <CartaoLinha
                    key={a.id}
                    platform={a.platform}
                    nome={a.display_name}
                    apoio={
                      <>
                        <Badge variant="secondary" className={STATUS_PILL[a.status].cls}>
                          {STATUS_PILL[a.status].label}
                        </Badge>
                        {/* O aviso que faltava: uma conta conectada antes dos escopos de métrica volta
                            vazia na coleta, e "vazio" é indistinguível de "ainda sem números". Foi assim
                            que o post_metrics ficou zerado sem ninguém ver. */}
                        {a.metrics_ready === false && (
                          <span
                            title={`Sem métricas: falta ${(a.missing_scopes ?? []).join(', ')}. Reconecte esta conta para ativar.`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                          >
                            <TriangleAlert className="size-3" />
                            sem métricas
                          </span>
                        )}
                      </>
                    }
                  >
                    <button
                      type="button"
                      aria-label={`Desconectar ${a.display_name}`}
                      title="Desconectar"
                      disabled={busy === a.id}
                      onClick={() => void disconnect(a.id, a.display_name)}
                      className="shrink-0 rounded-md p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                    >
                      <Unlink className="size-4" />
                    </button>
                  </CartaoLinha>
                ))}
              </div>
            </section>
          )}

          <section>
            {contas.length > 0 && <h3 className={TITULO}>Conectar</h3>}
            <div className={GRADE}>
              {PLATFORMS.map((p) => {
                const par = PAR_DA_META[p];
                const jaTem = contas.some((a) => a.platform === p);
                const indisponivel = !!redes && !redes.includes(REDE_DE_CONEXAO[p]);
                return (
                  <CartaoLinha
                    key={p}
                    platform={p}
                    nome={PLATFORM_LABELS[p]}
                    apoio={indisponivel ? 'Ainda não dá para conectar.' : par && `Junto com o ${PLATFORM_LABELS[par]}.`}
                  >
                    {!indisponivel && (
                      <Button
                        variant={jaTem ? 'outline' : 'default'}
                        className="shrink-0"
                        aria-label={`${jaTem ? 'Conectar outra conta do' : 'Conectar'} ${PLATFORM_LABELS[p]}`}
                        onClick={(e) => conectar(p, e.currentTarget)}
                      >
                        {jaTem ? 'Conectar outra' : 'Conectar'}
                      </Button>
                    )}
                  </CartaoLinha>
                );
              })}
            </div>
          </section>
        </div>
      </CardContent>

      <AntesDeConectarDialog
        rede={antes.rede}
        open={antes.open}
        temContaDaMeta={temMeta}
        onClose={() => setAntes((a) => ({ ...a, open: false }))}
        onFechou={() => quemAbriu.current?.focus()}
      />
    </Card>
  );
}
