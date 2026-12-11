import { PUBLIC_AMBIENT_SCENE } from '@core/domain/platform-identity/public-ambient-scene';
import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { PUBLIC_LOGIN_MODAL_QUERY } from './public-home-route';
import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';

@Component({
  selector: 'app-public-home',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './public-home.component.html',
  styleUrls: ['../../styles/public-auth-presentation.css', './public-home.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicHomeComponent {
  protected readonly ambientScene = PUBLIC_AMBIENT_SCENE;
  protected readonly loginModalQuery = PUBLIC_LOGIN_MODAL_QUERY;
  private readonly publicLoginTrigger = viewChild<ElementRef<HTMLAnchorElement>>('publicLoginTrigger');

  constructor() {
    const router = inject(Router);
    const document = inject(DOCUMENT);
    const restore = router.currentNavigation()?.extras.state?.['restorePublicLoginFocus'];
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
