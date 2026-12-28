import { AnimatePresence, motion } from 'motion/react';
import { InlineAlert } from '@/components/ui/inline-alert';

// Cada dica sabe a qual campo pertence, pra ser renderizada junto dele (o aviso de mídia embaixo do
// seletor de arquivos, o de legenda embaixo do textarea) em vez de tudo amontoado num bloco só.
export interface Hint {
  /** `rede` = ajuste específico de plataforma (privacidade do TikTok, etc.). */
  field: 'caption' | 'media' | 'rede';
  problem: boolean;
  /** Problema que é só algo que ainda não foi preenchido. Aparece como orientação até a pessoa tentar
   *  agendar: com o editor recém-aberto nada deu errado, e abrir em vermelho acusa quem nem começou. O
   *  que já está errado (vídeo longo demais, legenda acima do limite) continua vermelho na hora. */
  falta?: boolean;
  text: string;
}

export function ComposerHints({
  hints,
  field,
  tentou,
}: {
  hints: Hint[];
  field: Hint['field'];
  /** A pessoa já tentou agendar com algo faltando. */
  tentou: boolean;
}) {
  const mine = hints.filter((h) => h.field === field);
  if (mine.length === 0) return null;
  const emVermelho = (h: Hint) => h.problem && (tentou || !h.falta);
  const problems = mine.filter(emVermelho);
  const counters = mine.filter((h) => !emVermelho(h));

  return (
    <div className="space-y-2" data-problema={problems.length > 0 || undefined}>
      {counters.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {counters.map((h) => (
            <span key={h.text}>{h.text}</span>
          ))}
        </div>
      )}

      <AnimatePresence>
        {problems.length > 0 && (
          <motion.div role={tentou ? 'alert' : undefined} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <InlineAlert>
              {problems.map((h) => (
                <p key={h.text}>{h.text}</p>
              ))}
            </InlineAlert>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
