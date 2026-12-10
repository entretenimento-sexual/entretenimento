import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectPublicLegalNavigation } from '../legal-footer/public-legal-navigation';
import {
  PLATFORM_COMMUNICATION_STATUS,
  PLATFORM_PUBLIC_CONTACTS,
  type InstitutionalPublicContact,
} from '@core/domain/platform-identity/platform-institutional-identity.generated';

export function resolveRemovalContact(
  status: string,
  contacts: readonly InstitutionalPublicContact[]
): InstitutionalPublicContact | null {
  // O gerador canônico ainda bloqueia a ativação. Não criar endereço alternativo.
  if (status !== 'APPROVED') return null;
  return contacts.find(contact =>
    contact.role === 'reports' && /^mailto:[^\s?&#@]+@[^\s?&#@]+$/.test(contact.href)
  ) ?? null;
}

@Component({
  selector: 'app-content-removal-request',
  imports: [RouterLink],
  templateUrl: './content-removal-request.component.html',
  styleUrl: './content-removal-request.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContentRemovalRequestComponent {
  private readonly navigation = injectPublicLegalNavigation();
  protected readonly legalQueryParams = this.navigation.queryParams;
  protected readonly publicReturnPath = this.navigation.returnPath;
  readonly reportsContact = resolveRemovalContact(
    PLATFORM_COMMUNICATION_STATUS, PLATFORM_PUBLIC_CONTACTS
  );
}
