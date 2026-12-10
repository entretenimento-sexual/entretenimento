/** Rota de homologação pública; a raiz permanece no login até aceite manual. */
export const PUBLIC_HOME_PATH = 'inicio';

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
