export function skipToMainContent(event: MouseEvent, routeContent: HTMLElement): void {
  event.preventDefault();

  // O salto não altera o fragmento da rota nem atravessa uma barreira modal.
  const blocked = '[hidden], [inert], [aria-hidden="true"]';
  const visibleModal = Array.from(routeContent.querySelectorAll<HTMLElement>('[aria-modal="true"]'))
    .some((modal) => !modal.closest(blocked));
  if (visibleModal || routeContent.closest(blocked)) return;

  const main = routeContent.querySelector<HTMLElement>('[data-app-main-content]');
  if (main && !main.closest(blocked)) {
    main.focus();
    return;
  }

  // Durante a saída de sessão, o outlet protegido fica oculto.
  // O contêiner externo mantém acessíveis os avisos e ações de recuperação.
  routeContent.focus();
}
