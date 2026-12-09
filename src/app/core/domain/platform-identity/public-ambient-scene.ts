/**
 * Fonte de apresentação da cena pública inicial.
 * A seleção sazonal poderá substituir esta cena no futuro sem modificar
 * os consumidores. Nenhum calendário, consulta ou campanha é ativado aqui.
 * Posições são específicas de cada composição; a cena é apenas decorativa.
 */
export interface PublicAmbientScene {
  readonly desktopSrc: string;
  readonly portraitSrcset: string;
  readonly fallbackSrc: string;
  readonly homeDesktopPosition: string;
  readonly homeMobilePosition: string;
  readonly homeDesktopMirrored: boolean;
}

export const PUBLIC_AMBIENT_SCENE: Readonly<PublicAmbientScene> = Object.freeze({
  desktopSrc: 'assets/registration/signup-shadow.webp',
  portraitSrcset: 'assets/registration/signup-shadow-portrait-640.webp 640w, assets/registration/signup-shadow-portrait.webp 1024w',
  fallbackSrc: 'assets/registration/signup-noir.svg',
  homeDesktopPosition: 'left 20%',
  homeMobilePosition: 'center top',
  homeDesktopMirrored: true,
});
