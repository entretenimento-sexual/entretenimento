// src/app/dashboard/discovery/public-profiles-list/public-profiles-list.component.spec.ts
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BehaviorSubject, Observable, of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { DirectChatAvailabilityService } from 'src/app/messaging/direct-chat/services/direct-chat-availability.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { createStoreTestingMock, provideStoreTestingMock } from 'src/test/ngrx-store-testing.providers';
import { DISCOVERY_EXPOSURE_SCOPE, type DiscoveryExposureScope } from './discovery-card-exposure.directive';
import { PublicProfilesListComponent } from './public-profiles-list.component';

describe('PublicProfilesListComponent', () => {
  let component: PublicProfilesListComponent;
  let fixture: ComponentFixture<PublicProfilesListComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PublicProfilesListComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(PublicProfilesListComponent);
    component = fixture.componentInstance;

    fixture.componentRef.setInput('profiles', []);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('loadingMore', false);
    fixture.componentRef.setInput('hasMore', false);
    fixture.componentRef.setInput('errorMessage', null);

    fixture.detectChanges();
  });

  it('deve criar o componente', () => {
    expect(component).toBeTruthy();
  });

  it('não repassa idade legada e preserva identityCode no card', () => {
    const adapted = component.toUserCardProfile({
      uid: 'profile-age',
      nickname: 'Pessoa',
      age: 34,
      gender: 'mulher',
      identityCode: 'casal-ele-ela',
      orientation: 'bissexual',
    });

    expect(adapted.idade).toBeUndefined();
    expect(adapted.identityCode).toBe('casal-ele-ela');
    expect(adapted.gender).toBe('mulher');
  });

  it('preserva sinais públicos sanitizados ao adaptar o card compartilhado', () => {
    const adapted = component.toUserCardProfile({
      uid: 'profile-signals',
      nickname: 'Pessoa',
      publicRelationshipIntents: ['serious'],
      publicSexualPractices: ['bdsm'],
      publicBodyTraits: ['tattoos'],
      preferenceBadgesVisible: true,
      publicPreferencesUpdatedAt: 123,
    });

    expect(adapted).toMatchObject({
      publicRelationshipIntents: ['serious'],
      publicSexualPractices: ['bdsm'],
      publicBodyTraits: ['tattoos'],
      preferenceBadgesVisible: true,
      publicPreferencesUpdatedAt: 123,
    });
  });

  it('mantém o estado vazio curto e sem painel duplicado', () => {
    const empty = fixture.debugElement.query(
      By.css('.public-profiles__empty')
    ).nativeElement as HTMLElement;

    expect(empty.textContent).toContain('Nenhum perfil disponível agora.');
    expect(fixture.debugElement.query(By.css('.public-profiles__summary'))).toBeNull();
    expect(fixture.debugElement.query(By.css('.public-profiles__end'))).toBeNull();
  });

  it('permite buscar outra página quando os filtros eliminam a página atual', () => {
    const loadMoreSpy = vi.fn();
    component.loadMore.subscribe(loadMoreSpy);

    fixture.componentRef.setInput(
      'emptyMessage',
      'Nenhum perfil corresponde aos filtros desta página.'
    );
    fixture.componentRef.setInput('filteredByPreferences', true);
    fixture.componentRef.setInput('hasMore', true);
    fixture.detectChanges();

    const loadMoreButton = fixture.debugElement.query(
      By.css('.public-profiles__load-more')
    );
    const reviewLink = fixture.debugElement.query(
      By.css('.public-profiles__review')
    );

    expect(fixture.nativeElement.textContent).toContain(
      'Nenhum perfil corresponde aos filtros desta página.'
    );
    expect(reviewLink).toBeTruthy();

    loadMoreButton.triggerEventHandler('click');
    expect(loadMoreSpy).toHaveBeenCalledTimes(1);
  });
});

describe('R4.9 — exposição opcional na lista de descoberta', () => {
  async function setupCards(scope: BehaviorSubject<DiscoveryExposureScope | null>) {
    await TestBed.configureTestingModule({
      imports: [PublicProfilesListComponent],
      providers: [
        provideRouter([]),
        ...provideStoreTestingMock(createStoreTestingMock()),
        { provide: DISCOVERY_EXPOSURE_SCOPE, useValue: scope.asObservable() },
        { provide: DirectChatAvailabilityService, useValue: {
          observeForCurrentUser$: () => of(false),
          observeSessionOwner$: () => of(true),
        } },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: ErrorNotificationService, useValue: {
          showInfo: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn(),
        } },
      ],
    }).compileComponents();
    return TestBed.createComponent(PublicProfilesListComponent);
  }

  it('não avança além da profundidade anterior se o cartão sair da lista', async () => {
    const fixture = await setupCards(new BehaviorSubject<DiscoveryExposureScope | null>(null));
    const more = vi.fn();
    const done = vi.fn();
    fixture.componentInstance.restoreMore.subscribe(more);
    fixture.componentInstance.returnFinished.subscribe(done);
    fixture.componentRef.setInput('profiles', [{ uid: 'a', nickname: 'Ana' }]);
    fixture.componentRef.setInput('hasMore', true);
    fixture.componentRef.setInput('returnCard', { uid: 'removed', pages: 0 });
    fixture.detectChanges();
    TestBed.tick();
    expect(more).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('retorna ao cartão autorizado após paginação sem repetir a solicitação', async () => {
    const fixture = await setupCards(new BehaviorSubject<DiscoveryExposureScope | null>(null));
    const more = vi.fn();
    const done = vi.fn();
    fixture.componentInstance.restoreMore.subscribe(more);
    fixture.componentInstance.returnFinished.subscribe(done);
    fixture.componentRef.setInput('profiles', [{ uid: 'a', nickname: 'Ana' }]);
    fixture.componentRef.setInput('hasMore', true);
    fixture.componentRef.setInput('returnCard', { uid: 'b', pages: 1 });
    fixture.detectChanges();
    TestBed.tick();
    expect(more).toHaveBeenCalledTimes(1);
    fixture.componentRef.setInput('loadingMore', true);
    fixture.componentRef.setInput('profiles', [{ uid: 'b', nickname: 'Bia' }, { uid: 'a', nickname: 'Ana' }]);
    fixture.detectChanges();
    TestBed.tick();
    const card = fixture.debugElement.query(By.css('app-user-card')).nativeElement as HTMLElement;
    const scroll = vi.fn();
    Object.defineProperty(card, 'scrollIntoView', { configurable: true, value: scroll });
    fixture.componentRef.setInput('loadingMore', false);
    fixture.detectChanges();
    TestBed.tick();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(more).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('observa apenas o host promovido e cancela em troca de ordem, revogação e destruição', async () => {
    const scope = new BehaviorSubject<DiscoveryExposureScope | null>(null);
    const release = vi.fn();
    const observe$ = vi.fn((uid: string, host: HTMLElement) =>
      new Observable<void>(() => () => release(uid, host))
    );
    const fixture = await setupCards(scope);
    const profiles = [{ uid: 'a', nickname: 'Ana' }, { uid: 'b', nickname: 'Bia' }];
    fixture.componentRef.setInput('profiles', profiles);
    fixture.detectChanges();
    TestBed.tick();
    const cards = fixture.debugElement.queryAll(By.css('app-user-card'));
    expect(cards.length).toBe(2);
    expect(observe$).not.toHaveBeenCalled();
    const promoted = new Set(['b']);
    scope.next({ promoted, observe$ });
    expect(observe$).toHaveBeenCalledTimes(1);
    expect(observe$).toHaveBeenCalledWith('b', cards[1].nativeElement);
    fixture.componentRef.setInput('profiles', [...profiles].reverse());
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('app-user-card')).nativeElement).toBe(cards[1].nativeElement);
    scope.next({ promoted, observe$ });
    expect(release).toHaveBeenCalledTimes(1);
    expect(observe$).toHaveBeenCalledTimes(2);
    scope.next(null);
    expect(release).toHaveBeenCalledTimes(2);
    scope.next({ promoted: new Set(['a']), observe$ });
    expect(observe$).toHaveBeenLastCalledWith('a', cards[0].nativeElement);
    fixture.destroy();
    expect(release).toHaveBeenCalledTimes(3);
    scope.complete();
  });
});
