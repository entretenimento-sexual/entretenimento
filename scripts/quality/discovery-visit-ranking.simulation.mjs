// Shared synthetic ranking for Node and Chrome. No storage or app dependencies.
export function visitSimulation(exposureWindow, pageSize = 10) {
  const now = Date.UTC(2026, 11, 29, 12);
  const hour = 3600000;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError('Invalid page size');
  const session = { viewer: 'A', generation: 1, authorized: true };
  const weights = new Map([['one', 0.01], ['two', 0.02], ['three', 0.03]]);
  const modes = ['baseline', 'current', 'weighted', ...weights.keys()];

  // R4.2: start from the frozen reference. Only promote a visited candidate
  // over an unvisited neighbor. A boundary can be crossed once per snapshot.
  function boundedOrder(items) {
    const crossed = new Set();
    for (let i = 1; i < items.length; i++) {
      const item = items[i];
      if (!item.freshness || item.row.fixed) continue;
      // R4.25: fixed cards occupy real positions, including at page edges.
      let from = i;
      for (let to = i - 1; to >= 0 && i - to <= 2; to--) {
        const previous = items[to];
        if (previous.row.fixed) continue;
        if (previous.freshness || item.key >= previous.key) break;
        const boundary = Math.floor(from / pageSize) * pageSize;
        if (to < boundary) {
          if (crossed.has(boundary)) break;
          crossed.add(boundary);
        }
        items[from] = previous;
        items[to] = item;
        from = to;
      }
    }
    return items.map(item => item.row);
  }

  function rank(rows, mode, snapshot, active = session) {
    const weight = weights.get(mode) ?? (mode === 'weighted' ? 0.05 : 0);
    const valid = active.authorized === true && active.viewer === snapshot.viewer &&
      active.generation === snapshot.generation;
    const visits = new Map();
    if (mode === 'current' || (weight && valid)) {
      for (const [id, at] of snapshot.entries) {
        if (Number.isFinite(at) && at <= now && now - at < 24 * hour)
          visits.set(id, Math.max(at, visits.get(id) ?? -Infinity));
      }
    }
    const candidates = rows.filter(row => row.eligible && !row.blocked);
    const items = candidates.map((row, index) => {
      const age = visits.has(row.id) ? (now - visits.get(row.id)) / hour : 24;
      const freshness = 1 - age / 24;
      // Mirror discoveryRecentVisitRankBoost and the ordinary slot comparator at 4804646e.
      const boost = mode === 'current' ? Math.ceil(3 * freshness) : 0;
      const key = weight ? -((1 - weight) * row.score + weight * freshness) : index - boost;
      return { row, index, key, boost, freshness };
    });
    if (weights.has(mode)) return boundedOrder(items);
    return items.sort((a, b) => a.key - b.key || b.boost - a.boost || a.index - b.index)
      .map(item => item.row);
  }

  function pool(step) {
    return Array.from({ length: 62 }, (_, id) => ({
      id, score: 1 - step * Math.floor(id / 2), group: id % 6,
      eligible: id !== 60, blocked: id === 61,
    }));
  }
  const history = entries => ({ ...session, entries });
  const ids = rows => rows.map(row => row.id);

  // R4.3: one ephemeral ledger per simulated viewer and history generation.
  // Only confirmed appearances with a positive displacement consume the cooldown.
  function exposureLedger(active) {
    return { viewer: active.viewer, generation: active.generation, records: new Map() };
  }

  function readOrder(rows, snapshot, active, at, scope, delay) {
    if (scope.viewer !== active.viewer || scope.generation !== active.generation)
      throw new Error('Invalid exposure scope');
    const ledger = scope.records;
    const entries = snapshot.entries
      .filter(([id]) => !ledger.has(id) || at - ledger.get(id) >= delay)
      .map(([id, visited]) => [id, now - (at - visited)]);
    const order = rank(rows, 'two', { ...snapshot, entries }, active);
    const base = rank(rows, 'baseline', snapshot);
    return (page, current) => {
      if (current.viewer !== active.viewer || current.generation !== active.generation ||
          current.authorized !== active.authorized || current.revision !== active.revision) return null;
      const start = page * pageSize;
      const visible = order.slice(start, start + pageSize);
      const promoted = visible.filter((row, i) => base.indexOf(row) > start + i);
      return { visible, promoted };
    };
  }

  // R4.7: a frozen page supplies promotion evidence, never an impression.
  // The clock used by the observer can restart on a new browser session.
  const cooldown = 24 * hour;
  function qualifiedOrder(rows, snapshot, current, scope, clock, epoch, confirmed = () => {}) {
    const origin = current();
    const read = readOrder(rows, snapshot, origin, epoch + clock.now(), scope, cooldown);
    const observer = exposureWindow(clock, current, (id, elapsed) => {
      const at = epoch + elapsed;
      const last = scope.records.get(id);
      // Two surfaces may have opened before either one qualified.
      if (last === undefined || at - last >= cooldown) {
        scope.records.set(id, at);
        confirmed(id, elapsed);
      }
    });
    observer.reset(origin);
    let disposed = false;
    return {
      page(index) {
        if (disposed || current() !== origin) return null;
        const { visible, promoted } = read(index, origin);
        const targets = new Set(ids(promoted));
        return { visible, promoted, mount: id => observer.observe(id, targets.has(id)) };
      },
      dispose() { disposed = true; observer.dispose(); },
    };
  }

  return { now, hour, pageSize, session, weights, modes, rank, pool, history, ids, exposureLedger, readOrder, cooldown, qualifiedOrder };
}
