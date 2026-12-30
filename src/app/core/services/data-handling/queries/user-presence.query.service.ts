// src/app/core/services/data-handling/queries/user-presence.query.service.ts
import { Injectable, DestroyRef, inject } from '@angular/core';
import { QueryConstraint, Timestamp, where } from 'firebase/firestore';
import { Observable, of, combineLatest, interval, defer, from } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  pairwise,
  shareReplay,
  startWith,
  switchMap,
  take,
} from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { IUserDados } from '@core/interfaces/iuser-dados';
import { FirestoreReadService } from '../firestore/core/firestore-read.service';
import { FirestoreErrorHandlerService } from '@core/services/error-handler/firestore-error-handler.service';
import { AuthSessionService } from '@core/services/autentication/auth/auth-session.service';
import { toEpoch } from 'src/app/core/utils/epoch-utils';

/**
 * ============================================================================
 * CAMADA FIREBASE (Query)
 * - NÃO conhece NgRx (não lê Store, não dispara Actions)
 * - UID vem do AuthSession (fonte da verdade)
 * - NÃO abre listener sem sessão (evita rules/400 em boot deslogado)
 * - Erros passam pelo handler central (FirestoreErrorHandlerService)
 *
 * Filosofia:
 * - "isOnline" é compatibilidade (pode ficar stale quando a aba fecha)
 * - "lastSeen" + janela de tempo é o critério mais confiável para "online efetivo"
 * - Como Firestore não “remove sozinho” docs por tempo, aplicamos recálculo local (tick)
 * ============================================================================
 */
@Injectable({ providedIn: 'root' })
export class UserPresenceQueryService {
  private readonly destroyRef = inject(DestroyRef);

  private readonly COL = 'presence';

  /**
   * Online efetivo (cliente):
   * - HEARTBEAT do PresenceService é 30s
   * - window ~ 75s dá folga pra jitter/rede/GC
   * Ajuste conforme telemetria do seu app.
   */
  private static readonly ONLINE_WINDOW_MS = 75_000;

  /**
   * Tick local para reavaliar "lastSeen":
   * - essencial para a UI atualizar mesmo quando ninguém escreve mais no Firestore
   * - sem isso, o usuário pode ficar “online” na tela indefinidamente
   */
  private static readonly RECALC_TICK_MS = 5_000;

  // Memoização de streams por "chave" (evita múltiplos listeners idênticos)
  private onlineByRegionMemo = new Map<string, Observable<IUserDados[]>>();
  private recentlyOnlineMemo = new Map<number, Observable<IUserDados[]>>();

  /**
   * UID fonte da verdade (AuthSession)
   * - distinctUntilChanged: evita reabrir listener sem necessidade
   * - shareReplay(refCount): compartilha entre múltiplos subscribers sem duplicar onSnapshot
   */
  private readonly uid$ = this.authSession.uid$.pipe(
    map((v: any) => (typeof v === 'string' ? v : v?.uid ?? null)),
    map((uid: string | null) => (uid ?? '').trim() || null),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );
  private readonly ready$ = defer(() => from(this.authSession.whenReady())).pipe(
    map(() => true),
    startWith(false),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private readonly onlineUsersLive$ = this.liveGuardedQuery(
    [where('isOnline', '==', true)],
    { recalcEveryMs: UserPresenceQueryService.RECALC_TICK_MS }
  ).pipe(
    map((list) => this.filterEffectiveOnline(list, UserPresenceQueryService.ONLINE_WINDOW_MS)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor(
    private readonly read: FirestoreReadService,
    private readonly firestoreError: FirestoreErrorHandlerService,
    private readonly authSession: AuthSessionService
  ) {
    /**
     * Higiene:
     * - ao deslogar (uid=null), limpamos memos
     * - evita guardar streams “velhos” de um usuário em singleton root
     */
    this.uid$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((uid) => {
        if (!uid) {
          this.onlineByRegionMemo.clear();
          this.recentlyOnlineMemo.clear();
        }
      });
  }

  // --------------------------------------------------------------------------
  // Helpers
  // --------------------------------------------------------------------------

  /** Converte lastSeen (Timestamp | number | Date | etc) para epoch(ms) */
  private toLastSeenMs(u: any): number {
    const ms = toEpoch(u?.lastSeen);
    if (ms != null) return ms;

    const d = new Date(u?.lastSeen);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }


  /**
   * Filtro de "online efetivo":
   * - remove stale online (isOnline pode ficar true quando tab fecha)
   * - mantém "away" como online (compat) porque no writer isOnline=true quando away
   */
  private filterEffectiveOnline(list: IUserDados[], windowMs: number): IUserDados[] {
    const cutoff = Date.now() - windowMs;
    return (list ?? []).filter((u: any) => this.toLastSeenMs(u) >= cutoff);
  }

  /**
   * Guard reativo:
   * - se uid=null => retorna [] e NÃO cria listener
   * - se uid=string => executa query live
   *
   * Opcional:
   * - recalcEveryMs: força re-emissão periódica (UI atualiza por tempo)
   */
  private liveGuardedQuery(
    constraints: QueryConstraint[],
    opts?: { recalcEveryMs?: number }
  ): Observable<IUserDados[]> {
    return combineLatest([this.ready$, this.uid$]).pipe(
      startWith([false, null] as const),
      pairwise(),
      switchMap(([[wasReady, previousUid], [ready, uid]]) => {
        if (!ready || !uid) return of([]);

        const live$ = this.read.getDocumentsLive<IUserDados>(
          this.COL,
          constraints,
          { idField: 'uid', useCache: true, cacheTTL: 60_000 }
        ).pipe(
          catchError((err) =>
            this.firestoreError.handleFirestoreErrorAndReturn<IUserDados[]>(
              err,
              [],
              { silent: true, context: 'user-presence.liveGuardedQuery' }
            )
          )
        );

        const tickMs = opts?.recalcEveryMs ?? 0;
        const updates$ = tickMs
          ? combineLatest([live$, interval(tickMs).pipe(startWith(0))])
            .pipe(map(([list]) => list ?? []))
          : live$;
        // On a direct account change, clear the shared replay before the
        // next listener can emit. Logout already emits an empty list above.
        return wasReady && previousUid && previousUid !== uid
          ? updates$.pipe(startWith([] as IUserDados[]))
          : updates$;
      })
    );
  }

  private onceGuardedQuery(
    constraints: QueryConstraint[],
    opts?: { waitForAuth?: boolean; cacheTTL?: number }
  ): Observable<IUserDados[]> {
    const safeConstraints = constraints ?? [];
    const waitForAuth = !!opts?.waitForAuth;
    const cacheTTL = opts?.cacheTTL ?? 60_000;

    /**
     * Dois modos:
     * - waitForAuth=false: “once agora” (se uid ainda null => [])
     * - waitForAuth=true: “once quando logar” (espera uid virar string)
     */
    const uidOnce$ = waitForAuth
      ? this.uid$.pipe(
        filter((uid): uid is string => !!uid),
        take(1)
      )
      : defer(() => from(this.authSession.whenReady())).pipe(
        take(1),
        switchMap(() => this.uid$.pipe(take(1)))
      );

    return uidOnce$.pipe(
      switchMap((uid) => {
        if (!uid) return of([] as IUserDados[]);

        // Presence é efêmero: aqui a gente só busca docs da coleção "presence"
        return this.read
          .getDocumentsOnce<IUserDados>(
            this.COL,
            safeConstraints,
            { idField: 'uid', useCache: true, cacheTTL }
          )
          .pipe(
            catchError((err) =>
              this.firestoreError.handleFirestoreErrorAndReturn<IUserDados[]>(
                err,
                [],
                { silent: true, context: 'user-presence.onceGuardedQuery' }
              )
            )
          );
      })
    );
  }

  // --------------------------------------------------------------------------
  // API pública (mantém nomenclaturas originais)
  // --------------------------------------------------------------------------

  /**
   * Realtime: usuários “online” (compatível com isOnline, mas corrigido por lastSeen)
   *
   * Por quê isso existe?
   * - Seu PresenceWriter mantém isOnline por compatibilidade, mas ele pode ficar stale
   * - lastSeen é o que realmente expira “online” quando não há mais heartbeats
   */
  getOnlineUsers$(): Observable<IUserDados[]> {
    return this.onlineUsersLive$;
  }

  /** One-shot: usuários online (mesma regra do realtime, mas sem recálculo periódico) */
  getOnlineUsersOnce$(): Observable<IUserDados[]> {
    return this.onceGuardedQuery([where('isOnline', '==', true)]).pipe(
      map((list) => this.filterEffectiveOnline(list, UserPresenceQueryService.ONLINE_WINDOW_MS))
    );
  }

  /**
   * Realtime: online por município
   *
   * Observação:
   * - Firestore vai exigir índice composto (municipio + isOnline) se crescer.
   * - E ainda assim filtramos por lastSeen no cliente para evitar “stale online”.
   */
  getOnlineUsersByRegion$(municipio: string): Observable<IUserDados[]> {
    const m = (municipio ?? '').trim();
    if (!m) return of([]);

    const cached = this.onlineByRegionMemo.get(m);
    if (cached) return cached;

    const stream$ = this.liveGuardedQuery(
      [where('municipio', '==', m), where('isOnline', '==', true)],
      { recalcEveryMs: UserPresenceQueryService.RECALC_TICK_MS }
    ).pipe(
      map((list) => this.filterEffectiveOnline(list, UserPresenceQueryService.ONLINE_WINDOW_MS)),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.onlineByRegionMemo.set(m, stream$);
    return stream$;
  }

  /**
   * Realtime: “recentemente online” baseado em lastSeen
   *
   * ⚠️ Importante:
   * - O where('lastSeen','>=', Timestamp) só retorna docs cujo lastSeen é Timestamp.
   * - Seu PresenceWriter padroniza lastSeen com serverTimestamp(), então o ideal é:
   *   presença sempre como Timestamp no Firestore.
   *
   * Por que existe lookbackMs maior que windowMs?
   * - Firestore query usa um cutoff fixo no momento da inscrição do listener.
   * - Para permitir “tempo correr” sem reabrir listener, usamos lookback maior
   *   e filtramos localmente por window (com tick).
   */
  getRecentlyOnline$(windowMs = 45_000): Observable<IUserDados[]> {
    const w = Math.max(5_000, Math.floor(windowMs));

    const cached = this.recentlyOnlineMemo.get(w);
    if (cached) return cached;

    const lookbackMs = Math.max(w, 120_000);
    const queryCutoff = Timestamp.fromMillis(Date.now() - lookbackMs);

    const stream$ = this.liveGuardedQuery(
      [where('lastSeen', '>=', queryCutoff)],
      { recalcEveryMs: UserPresenceQueryService.RECALC_TICK_MS }
    ).pipe(
      map((list) => {
        const cutoff = Date.now() - w;
        return (list ?? []).filter((u) => this.toLastSeenMs(u) >= cutoff);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.recentlyOnlineMemo.set(w, stream$);
    return stream$;
  }
}
