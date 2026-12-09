import { describe, expect, it } from 'vitest';
import { isPublicHomeRoute, PUBLIC_HOME_PATH } from './public-home-route';

describe('Public home preview route', () => {
  it('recognizes only the dedicated public preview path', () => {
    expect(PUBLIC_HOME_PATH).toBe('inicio');
    expect(isPublicHomeRoute('/inicio')).toBe(true);
    expect(isPublicHomeRoute('/inicio?preview=1#home-title')).toBe(true);
    for (const url of ['/', '/login', '/register', '/inicio/outro', '/inicial', '/dashboard/principal', null]) {
      expect(isPublicHomeRoute(url)).toBe(false);
    }
  });
});
