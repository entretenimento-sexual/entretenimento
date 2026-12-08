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

    const observer = new ResizeObserver(() => {
      const height = Math.ceil(element.getBoundingClientRect().height);
      subscriber.next(Number.isFinite(height) && height > 0 ? height : null);
    });

    observer.observe(element, { box: 'border-box' });
    return () => observer.disconnect();
  });
}
