import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, Subject, merge, of } from 'rxjs';
import { catchError, distinctUntilChanged, exhaustMap, map, shareReplay, startWith, switchMap, tap } from 'rxjs/operators';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';
import { NotificationSessionLifecycleService } from '@core/services/error-handler/notification-session-lifecycle.service';
import {
  AdminDirectChatInitiationSettings, DirectChatInitiationChange, DirectChatInitiationMode,
} from '../../messaging/direct-chat/models/direct-chat-initiation-policy.model';
import { DirectChatInitiationPolicyService } from '../../messaging/direct-chat/services/direct-chat-initiation-policy.service';
import { AdminPrivilegeWatchService } from '../admin-privilege-watch.service';

type Command = { kind: 'load' } | { kind: 'save'; change: DirectChatInitiationChange };
type ViewState =
  | { kind: 'loading' | 'revoked' | 'error' }
  | { kind: 'ready'; settings: AdminDirectChatInitiationSettings; saved: boolean };

@Component({
  selector: 'app-direct-chat-settings',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="direct-chat-settings-title">
      <h2 id="direct-chat-settings-title">Permissões de conversas bilaterais</h2>
      <p>Altera somente novas conversas. Históricos e envio autorizado mantêm suas regras.</p>
      @if (state$ | async; as vm) {
        @if (vm.kind === 'ready') {
          <p role="status">Revisão {{ vm.settings.revision }}.
            Política efetiva: {{ modeLabel(vm.settings.effectiveMode) }}.
            @if (vm.saved) { Alteração registrada. }
          </p>
          @if (vm.settings.status === 'invalid') {
            <p role="alert">Configuração inválida. Solicite recuperação operacional.</p>
          } @else {
            @if (vm.settings.status === 'uninitialized') {
              <p>A primeira revisão inicializa a configuração persistente.</p>
            }
            @if (vm.settings.configuredMode && vm.settings.configuredMode !== vm.settings.effectiveMode) {
              <p role="status">A trava de emergência do backend prevalece sobre a configuração.</p>
            }
            <form [formGroup]="form" (ngSubmit)="save(vm.settings.revision)">
              <fieldset>
                <legend>Política configurada</legend>
                <label class="option"><input type="radio" formControlName="mode" value="accepted-friendship">
                  Amizade bilateral aceita (beta)</label>
                <label class="option"><input type="radio" formControlName="mode" value="paused">
                  Suspender novas conversas</label>
              </fieldset>
              <label for="policy-reason">Justificativa (8 a 300 caracteres)</label>
              <textarea id="policy-reason" formControlName="reason" rows="3" maxlength="300" required></textarea>
              <p>Para reverter, selecione a política anterior e registre uma nova revisão.
                A alteração exige autenticação recente.</p>
              <button type="submit" [disabled]="form.invalid">Registrar nova revisão</button>
            </form>
          }
          <button type="button" (click)="refresh()">Atualizar política</button>
        } @else if (vm.kind === 'loading') {
          <p role="status" aria-live="polite">Consultando política...</p>
        } @else if (vm.kind === 'error') {
          <p role="alert">Não foi possível confirmar a operação. Consulte a revisão atual antes de tentar novamente.</p>
          <button type="button" (click)="refresh()">Consultar novamente</button>
        } @else {
          <p role="status">Sessão administrativa indisponível.</p>
        }
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    section { max-width: 48rem; margin-inline: auto; padding: 1rem; }
    form { display: grid; gap: .75rem; margin-block: 1rem; }
    fieldset { min-inline-size: 0; padding: .75rem; }
    .option { display: flex; align-items: center; gap: .5rem; min-height: 44px; }
    textarea { width: 100%; box-sizing: border-box; resize: vertical; font: inherit; }
    button { min-height: 44px; padding-inline: .75rem; font: inherit; }
    button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
  `],
})
export class DirectChatSettingsComponent {
  private readonly policy = inject(DirectChatInitiationPolicyService);
  private readonly lifecycle = inject(NotificationSessionLifecycleService);
  private readonly privilege = inject(AdminPrivilegeWatchService);
  private readonly errors = inject(ApplicationErrorService);
  private readonly commands$ = new Subject<Command>();
  readonly form = new FormGroup({
    mode: new FormControl<DirectChatInitiationMode>('accepted-friendship', { nonNullable: true }),
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(8), Validators.maxLength(300)],
    }),
  });

  readonly state$: Observable<ViewState> = this.lifecycle.observeOperationalUser$().pipe(
    switchMap(user => {
      this.form.reset();
      if (!user) return of<ViewState>({ kind: 'revoked' });
      const origin = this.lifecycle.captureSessionOrigin();
      if (!origin) return of<ViewState>({ kind: 'revoked' });
      return this.privilege.watch(user.uid).pipe(
        distinctUntilChanged(),
        switchMap(allowed => {
          if (!allowed || !this.lifecycle.isCurrentOrigin(origin)) {
            this.form.reset();
            return of<ViewState>({ kind: 'revoked' });
          }
          return merge(of<Command>({ kind: 'load' }), this.commands$).pipe(
            exhaustMap(command => {
              const response$ = command.kind === 'load' ? this.policy.getAdminSettings$()
                : this.policy.updateAdminSettings$(command.change);
              return response$.pipe(
                tap(settings => this.form.reset({ mode: settings.configuredMode ?? 'accepted-friendship', reason: '' })),
                map((settings): ViewState => ({ kind: 'ready', settings, saved: command.kind === 'save' })),
                catchError(error => {
                  this.form.reset();
                  this.errors.report(error, {
                    feature: 'direct-chat-admin', operation: command.kind,
                    fallbackMessage: 'Não foi possível confirmar a política administrativa.',
                    reasonMessages: {
                      direct_chat_policy_revision_conflict: 'A política mudou. Consulte a revisão atual.',
                      'recent-authentication-required': 'Entre novamente para alterar a política.',
                    },
                    sessionOrigin: origin,
                  });
                  return of<ViewState>({ kind: 'error' });
                }),
                startWith<ViewState>({ kind: 'loading' })
              );
            })
          );
        }),
        catchError(error => {
          this.form.reset();
          this.errors.report(error, {
            feature: 'direct-chat-admin', operation: 'observePrivilege',
            fallbackMessage: 'Não foi possível confirmar a autorização administrativa.',
            sessionOrigin: origin,
          });
          return of<ViewState>({ kind: 'revoked' });
        }),
        startWith<ViewState>({ kind: 'revoked' })
      );
    }),
    startWith<ViewState>({ kind: 'revoked' }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  refresh(): void { this.commands$.next({ kind: 'load' }); }

  save(expectedRevision: number): void {
    if (this.form.invalid) return;
    const { mode, reason } = this.form.getRawValue();
    if (reason.trim().length < 8) return;
    this.commands$.next({ kind: 'save', change: { expectedRevision, mode, reason: reason.trim() } });
  }

  modeLabel(mode: DirectChatInitiationMode): string {
    return mode === 'paused' ? 'Novas conversas suspensas' : 'Amizade bilateral aceita';
  }
}
