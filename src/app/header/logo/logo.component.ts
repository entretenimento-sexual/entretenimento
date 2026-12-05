//src\app\header\logo\logo.component.ts
import { Component } from '@angular/core';
import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';

@Component({
    selector: 'app-logo',
    templateUrl: './logo.component.html',
    styleUrls: ['./logo.component.css'],
    standalone: false
})
export class LogoComponent {
  readonly institution = PLATFORM_INSTITUTIONAL_IDENTITY;
}
