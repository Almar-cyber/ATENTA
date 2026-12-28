import { BarChart3, CalendarDays, Grid3x3, LayoutDashboard, Link2, Settings } from 'lucide-react';

/** As telas do app. `connections` e `settings` ficam fora da navegação: chegam pelo menu da conta. */
export type Screen = 'home' | 'scheduler' | 'planner' | 'connections' | 'insights' | 'settings';

export const SCREEN_META: Record<Screen, { label: string; icon: typeof LayoutDashboard }> = {
  home: { label: 'Painel', icon: LayoutDashboard },
  scheduler: { label: 'Agenda', icon: CalendarDays },
  // Grid3x3 e NÃO LayoutGrid: aquele é 2×2 e fica quase idêntico ao LayoutDashboard do Painel —
  // dois dos quatro destinos com o mesmo desenho. Este é a própria grade de 3 colunas do
  // perfil, que é literalmente o que a tela mostra.
  planner: { label: 'Planejar', icon: Grid3x3 },
  insights: { label: 'Insights', icon: BarChart3 },
  connections: { label: 'Conexões', icon: Link2 },
  settings: { label: 'Configurações', icon: Settings },
};

/**
 * Os destinos do app, sempre à vista, em um de dois lugares. O corte é `lg` (1024px):
 *
 * - **A partir de `lg`**: botões ao lado do logo, na mesma fileira das ações.
 * - **Abaixo de `lg`**: a barra no pé da tela (`BarraInferior`), com o Novo no meio.
 *
 * Abaixo de `lg` já houve uma fileira própria no cabeçalho (44px a menos de conteúdo em toda tela) e depois
 * um menu atrás de um ☰, que resolvia o espaço escondendo pra onde se pode ir. A barra custa 64px, mas põe
 * os quatro destinos a um toque e no alcance do polegar, como nos apps que a pessoa já usa.
 *
 * "Planejar" vem primeiro porque é onde o app abre pra quem tem Instagram (`telaDeEntrada`).
 */
export const NAV: Screen[] = ['planner', 'home', 'scheduler', 'insights'];
