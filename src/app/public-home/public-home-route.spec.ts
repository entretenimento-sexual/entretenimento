import { describe, expect, it } from 'vitest';
import { isPublicHomeRoute, PUBLIC_HOME_PATH, usesPublicAmbientPresentation, publicSignupLink, publicLegalReturnPath } from './public-home-route';

describe('Public home preview route', () => {
  it('recognizes only the dedicated public preview path', () => {
    expect(PUBLIC_HOME_PATH).toBe('inicio');
    expect(isPublicHomeRoute('/inicio')).toBe(true);
    expect(isPublicHomeRoute('/inicio?preview=1#home-title')).toBe(true);
    for (const url of ['/', '/login', '/register', '/inicio/outro', '/inicial', '/dashboard/principal', null]) {
      expect(isPublicHomeRoute(url)).toBe(false);
    }
  });

  it('shares the ambient shell only between home, login and initial signup routes', () => {
    for (const url of ['/inicio', '/login', '/login?retomarCadastro=1', '/inicio#home-title', '/register', '/register/enviar-link', '/register?preview=1']) {
      expect(usesPublicAmbientPresentation(url)).toBe(true);
    }
    for (const url of ['/', '/login/outro', '/register/continuar-por-email', '/register/finalizar-cadastro', '/register/welcome', '/dashboard/principal', null]) {
      expect(usesPublicAmbientPresentation(url)).toBe(false);
    }
  });
  it('keeps footer signup discovery and legal returns within the public journey', () => {
    expect(publicSignupLink('/login?retomarCadastro=1')).toBe('/inicio');
    expect(publicSignupLink('/inicio#home-title')).toBe('/register');
    expect(publicSignupLink('/politica-de-privacidade')).toBe('/inicio');
    expect(publicLegalReturnPath('/register/enviar-link?token=private')).toBe('/register/enviar-link');
    expect(publicLegalReturnPath('/inicio#home-title')).toBe('/inicio');
    for (const value of ['//external.example', 'https://external.example', '/register/welcome', '/dashboard/principal', null]) {
      expect(publicLegalReturnPath(value)).toBeNull();
    }
  });
});
