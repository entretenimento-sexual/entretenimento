import { Injectable, InjectionToken, inject } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { EMPTY, Observable, catchError, defer, filter, from, map, takeUntil, throwError } from 'rxjs';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { SessionReadInFlight } from 'src/app/core/services/autentication/auth/session-read-in-flight';
import { environment } from 'src/environments/environment';
import {
  isPrivateVisitHistoryGeneration,
  parsePrivateVisitHistoryEnvelope, parsePrivateVisitHistoryMutation,
  type PrivateVisitHistory, type PrivateVisitHistoryMutation,
} from './private-visit-history-transport.policy';

export const PRIVATE_VISIT_HISTORY_PREVIEW = new InjectionToken<boolean>('PRIVATE_VISIT_HISTORY_PREVIEW', {
  providedIn: 'root',
  factory: () => environment.env === 'dev-emu' && environment.useEmulators &&
    !!environment.emulators?.functions && !environment.production,
});

function transportError(code: string): Error {
  return Object.assign(new Error('Não foi possível concluir a operação de histórico.'), { code });
}

@Injectable({ providedIn: 'root' })
export class PrivateVisitHistoryTransportService {
  readonly enabled = inject(PRIVATE_VISIT_HISTORY_PREVIEW);
  private readonly auth = inject(AuthSessionService);
  private readonly functions = inject(Functions);
  private readonly reads = new SessionReadInFlight<PrivateVisitHistory>(this.auth);
  private readonly getCallable = httpsCallable<{ expectedUid: string }, unknown>(this.functions, 'getPrivateVisitHistory');
  private readonly recordCallable = httpsCallable<{ expectedUid: string; targetUid: string; expectedGeneration: number }, unknown>(this.functions, 'recordPrivateProfileVisit');
  private readonly clearCallable = httpsCallable<{ expectedUid: string; expectedGeneration: number }, unknown>(this.functions, 'clearPrivateVisitHistory');

  get$(expectedUid: string): Observable<PrivateVisitHistory> {
    return defer(() => {
      if (!this.enabled) return throwError(() => transportError('functions/unimplemented'));
      return this.reads.read$('private-visit-history', () => defer(() => from(this.getCallable({ expectedUid }))).pipe(
        map(response => {
          const history = parsePrivateVisitHistoryEnvelope(response.data, expectedUid);
          if (!history) throw transportError('functions/data-loss');
          return history;
        })
      ), expectedUid);
    });
  }

  record$(expectedUid: string, targetUid: string, expectedGeneration: number): Observable<PrivateVisitHistoryMutation> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || targetUid === expectedUid) {
      return throwError(() => transportError('functions/invalid-argument'));
    }
    return this.mutate$(expectedUid, expectedGeneration, () => this.recordCallable({ expectedUid, targetUid, expectedGeneration }));
  }

  clear$(expectedUid: string, expectedGeneration: number): Observable<PrivateVisitHistoryMutation> {
    return this.mutate$(expectedUid, expectedGeneration, () => this.clearCallable({ expectedUid, expectedGeneration }));
  }

  // Capture the operational identity when constructing a mutation. A Promise
  // cannot be aborted after dispatch; the server checks the UID and generation.
  // Never replay mutations across sessions or automatically retry a stale fence.
  private mutate$(expectedUid: string, expectedGeneration: number,
    call: () => Promise<{ data: unknown }>): Observable<PrivateVisitHistoryMutation> {
    const user = this.auth.currentAuthUser;
    const termination = this.auth.terminationVersionSnapshot;
    const current = () => !!user && user.uid === expectedUid && this.auth.currentAuthUser === user &&
      this.auth.terminationVersionSnapshot === termination && !this.auth.isTerminatingSnapshot;
    return defer(() => {
      if (!this.enabled) return throwError(() => transportError('functions/unimplemented'));
      if (!isPrivateVisitHistoryGeneration(expectedGeneration)) return throwError(() => transportError('functions/invalid-argument'));
      if (!current()) return throwError(() => transportError('functions/failed-precondition'));
      return defer(() => current() ? from(call()) : EMPTY).pipe(
        takeUntil(this.auth.authUser$.pipe(filter(active => active !== user || !current()))),
        filter(() => current()),
        map(response => {
          const result = parsePrivateVisitHistoryMutation(response.data, expectedUid);
          if (!result) throw transportError('functions/data-loss');
          return result;
        }),
        catchError(error => current() ? throwError(() => error) : EMPTY)
      );
    });
  }
}
