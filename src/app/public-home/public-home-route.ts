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
