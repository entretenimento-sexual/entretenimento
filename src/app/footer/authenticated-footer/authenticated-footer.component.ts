// src/app/footer/authenticated-footer/authenticated-footer.component.ts
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PLATFORM_INSTITUTIONAL_IDENTITY, PLATFORM_PUBLIC_CONTACTS } from '@core/domain/platform-identity/platform-institutional-identity.generated';

@Component({
  selector: 'app-authenticated-footer',
  templateUrl: './authenticated-footer.component.html',
  styleUrl: './authenticated-footer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class AuthenticatedFooterComponent {
  readonly institution = PLATFORM_INSTITUTIONAL_IDENTITY;
  readonly publicContacts = PLATFORM_PUBLIC_CONTACTS;
  readonly currentYear = new Date().getFullYear();
}
