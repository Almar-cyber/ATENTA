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
        <Toaster richColors position="top-center" />
      </TooltipProvider>
    </MotionConfig>
  </StrictMode>
);
