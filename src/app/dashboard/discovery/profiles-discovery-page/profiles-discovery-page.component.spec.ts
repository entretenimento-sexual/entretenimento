// src/app/dashboard/discovery/profiles-discovery-page/profiles-discovery-page.component.spec.ts
import {
  Component,
  DestroyRef,
  EventEmitter,
  inject,
  Input,
  Output,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Location, PlatformLocation } from '@angular/common';
import { MockPlatformLocation } from '@angular/common/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject, filter, firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GeoPermissionState } from 'src/app/core/interfaces/geolocation.interface';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { GeolocationTrackingService } from 'src/app/core/services/geolocation/geolocation-tracking.service';
import { DiscoveryPublicProfilesFacade } from '../application/discovery-public-profiles.facade';
import { ProfilesDiscoveryPageComponent } from './profiles-discovery-page.component';

import { OnlineUsersFullComponent } from '../../online/online-users-full/online-users-full.component';
import { PublicProfilesListComponent } from '../public-profiles-list/public-profiles-list.component';
import { UserIntentStatusComposerComponent } from '../../user-intent-status/user-intent-status-composer/user-intent-status-composer.component';
import { UserIntentStatusRadarComponent } from '../../user-intent-status/user-intent-status-radar/user-intent-status-radar.component';

@Component({
  selector: 'app-online-users-full',
  standalone: true,
  template: '<div data-testid="mock-online-users-full"></div>',
})
class MockOnlineUsersFullComponent {
  @Input() embedded: unknown;
  @Input() mode: unknown;
}

@Component({
  selector: 'app-public-profiles-list',
  standalone: true,
  template: '<div data-testid="mock-public-profiles-list"></div>',
})
class MockPublicProfilesListComponent {
  @Input() profiles: unknown;
  @Input() returnCard: unknown;
  @Output() restoreMore = new EventEmitter<void>();
  @Output() returnFinished = new EventEmitter<void>();
  @Input() loading: unknown;
  @Input() loadingMore: unknown;
  @Input() refreshing: unknown;
  @Input() hasMore: unknown;
  @Input() errorMessage: unknown;
  @Input() emptyMessage: unknown;
  @Input() filteredByPreferences: unknown;

  @Output() loadMore = new EventEmitter<void>();
  @Output() retry = new EventEmitter<void>();
}

@Component({
  selector: 'app-user-intent-status-composer',
  standalone: true,
  template: '<div data-testid="mock-user-intent-composer"></div>',
})
class MockUserIntentStatusComposerComponent {
  @Input() user: unknown;
}

@Component({
  selector: 'app-user-intent-status-radar',
  standalone: true,
  template: '<div data-testid="mock-user-intent-radar"></div>',
})
class MockUserIntentStatusRadarComponent {
  @Input() user: unknown;
}

describe('ProfilesDiscoveryPageComponent', () => {
  let component: ProfilesDiscoveryPageComponent;
  let fixture: ComponentFixture<ProfilesDiscoveryPageComponent>;

  const onlineOnly = new BehaviorSubject(false);
  const facadeMock = {
    searchState$: of({ term: '', phase: 'idle', profiles: [], errorMessage: null }),
    setSearchTerm: vi.fn(),
    setExploreMode: vi.fn(),
    onlineOnly$: onlineOnly.asObservable(),
    setOnlineOnly: vi.fn((value: boolean) => onlineOnly.next(value)),
    toggleOnlineOnly: vi.fn(() => onlineOnly.next(!onlineOnly.value)),
    setContextualFilter: vi.fn(),
    retrySearch: vi.fn(),
    profiles$: of([]),
    loading$: of(false),
    loadingMore$: of(false),
    refreshing$: of(false),
    hasMore$: of(false),
    errorMessage$: of(null),
    emptyMessage$: of('Nenhum perfil corresponde aos filtros desta página.'),
    filteredByPreferences$: of(true),
    loadMore: vi.fn(),
    retry: vi.fn(),
  };

  const destroyedFacades: Array<typeof facadeMock> = [];

  const currentUserStoreMock = {
    user$: of({
      uid: 'u1',
      nickname: 'Pessoa',
      estado: 'RJ',
      municipio: 'rio de janeiro',
    }),
    getLoggedUserUIDSnapshot: vi.fn(() => 'u1'),
  };

  const geolocationTrackingMock = {
    queryPermission: vi.fn(
      async (): Promise<GeoPermissionState> => 'granted'
    ),
    requestPermissionOnce: vi.fn(
      async (): Promise<GeoPermissionState> => 'granted'
    ),
    autoStartTracking: vi.fn(async () => void 0),
  };

  beforeEach(async () => {
    onlineOnly.next(false);
    vi.clearAllMocks();
    destroyedFacades.length = 0;
    localStorage.clear();
    geolocationTrackingMock.queryPermission.mockResolvedValue('granted');
    geolocationTrackingMock.requestPermissionOnce.mockResolvedValue('granted');
    currentUserStoreMock.getLoggedUserUIDSnapshot.mockReturnValue('u1');

    await TestBed.configureTestingModule({
      imports: [ProfilesDiscoveryPageComponent],
      providers: [
        provideRouter([]),
        { provide: PlatformLocation, useClass: MockPlatformLocation },
        {
          provide: CurrentUserStoreService,
          useValue: currentUserStoreMock,
        },
        {
          provide: GeolocationTrackingService,
          useValue: geolocationTrackingMock,
        },
      ],
    })
      .overrideProvider(DiscoveryPublicProfilesFacade, {
        useFactory: () => {
          const facade = { ...facadeMock };
          inject(DestroyRef).onDestroy(() => destroyedFacades.push(facade));
          return facade;
        },
      })
      .overrideComponent(ProfilesDiscoveryPageComponent, {
        remove: {
          imports: [
            OnlineUsersFullComponent,
            PublicProfilesListComponent,
            UserIntentStatusComposerComponent,
            UserIntentStatusRadarComponent,
          ],
        },
        add: {
          imports: [
            MockOnlineUsersFullComponent,
            MockPublicProfilesListComponent,
            MockUserIntentStatusComposerComponent,
            MockUserIntentStatusRadarComponent,
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ProfilesDiscoveryPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('restaura a seleção e Online ao voltar sem criar uma entrada por botão', async () => {
    fixture.destroy();
    const router = TestBed.inject(Router);
    const location = TestBed.inject(Location);
    router.resetConfig([
      { path: 'descoberta', component: ProfilesDiscoveryPageComponent },
      { path: 'perfil/:id', children: [] },
    ]);
    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/descoberta?origem=menu', ProfilesDiscoveryPageComponent);
    // TestBed does not bootstrap the application listener for browser history.
    router.initialNavigation();
    const initial = location.getState();
    page.onDiscoveryModeChange('friends');
    page.onDiscoveryModeChange('visited');
    page.toggleOnlineOnly();
    expect(location.path()).toBe('/descoberta?origem=menu');
    expect(location.getState()).toEqual({
      ...(initial as object), discoveryView: { mode: 'visited', online: true },
    });
    await harness.navigateByUrl('/perfil/exemplo');
    onlineOnly.next(false);
    const returned = firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
    location.back();
    await returned;
    harness.detectChanges();
    expect(router.url).toBe('/descoberta?origem=menu');
    expect(facadeMock.setContextualFilter).toHaveBeenLastCalledWith('visited');
    expect(onlineOnly.value).toBe(true);
    const restored = harness.routeDebugElement!.componentInstance as ProfilesDiscoveryPageComponent;
    expect(restored.returnCard()).toEqual({ uid: 'exemplo', pages: 0 });
    restored.cancelReturn();
    expect(restored.returnCard()).toBeNull();
    const active = harness.routeNativeElement!.querySelectorAll('nav [aria-current="page"]');
    expect(active.length).toBe(1);
    expect(active[0].textContent?.trim()).toBe('Visitados');
    await harness.navigateByUrl('/perfil/exemplo');
    onlineOnly.next(false);
    await router.navigateByUrl('/descoberta', { state: { discoveryView: { mode: 'visited', online: true } } });
    harness.detectChanges();
    expect(onlineOnly.value).toBe(false);
    expect(harness.routeNativeElement!.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('Para você');
  });

  it('deve criar a página de descoberta', () => {
    expect(component).toBeTruthy();
  });

  it('vincula o facade à montagem da página e o recria no retorno', () => {
    expect(fixture.debugElement.providerTokens).toContain(DiscoveryPublicProfilesFacade);
    const firstFacade = component.publicProfilesFacade;
    fixture.destroy();
    expect(destroyedFacades).toEqual([firstFacade]);

    const remounted = TestBed.createComponent(ProfilesDiscoveryPageComponent);
    try {
      expect(remounted.componentInstance.publicProfilesFacade).not.toBe(firstFacade);
    } finally {
      remounted.destroy();
    }
    expect(destroyedFacades).toHaveLength(2);
  });

  it('apresenta busca acessível e encaminha o apelido à facade', () => {
    const input = fixture.nativeElement.querySelector('#discovery-nickname-search') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(fixture.nativeElement.querySelector('label[for="discovery-nickname-search"]')).toBeTruthy();
    input.value = 'zap';
    input.dispatchEvent(new Event('input'));
    expect(facadeMock.setSearchTerm).toHaveBeenCalledWith('zap');
    component.onDiscoveryModeChange('online');
    fixture.detectChanges();
    expect(facadeMock.setSearchTerm).toHaveBeenCalledWith('');
    expect(fixture.nativeElement.querySelector('#discovery-nickname-search')).toBeNull();
  });

  it('deve iniciar no modo padrão todos', () => {
    expect(component.activeMode()).toBe('all');
  });

  it('alterna Explorar e Para você mantendo busca e lista canônicas', () => {
    const exploreButton = fixture.nativeElement.querySelector(
      'button[aria-label="Explorar perfis sem prioridades de conexões"]'
    ) as HTMLButtonElement;
    expect(exploreButton).toBeTruthy();
    expect(exploreButton.disabled).toBe(false);

    exploreButton.click();
    fixture.detectChanges();

    expect(component.activeMode()).toBe('explore');
    expect(facadeMock.setExploreMode).toHaveBeenLastCalledWith(true);
    expect(facadeMock.setSearchTerm).toHaveBeenLastCalledWith('');
    expect(fixture.nativeElement.querySelector('#discovery-nickname-search')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="mock-public-profiles-list"]')).toBeTruthy();

    component.onDiscoveryModeChange('all');
    fixture.detectChanges();

    expect(component.activeMode()).toBe('all');
    expect(facadeMock.setExploreMode).toHaveBeenLastCalledWith(false);
    expect(fixture.nativeElement.querySelector('[data-testid="mock-public-profiles-list"]')).toBeTruthy();
  });

  it('agrupa os seis destinos com acesso direto e preserva Online como filtro', () => {
    expect(component.tabs.map(tab => tab.id)).toEqual([
      'all', 'explore', 'friends', 'visited', 'interests', 'today',
    ]);
    const nav = fixture.nativeElement.querySelector('app-discovery-mode-tabs nav') as HTMLElement;
    const groups = nav.querySelectorAll('[role="group"]');
    expect(Array.from(groups, group => group.getAttribute('aria-label'))).toEqual(['Descoberta', 'Minhas conexões']);
    expect(Array.from(groups, group => group.querySelectorAll('button').length)).toEqual([3, 3]);
    const buttons = nav.querySelectorAll('button');
    expect(Array.from(buttons).every(button => button.tabIndex === 0)).toBe(true);
    expect(Array.from(buttons).map(button => (button as HTMLButtonElement).textContent?.trim())).toEqual([
      'Para você', 'Explorar', 'Hoje', 'Amigos', 'Interesses', 'Visitados',
    ]);
    const online = () => fixture.nativeElement.querySelector('button[aria-label="Somente online"]') as HTMLButtonElement;
    expect(online().getAttribute('aria-pressed')).toBe('false');
    online().click();
    expect(facadeMock.toggleOnlineOnly).toHaveBeenCalledTimes(1);
    for (const [index, mode] of ['friends', 'interests', 'visited'].entries()) {
      const selected = buttons[index + 3];
      selected.focus();
      selected.click();
      fixture.detectChanges();
      expect(nav.querySelectorAll('[aria-current="page"]').length).toBe(1);
      expect(nav.querySelector('[aria-current="page"]')).toBe(selected);
      expect(document.activeElement).toBe(selected);
      expect(component.activeMode()).toBe(mode);
      expect(facadeMock.setContextualFilter).toHaveBeenLastCalledWith(mode);
      expect(fixture.nativeElement.querySelector('[data-testid="mock-public-profiles-list"]')).toBeTruthy();
      expect(online()).toBeTruthy();
    }
    component.onDiscoveryModeChange('explore');
    fixture.detectChanges();
    expect(facadeMock.setContextualFilter).toHaveBeenLastCalledWith('recommended');
    expect(online()).toBeTruthy();
    component.onDiscoveryModeChange('today');
    fixture.detectChanges();
    expect(online()).toBeNull();
    component.onDiscoveryModeChange('all');
    fixture.detectChanges();
    expect(facadeMock.setContextualFilter).toHaveBeenLastCalledWith('recommended');
    expect(online()).toBeTruthy();
  });

  it('deve alternar para online', () => {
    component.onDiscoveryModeChange('online');
    fixture.detectChanges();

    expect(component.activeMode()).toBe('online');
  });

  it('deve alternar para hoje e renderizar composer e radar', () => {
    component.onDiscoveryModeChange('today');
    fixture.detectChanges();

    expect(component.activeMode()).toBe('today');
    expect(
      fixture.nativeElement.querySelector('[data-testid="mock-user-intent-composer"]')
    ).toBeTruthy();
    expect(
      fixture.nativeElement.querySelector('[data-testid="mock-user-intent-radar"]')
    ).toBeTruthy();
  });

  it('deve normalizar modo inválido para todos', () => {
    component.onDiscoveryModeChange('modo-invalido' as any);
    fixture.detectChanges();

    expect(component.activeMode()).toBe('all');
  });

  it('deve conter aba todos habilitada', () => {
    const allTab = component.tabs.find((tab) => tab.id === 'all');

    expect(allTab).toBeTruthy();
    expect(allTab?.disabled).not.toBe(true);
  });

  it('deve conter aba hoje habilitada', () => {
    const todayTab = component.tabs.find((tab) => tab.id === 'today');

    expect(todayTab).toBeTruthy();
    expect(todayTab?.disabled).not.toBe(true);
  });

  it('deve manter aba perto fora da navegação enquanto estiver desabilitada', () => {
    const nearbyTab = component.tabs.find((tab) => tab.id === 'nearby');

    expect(nearbyTab).toBeUndefined();
  });

  it('deve solicitar localização apenas após gesto explícito e iniciar tracking do UID atual', async () => {
    component.locationPermission.set('prompt');
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector(
      '.profiles-discovery-page__location-action'
    ) as HTMLButtonElement;

    expect(button).toBeTruthy();
    expect(button.textContent).toContain('Ativar localização');

    button.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(geolocationTrackingMock.requestPermissionOnce).toHaveBeenCalledTimes(1);
    expect(geolocationTrackingMock.autoStartTracking).toHaveBeenCalledWith('u1');
    expect(component.locationPermission()).toBe('granted');
    expect(
      fixture.nativeElement.querySelector('.profiles-discovery-page__location-action')
    ).toBeNull();
  });

  it('deve permitir ocultar o aviso e lembrar a escolha por UID', () => {
    component.locationPermission.set('prompt');
    fixture.detectChanges();

    const dismiss = fixture.nativeElement.querySelector(
      '.profiles-discovery-page__location-dismiss'
    ) as HTMLButtonElement;

    expect(dismiss).toBeTruthy();
    dismiss.click();
    fixture.detectChanges();

    expect(component.locationNoticeDismissed()).toBe(true);
    expect(
      localStorage.getItem('discovery:location-notice:dismissed:v1:u1')
    ).toBe('1');
    expect(
      fixture.nativeElement.querySelector('.profiles-discovery-page__location-notice')
    ).toBeNull();
  });

  it('deve restaurar a dispensa persistida sem insistir no aviso', async () => {
    localStorage.setItem('discovery:location-notice:dismissed:v1:u1', '1');
    geolocationTrackingMock.queryPermission.mockResolvedValue('prompt');
    component.locationNoticeDismissed.set(false);

    component.ngOnInit();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.locationPermission()).toBe('prompt');
    expect(component.locationNoticeDismissed()).toBe(true);
    expect(
      fixture.nativeElement.querySelector('.profiles-discovery-page__location-notice')
    ).toBeNull();
  });

  it('deve orientar no próprio discovery quando a localização estiver bloqueada', () => {
    component.locationPermission.set('denied');
    component.locationNoticeDismissed.set(false);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Localização bloqueada no navegador'
    );
    expect(
      fixture.nativeElement.querySelector('.profiles-discovery-page__location-action')
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('.profiles-discovery-page__location-dismiss')
    ).toBeTruthy();
  });
});
