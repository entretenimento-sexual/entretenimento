import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideRouter, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { NavigationFooterComponent } from './navigation-footer.component';

describe('NavigationFooterComponent', () => {
  let component: NavigationFooterComponent;
  let fixture: ComponentFixture<NavigationFooterComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [NavigationFooterComponent],
      imports: [CommonModule, RouterLink],
      providers: [provideRouter([])]
    });
    fixture = TestBed.createComponent(NavigationFooterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('leva à apresentação a partir do login e inicia cadastro a partir da apresentação', () => {
    for (const [currentUrl, expected] of [['/login', '/inicio'], ['/inicio', '/register'], ['/politica-de-privacidade', '/inicio']]) {
      fixture.componentRef.setInput('currentUrl', currentUrl);
      fixture.detectChanges();
      const links = Array.from(fixture.nativeElement.querySelectorAll('a')) as HTMLAnchorElement[];
      expect(links.find(link => link.textContent?.trim() === 'Criar conta')?.getAttribute('href')).toBe(expected);
      expect(links.find(link => link.textContent?.trim() === 'Entrar')?.getAttribute('href')).toBe('/login');
    }
  });
});
