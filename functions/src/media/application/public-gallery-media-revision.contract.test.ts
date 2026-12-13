import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (name: string) => readFileSync(
  join(__dirname, '../../../src/media/application', name), 'utf8'
);

test('photo removal revises gallery atomically in regular and orphan paths', () => {
  const source = read('delete-profile-photo.handler.ts');
  assert.match(source, /tx\.delete\(publicPhotoRef\)/);
  assert.equal(
    source.match(/publicMediaRevision:\s*FieldValue\.increment\(1\)/g)?.length,
    2
  );
  assert.match(source, /if \(publicProfile\.exists && currentProjection\.exists\)/);
  assert.match(source, /if \(publicProfile\.exists && currentPublicPhoto\.exists\)/);
  assert.doesNotMatch(source, /tx\.set\(publicProfileRef/);
});

test('photo deletion maps projection and parent snapshots to their own references', () => {
  const source = read('delete-profile-photo.handler.ts');
  const start = source.indexOf('const [existingJob, currentPhoto');
  const end = source.indexOf('if (existingJob.exists)', start);
  assert.ok(start >= 0 && end > start);

  const block = source.slice(start, end);
  const fields = [
    'existingJob', 'currentPhoto', 'currentPublication',
    'currentProjection', 'publicProfile',
  ];
  const reads = [
    'tx.get(jobRef)', 'tx.get(privatePhotoRef)',
    'tx.get(publicationRef)', 'tx.get(publicPhotoRef)',
    'tx.get(publicProfileRef)',
  ];
  const header = block.slice(0, block.indexOf('await Promise.all'));
  let previous = -1;
  for (const name of fields) {
    const index = header.indexOf(name);
    assert.ok(index > previous, `Campo fora da posição esperada: ${name}`);
    previous = index;
  }
  previous = -1;
  for (const read of reads) {
    const index = block.indexOf(read);
    assert.ok(index > previous, `Leitura fora da posição esperada: ${read}`);
    previous = index;
  }
});

test('video removal revises gallery in the same transaction as projection removal', () => {
  const source = read('video-profile-deletion-commit.firestore.ts');
  assert.match(source, /transaction\.delete\(publicVideoRef\)/);
  assert.match(source, /if \(publicProfile\.exists && publicVideo\.exists\)/);
  assert.match(source, /transaction\.update\(publicProfileRef,[\s\S]*publicMediaRevision/);
  assert.match(source, /publicMediaRevision:\s*FieldValue\.increment\(1\)/);
  assert.doesNotMatch(source, /transaction\.set\(publicProfileRef/);
});


test('photo publication revises existing gallery atomically with the public projection', () => {
  const source = read('manage-photo-publication.handler.ts');
  const publish = source.slice(
    source.indexOf('export const publishPhoto ='),
    source.indexOf('const SET_COVER_PHOTO_RATE_LIMIT')
  );
  assert.match(publish, /await db\.runTransaction\(async \(transaction\) => \{/);
  assert.match(publish, /const publicProfile = await transaction\.get\(publicProfileRef\)/);
  assert.match(publish, /transaction\.set\(\s*publicPhotoRef,/);
  assert.match(publish, new RegExp(
    "if \\(publicProfile\\.exists\\) \\{\\s*transaction\\.update\\(publicProfileRef, \\{\\s*" +
    "publicMediaRevision: FieldValue\\.increment\\(1\\)"
  ));
  assert.doesNotMatch(publish, /transaction\.set\(publicProfileRef/);
  assert.match(publish, /reason: 'publish-firestore-rollback'/);
  assert.match(publish, /lastUpdateTime: privatePhotoSnap\.updateTime/);
  assert.match(publish, /lastUpdateTime: previousPublicationSnap\.updateTime/);
});
