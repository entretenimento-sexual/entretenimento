import { BehaviorSubject, Observable, Subject, firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { DirectChatOperationalPairScope } from './direct-chat-operational-pair-scope';

describe('DirectChatOperationalPairScope', () => {
  it('shares one listener per pair and closes on last unsubscribe without replaying old permission', () => {
    const revoked$ = new Subject<void>();
    const scope = new DirectChatOperationalPairScope('owner', () => true, revoked$);
    const source = new BehaviorSubject(true);
    const close = vi.fn();
    const observe = vi.fn(() => new Observable<boolean>(sink => {
      const sub = source.subscribe(sink);
      return () => { sub.unsubscribe(); close(); };
    }));
    const a = scope.watch$('peer', observe).subscribe();
    const values: boolean[] = [];
    const b = scope.watch$('peer', observe).subscribe(value => values.push(value));
    expect(observe).toHaveBeenCalledTimes(1);
    expect(values).toEqual([true]);
    a.unsubscribe();
    expect(close).not.toHaveBeenCalled();
    b.unsubscribe();
    expect(close).toHaveBeenCalledTimes(1);
    source.next(false);
    const c = scope.watch$('peer', observe).subscribe(value => values.push(value));
    expect(observe).toHaveBeenCalledTimes(2);
    expect(values.at(-1)).toBe(false);
    c.unsubscribe();
  });

  it('revokes all observers and never reuses reconciliation or permission in a new same-UID scope', async () => {
    const revoked$ = new Subject<void>();
    let current = true;
    const first = new DirectChatOperationalPairScope('owner', () => current, revoked$);
    const source = new BehaviorSubject(true);
    const values: boolean[] = [];
    const a = first.watch$('peer', () => source).subscribe(value => values.push(value));
    const b = first.watch$('peer', () => source).subscribe();
    expect(source.observers).toHaveLength(1);
    current = false;
    revoked$.next();
    expect(values).toEqual([true, false]);
    expect(a.closed && b.closed).toBe(true);
    expect(source.observers).toHaveLength(0);
    expect(await firstValueFrom(first.watch$('peer', () => source))).toBe(false);
    const next = new DirectChatOperationalPairScope('owner', () => true, new Subject());
    expect(next.coordinator).not.toBe(first.coordinator);
    expect(await firstValueFrom(next.watch$('peer', () => of(false)))).toBe(false);
  });
});
