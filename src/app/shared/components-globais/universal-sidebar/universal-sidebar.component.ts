// src/app/shared/components-globais/universal-sidebar/universal-sidebar.component.ts
// Sidebar universal de apresentação.
//
// Objetivos:
// - manter o componente desacoplado de Auth/Firestore
// - suportar header com avatar/resumo do usuário autenticado via Input
// - melhorar acessibilidade no modo colapsado
// - melhorar UX mobile/overlay com fechamento por Escape e backdrop
// - consumir seção/item ativos já resolvidos pelo SidebarService
// - suportar grupos e submenus controlados pelo SidebarService
//
// Observação arquitetural:
// - este componente NÃO consulta sessão diretamente
// - este componente NÃO tenta reinterpretar rotas
// - os dados do usuário e o item ativo vêm do container/shell
import {
  type AfterViewChecked,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { RouterModule } from '@angular/router';

import type { SidebarVm } from '../../../core/services/navigation/sidebar.service';
import {
  isSidebarGroupItem,
  type SidebarGroupItem,
  type SidebarItem,
  type SidebarLinkItem,
  type SidebarSection,
} from '@core/services/navigation/sidebar-config';

export interface UniversalSidebarUserSummary {
  uid?: string | null;
  displayName: string;
  email?: string | null;
  subtitle?: string | null;
  photoURL?: string | null;
  profileRoute?: any[] | string | null;
}

export interface UniversalSidebarQuickAction {
  id: string;
  label: string;
  route: any[] | string;
  queryParams?: Record<string, string> | null;
  icon?: string | null;
  ariaLabel?: string | null;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  badgeCount?: number | null;
  badgeLabel?: string | null;
}
import { ProfileAvatarDirective } from 'src/app/shared/directives/profile-avatar.directive';

@Component({
  selector: 'app-universal-sidebar',
  standalone: true,
  imports: [ProfileAvatarDirective, CommonModule, RouterModule, CdkTrapFocus],
  templateUrl: './universal-sidebar.component.html',
  styleUrls: [
    './universal-sidebar.component.css',
    './universal-sidebar-groups.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UniversalSidebarComponent implements AfterViewChecked {
  @Input({ required: true }) vm!: SidebarVm;

  /**
   * Resumo opcional do usuário autenticado.
   * Mantido desacoplado do estado estrutural do menu.
   */
  @Input() user: UniversalSidebarUserSummary | null = null;

  /**
   * Ações rápidas opcionais vindas do shell.
   * O componente apenas renderiza; não decide regra de negócio.
   */
  @Input() quickActions: UniversalSidebarQuickAction[] = [];

  @Input() forceOverlay = false;
  @Input() forceCollapsed = false;

  /**
   * Quando true:
   * - sidebar fica permanentemente recolhido
   * - botão de expandir/recolher some
   * - perfil expandido e quick actions são suprimidos
   *
   * Uso principal:
   * - modo chat
   */
  @Input() lockCollapsed = false;

  @Output() toggleRequested = new EventEmitter<void>();
  @Output() collapseRequested = new EventEmitter<void>();
  @Output() groupToggleRequested = new EventEmitter<string>();
  @Output() groupCloseRequested = new EventEmitter<string>();

  @ViewChild('sidebarRoot', { read: ElementRef })
  private sidebarRoot?: ElementRef<HTMLElement>;

  private wasOverlayOpen = false;
  private pendingRestoreFocus = false;

  private readonly fallbackAvatarSrc = 'assets/imagem-padrao.webp';

  ngAfterViewChecked(): void {
    const root = this.sidebarRoot?.nativeElement;
    if (!root) return;

    const open = this.isOverlayMode && this.vm?.isOpen === true;
    const active = root.ownerDocument.activeElement;
    if (open && !this.wasOverlayOpen) {
      this.pendingRestoreFocus = false;
      // Do not steal focus from another dialog mounted above the shell.
      const externalDialog = active?.closest('[role="dialog"], [role="alertdialog"]');
      if (!root.contains(active) && !externalDialog) {
        root.querySelector<HTMLButtonElement>('button[aria-label="Fechar menu lateral"]')
          ?.focus({ preventScroll: true });
      }
    } else if (!open && this.pendingRestoreFocus) {
      this.pendingRestoreFocus = false;
      const opener = this.findOverlayToggle();
      if (this.isOverlayMode && opener && !opener.closest('[inert]') &&
          (!active || active === root.ownerDocument.body || root.contains(active))) {
        opener.focus({ preventScroll: true });
      }
    }
    this.wasOverlayOpen = open;
  }

  trackSection(_: number, section: SidebarSection): string {
    return section.key;
  }

  trackItem(_: number, item: SidebarItem): string {
    return item.id;
  }

  trackChild(_: number, item: SidebarLinkItem): string {
    return item.id;
  }

  trackQuickAction(_: number, action: UniversalSidebarQuickAction): string {
    return action.id;
  }

  isGroupItem(item: SidebarItem): item is SidebarGroupItem {
    return isSidebarGroupItem(item);
  }

  asLinkItem(item: SidebarItem): SidebarLinkItem | null {
    return isSidebarGroupItem(item) ? null : item;
  }

  isGroupExpanded(group: SidebarGroupItem): boolean {
    return this.vm?.expandedGroupIds?.includes(group.id) === true;
  }

  isGroupActive(group: SidebarGroupItem): boolean {
    const activeItemId = this.vm?.currentItemId ?? null;
    return !!activeItemId && group.children.some((child) => child.id === activeItemId);
  }

  isLinkActive(item: SidebarLinkItem): boolean {
    return !!item.id && this.vm?.currentItemId === item.id;
  }

  groupPanelId(groupId: string): string {
    const safeId = String(groupId ?? '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-');

    return `sidebar-group-${safeId || 'menu'}`;
  }

  formatBadgeCount(count: number | null | undefined): string {
    const safeCount = Number(count ?? 0);

    if (!Number.isFinite(safeCount) || safeCount <= 0) {
      return '';
    }

    return safeCount > 99 ? '99+' : String(safeCount);
  }

  hasBadge(count: number | null | undefined): boolean {
    const safeCount = Number(count ?? 0);
    return Number.isFinite(safeCount) && safeCount > 0;
  }

  get isOverlayMode(): boolean {
    return this.forceOverlay;
  }

  get isCollapsedMode(): boolean {
    if (this.isOverlayMode) {
      return false;
    }

    return !!this.forceCollapsed || !!this.vm?.isCollapsed;
  }

  get shouldShowExpandedContent(): boolean {
    return !this.isCollapsedMode;
  }

  get shouldShowDesktopCollapseButton(): boolean {
    return !this.isOverlayMode && !this.lockCollapsed;
  }

  get shouldShowUserBlock(): boolean {
    return !(this.lockCollapsed && this.isCollapsedMode);
  }

  get shouldShowQuickActionsBlock(): boolean {
    return !(this.lockCollapsed && this.isCollapsedMode);
  }

  get avatarSrc(): string {
    return this.user?.photoURL?.trim() || this.fallbackAvatarSrc;
  }

  get userSecondaryText(): string | null {
    const subtitle = this.user?.subtitle?.trim();
    if (subtitle) return subtitle;

    const email = this.user?.email?.trim();
    return email || null;
  }

  onAvatarError(event: Event): void {
    const image = event.target as HTMLImageElement | null;

    if (!image || image.src.endsWith(this.fallbackAvatarSrc)) {
      return;
    }

    image.src = this.fallbackAvatarSrc;
  }

  onGroupToggle(group: SidebarGroupItem): void {
    if (group.disabled) return;
    this.groupToggleRequested.emit(group.id);
  }

  onChildActivated(groupId: string): void {
    this.groupCloseRequested.emit(groupId);
    this.onItemActivated();
  }

  onItemActivated(): void {
    if (this.isOverlayMode && this.vm?.isOpen) {
      this.closeOverlaySidebar(false);
    }
  }

  onBackdropClick(): void {
    if (this.isOverlayMode && this.vm?.isOpen) {
      this.closeOverlaySidebar();
    }
  }

  onCloseButtonClick(): void {
    if (this.isOverlayMode && this.vm?.isOpen) {
      this.closeOverlaySidebar();
    }
  }

  onCollapseButtonClick(): void {
    if (this.lockCollapsed) {
      return;
    }

    this.collapseRequested.emit();
  }

  private closeOverlaySidebar(restoreFocus = true): void {
    this.blurFocusedElementInsideSidebar();
    this.pendingRestoreFocus = false;
    if (restoreFocus) {
      const opener = this.findOverlayToggle();
      if (opener?.closest('[inert]')) {
        // The reactive shell releases inert before the next view check.
        this.pendingRestoreFocus = true;
      } else {
        opener?.focus({ preventScroll: true });
      }
    }
    this.toggleRequested.emit();
  }

  private findOverlayToggle(): HTMLButtonElement | null {
    return this.sidebarRoot?.nativeElement.ownerDocument.querySelector<HTMLButtonElement>(
      'button.sidebar-nav-toggle[aria-controls="app-sidebar"]'
    ) ?? null;
  }

  private blurFocusedElementInsideSidebar(): void {
    const sidebarEl = this.sidebarRoot?.nativeElement;
    const activeEl = sidebarEl?.ownerDocument.activeElement as HTMLElement | null | undefined;

    if (!sidebarEl || !activeEl) {
      return;
    }

    if (sidebarEl.contains(activeEl) && typeof activeEl.blur === 'function') {
      activeEl.blur();
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscapePressed(event: Event): void {
    const sidebarEl = this.sidebarRoot?.nativeElement;
    const target = event.target;
    if (event.defaultPrevented || !sidebarEl || !(target instanceof Node) ||
        (this.isOverlayMode && !this.vm?.isOpen)) {
      return;
    }

    // Escape pertence à navegação que recebeu o evento, não a outros modais.
    const isOverlayControl = this.isOverlayMode && (
      target === this.findOverlayToggle() ||
      target === sidebarEl.parentElement?.querySelector('.universal-sidebar__backdrop')
    );
    if (!sidebarEl.contains(target) && !isOverlayControl) return;

    const expandedGroupIds = this.vm?.expandedGroupIds ?? [];
    const expandedGroupId = expandedGroupIds.length > 0
      ? expandedGroupIds[expandedGroupIds.length - 1]
      : undefined;

    if (expandedGroupId) {
      event.preventDefault();
      const panelId = this.groupPanelId(expandedGroupId);
      const panel = sidebarEl.ownerDocument.getElementById(panelId);
      if (panel && sidebarEl.contains(panel) && panel.contains(target)) {
        sidebarEl.querySelector<HTMLButtonElement>(
          `button[aria-controls="${panelId}"]`
        )?.focus({ preventScroll: true });
      }
      this.groupCloseRequested.emit(expandedGroupId);
      return;
    }

    if (this.isOverlayMode && this.vm?.isOpen) {
      event.preventDefault();
      this.closeOverlaySidebar();
    }
  }
}