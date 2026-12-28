import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ChevronRight, Eye, Heart, Plus, Send, TrendingDown, TrendingUp } from 'lucide-react';
import type { FollowerRow, PostMetricRow, ProximoPost } from '@/lib/api';
import { getFollowers, getMetrics } from '@/lib/api';
import { PLATFORM_FORMATS } from '@/lib/platforms';
import { fmtQuando } from '@/lib/format';
import { useScheduler } from '@/store';
import { construirPendencias } from '@/lib/pendencias';
import type { PainelDestino, Pendencia } from '@/lib/pendencias';
import { primeirosPassos } from '@/lib/primeirosPassos';
import { perfilDaVez, perfilLembrado } from '@/lib/perfilEscolhido';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ViewHeader } from '@/components/ui/view-header';
import { EmptyState } from '@/components/ui/empty-state';
import { PlatformIcon } from './PlatformIcon';
import { PerfilNoPainel } from './PerfilNoPainel';
import { PrimeirosPassos } from './PrimeirosPassos';
import { Thumb } from './Thumb';

const nf = new Intl.NumberFormat('pt-BR');
const n = (v: number) => nf.format(v);
const signed = (v: number) => (v > 0 ? `+${nf.format(v)}` : nf.format(v));

/**
 * O painel responde "o que precisa de mim agora?", e não "quantos posts eu tenho".
 *
 * A diferença é a razão da tela existir. Um grid de contadores — 4 rascunhos, 7 na fila — é bonito
 * no primeiro dia e vira decoração no terceiro, porque nenhum daqueles números muda uma decisão:
 * você acabou de agendar, já sabe quantos são. Ferramenta de publicação séria (Buffer, Later) por
 * isso mesmo não tem painel de resumo — a fila É a home.
 *
 * O que justifica um painel aqui é uma lacuna concreta: o RASCUNHO é invisível. Ele some no meio da
 * lista e, passado o dia, fica pra trás e ninguém mais o encontra — e rascunho nunca publica sozinho,
 * por mais que a data chegue.
 * Cada linha daqui, portanto, é uma pendência com ação, não uma estatística.
 */

/** De quanto em quanto o painel se atualiza. Igual ao poll do store, pra não divergirem na tela. */
const POLL_MS = 30_000;

/**
 * Card clicável do sistema brutalista: levanta no hover, afunda no clique (web/design.md).
 *
 * A sombra deslocada continua ROXA mesmo na pendência grave. A tinta é o `--brand` em toda
 * superfície do app; trocá-la por vermelho faria o card parecer de outro sistema. A urgência é dita
 * pela borda, pelo fundo e pelo ícone — a mesma linguagem da barra de alerta.
 */
const CARD_BASE =
  'w-full cursor-pointer rounded-xl border-2 shadow-[3px_3px_0_0_var(--brand)] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_0_var(--brand)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none';

export function HomeView({
  onIr,
  onAbrirPost,
  onNovoPost,
}: {
  /** Leva a outra tela, já filtrada quando for o caso. */
  onIr: (destino: PainelDestino) => void;
  /** Abre o detalhe de um destino do bloco "Sai a seguir". */
  onAbrirPost: (postId: string, targetId: string) => void;
  /** Abre o compositor em branco. Sem sugerir data: quem escolhe quando é a pessoa. */
  onNovoPost: () => void;
}) {
  // `summary` vem do store (compartilhado com o sino de notificações do cabeçalho — ver
  // NotificationsBell): buscar de novo aqui criaria dois polls independentes que podem discordar
  // por uma fração de segundo. `metrics`/`followers` continuam locais, com poll próprio de 30s,
  // porque só esta tela e o Insights precisam deles.
  const { accounts, summary: resumo, erro: erroDoResumo } = useScheduler();
  // `null` é "ainda não chegou". Com `[]` no lugar, abrir o Painel mostrava "Nenhuma métrica coletada
  // ainda" por um instante, até pra quem tem centenas de posts medidos.
  const [metrics, setMetrics] = useState<PostMetricRow[] | null>(null);
  const [followers, setFollowers] = useState<FollowerRow[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      // As métricas vêm das MESMAS rotas que os Insights consomem, de propósito: se o painel
      // somasse por conta própria no servidor, as duas telas poderiam mostrar alcances diferentes
      // — e duas telas que discordam sobre o próprio número custam mais confiança do que a
      // requisição extra economiza.
      const [m, f] = await Promise.all([getMetrics(), getFollowers()]);
      setMetrics(m.metrics);
      setFollowers(f.followers);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void carregar();
    const t = setInterval(() => void carregar(), POLL_MS);
    return () => clearInterval(t);
  }, [carregar]);

  const desempenho = useMemo(() => {
    const alcance = (metrics ?? []).reduce((s, m) => s + (m.reach ?? 0), 0);
    const curtidas = (metrics ?? []).reduce((s, m) => s + (m.likes ?? 0), 0);
    const saldo = followers.reduce((s, f) => s + ((f.followers ?? 0) - (f.followers_first ?? f.followers ?? 0)), 0);
    return { alcance, curtidas, saldo, temSeguidores: followers.some((f) => f.followers != null) };
  }, [metrics, followers]);

  const publicados = resumo?.por_status.published ?? metrics?.length ?? 0;
  const saldo = desempenho.temSeguidores ? signed(desempenho.saldo) : '—';
  // Os quatro no mesmo corpo: encolher só o que não cabe faria o maior número parecer o menos importante.
  const numeroLongo = [n(desempenho.alcance), n(desempenho.curtidas), saldo, n(publicados)].some((v) => v.length > 6);

  const pendencias = useMemo(() => construirPendencias(resumo, accounts), [resumo, accounts]);
  // Enquanto faltar algum, os blocos que só teriam vazio pra mostrar saem: "Tudo em dia" seria
  // mentira, e "Nada na fila" repetiria o passo que já está na lista.
  const passos = useMemo(() => (resumo ? primeirosPassos(accounts, resumo.ja_agendou) : null), [resumo, accounts]);
  const tudoVazio = !passos && pendencias.length === 0 && resumo?.proximos.length === 0;

  const instagram = perfilDaVez(accounts, perfilLembrado());
  const perfil = instagram && resumo && (
    <PerfilNoPainel
      key={instagram.id}
      account={instagram}
      versao={JSON.stringify([resumo.por_status, resumo.proximos.map((p) => [p.target_id, p.scheduled_for])])}
      className={CARD_BASE}
      onAbrir={() => onIr({ tipo: 'planejar' })}
    />
  );
  const perfilAoLado = !passos && !!perfil;
  const gradeDeNumeros = `grid grid-cols-2 gap-3 ${perfilAoLado ? '' : 'lg:grid-cols-4'}`;
  const botaoAgendar = (
    <Button size="lg" className="w-full sm:w-auto" onClick={onNovoPost}>
      <Plus className="size-4" />
      Agendar post
    </Button>
  );

  return (
    <Card className="h-full">
      <ViewHeader title="Painel" description="O que precisa de você, e o que sai a seguir." />
      {/* pb-6 pra a sombra deslocada do último card não ser cortada pelo scroll. */}
      <CardContent className="min-h-0 flex-1 overflow-auto pb-6">
        {erro ? (
          <EmptyState title="Não consegui carregar o painel">{erro}</EmptyState>
        ) : !resumo && erroDoResumo ? (
          <EmptyState title="Não consegui carregar o painel">{erroDoResumo}</EmptyState>
        ) : !resumo ? (
          <EmptyState title="Carregando…" />
        ) : (
          /* GRADES DE CARDS, não faixas.
             A primeira versão empilhava linhas de largura total, e numa tela larga cada linha virava
             uma faixa com o texto num canto e o resto vazio — o olho atravessava a tela inteira pra
             ligar as duas pontas de uma informação que cabia num palmo.
             O card quadrado resolve os dois problemas de uma vez: ocupa a largura em colunas e, por
             ser alto, abre espaço pra HIERARQUIA de verdade dentro dele — o número em corpo grande
             como herói, o rótulo abaixo, o detalhe apagado no rodapé. Numa faixa, tudo isso era uma
             linha só de texto do mesmo tamanho.
             O teto de largura existe porque isto é superfície de leitura: sem ele, a grade continua
             esticando e os cards voltam a virar retângulos.
             AS COLUNAS SÃO FIXAS, e a fileira incompleta (três itens numa grade de cinco) fica com
             espaço à direita de propósito. A alternativa testada — casar o número de colunas com o
             número de itens, pra fechar a fileira — piora tudo: com três próximos os cards ficam de
             quase quinhentos pixels e a capa domina a tela inteira, e o card de pendência volta a
             ser a faixa achatada que a grade veio substituir. O módulo constante é o que faz uma
             grade parecer uma grade; sobra à direita lê-se como "são três", não como defeito. */
          <div className="mx-auto w-full max-w-[1500px] space-y-6">
            {/* Vazio aqui é UMA LINHA, não uma ilustração grande, e os dois vazios juntos são uma linha só.
                Antes eles enchiam a tela do celular, e "Como foi" começava logo abaixo do corte: quem tem
                meses de números abria o Painel e via só dois desenhos. */}
            {tudoVazio ? (
              <EmptyState art="comemorando" size="linha" title="Tudo em dia" action={botaoAgendar}>
                Nada esperando por você, e nada na fila.
              </EmptyState>
            ) : (
              <>
                {(pendencias.length > 0 || !passos) && (
                  <Secao titulo="Precisa de você">
                    {pendencias.length === 0 ? (
                      <EmptyState art="comemorando" size="linha" title="Tudo em dia">
                        Nada esperando por você.
                      </EmptyState>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        {pendencias.map((p, i) => (
                          <PendenciaCard key={p.id} p={p} i={i} onIr={() => onIr(p.destino)} />
                        ))}
                      </div>
                    )}
                  </Secao>
                )}

                {passos && (
                  <Secao titulo="Primeiros passos">
                    <PrimeirosPassos
                      passos={passos}
                      perfil={perfil}
                      onConectar={() => onIr({ tipo: 'conexoes' })}
                      onAgendar={onNovoPost}
                      onPlanejar={() => onIr({ tipo: 'planejar' })}
                    />
                  </Secao>
                )}
              </>
            )}

            {/* O PERFIL VEM LOGO DEPOIS DAS PENDÊNCIAS, antes da fila: é ele que mostra pra que serve o resto,
                e embaixo dela saía da tela do celular assim que houvesse um post agendado. O que está na
                fila aparece nele também, com etiqueta. No computador, a fila e os números ficam ao lado.
                Nos primeiros passos ele já está junto deles (`PrimeirosPassos`). */}
            <div className={perfilAoLado ? 'grid gap-6 md:grid-cols-[20rem_minmax(0,1fr)] lg:grid-cols-[22rem_minmax(0,1fr)]' : undefined}>
              {perfilAoLado && <Secao titulo="Seu perfil">{perfil}</Secao>}

              <div className="min-w-0 space-y-6">
                {(resumo.proximos.length > 0 || (!passos && !tudoVazio)) && (
                  <Secao titulo="Sai a seguir">
                    {resumo.proximos.length === 0 ? (
                      <EmptyState art="tranquilo" size="linha" title="Nada na fila" action={botaoAgendar}>
                        O que você agendar aparece aqui.
                      </EmptyState>
                    ) : (
                      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${perfilAoLado ? 'md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5' : 'lg:grid-cols-5'}`}>
                        {resumo.proximos.map((p, i) => (
                          <ProximoCard key={p.target_id} p={p} i={i} onAbrir={() => onAbrirPost(p.post_id, p.target_id)} />
                        ))}
                      </div>
                    )}
                  </Secao>
                )}

                {(!passos || (metrics?.length ?? 0) > 0) && (
                  <Secao titulo="Como foi">
                    {/* Sem nenhuma métrica ainda, três zeros dizem "seus posts não renderam nada" — que é
                        falso e desanimador. Uma linha convidando pro Insights é honesta. */}
                    {!metrics ? (
                      <div className={gradeDeNumeros} role="status" aria-label="Carregando os números">
                        {[0, 1, 2, 3].map((i) => (
                          <div key={i} className="h-36 animate-pulse rounded-xl bg-muted" />
                        ))}
                      </div>
                    ) : metrics.length === 0 ? (
                      <LinhaInsights onIr={() => onIr({ tipo: 'insights' })}>
                        Nenhuma métrica coletada ainda.
                      </LinhaInsights>
                    ) : (
                      <div className="space-y-3">
                        <div className={gradeDeNumeros}>
                          <Numero icone={<Eye className="size-4" />} rotulo="Alcance" valor={n(desempenho.alcance)} longo={numeroLongo} />
                          <Numero icone={<Heart className="size-4" />} rotulo="Curtidas" valor={n(desempenho.curtidas)} longo={numeroLongo} />
                          <Numero
                            icone={desempenho.saldo < 0 ? <TrendingDown className="size-4" /> : <TrendingUp className="size-4" />}
                            rotulo="Saldo de seguidores"
                            valor={saldo}
                            longo={numeroLongo}
                          />
                          <Numero
                            icone={<Send className="size-4" />}
                            rotulo="Publicações"
                            valor={n(publicados)}
                            longo={numeroLongo}
                          />
                        </div>
                        <LinhaInsights onIr={() => onIr({ tipo: 'insights' })}>
                          Somando tudo o que já foi publicado.
                        </LinhaInsights>
                      </div>
                    )}
                  </Secao>
                )}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Card de pendência: ícone no topo, número em corpo grande, rótulo, e o detalhe apagado no rodapé.
 *
 * A leitura acontece nessa ordem e em três pesos diferentes — é o que a faixa larga não permitia,
 * onde número, rótulo e detalhe eram todos texto do mesmo tamanho na mesma linha.
 */
function PendenciaCard({ p, i, onIr }: { p: Pendencia; i: number; onIr: () => void }) {
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, delay: Math.min(i * 0.03, 0.3) }}
      onClick={onIr}
      className={`${CARD_BASE} flex h-full flex-col items-start gap-3 p-4 text-left ${
        p.grave ? 'border-destructive/40 bg-destructive/10' : p.chama ? 'border-brand bg-primary' : 'border-brand bg-card'
      }`}
    >
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-full ${
          p.grave
            ? 'bg-destructive/15 text-destructive'
            : p.chama
              ? 'border-2 border-brand bg-card text-foreground'
              : 'bg-primary text-primary-foreground'
        }`}
      >
        {p.icone}
      </span>
      <span className="mt-auto block w-full leading-none">
        <span className="block text-4xl font-bold tabular-nums">{p.quantidade}</span>
        <span className="mt-1.5 block text-sm font-semibold leading-tight">{p.titulo}</span>
        <span
          className={`mt-1.5 flex items-center gap-1 text-xs leading-tight ${p.chama ? 'text-foreground' : 'text-muted-foreground'}`}
        >
          {p.detalhe}
          <ChevronRight className="size-3 shrink-0" />
        </span>
      </span>
    </motion.button>
  );
}

/**
 * Card do que sai a seguir: a CAPA é o herói, ocupando o quadrado inteiro do topo.
 *
 * É o princípio nº 1 do design system aplicado aqui — quem reconhece um post é a imagem, não a
 * legenda. Na versão em faixa a capa era uma miniatura de 44px ao lado do texto, e olhar o painel
 * não dizia o que ia sair, só que algo ia.
 *
 * O horário fica SOBRE a imagem, num selo: é a informação decisiva do card ("falta muito?"), e em
 * cima da capa ela é lida junto com ela, em vez de disputar espaço com a legenda embaixo.
 */
function ProximoCard({ p, i, onAbrir }: { p: ProximoPost; i: number; onAbrir: () => void }) {
  const formato = PLATFORM_FORMATS[p.platform]?.find((f) => f.id === p.formato)?.label;
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, delay: Math.min(i * 0.03, 0.3) }}
      onClick={onAbrir}
      className={`${CARD_BASE} flex flex-col overflow-hidden border-brand bg-card text-left`}
    >
      <span className="relative block aspect-square w-full overflow-hidden bg-secondary">
        {p.media ? (
          <Thumb media={p.media} fill />
        ) : (
          <span className="grid size-full place-items-center">
            <PlatformIcon platform={p.platform} className="size-8 opacity-40" />
          </span>
        )}
        {/* Selo claro com borda, e não texto solto sobre a foto: a capa pode ser clara ou escura,
            e só o contraste do texto não sobrevive às duas. */}
        <span className="absolute left-1.5 top-1.5 rounded-md border-2 border-brand bg-card px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
          {fmtQuando(p.scheduled_for)}
        </span>
      </span>
      <span className="block min-w-0 p-2.5 leading-snug">
        <span className="block truncate text-sm font-semibold">
          {p.titulo || <span className="text-muted-foreground">sem legenda</span>}
        </span>
        <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
          <PlatformIcon platform={p.platform} className="size-3.5 shrink-0" />
          <span className="truncate">{p.account_name}</span>
          {formato && <span className="shrink-0">· {formato}</span>}
          {p.voce_posta && <span className="shrink-0">· você posta</span>}
        </span>
      </span>
    </motion.button>
  );
}

/** Bloco com título — mesmo formato dos Insights, pro olho reconhecer a divisão nas duas telas. */
function Secao({ titulo, className, children }: { titulo: string; className?: string; children: ReactNode }) {
  return (
    <section className={className}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      {children}
    </section>
  );
}

/**
 * Card estático: número sem hover nenhum, porque não navega — é assim que se distingue de um card
 * clicável num relance (ver web/design.md). Mesma composição do card de pendência.
 *
 * SEM altura mínima: a grade já iguala os cards de uma fileira pela altura do mais alto, então um
 * piso fixo só servia pra criar um vão de ar no meio dos que têm texto curto — foi exatamente o
 * que aconteceu com 13rem. Quem dá presença ao card é o corpo do número, não o espaço vazio.
 */
function Numero({
  icone,
  rotulo,
  valor,
  longo,
}: {
  icone: ReactNode;
  rotulo: string;
  valor: string;
  /** Algum dos números da fileira passa de 6 caracteres, que é o que cabe em corpo grande no celular. */
  longo: boolean;
}) {
  return (
    <div className="flex h-full flex-col items-start gap-3 rounded-xl border-2 border-brand bg-card p-4 shadow-[3px_3px_0_0_var(--brand)]">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-accent-foreground">
        {icone}
      </span>
      <span className="mt-auto block leading-none">
        {/* Em tela estreita o corpo acompanha a largura: o cartão tem meia tela, e o número não quebra. */}
        <span
          className={`block font-bold tabular-nums lg:text-4xl ${longo ? 'text-[min(1.5rem,5.6vw)]' : 'text-[min(2.25rem,8.8vw)]'}`}
        >
          {valor}
        </span>
        <span className="mt-1.5 block text-sm font-semibold leading-tight">{rotulo}</span>
      </span>
    </div>
  );
}

function LinhaInsights({ children, onIr }: { children: ReactNode; onIr: () => void }) {
  return (
    <button
      type="button"
      onClick={onIr}
      className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground transition-colors hover:bg-muted/40"
    >
      {children}
      <span className="ml-auto flex shrink-0 items-center gap-1 font-medium text-accent-foreground">
        ver Insights
        <ArrowRight className="size-3.5" />
      </span>
    </button>
  );
}
