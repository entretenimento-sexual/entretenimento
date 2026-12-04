import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { DIRECT_MESSAGE_RATE_LIMIT_ACTION, DIRECT_MESSAGE_RATE_LIMIT_CONFIG } from '../domain/direct-message.policy';
import { BACKEND_RATE_LIMIT_COLLECTION } from '../../../shared/security/backend-rate-limit.service';
import { db } from '../../../firebaseApp';
import { TERMS_ACCEPTANCE_VERSION, ADULT_CONSENT_VERSION } from '../../../compliance/platform-legal.constants';

const emulatorConfigured = !!process.env.FIRESTORE_EMULATOR_HOST;
const run = emulatorConfigured ? describe : describe.skip;

run('sendDirectMessage — Firestore Emulator transactional integration', () => {
  let invoke: (data: unknown, options: unknown) => Promise<any>;
  let cleanup: (() => void) | undefined;
  const prefix = `dm-integration-${randomUUID()}`;
  const actorUid = `${prefix}-a`;
  const targetUid = `${prefix}-b`;
  const chatId = `${prefix}-chat`;
  const quotaRef = (uid: string) => db.collection(BACKEND_RATE_LIMIT_COLLECTION).doc(
    'backend-rate-limit__' + createHash('sha256').update(`${DIRECT_MESSAGE_RATE_LIMIT_ACTION}:${uid}`).digest('hex')
  );

  before(async () => {
    const firebaseFunctionsTest = require('firebase-functions-test');
    const testEnvironment = firebaseFunctionsTest({
      projectId: process.env.GCLOUD_PROJECT || 'demo-entretenimento',
    });
    cleanup = () => testEnvironment.cleanup();
    const { sendDirectMessage } = require('./send-direct-message.handler');
    invoke = testEnvironment.wrap(sendDirectMessage);
    const profile = (uid: string) => ({
      uid,
      nickname: uid,
      accountStatus: 'active',
      profileCompleted: true,
      acceptedTerms: {
        accepted: true,
        version: TERMS_ACCEPTANCE_VERSION,
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      },
      adultConsent: { accepted: true, version: ADULT_CONSENT_VERSION },
    });
    await Promise.all([
      db.doc(`users/${actorUid}`).set(profile(actorUid)),
      db.doc(`users/${targetUid}`).set(profile(targetUid)),
      db.doc(`users/${actorUid}/friends/${targetUid}`).set({ accepted: true }),
      db.doc(`users/${targetUid}/friends/${actorUid}`).set({ accepted: true }),
      db.doc(`chats/${chatId}`).set({
        participants: [actorUid, targetUid],
        conversationType: 'direct',
        conversationStatus: 'active',
      }),
    ]);
  });

  after(async () => {
    await db.recursiveDelete(db.doc(`chats/${chatId}`));
    await db.recursiveDelete(db.doc(`users/${actorUid}`));
    await db.recursiveDelete(db.doc(`users/${targetUid}`));
    await Promise.all([quotaRef(actorUid).delete(), quotaRef(targetUid).delete()]);
    cleanup?.();
  });

  const send = (content: string, clientRequestId: string) =>
    invoke({
      data: { chatId, content, clientRequestId },
      app: { appId: 'test-chat-app' },
      auth: { uid: actorUid, token: { email_verified: true } },
    }, {});

  it('deduplica duas chamadas simultâneas com o mesmo requestId', async () => {
    const id = randomUUID();
    const results = await Promise.all([
      send('mensagem concorrente', id),
      send('mensagem concorrente', id),
    ]);
    assert.equal(results[0].messageId, results[1].messageId);
    assert.equal(
      results.filter((item: any) => item.deduplicated === false).length,
      1
    );
    const messages = await db.collection(`chats/${chatId}/messages`).get();
    assert.equal(messages.size, 1);
    const chat = await db.doc(`chats/${chatId}`).get();
    assert.equal(chat.data()?.lastMessage?.content, 'mensagem concorrente');
    assert.equal(chat.data()?.lastMessage?.messageId, results[0].messageId);
    assert.equal(chat.data()?.timestamp?.toMillis(), chat.data()?.lastMessageAt?.toMillis());
    assert.equal(chat.data()?.timestamp?.toMillis(), chat.data()?.lastMessage?.timestamp?.toMillis());
  });

  it('rejeita intenção de outra sessão sem gravar mensagem, preview ou quota', async () => {
    const id = randomUUID();
    const chatRef = db.doc(`chats/${chatId}`);
    const before = await Promise.all([
      chatRef.get(), quotaRef(actorUid).get(), quotaRef(targetUid).get(),
    ]);

    for (const expectedActorUid of [actorUid, null, '', { uid: targetUid }]) {
      await assert.rejects(invoke({
        data: { chatId, content: 'intenção da sessão anterior', clientRequestId: id, expectedActorUid },
        app: { appId: 'test-chat-app' },
        auth: { uid: targetUid, token: { email_verified: true } },
      }, {}), { code: 'permission-denied' });
    }

    const after = await Promise.all([
      chatRef.get(), quotaRef(actorUid).get(), quotaRef(targetUid).get(),
    ]);
    assert.deepEqual(after.map(snapshot => snapshot.data()), before.map(snapshot => snapshot.data()));
    assert.deepEqual(after.map(snapshot => snapshot.updateTime?.toMillis()),
      before.map(snapshot => snapshot.updateTime?.toMillis()));
    assert.equal((await chatRef.collection('messages').where('clientRequestId', '==', id).get()).empty, true);
  });

  it('preserva idempotência entre envio vinculado à sessão e retry de cliente anterior', async () => {
    const id = randomUUID();
    const content = 'envio vinculado';
    const first = await invoke({
      data: { chatId, content, clientRequestId: id, expectedActorUid: actorUid },
      app: { appId: 'test-chat-app' },
      auth: { uid: actorUid, token: { email_verified: true } },
    }, {});
    const retry = await send(content, id);
    assert.equal(first.deduplicated, false);
    assert.equal(retry.deduplicated, true);
    assert.equal(first.messageId, retry.messageId);
    const stored = await db.doc(`chats/${chatId}/messages/${first.messageId}`).get();
    assert.equal(stored.get('senderId'), actorUid);
    assert.equal(stored.get('expectedActorUid'), undefined);
  });

  it('deduplica retry sequencial da mesma intenção sem alterar preview', async () => {
    const id = randomUUID();
    const first = await send('mensagem com confirmação perdida', id);
    const before = (await db.doc(`chats/${chatId}`).get()).data()?.lastMessage;
    const second = await send('mensagem com confirmação perdida', id);
    const after = (await db.doc(`chats/${chatId}`).get()).data()?.lastMessage;

    assert.equal(first.deduplicated, false);
    assert.equal(second.deduplicated, true);
    assert.equal(first.messageId, second.messageId);
    assert.deepEqual(after, before);
    const messages = await db.collection(`chats/${chatId}/messages`)
      .where('clientRequestId', '==', id).get();
    assert.equal(messages.size, 1);
  });

  it('retry antigo não substitui o preview de mensagem posterior', async () => {
    const oldId = randomUUID();
    const newId = randomUUID();
    const original = await send('mensagem anterior', oldId);
    const newer = await send('mensagem posterior', newId);
    const beforeRetry = (await db.doc(`chats/${chatId}`).get()).data();
    const previewBefore = beforeRetry?.lastMessage;
    const retry = await send('mensagem anterior', oldId);
    const afterRetry = (await db.doc(`chats/${chatId}`).get()).data();
    const previewAfter = afterRetry?.lastMessage;
    assert.equal(afterRetry?.timestamp?.toMillis(), beforeRetry?.timestamp?.toMillis());

    assert.equal(retry.deduplicated, true);
    assert.equal(retry.messageId, original.messageId);
    assert.notEqual(retry.messageId, newer.messageId);
    assert.deepEqual(previewAfter, previewBefore);
    assert.equal(previewAfter?.messageId, newer.messageId);
    const messages = await db.collection(`chats/${chatId}/messages`)
      .where('clientRequestId', '==', oldId).get();
    assert.equal(messages.size, 1);
  });

  it('isola o mesmo requestId por remetente dentro da mesma conversa', async () => {
    const id = randomUUID();
    const fromTarget = (content: string) => invoke({
      data: { chatId, content, clientRequestId: id },
      app: { appId: 'test-chat-app' },
      auth: { uid: targetUid, token: { email_verified: true } },
    }, {});
    const [actor, target] = await Promise.all([
      send('enviado pelo primeiro participante', id),
      fromTarget('enviado pelo segundo participante'),
    ]);
    assert.notEqual(actor.messageId, target.messageId);
    assert.equal(actor.deduplicated, false);
    assert.equal(target.deduplicated, false);
    const [actorDoc, targetDoc] = await Promise.all([
      db.doc(`chats/${chatId}/messages/${actor.messageId}`).get(),
      db.doc(`chats/${chatId}/messages/${target.messageId}`).get(),
    ]);
    assert.equal(actorDoc.data()?.senderId, actorUid);
    assert.equal(targetDoc.data()?.senderId, targetUid);
  });

  it('retry confirmado não altera timestamps nem cria novos efeitos persistidos', async () => {
    const id = randomUUID();
    const first = await send('enviado uma única vez', id);
    const chatRef = db.doc(`chats/${chatId}`);
    const messageRef = db.doc(`chats/${chatId}/messages/${first.messageId}`);
    const [chatBefore, messageBefore] = await Promise.all([
      chatRef.get(), messageRef.get(),
    ]);
    const repeated = await send('enviado uma única vez', id);
    const [chatAfter, messageAfter] = await Promise.all([
      chatRef.get(), messageRef.get(),
    ]);

    assert.equal(repeated.deduplicated, true);
    assert.equal(repeated.messageId, first.messageId);
    assert.equal(chatAfter.updateTime?.toMillis(), chatBefore.updateTime?.toMillis());
    assert.equal(messageAfter.updateTime?.toMillis(), messageBefore.updateTime?.toMillis());
    assert.deepEqual(chatAfter.data()?.lastMessage, chatBefore.data()?.lastMessage);
    const occurrences = await chatRef.collection('messages')
      .where('clientRequestId', '==', id).get();
    assert.equal(occurrences.size, 1);
  });

  it('rejeita reutilização do requestId com conteúdo divergente', async () => {
    const id = randomUUID();
    await send('conteúdo original', id);
    await assert.rejects(send('conteúdo alterado', id), (error: any) =>
      String(error?.code ?? '').includes('already-exists')
    );
  });

  it('mantém preview coerente sob envios concorrentes com IDs diferentes', async () => {
    const first = randomUUID();
    const second = randomUUID();
    const [a, b] = await Promise.all([
      send('concorrente A', first),
      send('concorrente B', second),
    ]);
    assert.notEqual(a.messageId, b.messageId);
    assert.equal(a.deduplicated, false);
    assert.equal(b.deduplicated, false);

    const [messages, chat] = await Promise.all([
      db.collection(`chats/${chatId}/messages`).get(),
      db.doc(`chats/${chatId}`).get(),
    ]);
    const ids = new Set(messages.docs.map((doc) => doc.id));
    assert.ok(ids.has(a.messageId));
    assert.ok(ids.has(b.messageId));
    const preview = chat.data()?.lastMessage;
    assert.ok(['concorrente A', 'concorrente B'].includes(preview?.content));
    assert.equal(preview?.senderId, actorUid);
    assert.ok([a.messageId, b.messageId].includes(preview?.messageId));
  });

  it('impede novo envio depois de bloqueio bilateral confirmado', async () => {
    const blockRef = db.doc(`users/${targetUid}/blocks/${actorUid}`);
    await blockRef.set({ isBlocked: true });
    try {
      const id = randomUUID();
      await assert.rejects(send('bloqueado', id), (error: any) =>
        String(error?.code ?? '').includes('permission-denied')
      );
      const messages = await db.collection(`chats/${chatId}/messages`)
        .where('clientRequestId', '==', id).get();
      assert.equal(messages.size, 0);
    } finally {
      await blockRef.delete();
    }
  });

  it('restaura envio após desbloqueio sem recriar chat ou duplicar histórico', async () => {
    const chatRef = db.doc(`chats/${chatId}`);
    const blockRef = db.doc(`users/${actorUid}/blocks/${targetUid}`);
    const before = await send('antes do bloqueio', randomUUID());
    const originalChat = await chatRef.get();
    const deniedId = randomUUID();

    await blockRef.set({ isBlocked: true });
    try {
      await assert.rejects(send('não deve ser enviada', deniedId), (error: any) =>
        String(error?.code ?? '').includes('permission-denied')
      );
      assert.equal((await chatRef.get()).id, originalChat.id);
      assert.equal((await db.doc(`chats/${chatId}/messages/${before.messageId}`).get()).exists, true);
    } finally {
      await blockRef.delete();
    }

    const after = await send('após desbloqueio', randomUUID());
    assert.equal(after.chatId, chatId);
    assert.notEqual(after.messageId, before.messageId);
    assert.equal(after.deduplicated, false);

    const [oldMessage, newMessage, deniedMessages, chats] = await Promise.all([
      db.doc(`chats/${chatId}/messages/${before.messageId}`).get(),
      db.doc(`chats/${chatId}/messages/${after.messageId}`).get(),
      db.collection(`chats/${chatId}/messages`).where('clientRequestId', '==', deniedId).get(),
      chatRef.get(),
    ]);
    assert.equal(oldMessage.exists, true);
    assert.equal(newMessage.exists, true);
    assert.equal(deniedMessages.empty, true);
    assert.equal(chats.data()?.lastMessage?.messageId, after.messageId);
  });

  it('projeção disponível obsoleta não contorna bloqueio ou amizade revogada', async () => {
    const leftAccess = db.doc(`direct_chat_access/${actorUid}/peers/${targetUid}`);
    const rightAccess = db.doc(`direct_chat_access/${targetUid}/peers/${actorUid}`);
    const blocked = db.doc(`users/${targetUid}/blocks/${actorUid}`);
    const friend = db.doc(`users/${targetUid}/friends/${actorUid}`);
    const stale = { available: true, version: 1 };
    await Promise.all([leftAccess.set(stale), rightAccess.set(stale)]);
    try {
      await blocked.set({ isBlocked: true });
      const blockedId = randomUUID();
      await assert.rejects(send('projeção obsoleta com bloqueio', blockedId), (error: any) =>
        String(error?.code ?? '').includes('permission-denied')
      );
      assert.equal((await db.collection(`chats/${chatId}/messages`)
        .where('clientRequestId', '==', blockedId).get()).empty, true);

      await blocked.delete();
      await friend.delete();
      const revokedId = randomUUID();
      await assert.rejects(send('projeção obsoleta sem amizade', revokedId), (error: any) =>
        String(error?.code ?? '').includes('failed-precondition')
      );
      assert.equal((await db.collection(`chats/${chatId}/messages`)
        .where('clientRequestId', '==', revokedId).get()).empty, true);
    } finally {
      await Promise.all([
        blocked.delete(),
        friend.set({ accepted: true }),
        leftAccess.delete(),
        rightAccess.delete(),
      ]);
    }
  });

  it('impede novo envio depois de suspensão confirmada', async () => {
    const actorRef = db.doc(`users/${actorUid}`);
    await actorRef.update({ accountStatus: 'suspended' });
    try {
      const id = randomUUID();
      await assert.rejects(send('suspenso', id), (error: any) =>
        ['permission-denied', 'failed-precondition'].some((code) =>
          String(error?.code ?? '').includes(code)
        )
      );
      const messages = await db.collection(`chats/${chatId}/messages`)
        .where('clientRequestId', '==', id).get();
      assert.equal(messages.size, 0);
    } finally {
      await actorRef.update({ accountStatus: 'active' });
    }
  });

  /**
   * Pausa a primeira tentativa antes das leituras da transação.
   * A revogação é confirmada enquanto o envio está pendente e antes
   * de adquirir locks sobre os documentos de autorização.
   * Firestore pode usar locks pessimistas: pausar após ler e tentar
   * atualizar o mesmo documento criaria um impasse artificial.
   */
  async function assertRevocationWinsRace(
    label: string,
    revoke: () => Promise<unknown>,
    restore: () => Promise<unknown>,
    acceptedErrors: string[]
  ): Promise<void> {
    const id = randomUUID();
    const chatRef = db.doc(`chats/${chatId}`);
    const previewBefore = (await chatRef.get()).data()?.lastMessage;
    const originalRunTransaction = db.runTransaction.bind(db);
    let signalPaused!: () => void;
    let releaseCommit!: () => void;
    let intercepted = false;
    const paused = new Promise<void>((resolve) => { signalPaused = resolve; });
    const released = new Promise<void>((resolve) => { releaseCommit = resolve; });

    (db as any).runTransaction = (callback: any, options?: any) =>
      originalRunTransaction(async (transaction) => {
        if (!intercepted) {
          intercepted = true;
          signalPaused();
          await released;
        }
        return callback(transaction);
      }, options);

    try {
      const attemptedSend = send(label, id);
      // Anexa a rejeição imediatamente para evitar unhandled rejection.
      const settled = attemptedSend.then(
        (value: any) => ({ value, error: null }),
        (error: any) => ({ value: null, error })
      );
      await paused;
      await revoke();
      releaseCommit();
      const outcome = await settled;
      assert.ok(outcome.error, 'envio deveria falhar após revogação');
      assert.ok(
        acceptedErrors.some((code) =>
          String(outcome.error?.code ?? '').includes(code)
        ),
        `erro inesperado: ${String(outcome.error?.code)}`
      );
      const [messages, chat] = await Promise.all([
        db.collection(`chats/${chatId}/messages`)
          .where('clientRequestId', '==', id).get(),
        chatRef.get(),
      ]);
      assert.equal(messages.size, 0, 'revogação não pode criar mensagem');
      assert.deepEqual(
        chat.data()?.lastMessage,
        previewBefore,
        'envio rejeitado não deve modificar o preview'
      );
    } finally {
      releaseCommit();
      (db as any).runTransaction = originalRunTransaction;
      await restore();
    }
  }

  it('confirma bloqueio antes da leitura transacional pendente', async () => {
    const ref = db.doc(`users/${targetUid}/blocks/${actorUid}`);
    await assertRevocationWinsRace(
      'corrida-bloqueio',
      () => ref.set({ isBlocked: true }),
      () => ref.delete(),
      ['permission-denied']
    );
  });

  it('confirma suspensão antes da leitura transacional pendente', async () => {
    const ref = db.doc(`users/${actorUid}`);
    await assertRevocationWinsRace(
      'corrida-suspensão',
      () => ref.update({ accountStatus: 'suspended' }),
      () => ref.update({ accountStatus: 'active' }),
      ['permission-denied', 'failed-precondition']
    );
  });

  it('remove conexão antes da leitura transacional pendente', async () => {
    const ref = db.doc(`users/${targetUid}/friends/${actorUid}`);
    await assertRevocationWinsRace(
      'corrida-amizade',
      () => ref.delete(),
      () => ref.set({ accepted: true }),
      ['failed-precondition']
    );
  });

  it('retoma envio na mesma conversa após restaurar amizade bilateral', async () => {
    const friendRef = db.doc(`users/${targetUid}/friends/${actorUid}`);
    const chatRef = db.doc(`chats/${chatId}`);
    const before = await send('antes de desfazer amizade', randomUUID());
    const rejectedRequestId = randomUUID();
    await friendRef.delete();
    try {
      await assert.rejects(send('envio após desfazer amizade', rejectedRequestId),
        (error: any) => String(error?.code ?? '').includes('failed-precondition'));
      assert.equal((await chatRef.get()).exists, true);
      assert.equal((await db.doc(`chats/${chatId}/messages/${before.messageId}`).get()).exists, true);
      assert.equal((await db.collection(`chats/${chatId}/messages`)
        .where('clientRequestId', '==', rejectedRequestId).get()).empty, true);
    } finally {
      await friendRef.set({ accepted: true });
    }
    const after = await send('depois de restaurar amizade', randomUUID());
    assert.equal(after.chatId, chatId);
    assert.notEqual(after.messageId, before.messageId);
    assert.equal((await db.doc(`chats/${chatId}/messages/${before.messageId}`).get()).exists, true);
    assert.equal((await db.doc(`chats/${chatId}/messages/${after.messageId}`).get()).exists, true);
  });

  it('preserva endereço digitado na mensagem sem anexar o e-mail da conta', async () => {
    const email = 'titular+qa@example.test';
    const chat = db.doc(`chats/${chatId}`);
    await db.doc(`users/${actorUid}`).update({ email });

    const ordinary = await send('Olá', randomUUID());
    const ordinaryMessage = await chat.collection('messages').doc(ordinary.messageId).get();
    assert.ok(!JSON.stringify(ordinaryMessage.data()).includes(email));
    assert.ok(!JSON.stringify((await chat.get()).data()?.lastMessage).includes(email));

    const content = `Contato ${email}`;
    const sent = await send(content, randomUUID());
    const typedMessage = await chat.collection('messages').doc(sent.messageId).get();
    assert.equal(typedMessage.get('content'), content);
    assert.equal(typedMessage.get('email'), undefined);
  });

  it('deduplicates confirmed retry even when new-message quota is exhausted', async () => {
    const id = randomUUID();
    const first = await send('quota retry', id);
    const ref = quotaRef(actorUid);
    const original = (await ref.get()).data();
    const now = Date.now();
    const exhausted = {
      burstWindowStartedAt: now,
      burstCount: DIRECT_MESSAGE_RATE_LIMIT_CONFIG.burstMax,
      sustainedWindowStartedAt: now,
      sustainedCount: DIRECT_MESSAGE_RATE_LIMIT_CONFIG.sustainedMax,
    };
    await ref.set(exhausted);
    try {
      const retry = await send('quota retry', id);
      assert.equal(retry.messageId, first.messageId);
      assert.equal(retry.deduplicated, true);
      assert.deepEqual((await ref.get()).data(), exhausted);
      const rejectedId = randomUUID();
      await assert.rejects(send('new message over quota', rejectedId), { code: 'resource-exhausted' });
      const rejectedMessages = await db.collection(`chats/${chatId}/messages`)
        .where('clientRequestId', '==', rejectedId).get();
      assert.equal(rejectedMessages.empty, true);
      assert.deepEqual((await ref.get()).data(), exhausted);
    } finally {
      if (original) await ref.set(original); else await ref.delete();
    }
  });

  it('nega envio quando a amizade bilateral é removida', async () => {
    await db.doc(`users/${targetUid}/friends/${actorUid}`).delete();
    await assert.rejects(send('não autorizado', randomUUID()), (error: any) =>
      String(error?.code ?? '').includes('failed-precondition')
    );
  });
});
