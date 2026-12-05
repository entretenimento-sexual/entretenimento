//src\app\footer\copyright-footer\copyright-footer.component.ts
import { Component } from '@angular/core';
import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';

@Component({
    selector: 'app-copyright-footer',
    templateUrl: './copyright-footer.component.html',
    styleUrls: ['./copyright-footer.component.css', '../footer-shared.css'],
    standalone: false
})
export class CopyrightFooterComponent {
  readonly institution = PLATFORM_INSTITUTIONAL_IDENTITY;
  readonly currentYear = new Date().getFullYear();
}
