import { describe, expect, it } from 'vitest';
import { convertToParamMap } from '@angular/router';
import { isPublicPresentationRegisterQuery } from './public-home-route';
import { isPublicHomeRoute, PUBLIC_HOME_PATH, usesPublicAmbientPresentation, isPublicPresentationLogin, PUBLIC_LOGIN_MODAL_QUERY, resolvePublicHeaderNavigation, shouldHideFooter, publicLegalReturnPath, publicLegalReturnDestination, publicLegalQueryParams, publicLegalQueryParamsFromReturn } from './public-home-route';

describe('Canonical public home route', () => {
  it('recognizes only the canonical public presentation path', () => {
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
  it('centraliza ações públicas do header sem interferir nos guards de cadastro', () => {
    expect(resolvePublicHeaderNavigation('/inicio?preview=1')).toEqual({
      isPublicAuthRoute: true, showGuestLogin: true, loginQueryParams: PUBLIC_LOGIN_MODAL_QUERY, brandLink: 'authenticated',
    });
    for (const url of ['/login?retomarCadastro=1', '/register', '/register/enviar-link', '/register/welcome', '/register/aceitar-termos', '/adulto/verificar-idade', '/post-verification/action', '/__/auth/action']) {
      expect(resolvePublicHeaderNavigation(url)).toEqual({
        isPublicAuthRoute: true, showGuestLogin: false, loginQueryParams: null, brandLink: 'always',
      });
    }
    for (const url of ['/register/continuar-por-email?oobCode=private', '/register/definir-senha']) {
      expect(resolvePublicHeaderNavigation(url)).toEqual({
        isPublicAuthRoute: true, showGuestLogin: false, loginQueryParams: null, brandLink: 'none',
      });
    }
    expect(resolvePublicHeaderNavigation('/politica-de-cookies').showGuestLogin).toBe(false);
    expect(resolvePublicHeaderNavigation('/dashboard/principal')).toEqual({
      isPublicAuthRoute: false, showGuestLogin: true, loginQueryParams: null, brandLink: 'always',
    });
  });
  it('usa o modo modal exclusivamente para entrada voluntária pela apresentação', () => {
    expect(isPublicPresentationLogin('/login?apresentacao=1')).toBe(true);
    expect(resolvePublicHeaderNavigation('/login?apresentacao=1')).toEqual(resolvePublicHeaderNavigation('/inicio'));
    for (const url of ['/login', '/login?apresentacao=0', '/register?apresentacao=1', '/login?apresentacao=1&reason=session-ended', '/login?apresentacao=1&retomarCadastro=1', '/login?apresentacao=1&redirectTo=%2Fconta']) {
      expect(isPublicPresentationLogin(url)).toBe(false);
    }
    expect(publicLegalQueryParams('/login?apresentacao=1')).toEqual({ retorno: '/login' });
  });
  it('opts into the integrated signup only with the explicit presentation parameter', () => {
    expect(isPublicPresentationRegisterQuery(convertToParamMap({ apresentacao: '1' }))).toBe(true);
    for (const params of [{}, { apresentacao: '0' }, { apresentacao: '1', reason: 'session-ended' },
      { apresentacao: '1', redirectTo: '/conta' }, { apresentacao: '1', oobCode: 'private' }]) {
      expect(isPublicPresentationRegisterQuery(convertToParamMap(params))).toBe(false);
    }
  });
  it('keeps legal returns within the public journey', () => {
    expect(publicLegalReturnPath('/register/enviar-link?token=private')).toBe('/register/enviar-link');
    expect(publicLegalReturnPath('/inicio#home-title')).toBe('/inicio');
    for (const value of ['//external.example', 'https://external.example', '/register/welcome', '/dashboard/principal', null]) {
      expect(publicLegalReturnPath(value)).toBeNull();
    }
  });
  it('monta o rodapé institucional na raiz, inclusive nas etapas do cadastro', () => {
    for (const path of ['/inicio', '/login', '/register', '/register/enviar-link', '/register/continuar-por-email?oobCode=private', '/register/definir-senha', '/register/aceitar-termos', '/register/finalizar-cadastro', '/register/welcome', '/adulto/verificar-idade', '/termos-e-condicoes', '/politica-de-privacidade', '/politica-de-cookies', '/solicitar-retirada-de-conteudo']) {
      expect(shouldHideFooter(path)).toBe(false);
    }
    for (const path of ['/dashboard/principal', '/conta?aba=seguranca', '/chat/abc', '/media', '/checkout', '/friends', '/billing/return']) {
      expect(shouldHideFooter(path)).toBe(true);
    }
  });
  it('preserva a origem pública entre documentos sem transportar parâmetros privados', () => {
    for (const path of ['/login', '/inicio', '/register', '/register/enviar-link']) {
      expect(publicLegalReturnDestination(path)).toBe(path);
      expect(publicLegalQueryParams(path + '?private=secret#fragment')).toEqual({ retorno: path });
      expect(publicLegalQueryParams('/politica-de-cookies?retorno=' + encodeURIComponent(path))).toEqual({ retorno: path });
    }
    for (const raw of ['//example.test', '/register/welcome', '/login?redirectTo=x', '/register#fragment', null]) {
      expect(publicLegalReturnDestination(raw)).toBe('/inicio');
      expect(publicLegalQueryParamsFromReturn(raw)).toBeNull();
    }
    expect(publicLegalQueryParams('/register/continuar-por-email?token=secret')).toBeNull();
    expect(publicLegalQueryParams('/politica-de-privacidade?retorno=%2F%2Fexample.test')).toBeNull();
  });
});
