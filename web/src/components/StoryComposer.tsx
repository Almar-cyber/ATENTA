import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { AlertTriangle, Crop, ImagePlus, LayoutPanelLeft, ScanLine, StickyNote, X } from 'lucide-react';
import { aviso, textoDoErro } from '@/lib/aviso';
import { ignorarAvisos } from '@/components/ui/dialog';
import { InlineAlert } from '@/components/ui/inline-alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useScheduler } from '@/store';
import { onStory, requestConnections } from '@/lib/composer-bus';
import { fmtQuando, localToIso } from '@/lib/format';
import { readMediaMetadata } from '@/lib/mediaMetadata';
import { ALLOWED_MIME_TYPES, isVideoMime } from '@/lib/platforms';
import { STORY_GAP_MINUTES, atalhosDeQuando, criarSequenciaDeStories, problemaDoStory, subirFila } from '@/lib/stories';
import { STORY_H, STORY_W, eh916, fotoInteira, prepararFoto } from '@/lib/storyImage';
import type { ProgressoUpload } from '@/lib/stories';
import type { QueuedMedia } from '@/lib/types';
import type { MediaMetadata } from '@/lib/mediaMetadata';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useMediaUrl, videoPosterUrl } from '@/lib/useMediaUrl';
import { moveItem } from '@/lib/gridOrder';
import { usePressDrag } from '@/lib/usePressDrag';
import { CollageDialog } from './CollageDialog';
import type { EstadoColagem, FotoColagem } from './CollageDialog';
import { MediaCropDialog } from './MediaCropDialog';
import { SchedulePicker } from './SchedulePicker';
import { StoryPreview } from './StoryPreview';
import { barraDeStatusClara } from '@/lib/nativo';

/**
 * "Story primeiro": tocar em Story abre a GALERIA no mesmo toque, e o que se escolhe já aparece
 * tocando em tela cheia, como no app do Instagram.
 *
 * O caminho antigo era o do post — Novo post, conta, formato Story, anexar, agendar, escolher a hora,
 * confirmar: oito toques, com a pré-visualização duas telas abaixo do formulário no celular. Num
 * Story a decisão é visual (como fica, em que ordem), então a peça vem primeiro e o formulário
 * depois, reduzido ao que o Story tem: quando sai, quem publica e a nota.
 *
 * Só Instagram: é a única rede com Story. Quem quer o mesmo arquivo noutra rede ao mesmo tempo
 * continua tendo o compositor de post, onde o formato Story segue existindo.
 *
 * Três cuidados que não são enfeite:
 * - **O seletor de arquivos abre DENTRO do toque.** O editor fica sempre montado e clica no
 *   `<input type=file>` no mesmo instante em que ouve `requestStory` — o navegador ignora, sem
 *   erro, um seletor pedido fora do gesto (ver composer-bus). Cancelar a galeria não abre nada.
 * - **A fita de quadros reordena com o mesmo gesto do resto do app** (`usePressDrag`), sem `draggable`:
 *   no iPhone o arraste do sistema cancela o nosso.
 * - **Tocar numa miniatura PARA a prévia naquele quadro.** Andando sozinha, a prévia trocaria de
 *   Story no meio de um enquadramento.
 */

type Quando = { tipo: 'agora' } | { tipo: 'em'; local: string };

function contagem(n: number): string {
  return n === 1 ? 'Story' : `${n} Stories`;
}

export function StoryComposer() {
  const { accounts, reload } = useScheduler();
  const largo = useMediaQuery('(min-width: 768px)');

  const instagrams = useMemo(
    () => accounts.filter((a) => a.platform === 'instagram' && a.status === 'active'),
    [accounts]
  );
  // O listener do barramento é registrado uma vez; lendo o ref ele vê as contas de agora.
  const instagramsRef = useRef(instagrams);
  instagramsRef.current = instagrams;

  const [aberto, setAberto] = useState(false);
  const [contaId, setContaId] = useState<string | null>(null);
  const conta = instagrams.find((a) => a.id === contaId) ?? instagrams[0];
  const [quadros, setQuadros] = useState<QueuedMedia[]>([]);
  const [sel, setSel] = useState(0);
  const [irPara, setIrPara] = useState<{ indice: number; pedido: number }>();
  const [nota, setNota] = useState('');
  const [quando, setQuando] = useState<Quando>({ tipo: 'agora' });
  const [noApp, setNoApp] = useState(false);
  const [zonas, setZonas] = useState(false);
  const [folha, setFolha] = useState<null | 'ajustes' | 'nota'>(null);
  const [recortando, setRecortando] = useState<string | null>(null);
  const [escolhendoHora, setEscolhendoHora] = useState(false);
  const [descartar, setDescartar] = useState(false);
  // O que deu errado, dentro do editor: em cima do botão de publicar ou, com a folha fechada, em cima da
  // fita. Ele ocupa a tela toda, e um aviso no pé taparia o "Próximo".
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState<ProgressoUpload | null>(null);
  // A foto como veio da galeria, quando o que vai subir é outra (montada em 9:16 ou recortada): é
  // dela que o Enquadrar parte, e é pra ela que "Foto inteira" volta.
  const [origens, setOrigens] = useState<Record<string, { file: File } & MediaMetadata>>({});
  // Quem a pessoa recortou pra preencher a tela, em vez de deixar inteira com o fundo.
  const [recortados, setRecortados] = useState<Record<string, boolean>>({});
  // Quadros que são colagem, com o que basta pra reabri-la (as fotos, como estavam, e o layout).
  const [colagens, setColagens] = useState<Record<string, EstadoColagem>>({});
  // O editor de colagem aberto: `key` do quadro que se edita, ou nulo pra uma colagem nova.
  const [colando, setColando] = useState<{ key: string | null; disponiveis: FotoColagem[] } | null>(null);

  // A tela é preta de ponta a ponta: no app de iPhone, relógio e bateria passam a claros enquanto
  // ela está aberta, senão somem no fundo. No navegador não faz nada.
  useEffect(() => {
    if (!aberto) return;
    barraDeStatusClara(true);
    return () => {
      barraDeStatusClara(false);
    };
  }, [aberto]);

  const inputRef = useRef<HTMLInputElement>(null);
  const notaRef = useRef<HTMLTextAreaElement>(null);
  const folhaRef = useRef<HTMLDivElement>(null);
  // O mesmo input serve pra começar e pra acrescentar: quem pediu decide o que fazer com a escolha.
  const acrescentando = useRef(false);
  const contaPedida = useRef<string | null>(null);

  const atual = quadros[Math.min(sel, Math.max(0, quadros.length - 1))];
  const problemas = quadros.map(problemaDoStory);
  const primeiroProblema = problemas.findIndex(Boolean);

  const ir = useCallback((i: number) => {
    setSel(i);
    setIrPara((p) => ({ indice: i, pedido: (p?.pedido ?? 0) + 1 }));
  }, []);

  useEffect(
    () =>
      onStory(({ accountId }) => {
        const lista = instagramsRef.current;
        if (lista.length === 0) {
          aviso.info('Conecte uma conta do Instagram pra agendar Story.');
          requestConnections();
          return;
        }
        contaPedida.current = lista.some((a) => a.id === accountId) ? accountId! : lista[0].id;
        acrescentando.current = false;
        // Síncrono, dentro do toque que pediu: é o que faz a galeria abrir (ver composer-bus).
        inputRef.current?.click();
      }),
    []
  );

  function zerar() {
    setErro(null);
    setQuadros([]);
    setOrigens({});
    setRecortados({});
    setSel(0);
    setIrPara(undefined);
    setNota('');
    setQuando({ tipo: 'agora' });
    setNoApp(false);
    setZonas(false);
    setFolha(null);
    setRecortando(null);
    setDescartar(false);
    setColagens({});
    setColando(null);
  }

  function fecharDeVez() {
    setAberto(false);
    zerar();
  }

  // Fechar com Story montado pergunta antes: no app é o mesmo "Descartar?", e perder uma seleção de
  // seis fotos por um toque no X custa caro.
  function pedirFechar() {
    if (enviando) return;
    if (quadros.length) setDescartar(true);
    else fecharDeVez();
  }

  async function aoEscolher(files: FileList | null) {
    const lista = Array.from(files ?? []);
    if (inputRef.current) inputRef.current.value = '';
    if (!lista.length) return;
    const recusados = lista.filter((f) => !ALLOWED_MIME_TYPES.includes(f.type));
    const recusa = recusados.length
      ? `Não suportado: ${recusados.map((f) => `${f.name} (${f.type || 'tipo desconhecido'})`).join(', ')}. Use JPEG, PNG, MP4 ou MOV — RAW de câmera precisa ser exportado antes.`
      : null;
    const novos: QueuedMedia[] = lista
      .filter((f) => ALLOWED_MIME_TYPES.includes(f.type))
      .map((file) => ({ key: crypto.randomUUID(), file, name: file.name, mime_type: file.type }));
    // Nada serviu: com o editor fechado não há onde escrever isso, então vai no pé da página.
    if (!novos.length) return aberto ? setErro(recusa) : aviso.erro(recusa);

    if (acrescentando.current) {
      const antes = quadros.length;
      setQuadros((q) => [...q, ...novos]);
      ir(antes);
    } else {
      zerar();
      setContaId(contaPedida.current);
      setQuadros(novos);
      setAberto(true);
    }
    setErro(recusa);

    // O resto chega depois: o editor abre na hora, sem esperar ler cada vídeo nem montar cada foto.
    await Promise.all(novos.map(preparar));
  }

  // As medidas acendem o vídeo longo demais; a foto fora de 9:16 (ou PNG) é trocada pela versão que
  // vai subir, montada como o app mostra (ver storyImage).
  async function preparar(n: QueuedMedia) {
    const original = n.file!;
    const meta = await readMediaMetadata(original);
    let pronta: File | null = null;
    try {
      pronta = await prepararFoto(original, meta.width, meta.height);
    } catch {
      // Sem a montagem a foto sobe como veio; quem decide se ela serve é o servidor.
    }
    if (!pronta) {
      trocar(n.key, meta);
      return;
    }
    const metaPronta = await readMediaMetadata(pronta);
    setOrigens((o) => ({ ...o, [n.key]: { file: original, ...meta } }));
    trocar(n.key, { file: pronta, name: pronta.name, mime_type: pronta.type, ...metaPronta });
  }

  function trocar(key: string, mudanca: Partial<QueuedMedia>) {
    // Arquivo novo apaga o upload antigo: depois de um envio que falhou no meio, o quadro trazia o
    // assetId da versão anterior, e a nova (recortada, remontada) nunca subiria.
    const limpar = mudanca.file ? { assetId: undefined } : {};
    setQuadros((q) => q.map((item) => (item.key === key ? { ...item, ...mudanca, ...limpar } : item)));
  }

  function acrescentar() {
    acrescentando.current = true;
    inputRef.current?.click();
  }

  function remover(key: string) {
    const i = quadros.findIndex((q) => q.key === key);
    const prox = quadros.filter((q) => q.key !== key);
    if (!prox.length) {
      fecharDeVez();
      return;
    }
    setQuadros(prox);
    ir(Math.min(i, prox.length - 1));
  }

  // O quadro selecionado continua selecionado depois de mudar de lugar.
  function mover(de: string, para: string): boolean {
    const a = quadros.findIndex((q) => q.key === de);
    const b = quadros.findIndex((q) => q.key === para);
    if (a === -1 || b === -1 || a === b) return false;
    const prox = moveItem(quadros, a, b);
    setQuadros(prox);
    const i = prox.findIndex((q) => q.key === atual?.key);
    if (i !== -1) ir(i);
    return true;
  }
  const arraste = usePressDrag(mover);

  async function aplicarRecorte(key: string, recorte: File) {
    const item = quadros.find((q) => q.key === key);
    if (item?.file && !origens[key]) {
      const { file, width, height } = item;
      setOrigens((o) => ({ ...o, [key]: { file, width, height } }));
    }
    const meta = await readMediaMetadata(recorte);
    trocar(key, { file: recorte, name: recorte.name, mime_type: recorte.type, ...meta });
    setRecortados((r) => ({ ...r, [key]: true }));
    setRecortando(null);
  }

  async function voltarInteira(key: string) {
    const origem = origens[key];
    if (!origem) return;
    try {
      const inteira = await fotoInteira(origem.file);
      const meta = await readMediaMetadata(inteira);
      trocar(key, { file: inteira, name: inteira.name, mime_type: inteira.type, ...meta });
      setRecortados((r) => ({ ...r, [key]: false }));
      setErro(null);
    } catch (err) {
      setErro(textoDoErro(err));
    }
  }

  // ---- Colagem. As fotos entram na ordem da fita; as que o layout usa saem da fita e viram um
  // quadro só, no lugar da primeira delas. Desfazer (Separar) devolve cada uma ao seu lugar.
  async function abrirColagem() {
    if (atual && colagens[atual.key]) {
      setColando({ key: atual.key, disponiveis: [] });
      return;
    }
    const fotos = quadros.filter((q) => q.file && !isVideoMime(q.mime_type) && !colagens[q.key]);
    const disponiveis = await Promise.all(
      fotos.map(async (q): Promise<FotoColagem> => {
        // A foto como veio da galeria: a montada em 9:16 já tem o degradê, e a recortada perdeu as bordas.
        const origem = origens[q.key];
        const file = origem?.file ?? q.file!;
        let width = origem ? origem.width : q.width;
        let height = origem ? origem.height : q.height;
        if (!width || !height) ({ width, height } = await readMediaMetadata(file));
        return { id: q.key, file, width: width ?? 0, height: height ?? 0, quadro: q };
      })
    );
    setColando({ key: null, disponiveis: disponiveis.filter((f) => f.width && f.height) });
  }

  // Fotos que saem de uma colagem voltam a ser quadros. As que vieram da fita voltam como eram; as
  // escolhidas dentro da colagem nascem agora e passam pela mesma montagem de qualquer foto nova.
  function restaurar(fotos: FotoColagem[]): QueuedMedia[] {
    const quadrosDeVolta = fotos.map(
      (f): QueuedMedia =>
        f.quadro ?? { key: crypto.randomUUID(), file: f.file, name: f.file.name, mime_type: f.file.type, width: f.width, height: f.height }
    );
    for (const q of quadrosDeVolta) {
      // Pronto é quem já foi trocado pela versão montada. Sem isso (foto nova, ou levada pra colagem
      // antes de a montagem terminar), monta de novo.
      const origem = origens[q.key];
      if (!origem || q.file === origem.file) void preparar(q);
    }
    return quadrosDeVolta;
  }

  function aplicarColagem(estado: EstadoColagem, arquivo: File, sobras: FotoColagem[]) {
    if (!colando) return;
    const montado = { file: arquivo, name: arquivo.name, mime_type: arquivo.type, width: STORY_W, height: STORY_H, assetId: undefined };
    if (colando.key) {
      const key = colando.key;
      const i = quadros.findIndex((q) => q.key === key);
      if (i !== -1) {
        // Quem saiu da colagem (layout menor, foto trocada) volta logo depois dela, em vez de sumir.
        const prox = quadros.slice();
        prox.splice(i, 1, { ...quadros[i], ...montado }, ...restaurar(sobras));
        setQuadros(prox);
        ir(i);
      }
      setColagens((m) => ({ ...m, [key]: estado }));
    } else {
      const key = crypto.randomUUID();
      const usados = new Set(estado.fotos.flatMap((f) => (f.quadro ? [f.quadro.key] : [])));
      const primeiro = quadros.findIndex((q) => usados.has(q.key));
      const ate = primeiro === -1 ? sel + 1 : primeiro;
      const pos = quadros.slice(0, ate).filter((q) => !usados.has(q.key)).length;
      const prox = quadros.filter((q) => !usados.has(q.key));
      prox.splice(pos, 0, { key, ...montado });
      setQuadros(prox);
      setColagens((m) => ({ ...m, [key]: estado }));
      ir(pos);
    }
    setColando(null);
  }

  function separarColagem(key: string) {
    const estado = colagens[key];
    const i = quadros.findIndex((q) => q.key === key);
    if (!estado || i === -1) return;
    const prox = quadros.slice();
    prox.splice(i, 1, ...restaurar(estado.fotos));
    setQuadros(prox);
    setColagens(({ [key]: _, ...resto }) => resto);
    ir(i);
  }

  async function enviar(rascunho: boolean) {
    if (!conta || !quadros.length) return;
    // Rascunho pula a checagem, como no compositor: é guardar antes de estar pronto.
    if (!rascunho && primeiroProblema !== -1) {
      ir(primeiroProblema);
      setErro(`Story ${primeiroProblema + 1}: ${problemas[primeiroProblema]}`);
      return;
    }
    // "Agora" num rascunho não faz sentido — viraria rascunho atrasado no Painel no mesmo minuto.
    // Fica sem data, e a hora se escolhe ao mandar pra fila.
    const inicio = quando.tipo === 'em' ? new Date(localToIso(quando.local)).getTime() : rascunho ? null : Date.now();

    setErro(null);
    setEnviando(true);
    try {
      const midias = await subirFila(quadros, setProgresso);
      setProgresso(null);
      await criarSequenciaDeStories({
        base: {
          body: nota,
          instagram_story_lembrete: noApp || undefined,
          save_as: rascunho ? 'draft' : undefined,
        },
        contas: [conta.id],
        midias,
        inicio,
      });
      const n = midias.length;
      aviso.ok(
        rascunho
          ? `${n === 1 ? 'Story salvo' : `${n} Stories salvos`} como rascunho${inicio === null ? ', sem data' : ''}.`
          : noApp
            ? // Não "agendado": nada sai sozinho, e a pessoa precisa saber disso ao fechar.
              `${n === 1 ? 'Story marcado' : `${n} Stories marcados`} — na hora, o sino avisa pra você postar.`
            : quando.tipo === 'agora'
              ? n === 1
                ? 'Story na fila — sai em instantes.'
                : `${n} Stories na fila — saem um a cada ${STORY_GAP_MINUTES}min, a partir de agora.`
              : n === 1
                ? `Story agendado pra ${fmtQuando(new Date(inicio ?? Date.now()).toISOString())}.`
                : `${n} Stories agendados, um a cada ${STORY_GAP_MINUTES}min.`
      );
      fecharDeVez();
      await reload();
    } catch (err) {
      setErro(textoDoErro(err));
    } finally {
      setEnviando(false);
      // No finally: upload que falha no meio deixaria o botão preso na porcentagem em que parou.
      setProgresso(null);
    }
  }

  // A folha do celular recebe o foco ao abrir — senão o leitor de tela continua lendo o palco, que
  // ficou inerte por baixo.
  useEffect(() => {
    if (folha) folhaRef.current?.focus();
  }, [folha]);

  const n = quadros.length;
  const ehColagem = !!(atual && colagens[atual.key]);
  const fotosLivres = quadros.filter((q) => !isVideoMime(q.mime_type) && !colagens[q.key]).length;
  const rotuloEnviar = progresso
    ? `Enviando ${progresso.total > 1 ? `${progresso.atual} de ${progresso.total} · ` : ''}${Math.round(progresso.fracao * 100)}%`
    : enviando
      ? 'Agendando…'
      : noApp
        ? n === 1
          ? 'Agendar lembrete'
          : `Agendar ${n} lembretes`
        : quando.tipo === 'agora'
          ? n === 1
            ? 'Publicar agora'
            : `Publicar ${n} agora`
          : `Agendar ${contagem(n)}`;

  const opcoesQuando = atalhosDeQuando(new Date());
  const escolhidoFora = quando.tipo === 'em' && !opcoesQuando.some((o) => o.local === quando.local);

  const ajustes = (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Quando sai</h3>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={quando.tipo === 'agora' ? 'default' : 'outline'}
            aria-pressed={quando.tipo === 'agora'}
            onClick={() => setQuando({ tipo: 'agora' })}
          >
            Agora
          </Button>
          {opcoesQuando.map((o) => {
            const ativo = quando.tipo === 'em' && quando.local === o.local;
            return (
              <Button
                key={o.rotulo}
                type="button"
                variant={ativo ? 'default' : 'outline'}
                aria-pressed={ativo}
                onClick={() => setQuando({ tipo: 'em', local: o.local })}
              >
                {o.rotulo}
              </Button>
            );
          })}
          <Button
            type="button"
            variant={escolhidoFora ? 'default' : 'outline'}
            aria-pressed={escolhidoFora}
            onClick={() => setEscolhendoHora(true)}
          >
            {escolhidoFora && quando.tipo === 'em' ? fmtQuando(localToIso(quando.local)) : 'Escolher…'}
          </Button>
        </div>
        {n > 1 && (
          <p className="text-xs text-muted-foreground">
            Um a cada {STORY_GAP_MINUTES}min, nesta ordem. O seguinte só sai depois que o anterior saiu.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 id="story-quem" className="text-sm font-semibold">
          Quem publica
        </h3>
        {/* As duas dicas são RESSALVAS, não descrições (mesma régua do compositor): o que a API não
            faz, e o que o ATENTA faz no lugar — é o que decide a escolha. */}
        <div role="radiogroup" aria-labelledby="story-quem" className="grid gap-2">
          <Opcao ativa={!noApp} onEscolher={() => setNoApp(false)} titulo="O ATENTA, na hora">
            Sai só a imagem ou o vídeo: a API não põe música, figurinha nem link.
          </Opcao>
          <Opcao ativa={noApp} onEscolher={() => setNoApp(true)} titulo="Eu, no app">
            Na hora, o sino avisa e te entrega o arquivo pra compartilhar no Instagram — aí dá pra pôr
            música, figurinha e link.
          </Opcao>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="story-nota" className="text-sm font-semibold">
            Nota pra você
          </label>
          <span className="text-xs text-muted-foreground">não é publicada</span>
        </div>
        <Textarea
          id="story-nota"
          ref={notaRef}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="A música, quem marcar, o link…"
          rows={3}
        />
      </section>

      <div className="space-y-2">
        {erro && <InlineAlert role="alert">{erro}</InlineAlert>}
        <Button type="button" size="lg" className="w-full" disabled={enviando || !conta} onClick={() => enviar(false)}>
          {rotuloEnviar}
        </Button>
        <Button type="button" variant="outline" className="w-full" disabled={enviando || !conta} onClick={() => enviar(true)}>
          Salvar como rascunho
        </Button>
      </div>
    </div>
  );

  const ferramentas = (
    <>
      <Ferramenta
        sobreFoto={!largo}
        rotulo="Enquadrar"
        icone={Crop}
        desligada={!atual || isVideoMime(atual.mime_type)}
        motivo="Vídeo não dá pra enquadrar aqui"
        // Numa colagem, enquadrar é dentro de cada caixa: abre o editor dela.
        onClick={() => atual && (ehColagem ? abrirColagem() : setRecortando(atual.key))}
      />
      <Ferramenta
        sobreFoto={!largo}
        // "Layout", com o ícone do app: é o nome que quem usa o Instagram procura (ver lib/colagem).
        rotulo="Layout"
        icone={LayoutPanelLeft}
        ativa={ehColagem}
        desligada={!ehColagem && !fotosLivres}
        motivo="Layout é só de foto"
        onClick={abrirColagem}
      />
      <Ferramenta
        sobreFoto={!largo}
        rotulo="Nota"
        icone={StickyNote}
        ativa={!!nota.trim()}
        onClick={() => (largo ? notaRef.current?.focus() : setFolha('nota'))}
      />
      <Ferramenta sobreFoto={!largo} rotulo="Cobertas" icone={ScanLine} ativa={zonas} onClick={() => setZonas((z) => !z)} />
    </>
  );

  // O palco cabe na altura que sobra: barra do topo, fita e (no celular) o rodapé com o Próximo.
  // Com um erro escrito acima da fita, sobra menos: sem descontar, a prévia ficava por cima do texto.
  const erroNaFita = !!erro && !largo && !folha;
  const largura = largo
    ? 'min(400px, calc((100dvh - 11rem) * 9 / 16))'
    : `min(calc(100vw - 1.5rem), calc((100dvh - ${erroNaFita ? '17.5rem' : '11.5rem'}) * 9 / 16))`;

  const fita = (
    <div ref={arraste.containerRef} className="flex min-w-0 items-center gap-2 overflow-x-auto px-1 py-2">
      {quadros.map((q, i) => (
        <Miniatura
          key={q.key}
          item={q}
          indice={i}
          ativa={q.key === atual?.key}
          aviso={!!problemas[i]}
          arraste={arraste.itemProps(q.key, true)}
          onTocar={() => ir(i)}
          onRemover={() => remover(q.key)}
        />
      ))}
      <button
        type="button"
        onClick={acrescentar}
        aria-label="Adicionar da galeria"
        title="Adicionar da galeria"
        className="grid h-16 aspect-[9/16] shrink-0 place-items-center rounded-md border-2 border-dashed border-white/40 text-white/80 transition-colors hover:border-primary hover:text-white"
      >
        <ImagePlus className="size-4" />
      </button>
    </div>
  );

  const avisoDoQuadro = atual && problemaDoStory(atual);
  const colagemAtual = atual ? colagens[atual.key] : undefined;
  const origemAtual = atual ? origens[atual.key] : undefined;
  // "Fora de 9:16" se mede na foto como veio: a que vai subir já foi montada em 9:16.
  const fotoFora = !!origemAtual && !eh916(origemAtual.width, origemAtual.height);
  const videoFora = !!atual && isVideoMime(atual.mime_type) && !!atual.width && !eh916(atual.width, atual.height);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png,video/mp4,video/quicktime"
        onChange={(e) => aoEscolher(e.target.files)}
      />

      <DialogPrimitive.Root open={aberto} onOpenChange={(v) => !v && pedirFechar()}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Content
            aria-describedby="story-composer-ajuda"
            // O foco entra no editor, não no X: um anel branco em volta do fechar a cada Story
            // aberto pareceria defeito pra quem chegou tocando. O Tab ainda começa por ele.
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              (e.currentTarget as HTMLElement | null)?.focus();
            }}
            onEscapeKeyDown={(e) => {
              // Esc fecha a folha antes de fechar o editor — a mesma ordem do toque fora.
              if (folha) {
                e.preventDefault();
                setFolha(null);
              }
            }}
            onInteractOutside={ignorarAvisos}
            className="fixed inset-0 z-50 flex bg-black text-white outline-none"
          >
            <DialogPrimitive.Title className="sr-only">Novo Story</DialogPrimitive.Title>
            <p id="story-composer-ajuda" className="sr-only">
              Toque à direita da prévia pra avançar, à esquerda pra voltar, segure pra pausar. Segure e arraste uma
              miniatura pra mudar a ordem.
            </p>

            <div className="relative flex min-w-0 flex-1 flex-col" inert={!!folha}>
              <div className="flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1">
                <button
                  type="button"
                  onClick={pedirFechar}
                  aria-label="Fechar"
                  className="grid size-10 place-items-center rounded-full hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <X className="size-5" />
                </button>
                {instagrams.length > 1 ? (
                  // Como no app: tocar no @ troca de conta. Só com mais de uma — com uma, é texto.
                  <Select value={conta?.id} onValueChange={setContaId}>
                    <SelectTrigger aria-label="Conta do Story" className="h-9 max-w-[60vw] border-white/30 bg-white/10 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {instagrams.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.display_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="truncate text-sm font-semibold">{conta?.display_name}</span>
                )}
                <span className="ml-auto shrink-0 text-xs text-white/70">
                  {contagem(n)}
                </span>
              </div>

              <div className="flex min-h-0 flex-1 items-center justify-center gap-4 px-3">
                <div className="relative">
                  {aberto && conta && (
                    <StoryPreview
                      platform="instagram"
                      accountName={conta.display_name}
                      media={quadros}
                      quando={quando.tipo === 'em' ? localToIso(quando.local) : undefined}
                      largura={largura}
                      rodape={false}
                      onIndice={setSel}
                      zonas={zonas}
                      irPara={irPara}
                    />
                  )}
                  {/* No celular as ferramentas ficam sobre a prévia, como no app; abaixo do
                      botão de pausar, que mora no canto de cima. */}
                  {!largo && <div className="absolute right-2 top-16 flex flex-col gap-3">{ferramentas}</div>}
                  {atual && (avisoDoQuadro || colagemAtual || fotoFora || videoFora) && (
                    <div className="absolute inset-x-2 bottom-3 flex justify-center">
                      {avisoDoQuadro ? (
                        <p className="flex items-center gap-1.5 rounded-lg bg-destructive px-2.5 py-1.5 text-xs font-medium text-white">
                          <AlertTriangle className="size-3.5 shrink-0" />
                          {avisoDoQuadro}
                        </p>
                      ) : colagemAtual ? (
                        // Separar é a saída da colagem (nada de beco sem saída): cada foto volta a
                        // ser um Story, no lugar em que a colagem estava.
                        <div className="flex items-center gap-1 whitespace-nowrap rounded-lg bg-black/65 py-1 pl-2.5 pr-1 text-xs backdrop-blur-sm">
                          <span className="mr-1">Layout de {colagemAtual.fotos.length} fotos</span>
                          <button
                            type="button"
                            onClick={abrirColagem}
                            className="rounded-md bg-primary px-2 py-1 font-semibold text-primary-foreground"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => separarColagem(atual.key)}
                            className="rounded-md px-2 py-1 font-semibold hover:bg-white/15"
                          >
                            Separar
                          </button>
                        </div>
                      ) : fotoFora ? (
                        // Como o app: a foto entra inteira, e preencher a tela é escolha — lá é
                        // pinçar, aqui é o Enquadrar. O botão faz o que o texto oferece.
                        <div className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-black/65 py-1 pl-2.5 pr-1 text-xs backdrop-blur-sm">
                          <span>{recortados[atual.key] ? 'Recortada pra tela cheia' : 'Foto inteira, com fundo'}</span>
                          <button
                            type="button"
                            onClick={() => (recortados[atual.key] ? voltarInteira(atual.key) : setRecortando(atual.key))}
                            className="rounded-md bg-primary px-2 py-1 font-semibold text-primary-foreground"
                          >
                            {recortados[atual.key] ? 'Foto inteira' : 'Preencher a tela'}
                          </button>
                        </div>
                      ) : (
                        // Vídeo não se monta aqui, e o que a API faz com ele fora de 9:16 não está escrito.
                        <p className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs backdrop-blur-sm">
                          Vídeo fora de 9:16 — pode sair cortado
                        </p>
                      )}
                    </div>
                  )}
                </div>
                {largo && <div className="flex flex-col gap-4">{ferramentas}</div>}
              </div>

              {erroNaFita && (
                <InlineAlert role="alert" onFechar={() => setErro(null)} className="mx-3 my-2 shrink-0 bg-card">
                  <p className="line-clamp-3">{erro}</p>
                </InlineAlert>
              )}
              <div className="flex shrink-0 items-center gap-3 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div className="min-w-0 flex-1">{fita}</div>
                {!largo && (
                  <Button type="button" size="lg" onClick={() => setFolha('ajustes')} className="shrink-0">
                    Próximo
                  </Button>
                )}
              </div>
            </div>

            {largo && (
              <aside className="flex w-[380px] shrink-0 flex-col overflow-y-auto border-l-2 border-brand bg-card p-5 text-foreground">
                <h2 className="mb-4 text-lg font-semibold">Story do Instagram</h2>
                {ajustes}
              </aside>
            )}

            <AnimatePresence>
              {!largo && folha && (
                <>
                  <motion.div
                    key="veu"
                    aria-hidden
                    className="absolute inset-0 bg-black/50"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setFolha(null)}
                  />
                  <motion.div
                    key="folha"
                    ref={folhaRef}
                    tabIndex={-1}
                    role="region"
                    aria-label={folha === 'nota' ? 'Nota pra você' : 'Quando e como sai'}
                    className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t-2 border-brand bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-foreground outline-none"
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={{ type: 'spring', stiffness: 420, damping: 40 }}
                  >
                    <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border" aria-hidden />
                    {folha === 'nota' ? (
                      <div className="space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <label htmlFor="story-nota-folha" className="text-sm font-semibold">
                            Nota pra você
                          </label>
                          <span className="text-xs text-muted-foreground">não é publicada</span>
                        </div>
                        <Textarea
                          id="story-nota-folha"
                          autoFocus
                          value={nota}
                          onChange={(e) => setNota(e.target.value)}
                          placeholder="A música, quem marcar, o link…"
                          rows={4}
                        />
                        <Button type="button" className="w-full" onClick={() => setFolha(null)}>
                          Pronto
                        </Button>
                      </div>
                    ) : (
                      ajustes
                    )}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <MediaCropDialog
        file={recortando ? (origens[recortando]?.file ?? quadros.find((q) => q.key === recortando)?.file ?? null) : null}
        targetRatio={9 / 16}
        presets={['9:16']}
        titulo="Enquadrar no Story"
        onCancel={() => setRecortando(null)}
        onDone={(f) => recortando && aplicarRecorte(recortando, f)}
      />

      {colando && (
        <CollageDialog
          inicial={colando.key ? (colagens[colando.key] ?? null) : null}
          disponiveis={colando.disponiveis}
          onCancelar={() => setColando(null)}
          onPronto={aplicarColagem}
        />
      )}

      <SchedulePicker
        open={escolhendoHora}
        initial={quando.tipo === 'em' ? quando.local : undefined}
        confirmLabel="Usar este horário"
        onConfirm={(local) => {
          setQuando({ tipo: 'em', local });
          setEscolhendoHora(false);
        }}
        onOpenChange={setEscolhendoHora}
      />

      <Dialog open={descartar} onOpenChange={setDescartar}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Descartar {n === 1 ? 'o Story' : `os ${n} Stories`}?</DialogTitle>
            <DialogDescription>O que você escolheu e a nota se perdem. As fotos continuam na sua galeria.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDescartar(false)}>
              Continuar editando
            </Button>
            <Button variant="destructive" onClick={fecharDeVez}>
              Descartar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Opcao({
  ativa,
  onEscolher,
  titulo,
  children,
}: {
  ativa: boolean;
  onEscolher: () => void;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={ativa}
      onClick={onEscolher}
      className={`rounded-xl border-2 p-3 text-left transition-colors ${ativa ? 'border-brand bg-muted' : 'border-border hover:bg-muted/50'}`}
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden
          className={`grid size-4 shrink-0 place-items-center rounded-full border-2 ${ativa ? 'border-brand' : 'border-muted-foreground'}`}
        >
          {ativa && <span className="size-2 rounded-full bg-brand" />}
        </span>
        {titulo}
      </span>
      <span className="mt-1 block pl-6 text-xs text-muted-foreground">{children}</span>
    </button>
  );
}

function Ferramenta({
  rotulo,
  icone: Icone,
  ativa,
  desligada,
  motivo,
  sobreFoto,
  onClick,
}: {
  rotulo: string;
  /** Em cima da prévia (celular) o círculo é escuro, como no app; ao lado dela, no fundo preto, claro. */
  sobreFoto: boolean;
  icone: typeof Crop;
  ativa?: boolean;
  desligada?: boolean;
  /** Por que está desligada — vira o title, pra o botão apagado não ser um mistério. */
  motivo?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={desligada}
      aria-pressed={ativa}
      title={desligada ? motivo : rotulo}
      className="flex flex-col items-center gap-1 text-[11px] font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.7)] disabled:opacity-40"
    >
      <span
        className={`grid size-10 place-items-center rounded-full backdrop-blur-sm ${ativa ? 'bg-primary text-primary-foreground [text-shadow:none]' : sobreFoto ? 'bg-black/45 hover:bg-black/60' : 'bg-white/15 hover:bg-white/25'}`}
      >
        <Icone className="size-5" />
      </span>
      {rotulo}
    </button>
  );
}

function Miniatura({
  item,
  indice,
  ativa,
  aviso,
  arraste,
  onTocar,
  onRemover,
}: {
  item: QueuedMedia;
  indice: number;
  ativa: boolean;
  aviso: boolean;
  arraste: ComponentProps<'div'> & { 'data-drag-key': string };
  onTocar: () => void;
  onRemover: () => void;
}) {
  const url = useMediaUrl(item);
  const video = isVideoMime(item.mime_type);
  return (
    <div className="relative shrink-0" {...arraste}>
      <button
        type="button"
        onClick={onTocar}
        aria-label={`Story ${indice + 1}${video ? ', vídeo' : ''}${aviso ? ', com problema' : ''}`}
        aria-current={ativa || undefined}
        className={`relative block h-16 aspect-[9/16] overflow-hidden rounded-md border-2 bg-white/10 ${ativa ? 'border-primary' : 'border-white/30'}`}
      >
        {url &&
          (video ? (
            <video src={videoPosterUrl(url)} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
          ) : (
            <img src={url} alt="" draggable={false} className="pointer-events-none h-full w-full object-cover" />
          ))}
        <span className="absolute bottom-0.5 left-1 text-[10px] font-bold [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">
          {indice + 1}
        </span>
        {aviso && (
          <span className="absolute left-0.5 top-0.5 grid size-4 place-items-center rounded-full bg-destructive">
            <AlertTriangle className="size-2.5" />
          </span>
        )}
      </button>
      {ativa && (
        <button
          type="button"
          onClick={onRemover}
          aria-label={`Remover o Story ${indice + 1}`}
          className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-white text-black shadow"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}
