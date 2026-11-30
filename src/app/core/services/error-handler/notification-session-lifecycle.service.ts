import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, combineLatest, distinctUntilChanged, filter, map, skip, take, type Observable } from 'rxjs';
import type { User } from 'firebase/auth';

import { AuthSessionService } from '../autentication/auth/auth-session.service';
import { AuthAppBlockService } from '../autentication/auth/auth-app-block.service';
import { ErrorNotificationService } from './error-notification.service';

declare const errorSessionOriginBrand: unique symbol;

/** Token opaco e efêmero; nunca serializar ou incluir em metadata/logs. */
export type ErrorSessionOrigin = Readonly<{ [errorSessionOriginBrand]: true }>;

interface OriginRecord {
  readonly user: User;
  readonly terminationVersion: number;
  readonly generation: number;
}

/**
 * Vincula o feedback global à identidade operacional já observada pelo app.
 * Não cria listener Firebase nem uma segunda fonte de autenticação.
 */
@Injectable({ providedIn: 'root' })
export class NotificationSessionLifecycleService {
  private readonly session = inject(AuthSessionService);
  private readonly appBlock = inject(AuthAppBlockService);
  private readonly notifications = inject(ErrorNotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private started = false;
  private destroyed = false;
  private ready = false;
  private operationalUser: User | null = null;
  private generation = 0;
  private readonly generation$ = new BehaviorSubject(0);
  private readonly origins = new WeakMap<ErrorSessionOrigin, OriginRecord>();

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.generation$.next(++this.generation);
      this.generation$.complete();
    });
  }

  /** Capturar na admissão da operação, nunca no catchError. */
  captureSessionOrigin(): ErrorSessionOrigin | null {
    const user = this.operationalUser;
    if (!user || !this.isCurrentUser(user)) return null;
    const origin = Object.freeze({}) as ErrorSessionOrigin;
    this.origins.set(origin, {
      user, terminationVersion: this.session.terminationVersionSnapshot,
      generation: this.generation,
    });
    return origin;
  }

  isCurrentOrigin(origin: ErrorSessionOrigin | null): boolean {
    if (!origin) return false;
    const record = this.origins.get(origin);
    return !!record && record.generation === this.generation &&
      record.terminationVersion === this.session.terminationVersionSnapshot &&
      this.isCurrentUser(record.user);
  }

  /** Eventos de transição, sem reproduzir a baseline para novos consumidores. */
  observeSessionChanges$(): Observable<void> {
    return this.generation$.pipe(distinctUntilChanged(), skip(1), filter(() => !this.destroyed), map(() => void 0));
  }

  /** Identidade runtime; não serializar nem usar como credencial ou log. */
  observeOperationalUser$(): Observable<User | null> {
    return this.generation$.pipe(
      filter(() => this.ready && !this.destroyed),
      map(() => {
        const user = this.operationalUser;
        return user && this.isCurrentUser(user) ? user : null;
      }),
      distinctUntilChanged()
    );
  }

  getOperationalUidSnapshot(): string | null {
    const user = this.operationalUser;
    return user && this.isCurrentUser(user) ? user.uid : null;
  }

  /** Aguardar baseline pronta; nunca expor UID técnico de sessão bloqueada. */
  observeOperationalUid$(): Observable<string | null> {
    return this.observeOperationalUser$().pipe(
      map(user => user?.uid ?? null),
      distinctUntilChanged()
    );
  }

  observeOriginRevocation$(origin: ErrorSessionOrigin): Observable<void> {
    return this.generation$.pipe(
      filter(() => !this.isCurrentOrigin(origin)),
      take(1),
      map(() => void 0)
    );
  }

  private isCurrentUser(user: User): boolean {
    return !this.destroyed && this.ready && this.operationalUser === user &&
      this.session.currentAuthUser === user && !this.session.isTerminatingSnapshot &&
      !(this.appBlock.snapshot === 'auth-invalid' && this.appBlock.invalidationSnapshot?.uid === user.uid);
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    combineLatest([
      this.session.ready$,
      this.session.authUser$,
      this.session.isTerminating$,
      this.appBlock.reason$,
      this.appBlock.invalidation$,
    ]).pipe(
      filter(([ready]) => ready),
      map(([, user, terminating, reason, invalidation]) =>
        terminating || this.session.isTerminatingSnapshot ||
        (reason === 'auth-invalid' && user !== null && invalidation?.uid === user.uid)
          ? null : user
      ),
      // O objeto User é a identidade operacional canônica. Não comparar
      // apenas UID: a mesma conta pode adquirir uma nova sessão.
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(user => {
      const hadBaseline = this.ready;
      this.ready = true;
      this.operationalUser = user;
      if (!hadBaseline) {
        this.generation$.next(this.generation);
        return;
      }
      // Revogar origens antes de encerrar overlays e seus callbacks.
      this.generation$.next(++this.generation);
      this.notifications.invalidateSessionPresentations();
    });
  }
}
