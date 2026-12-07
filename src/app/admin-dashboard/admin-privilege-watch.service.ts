import { Injectable } from '@angular/core';
import { Firestore } from '@angular/fire/firestore';
import { doc, onSnapshot } from 'firebase/firestore';
import { Observable } from 'rxjs';

/** Encapsula o listener remoto para permitir testes determinísticos de sessão. */
export function adminPrivilegeSnapshotAllows(
  value: Record<string, unknown> | null,
  fromCache: boolean,
  hasPendingWrites = false
): boolean {
  return !fromCache && !hasPendingWrites && !!value
    && (value['accountStatus'] == null || value['accountStatus'] === 'active')
    && value['suspended'] !== true
    && value['accountLocked'] !== true
    && value['interactionBlocked'] !== true
    && value['loginAllowed'] !== false
    && value['deletionRequestedAt'] == null
    && value['ageReverificationRestrictedAt'] == null
    && (value['role'] === 'admin'
      || value['admin'] === true
      || value['superadmin'] === true
      || hasAdminRole(value['roles'])
      || hasAdminRole(value['staffRoles']));
}

function hasAdminRole(value: unknown): boolean {
  return Array.isArray(value) && value.some((role) => role === 'admin' || role === 'superadmin');
}

@Injectable({ providedIn: 'root' })
export class AdminPrivilegeWatchService {
  constructor(private readonly firestore: Firestore) {}

  watch(uid: string): Observable<boolean> {
    return new Observable<boolean>((subscriber) =>
      onSnapshot(
        doc(this.firestore, 'users', uid),
        { includeMetadataChanges: true },
        (snapshot) => {
          const value = snapshot.exists() ? snapshot.data() : null;
          subscriber.next(adminPrivilegeSnapshotAllows(
            value, snapshot.metadata.fromCache, snapshot.metadata.hasPendingWrites
          ));
        },
        (error) => subscriber.error(error)
      )
    );
  }
}
