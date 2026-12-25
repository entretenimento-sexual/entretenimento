// src/app/core/services/discovery/public-profile-read-boundary.service.ts
// -----------------------------------------------------------------------------
// PUBLIC PROFILE READ BOUNDARY
// -----------------------------------------------------------------------------
// Cliente canônico para listagens/hidratações públicas de perfis.
// Nenhuma coleção public_profiles deve ser enumerada diretamente pelo cliente.
// -----------------------------------------------------------------------------

import { Injectable, inject } from '@angular/core';
import { AuthSessionService } from '@core/services/autentication/auth/auth-session.service';
import { SessionReadInFlight } from '@core/services/autentication/auth/session-read-in-flight';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Observable, defer, from, throwError } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { ReadQuotaCooldown } from '@core/services/network/read-quota-cooldown';

export type PublicProfileReadMode = 'all' | 'compatible';

export interface PublicProfileReadCursor {
  readonly updatedAtMs: number;
  readonly uid: string;
}

export interface PublicProfileReadFilters {
  readonly gender?: string | null;
  readonly orientation?: string | null;
  readonly municipio?: string | null;
  readonly estado?: string | null;
  readonly nicknamePrefix?: string | null;
}

export interface PublicProfileNearbyBound {
  readonly start: string;
  readonly end: string;
}

export interface PublicProfileNearbyRequest {
  readonly latitude: number;
  readonly longitude: number;
  readonly maxDistanceKm: number;
  readonly bounds: readonly PublicProfileNearbyBound[];
}

export interface PublicProfileReadRequest {
  readonly mode?: PublicProfileReadMode;
  readonly pageSize?: number;
  readonly cursor?: PublicProfileReadCursor | null;
  readonly uids?: readonly string[];
  readonly filters?: PublicProfileReadFilters | null;
  readonly nearby?: PublicProfileNearbyRequest | null;
  readonly suggestByIntimateInterests?: boolean;
}

export interface PublicProfileReadResponse {
  readonly items: readonly Record<string, unknown>[];
  readonly nextCursor: PublicProfileReadCursor | null;
  readonly reachedEnd: boolean;
  readonly fetchedAt: number;
  readonly scanned: number;
  readonly suggestedOrder?: readonly string[];
}

@Injectable({ providedIn: 'root' })
export class PublicProfileReadBoundaryService {
  private readonly functions = inject(Functions);
  private readonly session = inject(AuthSessionService);

  // Compartilha apenas solicitações simultâneas. Respostas concluídas NÃO são
  // armazenadas: a autorização e o ciclo de vida seguem no backend.
  private readonly inFlight = new SessionReadInFlight<PublicProfileReadResponse>(this.session);
  private readonly quotaCooldown = new ReadQuotaCooldown();
  private forcedReadSequence = 0;

  private readonly getPublicProfilesPageCallable = httpsCallable<
    PublicProfileReadRequest,
    PublicProfileReadResponse
  >(this.functions, 'getPublicProfilesPage');

  read$(
    request: PublicProfileReadRequest,
    preferencesRevision?: number,
    discoveryReadGeneration?: number
  ): Observable<PublicProfileReadResponse> {
    return defer(() => {
      const viewerUid = this.session.currentAuthUser?.uid?.trim() ?? '';
      const cooldown = this.quotaCooldown.active(viewerUid);
      if (cooldown) return throwError(() => cooldown.error);

      return this.inFlight.read$(
        // A newer Discovery invalidation must not join an obsolete request.
        // The generation is local to the client; the callable contract is unchanged.
        JSON.stringify([request, preferencesRevision, discoveryReadGeneration]),
        () => defer(() => from(this.getPublicProfilesPageCallable(request))).pipe(
          map((response) => response.data),
          tap({
            error: (error: unknown) => {
              this.quotaCooldown.record(viewerUid, error);
            },
          })
        )
      );
    });
  }

  readByUids$(
    uids: readonly string[],
    forceRefresh = false
  ): Observable<PublicProfileReadResponse> {
    // Explicit revalidation must not join an older authorization request.
    return forceRefresh
      ? defer(() => this.read$({ uids }, undefined, --this.forcedReadSequence))
      : this.read$({ uids });
  }
}
