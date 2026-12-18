import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  PhotoPublicationDoc,
  PhotoSyncCommit,
  PhotoSyncDependencies,
  canCommitPublishedPhotoSync,
  synchronizePublishedPhotoUpdate,
} from './sync-published-photo-on-private-update.use-case';

const OWNER_UID = 'owner-1';
const PHOTO_ID = 'photo-1';
const OLD_PRIVATE_PATH = `users/${OWNER_UID}/uploads/images/old.jpg`;
const NEW_PRIVATE_PATH = `users/${OWNER_UID}/uploads/images/new.jpg`;
const OLD_PUBLIC_PATH = `users/${OWNER_UID}/published/images/${PHOTO_ID}/old-version`;
const NEW_PUBLIC_PATH = `users/${OWNER_UID}/published/images/${PHOTO_ID}/new-version`;

interface HarnessOptions {
  publication?: PhotoPublicationDoc | null;
  copyResult?: string;
  copyError?: Error;
  now?: number;
  commitAccepted?: boolean;
}

function createHarness(options: HarnessOptions = {}) {
  const copyCalls: Array<{
    ownerUid: string;
    photoId: string;
    sourceStoragePath: string;
  }> = [];
  const commitCalls: PhotoSyncCommit[] = [];
  const deleteCalls: Array<{
    ownerUid: string;
    photoId: string;
    storagePath: string;
    reason: string;
  }> = [];
  const metricCalls: string[] = [];
  const logs: Array<{
    message: string;
    context: Record<string, unknown>;
  }> = [];
  const publication = Object.prototype.hasOwnProperty.call(options, 'publication')
    ? options.publication ?? null
    : {
      isPublished: true,
      sourceStoragePath: OLD_PRIVATE_PATH,
      publishedStoragePath: OLD_PUBLIC_PATH,
      moderationStatus: 'APPROVED',
    };

  const dependencies: PhotoSyncDependencies = {
    now: () => options.now ?? 123456,
    loadPublication: async () => publication,
    copyPublishedAsset: async (command) => {
      copyCalls.push(command);

      if (options.copyError) {
        throw options.copyError;
      }

      return options.copyResult ?? NEW_PUBLIC_PATH;
    },
    commitPatches: async (commit) => {
      commitCalls.push(commit);
      return options.commitAccepted ?? true;
    },
    deletePublishedAsset: async (command) => {
      deleteCalls.push(command);
      return true;
    },
    refreshMetrics: async (ownerUid) => {
      metricCalls.push(ownerUid);
    },
    logError: (message, context) => {
      logs.push({ message, context });
    },
  };

  return {
    dependencies,
    copyCalls,
    commitCalls,
    deleteCalls,
    metricCalls,
    logs,
  };
}

describe('synchronizePublishedPhotoUpdate', () => {
  it('substitui o ativo publicado e remove a versão anterior', async () => {
    const harness = createHarness();

    const result = await synchronizePublishedPhotoUpdate(
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        before: {
          path: OLD_PRIVATE_PATH,
          fileName: 'foto.jpg',
          alt: 'Foto do perfil',
        },
        after: {
          path: NEW_PRIVATE_PATH,
          fileName: 'foto.jpg',
          alt: 'Foto do perfil',
        },
      },
      harness.dependencies
    );

    assert.deepEqual(result, {
      status: 'synchronized',
      binaryChanged: true,
      metadataChanged: false,
      copiedAsset: true,
      moderationStatus: 'APPROVED',
    });
    assert.deepEqual(harness.copyCalls, [
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        sourceStoragePath: NEW_PRIVATE_PATH,
      },
    ]);
    assert.equal(harness.commitCalls.length, 1);
    assert.deepEqual(harness.commitCalls[0].publicationPatch, {
      updatedAt: 123456,
      sourceStoragePath: NEW_PRIVATE_PATH,
      publishedStoragePath: NEW_PUBLIC_PATH,
      assetVersion: 123456,
      moderationStatus: 'APPROVED',
      moderationReason: null,
      lastModeratedAt: null,
      moderatedBy: null,
      safetyScore: null,
      score: 0,
      scoreBreakdown: {
        rankingScore: 0,
        qualityScore: 0,
        engagementScore: 0,
        safetyScore: null,
      },
    });
    assert.deepEqual(harness.commitCalls[0].publicPhotoPatch, {
      ratingsCount: 0,
      ratingTotal: 0,
      ratingAverage: 0,
      alt: 'Foto do perfil',
      updatedAt: 123456,
      assetVersion: 123456,
      moderationStatus: 'APPROVED',
      moderationReason: null,
      safetyScore: null,
      score: 0,
      scoreBreakdown: {
        rankingScore: 0,
        qualityScore: 0,
        engagementScore: 0,
        safetyScore: null,
      },
    });
    assert.deepEqual(harness.deleteCalls, [
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        storagePath: OLD_PUBLIC_PATH,
        reason: 'sync-published-photo-replace-version',
      },
    ]);
    assert.deepEqual(harness.metricCalls, [OWNER_UID]);
  });

  it('atualiza apenas metadados sem copiar ou excluir arquivos', async () => {
    const harness = createHarness();

    const result = await synchronizePublishedPhotoUpdate(
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        before: {
          path: OLD_PRIVATE_PATH,
          fileName: 'foto.jpg',
          alt: 'Legenda antiga',
        },
        after: {
          path: OLD_PRIVATE_PATH,
          fileName: 'foto.jpg',
          alt: 'Legenda nova',
        },
      },
      harness.dependencies
    );

    assert.deepEqual(result, {
      status: 'synchronized',
      binaryChanged: false,
      metadataChanged: true,
      copiedAsset: false,
      moderationStatus: 'APPROVED',
    });
    assert.equal(harness.copyCalls.length, 0);
    assert.equal(harness.deleteCalls.length, 0);
    assert.deepEqual(harness.commitCalls, [
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        expectedPrivateSourceStoragePath: OLD_PRIVATE_PATH,
        expectedPublicationSourceStoragePath: OLD_PRIVATE_PATH,
        expectedPublishedStoragePath: OLD_PUBLIC_PATH,
        publicationPatch: {
          updatedAt: 123456,
        },
        publicPhotoPatch: {
          alt: 'Legenda nova',
          updatedAt: 123456,
        },
      },
    ]);
    assert.equal(harness.metricCalls.length, 0);
  });

  it('trata retry já sincronizado como operação idempotente', async () => {
    const harness = createHarness({
      publication: {
        isPublished: true,
        sourceStoragePath: NEW_PRIVATE_PATH,
        publishedStoragePath: NEW_PUBLIC_PATH,
        assetVersion: 123456,
        moderationStatus: 'APPROVED',
      },
    });

    const result = await synchronizePublishedPhotoUpdate(
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        before: {
          path: OLD_PRIVATE_PATH,
          fileName: 'foto.jpg',
        },
        after: {
          path: NEW_PRIVATE_PATH,
          fileName: 'foto.jpg',
        },
      },
      harness.dependencies
    );

    assert.deepEqual(result, {
      status: 'already-synchronized',
      binaryChanged: true,
      metadataChanged: false,
      copiedAsset: false,
      moderationStatus: 'APPROVED',
    });
    assert.equal(harness.copyCalls.length, 0);
    assert.equal(harness.commitCalls.length, 0);
    assert.equal(harness.deleteCalls.length, 0);
    assert.equal(harness.metricCalls.length, 0);
  });

  it('não substitui mídia publicada enquanto a foto está em quarentena', async () => {
    const harness = createHarness({
      publication: {
        isPublished: true,
        sourceStoragePath: OLD_PRIVATE_PATH,
        publishedStoragePath: OLD_PUBLIC_PATH,
        moderationStatus: 'FLAGGED',
      },
    });

    const result = await synchronizePublishedPhotoUpdate(
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        before: {
          path: OLD_PRIVATE_PATH,
          fileName: 'foto.jpg',
        },
        after: {
          path: NEW_PRIVATE_PATH,
          fileName: 'foto-editada.jpg',
        },
      },
      harness.dependencies
    );

    assert.deepEqual(result, { status: 'ignored-quarantined' });
    assert.equal(harness.copyCalls.length, 0);
    assert.equal(harness.commitCalls.length, 0);
    assert.equal(harness.deleteCalls.length, 0);
    assert.equal(harness.metricCalls.length, 0);
  });

  it('também congela a foto quando existe estado restrito de moderação', async () => {
    const harness = createHarness({
      publication: {
        isPublished: true,
        sourceStoragePath: OLD_PRIVATE_PATH,
        publishedStoragePath: OLD_PUBLIC_PATH,
        moderationStatus: 'PENDING_REVIEW',
      },
    });

    const result = await synchronizePublishedPhotoUpdate(
      {
        ownerUid: OWNER_UID,
        photoId: PHOTO_ID,
        before: {
          path: OLD_PRIVATE_PATH,
          fileName: 'foto.jpg',
        },
        after: {
          path: NEW_PRIVATE_PATH,
          fileName: 'foto-editada.jpg',
        },
      },
      harness.dependencies
    );

    assert.deepEqual(result, { status: 'ignored-quarantined' });
    assert.equal(harness.copyCalls.length, 0);
    assert.equal(harness.commitCalls.length, 0);
    assert.equal(harness.deleteCalls.length, 0);
    assert.equal(harness.metricCalls.length, 0);
  });

  it('interrompe sem gravar quando o arquivo privado não existe', async () => {
    const missingFileError = new Error(
      'O arquivo privado da foto não foi encontrado.'
    );
    const harness = createHarness({ copyError: missingFileError });

    await assert.rejects(
      () =>
        synchronizePublishedPhotoUpdate(
          {
            ownerUid: OWNER_UID,
            photoId: PHOTO_ID,
            before: {
              path: OLD_PRIVATE_PATH,
              fileName: 'foto.jpg',
            },
            after: {
              path: NEW_PRIVATE_PATH,
              fileName: 'foto.jpg',
            },
          },
          harness.dependencies
        ),
      missingFileError
    );

    assert.equal(harness.copyCalls.length, 1);
    assert.equal(harness.commitCalls.length, 0);
    assert.equal(harness.deleteCalls.length, 0);
    assert.equal(harness.metricCalls.length, 0);
  });
});

describe('Firestore transaction guard for published photo sync', () => {
  const currentPublication: PhotoPublicationDoc = {
    isPublished: true,
    sourceStoragePath: OLD_PRIVATE_PATH,
    publishedStoragePath: OLD_PUBLIC_PATH,
    moderationStatus: 'APPROVED',
  };
  const commit: PhotoSyncCommit = {
    ownerUid: OWNER_UID,
    photoId: PHOTO_ID,
    publicationPatch: {},
    publicPhotoPatch: {},
    expectedPrivateSourceStoragePath: NEW_PRIVATE_PATH,
    expectedPublicationSourceStoragePath: OLD_PRIVATE_PATH,
    expectedPublishedStoragePath: OLD_PUBLIC_PATH,
  };
  it('aceita apenas upload e versão publicados ainda vigentes', () => {
    assert.equal(canCommitPublishedPhotoSync(commit,
      { path: NEW_PRIVATE_PATH }, currentPublication), true);
  });
  it('falha fechado se outro upload ou publicação substituir a versão', () => {
    assert.equal(canCommitPublishedPhotoSync(commit,
      { path: OLD_PRIVATE_PATH }, currentPublication), false);
    assert.equal(canCommitPublishedPhotoSync(commit,
      { path: NEW_PRIVATE_PATH }, {
        ...currentPublication, publishedStoragePath: NEW_PUBLIC_PATH,
      }), false);
    assert.equal(canCommitPublishedPhotoSync(commit,
      { path: NEW_PRIVATE_PATH }, {
        ...currentPublication, sourceStoragePath: NEW_PRIVATE_PATH,
      }), false);
  });
  it('não contorna exclusão, quarantine ou ausência de documento', () => {
    assert.equal(canCommitPublishedPhotoSync(commit, null, currentPublication), false);
    assert.equal(canCommitPublishedPhotoSync(commit, { path: NEW_PRIVATE_PATH }, null), false);
    assert.equal(canCommitPublishedPhotoSync(commit, { path: NEW_PRIVATE_PATH },
      { ...currentPublication, isPublished: false }), false);
    assert.equal(canCommitPublishedPhotoSync(commit, { path: NEW_PRIVATE_PATH },
      { ...currentPublication, moderationStatus: 'FLAGGED' }), false);
  });
});

describe('stale trigger cleanup', () => {
  it('descarta apenas a versão recém-copiada, nunca a versão válida existente', async () => {
    const harness = createHarness({ commitAccepted: false });
    const result = await synchronizePublishedPhotoUpdate({
      ownerUid: OWNER_UID,
      photoId: PHOTO_ID,
      before: { path: OLD_PRIVATE_PATH },
      after: { path: NEW_PRIVATE_PATH },
    }, harness.dependencies);
    assert.deepEqual(result, { status: 'ignored-stale-update' });
    assert.equal(harness.copyCalls.length, 1);
    assert.deepEqual(harness.deleteCalls, [{
      ownerUid: OWNER_UID,
      photoId: PHOTO_ID,
      storagePath: NEW_PUBLIC_PATH,
      reason: 'sync-published-photo-stale-event',
    }]);
    assert.equal(harness.metricCalls.length, 0);
  });

  it('metadados antigos não sobrescrevem o documento atual', async () => {
    const harness = createHarness({ commitAccepted: false });
    const result = await synchronizePublishedPhotoUpdate({
      ownerUid: OWNER_UID,
      photoId: PHOTO_ID,
      before: { path: OLD_PRIVATE_PATH, alt: 'antiga' },
      after: { path: OLD_PRIVATE_PATH, alt: 'nova' },
    }, harness.dependencies);
    assert.deepEqual(result, { status: 'ignored-stale-update' });
    assert.equal(harness.copyCalls.length, 0);
    assert.equal(harness.deleteCalls.length, 0);
  });
});
