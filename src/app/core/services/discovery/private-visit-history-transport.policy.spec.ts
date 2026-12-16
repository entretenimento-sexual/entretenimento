import { describe, expect, it } from 'vitest';
import { parsePrivateVisitHistoryEnvelope, parsePrivateVisitHistoryMutation, parsePrivateVisitHistory, PRIVATE_VISIT_HISTORY_CAPACITY } from './private-visit-history-transport.policy';

const history = { version: 1, generation: 2, entries: [{ targetUid: 'target', visitedAtMs: 10 }] };

describe('private visit history transport contract', () => {
  it('preserves generation and only necessary entry fields', () => {
    expect(parsePrivateVisitHistoryEnvelope({ history }, 'viewer')).toEqual(history);
    expect(parsePrivateVisitHistory({ ...history, entries: [{ ...history.entries[0], nickname: 'omitted' }] }, 'viewer')).toEqual(history);
  });
  it('distinguishes stale mutation from successful mutation', () => {
    expect(parsePrivateVisitHistoryMutation({ history, applied: false }, 'viewer')).toEqual({ history, applied: false });
    expect(parsePrivateVisitHistoryMutation({ history, applied: true }, 'viewer')).toEqual({ history, applied: true });
    expect(parsePrivateVisitHistoryMutation({ history }, 'viewer')).toBeNull();
  });
  it('rejects invalid generation, version or missing history', () => {
    for (const value of [null, {}, { ...history, version: 2 }, { ...history, generation: -1 }, { ...history, generation: 1.2 }]) {
      expect(parsePrivateVisitHistory(value, 'viewer')).toBeNull();
    }
  });
  it('rejects self, duplicate, malformed or unordered entries', () => {
    for (const entries of [[{ targetUid: 'viewer', visitedAtMs: 10 }], [history.entries[0], history.entries[0]],
      [{ targetUid: 'bad/uid', visitedAtMs: 10 }], [{ targetUid: 'target', visitedAtMs: 0 }],
      [history.entries[0], { targetUid: 'newer', visitedAtMs: 11 }]]) {
      expect(parsePrivateVisitHistory({ ...history, entries }, 'viewer')).toBeNull();
    }
  });
  it('accepts at most fifty entries', () => {
    const entries = Array.from({ length: PRIVATE_VISIT_HISTORY_CAPACITY }, (_, i) => ({ targetUid: `target-${i}`, visitedAtMs: 100 - i }));
    expect(parsePrivateVisitHistory({ ...history, entries }, 'viewer')?.entries.length).toBe(50);
    expect(parsePrivateVisitHistory({ ...history, entries: [...entries, { targetUid: 'extra', visitedAtMs: 1 }] }, 'viewer')).toBeNull();
  });
});
