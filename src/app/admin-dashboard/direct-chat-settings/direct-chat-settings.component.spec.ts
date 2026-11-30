import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';
import { NotificationSessionLifecycleService } from '@core/services/error-handler/notification-session-lifecycle.service';
import { DirectChatInitiationPolicyService } from '../../messaging/direct-chat/services/direct-chat-initiation-policy.service';
import type { AdminDirectChatInitiationSettings } from '../../messaging/direct-chat/models/direct-chat-initiation-policy.model';
import { AdminPrivilegeWatchService } from '../admin-privilege-watch.service';
import { DirectChatSettingsComponent } from './direct-chat-settings.component';

const initial: AdminDirectChatInitiationSettings = {
  status: 'configured', revision: 1, configuredMode: 'accepted-friendship', effectiveMode: 'accepted-friendship',
};
const paused: AdminDirectChatInitiationSettings = {
  status: 'configured', revision: 2, configuredMode: 'paused', effectiveMode: 'paused',
};

describe('DirectChatSettingsComponent', () => {
  let fixture: ComponentFixture<DirectChatSettingsComponent>;
  let user$: BehaviorSubject<{ uid: string } | null>;
  let privilege$: BehaviorSubject<boolean>;
  let pending$: Subject<AdminDirectChatInitiationSettings>;
  let policy: { getAdminSettings$: ReturnType<typeof vi.fn>; updateAdminSettings$: ReturnType<typeof vi.fn> };
  let report: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    user$ = new BehaviorSubject<{ uid: string } | null>({ uid: 'admin' });
    privilege$ = new BehaviorSubject(true);
    pending$ = new Subject();
    policy = {
      getAdminSettings$: vi.fn(() => of(initial)),
      updateAdminSettings$: vi.fn(() => pending$),
    };
    report = vi.fn();
    const origin = {};
    await TestBed.configureTestingModule({
      imports: [DirectChatSettingsComponent],
      providers: [
        { provide: DirectChatInitiationPolicyService, useValue: policy },
        { provide: AdminPrivilegeWatchService, useValue: { watch: () => privilege$ } },
        { provide: NotificationSessionLifecycleService, useValue: {
          observeOperationalUser$: () => user$,
          captureSessionOrigin: () => user$.value ? origin : null,
          isCurrentOrigin: () => !!user$.value,
        } },
        { provide: ApplicationErrorService, useValue: { report } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DirectChatSettingsComponent);
    fixture.detectChanges();
  });

  function prepare() {
    fixture.componentInstance.form.setValue({ mode: 'paused', reason: 'Pausa operacional' });
  }

  it('requires justification, serializes commands and records the expected revision', () => {
    const component = fixture.componentInstance;
    component.save(1);
    expect(policy.updateAdminSettings$).not.toHaveBeenCalled();
    prepare();
    component.save(1);
    component.save(1);
    expect(policy.updateAdminSettings$).toHaveBeenCalledTimes(1);
    expect(policy.updateAdminSettings$).toHaveBeenCalledWith({
      expectedRevision: 1, mode: 'paused', reason: 'Pausa operacional',
    });
    pending$.next(paused);
    pending$.complete();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Revisão 2');
    expect(fixture.nativeElement.textContent).toContain('Alteração registrada');
  });

  it('revokes an in-flight response immediately and clears the form before same-UID restoration', () => {
    prepare();
    fixture.componentInstance.save(1);
    privilege$.next(false);
    fixture.detectChanges();
    expect(pending$.observers).toHaveLength(0);
    expect(fixture.nativeElement.textContent).toContain('Sessão administrativa indisponível');
    expect(fixture.componentInstance.form.controls.reason.value).toBe('');
    privilege$.next(true);
    pending$.next(paused);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Revisão 1');
    expect(fixture.nativeElement.textContent).not.toContain('Alteração registrada');
    user$.next(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sessão administrativa indisponível');
  });

  it('requires a fresh read after revision conflict instead of retrying a stale write', () => {
    policy.updateAdminSettings$.mockReturnValueOnce(throwError(() => ({ code: 'functions/aborted' })));
    prepare();
    fixture.componentInstance.save(1);
    fixture.detectChanges();
    expect(report).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Não foi possível confirmar');
    expect(policy.updateAdminSettings$).toHaveBeenCalledTimes(1);
    policy.getAdminSettings$.mockReturnValueOnce(of(paused));
    fixture.componentInstance.refresh();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Revisão 2');
    expect(policy.updateAdminSettings$).toHaveBeenCalledTimes(1);
  });
});
