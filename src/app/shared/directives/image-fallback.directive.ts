import {
  Directive,
  ElementRef,
  HostListener,
  Input,
  Renderer2,
  inject,
} from '@angular/core';

import { ProfileAvatarDirective } from './profile-avatar.directive';
import {
  DEFAULT_PROFILE_AVATAR,
  resolveProfileAvatarSource,
} from './profile-avatar-placeholder';

const DEFAULT_IMAGE_FALLBACK = 'assets/imagem-padrao.webp';

/**
 * Aplica uma imagem alternativa quando o carregamento da imagem principal falha.
 *
 * O seletor por atributo permite reutilização explícita em qualquer avatar ou
 * imagem. O seletor `img.user-photo` mantém compatibilidade com o navbar sem
 * acoplar regra de fallback ao componente de autenticação.
 *
 * O input aceita uso como marcador (`appImageFallback`) ou com fonte customizada.
 * Valor ausente/vazio preserva o fallback padrão em vez de desativá-lo.
 *
 * Se até a imagem de fallback falhar, a tag é ocultada e fica marcada como
 * `data-image-fallback="failed"`. Isso evita que o navegador exiba seu ícone
 * nativo de imagem quebrada e permite que o contêiner mostre iniciais/placeholder.
 */
@Directive({
  selector: 'img[appImageFallback], img.user-photo',
  standalone: true,
})
export class ImageFallbackDirective {
  private readonly elementRef = inject<ElementRef<HTMLImageElement>>(ElementRef);
  private readonly renderer = inject(Renderer2);

  // Only images explicitly using the avatar resolver get the avatar default.
  // Generic media and explicit custom fallbacks retain their existing contract.
  private readonly profileAvatar = inject(ProfileAvatarDirective, { self: true, optional: true });
  private fallbackSource: string | null = null;

  @Input()
  set appImageFallback(value: string | null | undefined) {
    this.fallbackSource = String(value ?? '').trim() || null;
  }

  get appImageFallback(): string {
    if (this.profileAvatar) {
      return this.fallbackSource
        ? resolveProfileAvatarSource(this.fallbackSource)
        : DEFAULT_PROFILE_AVATAR;
    }
    return this.fallbackSource ?? DEFAULT_IMAGE_FALLBACK;
  }

  @HostListener('error')
  onImageError(): void {
    const image = this.elementRef.nativeElement;
    const fallback = this.appImageFallback;
    const resolvedFallback = this.resolveUrl(fallback, image);
    const currentSource = image.currentSrc || image.src;

    if (currentSource === resolvedFallback) {
      this.renderer.removeAttribute(image, 'srcset');
      this.renderer.removeAttribute(image, 'src');
      this.renderer.setAttribute(image, 'data-image-fallback', 'failed');
      this.renderer.setStyle(image, 'visibility', 'hidden');
      return;
    }

    this.renderer.removeAttribute(image, 'srcset');
    this.renderer.setAttribute(image, 'data-image-fallback', 'applied');
    this.renderer.removeStyle(image, 'visibility');
    this.renderer.setProperty(image, 'src', fallback);
  }

  @HostListener('load')
  onImageLoad(): void {
    const image = this.elementRef.nativeElement;
    const currentSource = image.currentSrc || image.src;
    const resolvedFallback = this.resolveUrl(this.appImageFallback, image);

    this.renderer.removeStyle(image, 'visibility');

    if (currentSource !== resolvedFallback) {
      this.renderer.removeAttribute(image, 'data-image-fallback');
    }
  }

  private resolveUrl(value: string, image: HTMLImageElement): string {
    try {
      return new URL(value, image.ownerDocument.baseURI).href;
    } catch {
      return value;
    }
  }
}
