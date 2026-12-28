import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { aviso, textoDoErro } from '@/lib/aviso';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useScheduler } from '@/store';
import { onPrefill, onPrefillDate, onEdit, onPrefillMedia, onCompose } from '@/lib/composer-bus';
import { createPost, fetchMediaFile, getPostInteiro, updatePost, uploadMedia } from '@/lib/api';
import { STORY_GAP_MINUTES, criarSequenciaDeStories, subirFila } from '@/lib/stories';
import type { CreatePostPayload } from '@/lib/api';
import { fmtBytes, fmtDateTime, fmtDuration, isoToLocalInput, localToIso } from '@/lib/format';
import { readMediaMetadata } from '@/lib/mediaMetadata';
import { podeEditar } from '@/lib/opcoesDaPeca';
import { useMediaUrl } from '@/lib/useMediaUrl';
import type { Post, QueuedMedia } from '@/lib/types';
import {
  ALLOWED_MIME_TYPES,
  INSTAGRAM_STORY_VIDEO_LIMITS,
  PLATFORM_CAPTION_LIMITS,
  PLATFORM_FORMATS,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  PLATFORM_MEDIA_MAX,
  PLATFORM_MULTI_IMAGE_ONLY,
  PLATFORM_REQUIRES_MEDIA,
  PLATFORM_VIDEO_LIMITS,
  YOUTUBE_LONG_VIDEO_WARN_SECONDS,
  findFormat,
  INSTAGRAM_TRIAL_GRADUATIONS,
  igFormatOf,
  igTrialOf,
  isFeedRatioOk,
  isVideoMime,
} from '@/lib/platforms';
import { MediaCropDialog } from './MediaCropDialog';
import { FormatPicker } from './FormatPicker';
import type { PreviewInput } from './PostPreview';
import { PostPreview } from './PostPreview';
import { MediaQueueGrid } from './MediaQueueGrid';
import { AccountPicker } from './AccountPicker';
import { LegendaIA } from './LegendaIA';
import { SchedulePicker } from './SchedulePicker';
import { ComposerHints } from './ComposerHints';
import type { Hint } from './ComposerHints';
import { EmptyState } from '@/components/ui/empty-state';
import { InlineAlert } from '@/components/ui/inline-alert';
import { PlatformIcon } from './PlatformIcon';
import { TagPicker } from './TagPicker';

function newKey() {
  return crypto.randomUUID();
}

// One entry per selected account, keyed for the parent to render — the composer's own sidebar is
// too narrow to show these side by side, so PostComposer reports them upward instead of rendering
// them itself; see App.tsx's full-width preview strip.
export interface KeyedPreviewInput {
  accountId: string;
  input: PreviewInput;
}

export function PostComposer({
  aberto,
  onRequestOpen,
  onDone,
}: {
  /** O modal está aberto? Precisa entrar aqui porque o compositor NÃO desmonta ao fechar (ver
   *  ComposerModal em App.tsx): sem isso, fechar no X durante uma edição deixaria `editingPostId`
   *  vivo, e o próximo "Novo post" abriria com os dados do post anterior e o botão dizendo "Salvar
   *  alterações". Antes existia um "Cancelar edição" numa faixa pra isso; a faixa saiu porque
   *  repetia o título do modal e o X, então o reset passou a ser responsabilidade do fechamento. */
  aberto?: boolean;
  onRequestOpen?: () => void;
  onDone?: () => void;
}) {
  const { accounts, accountsById, tags, reload } = useScheduler();

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<QueuedMedia[]>([]);
  // Formato escolhido por rede (Instagram: post/reel/story; YouTube: video/short). `formatTouched`
  // guarda se a pessoa já mexeu — só enquanto não mexeu é que anexar um vídeo muda o padrão pra Reel.
  const [formats, setFormats] = useState<Record<string, string>>({ instagram: 'post', youtube: 'video' });
  const [formatTouched, setFormatTouched] = useState(false);
  const isStory = formats.instagram === 'story';
  // Reel de teste: '' = Reel comum. Guardado à parte de `formats` porque NÃO é um formato — é uma
  // opção do Reel (mesmo `media_type`, um `trial_params` a mais). Ver INSTAGRAM_TRIAL_GRADUATIONS.
  const [igTrial, setIgTrial] = useState('');
  // Story que VOCÊ posta no app: o poller não publica, e na hora marcada o sino e o Painel avisam.
  // Opção do Story e não formato, pelo mesmo critério do Reel de teste: não muda o media_type. Existe
  // porque a API não põe música, figurinha nem link num Story, e o app põe.
  const [igPostaNoApp, setIgPostaNoApp] = useState(false);
  const isReel = formats.instagram === 'reel';
  const [ytPrivacy, setYtPrivacy] = useState('');
  const [pinBoard, setPinBoard] = useState('');
  // Sem valor padrão de propósito: a auditoria da Content Posting API do TikTok exige que o app
  // mostre esse seletor sem nada pré-selecionado (ver src/adapters/tiktok.ts).
  const [tiktokPrivacy, setTiktokPrivacy] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Progresso do upload de mídia. `null` = não está enviando arquivo (ou já terminou e agora é a
  // criação do post em si, que é rápida).
  const [uploadProgresso, setUploadProgresso] = useState<{ atual: number; total: number; fracao: number } | null>(null);
  /** Pilar de conteúdo da PEÇA — um só, compartilhado por todos os destinos: o assunto é do
   *  conteúdo, não da rede onde ele sai. */
  const [tagId, setTagId] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  // Erros ficam no editor, junto do que os causou: o de arquivo embaixo da mídia, o do envio em cima do
  // botão. No pé da tela eles tapariam justamente o botão de tentar de novo.
  const [erroDaMidia, setErroDaMidia] = useState<string | null>(null);
  const [erroDoEnvio, setErroDoEnvio] = useState<string | null>(null);
  /** O que muda no texto quando se edita um rascunho: salvar não agenda, e a hora de um quadro sem data
   *  vale pra sequência toda. Só tem sentido com `editingPostId`. */
  const [editando, setEditando] = useState({ rascunho: false, sequenciaSemData: false });
  const [activeTab, setActiveTab] = useState<string>('all');
  const [pickerOpen, setPickerOpen] = useState(false);
  /** Quantas vezes a pessoa tentou agendar com algo faltando. Acima de zero, o que falta fica vermelho. */
  const [tentativas, setTentativas] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  // Capa do vídeo: imagem própria (YouTube/Instagram) ou frame do vídeo em segundos (TikTok/IG).
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverSeconds, setCoverSeconds] = useState('');
  const coverRef = useRef<HTMLInputElement>(null);
  // Per-account caption customization (Feature B): presence of a key means that account diverges
  // from the shared `body`; absence means it uses `body` as-is.
  const [captionOverrides, setCaptionOverrides] = useState<Record<string, string>>({});
  // Fila de recortes pendentes (keys da fila de mídia). Um por vez: o diálogo mostra o primeiro.
  const [cropQueue, setCropQueue] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  // Prefill from a "duplicar" request coming out of any view.
  useEffect(() => {
    return onPrefill(({ post, target }) => {
      setTitle(post.title ?? '');
      setBody(target.caption_override ?? post.body ?? '');
      setScheduledLocal('');
      setSelected(new Set([target.account_id]));
      setYtPrivacy((target.options?.privacyStatus as string) ?? '');
      setPinBoard((target.options?.board_id as string) ?? '');
      setTiktokPrivacy((target.options?.privacy_level as string) ?? '');
      setTagId(post.tag?.id ?? null);
      setFormats((f) => ({ ...f, instagram: igFormatOf(target.options) ?? 'post' }));
      setIgTrial(igTrialOf(target.options) ?? '');
      setIgPostaNoApp(target.options?.lembrete === true);
      setFormatTouched(true);
      setQueue(
        (target.media ?? []).map((m) => ({
          key: newKey(),
          assetId: m.id,
          name: (m.storage_key || 'mídia').replace(/^[0-9a-f-]{36}-/, ''),
          mime_type: m.mime_type,
          public_url: m.public_url,
          duration_seconds: m.duration_seconds ?? undefined,
          width: m.width ?? undefined,
          height: m.height ?? undefined,
        }))
      );
      onRequestOpen?.();
    });
  }, []);

  // Fechar o modal encerra a edição. O compositor fica MONTADO quando fecha (pra manter as
  // assinaturas do bus vivas), então sem isto o `editingPostId` sobreviveria: abrir "Novo post"
  // depois de fechar uma edição no X traria os dados do post anterior e o botão "Salvar alterações".
  //
  // Só reseta quando estava editando: um rascunho meio preenchido que a pessoa fechou sem querer
  // continua lá quando ela reabrir, que é o comportamento esperado de um compositor que não desmonta.
  const estavaAberto = useRef(false);
  useEffect(() => {
    if (estavaAberto.current && !aberto) {
      // Reabrir é começar de novo: a cobrança da tentativa anterior não vem junto.
      setTentativas(0);
      if (editingPostId) {
        setEditingPostId(null);
        resetForm();
      }
    }
    estavaAberto.current = !!aberto;
  }, [aberto, editingPostId]);

  // Tentou agendar com algo faltando: leva até o primeiro aviso, que no celular costuma estar fora da
  // tela, acima do botão. Num efeito, porque o aviso só fica vermelho depois do render.
  useEffect(() => {
    if (!tentativas) return;
    formRef.current?.querySelector('[data-problema]')?.scrollIntoView({ block: 'center' });
  }, [tentativas]);

  // Load an existing post into the form for in-place editing ("editar"), across ALL its targets
  // — unlike onPrefill (duplicar) above, which only prefills from the single target clicked.
  //
  // O POST É BUSCADO DE NOVO, inteiro. Quem pediu pode ter só metade: o Planejar lista só os destinos do
  // Instagram daquele perfil, e a Agenda só os do filtro ligado. Como salvar refaz os destinos a partir
  // do que está marcado aqui, editar pela grade um post de Instagram e Facebook apagava o do Facebook,
  // sem nada na tela dizendo.
  const pedidoDeEdicao = useRef(0);
  useEffect(() => {
    return onEdit(async (pedido) => {
      const este = ++pedidoDeEdicao.current;
      let post: Post;
      try {
        post = await getPostInteiro(pedido.post.id);
      } catch (err) {
        return aviso.erro(err);
      }
      if (este !== pedidoDeEdicao.current) return;
      // O servidor recusaria só no fim, com o formulário todo preenchido.
      if (!podeEditar(post)) return aviso.erro('Este post já saiu em uma das redes, e por isso não dá mais pra editar.');
      setEditingPostId(post.id);
      setEditando({
        rascunho: post.targets.every((t) => t.status !== 'queued'),
        sequenciaSemData: post.sem_data && post.targets.some((t) => typeof t.options?.sequencia === 'string'),
      });
      setTitle(post.title ?? '');
      setBody(post.body ?? '');
      setScheduledLocal(post.sem_data ? '' : isoToLocalInput(post.scheduled_for));
      setSelected(new Set(post.targets.map((t) => t.account_id)));
      setYtPrivacy((post.targets.find((t) => t.platform === 'youtube')?.options?.privacyStatus as string) ?? '');
      setPinBoard((post.targets.find((t) => t.platform === 'pinterest')?.options?.board_id as string) ?? '');
      setTiktokPrivacy((post.targets.find((t) => t.platform === 'tiktok')?.options?.privacy_level as string) ?? '');
      setTagId(post.tag?.id ?? null);
      setFormats((f) => ({
        ...f,
        instagram: igFormatOf(post.targets.find((t) => t.platform === 'instagram')?.options) ?? 'post',
      }));
      setIgTrial(igTrialOf(post.targets.find((t) => t.platform === 'instagram')?.options) ?? '');
      setIgPostaNoApp(post.targets.find((t) => t.platform === 'instagram')?.options?.lembrete === true);
      setFormatTouched(true);
      setQueue(
        (post.targets[0]?.media ?? []).map((m) => ({
          key: newKey(),
          assetId: m.id,
          name: (m.storage_key || 'mídia').replace(/^[0-9a-f-]{36}-/, ''),
          mime_type: m.mime_type,
          public_url: m.public_url,
          duration_seconds: m.duration_seconds ?? undefined,
          width: m.width ?? undefined,
          height: m.height ?? undefined,
        }))
      );
      setCaptionOverrides(
        Object.fromEntries(
          post.targets.filter((t) => t.caption_override != null).map((t) => [t.account_id, t.caption_override as string])
        )
      );
      onRequestOpen?.();
    });
  }, []);

  // "Agendar" numa ideia da grade: entra o que ela tem — a arte e/ou o texto. Data e conta a ideia
  // não tem, por definição, e é justamente o que resta escolher aqui.
  useEffect(() => {
    return onPrefillMedia((ideia) => {
      setQueue(
        ideia.media
          ? [
              {
                key: newKey(),
                assetId: ideia.media.assetId,
                name: ideia.media.name,
                mime_type: ideia.media.mime_type,
                public_url: ideia.media.public_url,
                width: ideia.media.width,
                height: ideia.media.height,
              },
            ]
          : []
      );
      if (ideia.body) setBody(ideia.body);
      setTagId(ideia.tagId ?? null);
      onRequestOpen?.();
    });
  }, []);

  // A click on an empty calendar day just sets the datetime.
  useEffect(() => {
    return onPrefillDate((local) => {
      setScheduledLocal(local);
      onRequestOpen?.();
    });
  }, []);

  // Tocou na foto do perfil, no Planejar, e escolheu Post, Reel ou Story: conta e formato já vêm
  // decididos. O resto do que estiver no formulário FICA — é o mesmo compositor que não desmonta,
  // e um rascunho meio escrito não pode sumir porque a pessoa entrou por outra porta.
  // `formatTouched` liga pra o formato escolhido não ser trocado por anexar um vídeo depois.
  useEffect(() => {
    return onCompose(({ accountId, format }) => {
      setSelected(new Set([accountId]));
      setFormats((f) => ({ ...f, instagram: format }));
      setFormatTouched(true);
      setIgTrial('');
      setIgPostaNoApp(false);
      onRequestOpen?.();
    });
  }, []);

  async function onPickFiles(files: FileList | null) {
    if (!files) return;
    const rejected: string[] = [];
    const accepted: File[] = [];
    Array.from(files).forEach((file) => {
      if (!ALLOWED_MIME_TYPES.includes(file.type)) {
        rejected.push(`${file.name} (${file.type || 'tipo desconhecido'})`);
        return;
      }
      accepted.push(file);
    });
    if (rejected.length) {
      setErroDaMidia(`Não suportado: ${rejected.join(', ')}. Use JPEG, PNG, MP4 ou MOV — RAW de câmera precisa ser exportado antes.`);
    } else setErroDaMidia(null);
    if (fileRef.current) fileRef.current.value = '';
    if (accepted.length === 0) return;
    const add: QueuedMedia[] = await Promise.all(
      accepted.map(async (file) => ({ key: newKey(), file, name: file.name, mime_type: file.type, ...(await readMediaMetadata(file)) }))
    );
    setQueue((q) => [...q, ...add]);

    // Anexou vídeo sem ter tocado no seletor: assume Reel/Short, que é o que quase sempre se quer
    // — mas o seletor está logo acima, visível, pra trocar pra Post.
    if (!formatTouched && add.some((i) => isVideoMime(i.mime_type))) {
      setFormats((f) => ({ ...f, instagram: f.instagram === 'story' ? 'story' : 'reel', youtube: 'video' }));
    }

    // Foto fora da faixa que a Meta publica: em vez de recusar no envio (o erro só aparecia lá na
    // frente, sem saída), já abre o recorte. A pessoa escolhe o que fica visível arrastando.
    if (needsFeedRatio) {
      const toCrop = add.filter((i) => !isVideoMime(i.mime_type) && !isFeedRatioOk(i.width, i.height)).map((i) => i.key);
      if (toCrop.length) setCropQueue((c) => [...c, ...toCrop]);
    }
  }

  // Replaces the media in one carousel slot without disturbing the others' order — distinct
  // from remove+re-add, which would drop the new file at the end of the queue instead.
  async function replaceMedia(key: string, file: File) {
    setErroDaMidia(null);
    const meta = await readMediaMetadata(file);
    setQueue((q) => q.map((item) => (item.key === key ? { key: newKey(), file, name: file.name, mime_type: file.type, ...meta } : item)));
  }

  // Pedido de recorte. Item que veio de post duplicado/editado só tem o id da mídia no R2 — os
  // bytes são baixados pela nossa origem e viram um File, senão o canvas do recorte fica sujo
  // (o domínio público do R2 é outro host e não manda CORS) e o resultado não pode ser exportado.
  async function requestCrop(key: string) {
    const item = queue.find((i) => i.key === key);
    if (!item) return;
    if (!item.file && item.assetId) {
      try {
        const file = await fetchMediaFile(item.assetId, item.name || 'midia.jpg');
        setQueue((q) => q.map((i) => (i.key === key ? { ...i, file } : i)));
        setErroDaMidia(null);
      } catch (err) {
        setErroDaMidia(textoDoErro(err));
        return;
      }
    }
    setCropQueue((c) => (c.includes(key) ? c : [key, ...c]));
  }

  // Recorte confirmado: troca o arquivo do MESMO slot, preservando a key — assim a posição no
  // carrossel e a fila de recortes pendentes continuam válidas.
  async function applyCrop(key: string, cropped: File) {
    const meta = await readMediaMetadata(cropped);
    setQueue((q) =>
      q.map((item) =>
        item.key === key
          ? // assetId sai: o arquivo agora é outro, e manter o id faria o post reaproveitar a
            // mídia antiga do R2 em vez de subir o recorte.
            { ...item, assetId: undefined, public_url: undefined, file: cropped, name: cropped.name, mime_type: cropped.type, ...meta }
          : item
      )
    );
    setCropQueue((c) => c.filter((k) => k !== key));
  }

  function resetForm() {
    setErroDaMidia(null);
    setErroDoEnvio(null);
    setTitle('');
    setBody('');
    setScheduledLocal('');
    setSelected(new Set());
    setQueue([]);
    setFormats({ instagram: 'post', youtube: 'video' });
    setFormatTouched(false);
    setIgPostaNoApp(false);
    setYtPrivacy('');
    setPinBoard('');
    setTiktokPrivacy('');
    setCaptionOverrides({});
    setCoverFile(null);
    setCoverSeconds('');
    setCropQueue([]);
    setTagId(null);
    setTentativas(0);
  }

  const selectedAccounts = useMemo(
    () => Array.from(selected).map((id) => accountsById[id]).filter(Boolean),
    [selected, accountsById]
  );

  // Object URL da capa, pelo mesmo cache compartilhado da fila de mídia (evita criar/revogar um
  // URL por render, que já quebrou thumbnail antes).
  const coverPreviewUrl = useMediaUrl(
    coverFile ? { key: 'cover', file: coverFile, name: coverFile.name, mime_type: coverFile.type } : undefined
  );

  // Vários arquivos com formato Story: cada um vira um Story separado (a API publica um arquivo
  // por Story). As contas de Instagram levam a sequência; as outras redes, se houver, ficam com um
  // post normal contendo a fila inteira.
  const storyAccountIds = selectedAccounts.filter((a) => a.platform === 'instagram').map((a) => a.id);
  const nonStoryAccountIds = selectedAccounts.filter((a) => a.platform !== 'instagram').map((a) => a.id);
  const storySequence = isStory && queue.length > 1 && storyAccountIds.length > 0 && !editingPostId;

  // Proporção pra qual a pessoa está recortando: a do formato escolhido (Reel 9:16, post 4:5).
  // Sem isso o recorte abria sempre em 4:5, inclusive pra Reel — e nem oferecia 9:16.
  const cropTargetRatio = (() => {
    for (const a of selectedAccounts) {
      const spec = findFormat(a.platform, formats[a.platform]);
      if (spec) return spec.recommended.width / spec.recommended.height;
    }
    return undefined;
  })();

  // Item do recorte em aberto (um por vez, na ordem em que entraram na fila).
  const cropTarget = queue.find((i) => i.key === cropQueue[0]) ?? null;

  // Instagram/Facebook publicam foto de feed só entre 4:5 e 1.91:1 (Story tem regra própria, 9:16,
  // e não passa por aqui).
  const needsFeedRatio = selectedAccounts.some(
    (a) => (a.platform === 'instagram' && formats.instagram === 'post') || a.platform === 'facebook'
  );

  // Aba ativa do compositor: 'all' edita a legenda compartilhada, ou o id de uma conta pra editar
  // só ela. Se a conta da aba for desmarcada, cai de volta pra 'all'.
  const activeAccount = activeTab === 'all' ? null : (selectedAccounts.find((a) => a.id === activeTab) ?? null);
  const tabAccounts = activeAccount ? [activeAccount] : selectedAccounts;
  // Story não tem legenda — a API publica só a imagem/vídeo. Quando todas as contas da aba saem
  // como Story do Instagram, o campo deixa de ser legenda e vira NOTA PRA VOCÊ: o que pôr no app
  // (a música, o @, o link), guardada aqui e nunca mandada à Meta (o adapter não envia `caption`
  // em container de Story). Com outra rede junto, continua legenda — pra ela.
  const notaDoStory = isStory && tabAccounts.length > 0 && tabAccounts.every((a) => a.platform === 'instagram');

  // Dicas classificadas por CAMPO, pra cada aviso aparecer junto do campo que o causou (o de
  // mídia embaixo do seletor de arquivos, o de legenda embaixo do textarea) em vez de tudo
  // amontoado num bloco só. Texto imperativo: diz o que fazer, não só o que está errado.
  const hints = useMemo(() => {
    const out: Hint[] = [];
    if (tabAccounts.length === 0) return out;
    const count = queue.length;
    const hasVideo = queue.some((q) => isVideoMime(q.mime_type));
    for (const a of tabAccounts) {
      const name = PLATFORM_LABELS[a.platform];
      const effectiveCaption = captionOverrides[a.id] ?? body;
      // Story não tem legenda: o campo vira nota (ver `notaDoStory`), e contar "0/2200" pra ela
      // seria medir uma coisa que não vai pra lugar nenhum.
      const storyDoIg = a.platform === 'instagram' && isStory;
      const limit = storyDoIg ? null : PLATFORM_CAPTION_LIMITS[a.platform];
      if (storyDoIg && effectiveCaption.trim() && tabAccounts.some((o) => !(o.platform === 'instagram'))) {
        out.push({ field: 'caption', problem: false, text: 'A legenda não aparece no Story do Instagram' });
      }
      if (limit != null) {
        const over = effectiveCaption.length > limit;
        out.push({
          field: 'caption',
          problem: over,
          text: over
            ? `Encurte a legenda do ${name} em ${effectiveCaption.length - limit} caractere(s)`
            : `${name}: ${effectiveCaption.length}/${limit}`,
        });
      }
      const requires = PLATFORM_REQUIRES_MEDIA[a.platform];
      // Mesmo texto pra todas as redes que exigem mídia — assim o Set dedupe e sobra um aviso só.
      if (requires && count === 0) out.push({ field: 'media', problem: true, falta: true, text: 'Anexe um arquivo' });
      const max = PLATFORM_MEDIA_MAX[a.platform];
      if (count > max) {
        out.push({ field: 'media', problem: true, text: `Remova ${count - max} arquivo(s) — ${name} aceita no máximo ${max}` });
      }
      if (count > 1 && hasVideo && PLATFORM_MULTI_IMAGE_ONLY[a.platform]) {
        out.push({ field: 'media', problem: true, text: `Use só imagens no carrossel do ${name} (vídeo vai sozinho)` });
      }
      // Regras do FORMATO escolhido (Reel só vídeo, Story um arquivo só, ...), espelhando o
      // validate() do adapter — que continua sendo a autoridade.
      const spec = findFormat(a.platform, formats[a.platform]);
      if (spec && count > 0) {
        if (!spec.multiple && count > 1) {
          // Story é a exceção: não existe Story em carrossel, mas dá pra publicar vários seguidos —
          // então em vez de barrar, o compositor divide em uma sequência (ver storySequence).
          if (spec.id === 'story') {
            out.push({ field: 'media', problem: false, text: `Vão sair ${count} Stories em sequência, na ordem da fila` });
          } else {
            out.push({ field: 'media', problem: true, text: `Deixe um arquivo só — ${spec.label} não aceita carrossel` });
          }
        }
        if (spec.media === 'video' && !hasVideo) {
          out.push({ field: 'media', problem: true, text: `${spec.label} precisa de um vídeo` });
        }
        if (spec.id === 'post' && hasVideo && count > 1) {
          out.push({ field: 'media', problem: true, text: 'Carrossel do Instagram só aceita imagens — o vídeo vai sozinho' });
        }
      }
      // Foto numa proporção diferente da do formato: publica, mas a rede corta sozinha e o
      // enquadramento sai ao acaso. Não bloqueia — só aponta o ✂ que está ali no tile.
      if (spec && spec.media !== 'video') {
        const alvo = spec.recommended.width / spec.recommended.height;
        for (const item of queue) {
          if (isVideoMime(item.mime_type) || !item.width || !item.height) continue;
          if (Math.abs(item.width / item.height - alvo) < 0.02) continue;
          out.push({
            field: 'media',
            problem: false,
            text: `Recorte pra ${spec.recommended.ratio} (✂ no arquivo) — senão o ${spec.label} corta sozinho`,
          });
        }
      }

      // Só imagem: vídeo tem outra faixa e o corte aqui não se aplica.
      if (needsFeedRatio && ((a.platform === 'instagram' && formats.instagram === 'post') || a.platform === 'facebook')) {
        for (const item of queue) {
          if (isVideoMime(item.mime_type) || isFeedRatioOk(item.width, item.height)) continue;
          out.push({
            field: 'media',
            problem: true,
            text: `Recorte a foto ${item.width}×${item.height} — o ${name} publica entre 4:5 e 1.91:1`,
          });
        }
      }

      const videoLimits = a.platform === 'instagram' && isStory ? INSTAGRAM_STORY_VIDEO_LIMITS : PLATFORM_VIDEO_LIMITS[a.platform];
      if (videoLimits) {
        for (const item of queue) {
          if (!isVideoMime(item.mime_type)) continue;
          const dur = item.duration_seconds;
          if (dur != null && videoLimits.minDurationSeconds != null && dur < videoLimits.minDurationSeconds) {
            out.push({ field: 'media', problem: true, text: `Use um vídeo de pelo menos ${fmtDuration(videoLimits.minDurationSeconds)} no ${name}` });
          }
          if (dur != null && videoLimits.maxDurationSeconds != null && dur > videoLimits.maxDurationSeconds) {
            out.push({ field: 'media', problem: true, text: `Corte o vídeo para no máximo ${fmtDuration(videoLimits.maxDurationSeconds)} no ${name}` });
          }
          const size = item.file?.size;
          if (size != null && videoLimits.maxSizeBytes != null && size > videoLimits.maxSizeBytes) {
            out.push({ field: 'media', problem: true, text: `Comprima o vídeo para menos de ${fmtBytes(videoLimits.maxSizeBytes)} no ${name}` });
          }
          if (a.platform === 'youtube' && dur != null && dur > YOUTUBE_LONG_VIDEO_WARN_SECONDS) {
            out.push({ field: 'media', problem: true, text: 'Vídeos acima de 15min precisam de conta verificada no YouTube' });
          }
        }
      }
    }
    // O TikTok EXIGE nível de privacidade escolhido (auditoria da Content Posting API — por isso o
    // seletor nasce vazio, sem padrão). Isso vive aqui, e não só no `submit`, porque lá era um beco
    // sem saída: o botão ficava habilitado, você abria o seletor de data, escolhia, confirmava — e
    // só ENTÃO tomava um toast de erro. Três passos pra descobrir algo que era sabido desde o
    // começo, contra os princípios "falhar na criação" e "nada de beco sem saída" (design.md §7).
    // Como dica, ela segura o agendamento antes do seletor de data e aparece junto do campo que a causou.
    if (selectedAccounts.some((a) => a.platform === 'tiktok') && !tiktokPrivacy) {
      out.push({ field: 'rede', problem: true, falta: true, text: 'Escolha o nível de privacidade do TikTok' });
    }

    // Duas contas da mesma rede geravam a mesma dica duas vezes ("Instagram: 0/2200" repetido).
    const seen = new Set<string>();
    return out.filter((h) => (seen.has(h.text) ? false : (seen.add(h.text), true)));
  }, [tabAccounts, body, queue, formats, captionOverrides, needsFeedRatio, selectedAccounts, tiktokPrivacy, isStory]);

  // O preview segue a aba: 'all' mostra todas as contas, uma aba de conta mostra só ela.
  const previewItems: KeyedPreviewInput[] = useMemo(
    () =>
      tabAccounts.map((a) => ({
        accountId: a.id,
        input: {
          platform: a.platform,
          accountName: a.display_name,
          caption: captionOverrides[a.id] ?? body,
          title,
          media: queue,
          format: formats[a.platform],
          // A capa é o que a rede mostra parado no feed — então é ela que o preview deve mostrar,
          // não um frame do vídeo. Só pra quem aceita imagem de capa (YouTube/Instagram).
          cover: coverFile && (a.platform === 'youtube' || a.platform === 'instagram') ? coverFile : undefined,
          quando: scheduledLocal ? localToIso(scheduledLocal) : undefined,
        },
      })),
    [tabAccounts, body, captionOverrides, title, queue, formats, coverFile, scheduledLocal]
  );

  // Quais formas de capa as contas escolhidas suportam.
  const coverImageNetworks = Array.from(
    new Set(selectedAccounts.filter((a) => a.platform === 'youtube' || a.platform === 'instagram').map((a) => PLATFORM_LABELS[a.platform]))
  );
  const coverFrameNetworks = Array.from(
    new Set(selectedAccounts.filter((a) => a.platform === 'tiktok').map((a) => PLATFORM_LABELS[a.platform]))
  );
  const acceptsCoverImage = coverImageNetworks.length > 0;
  const acceptsCoverFrame = coverFrameNetworks.length > 0;

  // Redes das contas escolhidas que têm mais de um formato possível.
  const formatPlatforms = Array.from(new Set(selectedAccounts.map((a) => a.platform))).filter(
    (p) => (PLATFORM_FORMATS[p]?.length ?? 0) > 1
  );

  /** O Reel de teste é ajuste de rede, mas só existe quando o formato escolhido é Reel. */
  const mostrarTesteIg = isReel && selectedAccounts.some((a) => a.platform === 'instagram');

  /** "Quem publica" só existe no Story: é o único formato que perde algo saindo pela API. */
  const mostrarQuemPublicaIg = isStory && selectedAccounts.some((a) => a.platform === 'instagram');

  /** Alguma rede escolhida tem campo próprio? Decide se o bloco "Ajustes por rede" existe. */
  const temAjustesDeRede =
    mostrarTesteIg ||
    mostrarQuemPublicaIg ||
    selectedAccounts.some((a) => a.platform === 'youtube' || a.platform === 'pinterest' || a.platform === 'tiktok');

  const hasBlockingProblem = hints.some((h) => h.problem);
  // Conta o que REALMENTE existe: `selected` pode guardar id de conta que sumiu (desconectada
  // enquanto o compositor estava aberto), e aí o botão ficava habilitado com o form vazio.
  const temConta = selectedAccounts.length > 0;

  /** Há algo pendente? Mostra o quê e devolve `true`. O botão de agendar fica ligado mesmo assim: um
   *  botão apagado não diz o que falta, e é o toque nele que transforma a orientação em cobrança. */
  function pendencias(): boolean {
    setErroDoEnvio(null);
    if (hasBlockingProblem) setTentativas((n) => n + 1);
    return hasBlockingProblem;
  }

  async function submit(asDraft: boolean, whenLocal?: string) {
    if (selectedAccounts.length === 0) return setErroDoEnvio('Selecione ao menos uma conta de destino.');
    // Rascunho pode não ter data (é guardar antes de decidir), e aí fica SEM: a hora se escolhe ao
    // mandar pra fila. Já ganhou uma inventada, "amanhã às 9h", que a tela mostrava como escolha da
    // pessoa e que um clique em "p/ fila" aceitava.
    const when = whenLocal ?? scheduledLocal;
    if (!when && !asDraft) return setErroDoEnvio('Escolha quando publicar.');
    const quando = when ? localToIso(when) : undefined;
    // Rascunho pula (mesma lógica de "captura antes de estar pronto" da mídia); só bloqueia ao
    // mandar pra fila de verdade. Sem valor padrão de propósito — ver o comentário no useState.
    if (!asDraft && selectedAccounts.some((a) => a.platform === 'tiktok') && !tiktokPrivacy) {
      return setErroDoEnvio('Escolha o nível de privacidade do TikTok antes de agendar.');
    }

    setSubmitting(true);
    setErroDoEnvio(null);
    try {
      // Sem o progresso, o botão ficava em "Agendando..." parado durante todo o upload — num vídeo
      // de um minuto, tempo bastante pra parecer travado e a pessoa recarregar a página.
      const mediaIds = await subirFila(queue, setUploadProgresso);
      setUploadProgresso(null);
      // A capa é um upload próprio (não entra no carrossel do post).
      let coverMediaId: string | undefined;
      if (coverFile) coverMediaId = (await uploadMedia(coverFile)).id;
      const coverMs = coverSeconds.trim() ? Math.round(Number(coverSeconds) * 1000) : undefined;

      const base: Omit<CreatePostPayload, 'scheduled_for' | 'target_account_ids'> = {
        title: title || undefined,
        body,
        youtube_privacy_status: ytPrivacy || undefined,
        pinterest_board_id: pinBoard || undefined,
        tiktok_privacy_level: tiktokPrivacy || undefined,
        instagram_format: formats.instagram,
        // Só viaja quando o formato É Reel: trocar pra Story ou Post não pode levar junto um
        // teste escolhido antes — o servidor recusaria, e o estado fica guardado pra quando a
        // pessoa voltar pro Reel.
        instagram_trial_graduation: (isReel && igTrial) || undefined,
        // Mesma régua do teste: só viaja com Story escolhido. Numa edição a ausência DESLIGA (o
        // servidor reconstrói os destinos do zero), então o compositor sempre manda o que está na tela.
        instagram_story_lembrete: (isStory && igPostaNoApp) || undefined,
        cover_media_id: coverMediaId,
        cover_timestamp_ms: Number.isFinite(coverMs) ? coverMs : undefined,
        save_as: asDraft ? 'draft' : undefined,
        tag_id: tagId,
        target_caption_overrides: Object.keys(captionOverrides).length ? captionOverrides : undefined,
      };

      if (editingPostId) {
        await updatePost(editingPostId, {
          ...base,
          scheduled_for: quando,
          target_account_ids: Array.from(selected),
          media_asset_ids: mediaIds.length ? mediaIds : undefined,
        });
      } else if (storySequence) {
        // Sequência de Stories: a API da Meta publica UM arquivo por Story (não existe Story em
        // carrossel), então cada arquivo vira um post próprio, espaçado. O espaçamento dá a ordem,
        // mas não a garante — uma falha passageira atrasa um quadro e os seguintes passariam na
        // frente. Quem garante é o id da sequência: com ele o servidor só publica um quadro depois
        // que o anterior saiu.
        await criarSequenciaDeStories({ base, contas: storyAccountIds, midias: mediaIds, inicio: quando ? Date.parse(quando) : null });
        // As demais redes não têm Story: recebem um post só, com a fila inteira.
        if (nonStoryAccountIds.length) {
          await createPost({
            ...base,
            scheduled_for: quando,
            target_account_ids: nonStoryAccountIds,
            media_asset_ids: mediaIds,
          });
        }
      } else {
        await createPost({
          ...base,
          scheduled_for: quando,
          target_account_ids: Array.from(selected),
          media_asset_ids: mediaIds.length ? mediaIds : undefined,
        });
      }
      if (asDraft) {
        // Sem data ele não aparece em dia nenhum do calendário: dizer onde está evita a caçada.
        aviso.ok(quando ? 'Rascunho salvo.' : 'Rascunho salvo, sem data.', {
          detalhe: quando ? undefined : 'Fica no topo da Lista, na Agenda. Você escolhe quando ao mandar pra fila.',
        });
      } else {
        aviso.ok(
          editingPostId
            ? editando.rascunho
              ? // Escolher a data aqui não agenda, e o seletor "Quando publicar?" faz parecer que sim.
                'Rascunho atualizado. Pra sair nessa hora, mande pra fila.'
              : 'Post atualizado.'
            : isStory && igPostaNoApp
              ? // Não "agendado": nada vai sair sozinho, e a pessoa precisa saber disso ao fechar o modal.
                `${storySequence ? `${mediaIds.length} Stories marcados` : 'Story marcado'} — na hora, o sino avisa pra você postar.`
              : storySequence
                ? `${mediaIds.length} Stories agendados, um a cada ${STORY_GAP_MINUTES}min.`
                : 'Post agendado com sucesso.'
        );
      }
      resetForm();
      setEditingPostId(null);
      onDone?.();
      await reload();
    } catch (err) {
      setErroDoEnvio(textoDoErro(err));
    } finally {
      setSubmitting(false);
      // No finally, não só no caminho de sucesso: upload que falha no meio deixaria o botão preso
      // exibindo a porcentagem em que parou.
      setUploadProgresso(null);
    }
  }

  return (
    <div ref={formRef} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4">
        <h2 className="text-lg font-semibold">{editingPostId ? 'Editar post' : 'Novo post'}</h2>
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => onDone?.()} aria-label="Fechar">
          <X className="size-4" />
        </Button>
      </div>
      {/* Estreito: rola tudo junto (uma barra só). Largo: duas colunas com scroll independente. */}
      {/* pb-4 pra a sombra deslocada dos cards do último bloco não ser cortada pelo scroll. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-4 md:flex-row md:overflow-hidden md:pb-0">
        {/* No mobile a coluna tem altura natural (shrink-0) e quem rola é o container acima — se
            fosse flex-1, ela encolheria abaixo do conteúdo e a mídia transbordava por cima da
            pré-visualização (visível com muitos arquivos). No desktop volta a flex-1 com scroll próprio. */}
        <div className="shrink-0 space-y-4 px-5 py-4 md:min-h-0 md:flex-1 md:overflow-y-auto">
        {/* Sem faixa "Editando post agendado" com um "Cancelar edição" dentro: o título do modal já
            diz "Editar post", e o X do canto já é o cancelar. Eram três elementos diferentes pra
            uma informação e uma ação que já existiam. */}
        {/* Quando publicar, no TOPO e como campo — não no rodapé.
            A data existia só como estado interno, revelada pelo seletor que abre ao clicar no botão
            de agendar. Ao EDITAR isso virava um beco: o botão dizia "Salvar alterações", nada na
            tela mostrava a data atual, e não havia como adivinhar que salvar era também remarcar.
            A primeira tentativa foi mostrá-la no rodapé, mas ali ela ficava espremida entre duas
            ações ("Salvar como rascunho" e "Salvar alterações") e confundia mais do que resolvia:
            informação e ação disputando a mesma linha. Como campo, no topo, ela é o que é. */}
        {scheduledLocal && (
          <div className="space-y-2">
            <Label>Quando publicar</Label>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex w-full items-center justify-between rounded-lg border-2 border-brand bg-card px-3 py-2 text-left transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_0_var(--brand)]"
            >
              <span className="font-semibold">{fmtDateTime(localToIso(scheduledLocal))}</span>
              <span className="text-sm font-medium text-accent-foreground">Alterar</span>
            </button>
          </div>
        )}

        <div className="space-y-2">
          <Label>Contas de destino</Label>
          <AccountPicker accounts={accounts} selected={selected} onChange={setSelected} />
        </div>

        {/* Sem estado vazio aqui de propósito: a coluna da direita já diz "Selecione ao menos uma
            conta para ver como o post vai ficar", e as duas apareciam AO MESMO TEMPO, lado a lado,
            dizendo a mesma coisa. Uma mensagem só, no lugar onde o resultado apareceria. */}

        {selectedAccounts.length > 0 && (
          <div className="space-y-4">
        {/* Formato antes de tudo: é ele que define o que a rede aceita como mídia (Reel é um vídeo
            só, carrossel é só imagem) e onde a peça vai parar. Antes isso era adivinhado do arquivo,
            e não dava pra publicar vídeo no feed nem saber, antes de agendar, se ia virar Reel. */}
        {formatPlatforms.map((platform) => (
          <FormatPicker
            key={platform}
            platform={platform}
            value={formats[platform]}
            onChange={(id) => {
              setFormatTouched(true);
              setFormats((f) => ({ ...f, [platform]: id }));
            }}
          />
        ))}

        {/* Mídia vem antes da legenda: você escolhe o material e escreve olhando pra ele (é a ordem
            do próprio Instagram, e casa com o princípio "a pré-visualização é o herói"). */}
        <div className="space-y-1.5">
          <Label>Mídia</Label>
          {/* O `<input type=file>` cru ocupava uma linha inteira do formulário — texto do sistema,
              largura toda — pra fazer o que um tile do tamanho do thumbnail faz. Ele continua aqui,
              escondido, disparado pelo tile pontilhado no fim da grade. */}
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple
            accept="image/jpeg,image/png,video/mp4,video/quicktime"
            onChange={(e) => onPickFiles(e.target.files)}
          />
          <MediaQueueGrid
            items={queue}
            onReorder={setQueue}
            onRemove={(key) => {
              setErroDaMidia(null);
              setQueue((q) => q.filter((i) => i.key !== key));
              setCropQueue((c) => c.filter((k) => k !== key));
            }}
            onReplace={replaceMedia}
            onCrop={requestCrop}
            onAdd={() => fileRef.current?.click()}
            onRecusado={setErroDaMidia}
          />
          {/* Com a fila VAZIA não há dica: o tile pontilhado e o "Anexe um arquivo" já dizem o que
              fazer, e uma terceira linha em volta de uma caixa vazia é só ruído. A regra do
              carrossel entra quando ela passa a valer alguma coisa — com um arquivo dentro, que é
              quando anexar mais um é a próxima ação possível. */}
          {queue.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {isStory && selectedAccounts.some((a) => a.platform === 'instagram')
                ? queue.length > 1
                  ? 'Segure e arraste pra mudar a ordem dos Stories.'
                  : '2+ arquivos viram uma sequência de Stories.'
                : queue.length > 1
                  ? 'Segure e arraste pra reordenar.'
                  : '2+ arquivos viram carrossel.'}
            </p>
          )}
          <ComposerHints hints={hints} field="media" tentou={tentativas > 0} />
          {erroDaMidia && <InlineAlert role="alert">{erroDaMidia}</InlineAlert>}
        </div>

        {/* Capa: só faz sentido com vídeo, e cada rede aceita uma coisa — YouTube e Instagram
            aceitam imagem própria; TikTok só deixa escolher um frame do próprio vídeo. */}
        {queue.some((q) => isVideoMime(q.mime_type)) && (acceptsCoverImage || acceptsCoverFrame) && (
          <div className="space-y-1.5">
            <Label>Capa do vídeo (opcional)</Label>
            {acceptsCoverImage && (
              <>
                <Input
                  ref={coverRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                />
                <p className="text-xs text-muted-foreground">
                  Capa para {coverImageNetworks.join(' e ')} — é ela que aparece na pré-visualização.
                </p>
                {coverFile && (
                  <div className="flex items-center gap-2">
                    <img
                      src={coverPreviewUrl ?? undefined}
                      alt=""
                      className="size-16 rounded-lg border object-cover"
                    />
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      onClick={() => {
                        setCoverFile(null);
                        if (coverRef.current) coverRef.current.value = '';
                      }}
                    >
                      remover capa
                    </button>
                  </div>
                )}
              </>
            )}
            {acceptsCoverFrame && (
              <>
                <Input
                  type="number"
                  min="0"
                  step="0.1"
                  value={coverSeconds}
                  onChange={(e) => setCoverSeconds(e.target.value)}
                  placeholder="ex.: 2.5"
                />
                <p className="text-xs text-muted-foreground">
                  Segundo do vídeo que vira capa em {coverFrameNetworks.join(' e ')} — elas não aceitam imagem própria.
                </p>
              </>
            )}
          </div>
        )}

        {/* Abas por conta: 'Todas' edita a legenda compartilhada; cada aba de conta edita só a
            legenda daquela conta (e o preview à direita acompanha). Substitui a lista empilhada de
            "Personalizar legenda", que ficava confusa com várias contas. */}
        {selectedAccounts.length >= 2 && (
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            {/* h-auto! (com bang) pra vencer o `group-data-horizontal/tabs:h-8` do preset — sem
                isso a pílula ficava presa em 32px e os itens vazavam pra fora ao quebrar linha. */}
            <TabsList className="h-auto! flex-wrap gap-1 py-1">
              <TabsTrigger value="all">Todas</TabsTrigger>
              {selectedAccounts.map((a) => (
                <TabsTrigger key={a.id} value={a.id} className="gap-1.5">
                  <PlatformIcon platform={a.platform} className="size-3 shrink-0" style={{ color: PLATFORM_COLORS[a.platform] }} />
                  {a.display_name}
                  {captionOverrides[a.id] !== undefined && (
                    <span className="size-1.5 rounded-full bg-primary" title="legenda própria" />
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        {notaDoStory ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Label htmlFor="f-nota">Nota pra você</Label>
              <span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                não é publicada
              </span>
            </div>
            <Textarea
              id="f-nota"
              value={activeAccount ? (captionOverrides[activeAccount.id] ?? body) : body}
              onChange={(e) =>
                activeAccount
                  ? setCaptionOverrides((prev) => ({ ...prev, [activeAccount.id]: e.target.value }))
                  : setBody(e.target.value)
              }
              placeholder="Ex.: pôr a música tal, marcar @fulano, link da loja"
              className="min-h-16"
            />
            <p className="text-xs text-muted-foreground">Story não tem legenda. A nota fica só aqui, pra lembrar o que pôr no app.</p>
          </div>
        ) : activeAccount ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="f-body-account">Legenda de {activeAccount.display_name}</Label>
              <div className="flex items-center gap-2">
              {captionOverrides[activeAccount.id] !== undefined ? (
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  className="h-auto p-0"
                  onClick={() =>
                    setCaptionOverrides((prev) => {
                      const next = { ...prev };
                      delete next[activeAccount.id];
                      return next;
                    })
                  }
                >
                  Usar legenda padrão
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">usando a legenda padrão</span>
              )}
                <LegendaIA
                  valor={captionOverrides[activeAccount.id] ?? body}
                  onEscolher={(t) => setCaptionOverrides((prev) => ({ ...prev, [activeAccount.id]: t }))}
                  plataforma={activeAccount.platform}
                  tagId={tagId}
                />
              </div>
            </div>
            <Textarea
              id="f-body-account"
              value={captionOverrides[activeAccount.id] ?? body}
              onChange={(e) => setCaptionOverrides((prev) => ({ ...prev, [activeAccount.id]: e.target.value }))}
              className="min-h-24"
            />
            <ComposerHints hints={hints} field="caption" tentou={tentativas > 0} />
          </div>
        ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="f-body">Legenda</Label>
            {/* A rede é a da PRIMEIRA conta escolhida. Com contas de redes diferentes, o tom e o
                limite mudam por rede, e escolher a primeira é o mesmo critério que a
                pré-visualização já usa; quem quiser afinar por rede abre a aba daquela conta. */}
            <LegendaIA
              valor={body}
              onEscolher={setBody}
              plataforma={selectedAccounts[0]?.platform ?? null}
              tagId={tagId}
            />
          </div>
          <Textarea id="f-body" value={body} onChange={(e) => setBody(e.target.value)} className="min-h-24" />
          <ComposerHints hints={hints} field="caption" tentou={tentativas > 0} />
        </div>
        )}

        {/* Junto da legenda, e não num campo próprio com rótulo: o pilar é uma etiqueta de uma
            palavra, e dar a ela a mesma presença de "Legenda" ou "Quando" a faria parecer
            obrigatória — ela não é. Fica ao alcance de quem quiser, fora do caminho de quem não. */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Assunto:</span>
          <TagPicker tags={tags} value={tagId} onChange={setTagId} onCreated={() => void reload()} size="sm" />
          <span className="hidden sm:inline">— agrupa o desempenho por tema nos Insights.</span>
        </div>

        {/* AJUSTES POR REDE, num bloco só.
            Antes eram quatro campos soltos no fim de uma lista de dez blocos — sem agrupamento
            nenhum, e com o único OBRIGATÓRIO (privacidade do TikTok) visualmente idêntico ao
            opcional logo acima ("Board ID... opcional"), abaixo da dobra. Juntar o que é da mesma
            natureza é o que a Lei de Miller pede; separar o obrigatório do resto é Von Restorff.
            Ver "Psicologia aplicada" em web/design.md. */}
        {temAjustesDeRede && (
          <div className="space-y-3 rounded-xl border bg-muted/30 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ajustes por rede</p>

            {/* O obrigatório vem PRIMEIRO e com moldura própria: é o único aqui que impede
                agendar, e ficava por último, indistinguível de um campo opcional. */}
            {selectedAccounts.some((a) => a.platform === 'tiktok') && (
              <div className="space-y-1.5 rounded-lg border-2 border-brand bg-card p-2.5">
                <div className="flex items-center gap-1.5">
                  <PlatformIcon platform="tiktok" className="size-3.5 shrink-0" />
                  <Label>Nível de privacidade</Label>
                  <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold uppercase text-primary-foreground">
                    obrigatório
                  </span>
                </div>
                {/* Sem opção padrão pré-selecionada — exigência da auditoria da Content Posting API. */}
                <Select value={tiktokPrivacy} onValueChange={setTiktokPrivacy}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Escolha antes de agendar" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PUBLIC_TO_EVERYONE">Público</SelectItem>
                    <SelectItem value="MUTUAL_FOLLOW_FRIENDS">Amigos</SelectItem>
                    <SelectItem value="SELF_ONLY">Só eu</SelectItem>
                  </SelectContent>
                </Select>
                <ComposerHints hints={hints} field="rede" tentou={tentativas > 0} />
              </div>
            )}

            {/* Reel de teste. Um `Select` como o "Quem pode ver" do YouTube e a privacidade do
                TikTok, porque é da mesma natureza (quem enxerga a peça) — e não um `ToggleGroup`
                como o FormatPicker: ali os rótulos são de uma palavra, aqui são frases, e três
                chips longos quebram na coluna estreita do modal.
                Só aparece com Reel escolhido: é a única combinação que a API aceita. */}
            {mostrarTesteIg && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <PlatformIcon platform="instagram" className="size-3.5 shrink-0" />
                  <Label>Quem vê primeiro</Label>
                </div>
                <Select value={igTrial || 'todos'} onValueChange={(v) => setIgTrial(v === 'todos' ? '' : v)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INSTAGRAM_TRIAL_GRADUATIONS.map((g) => (
                      <SelectItem key={g.id || 'todos'} value={g.id || 'todos'}>
                        {g.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {(INSTAGRAM_TRIAL_GRADUATIONS.find((g) => g.id === igTrial) ?? INSTAGRAM_TRIAL_GRADUATIONS[0]).hint}
                </p>
              </div>
            )}

            {/* Quem publica o Story. Mesmo `Select` do "Quem vê primeiro", pela mesma razão (frases,
                não palavras). As duas dicas são RESSALVAS, não descrições: o que a API não faz, e o
                que o ATENTA faz no lugar — é o que decide a escolha. */}
            {mostrarQuemPublicaIg && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <PlatformIcon platform="instagram" className="size-3.5 shrink-0" />
                  <Label>Quem publica o Story</Label>
                </div>
                <Select value={igPostaNoApp ? 'app' : 'atenta'} onValueChange={(v) => setIgPostaNoApp(v === 'app')}>
                  <SelectTrigger className="w-full" aria-label="Quem publica o Story">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="atenta">O ATENTA, na hora marcada</SelectItem>
                    <SelectItem value="app">Eu, no app (o ATENTA avisa)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {igPostaNoApp
                    ? 'Na hora, o sino e o Painel avisam e te entregam o arquivo pra compartilhar no Instagram — aí dá pra pôr música, figurinha e link.'
                    : 'Sai só a imagem ou o vídeo: a API não põe música, figurinha nem link.'}
                </p>
              </div>
            )}

            {selectedAccounts.some((a) => a.platform === 'youtube') && (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <PlatformIcon platform="youtube" className="size-3.5 shrink-0" />
                    <Label htmlFor="f-title">Título do vídeo</Label>
                  </div>
                  <Input id="f-title" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <PlatformIcon platform="youtube" className="size-3.5 shrink-0" />
                    <Label>Quem pode ver</Label>
                  </div>
                  {/* Rótulos em português: os valores da API (public/unlisted/private) apareciam
                      crus numa interface inteira em pt-BR. O valor enviado continua o mesmo. */}
                  <Select value={ytPrivacy || 'default'} onValueChange={(v) => setYtPrivacy(v === 'default' ? '' : v)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Padrão (só quem tem o link)</SelectItem>
                      <SelectItem value="public">Público</SelectItem>
                      <SelectItem value="unlisted">Só quem tem o link</SelectItem>
                      <SelectItem value="private">Privado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {selectedAccounts.some((a) => a.platform === 'pinterest') && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <PlatformIcon platform="pinterest" className="size-3.5 shrink-0" />
                  <Label htmlFor="f-board">Board (opcional)</Label>
                </div>
                <Input
                  id="f-board"
                  value={pinBoard}
                  onChange={(e) => setPinBoard(e.target.value)}
                  placeholder="Deixe vazio para usar o board padrão"
                />
              </div>
            )}
          </div>
        )}
          </div>
        )}

        </div>

        <div className="min-h-0 shrink-0 space-y-3 overflow-y-auto border-t bg-muted/30 px-5 py-4 md:w-80 md:border-l md:border-t-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pré-visualização</p>
          {previewItems.length > 0 ? (
            <div className="flex flex-col items-center gap-3">
              {previewItems.map(({ accountId, input }) => (
                <PostPreview key={accountId} input={input} />
              ))}
            </div>
          ) : (
            <EmptyState size="sm">
              Selecione ao menos uma conta para ver como o post vai ficar.
            </EmptyState>
          )}
        </div>
      </div>

      {/* LEI DE HICK: um CTA primário, não dois de mesmo peso. "Agendar" e "Salvar como rascunho"
          eram os dois `size="lg"` lado a lado, disputando o olho — e são ações de importância bem
          diferente. O rascunho vira `ghost`, disponível sem competir.
          A ordem no DESKTOP é [rascunho] [agendar], com o primário à direita (fim da leitura); no
          mobile o primário sobe pro topo da pilha, onde o polegar chega primeiro. */}
      <div className="border-t px-5 py-4">
      {erroDoEnvio && (
        <InlineAlert role="alert" className="mb-3">
          {erroDoEnvio}
        </InlineAlert>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
        <Button
          size="lg"
          className="order-1 w-full sm:order-none sm:w-auto"
          onClick={() => !pendencias() && setPickerOpen(true)}
          disabled={submitting || !temConta}
        >
          {uploadProgresso
            ? // Porcentagem real do arquivo, e "2 de 3" só quando há mais de um: com um arquivo só,
              // "arquivo 1 de 1" é ruído.
              `Enviando ${uploadProgresso.total > 1 ? `${uploadProgresso.atual} de ${uploadProgresso.total} · ` : ''}${Math.round(uploadProgresso.fracao * 100)}%`
            : submitting
              ? editingPostId
                ? 'Salvando…'
                : 'Agendando…'
              : editingPostId
                ? 'Salvar alterações'
                : 'Agendar post'}
        </Button>
        <Button
          size="lg"
          variant="ghost"
          className="order-2 w-full sm:order-first sm:w-auto"
          onClick={() => submit(true)}
          disabled={submitting || !temConta}
        >
          Salvar como rascunho
        </Button>
      </div>
      </div>

      <SchedulePicker
        open={pickerOpen}
        initial={scheduledLocal || undefined}
        confirmLabel={editingPostId ? 'Salvar alterações' : 'Agendar post'}
        nota={
          editingPostId && editando.sequenciaSemData
            ? 'Vale pra sequência toda: um Story por minuto a partir desta hora.'
            : undefined
        }
        onOpenChange={setPickerOpen}
        onConfirm={(local) => {
          setScheduledLocal(local);
          setPickerOpen(false);
          // Pelo campo "Quando publicar", no topo, o seletor abre com algo ainda faltando. A hora
          // escolhida fica; o que não acontece é o envio.
          if (!pendencias()) submit(false, local);
        }}
      />

      <MediaCropDialog
        file={cropTarget?.file ?? null}
        targetRatio={cropTargetRatio}
        onCancel={() => setCropQueue((c) => c.slice(1))}
        onDone={(cropped) => cropTarget && applyCrop(cropTarget.key, cropped)}
      />
    </div>
  );
}
