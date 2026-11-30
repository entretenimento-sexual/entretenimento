import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { Functions } from '@angular/fire/functions';
import { BehaviorSubject, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';
import type { IAppNotification } from '../../interfaces/app-notification.interface';
import { FirestoreContextService } from '../data-handling/firestore/core/firestore-context.service';
import { ApplicationErrorService } from '../error-handler/application-error.service';
import { NotificationSessionLifecycleService } from '../error-handler/notification-session-lifecycle.service';
import { AppNotificationService } from './app-notification.service';

describe('AppNotificationService operational observers', () => {
  it('clears both list and count on same-UID replacement and revokes all old subscriptions', () => {
    const users$ = new BehaviorSubject<User | null>({ uid: 'a' } as User);
    const oldList$ = new Subject<IAppNotification[]>();
    const newList$ = new Subject<IAppNotification[]>();
    const oldCount$ = new Subject<number>();
    const newCount$ = new Subject<number>();
    TestBed.configureTestingModule({ providers: [
      { provide: Firestore, useValue: {} },
      { provide: Functions, useValue: {} },
      { provide: FirestoreContextService, useValue: {} },
      { provide: ApplicationErrorService, useValue: { report: vi.fn() } },
      { provide: NotificationSessionLifecycleService, useValue: { observeOperationalUser$: () => users$ } },
    ] });
    const service = TestBed.inject(AppNotificationService);
    const listWatch = vi.spyOn(service as any, 'watchForUserQuery$')
      .mockReturnValueOnce(oldList$).mockReturnValueOnce(newList$);
    const countWatch = vi.spyOn(service as any, 'countUnreadForUser$')
      .mockReturnValueOnce(oldCount$).mockReturnValueOnce(newCount$);
    const items: IAppNotification[][] = [];
    const counts: number[] = [];
    const list = service.currentUserNotifications$.subscribe(value => items.push(value));
    const count = service.currentUserUnreadCount$.subscribe(value => counts.push(value));
    try {
      oldList$.next([{ id: 'old' } as IAppNotification]);
      oldCount$.next(7);
      expect(items.at(-1)?.[0]?.id).toBe('old');
      expect(counts.at(-1)).toBe(7);
      users$.next({ uid: 'a' } as User);
      expect(items.at(-1)).toEqual([]);
      expect(counts.at(-1)).toBe(0);
      expect(oldList$.observed || oldCount$.observed).toBe(false);
      oldCount$.next(99);
      newCount$.next(2);
      expect(counts.at(-1)).toBe(2);
      expect(listWatch).toHaveBeenCalledTimes(2);
      expect(countWatch).toHaveBeenCalledTimes(2);
      users$.next(null);
      expect(counts.at(-1)).toBe(0);
      expect(newList$.observed || newCount$.observed).toBe(false);
    } finally {
      list.unsubscribe(); count.unsubscribe(); TestBed.resetTestingModule();
    }
  });
});
