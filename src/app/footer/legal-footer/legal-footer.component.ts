// src\app\footer\legal-footer\legal-footer.component.ts
import { Component, computed, input } from '@angular/core';
import { publicLegalQueryParams } from '../../public-home/public-home-route';

@Component({
  selector: 'app-legal-footer',
  templateUrl: './legal-footer.component.html',
  styleUrls: ['./legal-footer.component.css', '../footer-shared.css'],
  standalone: false,
})
export class LegalFooterComponent {
  readonly currentUrl = input('/');
  protected readonly legalQueryParams = computed(() => publicLegalQueryParams(this.currentUrl()));
}
