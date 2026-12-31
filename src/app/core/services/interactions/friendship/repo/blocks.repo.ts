// src/app/core/services/interactions/friendship/repo/blocks.repo.ts
// -----------------------------------------------------------------------------
// BLOCKS REPOSITORY — READ ONLY
// -----------------------------------------------------------------------------
// O cliente pode consultar seus próprios bloqueios conforme Firestore Rules.
// Escritas de block/unblock e eventos são exclusivamente Cloud Functions.
// -----------------------------------------------------------------------------

import { EnvironmentInjector, Injectable } from '@angular/core';
import {
  collection,
  doc,
  docData,
  Firestore,
  getDocs,
  collectionSnapshots,
  query,
  where,
} from '@angular/fire/firestore';
import { defer, map, Observable, throwError } from 'rxjs';

import {
  BlockedUserActive,
  BlockEvent,
} from '../../../../interfaces/friendship/blocked-user.interface';
import { FirestoreRepoBase } from './base.repo';

@Injectable({ providedIn: 'root' })
export class BlocksRepo extends FirestoreRepoBase {
  constructor(db: Firestore, env: EnvironmentInjector) {
    super(db, env);
  }

  private eventsCol(ownerUid: string, targetUid: string) {
    return collection(
      this.db,
      `users/${ownerUid}/blocks/${targetUid}/events`
    );
  }

  /**
   * Realtime of the owner's own block edge only. Incoming blocks are private.
   * Missing edge means not blocked; read failures must propagate to the UI.
   */
  watchBlocked(ownerUid: string, targetUid: string): Observable<boolean> {
    const owner = String(ownerUid ?? '').trim();
    const target = String(targetUid ?? '').trim();
    if (!owner || !target || owner === target || owner.includes('/') || target.includes('/')) {
      return throwError(() => new Error('Par inválido para leitura de bloqueio.'));
    }

    // FirestoreRepoBase.inCtx$ may infer Observable<Observable<T>> for a
    // listener. Use inCtxSync only to construct it inside Angular injection
    // context, then subscribe to the real docData stream with defer.
    return defer(() =>
      this.inCtxSync(() =>
        docData(doc(this.db, 'users', owner, 'blocks', target))
      )
    ).pipe(
      map((snapshot) => snapshot?.['isBlocked'] === true)
    );
  }

  /**
   * One realtime query for the viewer's own active block edges.
   * Instantiated at Discovery route scope, never per profile/card.
   * Incoming block edges remain private.
   */
  watchBlockedUids(ownerUid: string): Observable<readonly string[]> {
    const owner = String(ownerUid ?? '').trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(owner)) {
      return throwError(() => new Error('Proprietário inválido para observação de bloqueios.'));
    }

    return defer(() => this.inCtxSync(() =>
      collectionSnapshots(query(
        collection(this.db, 'users', owner, 'blocks'),
        where('isBlocked', '==', true)
      ))
    )).pipe(
      map((snapshots) => snapshots
        .map((snapshot) => String(snapshot.id ?? '').trim())
        .filter(Boolean)
        .sort())
    );
  }

  // The owner's opaque revision changes on either side of a block.
  // Never read another account's edges or the private chat subcollection.
  watchVisibilityRevision(ownerUid: string): Observable<number> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(ownerUid)) {
      return throwError(() => new Error('Proprietário inválido para revalidação.'));
    }
    return defer(() => this.inCtxSync(() =>
      docData(doc(this.db, 'direct_chat_discovery', ownerUid))
    )).pipe(map(value => {
      const revision = value?.['revision'];
      return typeof revision === 'number' && Number.isSafeInteger(revision) ? revision : 0;
    }));
  }

  listBlocked(uid: string) {
    return this.inCtx$(() =>
      getDocs(
        query(
          collection(this.db, `users/${uid}/blocks`),
          where('isBlocked', '==', true)
        )
      )
    ).pipe(
      map((snap) =>
        snap.docs.map((documentSnapshot) => {
          const { uid: _ignored, ...rest } =
            documentSnapshot.data() as BlockedUserActive;

          return {
            uid: documentSnapshot.id,
            ...rest,
          } satisfies BlockedUserActive;
        })
      )
    );
  }

  listBlockEvents(ownerUid: string, targetUid: string) {
    return this.inCtx$(() =>
      getDocs(this.eventsCol(ownerUid, targetUid))
    ).pipe(
      map((snap) =>
        snap.docs.map((documentSnapshot) =>
          documentSnapshot.data() as BlockEvent
        )
      )
    );
  }
}
