import type { FriendRequest } from 'src/app/core/interfaces/friendship/friend-request.interface';
import * as A from '../../actions/actions.interactions/actions.friends';
import { initialState } from '../../states/states.interactions/friends.state';
import { friendsReducer } from './friends.reducer';

describe('Friend requests / proteção da instância no estado', () => {
  const legacy: FriendRequest & { id: string } = {
    id: 'request', requesterUid: 'sender', targetUid: 'receiver', status: 'pending', createdAt: 1,
  };
  const old = { ...legacy, incarnationId: '01234567-0000-4000-8000-000000000001' };
  const fresh = { ...legacy, incarnationId: '01234567-0000-4000-8000-000000000002', createdAt: 2 };
  const unrelated = { ...fresh, id: 'other' };

  for (const { success, list } of [
    { success: A.acceptFriendRequestSuccess, list: 'requests' },
    { success: A.declineFriendRequestSuccess, list: 'requests' },
    { success: A.cancelFriendRequestSuccess, list: 'outboundRequests' },
  ] as const) {
    it('remove somente a instância correspondente: ' + list + ' / ' + success.type, () => {
      const action = success({ requestId: old.id, incarnationId: old.incarnationId });
      expect(friendsReducer({ ...initialState, [list]: [old, unrelated] }, action)[list]).toEqual([unrelated]);
      expect(friendsReducer({ ...initialState, [list]: [fresh, unrelated] }, action)[list]).toEqual([fresh, unrelated]);
      expect(friendsReducer({ ...initialState, [list]: [legacy] }, action)[list]).toEqual([legacy]);
    });
    it('preserva instâncias versionadas diante de resposta legada: ' + success.type, () => {
      const action = success({ requestId: legacy.id });
      expect(friendsReducer({ ...initialState, [list]: [legacy] }, action)[list]).toEqual([]);
      expect(friendsReducer({ ...initialState, [list]: [fresh] }, action)[list]).toEqual([fresh]);
    });
  }
  it('mantém verificação sem comprovante e limpa apenas a confirmação correspondente', () => {
    let state = friendsReducer(initialState, A.friendshipCommandVerificationRequired({ requestId: 'a' }));
    state = friendsReducer(state, A.friendshipCommandVerificationRequired({ requestId: 'b' }));
    state = friendsReducer(state, A.friendshipCommandVerificationStarted({ requestId: 'a' }));
    expect(state.checkingCommandVerificationIds).toEqual(['a']);
    state = friendsReducer(state, A.friendshipCommandVerificationFinished({ requestId: 'a', confirmed: false }));
    expect(state.commandVerificationIds).toEqual(['a', 'b']);
    expect(state.checkingCommandVerificationIds).toEqual([]);
    state = friendsReducer(state, A.friendshipCommandVerificationFinished({ requestId: 'a', confirmed: true }));
    expect(state.commandVerificationIds).toEqual(['b']);
    state = friendsReducer(state, A.resetFriendshipCommandVerification());
    expect(state.commandVerificationIds).toEqual([]);
  });

});
