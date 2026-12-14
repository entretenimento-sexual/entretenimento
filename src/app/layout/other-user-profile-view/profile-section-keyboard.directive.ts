import { Directive, HostListener } from '@angular/core';

/** Optional focus shortcuts for native section buttons; selection stays explicit. */
@Directive({
  selector: 'nav[appProfileSectionKeyboard]',
  standalone: true,
})
export class ProfileSectionKeyboardDirective {
  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;

    const nav = event.currentTarget;
    const target = event.target;
    if (!(nav instanceof HTMLElement) || !(target instanceof HTMLButtonElement)) return;

    const buttons = Array.from(nav.querySelectorAll<HTMLButtonElement>(
      ':scope > button.other-profile-page__section-link:not(:disabled):not([hidden]):not([aria-disabled="true"])'
    ));
    const index = buttons.indexOf(target);
    if (index < 0) return;

    const last = buttons.length - 1;
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : event.key === 'ArrowRight' ? (index + 1) % buttons.length
      : (index + last) % buttons.length;

    event.preventDefault();
    // Never click or select here: Enter/Space keep the native button behavior.
    buttons[next]?.focus();
  }
}
