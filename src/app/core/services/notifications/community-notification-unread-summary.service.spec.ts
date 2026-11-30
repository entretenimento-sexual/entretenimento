import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { BehaviorSubject, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';
import { NotificationSessionLifecycleService } from '../error-handler/notification-session-lifecycle.service';
import { FirestoreContextService } from '../data-handling/firestore/core/firestore-context.service';
import { ApplicationErrorService } from '../error-handler/application-error.service';
import {
  CommunityNotificationUnreadSummaryService,
  type CommunityNotificationGlobalSummary,
} from './community-notification-unread-summary.service';

describe('community unread summary session transition', () => {
  it('permite reabrir a consulta encerrada para a mesma identidade', () => {
    const user = { uid: 'a' } as User;
    const readyAuthUser$ = new BehaviorSubject<User | null>(user);
    const first$ = new Subject<CommunityNotificationGlobalSummary>();
    const retry$ = new Subject<CommunityNotificationGlobalSummary>();
    TestBed.configureTestingModule({ providers: [
      { provide: Firestore, useValue: {} },
      { provide: NotificationSessionLifecycleService, useValue: { observeOperationalUser$: () => readyAuthUser$ } },
      { provide: FirestoreContextService, useValue: {} },
      { provide: ApplicationErrorService, useValue: { report: vi.fn() } },
    ] });
    const service = TestBed.inject(CommunityNotificationUnreadSummaryService);
    const watch = vi.spyOn(service as unknown as {
      watchUserGlobalSummary$: (uid: string) => Subject<CommunityNotificationGlobalSummary>;
    }, 'watchUserGlobalSummary$')
      .mockReturnValueOnce(first$)
      .mockReturnValueOnce(retry$);
    const sub = service.currentUserGlobalSummary$.subscribe();
    try {
      first$.complete();
      readyAuthUser$.next(user);
      expect(watch).toHaveBeenCalledTimes(2);
      expect(retry$.observed).toBe(true);
    } finally {
      sub.unsubscribe();
      TestBed.resetTestingModule();
    }
  });

  it('compartilha o listener e não o reabre para a mesma identidade operacional', () => {
    const user = { uid: 'a' } as User;
    const readyAuthUser$ = new BehaviorSubject<User | null>(user);
    const first$ = new Subject<CommunityNotificationGlobalSummary>();
    const replacement$ = new Subject<CommunityNotificationGlobalSummary>();
    TestBed.configureTestingModule({ providers: [
      { provide: Firestore, useValue: {} },
      { provide: NotificationSessionLifecycleService, useValue: { observeOperationalUser$: () => readyAuthUser$ } },
      { provide: FirestoreContextService, useValue: {} },
      { provide: ApplicationErrorService, useValue: { report: vi.fn() } },
    ] });
    const service = TestBed.inject(CommunityNotificationUnreadSummaryService);
    const watch = vi.spyOn(service as unknown as {
      watchUserGlobalSummary$: (uid: string) => Subject<CommunityNotificationGlobalSummary>;
    }, 'watchUserGlobalSummary$')
      .mockReturnValueOnce(first$)
      .mockReturnValueOnce(replacement$);
    const values: number[] = [];
    const count = service.currentUserUnreadCount$.subscribe(value => values.push(value));
    const priority = service.currentUserPriorityCommunityCount$.subscribe();
    const summary = (unreadCount: number): CommunityNotificationGlobalSummary => ({
      unreadCount, priorityUnreadCount: 0, unreadCommunityCount: 1,
      priorityCommunityCount: 0, hasPriorityUnread: false,
      attentionWindow: [], updatedAt: 1, ready: true,
    });
    try {
      first$.next(summary(7));
      expect(watch).toHaveBeenCalledTimes(1);
      readyAuthUser$.next(user);
      expect(watch).toHaveBeenCalledTimes(1);
      expect(values.at(-1)).toBe(7);
      expect(first$.observed).toBe(true);

      const local = service as unknown as {
        applyLocalSuppressionFromSummary: (id: string, summary: { communityId: string; unreadCount: number; priorityUnreadCount: number; hasPriorityUnread: boolean; updatedAt: number }) => void;
      };
      local.applyLocalSuppressionFromSummary('community-1', {
        communityId: 'community-1', unreadCount: 2, priorityUnreadCount: 0, hasPriorityUnread: false, updatedAt: 1,
      });
      expect(values.at(-1)).toBe(5);
      readyAuthUser$.next({ uid: 'a' } as User);
      expect(watch).toHaveBeenCalledTimes(2);
      expect(first$.observed).toBe(false);
      expect(values.at(-1)).toBe(0);
      replacement$.next(summary(3));
      expect(values.at(-1)).toBe(3);

      count.unsubscribe();
      expect(replacement$.observed).toBe(true);
      priority.unsubscribe();
      expect(replacement$.observed).toBe(false);
    } finally {
      count.unsubscribe();
      priority.unsubscribe();
      TestBed.resetTestingModule();
    }
  });

  it('limpa imediatamente o contador antes de receber o resumo da nova conta', () => {
    const readyAuthUser$ = new BehaviorSubject<User | null>({ uid: 'a' } as User);
    const a$ = new Subject<CommunityNotificationGlobalSummary>();
    const b$ = new Subject<CommunityNotificationGlobalSummary>();
    const summary = (unreadCount: number): CommunityNotificationGlobalSummary => ({
      unreadCount, priorityUnreadCount: 0, unreadCommunityCount: 1,
      priorityCommunityCount: 0, hasPriorityUnread: false,
      attentionWindow: [], updatedAt: 1, ready: true,
    });
    TestBed.configureTestingModule({ providers: [
      { provide: Firestore, useValue: {} },
      { provide: NotificationSessionLifecycleService, useValue: { observeOperationalUser$: () => readyAuthUser$ } },
      { provide: FirestoreContextService, useValue: {} },
      { provide: ApplicationErrorService, useValue: { report: vi.fn() } },
    ] });
    const service = TestBed.inject(CommunityNotificationUnreadSummaryService);
    const watch = vi.spyOn(service as unknown as {
      watchUserGlobalSummary$: (uid: string) => Subject<CommunityNotificationGlobalSummary>;
    }, 'watchUserGlobalSummary$').mockImplementation(uid => uid === 'a' ? a$ : b$);
    const values: number[] = [];
    const sub = service.currentUserUnreadCount$.subscribe(value => values.push(value));
    try {
      a$.next(summary(7));
      expect(values.at(-1)).toBe(7);
      readyAuthUser$.next({ uid: 'b' } as User);
      expect(values.at(-1)).toBe(0);
      expect(a$.observed).toBe(false);
      a$.next(summary(99));
      expect(values.at(-1)).toBe(0);
      b$.next(summary(2));
      expect(values.at(-1)).toBe(2);
      expect(watch).toHaveBeenCalledTimes(2);
    } finally {
      sub.unsubscribe();
      TestBed.resetTestingModule();
    }
  });
});
