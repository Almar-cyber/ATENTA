import type { Platform } from './types';

/**
 * O que cada rede pede pra conectar, em palavras de gente: o que a pessoa ganha, o que precisa ter, e
 * o que o ATENTA vai poder fazer lá dentro. Aparece ANTES de sair pro consentimento
 * (`AntesDeConectarDialog`), que é onde a decisão é tomada.
 *
 * `escopos` são os nomes técnicos que `src/lib/oauth-urls.ts` manda na autorização. Eles não aparecem na
 * tela: existem pra `test/permissoes.test.ts` recusar permissão pedida sem explicação aqui, e explicação
 * de permissão que não se pede mais. Mexeu num, o outro reclama.
 */
export type RedeDeConexao = 'meta' | 'tiktok' | 'youtube' | 'linkedin' | 'pinterest';

export interface Acesso {
  escopos: string[];
  /** Começa com verbo: completa "O ATENTA vai poder…". */
  pode: string;
  /** Só quando a permissão é mais larga que o uso, ou o motivo não é óbvio. */
  porque?: string;
}

export interface ExplicacaoDaRede {
  /** "Conectar …" */
  nome: string;
  /** De quem é a página que abre a seguir. */
  onde: string;
  beneficio: string;
  /** O que a pessoa precisa ter, e o que acontece sem isso. */
  precisa: string[];
  acessos: Acesso[];
  /** Um limite que vale saber antes, não depois. */
  aviso?: string;
}

export const REDE_DE_CONEXAO: Record<Platform, RedeDeConexao> = {
  instagram: 'meta',
  facebook: 'meta',
  tiktok: 'tiktok',
  youtube: 'youtube',
  linkedin: 'linkedin',
  pinterest: 'pinterest',
};

export const EXPLICACOES: Record<RedeDeConexao, ExplicacaoDaRede> = {
  meta: {
    nome: 'Instagram e Facebook',
    onde: 'Facebook',
    beneficio: 'Os posts saem sozinhos na hora marcada, e a grade e os números do seu perfil aparecem aqui.',
    precisa: [
      'Uma Página do Facebook.',
      'Para o Instagram: conta profissional (Criador ou Empresa, é grátis mudar) ligada a essa Página. Sem isso, só a Página entra.',
    ],
    acessos: [
      { escopos: ['instagram_content_publish', 'pages_manage_posts'], pode: 'Publicar os posts que você agendar' },
      {
        escopos: ['instagram_basic', 'pages_read_engagement'],
        pode: 'Ver seu perfil, sua Página e o que já está publicado',
      },
      { escopos: ['instagram_manage_insights'], pode: 'Ler os números dos posts e do perfil' },
      {
        escopos: ['instagram_manage_comments'],
        pode: 'Ler os comentários',
        porque: 'É o que mostra quem mais comenta com você. O ATENTA não responde nem apaga nenhum.',
      },
      {
        escopos: ['pages_show_list', 'business_management'],
        pode: 'Ver a lista das suas Páginas',
        porque:
          'Página que fica num portfólio empresarial só aparece com a permissão de gerenciar negócios. O ATENTA não muda nada lá.',
      },
    ],
  },
  tiktok: {
    nome: 'TikTok',
    onde: 'TikTok',
    beneficio: 'Os vídeos saem sozinhos na hora marcada, e os números deles aparecem aqui.',
    precisa: ['Uma conta no TikTok.'],
    acessos: [
      { escopos: ['video.publish', 'video.upload'], pode: 'Publicar os vídeos que você agendar' },
      {
        escopos: ['user.info.basic', 'user.info.stats', 'video.list'],
        pode: 'Ver seu perfil, seus vídeos e os números deles',
      },
    ],
    aviso: 'Por enquanto o ATENTA publica só vídeo no TikTok, não foto.',
  },
  youtube: {
    nome: 'YouTube',
    onde: 'Google',
    beneficio: 'Os vídeos sobem sozinhos na hora marcada, e os números do canal aparecem aqui.',
    precisa: ['Um canal no YouTube. Para vídeo com mais de 15 minutos, ele precisa estar verificado por telefone.'],
    acessos: [
      { escopos: ['youtube.upload'], pode: 'Enviar os vídeos que você agendar' },
      { escopos: ['youtube.readonly'], pode: 'Ver seu canal, seus vídeos e os números deles' },
    ],
  },
  linkedin: {
    nome: 'LinkedIn',
    onde: 'LinkedIn',
    beneficio: 'Os posts saem sozinhos no seu perfil, na hora marcada.',
    precisa: ['Um perfil pessoal. Página de empresa ainda não dá para conectar.'],
    acessos: [
      { escopos: ['w_member_social'], pode: 'Publicar os posts que você agendar' },
      { escopos: ['openid', 'profile'], pode: 'Ver seu nome e sua foto' },
    ],
    aviso: 'O LinkedIn encerra o acesso a cada 60 dias, e o ATENTA avisa quando for hora de conectar de novo.',
  },
  pinterest: {
    nome: 'Pinterest',
    onde: 'Pinterest',
    beneficio: 'Os Pins saem sozinhos na hora marcada.',
    precisa: ['Uma conta no Pinterest com pelo menos uma pasta.'],
    acessos: [
      { escopos: ['pins:write'], pode: 'Criar os Pins que você agendar' },
      { escopos: ['boards:read', 'pins:read'], pode: 'Ver suas pastas e o andamento do envio' },
    ],
  },
};
