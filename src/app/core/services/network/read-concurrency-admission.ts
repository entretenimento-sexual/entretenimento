import { Observable, Subscriber, defer } from 'rxjs';

export interface ReadConcurrencyLease {
  release(): void;
}

/**
 * Document-local FIFO admission for one-shot reads.
 * A granted lease belongs to the transport, not its UI subscriber.
 * Release only when the underlying operation settles, including after revocation.
 * Unsubscribing a queued acquisition removes it without starting transport.
 * Backend quotas remain authoritative.
 */
export class ReadConcurrencyAdmission {
  private active = 0;
  private readonly waiting = new Set<Subscriber<ReadConcurrencyLease>>();
  private draining = false;

  constructor(
    private readonly maxActive: number,
    private readonly maxWaiting: number,
  ) {
    if (!Number.isSafeInteger(maxActive) || maxActive < 1 ||
        !Number.isSafeInteger(maxWaiting) || maxWaiting < 0) {
      throw new RangeError('Invalid read concurrency admission capacity.');
    }
  }

  acquire$(): Observable<ReadConcurrencyLease> {
    return defer(() => new Observable<ReadConcurrencyLease>(subscriber => {
      if (this.active < this.maxActive && this.waiting.size === 0) {
        this.grant(subscriber);
        return;
      }
      if (this.waiting.size >= this.maxWaiting) {
        subscriber.error(Object.assign(new Error('Capacidade local de consultas atingida.'), {
          code: 'functions/unavailable',
          details: { reason: 'local-read-concurrency-saturated' },
        }));
        return;
      }
      this.waiting.add(subscriber);
      this.drain();
      return () => { this.waiting.delete(subscriber); };
    }));
  }

  private grant(subscriber: Subscriber<ReadConcurrencyLease>): void {
    if (subscriber.closed) return;
    this.active += 1;
    let released = false;
    subscriber.next({
      release: () => {
        if (released) return;
        released = true;
        this.active -= 1;
        this.drain();
      },
    });
    subscriber.complete();
  }

  private drain(): void {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.active < this.maxActive && this.waiting.size) {
        const next = this.waiting.values().next().value;
        if (!next) break;
        this.waiting.delete(next);
        this.grant(next);
      }
    } finally {
      this.draining = false;
    }
  }
}
