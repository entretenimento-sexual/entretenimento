import { Observable } from 'rxjs';

// Altura de borda real: inclui padding e áreas seguras. Sem observer,
// o menu permanece no fluxo normal e não encobre o conteúdo.
export function observeMobileBottomNavHeight(
  element: HTMLElement | null
): Observable<number | null> {
  return new Observable<number | null>((subscriber) => {
    subscriber.next(null);
    if (!element || typeof ResizeObserver === 'undefined') {
      subscriber.complete();
      return;
    }

    let observer: ResizeObserver | undefined;
    try {
      observer = new ResizeObserver(() => {
        if (subscriber.closed) return;
        const height = Math.ceil(element.getBoundingClientRect().height);
        subscriber.next(Number.isFinite(height) && height > 0 ? height : null);
      });
      observer.observe(element, { box: 'border-box' });
    } catch {
      // Uma implementação parcial pode existir sem aceitar border-box.
      // Não fixar o menu sem uma medição confiável; preservar o fluxo normal.
      observer?.disconnect();
      subscriber.next(null);
      subscriber.complete();
      return;
    }

    return () => observer?.disconnect();
  });
}
