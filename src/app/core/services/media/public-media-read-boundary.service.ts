// src/app/core/services/media/public-media-read-boundary.service.ts
// -----------------------------------------------------------------------------
// PUBLIC MEDIA DISCOVERY READ BOUNDARY
// -----------------------------------------------------------------------------
// Cliente canônico de todas as listagens de mídia pública.
// Inclui discovery global/multi-owner e galerias de proprietário conhecido.
// A autorização é decidida pelo lifecycle canônico da conta no backend.
// -----------------------------------------------------------------------------

import { Injectable, inject } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Observable, defer, from, throwError } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { ReadQuotaCooldown } from '@core/services/network/read-quota-cooldown';
import { AuthSessionService } from '@core/services/autentication/auth/auth-session.service';
import { SessionReadInFlight } from '@core/services/autentication/auth/session-read-in-flight';

export type PublicMediaReadType = 'PHOTO' | 'VIDEO';
export type PublicMediaReadMode =
  | 'PROFILE'
  | 'RECENT_BY_OWNERS'
  | 'LATEST'
  | 'TOP';

export interface PublicMediaReadCursor {
  readonly documentPath: string;
  readonly publishedAt?: number;
  readonly score?: number;
  readonly uniqueViewersCount?: number;
  readonly viewsCount?: number;
  readonly orderIndex?: number;
}

export interface PublicMediaReadRequest {
  readonly mediaType: PublicMediaReadType;
  readonly mode: PublicMediaReadMode;
  readonly ownerUids?: readonly string[] | null;
  readonly limit?: number;
  readonly cursor?: PublicMediaReadCursor | null;
}

export interface PublicMediaReadResponse {
  readonly items: readonly Record<string, unknown>[];
  readonly nextCursor: PublicMediaReadCursor | null;
  readonly hasMore: boolean;
  readonly fetchedAt: number;
  readonly scanned: number;
}

@Injectable({ providedIn: 'root' })
export class PublicMediaReadBoundaryService {
  private readonly functions = inject(Functions);
  private readonly session = inject(AuthSessionService);
  private readonly inFlight = new SessionReadInFlight<PublicMediaReadResponse>(this.session);

  private readonly quotaCooldown = new ReadQuotaCooldown();

  private readonly callable = httpsCallable<
    PublicMediaReadRequest,
    PublicMediaReadResponse
  >(this.functions, 'getPublicMediaDiscovery');

  read$(
    request: PublicMediaReadRequest
  ): Observable<PublicMediaReadResponse> {
    return defer(() => {
      const viewerUid = this.session.currentAuthUser?.uid?.trim() ?? '';
      const cooldown = this.quotaCooldown.active(viewerUid);
      if (cooldown) return throwError(() => cooldown.error);

      return this.inFlight.read$(
        JSON.stringify(request),
        () => defer(() => from(this.callable(request))).pipe(
          map((response) => response.data),
          tap({ error: (error: unknown) => this.quotaCooldown.record(viewerUid, error) })
        )
      );
    });
  }
}
