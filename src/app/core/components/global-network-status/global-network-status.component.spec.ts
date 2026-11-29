import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalActivityService } from '../../services/network/global-activity.service';
import { NetworkStatusService } from '../../services/network/network-status.service';
import { GlobalNetworkStatusComponent } from './global-network-status.component';

describe('GlobalNetworkStatusComponent', () => {
  let offline$: BehaviorSubject<boolean>;
  let isSlow$: BehaviorSubject<boolean>;

  beforeEach(async () => {
    vi.useFakeTimers();
    offline$ = new BehaviorSubject(false);
    isSlow$ = new BehaviorSubject(false);

    await TestBed.configureTestingModule({
      imports: [GlobalNetworkStatusComponent],
      providers: [
        { provide: NetworkStatusService, useValue: { isOffline$: offline$ } },
        { provide: GlobalActivityService, useValue: { isSlow$ } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('não anuncia reconexão ao iniciar online ou ao montar novamente online', () => {
    const first = TestBed.createComponent(GlobalNetworkStatusComponent);
    first.detectChanges();
    expect(first.nativeElement.querySelector('.network-notice')).toBeNull();

    offline$.next(true);
    offline$.next(false);
    first.detectChanges();
    expect(first.nativeElement.querySelector('.network-notice--online')).not.toBeNull();
    first.destroy();

    const second = TestBed.createComponent(GlobalNetworkStatusComponent);
    second.detectChanges();
    expect(second.nativeElement.querySelector('.network-notice')).toBeNull();
  });

  it('mantém transições atômicas e reinicia o prazo somente na nova reconexão', async () => {
    const fixture = TestBed.createComponent(GlobalNetworkStatusComponent);
    const states: string[] = [];
    const subscription = fixture.componentInstance.vm$.subscribe(vm => {
      states.push(vm.offline ? 'offline' : vm.reconnected ? 'reconnected' : 'online');
      expect(vm.offline && vm.reconnected).toBe(false);
    });

    try {
      offline$.next(true);
      offline$.next(false);
      await vi.advanceTimersByTimeAsync(3000);
      offline$.next(true);
      await vi.advanceTimersByTimeAsync(2000);
      expect(states).toEqual(['online', 'offline', 'reconnected', 'offline']);

      offline$.next(false);
      await vi.advanceTimersByTimeAsync(3999);
      expect(states.at(-1)).toBe('reconnected');
      await vi.advanceTimersByTimeAsync(1);
      expect(states).toEqual([
        'online', 'offline', 'reconnected', 'offline', 'reconnected', 'online',
      ]);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('exibe o estado inicial offline e mantém uma única região viva persistente', () => {
    offline$.next(true);
    const fixture = TestBed.createComponent(GlobalNetworkStatusComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const status = root.querySelector('[role="status"]');

    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toContain('Sem conexão detectada');
    expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);

    offline$.next(false);
    fixture.detectChanges();
    expect(root.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toContain('Conexão detectada novamente');
  });

  it('mantém o indicador de atividade independente do estado da rede', () => {
    const fixture = TestBed.createComponent(GlobalNetworkStatusComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    isSlow$.next(true);
    offline$.next(true);
    fixture.detectChanges();
    expect(root.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(root.querySelector('.network-notice--offline')).not.toBeNull();

    isSlow$.next(false);
    fixture.detectChanges();
    expect(root.querySelector('[role="progressbar"]')).toBeNull();
    expect(root.querySelector('.network-notice--offline')).not.toBeNull();
  });
});
