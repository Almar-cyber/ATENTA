import type { CapacitorConfig } from '@capacitor/cli';

/**
 * O app de iPhone CARREGA o site publicado, em vez de levar uma cópia dele dentro do pacote.
 *
 * Dois motivos, os dois no plano do app (reports/, fora do repositório):
 * - o login continua o cookie de sessão de sempre, na mesma origem. Embutir o site obrigaria a
 *   trocar o cookie por um token, e o login não se mexe enquanto as revisões da Meta, do TikTok e
 *   do Google estão abertas;
 * - todo deploy do site já atualiza o app. Só o que é nativo pede versão nova na App Store.
 *
 * O manual do Capacitor diz que `server.url` "não é pensado para produção". O que ele quer dizer é
 * que o app depende da rede e do servidor no ar — que é o caso do ATENTA de qualquer jeito, já que
 * nada funciona sem a API. Sem rede, quem aparece é a `errorPath`.
 */
export const SITE = 'https://atenta.omangue.co';

const config: CapacitorConfig = {
  // Domínio próprio ao contrário, como a Apple pede. Fica gravado na App Store pra sempre, por isso
  // é o atenta.co (já registrado) e não o subdomínio do estúdio, que vai sair (ver Pendências).
  appId: 'co.atenta.app',
  appName: 'ATENTA',
  // Gerado por scripts/app-shell.mjs. Com o site vindo da rede, a única coisa local que importa é a
  // página "Sem conexão".
  webDir: 'app-shell',
  server: {
    url: SITE,
    // A raiz é a landing. O app começa onde o PWA começa.
    appStartPath: 'app',
    errorPath: 'offline.html',
  },
  ios: {
    // Branco, como o fundo do site: é o que aparece no instante entre a abertura e a primeira tela.
    backgroundColor: '#ffffff',
    // O site já cuida das bordas do iPhone (safe-area no CSS). Com 'automatic' o WebView somaria um
    // segundo recuo por cima.
    contentInset: 'never',
    // Identifica o app nos logs do Worker sem mudar nada no navegador comum.
    appendUserAgent: 'AtentaApp',
  },
  plugins: {
    // Relógio e bateria escuros, pro fundo branco do site. O Story (fundo preto) troca pra claro
    // enquanto está aberto (barraDeStatusClara em src/lib/nativo.ts).
    SystemBars: {
      style: 'LIGHT',
    },
    LocalNotifications: {
      // O amarelo da marca no ícone pequeno do aviso (Android; o iPhone usa o ícone do app).
      iconColor: '#FCEC0E',
    },
  },
};

export default config;
