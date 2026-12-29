// R4.5. Simulation only. The caller replaces the immutable context on every
// authorization, session, order, history, eligibility or visibility transition.
export function exposureWindow(clock, current, confirm) {
  const emitted = new Set();
  const mounted = new Map();
  let context;
  let disposed = false;

  function reset(next) {
    for (const stop of [...mounted.values()]) stop();
    if (!next || next.order !== context?.order || next.session !== context?.session ||
        next.viewer !== context?.viewer || next.generation !== context?.generation) emitted.clear();
    context = next;
  }

  function observe(id, promoted) {
    const origin = context;
    const valid = () => !disposed && !!origin && origin === context && origin === current() &&
      origin.visible === true && origin.authorized === true && origin.surface === 'recommended' &&
      origin.eligible.has(id) && promoted === true && !emitted.has(id);
    const ignore = { entries() {}, stop() {} };
    if (!valid()) return ignore;
    mounted.get(id)?.();
    let stopped = false;
    let cancel;
    let version = 0;
    const start = clock.now();
    let last = start;

    function interrupt() {
      version++;
      cancel?.();
      cancel = undefined;
    }

    function stop() {
      if (stopped) return;
      stopped = true;
      interrupt();
      mounted.delete(id);
    }

    function entries(batch) {
      if (stopped) return;
      if (!valid()) return stop();
      for (const entry of [...batch].sort((a, b) => a.time - b.time)) {
        if (entry.time < start) continue;
        if (!Number.isFinite(entry.time) || entry.time < last || entry.time > clock.now()) {
          interrupt();
          continue;
        }
        last = entry.time;
        if (entry.isIntersecting !== true || !Number.isFinite(entry.ratio) || !(entry.area > 0) || !Number.isFinite(entry.area) ||
            !(entry.ratio >= 0.6 && entry.ratio <= 1)) {
          interrupt();
          continue;
        }
        if (cancel) continue;
        // Start on receipt, never credit time before delivery of a delayed batch.
        const ticket = ++version;
        cancel = clock.after(1000, () => {
          if (stopped || ticket !== version) return;
          if (!valid()) return stop();
          emitted.add(id);
          stop();
          confirm(id, clock.now());
        });
      }
    }
    mounted.set(id, stop);
    return { entries, stop };
  }

  return { reset, observe, dispose() { disposed = true; reset(null); } };
}
