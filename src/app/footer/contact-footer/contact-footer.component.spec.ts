import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ContactFooterComponent } from './contact-footer.component';

describe('ContactFooterComponent', () => {
  let component: ContactFooterComponent;
  let fixture: ComponentFixture<ContactFooterComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [ContactFooterComponent]
    });
    fixture = TestBed.createComponent(ContactFooterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('does not publish an unconfigured contact', () => {
    expect(component.publicContacts).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('a')).toBeNull();
    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
  });
});
