import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { db } from '../../../firebaseApp';

const run = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

run('deleteDirectMessage — Firestore Emulator integration', () => {
  let invoke: (data: unknown, options: unknown) => Promise<any>;
  let cleanup: (() => void) | undefined;
  const prefix = `dm-delete-${randomUUID()}`;
  const actor = `${prefix}-actor`;
  const peer = `${prefix}-peer`;
  const chatId = `${prefix}-chat`;
  const chatRef = db.doc(`chats/${chatId}`);
  const message = (id: string) => chatRef.collection('messages').doc(id);
  const call = (uid: string, id: string) => invoke({
    data: { chatId, messageId: id },
    app: { appId: 'test-chat-app' },
    auth: { uid, token: { email_verified: true } },
  }, {});

  before(async () => {
    const firebaseFunctionsTest = require('firebase-functions-test');
    const testEnvironment = firebaseFunctionsTest({
      projectId: process.env.GCLOUD_PROJECT || 'demo-entretenimento',
    });
    cleanup = () => testEnvironment.cleanup();
    const { deleteDirectMessage } = require('./delete-direct-message.handler');
    invoke = testEnvironment.wrap(deleteDirectMessage);
    await chatRef.set({ participants: [actor, peer] });
  });

  after(async () => {
    await db.recursiveDelete(chatRef);
    cleanup?.();
  });

  it('rejeita exclusão de outra sessão sem alterar mensagem ou preview', async () => {
    const id = randomUUID();
    await message(id).set({ senderId: actor, content: 'original' });
    await chatRef.update({ lastMessage: { messageId: id, senderId: actor, content: 'original' } });
    const before = await Promise.all([message(id).get(), chatRef.get()]);
    for (const expectedActorUid of [peer, null, '', { uid: actor }]) {
      await assert.rejects(invoke({
        data: { chatId, messageId: id, expectedActorUid },
        app: { appId: 'test-chat-app' },
        auth: { uid: actor, token: { email_verified: true } },
      }, {}), { code: 'permission-denied' });
    }
    const after = await Promise.all([message(id).get(), chatRef.get()]);
    assert.deepEqual(after.map(snapshot => snapshot.data()), before.map(snapshot => snapshot.data()));
    assert.deepEqual(after.map(snapshot => snapshot.updateTime?.toMillis()),
      before.map(snapshot => snapshot.updateTime?.toMillis()));
    await invoke({
      data: { chatId, messageId: id, expectedActorUid: actor },
      app: { appId: 'test-chat-app' },
      auth: { uid: actor, token: { email_verified: true } },
    }, {});
    const deleted = await Promise.all([message(id).get(), chatRef.get()]);
    assert.equal(deleted[0].get('deleted'), true);
    assert.equal(deleted[1].get('lastMessage.deleted'), true);
    await call(actor, id);
    const retry = await Promise.all([message(id).get(), chatRef.get()]);
    assert.deepEqual(retry.map(snapshot => snapshot.updateTime?.toMillis()),
      deleted.map(snapshot => snapshot.updateTime?.toMillis()));
  });

  it('não altera preview de outra mensagem com mesmo texto', async () => {
    const oldId = randomUUID();
    const latestId = randomUUID();
    await message(oldId).set({ senderId: actor, content: 'igual', status: 'sent' });
    await message(latestId).set({ senderId: actor, content: 'igual', status: 'sent' });
    await chatRef.update({
      lastMessage: { messageId: latestId, senderId: actor, content: 'igual' },
    });
    await call(actor, oldId);
    assert.equal((await message(oldId).get()).data()?.deleted, true);
    const preview = (await chatRef.get()).data()?.lastMessage;
    assert.equal(preview.messageId, latestId);
    assert.equal(preview.content, 'igual');

    await call(actor, latestId);
    const updated = (await chatRef.get()).data()?.lastMessage;
    assert.equal(updated.messageId, latestId);
    assert.equal(updated.content, 'Mensagem apagada');
    assert.equal(updated.deleted, true);
    await call(actor, latestId);
    assert.equal((await chatRef.get()).data()?.lastMessage?.messageId, latestId);
  });

  it('autor pode apagar a própria mensagem após bloqueio, mas o outro participante não', async () => {
    const id = randomUUID();
    const blockRef = db.doc(`users/${peer}/blocks/${actor}`);
    await message(id).set({ senderId: actor, content: 'mensagem anterior', status: 'sent' });
    await blockRef.set({ isBlocked: true });
    try {
      await assert.rejects(call(peer, id), (error: any) =>
        String(error?.code ?? '').includes('permission-denied')
      );
      assert.equal((await message(id).get()).data()?.deleted, undefined);
      await call(actor, id);
      const deleted = (await message(id).get()).data();
      assert.equal(deleted?.deleted, true);
      assert.equal(deleted?.content, 'Mensagem apagada');
    } finally {
      await blockRef.delete();
    }
  });

  it('preserva preview legado sem messageId e bloqueia exclusão por terceiro', async () => {
    const id = randomUUID();
    await message(id).set({ senderId: actor, content: 'legado' });
    await chatRef.update({
      lastMessage: { senderId: actor, content: 'legado' },
    });
    await assert.rejects(call(peer, id), (error: any) =>
      String(error?.code ?? '').includes('permission-denied')
    );
    assert.equal((await message(id).get()).data()?.deleted, undefined);
    await call(actor, id);
    const preview = (await chatRef.get()).data()?.lastMessage;
    assert.equal(preview.content, 'legado');
    assert.equal(preview.messageId, undefined);
  });
  it('remove referência de vídeo e reações do documento e preview, inclusive em retry legado', async () => {
    const id = randomUUID();
    const reference = { ownerUid: actor, videoId: 'video', title: 'private title' };
    const data = {
      senderId: actor, senderUid: actor, content: 'Vídeo compartilhado',
      messageType: 'public_video', publicVideoReference: reference,
      reactionsByUser: { [peer]: '❤️' }, deleted: true,
    };
    await message(id).set(data);
    await chatRef.update({ lastMessage: { ...data, messageId: id } });
    await call(actor, id);
    const removed = (await message(id).get()).data()!;
    const preview = (await chatRef.get()).data()!.lastMessage;
    for (const row of [removed, preview]) {
      assert.equal(row.deleted, true);
      assert.equal(row.content, 'Mensagem apagada');
      assert.equal(row.messageType, 'text');
      assert.equal(row.publicVideoReference, undefined);
      assert.equal(row.reactionsByUser, undefined);
    }
    await call(actor, id);
    assert.deepEqual((await message(id).get()).data(), removed);
  });

  it('nega autoria contraditória e não revela existência a terceiro', async () => {
    const id = randomUUID();
    await message(id).set({ senderId: actor, senderUid: peer, content: 'conflicting' });
    await assert.rejects(call(actor, id), { code: 'permission-denied' });
    for (const candidate of [id, randomUUID()]) {
      await assert.rejects(call('outsider', candidate), { code: 'permission-denied' });
    }
    assert.equal((await message(id).get()).data()?.deleted, undefined);
  });
});
