import { BreakpointObserver } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

describe('shared matchMedia fallback / mock reset', () => {
  const query = '(min-width: 768px)';

  it('preserves a valid MediaQueryList after resetting the mock', () => {
    const matchMedia = vi.mocked(window.matchMedia);
    expect(vi.isMockFunction(matchMedia)).toBe(true);
    matchMedia.mockReset();
    const result = window.matchMedia(query);
    expect(result).toMatchObject({ matches: false, media: query });
    expect(typeof result.addListener).toBe('function');
    expect(typeof result.removeListener).toBe('function');
    expect(typeof result.addEventListener).toBe('function');
    expect(typeof result.removeEventListener).toBe('function');
    expect(result.dispatchEvent(new Event('change'))).toBe(true);
  });

  it('keeps real CDK observation operational after resetAllMocks', async () => {
    vi.resetAllMocks();
    const observer = TestBed.inject(BreakpointObserver);
    const state = await firstValueFrom(observer.observe(query));
    expect(state.matches).toBe(false);
    expect(state.breakpoints[query]).toBe(false);
  });
});
