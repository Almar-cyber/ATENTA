import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { conectarRede } from '@/lib/conectar';
import { PLATFORM_LABELS } from '@/lib/platforms';
import type { Platform } from '@/lib/types';

/** `rede` é a rota do OAuth (`meta` cobre Instagram e Facebook); `motivo` vem de `falhaRedirect` (src/worker.ts). */
export interface ConexaoFalhou {
  rede: string;
  motivo: string | null;
}

function nomeDaRede(rede: string): string {
  if (rede === 'meta') return 'Facebook';
  return PLATFORM_LABELS[rede as Platform] ?? 'site da rede';
}

function texto({ rede, motivo }: ConexaoFalhou): { titulo: string; corpo: string } {
  const nome = nomeDaRede(rede);
  switch (motivo) {
    case 'sem_pagina':
      return {
        titulo: 'Nenhuma Página foi liberada',
        corpo: 'As Páginas vêm desmarcadas na tela do Facebook. Conecte de novo e marque as que você quer usar aqui.',
      };
    case 'google_revogar':
      return {
        titulo: 'O Google não renovou a autorização',
        corpo:
          'Isso acontece quando o ATENTA já estava autorizado antes. Remova o ATENTA em ' +
          'myaccount.google.com/permissions e conecte de novo.',
      };
    case 'sessao':
      return {
        titulo: 'A conexão expirou no caminho',
        corpo: 'Passou tempo demais ou ela foi aberta em outra aba. Conecte de novo, sem trocar de aba até voltar pra cá.',
      };
    case 'rede':
      return {
        titulo: `O ${nome} não concluiu a conexão`,
        corpo: 'Você autorizou, mas a resposta não veio. Costuma ser passageiro: conecte de novo em alguns minutos.',
      };
    default:
      return {
        titulo: 'Não conseguimos salvar a conexão',
        corpo:
          'A autorização deu certo, a falha foi do nosso lado. Conecte de novo; se repetir, ' +
          'escreva pra contato@omangue.co.',
      };
  }
}

/**
 * Volta do consentimento sem conta conectada.
 *
 * Modal e não toast: a pessoa acabou de passar por login, código e tela de permissões, e um aviso que
 * some em quatro segundos não serve de resposta pra isso. Antes era pior — a resposta do Worker
 * aparecia crua numa página em branco, com mensagem de banco de dados e nenhum botão.
 */
export function ConexaoFalhouDialog({ falha, onClose }: { falha: ConexaoFalhou | null; onClose: () => void }) {
  const t = falha ? texto(falha) : null;
  return (
    <Dialog open={falha !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        {falha && t && (
          <>
            <DialogHeader className="items-center gap-3 text-center">
              <TriangleAlert className="size-12 text-amber-500" />
              <DialogTitle className="text-lg">{t.titulo}</DialogTitle>
              <DialogDescription>{t.corpo}</DialogDescription>
            </DialogHeader>
            <div className="mt-2 flex flex-col gap-2">
              <Button
                size="lg"
                onClick={() => {
                  // O nome da rede veio da URL: escapado, pra não virar outro caminho.
                  conectarRede(encodeURIComponent(falha.rede));
                }}
              >
                Conectar de novo
              </Button>
              <Button variant="outline" onClick={onClose}>
                Agora não
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
