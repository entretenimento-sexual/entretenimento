// src/app/layout/other-user-profile-view/other-user-profile-view.component.ts
// -----------------------------------------------------------------------------
// PERFIL VISITADO
// -----------------------------------------------------------------------------
//
// Responsabilidade:
// - Exibir outro usuário como vitrine de descoberta.
// - Priorizar mídia pública, identidade, afinidades e interação.
// - Consumir somente a projeção pública moderada.
// - Manter amizade, chat, erro global e debug fora da camada visual.

import { CommonModule } from '@angular/common';
import { DirectChatAvailabilityService } from 'src/app/messaging/direct-chat/services/direct-chat-availability.service';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterModule } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { ConfirmationDialogComponent } from 'src/app/shared/components-globais/confirmation-dialog/confirmation-dialog.component';
import {
  BehaviorSubject,
  Observable,
  combineLatest,
  catchError,
  filter,
  map,
  merge,
  of,
  skip,
  shareReplay,
  switchMap,
  take,
  takeUntil,
  tap,
} from 'rxjs';
import {
  distinctUntilChanged,
  finalize,
} from 'rxjs/operators';

import { ProfileOfficialCommunitiesComponent } from 'src/app/community/profile-official-communities/profile-official-communities.component';
import { IUserDados } from 'src/app/core/interfaces/iuser-dados';
import { PublicProfileVisibilityService } from 'src/app/core/services/discovery/public-profile-visibility.service';
import { PublicUserIdentityComponent } from 'src/app/core/components/public-user-identity/public-user-identity.component';
import {
  normalizePublicUserIdentity,
  type PublicUserIdentity,
} from 'src/app/core/domain/public-user-identity/public-user-identity.model';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import { ProfileMediaShowcaseComponent } from 'src/app/media/shared/components/profile-media-showcase/profile-media-showcase.component';
import { SocialLinksAccordionComponent } from 'src/app/user-profile/user-profile-view/user-social-links-accordion/user-social-links-accordion.component';
import { SharedModule } from '../../shared/shared.module';
import { ContentStateComponent } from '../../shared/content-state/content-state.component';
import {
  VisitedProfileFriendshipFacade,
  VisitedProfileFriendshipRelation,
  type ScopedVisitedProfileFriendshipRelation,
} from './application/visited-profile-friendship.facade';
import { VisitedProfileInteractionOrchestrator } from './application/visited-profile-interaction.orchestrator';
import {
  VisitedProfileIntentContextFacade,
  VisitedProfileIntentContextVm,
} from './application/visited-profile-intent-context.facade';
import {
  VisitedProfileBootstrapOrchestrator,
  type VisitedProfileBootstrapResult,
} from './application/visited-profile-bootstrap.orchestrator';
import { VisitedProfileAffinityPresenter } from './application/visited-profile-affinity.presenter';
import { VisitedProfileTimelineFacade, type VisitedProfileTimelineState } from './application/visited-profile-timeline.facade';
import { isPublicVideoItem, type IPublicProfileMediaItem } from 'src/app/core/interfaces/media/i-public-profile-media-item';
import type { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import { PublicPhotoCardComponent } from 'src/app/media/shared/components/public-photo-card/public-photo-card.component';
import { PublicVideoCardComponent } from 'src/app/media/shared/components/public-video-card/public-video-card.component';
import { PublicPhotoViewerLauncherService } from 'src/app/media/photos/photo-viewer/public-photo-viewer-launcher.service';
import { PublicVideoViewerLauncherService } from 'src/app/media/videos/public-video-viewer/public-video-viewer-launcher.service';
import { PublicPhotoAccessService } from 'src/app/core/services/media/public-photo-access.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';

interface FriendshipInteractionState {
  statusVerified: boolean;
  blockStatusVerified: boolean;
  isFriend: boolean;
  blockedByViewer: boolean;
  canSendFriendRequest: boolean;
  friendRequestIcon: string;
  friendRequestLabel: string;
  friendRequestAriaLabel: string;
  liveStatus: string;
}

const DEFAULT_PROFILE_PHOTO_URL = 'assets/imagem-padrao.webp';
import { ProfileAvatarDirective } from 'src/app/shared/directives/profile-avatar.directive';

@Component({
  selector: 'app-other-user-profile-view',
  templateUrl: './other-user-profile-view.component.html',
  styleUrls: ['./other-user-profile-view.component.css'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [VisitedProfileFriendshipFacade, VisitedProfileInteractionOrchestrator, VisitedProfileIntentContextFacade, VisitedProfileBootstrapOrchestrator, VisitedProfileAffinityPresenter, VisitedProfileTimelineFacade],
  imports: [
    ProfileAvatarDirective,
    CommonModule,
    RouterModule,
    MatMenuModule,
    SharedModule,
    ProfileMediaShowcaseComponent,
    PublicPhotoCardComponent,
    PublicVideoCardComponent,
    SocialLinksAccordionComponent,
    ProfileOfficialCommunitiesComponent,
    ContentStateComponent,
    PublicUserIdentityComponent,
  ],
})
export class OtherUserProfileViewComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly profileRefreshSubject = new BehaviorSubject(0);
  private readonly privacyDebug = inject(PrivacyDebugLoggerService);
  private readonly viewedProfileUid$ = new BehaviorSubject<string | null>(null);
  // This owner's own pending block masks stale relationship actions until the
  // owner-scoped realtime listener can observe the committed block.
  private readonly optimisticBlockTarget$ = new BehaviorSubject<string | null>(null);
  readonly blockActionBusy$ = new BehaviorSubject(false);
  private readonly dialog = inject(MatDialog);
  private readonly chatAvailability = inject(DirectChatAvailabilityService);
  private readonly timeline = inject(VisitedProfileTimelineFacade);
  private readonly timelinePhotoViewer = inject(PublicPhotoViewerLauncherService);
  private readonly timelineVideoViewer = inject(PublicVideoViewerLauncherService);
  private readonly timelinePhotoAccess = inject(PublicPhotoAccessService);
  private readonly timelineMediaError = inject(MediaApplicationErrorService);
  private readonly failedTimelinePosters = new WeakSet<IPublicVideoItem>();
  readonly timelineOpening$ = new BehaviorSubject(false);
  readonly timelineViewerUid$: Observable<string | null>;
  readonly timelineSelected$ = new BehaviorSubject(false);
  readonly timelineState$: Observable<VisitedProfileTimelineState>;

  readonly friendshipInteractionState$: Observable<FriendshipInteractionState>;
  readonly directChatAvailable$: Observable<boolean>;
  readonly publicIntentContext$: Observable<VisitedProfileIntentContextVm | null>;

  uid: string | null = null;
  userProfile: IUserDados | null = null;
  isLoading = true;
  profileLoadError = false;
  profilePhotoFailed = false;

  readonly friendRequestBusy$ = new BehaviorSubject<boolean>(false);
  readonly directChatBusy$ = new BehaviorSubject<boolean>(false);

  constructor(
    private readonly router: Router,
    private readonly authSession: AuthSessionService,
    private readonly bootstrapOrchestrator: VisitedProfileBootstrapOrchestrator,
    private readonly profileVisibility: PublicProfileVisibilityService,
    private readonly affinityPresenter: VisitedProfileAffinityPresenter,
    private readonly visitedFriendship: VisitedProfileFriendshipFacade,
    private readonly intentContextFacade: VisitedProfileIntentContextFacade,
    private readonly interactionOrchestrator: VisitedProfileInteractionOrchestrator,
    private readonly cdr: ChangeDetectorRef,
    private readonly applicationError: ApplicationErrorService,
    private readonly errorNotification: ErrorNotificationService
  ) {
    this.timelineViewerUid$ = this.authSession.uid$;
    const scopedRelation$ = this.buildScopedFriendshipRelationStream();
    this.friendshipInteractionState$ = this.buildFriendshipInteractionStateStream(scopedRelation$);
    this.timelineState$ = this.timeline.observe$(combineLatest([
      scopedRelation$, this.timelineSelected$,
    ]).pipe(
      map(([scoped, selected]) => selected && scoped.viewer &&
        scoped.viewer.uid === scoped.viewerUid &&
        scoped.targetUid === this.viewedProfileUid$.value
        ? {
            viewer: scoped.viewer,
            ownerUid: scoped.targetUid,
            statusVerified: scoped.relation.statusVerified && scoped.relation.blockStatusVerified,
            blockedByViewer: scoped.relation.blockedByViewer,
            isFriend: scoped.relation.isFriend,
          }
        : null)
    ));
    this.directChatAvailable$ = combineLatest([
      this.viewedProfileUid$, this.friendshipInteractionState$, this.authSession.uid$,
    ]).pipe(
      map(([peer, state, owner]) => ({
        peer, owner, allowed: state.statusVerified && state.isFriend && !state.blockedByViewer,
      })),
      distinctUntilChanged((a, b) => a.peer === b.peer && a.owner === b.owner && a.allowed === b.allowed),
      switchMap(({ peer, owner, allowed }) => peer && owner && allowed
        ? this.chatAvailability.observeForCurrentUser$(peer, owner)
        : of(false)),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.publicIntentContext$ = this.buildPublicIntentContextStream();
  }

  ngOnInit(): void {
    // A local optimistic block belongs only to the initiating session.
    this.authSession.uid$.pipe(
      distinctUntilChanged(),
      skip(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.optimisticBlockTarget$.next(null));

    // Angular reuses this component when only /outro-perfil/:id changes.
    // A newer route cancels an older public read before it can paint the
    // previous person's identity, media or actions on the new profile.
    combineLatest([
      this.bootstrapOrchestrator.observeTargetUid$(),
      this.profileRefreshSubject,
    ]).pipe(
      switchMap(([targetUid]) => this.loadProfile$(targetUid)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((result) => {
      if (result.kind === 'redirect-own-profile') {
        this.uid = result.targetUid;
        this.userProfile = null;
        return;
      }

      if (result.kind === 'load-error') {
        this.uid = result.targetUid;
        this.userProfile = null;
        this.profileLoadError = true;
        return;
      }

      if (result.kind === 'missing') {
        this.uid = result.targetUid;
        this.userProfile = null;
        // A tela não mantém ações nem escutas sociais de um perfil revogado.
        this.viewedProfileUid$.next(null);
        this.optimisticBlockTarget$.next(null);
        return;
      }

      this.uid = result.targetUid;
      this.userProfile = { ...result.profile };
      this.viewedProfileUid$.next(result.targetUid);

      this.debug('bootstrap loaded profile', {
        hasProfile: true,
        hasNickname: !!this.userProfile.nickname,
        hasPhoto: !!this.userProfile.photoURL,
      });
    });
  }

  retryProfile(): void {
    if (this.isLoading) return;
    this.profileRefreshSubject.next(this.profileRefreshSubject.value + 1);
  }

  private loadProfile$(
    targetUid: string
  ): Observable<VisitedProfileBootstrapResult> {
    const previousTargetUid = this.uid;
    this.isLoading = true;
    this.uid = targetUid || null;
    this.userProfile = null;
    this.profileLoadError = false;
    this.profilePhotoFailed = false;
    // Clear previous owner's friendship/intent context during navigation.
    this.viewedProfileUid$.next(null);
    if (previousTargetUid !== targetUid) {
      this.optimisticBlockTarget$.next(null);
      this.timelineSelected$.next(false);
    }
    this.markView();

    return this.authSession.uid$.pipe(
      take(1),
      switchMap((authUid) => {
        // Preserva o redirecionamento canônico de acesso ao próprio perfil.
        if (authUid === targetUid) {
          return this.bootstrapOrchestrator.load$(targetUid);
        }
        return this.profileVisibility.watch$(targetUid).pipe(
          switchMap((available) => available
            ? this.bootstrapOrchestrator.load$(targetUid)
            : of({
                kind: 'missing' as const,
                targetUid: targetUid || null,
              })
          )
        );
      }),
      tap(() => {
        this.isLoading = false;
        this.markView();
      })
    );
  }

  ngOnDestroy(): void {
    this.timelineSelected$.next(false);
    this.timelineSelected$.complete();
    this.timelineOpening$.complete();
    this.profileRefreshSubject.complete();
    this.viewedProfileUid$.complete();
    this.friendRequestBusy$.complete();
    this.directChatBusy$.complete();
    this.optimisticBlockTarget$.complete();
    this.blockActionBusy$.complete();
  }

  showTimeline(): void { this.timelineSelected$.next(true); }
  showMediaShowcase(): void { this.timelineSelected$.next(false); }
  loadMoreTimeline(): void { this.timeline.loadMore(); }
  retryTimeline(): void { this.timeline.retry(); }

  timelineItemKey(item: IPublicProfileMediaItem): string {
    return (isPublicVideoItem(item) ? 'VIDEO:' : 'PHOTO:') + item.id;
  }

  timelineItemTitle(item: IPublicProfileMediaItem): string {
    return isPublicVideoItem(item)
      ? item.title || 'Vídeo'
      : item.caption || 'Fotografia';
  }

  isTimelineVideo(item: IPublicProfileMediaItem): item is IPublicVideoItem {
    return isPublicVideoItem(item);
  }

  hasUsableTimelinePoster(item: IPublicVideoItem): boolean {
    return !!item.posterUrl && !this.failedTimelinePosters.has(item);
  }

  onTimelinePosterError(item: IPublicVideoItem): void {
    this.failedTimelinePosters.add(item);
    this.markView();
  }

  openTimelineMedia(item: IPublicProfileMediaItem): void {
    if (!this.timelineSelected$.value || this.timelineOpening$.value ||
        item.ownerUid !== this.viewedProfileUid$.value) return;

    this.timelineOpening$.next(true);
    combineLatest([this.authSession.authUser$, this.timelineState$]).pipe(
      take(1),
      switchMap(([viewer, state]) => {
        if (!viewer || !viewer.emailVerified || !state.items.includes(item) ||
            item.moderationStatus !== 'APPROVED' ||
            (item.visibility !== 'PUBLIC' && item.visibility !== 'FRIENDS')) return of(void 0);

        // Membership in the live window is only an invalidation fence.
        // The existing asset boundary must still authorize access.
        const revoked$ = merge(
          this.authSession.authUser$.pipe(filter(current => current !== viewer)),
          this.timelineState$.pipe(filter(current => !current.items.includes(item))),
          this.timelineSelected$.pipe(filter(selected => !selected))
        );

        const open$ = isPublicVideoItem(item)
          ? item.visibility === 'PUBLIC'
            ? this.timelineVideoViewer.open$({
                items: [item], startIndex: 0, source: 'profile', closeOnUnsubscribe: true,
              })
            : of(void 0)
          : of(item).pipe(
              tap(photo => this.timelinePhotoAccess.invalidatePublicPhotoAccess(photo)),
              switchMap(photo => this.timelinePhotoAccess.hydratePublicPhotoUrls$([photo])),
              switchMap(photos => {
                const selected = photos.find(photo => photo.ownerUid === item.ownerUid &&
                  photo.id === item.id && photo.visibility === item.visibility &&
                  photo.moderationStatus === 'APPROVED');
                if (!selected) {
                  this.errorNotification.showWarning('Esta publicação não está mais disponível.');
                  return of(void 0);
                }
                return this.timelinePhotoViewer.open$({
                  items: [selected], selected, source: 'profile', closeOnUnsubscribe: true,
                });
              })
            );
        return open$.pipe(takeUntil(revoked$));
      }),
      catchError(error => {
        this.timelineMediaError.report(error, {
          operation: 'openVisitedProfileTimelineMedia',
          reasonHint: 'media_navigation_failed',
          metadata: { scope: 'OtherUserProfileViewComponent' },
        });
        return of(void 0);
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.timelineOpening$.next(false))
    ).subscribe();
  }

  /** Normalização única da identidade pública, sem acesso a /users. */
  get publicIdentity(): PublicUserIdentity | null {
    const profile = this.userProfile;
    if (!profile) return null;

    return normalizePublicUserIdentity({
      nickname: profile.nickname,
      photoURL: profile.photoURL,
      identityCode: profile.identityCode ?? profile.declaredIdentityCode ?? profile.gender,
      orientation: profile.orientation,
      city: profile.municipio,
      state: profile.estado,
    });
  }

  get hasDescription(): boolean {
    return !!this.userProfile?.descricao?.trim();
  }

  get displayName(): string {
    return this.userProfile?.nickname?.trim() || 'Perfil de usuário';
  }

  get profilePhotoUrl(): string {
    const photoUrl = this.userProfile?.photoURL?.trim() ?? '';

    return !this.profilePhotoFailed && photoUrl
      ? photoUrl
      : DEFAULT_PROFILE_PHOTO_URL;
  }

  get discoveryLink(): any[] {
    return ['/dashboard/explorar'];
  }

  goToDiscovery(): void {
    this.router.navigate(this.discoveryLink).catch((error) => {
      this.reportError(
        'Não foi possível voltar para a exploração.',
        { op: 'goToDiscovery' },
        error
      );
    });
  }

  get affinityVm() {
    return this.affinityPresenter.build(this.userProfile);
  }

  get hasPreferenceChips(): boolean {
    return this.affinityVm.preferenceChips.length > 0;
  }

  get preferenceChips(): readonly string[] {
    return this.affinityVm.preferenceChips;
  }

  /** Somente dados projetados e autorizados; nunca lê discoveryPreferences do alvo. */
  get publishedPreferenceGroups(): readonly { title: string; labels: readonly string[] }[] {
    const vm = this.affinityVm;
    return [
      { title: 'O que procura', labels: vm.relationshipChips },
      { title: 'Quem gostaria de conhecer', labels: vm.seekingChips },
      { title: 'Práticas que interessam', labels: vm.practiceChips },
      { title: 'Como se descreve', labels: vm.selfTraitChips },
    ].filter((group) => group.labels.length > 0);
  }

  get desireMatch() {
    return this.affinityVm.desireMatch;
  }

  onProfilePhotoError(): void {
    if (this.profilePhotoFailed) {
      return;
    }

    this.profilePhotoFailed = true;
    this.debug('profile photo failed; using local fallback', {
      hasConfiguredPhoto: !!this.userProfile?.photoURL,
    });
    this.markView();
  }

  sendFriendRequest(): void {
    const targetUid = (this.uid ?? '').trim();

    if (!targetUid || this.friendRequestBusy$.value) {
      return;
    }

    this.friendRequestBusy$.next(true);

    this.friendshipInteractionState$
      .pipe(
        take(1),
        switchMap((interactionState) =>
          this.interactionOrchestrator.sendInterest$(
            targetUid,
            interactionState.canSendFriendRequest,
            interactionState.liveStatus
          )
        ),
        // Revocation in another tab/device cancels stale UI success/feedback.
        // An already dispatched callable remains governed by the backend.
        takeUntil(this.friendshipInteractionState$.pipe(
          filter((state) => !state.canSendFriendRequest)
        )),
        // The user may navigate to another visited profile while the
        // request is pending. Never display its old result on the new page.
        takeUntil(this.profileNavigationAwayFrom$(targetUid)),
        finalize(() => {
          this.friendRequestBusy$.next(false);
          this.markView();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((sent) => {
        if (sent && this.uid === targetUid) {
          this.errorNotification.showSuccess('Interesse enviado.');
        }
      });
  }

  /** Recheck the current relationship before any destructive mutation. */
  confirmBlockChange(wasBlocked: boolean): void {
    const targetUid = (this.uid ?? '').trim();
    if (!targetUid || this.viewedProfileUid$.value !== targetUid || this.blockActionBusy$.value) return;

    const dialogRef = this.dialog.open(ConfirmationDialogComponent, {
      width: 'min(92vw, 28rem)',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
      data: wasBlocked ? {
        title: 'Desbloquear perfil?',
        message: 'Deseja voltar a permitir interações com este perfil?',
        detail: 'Isso não restaura automaticamente uma amizade ou outras permissões anteriores.',
        confirmLabel: 'Desbloquear',
        cancelLabel: 'Cancelar',
        tone: 'warning',
      } : {
        title: 'Bloquear perfil?',
        message: 'Deseja impedir novas interações entre vocês?',
        detail: 'O bloqueio revoga o contato. O histórico anterior segue a política da plataforma.',
        confirmLabel: 'Bloquear perfil',
        cancelLabel: 'Cancelar',
        tone: 'danger',
      },
    });

    // Closing after a route change prevents confirming an old person's action.
    this.profileNavigationAwayFrom$(targetUid).pipe(
      takeUntil(dialogRef.afterClosed()),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => dialogRef.close(false));

    dialogRef.afterClosed().pipe(
      take(1),
      filter((confirmed) => confirmed === true),
      switchMap(() => this.friendshipInteractionState$.pipe(take(1))),
      filter((state) => state.blockStatusVerified && state.blockedByViewer === wasBlocked),
      tap(() => {
        this.blockActionBusy$.next(true);
        if (!wasBlocked) this.optimisticBlockTarget$.next(targetUid);
        this.markView();
      }),
      switchMap(() => this.interactionOrchestrator.setBlocked$(targetUid, !wasBlocked)),
      takeUntil(this.profileNavigationAwayFrom$(targetUid)),
      finalize(() => {
        this.blockActionBusy$.next(false);
        this.markView();
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((success) => {
      if (this.uid !== targetUid) return;
      if (!success) {
        if (!wasBlocked) this.optimisticBlockTarget$.next(null);
      } else if (wasBlocked) {
        this.optimisticBlockTarget$.next(null);
        this.errorNotification.showSuccess('Perfil desbloqueado.');
      } else {
        this.errorNotification.showSuccess('Perfil bloqueado.');
      }
      // Starts from unknown until the owner's own block listener revalidates.
      this.visitedFriendship.refresh();
      this.markView();
    });
  }

  retryFriendshipStatus(): void {
    this.visitedFriendship.refresh();
  }

  startDirectChat(): void {
    const targetUid = (this.uid ?? '').trim();

    if (!targetUid || this.directChatBusy$.value) {
      return;
    }

    this.directChatBusy$.next(true);

    this.directChatAvailable$
      .pipe(
        take(1),
        switchMap(available => available && this.viewedProfileUid$.value === targetUid
          ? this.interactionOrchestrator.prepareDirectChat$(targetUid)
          : of(null)),
        // The backend remains authoritative for an already dispatched callable.
        takeUntil(this.directChatAvailable$.pipe(filter(available => !available))),
        takeUntil(this.profileNavigationAwayFrom$(targetUid)),
        finalize(() => {
          this.directChatBusy$.next(false);
          this.markView();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((chatId) => {
        // A chat prepared for an old route must not open from a new profile.
        if (!chatId || this.uid !== targetUid) {
          return;
        }

        this.errorNotification.showSuccess(
          'Conversa disponível. Abrindo área de chats.'
        );

        this.router
          .navigate(['/chat'], {
            queryParams: {
              openChatId: chatId,
              withUser: targetUid,
            },
          })
          .catch((error) => {
            this.reportError(
              'A conversa foi aberta, mas a navegação para chats falhou.',
              {
                op: 'navigateToChat',
                hasChatId: !!chatId,
                hasTargetUid: !!targetUid,
              },
              error
            );
          });
      });
  }

  /**
   * Every interaction belongs to the UID shown when the user clicked.
   * Unsubscribing suppresses stale UI feedback/navigation. A request already
   * committed by the backend is not reverted by client cancellation.
   */
  private profileNavigationAwayFrom$(targetUid: string): Observable<string> {
    return merge(
      this.bootstrapOrchestrator.observeTargetUid$().pipe(
        filter(currentUid => currentUid !== targetUid)
      ),
      this.viewedProfileUid$.pipe(
        filter(currentUid => currentUid !== targetUid),
        map(currentUid => currentUid ?? '')
      ),
      this.authSession.uid$.pipe(
        take(1),
        switchMap(owner => this.authSession.uid$.pipe(
          filter(current => !owner || current !== owner),
          map(() => '')
        ))
      )
    ).pipe(take(1));
  }

  private buildPublicIntentContextStream(): Observable<VisitedProfileIntentContextVm | null> {
    const viewerUid$ = this.authSession.uid$.pipe(
      map((uid) => (uid ?? '').trim()),
      distinctUntilChanged()
    );

    const targetUid$ = this.viewedProfileUid$.pipe(
      map((uid) => (uid ?? '').trim()),
      distinctUntilChanged()
    );

    return this.intentContextFacade.observe$(viewerUid$, targetUid$);
  }

  private buildScopedFriendshipRelationStream(): Observable<ScopedVisitedProfileFriendshipRelation> {
    const viewerUid$ = this.authSession.uid$.pipe(
      map((uid) => (uid ?? '').trim()),
      distinctUntilChanged()
    );

    const targetUid$ = this.viewedProfileUid$.pipe(
      map((uid) => (uid ?? '').trim()),
      distinctUntilChanged()
    );

    return combineLatest([
      this.visitedFriendship.observeScoped$(viewerUid$, targetUid$),
      this.optimisticBlockTarget$,
    ]).pipe(
      map(([scoped, optimisticTarget]) => {
        const relation = scoped.relation;
        const effectiveRelation = optimisticTarget && optimisticTarget === scoped.targetUid
          ? {
              ...relation,
              statusVerified: true,
              // Optimism may revoke social access but cannot authorize unblock.
              blockStatusVerified: relation.blockStatusVerified && relation.blockedByViewer,
              blockedByViewer: true,
              isFriend: false,
              hasPendingOutboundRequest: false,
            }
          : relation;
        return { ...scoped, relation: effectiveRelation };
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  private buildFriendshipInteractionStateStream(
    scopedRelation$: Observable<ScopedVisitedProfileFriendshipRelation>
  ): Observable<FriendshipInteractionState> {
    return scopedRelation$.pipe(
      map(({ relation }) => this.buildFriendshipInteractionState(relation)),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  private buildFriendshipInteractionState(
    relation: VisitedProfileFriendshipRelation
  ): FriendshipInteractionState {
    const safeTargetUid = (this.uid ?? '').trim();

    if (!relation.statusVerified) {
      return {
        statusVerified: false,
        blockStatusVerified: relation.blockStatusVerified,
        isFriend: false,
        blockedByViewer: false,
        canSendFriendRequest: false,
        friendRequestIcon: 'fas fa-rotate',
        friendRequestLabel: 'Verificar conexão',
        friendRequestAriaLabel: `Verificar estado de conexão com ${this.displayName}`,
        liveStatus: 'Não foi possível confirmar a conexão. Tente novamente.',
      };
    }

    if (relation.blockedByViewer) {
      return {
        statusVerified: true,
        blockStatusVerified: relation.blockStatusVerified,
        isFriend: false,
        blockedByViewer: true,
        canSendFriendRequest: false,
        friendRequestIcon: 'fas fa-ban',
        friendRequestLabel: 'Interação indisponível',
        friendRequestAriaLabel: 'Interação indisponível com este perfil.',
        liveStatus: 'Não é possível interagir com este perfil.',
      };
    }

    if (relation.isFriend) {
      return {
        statusVerified: true,
        blockStatusVerified: relation.blockStatusVerified,
        isFriend: true,
        blockedByViewer: false,
        canSendFriendRequest: false,
        friendRequestIcon: 'fas fa-user-check',
        friendRequestLabel: 'Conectados',
        friendRequestAriaLabel: `${this.displayName} já está conectado com você.`,
        liveStatus: 'Vocês estão conectados.',
      };
    }

    if (relation.hasPendingOutboundRequest) {
      return {
        statusVerified: true,
        blockStatusVerified: relation.blockStatusVerified,
        isFriend: false,
        blockedByViewer: false,
        canSendFriendRequest: false,
        friendRequestIcon: 'fas fa-clock',
        friendRequestLabel: 'Interesse enviado',
        friendRequestAriaLabel: `Interesse em ${this.displayName} já enviado.`,
        liveStatus: 'Seu interesse já foi enviado para este perfil.',
      };
    }

    return {
      statusVerified: true,
      blockStatusVerified: relation.blockStatusVerified,
      isFriend: false,
      blockedByViewer: false,
      canSendFriendRequest: !!safeTargetUid,
      friendRequestIcon: 'fas fa-heart',
      friendRequestLabel: 'Mostrar interesse',
      friendRequestAriaLabel: `Mostrar interesse em ${this.displayName}`,
      liveStatus: 'Você pode demonstrar interesse neste perfil.',
    };
  }

  private markView(): void {
    this.cdr.markForCheck();
  }

  private debug(message: string, extra?: unknown): void {
    this.privacyDebug.log(
      'profile',
      `OtherUserProfileView: ${message}`,
      extra
    );
  }

  private reportError(
    message: string,
    extra?: Readonly<Record<string, unknown>>,
    cause?: unknown
  ): void {
    this.applicationError.report(cause ?? new Error(message), {
      feature: 'profile-view',
      operation: String(extra?.['op'] ?? 'unknown'),
      fallbackMessage: message,
      metadata: {
        scope: 'OtherUserProfileViewComponent',
        hasUid: !!this.uid,
        ...(extra ?? {}),
      },
    });
  }
}