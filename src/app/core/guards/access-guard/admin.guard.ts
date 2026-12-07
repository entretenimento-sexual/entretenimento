// src/app/core/guards/access-guard/admin.guard.ts
// Guard de acesso: permite rota apenas para usuários com claim de admin.
//
// PONTOS IMPORTANTES:
// 1) NÃO usar getIdTokenResult(true) aqui.
//    - "true" força refresh do token e pode gerar loop (securetoken + onIdTokenChanged).
// 2) take(1) garante que o guard conclui rapidamente (não fica "vivo").
// 3) Falha segura: se der erro, retorna false e redireciona.
import { inject } from '@angular/core';
import { CanActivateChildFn, CanMatchFn, Router } from '@angular/router';
import { Auth, user } from '@angular/fire/auth';
import { Firestore } from '@angular/fire/firestore';
import { doc, getDocFromServer } from 'firebase/firestore';
import { from, of } from 'rxjs';
import { catchError, map, switchMap, take } from 'rxjs/operators';
import { GlobalErrorHandlerService } from '@core/services/error-handler/global-error-handler.service';

// Type do Firebase SDK (tem .claims)
import type { IdTokenResult, User as FirebaseUser } from 'firebase/auth';
import { adminPrivilegeSnapshotAllows } from '../../../admin-dashboard/admin-privilege-watch.service';

function isAdmin$() {
  const auth = inject(Auth);
  const firestore = inject(Firestore);
  const geh = inject(GlobalErrorHandlerService);

  return user(auth).pipe(
    take(1), // ✅ o guard precisa ser "one-shot"
    switchMap((u: FirebaseUser | null) => {
      if (!u) return of<{ token: IdTokenResult | null; actor: FirebaseUser | null }>({ token: null, actor: null });

      // ✅ sem force refresh
      return from(u.getIdTokenResult()).pipe(
        map((token) => ({ token, actor: u })),
        catchError((e) => {
          try { geh.handleError(e); } catch { }
          return of({ token: null, actor: null });
        })
      );
    }),
    switchMap(({ token, actor }) => {
      // As Rules exigem a claim booleana admin. Papel isolado no JWT não basta.
      if (token?.claims['admin'] !== true || !actor || auth.currentUser !== actor) return of(false);

      return from(getDocFromServer(doc(firestore, 'users', actor.uid))).pipe(
        map((snapshot) => auth.currentUser === actor && adminPrivilegeSnapshotAllows(
          snapshot.exists() ? snapshot.data() : null,
          snapshot.metadata.fromCache,
          snapshot.metadata.hasPendingWrites
        ))
      );
    }),
    catchError((e) => {
      // Guard não deve quebrar a navegação; registra e falha seguro
      try { geh.handleError(e); } catch { }
      return of(false);
    })
  );
}

export const adminCanMatch: CanMatchFn = () => {
  const router = inject(Router);

  return isAdmin$().pipe(
    map((ok) =>
      ok ? true : router.createUrlTree(['/dashboard'])
    )
  );
};

export const adminCanActivateChild: CanActivateChildFn = () => {
  const router = inject(Router);

  return isAdmin$().pipe(
    map((ok) =>
      ok ? true : router.createUrlTree(['/dashboard'])
    )
  );
};
