/** Rota de homologação pública; a raiz permanece no login até aceite manual. */
export const PUBLIC_HOME_PATH = 'inicio';

export function isPublicHomeRoute(url: string | null | undefined): boolean {
  return (url ?? '').split(/[?#]/, 1)[0] === '/' + PUBLIC_HOME_PATH;
}
