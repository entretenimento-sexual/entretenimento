import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { PageHeaderComponent } from './page-header.component';

describe('PageHeaderComponent', () => {
  let fixture: ComponentFixture<PageHeaderComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PageHeaderComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(PageHeaderComponent);
    fixture.componentRef.setInput('title', 'Meus vídeos');
  });

  it('keeps a single heading and no return control by default', () => {
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(host.querySelector('h1')?.textContent).toContain('Meus vídeos');
    expect(host.querySelector('.app-page-back')).toBeNull();
    expect(host.querySelector('.app-page-header--with-back')).toBeNull();
  });

  it('renders an accessible return link before the heading with a fixed destination', () => {
    fixture.componentRef.setInput('backRoute', '/perfil');
    fixture.componentRef.setInput('backLabel', 'Voltar ao perfil');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const row = host.querySelector('.app-page-heading__with-back')!;
    const link = row.querySelector('a')!;
    expect(row.firstElementChild).toBe(link);
    expect(link.getAttribute('href')).toBe('/perfil');
    expect(link.getAttribute('aria-label')).toBe('Voltar ao perfil');
    expect(link.getAttribute('title')).toBe('Voltar ao perfil');
    expect(link.querySelector('i')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelectorAll('h1')).toHaveLength(1);

    fixture.componentRef.setInput('backRoute', null);
    fixture.detectChanges();
    expect(host.querySelector('.app-page-back')).toBeNull();
    expect(host.querySelectorAll('h1')).toHaveLength(1);
  });
});
