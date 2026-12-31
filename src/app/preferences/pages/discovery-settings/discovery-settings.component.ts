// src/app/preferences/pages/discovery-settings/discovery-settings.component.ts
// Página nova focada em discovery settings.
//
// Ajuste desta versão:
// - passa a usar header reutilizável do domínio
// - passa a usar navegação interna do domínio
// - continua respeitando o shell global já existente
// Visual clean, simplificado, em português, de fácil navegação e sempre visando o mobile
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';

import { DiscoverySessionVisitHistoryService } from 'src/app/core/services/discovery/discovery-session-visit-history.service';
import { ErrorNotificationService } from '@core/services/error-handler/error-notification.service';
import { PreferenceVisibilitySettings } from '../../models/preference-profile.model';

import { DiscoverySettingsFacade } from '../../application/discovery-settings.facade';
import { DiscoveryVisibilityPanelComponent } from '../../components/discovery-visibility-panel/discovery-visibility-panel.component';
import { DiscoveryVisibilityFormComponent } from '../../components/discovery-visibility-form/discovery-visibility-form.component';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { PreferencesUiService } from '../../state/preferences-ui.service';

@Component({
  selector: 'app-discovery-settings',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    DiscoveryVisibilityPanelComponent,
    DiscoveryVisibilityFormComponent,
    PageHeaderComponent,
  ],
  templateUrl: './discovery-settings.component.html',
  styleUrl: './discovery-settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverySettingsComponent {
  private readonly discoverySettingsFacade = inject(DiscoverySettingsFacade);
  private readonly notifier = inject(ErrorNotificationService);
  private readonly preferencesUi = inject(PreferencesUiService);  

  private readonly visits = inject(DiscoverySessionVisitHistoryService);
  readonly visitState$ = this.visits.snapshot$;
  readonly visitNotice = signal('');

  changeRanking(uid: string, input: HTMLInputElement): void {
    if (!this.visits.setVisitRanking(uid, input.checked)) {
      input.checked = false;
      this.visitNotice.set('A sessão mudou. Reabra as preferências.');
      return;
    }
    this.visitNotice.set(input.checked ? 'Personalização ativada nesta sessão.' : 'Personalização desativada.');
  }

  resetRanking(uid: string): void {
    this.visitNotice.set(this.visits.resetVisitRanking(uid)
      ? 'Recomendações redefinidas. Só novas visitas terão efeito.'
      : 'A sessão mudou. Reabra as preferências.');
  }

  readonly isSaving = signal(false);
  readonly vm$ = this.discoverySettingsFacade.currentDiscoverySettingsVm$;

constructor() {
  this.preferencesUi.setActiveView('discovery_settings');
}

  onSave(uid: string, visibility: PreferenceVisibilitySettings): void {
    if (!uid) return;

    this.isSaving.set(true);

    this.discoverySettingsFacade.saveVisibilitySettings$(uid, visibility).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.notifier.showSuccess('Configurações de descoberta salvas com sucesso.');
      },
      error: () => {
        this.isSaving.set(false);
      },
    });
  }
}