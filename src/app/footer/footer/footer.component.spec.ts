// src/app/footer/footer/footer.component.spec.ts
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AppRoutingModule } from '../../app-routing.module';
import { FooterModule } from '../footer.module';
import { FooterComponent } from './footer.component';
import { isPublicLegalDocument } from '../../core/services/autentication/auth/auth.types';

describe('FooterComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FooterModule],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renderiza uma composição institucional idêntica e sem links de autenticação', () => {
    const fixture = TestBed.createComponent(FooterComponent);
    const page = fixture.nativeElement as HTMLElement;
    for (const path of ['/inicio', '/login', '/register', '/register/enviar-link', '/register/continuar-por-email?oobCode=private', '/politica-de-cookies']) {
      fixture.componentRef.setInput('currentUrl', path);
      fixture.detectChanges();
      expect(page.querySelectorAll('footer.public-footer')).toHaveLength(1);
      expect(page.querySelector('app-contact-footer')).not.toBeNull();
      expect(page.querySelector('app-copyright-footer')).not.toBeNull();
      expect(page.querySelector('app-navigation-footer, .public-footer--compact')).toBeNull();
      const links = Array.from(page.querySelectorAll<HTMLAnchorElement>('nav.legal-top a'));
      expect(links.map(link => link.getAttribute('href')?.split('?')[0])).toEqual([
        '/politica-de-privacidade', '/termos-e-condicoes', '/politica-de-cookies', '/solicitar-retirada-de-conteudo',
      ]);
      expect(page.querySelector('a[href="/login"], a[href="/register"], a[href="/inicio"]')).toBeNull();
      expect(page.textContent).toContain('Todos os direitos reservados.');
      expect(links.every(link => !link.href.includes('private'))).toBe(true);
    }
  });
});

describe('Public footer routes', () => {
  it('preserva a orientação de retirada fora dos redirecionamentos de conta', () => {
    expect(isPublicLegalDocument('/solicitar-retirada-de-conteudo')).toBe(true);
    expect(isPublicLegalDocument('/solicitar-retirada-de-conteudo?ref=fixture#orientacao')).toBe(true);
    expect(isPublicLegalDocument('/solicitar-retirada-de-conteudo/privado')).toBe(false);
    expect(isPublicLegalDocument('/media')).toBe(false);
  });
  it('matches all published legal documents before the login fallback', () => {
    TestBed.configureTestingModule({ imports: [AppRoutingModule, FooterModule] });
    const routes = TestBed.inject(Router).config;
    const fallback = routes.findIndex(route => route.path === '**');

    expect(fallback).toBeGreaterThan(0);
    for (const path of ['politica-de-privacidade', 'termos-e-condicoes', 'politica-de-cookies', 'solicitar-retirada-de-conteudo']) {
      const index = routes.findIndex(route => route.path === path);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(fallback);
      expect(routes[index].canActivate ?? []).toHaveLength(0);
      expect(routes[index].canMatch ?? []).toHaveLength(0);
    }
  });
});
