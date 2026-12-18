import { useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { motion } from 'motion/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { fmtQuando } from '@/lib/format';
import type { Anel, QuadroDoAnel } from '@/lib/storyRing';
import { StoryPreview } from './StoryPreview';

/** O centro da foto do perfil na tela, de onde o visualizador nasce. */
export interface Origem {
  x: number;
  y: number;
}

function etiquetaDe(q: QuadroDoAnel): string {
  switch (q.estado) {
    case 'fila':
      return q.target.options?.lembrete === true ? 'você posta' : 'na fila';
    case 'rascunho':
      return 'rascunho';
    case 'falhou':
      return 'falhou';
    case 'no_ar':
      return 'no ar';
  }
}

/**
 * Os Stories do perfil, tocando como no app — aberto pela foto do Planejar.
 *
 * NASCE DA FOTO: o quadro cresce a partir de onde a foto está, como o Instagram faz. É o que liga o
 * anel ao que ele resume; um modal que surge do meio da tela pareceria outra coisa. A animação é de
 * `transform` (escala e deslocamento), e o `MotionConfig reducedMotion="user"` da raiz a desliga
 * quando o sistema pede menos movimento — fica só o fade.
 *
 * O player é o MESMO `StoryPreview` do compositor (barras, toque nas laterais, segurar pausa, botão
 * de pausar), só maior e com hora e estado por quadro, porque aqui cada Story é um post com os seus.
 * Embaixo, o que fazer com o quadro que está na tela: abrir o detalhe dele, que é onde ficam
 * editar, cancelar, reativar e o "Já postei".
 */
export function StoryViewer({
  open,
  onOpenChange,
  anel,
  conta,
  origem,
  retorno,
  onDetalhes,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anel: Anel;
  conta: string;
  origem: Origem | null;
  /** Quem recebe o foco ao fechar: a foto que abriu. */
  retorno?: RefObject<HTMLElement | null>;
  onDetalhes: (q: QuadroDoAnel) => void;
}) {
  const [indice, setIndice] = useState(0);
  // Fechou pelo "Detalhes": o foco é do PostDialog que abre em seguida, não da foto.
  const indoAoDetalhe = useRef(false);
  const atual = anel.quadros[Math.min(indice, Math.max(0, anel.quadros.length - 1))];

  // Um item por quadro, com a chave do DESTINO: dois Stories com o mesmo arquivo são dois quadros.
  const media = useMemo(
    () =>
      anel.quadros.map((q) => {
        const m = q.target.media?.[0];
        return {
          key: q.target.id,
          assetId: m?.id,
          name: m?.storage_key ?? '',
          mime_type: m?.mime_type ?? '',
          public_url: m?.public_url ?? null,
          width: m?.width ?? undefined,
          height: m?.height ?? undefined,
        };
      }),
    [anel.quadros]
  );
  const quadros = useMemo(() => anel.quadros.map((q) => ({ quando: q.at, etiqueta: etiquetaDe(q) })), [anel.quadros]);

  // Do centro da tela (onde o diálogo fica) até o centro da foto.
  const dx = origem ? origem.x - window.innerWidth / 2 : 0;
  const dy = origem ? origem.y - window.innerHeight / 2 : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // O Radix devolve o foco ao `DialogTrigger`, e aqui não há um: quem abre é a foto, por estado.
        // Sem isto, fechar com Esc deixava o foco no <body> e o teclado recomeçava do topo da página.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (indoAoDetalhe.current) indoAoDetalhe.current = false;
          else retorno?.current?.focus();
        }}
        className="w-auto max-w-none border-0 bg-transparent p-0 shadow-none sm:max-w-none data-open:zoom-in-100 data-closed:zoom-out-100"
      >
        <DialogTitle className="sr-only">Stories de {conta}</DialogTitle>
        <DialogDescription className="sr-only">
          Toque à direita pra avançar, à esquerda pra voltar, segure pra pausar.
        </DialogDescription>
        <motion.div
          initial={{ opacity: 0, scale: 0.2, x: dx, y: dy }}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="flex flex-col items-center gap-3"
        >
          {open && (
            <StoryPreview
              platform="instagram"
              accountName={conta}
              media={media}
              quadros={quadros}
              largura="min(360px, 86vw, calc((100dvh - 10rem) * 9 / 16))"
              rodape={false}
              onIndice={setIndice}
            />
          )}
          {atual && (
            <div className="flex w-full items-center gap-2 rounded-xl border-2 border-brand bg-card px-3 py-2 shadow-[3px_3px_0_0_var(--brand)]">
              <div className="min-w-0 flex-1 text-xs leading-tight">
                <p className="font-semibold">
                  Story {Math.min(indice, anel.quadros.length - 1) + 1} de {anel.quadros.length} · {etiquetaDe(atual)}
                </p>
                <p className="text-muted-foreground">
                  {atual.estado === 'no_ar' ? 'saiu' : 'sai'} {fmtQuando(atual.at)}
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  indoAoDetalhe.current = true;
                  onDetalhes(atual);
                }}
              >
                Detalhes
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                Fechar
              </Button>
            </div>
          )}
        </motion.div>
      </DialogContent>
    </Dialog>
  );
}
