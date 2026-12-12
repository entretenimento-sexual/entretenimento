import { PUBLIC_AMBIENT_SCENE } from '@core/domain/platform-identity/public-ambient-scene';
import { ChangeDetectionStrategy, Component, ElementRef, TemplateRef, afterNextRender, inject, input, viewChild } from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { PUBLIC_LOGIN_MODAL_QUERY, PUBLIC_REGISTER_PRESENTATION_QUERY } from './public-home-route';
import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';

@Component({
  selector: 'app-public-home',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet],
  templateUrl: './public-home.component.html',
  styleUrls: ['../../styles/public-auth-presentation.css', './public-home.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicHomeComponent {
  protected readonly ambientScene = PUBLIC_AMBIENT_SCENE;
  protected readonly loginModalQuery = PUBLIC_LOGIN_MODAL_QUERY;
  protected readonly registerPresentationQuery = PUBLIC_REGISTER_PRESENTATION_QUERY;
  readonly registrationContent = input<TemplateRef<unknown> | null>(null);
  private readonly publicRegisterTrigger = viewChild<ElementRef<HTMLAnchorElement>>('publicRegisterTrigger');
  private readonly publicLoginTrigger = viewChild<ElementRef<HTMLAnchorElement>>('publicLoginTrigger');

  constructor() {
    const router = inject(Router);
    const document = inject(DOCUMENT);
    const navigationState = router.currentNavigation()?.extras.state;
    if (navigationState?.['restorePublicRegistrationFocus'] === true) {
      afterNextRender(() => this.publicRegisterTrigger()?.nativeElement.focus());
      return;
    }
    const restore = navigationState?.['restorePublicLoginFocus'];
    if (restore !== 'hero' && restore !== 'header' && restore !== 'mobile-header') return;
    afterNextRender(() => {
      const headerSelector = restore === 'header' ? 'app-navbar .navbar-menu a[data-public-login]' :
        restore === 'mobile-header' ? 'app-navbar .account-mobile-toggle' : null;
      const header = headerSelector ? document.querySelector<HTMLElement>(headerSelector) : null;
      const target = header?.getClientRects().length ? header : this.publicLoginTrigger()?.nativeElement;
      target?.focus();
    });
  }
  protected readonly institution = PLATFORM_INSTITUTIONAL_IDENTITY;
  protected readonly features = [
    { icon: 'connections', title: 'Afinidades e conexões', description: 'Descubra pessoas com interesses e fantasias em comum, sem limitar a conexão a um único tipo de relacionamento.' },
    { icon: 'communities', title: 'Comunidades de interesse', description: 'Explore temas que despertam sua curiosidade e troque experiências com pessoas que compartilham seus interesses.' },
    { icon: 'chat', title: 'Conversas privadas', description: 'Conheça melhor suas conexões, converse com respeito e construa confiança no seu próprio ritmo.' },
    { icon: 'media', title: 'Expressão pessoal', description: 'Compartilhe fotos e experiências conforme suas escolhas e descubra conteúdos relacionados aos seus interesses.' },
  ] as const;
}
