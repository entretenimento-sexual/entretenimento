//src\app\footer\navigation-footer\navigation-footer.component.ts
import { Component, computed, input } from '@angular/core';
import { publicSignupLink } from '../../public-home/public-home-route';

@Component({
    selector: 'app-navigation-footer',
    templateUrl: './navigation-footer.component.html',
    styleUrl: '../footer-shared.css',
    standalone: false
})
export class NavigationFooterComponent {
  readonly currentUrl = input('/');
  protected readonly signupLink = computed(() => publicSignupLink(this.currentUrl()));
}

