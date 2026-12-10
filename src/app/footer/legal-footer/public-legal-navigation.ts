import { computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { publicLegalQueryParamsFromReturn, publicLegalReturnDestination } from '../../public-home/public-home-route';

/** Uma leitura reativa do retorno; compartilhada pelos documentos públicos. */
export function injectPublicLegalNavigation() {
  const rawReturn = toSignal(inject(ActivatedRoute).queryParamMap.pipe(
    map(params => params.get('retorno'))
  ), { initialValue: null });
  return {
    queryParams: computed(() => publicLegalQueryParamsFromReturn(rawReturn())),
    returnPath: computed(() => publicLegalReturnDestination(rawReturn())),
  };
}
