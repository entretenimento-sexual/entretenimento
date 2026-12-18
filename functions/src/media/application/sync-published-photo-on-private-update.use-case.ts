import {
  buildUnassessedPhotoScoreBreakdown,
  defaultPhotoPublicationModerationStatus,
  isPhotoPublicationApproved,
} from './photo-publication-moderation.policy';
import { extractOwnedPrivatePhotoPath } from './photo-storage-path';

export type ModerationStatus = 'APPROVED' | 'PENDING_REVIEW';

export interface PrivatePhotoDoc {
  path?: string;
  url?: string;
  fileName?: string;
  alt?: string;
}

export interface PhotoPublicationDoc {
  isPublished?: boolean;
  sourceStoragePath?: string;
  publishedStoragePath?: string;
  assetVersion?: number;
  moderationStatus?: string;
}

export interface PublishedPhotoSyncInput {
  ownerUid: string;
  photoId: string;
  before: PrivatePhotoDoc;
  after: PrivatePhotoDoc;
}

export interface PhotoSyncCommit {
  ownerUid: string;
  photoId: string;
  publicationPatch: Record<string, unknown>;
  publicPhotoPatch: Record<string, unknown>;
  expectedPrivateSourceStoragePath: string;
  expectedPublicationSourceStoragePath: string;
  expectedPublishedStoragePath: string;
}

export interface PhotoSyncDependencies {
  now: () => number;
  loadPublication: (
    ownerUid: string,
    photoId: string
  ) => Promise<PhotoPublicationDoc | null>;
  copyPublishedAsset: (command: {
    ownerUid: string;
    photoId: string;
    sourceStoragePath: string;
  }) => Promise<string>;
  /** False means a later upload/unpublication/moderation superseded the event. */
  commitPatches: (commit: PhotoSyncCommit) => Promise<boolean | void>;
  deletePublishedAsset: (command: {
    ownerUid: string;
    photoId: string;
    storagePath: string;
    reason: string;
  }) => Promise<unknown>;
  refreshMetrics: (ownerUid: string) => Promise<void>;
  logError: (message: string, context: Record<string, unknown>) => void;
}

export type PublishedPhotoSyncResult =
  | {
      status:
        | 'ignored-no-change'
        | 'ignored-not-published'
        | 'ignored-invalid-source'
        | 'ignored-quarantined'
        | 'ignored-stale-update';
    }
  | {
      status: 'already-synchronized';
      binaryChanged: true;
      metadataChanged: false;
      copiedAsset: false;
      moderationStatus: ModerationStatus;
    }
  | {
      status: 'synchronized';
      binaryChanged: boolean;
      metadataChanged: boolean;
      copiedAsset: boolean;
      moderationStatus: ModerationStatus;
    };

/**
 * Pure guard, used again inside the Firestore transaction (not just before
 * the expensive copy). A delayed trigger must never overwrite a newer asset.
 */
export function canCommitPublishedPhotoSync(
  commit: PhotoSyncCommit,
  currentPrivate: PrivatePhotoDoc | null,
  currentPublication: PhotoPublicationDoc | null
): boolean {
  if (!currentPrivate || !currentPublication ||
      currentPublication.isPublished !== true ||
      !isPhotoPublicationApproved(currentPublication.moderationStatus)) return false;

  return resolveSourceStoragePath(commit.ownerUid, currentPrivate) ===
      commit.expectedPrivateSourceStoragePath &&
    cleanText(currentPublication.sourceStoragePath) ===
      commit.expectedPublicationSourceStoragePath &&
    cleanText(currentPublication.publishedStoragePath) ===
      commit.expectedPublishedStoragePath;
}

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function resolveSourceStoragePath(
  ownerUid: string,
  photo: PrivatePhotoDoc
): string | null {
  return (
    extractOwnedPrivatePhotoPath(ownerUid, photo.path) ??
    extractOwnedPrivatePhotoPath(ownerUid, photo.url)
  );
}

function hasBinaryChanged(
  ownerUid: string,
  before: PrivatePhotoDoc,
  after: PrivatePhotoDoc
): boolean {
  return (
    resolveSourceStoragePath(ownerUid, before) !==
    resolveSourceStoragePath(ownerUid, after)
  );
}

function hasPublicMetadataChanged(
  before: PrivatePhotoDoc,
  after: PrivatePhotoDoc
): boolean {
  return (
    cleanText(before.alt) !== cleanText(after.alt) ||
    cleanText(before.fileName) !== cleanText(after.fileName)
  );
}

function resolvePublicAlt(photo: PrivatePhotoDoc): string {
  return cleanText(photo.alt) || cleanText(photo.fileName) || 'Foto do perfil';
}

export async function synchronizePublishedPhotoUpdate(
  input: PublishedPhotoSyncInput,
  dependencies: PhotoSyncDependencies
): Promise<PublishedPhotoSyncResult> {
  const binaryChanged = hasBinaryChanged(
    input.ownerUid,
    input.before,
    input.after
  );
  const metadataChanged = hasPublicMetadataChanged(input.before, input.after);

  if (!binaryChanged && !metadataChanged) {
    return { status: 'ignored-no-change' };
  }

  const publication = await dependencies.loadPublication(
    input.ownerUid,
    input.photoId
  );

  if (!publication || publication.isPublished !== true) {
    return { status: 'ignored-not-published' };
  }

  /**
   * Publicações em estado restrito continuam congeladas até decisão
   * administrativa. PENDING_REVIEW permanece reservado para quarentena real
   * posterior; novas publicações não entram mais nesse estado por padrão.
   */
  if (!isPhotoPublicationApproved(publication.moderationStatus)) {
    return { status: 'ignored-quarantined' };
  }

  const sourceStoragePath = resolveSourceStoragePath(
    input.ownerUid,
    input.after
  );

  if (!sourceStoragePath) {
    dependencies.logError(
      '[syncPublishedPhotoOnPrivateUpdate] Foto privada sem caminho válido.',
      {
        ownerUid: input.ownerUid,
        photoId: input.photoId,
      }
    );

    return { status: 'ignored-invalid-source' };
  }

  const previousPublishedStoragePath = cleanText(
    publication.publishedStoragePath
  );
  const sourceAlreadySynchronized =
    cleanText(publication.sourceStoragePath) === sourceStoragePath &&
    !!previousPublishedStoragePath;

  if (binaryChanged && sourceAlreadySynchronized && !metadataChanged) {
    return {
      status: 'already-synchronized',
      binaryChanged: true,
      metadataChanged: false,
      copiedAsset: false,
      moderationStatus: 'APPROVED',
    };
  }

  const shouldCopyAsset = binaryChanged && !sourceAlreadySynchronized;
  let nextPublishedStoragePath = previousPublishedStoragePath;

  if (shouldCopyAsset) {
    nextPublishedStoragePath = await dependencies.copyPublishedAsset({
      ownerUid: input.ownerUid,
      photoId: input.photoId,
      sourceStoragePath,
    });
  }

  const now = dependencies.now();
  const publicationPatch: Record<string, unknown> = {
    updatedAt: now,
  };
  const publicPhotoPatch: Record<string, unknown> = {
    alt: resolvePublicAlt(input.after),
    updatedAt: now,
  };

  if (shouldCopyAsset) {
    const moderationStatus = defaultPhotoPublicationModerationStatus();
    const scoreBreakdown = buildUnassessedPhotoScoreBreakdown();

    publicationPatch['sourceStoragePath'] = sourceStoragePath;
    publicationPatch['publishedStoragePath'] = nextPublishedStoragePath;
    publicationPatch['assetVersion'] = now;
    publicationPatch['moderationStatus'] = moderationStatus;
    publicationPatch['moderationReason'] = null;
    publicationPatch['lastModeratedAt'] = null;
    publicationPatch['moderatedBy'] = null;
    publicationPatch['safetyScore'] = null;
    publicationPatch['score'] = 0;
    publicationPatch['scoreBreakdown'] = scoreBreakdown;

    /**
     * A projeção pública precisa receber a mesma versão física. O cache de URL
     * assinada usa este campo; alterações apenas sociais/metadados continuam
     * mudando `updatedAt` sem invalidar o acesso ao mesmo arquivo.
     */
    publicPhotoPatch['assetVersion'] = now;
    publicPhotoPatch['ratingsCount'] = 0;
    publicPhotoPatch['ratingTotal'] = 0;
    publicPhotoPatch['ratingAverage'] = 0;
    publicPhotoPatch['moderationStatus'] = moderationStatus;
    publicPhotoPatch['moderationReason'] = null;
    publicPhotoPatch['safetyScore'] = null;
    publicPhotoPatch['score'] = 0;
    publicPhotoPatch['scoreBreakdown'] = scoreBreakdown;
  }

  let committed: boolean | void;
  try {
    committed = await dependencies.commitPatches({
      ownerUid: input.ownerUid,
      photoId: input.photoId,
      publicationPatch,
      publicPhotoPatch,
      expectedPrivateSourceStoragePath: sourceStoragePath,
      expectedPublicationSourceStoragePath: cleanText(publication.sourceStoragePath),
      expectedPublishedStoragePath: previousPublishedStoragePath,
    });
  } catch (error) {
    if (shouldCopyAsset && nextPublishedStoragePath) {
      await dependencies.deletePublishedAsset({
        ownerUid: input.ownerUid,
        photoId: input.photoId,
        storagePath: nextPublishedStoragePath,
        reason: 'sync-published-photo-firestore-rollback',
      });
    }

    throw error;
  }

  if (committed === false) {
    if (shouldCopyAsset && nextPublishedStoragePath) {
      await dependencies.deletePublishedAsset({
        ownerUid: input.ownerUid,
        photoId: input.photoId,
        storagePath: nextPublishedStoragePath,
        reason: 'sync-published-photo-stale-event',
      });
    }
    return { status: 'ignored-stale-update' };
  }

  if (
    shouldCopyAsset &&
    previousPublishedStoragePath &&
    previousPublishedStoragePath !== nextPublishedStoragePath
  ) {
    await dependencies.deletePublishedAsset({
      ownerUid: input.ownerUid,
      photoId: input.photoId,
      storagePath: previousPublishedStoragePath,
      reason: 'sync-published-photo-replace-version',
    });
  }

  /**
   * Reconciliação completa é deliberadamente cold-path. Alterações somente de
   * alt/fileName não mudam contadores, score de audiência ou elegibilidade da
   * mídia e portanto não justificam varrer todas as mídias públicas do perfil.
   * Troca real do binário altera a versão física e a elegibilidade agregada,
   * então reconciliamos nesse caso sem criar fila humana preventiva.
   */
  if (shouldCopyAsset) {
    await dependencies.refreshMetrics(input.ownerUid).catch((error) => {
      dependencies.logError(
        '[syncPublishedPhotoOnPrivateUpdate] Falha ao reconciliar métricas.',
        {
          ownerUid: input.ownerUid,
          photoId: input.photoId,
          error: error instanceof Error ? error.message : String(error ?? ''),
        }
      );
    });
  }

  return {
    status: 'synchronized',
    binaryChanged,
    metadataChanged,
    copiedAsset: shouldCopyAsset,
    moderationStatus: shouldCopyAsset
      ? defaultPhotoPublicationModerationStatus()
      : 'APPROVED',
  };
}
