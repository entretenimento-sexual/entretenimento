import { MediaMatcher } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import { CommunityFeedCommentRepository } from '../data-access/community-feed-comment.repository';
import { CommunityFeedRepository } from '../data-access/community-feed.repository';
import { CommunityRealtimeAttentionCoordinatorService } from '../data-access/community-realtime-attention-coordinator.service';
import { CommunityFeedCommentsComponent } from './community-feed-comments.component';

describe('CommunityFeedCommentsComponent / resiliência realtime', () => {
  it('mantém leitura e compositor operacionais se o listener realtime falhar', () => {
    const repositoryMock = {
      getPage$: vi.fn(() => of({
        items: [],
        nextCursor: null,
        generatedAt: Date.now(),
      })),
      watchCommentCount$: vi.fn(() =>
        throwError(() => new Error('realtime unavailable'))
      ),
      createComment$: vi.fn(),
      moderateComment$: vi.fn(),
    };
    const feedRepositoryMock = {
      createPost$: vi.fn(),
    };
    const notificationMock = {
      showError: vi.fn(),
      showSuccess: vi.fn(),
      showWarning: vi.fn(),
    };
    const globalErrorMock = { handleError: vi.fn() };

    // Keep CDK's initial MediaQueryList emission deterministic under jsdom.
    // Do not depend on a window.matchMedia mock from another suite.
    const mediaMatcher: Pick<MediaMatcher, 'matchMedia'> = {
      matchMedia: (query: string): MediaQueryList => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => true,
      }),
    };

    TestBed.configureTestingModule({
      imports: [CommunityFeedCommentsComponent],
      providers: [
        { provide: MediaMatcher, useValue: mediaMatcher },
        { provide: CommunityFeedCommentRepository, useValue: repositoryMock },
        { provide: CommunityFeedRepository, useValue: feedRepositoryMock },
        {
          provide: CommunityRealtimeAttentionCoordinatorService,
          useValue: { modeForCommunity$: vi.fn(() => of('detailed' as const)) },
        },
        { provide: ErrorNotificationService, useValue: notificationMock },
        { provide: GlobalErrorHandlerService, useValue: globalErrorMock },
      ],
    });

    const fixture = TestBed.createComponent(CommunityFeedCommentsComponent);
    try {
      fixture.componentRef.setInput('communityId', 'community-1');
      fixture.componentRef.setInput('postId', 'post-1');
      fixture.componentRef.setInput('canComment', true);
      fixture.detectChanges();

      expect(repositoryMock.getPage$).toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector(
        '.feed-comments__composer textarea'
      )).not.toBeNull();
      expect(notificationMock.showError).not.toHaveBeenCalled();
      expect(globalErrorMock.handleError).toHaveBeenCalledOnce();
    } finally {
      fixture.destroy();
    }
  });
});
