import { toast } from 'sonner';
import { abrirNoSafari, noApp } from './nativo';

/**
 * Começa a conexão de uma rede ("meta" cobre Instagram e Facebook juntos).
 *
 * No navegador, vai direto pro consentimento (`/api/connect/:rede`). No app de iPhone, por
 * enquanto, abre o ATENTA no Safari e a pessoa conecta por lá: o Google recusa login dentro de app
 * que mostra página, e nas outras redes a volta do consentimento cairia no Safari sem o cookie que
 * a conexão criou dentro do app. Como a conta fica no servidor, ela aparece no app assim que ele
 * recarrega (e ele recarrega sozinho ao voltar pra frente).
 */
export function conectarRede(rede: string): void {
  if (noApp) {
    toast.info('Por enquanto, a conexão com as redes é feita no Safari. Abrimos o ATENTA lá: entre e toque em Conectar. Quando voltar pra cá, a conta já aparece.', {
      duration: 12000,
    });
    abrirNoSafari('/app?tela=conexoes');
    return;
  }
  window.location.href = `/api/connect/${rede}`;
}
