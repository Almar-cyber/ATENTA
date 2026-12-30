import { useCallback, useSyncExternalStore } from 'react';

/**
 * Se a media query casa agora — e re-renderiza quando deixa de casar.
 *
 * Existe pro caso em que CSS não basta: quando o breakpoint decide ONDE um componente com estado
 * fica montado, e não só como ele aparece. Esconder com `hidden lg:block` deixaria duas cópias
 * vivas (dois campos, dois inputs de arquivo), cada uma com o seu estado.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', onChange);
      return () => m.removeEventListener('change', onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  );
}
