import { defer, fromEvent, merge, Observable, of } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';

// Mede apenas a área útil; não presume que uma redução seja causada pelo teclado.
export function observeVisualViewportHeight(
  runtime: Window | undefined = typeof window === 'undefined' ? undefined : window
): Observable<number | null> {
  return defer(() => {
    const viewport = runtime?.visualViewport;
    if (!runtime || !viewport) return of(null);

    return merge(
      of(null),
      fromEvent(viewport, 'resize'),
      fromEvent(runtime, 'resize'),
      fromEvent(runtime, 'pageshow')
    ).pipe(
      map(() => {
        const height = viewport.height;
        const layoutHeight = runtime.innerHeight;
        if (viewport.scale !== 1 || !Number.isFinite(height) ||
            !Number.isFinite(layoutHeight) || height < 1 || height >= layoutHeight - 1) {
          return null;
        }
        return Math.floor(height);
      }),
      distinctUntilChanged()
    );
  });
}
