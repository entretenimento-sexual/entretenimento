/** Local cooldown for one backend quota action. Instantiate separately per action.
 * Does not cache data, grant authorization or coordinate isolated documents.
 */
export class ReadQuotaCooldown {
  private readonly byViewer = new Map<string, { until: number; error: unknown }>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  active(viewerUid: string): { until: number; error: unknown } | undefined {
    const now = this.now();
    for (const [uid, state] of this.byViewer) {
      if (state.until <= now) this.byViewer.delete(uid);
    }
    return viewerUid ? this.byViewer.get(viewerUid) : undefined;
  }

  record(viewerUid: string, error: unknown): void {
    const candidate = error as { code?: unknown; details?: { retryAfterMs?: unknown } } | null;
    if (!viewerUid || (candidate?.code !== 'functions/resource-exhausted'
      && candidate?.code !== 'resource-exhausted')) return;
    const value = candidate.details?.retryAfterMs;
    const delay = typeof value === 'number' && Number.isFinite(value)
      ? Math.max(1_000, Math.min(10 * 60_000, Math.ceil(value)))
      : 60_000;
    const current = this.active(viewerUid);
    const until = this.now() + delay;
    if (!current || until > current.until) this.byViewer.set(viewerUid, { until, error });
  }
}
