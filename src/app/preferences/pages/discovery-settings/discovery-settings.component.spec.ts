import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { ErrorNotificationService } from '@core/services/error-handler/error-notification.service';
import { DiscoverySessionVisitHistoryService } from 'src/app/core/services/discovery/discovery-session-visit-history.service';
import { DiscoverySettingsFacade } from '../../application/discovery-settings.facade';
import { PreferencesUiService } from '../../state/preferences-ui.service';
import { DiscoverySettingsComponent } from './discovery-settings.component';

it('permite ativar, redefinir e desativar recomendações na tela de privacidade', () => {
  const snapshot$ = new BehaviorSubject<{ viewerUid: string; rankingSince: number | null }>({
    viewerUid: 'viewer', rankingSince: null,
  });
  const visits = {
    snapshot$,
    setVisitRanking: vi.fn((viewerUid: string, enabled: boolean) => {
      snapshot$.next({ viewerUid, rankingSince: enabled ? 100 : null });
      return true;
    }),
    resetVisitRanking: vi.fn(() => true),
  };
  TestBed.configureTestingModule({
    imports: [DiscoverySettingsComponent],
    providers: [
      { provide: DiscoverySettingsFacade, useValue: { currentDiscoverySettingsVm$: of({ uid: 'viewer' }) } },
      { provide: DiscoverySessionVisitHistoryService, useValue: visits },
      { provide: PreferencesUiService, useValue: { setActiveView: vi.fn() } },
      { provide: ErrorNotificationService, useValue: {} },
    ],
  }).overrideComponent(DiscoverySettingsComponent, {
    set: { imports: [CommonModule], schemas: [NO_ERRORS_SCHEMA] },
  });
  const fixture = TestBed.createComponent(DiscoverySettingsComponent);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const toggle = root.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const reset = root.querySelector<HTMLButtonElement>('button')!;
  expect(toggle.labels?.length).toBe(1);
  expect(toggle.checked).toBe(false);
  expect(reset.disabled).toBe(true);
  toggle.click();
  fixture.detectChanges();
  expect(visits.setVisitRanking).toHaveBeenCalledWith('viewer', true);
  expect(reset.disabled).toBe(false);
  reset.click();
  fixture.detectChanges();
  expect(visits.resetVisitRanking).toHaveBeenCalledWith('viewer');
  expect(root.querySelector('[role=status]')?.textContent).toContain('redefinidas');
  toggle.click();
  fixture.detectChanges();
  expect(visits.setVisitRanking).toHaveBeenLastCalledWith('viewer', false);
  expect(reset.disabled).toBe(true);
  snapshot$.next({ viewerUid: 'other', rankingSince: null });
  fixture.detectChanges();
  expect(root.contains(toggle)).toBe(false);
});
