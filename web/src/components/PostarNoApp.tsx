import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Check, Copy, Download, Share } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { marcarPostado } from '@/lib/api';
import { fmtQuando } from '@/lib/format';
import { useMediaQuery } from '@/lib/useMediaQuery';
import type { Media, Post, Target } from '@/lib/types';

/** Um Story do "eu posto no app" que ainda não saiu: é quando este painel aparece. */
export function esperaPostarNoApp(t: Target): boolean {
  return t.options?.lembrete === true && (t.status === 'queued' || t.status === 'draft');
}

/**
 * O próximo Story que espera você, depois deste: o da mesma sequência, ou qualquer um cuja hora já
 * chegou. É o que deixa postar uma sequência inteira sem voltar ao Painel entre um quadro e outro.
 * O mais cedo primeiro, que é a ordem em que eles têm que sair.
 */
export function proximoParaPostar(posts: Post[], atual: Target): { post: Post; target: Target } | null {
  const sequencia = atual.options?.sequencia;
  const agora = Date.now();
  const candidatos: { post: Post; target: Target }[] = [];
  for (const post of posts) {
    for (const target of post.targets) {
      if (target.id === atual.id || target.status !== 'queued' || !esperaPostarNoApp(target)) continue;
      const mesmaSequencia = typeof sequencia === 'string' && target.options?.sequencia === sequencia;
      if (mesmaSequencia || new Date(post.scheduled_for).getTime() <= agora) candidatos.push({ post, target });
    }
  }
  candidatos.sort((a, b) => a.post.scheduled_for.localeCompare(b.post.scheduled_for));
  return candidatos[0] ?? null;
}

function nomeDoArquivo(m: Media): string {
  const base = m.storage_key.split('/').pop() || 'story';
  if (/\.[a-z0-9]{2,4}$/i.test(base)) return base;
  const ext = m.mime_type.includes('png') ? 'png' : m.mime_type.startsWith('video/') ? 'mp4' : 'jpg';
  return `${base}.${ext}`;
}

/**
 * O lado de cá do "eu posto no app": entregar o arquivo, lembrar o que pôr nele, e saber que saiu.
 *
 * O arquivo é BAIXADO AO ABRIR, não no toque. O `navigator.share` só abre a folha de
 * compartilhamento dentro do gesto que o chamou, e no iPhone esse gesto expira enquanto um `fetch`
 * espera a resposta — buscar no toque fazia o primeiro toque não abrir nada. Com o `File` já em
 * mãos, o toque chama o `share` direto.
 *
 * "Compartilhar" só aparece onde ele leva ao Instagram: no celular. No computador a folha do
 * sistema existe, mas não tem o Instagram nela, e um botão que promete o Instagram e abre outra
 * coisa é pior que o "Baixar" honesto.
 */
export function PostarNoApp({ post, target, onPostado }: { post: Post; target: Target; onPostado: () => void }) {
  const midia = target.media?.[0];
  const nota = (target.caption_override ?? post.body ?? '').trim();
  const devido = new Date(post.scheduled_for).getTime() <= Date.now();
  const celular = useMediaQuery('(pointer: coarse)');

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!midia) return;
    let vivo = true;
    setArquivo(null);
    fetch(`/api/media/${midia.id}/bytes`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      })
      .then((b) => {
        if (vivo) setArquivo(new File([b], nomeDoArquivo(midia), { type: midia.mime_type || b.type }));
      })
      // Sem o arquivo em mãos sobra o "Baixar", que não depende disto.
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [midia?.id]);

  const podeCompartilhar =
    celular && !!arquivo && typeof navigator.canShare === 'function' && navigator.canShare({ files: [arquivo] });

  async function compartilhar() {
    if (!arquivo) return;
    try {
      await navigator.share({ files: [arquivo] });
    } catch (err) {
      // Fechar a folha sem escolher nada também cai aqui, e não é erro.
      if ((err as DOMException)?.name !== 'AbortError') {
        toast.error('Não deu pra abrir o compartilhamento. Baixe o arquivo e poste pelo app.');
      }
    }
  }

  async function copiarNota() {
    try {
      await navigator.clipboard.writeText(nota);
      toast.success('Nota copiada.');
    } catch {
      toast.error('Não deu pra copiar. Selecione o texto e copie à mão.');
    }
  }

  async function postei() {
    setEnviando(true);
    try {
      await marcarPostado(target.id);
      onPostado();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border-2 border-brand bg-primary/25 p-3 text-sm">
      <div className="space-y-0.5">
        <p className="font-semibold">{devido ? 'Hora de postar este Story' : 'Você posta este Story no app'}</p>
        <p className="text-xs text-muted-foreground">
          {target.status === 'draft'
            ? 'Está em rascunho: o aviso só vem depois de mover pra fila.'
            : devido
              ? 'Compartilhe no Instagram, ponha a música e as figurinhas lá, e volte pra marcar como postado.'
              : `${fmtQuando(post.scheduled_for)} o sino e o Painel avisam. Dá pra adiantar e postar agora.`}
        </p>
      </div>

      {midia && (
        <div className="flex flex-wrap gap-2">
          {podeCompartilhar && (
            <Button size="sm" onClick={compartilhar}>
              <Share className="size-3.5" /> Compartilhar no Instagram
            </Button>
          )}
          <Button size="sm" variant={podeCompartilhar ? 'outline' : 'default'} asChild>
            <a href={`/api/media/${midia.id}/bytes`} download={nomeDoArquivo(midia)}>
              <Download className="size-3.5" /> Baixar arquivo
            </a>
          </Button>
        </div>
      )}
      {midia && !celular && (
        <p className="text-xs text-muted-foreground">No celular, este painel compartilha direto no Instagram.</p>
      )}

      {nota && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nota pra você</span>
            <Button size="sm" variant="ghost" onClick={copiarNota}>
              <Copy className="size-3.5" /> Copiar
            </Button>
          </div>
          <p className="whitespace-pre-wrap break-words">{nota}</p>
        </div>
      )}

      <Button size="sm" variant="outline" className="w-full" disabled={enviando} onClick={postei}>
        <Check className="size-3.5" /> {enviando ? 'Marcando…' : 'Já postei'}
      </Button>
    </div>
  );
}
