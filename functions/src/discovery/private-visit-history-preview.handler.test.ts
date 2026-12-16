import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getPrivateVisitHistory, recordPrivateProfileVisit, clearPrivateVisitHistory
} from './private-visit-history-preview.handler';

test('preview endpoints refuse storage operations outside Functions Emulator', async () => {
  assert.notEqual(process.env.FUNCTIONS_EMULATOR, 'true');
  for (const callable of [getPrivateVisitHistory, recordPrivateProfileVisit, clearPrivateVisitHistory]) {
    await assert.rejects(callable.run({
      auth: { uid: 'viewer', token: {} }, app: { appId: 'synthetic-test' }, data: { expectedUid: 'viewer' }
    } as Parameters<typeof callable.run>[0]), { code: 'unimplemented' });
  }
});
