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
        {/* O aviso desce o tanto que o iPhone cobre em cima (relógio, ilha). Sem isso, no app e no
            PWA instalado, ele nascia por baixo da barra de status. Zero em qualquer outra tela. */}
        <Toaster
          richColors
          position="top-center"
          offset={{ top: 'calc(env(safe-area-inset-top) + 24px)' }}
          mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 16px)' }}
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
