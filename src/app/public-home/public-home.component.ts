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
    { icon: 'connections', title: 'Conexões e encontros', description: 'Conheça pessoas com desejos, interesses e fantasias compatíveis com os seus.' },
    { icon: 'communities', title: 'Comunidades', description: 'Descubra espaços de conversa sobre interesses e preferências em comum.' },
    { icon: 'chat', title: 'Conversas privadas', description: 'Converse, estabeleça confiança e descubra afinidades no seu ritmo.' },
    { icon: 'media', title: 'Expresse-se', description: 'Compartilhe suas experiências e descubra conteúdos de acordo com seus interesses.' },
  ] as const;
}
