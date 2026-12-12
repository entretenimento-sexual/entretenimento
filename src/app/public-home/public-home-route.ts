import { inRegistrationFlow, isPublicLegalDocument, normalizePath } from '../core/services/autentication/auth/auth.types';
import { isRegistrationEmailLinkStep } from '../register-module/data-access/register-flow.model';

/** Entrada pública oficial; login direto permanece disponível para recuperação e redirecionamentos. */
export const PUBLIC_HOME_PATH = 'inicio';
export const PUBLIC_LOGIN_MODAL_QUERY = { apresentacao: '1' } as const;
export const PUBLIC_REGISTER_PRESENTATION_QUERY = { apresentacao: '1' } as const;

/** Opt-in exclusivamente visual, sem transportar parâmetros do fluxo de segurança. */
export function isPublicPresentationRegisterQuery(params: { get(name: string): string | null; keys: readonly string[] }): boolean {
  return params.get('apresentacao') === PUBLIC_REGISTER_PRESENTATION_QUERY.apresentacao &&
    params.keys.length === 1 && params.keys[0] === 'apresentacao';
}
export type PublicLoginTrigger = 'header' | 'mobile-header' | 'hero';

/** Somente a apresentação do login pode mudar; parâmetros de sessão têm prioridade. */
export function isPublicPresentationLoginQuery(params: { get(name: string): string | null; has(name: string): boolean }): boolean {
  return params.get('apresentacao') === PUBLIC_LOGIN_MODAL_QUERY.apresentacao &&
    !['reason', 'retomarCadastro', 'redirectTo'].some(key => params.has(key));
}

export function isPublicPresentationLogin(url: string | null | undefined): boolean {
  if (normalizePath(url) !== '/login') return false;
  const query = (url ?? '').split('#', 1)[0].split('?').slice(1).join('?');
  return isPublicPresentationLoginQuery(new URLSearchParams(query));
}

export function isPublicHomeRoute(url: string | null | undefined): boolean {
  return (url ?? '').split(/[?#]/, 1)[0] === '/' + PUBLIC_HOME_PATH;
}

/** Superfícies com fotografia contínua e apresentação compartilhada do shell. */
export function usesPublicAmbientPresentation(url: string | null | undefined): boolean {
  const path = (url ?? '').split(/[?#]/, 1)[0];
  return isPublicHomeRoute(path) || path === '/login' || path === '/register' || path === '/register/enviar-link';
}

/** Somente caminhos públicos conhecidos; nunca propagar parâmetros ou destinos externos. */
export function publicLegalReturnPath(url: string | null | undefined): string | null {
  const path = (url ?? '').split(/[?#]/, 1)[0];
  return usesPublicAmbientPresentation(path) ? path : null;
}

/** O destino recebido deve ser exatamente um caminho público permitido. */
export function publicLegalReturnDestination(raw: string | null | undefined): string {
  return publicLegalQueryParamsFromReturn(raw)?.retorno ?? '/' + PUBLIC_HOME_PATH;
}

const PUBLIC_LEGAL_PATHS = [
  '/termos-e-condicoes', '/politica-de-privacidade', '/politica-de-cookies',
  '/solicitar-retirada-de-conteudo',
] as const;

/** Propaga exclusivamente a origem pública, inclusive entre documentos legais. */
export function publicLegalQueryParams(url: string | null | undefined): { retorno: string } | null {
  const origin = publicLegalReturnPath(url);
  if (origin) return { retorno: origin };
  const withoutFragment = (url ?? '').split('#', 1)[0];
  const queryIndex = withoutFragment.indexOf('?');
  const path = queryIndex < 0 ? withoutFragment : withoutFragment.slice(0, queryIndex);
  if (!PUBLIC_LEGAL_PATHS.some(documentPath => path === documentPath) || queryIndex < 0) return null;
  return publicLegalQueryParamsFromReturn(new URLSearchParams(withoutFragment.slice(queryIndex + 1)).get('retorno'));
}

/** Um documento não pode propagar parâmetros, fragmentos ou rotas protegidas. */
export function publicLegalQueryParamsFromReturn(raw: string | null | undefined): { retorno: string } | null {
  const path = publicLegalReturnPath(raw);
  return path !== null && path === raw ? { retorno: path } : null;
}

/** O rodapé institucional pertence à raiz; áreas de produto têm rodapé próprio. */
export function shouldHideFooter(url: string | null | undefined): boolean {
  const clean = String(url ?? '').trim().split(/[?#]/, 1)[0] || '/';
  return [
    '/admin-dashboard',
    '/billing',
    '/chat',
    '/checkout',
    '/conta',
    '/dashboard',
    '/descobrir',
    '/friends',
    '/media',
    '/notificacoes',
    '/outro-perfil',
    '/perfil',
    '/preferencias',
    '/principal',
    '/profile-list',
    '/subscription-plan',
  ].some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

/** Política de apresentação do header; não substitui guards nem autoriza acesso. */
export function resolvePublicHeaderNavigation(url: string | null | undefined) {
  const path = normalizePath(url);
  const home = isPublicHomeRoute(path) || isPublicPresentationLogin(url);
  const registration = inRegistrationFlow(path);
  const emailStep = isRegistrationEmailLinkStep(path);
  const legal = isPublicLegalDocument(path);
  return {
    isPublicAuthRoute: home || registration,
    // O formulário é dono das ações de entrada e recuperação em suas etapas.
    showGuestLogin: home || (!registration && !legal),
    loginQueryParams: home ? PUBLIC_LOGIN_MODAL_QUERY : null,
    // Logo estático na própria apresentação e em retornos sensíveis por e-mail.
    brandLink: emailStep ? 'none' : home ? 'authenticated' : 'always',
  } as const;
}
