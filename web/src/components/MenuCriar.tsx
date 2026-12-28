import type { ComponentProps, ReactNode } from 'react';
import { CircleFadingPlus, ImagePlus } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { requestStory } from '@/lib/composer-bus';

/**
 * O que dá pra criar, como no app: Post (o compositor, com todas as redes) ou Story, que vai direto pra
 * galeria no mesmo toque (ver StoryComposer). O menu custa um toque a mais no post, e foi o preço aceito:
 * no Story ele economiza quatro.
 *
 * `children` é o botão que o abre: o Criar do cabeçalho e o Novo da barra de baixo são a mesma porta.
 */
export function MenuCriar({
  onNewPost,
  children,
  ...posicao
}: { onNewPost: () => void; children: ReactNode } & Pick<ComponentProps<typeof DropdownMenuContent>, 'side' | 'align' | 'sideOffset'>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-60" {...posicao}>
        <DropdownMenuItem onSelect={onNewPost}>
          <ImagePlus className="size-4" />
          <span className="flex flex-col">
            <span className="font-medium">Post</span>
            <span className="text-xs text-muted-foreground">Feed, Reel e as outras redes</span>
          </span>
        </DropdownMenuItem>
        {/* Síncrono dentro do toque: é o que deixa a galeria abrir (ver composer-bus). */}
        <DropdownMenuItem onSelect={() => requestStory()}>
          <CircleFadingPlus className="size-4" />
          <span className="flex flex-col">
            <span className="font-medium">Story</span>
            <span className="text-xs text-muted-foreground">Instagram</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
