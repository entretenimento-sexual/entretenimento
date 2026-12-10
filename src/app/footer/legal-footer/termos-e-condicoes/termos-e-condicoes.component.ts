// src/app/footer/legal-footer/termos-e-condicoes/termos-e-condicoes.component.ts
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { PUBLIC_HOME_PATH, publicLegalReturnPath } from '../../../public-home/public-home-route';

import {
  PLATFORM_LEGAL_MANIFEST,
} from '../../../core/services/compliance/platform-legal.constants';

@Component({
  selector: 'app-termos-e-condicoes',
  imports: [],
  templateUrl: './termos-e-condicoes.component.html',
  styleUrls: ['./termos-e-condicoes.component.css'],
})
export class TermosECondicoesComponent {
  readonly legalManifest = PLATFORM_LEGAL_MANIFEST;

  private readonly router = inject(Router);
  readonly fromRegistration = toSignal(inject(ActivatedRoute).queryParamMap.pipe(
    map(params => params.get('origem') === 'cadastro')
  ), { initialValue: false });

  private readonly publicReturnPath = toSignal(inject(ActivatedRoute).queryParamMap.pipe(
    map(params => {
      const raw = params.get('retorno');
      const path = publicLegalReturnPath(raw);
      return path === raw ? path : null;
    })
  ), { initialValue: null });

  closeDialog(): void {
    const destination = this.fromRegistration() ? '/register/welcome' : this.publicReturnPath() ?? '/' + PUBLIC_HOME_PATH;
    this.router.navigateByUrl(destination).catch(() => undefined);
  }
}
