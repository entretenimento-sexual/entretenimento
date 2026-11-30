import { BehaviorSubject, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';
import { ChatNotificationService } from './chat-notification.service';
import type { DirectUnreadState } from './chat-unread.policy';

describe('ChatNotificationService / operational unread scope', () => {
  it('shares the active observer, resets same-UID counts and detaches stale observers', () => {
    const users$ = new BehaviorSubject<User | null>({ uid: 'a' } as User);
    const uid$ = new BehaviorSubject<string | null>('a');
    const gate$ = new BehaviorSubject(true);
    const old$ = new Subject<DirectUnreadState>();
    const next$ = new Subject<DirectUnreadState>();
    const service = new ChatNotificationService(
      {} as any, { report: vi.fn() } as any,
      { authUid$: uid$, canRunChatRealtime$: gate$ } as any,
      {} as any, {} as any,
      { observeOperationalUser$: () => users$ } as any
    );
    const watch = vi.spyOn(service as any, 'observeUnreadForUser$')
      .mockReturnValueOnce(old$).mockReturnValueOnce(next$);
    const values: number[] = [];
    const state = service.unreadState$.subscribe();
    const count = service.unreadMessagesCount$.subscribe(value => values.push(value));
    try {
      old$.next({ ownerUid: 'a', counts: new Map([['chat-1', 7]]) });
      expect(values.at(-1)).toBe(7);
      expect(watch).toHaveBeenCalledTimes(1);
      users$.next({ uid: 'a' } as User);
      expect(values.at(-1)).toBe(0);
      expect(old$.observed).toBe(false);
      old$.next({ ownerUid: 'a', counts: new Map([['chat-1', 99]]) });
      next$.next({ ownerUid: 'a', counts: new Map([['chat-2', 3]]) });
      expect(values.at(-1)).toBe(3);
      expect(watch).toHaveBeenCalledTimes(2);
      gate$.next(false);
      expect(next$.observed).toBe(false);
      expect(values.at(-1)).toBe(0);
    } finally {
      state.unsubscribe(); count.unsubscribe();
    }
  });
});
