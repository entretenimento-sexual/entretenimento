import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CopyrightFooterComponent } from './copyright-footer.component';

describe('CopyrightFooterComponent', () => {
  let component: CopyrightFooterComponent;
  let fixture: ComponentFixture<CopyrightFooterComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [CopyrightFooterComponent]
    });
    fixture = TestBed.createComponent(CopyrightFooterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('renders the canonical institutional name and current year', () => {
    const copyright: HTMLElement = fixture.nativeElement.querySelector('small');
    expect(copyright.textContent).toContain(PLATFORM_INSTITUTIONAL_IDENTITY.displayName);
    expect(copyright.textContent).toContain(String(component.currentYear));
  });
});
