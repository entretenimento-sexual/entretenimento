import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideRouter, RouterLink } from '@angular/router';
import { LegalFooterComponent } from './legal-footer.component';

describe('LegalFooterComponent', () => {
  let component: LegalFooterComponent;
  let fixture: ComponentFixture<LegalFooterComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [LegalFooterComponent],
      imports: [RouterLink],
      providers: [provideRouter([])]
    });
    fixture = TestBed.createComponent(LegalFooterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('preserva somente o caminho público ao abrir termos e mantém os demais documentos', () => {
    fixture.componentRef.setInput('currentUrl', '/register?private=secret');
    fixture.detectChanges();
    const links = Array.from(fixture.nativeElement.querySelectorAll('a')) as HTMLAnchorElement[];
    const href = links.find(link => link.textContent?.trim() === 'Termos e Condições')?.getAttribute('href');
    expect(href).toBe('/termos-e-condicoes?retorno=%2Fregister');
    expect(links.map(link => link.getAttribute('href'))).toContain('/politica-de-privacidade');
    expect(links.map(link => link.getAttribute('href'))).toContain('/politica-de-cookies');
    expect(links.map(link => link.getAttribute('href'))).toContain('/solicitar-retirada-de-conteudo');
  });
});
