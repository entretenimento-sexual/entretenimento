// src/app/layout/friend-management/friend-requests/friend-requests.component.spec.ts
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { ConfirmationDialogComponent } from 'src/app/shared/components-globais/confirmation-dialog/confirmation-dialog.component';
import * as A from 'src/app/store/actions/actions.interactions/actions.friends';
import { initialState } from 'src/app/store/states/states.interactions/friends.state';
import { selectCurrentUserUid } from 'src/app/store/selectors/selectors.user/user.selectors';
import { selectRequestsLoading } from 'src/app/store/selectors/selectors.interactions/friends/inbound.selectors';
import {
  selectCancelingOutboundRequestIds,
  selectOutboundRequestsLoading,
} from 'src/app/store/selectors/selectors.interactions/friends/outbound.selectors';
import {
  selectInboundRequestsCount,
  selectInboundRequestsRichVM,
  selectOutboundRequestsCount,
  selectOutboundRequestsRichVM,
} from 'src/app/store/selectors/selectors.interactions/friends';

import { FriendRequestsComponent } from './friend-requests.component';

describe('FriendRequestsComponent', () => {
  let fixture: ComponentFixture<FriendRequestsComponent>;
  let store: MockStore;

  const dialogOpen = vi.fn(() => ({
    afterClosed: () => of(true),
  }));

  beforeEach(async () => {
    vi.clearAllMocks();

    await TestBed.configureTestingModule({
      imports: [FriendRequestsComponent],
      providers: [
        provideMockStore({
          initialState: { interactions_friends: initialState },
          selectors: [
            { selector: selectCurrentUserUid, value: 'owner-1' },
            { selector: selectInboundRequestsRichVM, value: [] },
            { selector: selectOutboundRequestsRichVM, value: [] },
            { selector: selectInboundRequestsCount, value: 0 },
            { selector: selectOutboundRequestsCount, value: 0 },
            { selector: selectRequestsLoading, value: false },
            { selector: selectOutboundRequestsLoading, value: false },
            { selector: selectCancelingOutboundRequestIds, value: [] },
          ],
        }),
        {
          provide: MatDialog,
          useValue: { open: dialogOpen },
        },
      ],
    }).compileComponents();

    store = TestBed.inject(MockStore);
    fixture = TestBed.createComponent(FriendRequestsComponent);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('mantém cabeçalho enxuto sem resumo duplicado', () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent?.trim()).toBe(
      'Solicitações de amizade'
    );
    expect(element.querySelector('.friend-requests__summary')).toBeNull();
    expect(element.querySelector('.friend-requests__eyebrow')).toBeNull();
    expect(element.querySelector('.friend-requests')?.hasAttribute('aria-live')).toBe(
      false
    );
  });

  it('bloqueia somente após confirmação no diálogo da plataforma', async () => {
    const dispatch = vi.spyOn(store, 'dispatch');

    await fixture.componentInstance.blockUser({
      requesterUid: 'target-1',
      nickname: 'Perfil teste',
    });

    expect(dialogOpen).toHaveBeenCalledWith(
      ConfirmationDialogComponent,
      expect.objectContaining({
        data: expect.objectContaining({
          title: 'Bloquear usuário?',
          confirmLabel: 'Bloquear',
          tone: 'danger',
        }),
      })
    );
    expect(dispatch).toHaveBeenCalledWith(
      A.blockUser({ ownerUid: 'owner-1', targetUid: 'target-1' })
    );
  });
  it('propaga a instância observada nos três comandos terminais', async () => {
    const dispatch = vi.spyOn(store, 'dispatch');
    const incarnationId = '01234567-0000-4000-8000-000000000001';
    const req = { id: 'request', requesterUid: 'sender', targetUid: 'owner-1', incarnationId };
    await fixture.componentInstance.acceptRequest(req);
    fixture.componentInstance.declineRequest(req);
    fixture.componentInstance.cancelRequest(req);
    expect(dispatch).toHaveBeenCalledWith(A.acceptFriendRequest({
      requestId: req.id, requesterUid: req.requesterUid, targetUid: req.targetUid, incarnationId,
    }));
    expect(dispatch).toHaveBeenCalledWith(A.declineFriendRequest({ requestId: req.id, incarnationId }));
    expect(dispatch).toHaveBeenCalledWith(A.cancelFriendRequest({ requestId: req.id, incarnationId }));
  });
  it('não aceita uma solicitação destinada a outra conta', async () => {
    const dispatch = vi.spyOn(store, 'dispatch');
    await fixture.componentInstance.acceptRequest({ id: 'request', requesterUid: 'sender', targetUid: 'other' });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('apresenta verificação acessível e despacha consulta explícita, não mutação', () => {
    store.setState({ interactions_friends: { ...initialState, commandVerificationIds: ['request'] } });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="status"]')?.textContent).toContain('resultado ainda não confirmado');
    const dispatch = vi.spyOn(store, 'dispatch');
    const button = el.querySelector('section[aria-label="Solicitações aguardando confirmação"] button') as HTMLButtonElement;
    expect(button).toBeTruthy();
    button.click();
    expect(dispatch).toHaveBeenCalledWith(A.verifyFriendshipCommand({ requestId: 'request' }));
    const buttons = el.querySelectorAll<HTMLButtonElement>('section[aria-label="Solicitações aguardando confirmação"] button');
    expect(buttons[1].textContent).toContain('Revisar encerramento');
    buttons[1].click();
    expect(dispatch).toHaveBeenCalledWith(A.verifyFriendshipCommand({ requestId: 'request', review: true }));
  });

});
