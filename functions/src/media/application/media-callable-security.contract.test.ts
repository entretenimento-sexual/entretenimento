import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';

const PROTECTED_CALLABLES = [
  'reserve-photo-upload.handler.ts',
  'reserve-video-upload.handler.ts',
  'register-private-photo-upload.handler.ts',
  'replace-published-photo.handler.ts',
  'update-published-photo-display-date.handler.ts',
  'update-published-photo-display-date.handler.ts',
  'register-private-video-upload-orchestrator.handler.ts',
  'publish-photo-orchestrator.handler.ts',
  'publish-video-orchestrator.handler.ts',
  'delete-profile-photo.handler.ts',
  'delete-profile-video.handler.ts',
  'finalize-profile-avatar.handler.ts',
  'get-profile-avatar.handler.ts',
  'get-private-video-access-urls.handler.ts',
  'get-authorized-photo-owner-page.handler.ts',
  'get-authorized-video-owner-page.handler.ts',
  'get-public-media-discovery.handler.ts',
  'get-public-photo-access-urls.handler.ts',
  'get-public-video-access-urls.handler.ts',
  'get-recent-public-media-views.handler.ts',
  'manage-photo-publication.handler.ts',
  'update-video-publication-settings.handler.ts',
  'normalize-legacy-photo-moderation.handler.ts',
  'normalize-legacy-video-moderation.handler.ts',
  'submit-media-moderation-contest.handler.ts',
  'moderate-photo-comment-orchestrator.handler.ts',
  'manage-video-comment.handler.ts',
  'admin-video-processing-recovery.handler.ts',
  'admin-video-terminal-temporary-cleanup.handler.ts',
  'admin-video-processing-status.handler.ts',
  'review-photo-content-report.handler.ts',
  'review-video-content-report.handler.ts',
  'review-media-moderation-contest.handler.ts',
  'start-public-video-playback-session.handler.ts',
  'record-photo-view-orchestrator.handler.ts',
  'record-video-view-orchestrator.handler.ts',
  'record-video-retention-orchestrator.handler.ts',
  'toggle-photo-reaction.handler.ts',
  'toggle-video-reaction.handler.ts',
  'rate-photo.handler.ts',
  'rate-video.handler.ts',
  'create-photo-comment-orchestrator.handler.ts',
  'create-video-comment-orchestrator.handler.ts',
  'report-photo-content.handler.ts',
  'report-video-content.handler.ts',
] as const;

const APP_CHECK_EXEMPT_CALLABLES = new Set([
  'legacy-unpublish-photo.handler.ts',
  'legacy-unpublish-video.handler.ts',
]);

const INTERNAL_CALLABLE_CORES = new Set([
  'manage-photo-comment.handler.ts',
  'manage-video-publication.handler.ts',
  'record-photo-view.handler.ts',
  'record-video-retention.handler.ts',
  'record-video-view.handler.ts',
  'register-private-video-upload.handler.ts',
]);

const RATE_LIMITED_CALLABLES = new Set([
  'reserve-photo-upload.handler.ts',
  'reserve-video-upload.handler.ts',
  'register-private-photo-upload.handler.ts',
  'replace-published-photo.handler.ts',
  'update-published-photo-display-date.handler.ts',
  'register-private-video-upload-orchestrator.handler.ts',
  'publish-photo-orchestrator.handler.ts',
  'publish-video-orchestrator.handler.ts',
  'delete-profile-photo.handler.ts',
  'delete-profile-video.handler.ts',
  'finalize-profile-avatar.handler.ts',
  'get-profile-avatar.handler.ts',
  'get-private-video-access-urls.handler.ts',
  'get-authorized-photo-owner-page.handler.ts',
  'get-authorized-video-owner-page.handler.ts',
  'get-public-media-discovery.handler.ts',
  'get-public-photo-access-urls.handler.ts',
  'get-public-video-access-urls.handler.ts',
  'get-recent-public-media-views.handler.ts',
  'manage-photo-publication.handler.ts',
  'update-video-publication-settings.handler.ts',
  'normalize-legacy-photo-moderation.handler.ts',
  'normalize-legacy-video-moderation.handler.ts',
  'submit-media-moderation-contest.handler.ts',
  'moderate-photo-comment-orchestrator.handler.ts',
  'manage-video-comment.handler.ts',
  'admin-video-processing-recovery.handler.ts',
  'admin-video-terminal-temporary-cleanup.handler.ts',
  'admin-video-processing-status.handler.ts',
  'start-public-video-playback-session.handler.ts',
  'record-photo-view-orchestrator.handler.ts',
  'record-video-view-orchestrator.handler.ts',
  'record-video-retention-orchestrator.handler.ts',
  'toggle-photo-reaction.handler.ts',
  'toggle-video-reaction.handler.ts',
  'rate-photo.handler.ts',
  'rate-video.handler.ts',
  'create-photo-comment-orchestrator.handler.ts',
  'create-video-comment-orchestrator.handler.ts',
  'report-photo-content.handler.ts',
  'report-video-content.handler.ts',
  'review-photo-content-report.handler.ts',
  'review-video-content-report.handler.ts',
  'review-media-moderation-contest.handler.ts',
]);

const MEDIA_APPLICATION_DIR = resolve(
  process.cwd(),
  'src',
  'media',
  'application'
);

function source(name: string): string {
  return readFileSync(resolve(MEDIA_APPLICATION_DIR, name), 'utf8');
}

function discoverCallableHandlers(): string[] {
  return readdirSync(MEDIA_APPLICATION_DIR)
    .filter((name) => name.endsWith('.handler.ts'))
    .filter((name) => /\bonCall(?:<|\s*\()/.test(source(name)))
    .sort();
}

// Tombstones legados de despublicação de foto/vídeo ficam fora da matriz:
// são APIs deliberadamente fail-closed e instrumentadas até a retirada.
// Triggers, schedules e cores internos também não são callables externos do cliente.
describe('Media callable security contract', () => {
  it('classifica automaticamente todo onCall de Media', () => {
    const discovered = discoverCallableHandlers();
    const classified = new Set<string>([
      ...PROTECTED_CALLABLES,
      ...APP_CHECK_EXEMPT_CALLABLES,
      ...INTERNAL_CALLABLE_CORES,
    ]);

    assert.deepEqual(
      discovered.filter((name) => !classified.has(name)),
      [],
      'Existe callable de Media sem classificação explícita de App Check.'
    );

    assert.deepEqual(
      [...classified].filter((name) => !discovered.includes(name)).sort(),
      [],
      'A matriz contém arquivo que deixou de ser callable e precisa ser revisado.'
    );
  });

  it('mantém cores onCall internos fora da superfície callable exportada', () => {
    const mediaIndex = readFileSync(
      resolve(process.cwd(), 'src', 'media', 'index.ts'),
      'utf8'
    );

    for (const name of INTERNAL_CALLABLE_CORES) {
      const relativeImport = name.replace(/\.ts$/, '');
      const singleQuotedImport = `from './application/${relativeImport}'`;
      const doubleQuotedImport = `from "./application/${relativeImport}"`;
      const exportBlocks = mediaIndex
        .split(';')
        .filter(
          (block) =>
            block.includes(singleQuotedImport) ||
            block.includes(doubleQuotedImport)
        );

      if (name === 'register-private-video-upload.handler.ts') {
        assert.equal(
          exportBlocks.some((block) => block.includes('registerPrivateVideoUpload')),
          false,
          'registerPrivateVideoUpload deve permanecer atrás do orchestrator protegido.'
        );
        assert.equal(
          exportBlocks.some((block) =>
            block.includes('cleanupPendingPrivateVideoUploadAssets')
          ),
          true,
          'O cleanup agendado do upload privado de vídeo deve continuar exportado.'
        );
        continue;
      }

      assert.deepEqual(
        exportBlocks,
        [],
        `${name} é core callable interno e não pode ser exportado diretamente.`
      );
    }
  });

  it('mantém exceções legadas apenas como tombstones fail-closed instrumentados', () => {
    for (const name of APP_CHECK_EXEMPT_CALLABLES) {
      const content = source(name);

      assert.match(content, /logLegacyMediaTombstoneUse\(/);
      assert.match(
        content,
        /throw new HttpsError\(\s*['"]failed-precondition['"]/
      );
    }
  });

  for (const name of PROTECTED_CALLABLES) {
    it(`${name} exige App Check no callable real`, () => {
      const content = source(name);
      assert.match(content, /enforceAppCheck:\s*REQUIRE_[A-Z_]*APP_CHECK/);
      assert.match(content, /assert[A-Za-z]*AppCheck\(request\.app\)/);
    });
  }

  for (const name of RATE_LIMITED_CALLABLES) {
    it(`${name} consome quota backend antes da operação de produto`, () => {
      const content = source(name);
      assert.match(
        content,
        /consume(?:BackendRateLimitQuota|Public[A-Za-z]+Quota)\(/
      );
    });
  }
});


describe('Media internal callable cores stay behind protected orchestrators', () => {
  const mediaIndex = readFileSync(
    resolve(process.cwd(), 'src', 'media', 'index.ts'),
    'utf8'
  );

  it('não exporta diretamente os cores internos de comentário e publicação', () => {
    assert.doesNotMatch(
      mediaIndex,
      /from '\.\/application\/manage-photo-comment\.handler'/
    );
    assert.doesNotMatch(
      mediaIndex,
      /export\s*\{[^}]*\bpublishVideo\b[^}]*\}\s*from '\.\/application\/manage-video-publication\.handler'/
    );
    assert.doesNotMatch(
      mediaIndex,
      /export\s*\{[^}]*\bcreateVideoComment\b[^}]*\}\s*from '\.\/application\/manage-video-comment\.handler'/
    );
  });

  it('expõe somente os wrappers protegidos equivalentes', () => {
    assert.match(
      mediaIndex,
      /createPhotoComment[\s\S]*create-photo-comment-orchestrator\.handler/
    );
    assert.match(
      mediaIndex,
      /moderatePhotoComment[\s\S]*moderate-photo-comment-orchestrator\.handler/
    );
    assert.match(
      mediaIndex,
      /createVideoComment[\s\S]*create-video-comment-orchestrator\.handler/
    );
    assert.match(
      mediaIndex,
      /publishVideo[\s\S]*publish-video-orchestrator\.handler/
    );
  });
});
