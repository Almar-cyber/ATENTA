import { useRef, useState } from 'react';
import { CircleFadingPlus, Clapperboard, ExternalLink, Grid3x3, ImagePlus, Loader2, Plus } from 'lucide-react';
import type { Account } from '@/lib/types';
import type { FeedProfile } from '@/lib/api';
import { PLATFORM_COLORS } from '@/lib/platforms';
import { fmtQuando } from '@/lib/format';
import { fundoDoAnel, rotuloDoAnel } from '@/lib/storyRing';
import type { Anel, QuadroDoAnel } from '@/lib/storyRing';
import { PlatformIcon } from './PlatformIcon';
import { StoryViewer } from './StoryViewer';
import type { Origem } from './StoryViewer';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type FormatoCriar = 'post' | 'reel' | 'story';

// O que o "+" da foto oferece, na ordem do criar do app (o Reel primeiro: é o formato que o
// Instagram empurra, e o que mais se planeja com antecedência).
const CRIAR: Array<{ format: FormatoCriar; rotulo: string; icon: typeof Plus }> = [
  { format: 'reel', rotulo: 'Reel', icon: Clapperboard },
  { format: 'post', rotulo: 'Post', icon: Grid3x3 },
  { format: 'story', rotulo: 'Story', icon: CircleFadingPlus },
];

/**
 * O topo do perfil do Instagram, como o app desenha: foto, nome, os três números, bio, e a fileira
 * de dois botões cinza logo abaixo.
 *
 * POR QUE IMITAR O APP: a tela Planejar existe pra responder "como o meu perfil vai ficar". Uma
 * grade solta responde metade — a pessoa reconhece o próprio perfil pelo conjunto, e é contra
 * ele que decide a próxima peça. Os dois botões do app ("Editar perfil", "Compartilhar") viram
 * os dois que fazem sentido aqui: pôr uma arte na grade e abrir o perfil de verdade pra comparar.
 *
 * `profile` tem três estados: `undefined` = ainda buscando (esqueleto no lugar dos números, pra
 * nada pular quando chegar); `null` = a Meta não respondeu (fica o que sabemos da conta, sem
 * números — um "0 seguidores" inventado seria pior que nenhum); e o perfil.
 */
export function InstagramProfileHeader({
  account,
  profile,
  adding,
  anel,
  onAddArt,
  onCriar,
  onAbrirStory,
}: {
  account: Account;
  profile: FeedProfile | null | undefined;
  adding: boolean;
  /** Os Stories desta conta nas 24h pra cada lado — ver `montarAnel` (lib/storyRing). */
  anel: Anel;
  onAddArt: () => void;
  /** Tocou no "+" e escolheu o formato: abre o compositor com esta conta e esse formato. */
  onCriar: (format: FormatoCriar) => void;
  /** "Detalhes" de um quadro no visualizador: abre o post dele. */
  onAbrirStory: (q: QuadroDoAnel) => void;
}) {
  const username = profile?.username ?? (/^[\w.]+$/.test(account.display_name) ? account.display_name : null);
  const nome = profile?.name ?? (profile?.username ? null : account.display_name);
  const arroba = username ? `@${username}` : account.display_name;

  const [menu, setMenu] = useState(false);
  const [vendo, setVendo] = useState(false);
  const [origem, setOrigem] = useState<Origem | null>(null);
  const fotoRef = useRef<HTMLButtonElement>(null);
  const temStories = anel.quadros.length > 0;

  function tocarFoto() {
    // Como no app: com Story, a foto abre os Stories; sem, ela é a porta do criar.
    if (!temStories) {
      setMenu(true);
      return;
    }
    const r = fotoRef.current?.getBoundingClientRect();
    setOrigem(r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
    setVendo(true);
  }

  return (
    <div className="px-4 pb-4 pt-4">
      <div className="flex items-center gap-5">
        {/* A FOTO E O "+" SÃO DOIS BOTÕES, irmãos — botão dentro de botão não é HTML válido. Como no
            app: com Story na janela a foto abre o visualizador, sem Story ela abre o mesmo menu de
            criar; e o "+" sempre cria. O menu é um só, aberto pelo "+" ou pela foto.

            O ANEL é fundo, não borda: padding de 3px com o `conic-gradient` atrás, e um respiro de
            2px em `bg-card` entre ele e a foto (ver `fundoDoAnel`). O tamanho não muda entre ter e
            não ter Story, pra o cabeçalho não pular quando o primeiro é agendado. */}
        <div className="relative shrink-0">
          <button
            ref={fotoRef}
            type="button"
            onClick={tocarFoto}
            aria-label={rotuloDoAnel(anel, arroba, fmtQuando)}
            aria-haspopup={temStories ? 'dialog' : 'menu'}
            title={temStories ? 'Ver os Stories' : 'Criar post, Reel ou Story'}
            className="block rounded-full p-[3px] outline-none transition-transform focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 active:scale-95"
            style={{ background: fundoDoAnel(anel) }}
          >
            <span className="block rounded-full bg-card p-[2px]">
              <Foto url={profile?.profile_picture_url ?? null} />
            </span>
          </button>
          <DropdownMenu open={menu} onOpenChange={setMenu}>
            <DropdownMenuTrigger asChild>
              {/* A área de toque (36px) é maior que o desenho (24–28px): separado da foto, o "+"
                  virou um alvo próprio, e no celular um círculo de 24px é pequeno pro dedo. */}
              <button
                type="button"
                aria-label={`Criar para ${arroba}`}
                title="Criar post, Reel ou Story"
                className="absolute -bottom-1.5 -right-1.5 grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <span className="grid size-6 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground sm:size-7">
                  <Plus className="size-3.5 stroke-[3]" />
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
                Criar para {arroba}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {CRIAR.map(({ format, rotulo, icon: Icon }) => (
                <DropdownMenuItem key={format} onSelect={() => onCriar(format)}>
                  <Icon className="size-4" />
                  {rotulo}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <StoryViewer
          open={vendo}
          onOpenChange={setVendo}
          anel={anel}
          conta={username ?? account.display_name}
          origem={origem}
          retorno={fotoRef}
          onDetalhes={(q) => {
            setVendo(false);
            onAbrirStory(q);
          }}
        />
        <div className="min-w-0 flex-1">
          {nome && <p className="truncate text-sm font-semibold">{nome}</p>}
          {profile === undefined ? (
            <div className="mt-2 grid grid-cols-3 gap-3" aria-hidden>
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-1">
                  <div className="h-4 w-8 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-14 animate-pulse rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : (
            profile && (
              <dl className="mt-1.5 grid grid-cols-3 gap-3">
                <Numero valor={profile.media_count} rotulo="posts" />
                <Numero valor={profile.followers_count} rotulo="seguidores" />
                <Numero valor={profile.follows_count} rotulo="seguindo" />
              </dl>
            )
          )}
        </div>
      </div>

      {profile?.biography && <p className="mt-3 whitespace-pre-line break-words text-sm leading-snug">{profile.biography}</p>}

      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={adding} onClick={onAddArt}>
          {adding ? <Loader2 className="animate-spin" /> : <ImagePlus />}
          Adicionar arte
        </Button>
        {username && (
          <Button variant="secondary" className="flex-1" asChild>
            <a href={`https://www.instagram.com/${username}/`} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
              Abrir no Instagram
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * A foto do perfil. A URL vem do CDN da Meta e EXPIRA — a que chegou no carregamento pode já não
 * resolver minutos depois. Por isso o `onError` cai pro logo da rede em vez de deixar o ícone de
 * imagem quebrada do navegador no lugar do rosto.
 */
function Foto({ url }: { url: string | null }) {
  const [quebrou, setQuebrou] = useState<string | null>(null);
  const box = 'size-20 shrink-0 rounded-full border sm:size-[86px]';
  if (url && quebrou !== url) {
    return <img src={url} alt="" onError={() => setQuebrou(url)} className={`${box} object-cover`} />;
  }
  return (
    <span className={`${box} grid place-items-center bg-muted`}>
      {/* Cor de marca é permitida aqui: é indicador de plataforma (web/design.md). */}
      <PlatformIcon platform="instagram" className="size-8" style={{ color: PLATFORM_COLORS.instagram }} />
    </span>
  );
}

/**
 * Um dos três números, no formato do app: até 9.999 por extenso ("1.234"), daí em diante abreviado
 * ("12,3 mil", "1,2 mi"). É o que a pessoa está acostumada a ver no próprio perfil — mostrar
 * "12345" faria o cabeçalho parecer de outro lugar.
 */
function Numero({ valor, rotulo }: { valor: number | null; rotulo: string }) {
  return (
    // `flex-col-reverse`: o `dt` vem antes do `dd` no HTML (é a ordem que o leitor de tela espera
    // num <dl>), e o número fica em cima na tela, como no app.
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="truncate text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-base font-semibold leading-tight tabular-nums">{valor == null ? '—' : fmtContagem(valor)}</dd>
    </div>
  );
}

function fmtContagem(n: number): string {
  if (n < 10_000) return n.toLocaleString('pt-BR');
  return new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}
