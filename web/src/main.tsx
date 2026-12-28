import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MotionConfig } from 'motion/react';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Com "reduzir movimento" ligado no sistema, o motion pula as animações de transform e
        layout (a abertura dos Stories a partir da foto, o reordenar da grade) e deixa só o fade. */}
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <App />
        {/* EMBAIXO, e um por vez. Em cima ele tapava o que fica preso lá (o @ do perfil, o Desfazer do
            Planejar, o cabeçalho), que é justamente o que se usa depois de um aviso. As regras de tempo e
            de troca moram em `lib/aviso.ts`; aqui o `visibleToasts` só garante que uma chamada fora dele
            não volte a empilhar. Sobe o tanto que a barra de início do iPhone
            e a de navegação ocupam (zero em outra tela). */}
        <Toaster
          richColors
          position="bottom-center"
          visibleToasts={1}
          offset={{ bottom: 'calc(env(safe-area-inset-bottom) + var(--barra-inferior) + 24px)' }}
          mobileOffset={{ bottom: 'calc(env(safe-area-inset-bottom) + var(--barra-inferior) + 16px)' }}
        />
      </TooltipProvider>
    </MotionConfig>
  </StrictMode>
);

// Service worker: é ele que, junto do manifesto, torna o ATENTA instalável. Ele não guarda o site
// (ver public/sw.js) — só mostra "Sem conexão" quando a rede cai. Só no build: no `vite dev` ele
// atrapalharia o recarregamento a quente.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Sem service worker o site funciona igual; só não fica instalável em alguns navegadores.
    });
  });
}
