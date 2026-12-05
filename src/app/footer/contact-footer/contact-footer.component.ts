import { PLATFORM_PUBLIC_CONTACTS } from '@core/domain/platform-identity/platform-institutional-identity.generated';
//src\app\footer\contact-footer\contact-footer.component.ts
import { Component } from '@angular/core';

@Component({
    selector: 'app-contact-footer',
    templateUrl: './contact-footer.component.html',
    styleUrl: '../footer-shared.css',
    standalone: false
})
export class ContactFooterComponent {
  readonly publicContacts = PLATFORM_PUBLIC_CONTACTS;
}
