import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ControlledDocumentTransportTransition } from './controlled-document-transport-transition';

function pending() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function fixture(drainTimeoutMs = 3000, suspendTimeoutMs = 3000, resumeTimeoutMs = 3000) {
  const port = {
    drain: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
    report: vi.fn(),
  };
  return { port, transition: new ControlledDocumentTransportTransition(port, drainTimeoutMs, suspendTimeoutMs, resumeTimeoutMs) };
}

describe('ControlledDocumentTransportTransition', () => {
  it('closes admissions before draining and suspends only after acknowledgement', async () => {
    const { port, transition } = fixture();
    const drain = pending();
    port.drain.mockReturnValueOnce(drain.promise);
    const admissions: boolean[] = [];
    const sub = transition.canAdmit$.subscribe(value => admissions.push(value));
    const prepared = firstValueFrom(transition.prepare$(() => true));
    expect(admissions).toEqual([true, false]);
    expect(port.suspend).not.toHaveBeenCalled();
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('busy');
    drain.resolve();
    expect(await prepared).toBe('prepared');
    expect(port.suspend).toHaveBeenCalledOnce();
    expect(await firstValueFrom(transition.resume$())).toBe(true);
    expect(admissions).toEqual([true, false, true]);
    sub.unsubscribe();
  });

  it('does not suspend when the canonical generation is revoked during the drain', async () => {
    const { port, transition } = fixture();
    const drain = pending();
    port.drain.mockReturnValueOnce(drain.promise);
    let current = true;
    const result = firstValueFrom(transition.prepare$(() => current));
    current = false;
    drain.resolve();
    expect(await result).toBe('cancelled');
    expect(port.suspend).not.toHaveBeenCalled();
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('compensates a suspension completed after cancellation', async () => {
    const { port, transition } = fixture();
    const suspension = pending();
    port.suspend.mockReturnValueOnce(suspension.promise);
    const result = firstValueFrom(transition.prepare$(() => true));
    await vi.waitFor(() => expect(port.suspend).toHaveBeenCalledOnce());
    transition.cancel();
    expect(await firstValueFrom(transition.canAdmit$)).toBe(false);
    suspension.resolve();
    expect(await result).toBe('cancelled');
    expect(port.resume).toHaveBeenCalledOnce();
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('does not initiate suspension after an expired drain', async () => {
    const { port, transition } = fixture(5);
    const drain = pending();
    port.drain.mockReturnValueOnce(drain.promise);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('failed');
    drain.resolve();
    expect(port.suspend).not.toHaveBeenCalled();
    expect(port.report).toHaveBeenCalledOnce();
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('keeps admission closed after a failed resume and permits explicit recovery', async () => {
    const { port, transition } = fixture();
    port.resume.mockRejectedValueOnce(new Error('offline'));
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('prepared');
    expect(await firstValueFrom(transition.resume$())).toBe(false);
    expect(await firstValueFrom(transition.state$)).toBe('recovery-required');
    expect(await firstValueFrom(transition.canAdmit$)).toBe(false);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('busy');
    expect(await firstValueFrom(transition.resume$())).toBe(true);
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('attempts compensation when the SDK suspension rejects', async () => {
    const { port, transition } = fixture();
    port.suspend.mockRejectedValueOnce(new Error('suspend failed'));
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('failed');
    expect(port.resume).toHaveBeenCalledOnce();
    expect(port.report).toHaveBeenCalledOnce();
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('does not admit a stale generation initially', async () => {
    const { port, transition } = fixture();
    expect(await firstValueFrom(transition.prepare$(() => false))).toBe('cancelled');
    expect(port.drain).not.toHaveBeenCalled();
  });

  it('keeps admissions closed after a suspension deadline and compensates only after settlement', async () => {
    const { port, transition } = fixture(3000, 5);
    const suspension = pending();
    port.suspend.mockReturnValueOnce(suspension.promise);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('failed');
    expect(await firstValueFrom(transition.state$)).toBe('suspending');
    expect(await firstValueFrom(transition.canAdmit$)).toBe(false);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('busy');
    expect(await firstValueFrom(transition.resume$())).toBe(false);
    expect(port.resume).not.toHaveBeenCalled();
    suspension.resolve();
    await vi.waitFor(() => expect(port.resume).toHaveBeenCalledOnce());
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('compensates a late suspension rejection without reopening admission prematurely', async () => {
    const { port, transition } = fixture(3000, 5);
    const suspension = pending();
    const restoration = pending();
    port.suspend.mockReturnValueOnce(suspension.promise);
    port.resume.mockReturnValueOnce(restoration.promise);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('failed');
    suspension.reject(new Error('late suspension error'));
    await vi.waitFor(() => expect(port.resume).toHaveBeenCalledOnce());
    expect(await firstValueFrom(transition.state$)).toBe('restoring');
    expect(await firstValueFrom(transition.canAdmit$)).toBe(false);
    restoration.resolve();
    await vi.waitFor(async () => expect(await firstValueFrom(transition.canAdmit$)).toBe(true));
    expect(port.report).toHaveBeenCalledTimes(2);
  });

  it('retains exclusive ownership until a timed out resume actually completes', async () => {
    const { port, transition } = fixture(3000, 3000, 5);
    const restoration = pending();
    port.resume.mockReturnValueOnce(restoration.promise);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('prepared');
    expect(await firstValueFrom(transition.resume$())).toBe(false);
    expect(await firstValueFrom(transition.state$)).toBe('restoring');
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('busy');
    expect(await firstValueFrom(transition.resume$())).toBe(false);
    expect(port.resume).toHaveBeenCalledOnce();
    restoration.resolve();
    await vi.waitFor(async () => expect(await firstValueFrom(transition.canAdmit$)).toBe(true));
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('prepared');
    expect(await firstValueFrom(transition.resume$())).toBe(true);
  });

  it('requires explicit recovery after a late resume rejection', async () => {
    const { port, transition } = fixture(3000, 3000, 5);
    const restoration = pending();
    port.resume.mockReturnValueOnce(restoration.promise);
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('prepared');
    expect(await firstValueFrom(transition.resume$())).toBe(false);
    restoration.reject(new Error('late resume error'));
    await vi.waitFor(async () => expect(await firstValueFrom(transition.state$)).toBe('recovery-required'));
    expect(await firstValueFrom(transition.canAdmit$)).toBe(false);
    expect(await firstValueFrom(transition.resume$())).toBe(true);
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
  });

  it('compensates synchronous cancellation when the prepared state is emitted', async () => {
    const { port, transition } = fixture();
    const sub = transition.state$.subscribe(state => { if (state === 'prepared') transition.cancel(); });
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('cancelled');
    await vi.waitFor(async () => expect(await firstValueFrom(transition.canAdmit$)).toBe(true));
    expect(port.resume).toHaveBeenCalledOnce();
    sub.unsubscribe();
  });

  it('does not start draining when a synchronous observer cancels admission', async () => {
    const { port, transition } = fixture();
    const sub = transition.state$.subscribe(state => { if (state === 'draining') transition.cancel(); });
    expect(await firstValueFrom(transition.prepare$(() => true))).toBe('cancelled');
    expect(port.drain).not.toHaveBeenCalled();
    expect(await firstValueFrom(transition.canAdmit$)).toBe(true);
    sub.unsubscribe();
  });
});
