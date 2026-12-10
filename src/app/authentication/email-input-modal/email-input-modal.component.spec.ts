// src/app/authentication/email-input-modal/email-input-modal.component.spec.ts
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';

import { EmailInputModalComponent } from './email-input-modal.component';
import {
  EmailInputModalService,
  PasswordRecoveryModalState,
} from '../../core/services/autentication/email-input-modal.service';

describe('EmailInputModalComponent', () => {
  let component: EmailInputModalComponent;
  let fixture: ComponentFixture<EmailInputModalComponent>;

  const state$ = new BehaviorSubject<PasswordRecoveryModalState>({
    isOpen: false,
    email: '',
    isSending: false,
    requestCompleted: false,
    submittedEmail: null,
    isLocalDev: true,
    cooldownUntilMs: 0,
    feedback: null,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EmailInputModalComponent],
      providers: [
        {
          provide: EmailInputModalService,
          useValue: {
            state$: state$.asObservable(),
            updateEmail: vi.fn(),
            sendPasswordRecoveryEmail: vi.fn(),
            closeModal: vi.fn(),
          },
        },
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(EmailInputModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('traps focus only while recovery is mounted', () => {
    expect(fixture.debugElement.query(By.directive(CdkTrapFocus))).toBeNull();
    try {
      state$.next({ ...state$.value, isOpen: true });
      fixture.detectChanges();
      const trap = fixture.debugElement.query(By.directive(CdkTrapFocus));
      expect(trap.injector.get(CdkTrapFocus).enabled).toBe(true);
      expect(trap.nativeElement.getAttribute('aria-labelledby')).toBe('password-recovery-title');
    } finally {
      state$.next({ ...state$.value, isOpen: false });
      fixture.detectChanges();
    }
    expect(fixture.debugElement.query(By.directive(CdkTrapFocus))).toBeNull();
  });

  it('consumes Escape without closing the parent dialog, including while sending', () => {
    const service = TestBed.inject(EmailInputModalService);
    const close = vi.mocked(service.closeModal);
    close.mockClear();
    for (const isSending of [true, false]) {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
      const stop = vi.spyOn(event, 'stopPropagation');
      component.handleOverlayKeydown(event, isSending);
      expect(event.defaultPrevented).toBe(true);
      expect(stop).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledTimes(isSending ? 0 : 1);
    }
  });
});
