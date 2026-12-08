import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingModule } from '@angular/router/testing';
import { describe, expect, it, vi } from 'vitest';

import type {
  SidebarGroupItem,
  SidebarLinkItem,
} from '@core/services/navigation/sidebar-config';
import type { SidebarVm } from '@core/services/navigation/sidebar.service';

import { UniversalSidebarComponent } from './universal-sidebar.component';

const accountGroup: SidebarGroupItem = {
  kind: 'group',
  id: 'account',
  label: 'Conta',
  children: [
    {
      id: 'my-profile',
      label: 'Meu perfil',
      route: '/perfil',
    },
    {
      id: 'preferences',
      label: 'Preferências',
      route: '/preferencias',
    },
    {
      id: 'my-account',
      label: 'Dados da conta',
      route: '/conta',
    },
    {
      id: 'legal-documents',
      label: 'Documentos legais',
      route: '/conta/documentos-legais',
    },
  ],
};

function buildVm(
  currentUrl: string,
  currentItemId: string | null,
  isCollapsed = false,
  expandedGroupIds: readonly string[] = []
): SidebarVm {
  return {
    isMobile: false,
    isOpen: true,
    isCollapsed,
    currentUrl,
    currentSection: 'settings',
    currentItemId,
    expandedGroupIds,
    sections: [
      {
        key: 'settings',
        title: '',
        items: [accountGroup],
      },
    ],
  };
}

function buildBadgeVm(item: SidebarLinkItem): SidebarVm {
  return {
    isMobile: false,
    isOpen: true,
    isCollapsed: false,
    currentUrl: '/friends/requests',
    currentSection: 'profiles',
    currentItemId: 'friend-requests',
    expandedGroupIds: [],
    sections: [
      {
        key: 'profiles',
        title: 'Conexões',
        items: [item],
      },
    ],
  };
}

describe('UniversalSidebarComponent account group', () => {
  it('mantém a rota filha ativa sem forçar a abertura do grupo', () => {
    const component = new UniversalSidebarComponent();
    component.vm = buildVm('/preferencias/editar/u1', 'preferences');

    expect(component.isGroupActive(accountGroup)).toBe(true);
    expect(component.isGroupExpanded(accountGroup)).toBe(false);
  });

  it('abre o grupo somente por expansão explícita', () => {
    const component = new UniversalSidebarComponent();
    component.vm = buildVm('/perfil', 'my-profile', false, ['account']);

    expect(component.isGroupActive(accountGroup)).toBe(true);
    expect(component.isGroupExpanded(accountGroup)).toBe(true);
  });

  it('mantém o rail recolhido dependente de expansão explícita', () => {
    const component = new UniversalSidebarComponent();
    component.vm = buildVm('/preferencias', 'preferences', true);

    expect(component.isGroupActive(accountGroup)).toBe(true);
    expect(component.isGroupExpanded(accountGroup)).toBe(false);

    component.vm = buildVm('/preferencias', 'preferences', true, ['account']);
    expect(component.isGroupExpanded(accountGroup)).toBe(true);
  });

  it('mantém somente o destino específico ativo quando rotas se sobrepõem', () => {
    const component = new UniversalSidebarComponent();
    component.vm = buildVm(
      '/conta/documentos-legais',
      'legal-documents',
      false,
      ['account']
    );

    const myAccount = accountGroup.children.find(
      (child) => child.id === 'my-account'
    );
    const legalDocuments = accountGroup.children.find(
      (child) => child.id === 'legal-documents'
    );

    expect(myAccount).toBeTruthy();
    expect(legalDocuments).toBeTruthy();
    expect(component.isLinkActive(myAccount!)).toBe(false);
    expect(component.isLinkActive(legalDocuments!)).toBe(true);
    expect(component.isGroupActive(accountGroup)).toBe(true);
  });

  it('não acende a Conta ao visualizar perfil alheio na descoberta', () => {
    const component = new UniversalSidebarComponent();
    component.vm = {
      ...buildVm('/perfil/usuario-2', 'discover-people'),
      currentSection: 'explore',
    };

    expect(component.isGroupActive(accountGroup)).toBe(false);
    expect(component.isLinkActive(accountGroup.children[0])).toBe(false);
  });

  it('emite os pedidos de alternância e fechamento sem acessar o serviço', () => {
    const component = new UniversalSidebarComponent();
    component.vm = buildVm('/dashboard/principal', 'dashboard-home');
    const toggleSpy = vi.fn();
    const closeSpy = vi.fn();

    component.groupToggleRequested.subscribe(toggleSpy);
    component.groupCloseRequested.subscribe(closeSpy);

    component.onGroupToggle(accountGroup);
    component.onChildActivated(accountGroup.id);

    expect(toggleSpy).toHaveBeenCalledWith('account');
    expect(closeSpy).toHaveBeenCalledWith('account');
  });

  it('gera identificador estável para aria-controls', () => {
    const component = new UniversalSidebarComponent();

    expect(component.groupPanelId('account settings')).toBe(
      'sidebar-group-account-settings'
    );
  });

  it('retira a sidebar overlay fechada da interação e restaura na abertura', async () => {
    await TestBed.configureTestingModule({
      imports: [UniversalSidebarComponent, RouterTestingModule],
    }).compileComponents();

    const fixture = TestBed.createComponent(UniversalSidebarComponent);
    const vm = buildVm('/perfil', 'my-profile', false, ['account']);
    fixture.componentRef.setInput('forceOverlay', true);
    fixture.componentRef.setInput('vm', { ...vm, isMobile: true, isOpen: false });
    fixture.detectChanges();

    const sidebar = fixture.debugElement.query(By.css('#app-sidebar')).nativeElement as HTMLElement;
    expect(sidebar.hasAttribute('inert')).toBe(true);
    expect(sidebar.getAttribute('aria-hidden')).toBe('true');

    fixture.componentRef.setInput('vm', { ...vm, isMobile: true, isOpen: true });
    fixture.detectChanges();
    expect(sidebar.hasAttribute('inert')).toBe(false);
    expect(sidebar.hasAttribute('aria-hidden')).toBe(false);

    fixture.componentRef.setInput('vm', { ...vm, isMobile: true, isOpen: false });
    fixture.detectChanges();
    expect(sidebar.hasAttribute('inert')).toBe(true);
    expect(sidebar.getAttribute('aria-hidden')).toBe('true');
  });

  it('preserva a navegação desktop recolhida mesmo com isOpen falso', async () => {
    await TestBed.configureTestingModule({
      imports: [UniversalSidebarComponent, RouterTestingModule],
    }).compileComponents();

    const fixture = TestBed.createComponent(UniversalSidebarComponent);
    fixture.componentRef.setInput('vm', {
      ...buildVm('/perfil', 'my-profile', true), isOpen: false,
    });
    fixture.componentRef.setInput('forceOverlay', false);
    fixture.detectChanges();

    const sidebar = fixture.debugElement.query(By.css('#app-sidebar')).nativeElement as HTMLElement;
    expect(sidebar.hasAttribute('inert')).toBe(false);
    expect(sidebar.hasAttribute('aria-hidden')).toBe(false);
  });

  async function createOverlayFixture(isOpen = true, expandedGroupIds: readonly string[] = []) {
    await TestBed.configureTestingModule({
      imports: [UniversalSidebarComponent, RouterTestingModule],
    }).compileComponents();
    const fixture = TestBed.createComponent(UniversalSidebarComponent);
    fixture.componentRef.setInput('forceOverlay', true);
    fixture.componentRef.setInput('vm', {
      ...buildVm('/perfil', 'my-profile', false, expandedGroupIds), isMobile: true, isOpen,
    });
    fixture.detectChanges();
    return fixture;
  }

  function createOverlayToggle(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'sidebar-nav-toggle';
    button.setAttribute('aria-controls', 'app-sidebar');
    document.body.append(button);
    return button;
  }

  it('ativa a semântica modal e posiciona o foco apenas ao abrir o overlay', async () => {
    const fixture = await createOverlayFixture(false);
    const root = fixture.nativeElement.querySelector('#app-sidebar') as HTMLElement;
    const close = root.querySelector<HTMLButtonElement>('button[aria-label="Fechar menu lateral"]')!;
    const focus = vi.spyOn(close, 'focus');
    const vm = fixture.componentInstance.vm;
    expect(root.hasAttribute('aria-modal')).toBe(false);
    fixture.componentRef.setInput('vm', { ...vm, isOpen: true });
    fixture.detectChanges();
    expect(root.getAttribute('role')).toBe('dialog');
    expect(root.getAttribute('aria-modal')).toBe('true');
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    fixture.componentRef.setInput('vm', { ...vm, isOpen: true, expandedGroupIds: ['account'] });
    fixture.detectChanges();
    expect(focus).toHaveBeenCalledTimes(1);
    fixture.componentRef.setInput('vm', { ...vm, isOpen: false });
    fixture.detectChanges();
    expect(root.hasAttribute('aria-modal')).toBe(false);
    expect(root.hasAttribute('inert')).toBe(true);
  });

  it('aguarda a liberação do inert antes de restaurar o foco no acionador', async () => {
    const fixture = await createOverlayFixture();
    const opener = createOverlayToggle();
    const wrapper = document.createElement('div');
    document.body.append(wrapper);
    wrapper.append(opener);
    wrapper.setAttribute('inert', '');
    const focus = vi.spyOn(opener, 'focus');
    const vm = fixture.componentInstance.vm;
    try {
      fixture.componentInstance.onCloseButtonClick();
      expect(focus).not.toHaveBeenCalled();
      wrapper.removeAttribute('inert');
      fixture.componentRef.setInput('vm', { ...vm, isOpen: false });
      fixture.detectChanges();
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      fixture.detectChanges();
      expect(focus).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.remove();
    }
  });

  it.each(['close', 'backdrop', 'escape'] as const)('restaura o foco no acionador ao fechar via %s', async (mode) => {
    const fixture = await createOverlayFixture();
    const opener = createOverlayToggle();
    const focus = vi.spyOn(opener, 'focus');
    const toggle = vi.fn();
    fixture.componentInstance.toggleRequested.subscribe(toggle);
    try {
      if (mode === 'close') fixture.componentInstance.onCloseButtonClick();
      if (mode === 'backdrop') fixture.componentInstance.onBackdropClick();
      if (mode === 'escape') {
        const close = fixture.debugElement.query(By.css('button[aria-label="Fechar menu lateral"]')).nativeElement as HTMLButtonElement;
        close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      }
      expect(toggle).toHaveBeenCalledTimes(1);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    } finally {
      opener.remove();
    }
  });

  it('não força o retorno do foco ao selecionar um destino', async () => {
    const fixture = await createOverlayFixture();
    const opener = createOverlayToggle();
    const focus = vi.spyOn(opener, 'focus');
    const toggle = vi.fn();
    fixture.componentInstance.toggleRequested.subscribe(toggle);
    try {
      fixture.componentInstance.onItemActivated();
      expect(toggle).toHaveBeenCalledTimes(1);
      expect(focus).not.toHaveBeenCalled();
    } finally {
      opener.remove();
    }
  });

  it.each([false, true])('não consome Escape externo com overlay aberto=%s', async (isOpen) => {
    const fixture = await createOverlayFixture(isOpen, ['account']);
    const outside = document.createElement('button');
    document.body.append(outside);
    const toggle = vi.fn();
    const groupClose = vi.fn();
    fixture.componentInstance.toggleRequested.subscribe(toggle);
    fixture.componentInstance.groupCloseRequested.subscribe(groupClose);
    try {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      outside.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(toggle).not.toHaveBeenCalled();
      expect(groupClose).not.toHaveBeenCalled();
    } finally {
      outside.remove();
    }
  });

  it('restaura o foco no grupo ao fechá-lo por Escape a partir de um link filho', async () => {
    const fixture = await createOverlayFixture(true, ['account']);
    const button = fixture.debugElement.query(By.css('button[aria-controls="sidebar-group-account"]')).nativeElement as HTMLButtonElement;
    const child = fixture.debugElement.query(By.css('#sidebar-group-account a')).nativeElement as HTMLAnchorElement;
    const focus = vi.spyOn(button, 'focus');
    const groupClose = vi.fn();
    const toggle = vi.fn();
    fixture.componentInstance.groupCloseRequested.subscribe(groupClose);
    fixture.componentInstance.toggleRequested.subscribe(toggle);
    child.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(groupClose).toHaveBeenCalledWith('account');
    expect(toggle).not.toHaveBeenCalled();
  });

  it('renderiza badge em link comum da navegação', async () => {
    await TestBed.configureTestingModule({
      imports: [UniversalSidebarComponent, RouterTestingModule],
    }).compileComponents();

    const fixture = TestBed.createComponent(UniversalSidebarComponent);
    fixture.componentInstance.vm = buildBadgeVm({
      id: 'friend-requests',
      label: 'Solicitações de conexão',
      route: '/friends/requests',
      badgeCount: 2,
      badgeLabel: '2 solicitações de conexão recebidas',
    });
    fixture.detectChanges();

    const badge = fixture.debugElement.query(
      By.css('.universal-sidebar__link .universal-sidebar__badge')
    );

    expect(badge).toBeTruthy();
    expect(badge.nativeElement.textContent.trim()).toBe('2');
  });
});
