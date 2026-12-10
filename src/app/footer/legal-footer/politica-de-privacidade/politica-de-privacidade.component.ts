import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectPublicLegalNavigation } from '../public-legal-navigation';

import {
  PLATFORM_LEGAL_MANIFEST,
} from '../../../core/services/compliance/platform-legal.constants';

@Component({
  selector: 'app-politica-de-privacidade',
  imports: [RouterLink],
  templateUrl: './politica-de-privacidade.component.html',
  styleUrl: './politica-de-privacidade.component.css',
})
export class PoliticaDePrivacidadeComponent {
  readonly legalManifest = PLATFORM_LEGAL_MANIFEST;
  private readonly navigation = injectPublicLegalNavigation();
  protected readonly legalQueryParams = this.navigation.queryParams;
  protected readonly publicReturnPath = this.navigation.returnPath;
}
