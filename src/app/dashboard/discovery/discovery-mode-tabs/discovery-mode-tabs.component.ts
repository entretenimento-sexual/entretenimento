// src/app/dashboard/discovery/discovery-mode-tabs/discovery-mode-tabs.component.ts
// -----------------------------------------------------------------------------
// DiscoveryModeTabsComponent
// -----------------------------------------------------------------------------
//
// Barra compacta de modos de descoberta.
//
// Responsabilidade:
// - renderizar modos disponíveis;
// - emitir mudança de modo;
// - não consultar Firestore;
// - não decidir regra de ranking;
// - não criar layout paralelo.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';

import { CommonModule } from '@angular/common';

import {
  DiscoveryMode,
  DiscoveryModeTab,
  getDiscoveryContextualFilter,
} from '../models/discovery-mode.model';

@Component({
  selector: 'app-discovery-mode-tabs',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './discovery-mode-tabs.component.html',
  styleUrl: './discovery-mode-tabs.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoveryModeTabsComponent {
  readonly tabs = input.required<readonly DiscoveryModeTab[]>();
  readonly activeMode = input.required<DiscoveryMode>();

  // Presentation only. Preserve the canonical mode IDs and a single active selection.
  readonly groups = computed(() => {
    const tabs = this.tabs();
    const discovery = tabs.filter(tab => getDiscoveryContextualFilter(tab.id) === 'recommended');
    const connections = tabs.filter(tab => getDiscoveryContextualFilter(tab.id) !== 'recommended')
      .sort((a, b) => Number(a.id === 'visited') - Number(b.id === 'visited'));
    return [
      { label: 'Descoberta', items: discovery },
      { label: 'Minhas conexões', items: connections },
    ].filter(group => group.items.length);
  });

  readonly modeChange = output<DiscoveryMode>();

  selectTab(tab: DiscoveryModeTab): void {
    if (tab.disabled) return;

    this.modeChange.emit(tab.id);
  }

  trackTab(_: number, tab: DiscoveryModeTab): DiscoveryMode {
    return tab.id;
  }
}
