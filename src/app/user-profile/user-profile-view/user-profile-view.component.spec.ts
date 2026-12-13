// src/app/user-profile/user-profile-view/user-profile-view.component.spec.ts
import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { BehaviorSubject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProfileMyCommunitiesComponent } from '../../community/profile-my-communities/profile-my-communities.component';
import { UserProfileViewComponent } from './user-profile-view.component';
import { OwnProfileVideoPreviewComponent } from './own-profile-video-preview/own-profile-video-preview.component';
import { UserPhotoManagerComponent } from '../user-photo-manager/user-photo-manager.component';
import { AccessControlService } from '../../core/services/autentication/auth/access-control.service';
import { AuthSessionService } from '../../core/services/autentication/auth/auth-session.service';
import { CurrentUserStoreService } from '../../core/services/autentication/auth/current-user-store.service';
import { ErrorNotificationService } from '../../core/services/error-handler/error-notification.service';
import { ApplicationErrorService } from '../../core/services/error-handler/application-error.service';
import { NetworkStatusService } from '../../core/services/network/network-status.service';
import { PrivacyDebugLoggerService } from '../../core/services/privacy/privacy-debug-logger.service';
import { UserSocialLinksService } from '../../core/services/user-profile/user-social-links.service';
import {
  selectCurrentUser,
  selectCurrentUserStatus,
  selectCurrentUserUid,
} from '../../store/selectors/selectors.user/user.selectors';

const CURRENT_USER = {
  uid: 'test-uid',
  nickname: 'Alex',
  role: 'premium',
  isSubscriber: true,
  profileCompleted: true,
  photoURL: '',
};

@Component({
  selector: 'app-user-photo-manager',
  standalone: true,
  template: '',
})
class MockUserPhotoManagerComponent {
  @Input() title = '';
  @Input() mode = 'summary';
  @Input() limit = 0;
  @Input() showSort = true;
  @Input() showActions = true;
  @Input() showDate = true;
  @Input() collapsible = false;
  @Input() startCollapsed = false;
  @Input() galleryLink: readonly unknown[] | null = null;
  @Input() uploadLink: readonly unknown[] | null = null;
}

@Component({
  selector: 'app-profile-my-communities',
  standalone: true,
  template: '<span data-testid="profile-my-communities">Minhas comunidades</span>',
})
class MockProfileMyCommunitiesComponent {}

@Component({
  selector: 'app-own-profile-video-preview',
  standalone: true,
  template: '',
})
class MockOwnProfileVideoPreviewComponent {
  @Input() ownerUid = '';
}

class MockCurrentUserStoreService {
  user$ = new BehaviorSubject<any | null | undefined>(CURRENT_USER);
}

class MockAuthSessionService {
  private readonly authUserSubject = new BehaviorSubject<any | null>({
    uid: 'test-uid',
    email: 'alex@example.com',
    emailVerified: true,
  });

  private readonly uidSubject = new BehaviorSubject<string | null>('test-uid');

  authUser$ = this.authUserSubject.asObservable();
  uid$ = this.uidSubject.asObservable();
  ready$ = of(true);
  currentAuthUser: {
    uid: string;
    email?: string;
    emailVerified?: boolean;
  } | null = {
    uid: 'test-uid',
    email: 'alex@example.com',
    emailVerified: true,
  };

  signOut$ = vi.fn(() => of(void 0));

  setAuthUser(
    user: { uid: string; email?: string; emailVerified?: boolean } | null
  ): void {
    this.currentAuthUser = user;
    this.authUserSubject.next(user);
    this.uidSubject.next(user?.uid ?? null);
  }
}

class MockUserSocialLinksService {
  getSocialLinks = vi.fn(() => of(null));
  watchSocialLinks = vi.fn(() => of(null));
  saveSocialLinks = vi.fn(() => of(void 0));
  removeLink = vi.fn(() => of(void 0));
}

class MockErrorNotificationService {
  showError = vi.fn();
  showSuccess = vi.fn();
  showWarning = vi.fn();
}

describe('UserProfileViewComponent', () => {
  let fixture: ComponentFixture<UserProfileViewComponent>;
  let component: UserProfileViewComponent;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [
        UserProfileViewComponent,
        RouterTestingModule.withRoutes([]),
        NoopAnimationsModule,
      ],
      providers: [
        provideMockStore({
          selectors: [
            { selector: selectCurrentUserUid, value: 'test-uid' },
            { selector: selectCurrentUser, value: CURRENT_USER as any },
            { selector: selectCurrentUserStatus, value: 'ready' },
          ],
        }),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ id: 'test-uid' })),
          },
        },
        {
          provide: AccessControlService,
          useValue: {
            isSubscriber$: of(true),
          },
        },
        {
          provide: CurrentUserStoreService,
          useClass: MockCurrentUserStoreService,
        },
        { provide: AuthSessionService, useClass: MockAuthSessionService },
        {
          provide: UserSocialLinksService,
          useClass: MockUserSocialLinksService,
        },
        {
          provide: ErrorNotificationService,
          useClass: MockErrorNotificationService,
        },
        {
          provide: ApplicationErrorService,
          useValue: { report: vi.fn() },
        },
        {
          provide: NetworkStatusService,
          useValue: {
            isOffline$: of(false),
            isOnlineSnapshot: () => true,
          },
        },
        {
          provide: PrivacyDebugLoggerService,
          useValue: { log: vi.fn() },
        },
      ],
    });

    TestBed.overrideComponent(UserProfileViewComponent, {
      remove: {
        imports: [UserPhotoManagerComponent, ProfileMyCommunitiesComponent, OwnProfileVideoPreviewComponent],
      },
      add: {
        imports: [
          MockUserPhotoManagerComponent,
          MockProfileMyCommunitiesComponent,
          MockOwnProfileVideoPreviewComponent,
        ],
      },
    });

    await TestBed.compileComponents();

    fixture = TestBed.createComponent(UserProfileViewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('deve usar uma única superfície canônica para gerenciar redes', () => {
    const social = fixture.nativeElement.querySelector(
      'app-social-links-accordion'
    ) as HTMLElement | null;
    const text = fixture.nativeElement.textContent as string;
    const duplicateHeaderShortcut = fixture.nativeElement.querySelector(
      'a[aria-label="Gerenciar redes sociais"]'
    );

    expect(social).toBeTruthy();
    expect(text).toContain('Gerenciar redes');
    expect(duplicateHeaderShortcut).toBeNull();
    expect(fixture.nativeElement.querySelector('.inline-editor')).toBeNull();
    expect(fixture.nativeElement.querySelector('.edit-row')).toBeNull();
  });

  it('oferece uma única entrada de vídeos com gestão para o proprietário', () => {
    const host = fixture.nativeElement as HTMLElement;
    const section = host.querySelector('.profile-media-entry')!;
    const links = section.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('/media/perfil/test-uid/videos');
    expect(links[0].getAttribute('aria-label')).toBe('Ver todos os meus vídeos');
    expect(links[1].getAttribute('href')).toBe('/media/perfil/test-uid/videos?adicionar=1');
    expect(links[1].textContent?.trim()).toBe('Adicionar vídeo');
    expect(section.querySelector('h2')?.textContent?.trim()).toBe('Vídeos');
    expect(section.querySelector('app-own-profile-video-preview')).toBeTruthy();
    expect(section.textContent).not.toContain('Ver galeria pública');
    expect(host.querySelector('app-user-photo-manager')?.getAttribute('title')).toBe('Fotos');
  });

  it('prioriza identidade junto ao nickname e mídias antes das comunidades', () => {
    const host = fixture.nativeElement as HTMLElement;
    const identity = host.querySelector('.profile-title .profile-details');
    const photos = host.querySelector('app-user-photo-manager')!;
    const videos = host.querySelector('.profile-media-entry')!;
    const communities = host.querySelector('app-profile-my-communities')!;
    expect(identity).toBeTruthy();
    expect(identity?.textContent).toContain('Perfil criado em:');
    expect(photos.compareDocumentPosition(videos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(videos.compareDocumentPosition(communities) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(host.querySelector('app-social-links-accordion details')?.hasAttribute('open')).toBe(false);
  });

  it('expõe Minhas comunidades no perfil próprio', () => {
    expect(
      fixture.nativeElement.querySelector('[data-testid="profile-my-communities"]')
    ).toBeTruthy();
  });
});
