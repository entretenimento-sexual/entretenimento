import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('Firebase Admin rimraf resolves glob and preserves ignored files', async () => {
  // Resolve from Firebase Admin, not an unrelated root development dependency.
  const adminRequire = createRequire(require.resolve('firebase-admin'));
  const { rimraf } = adminRequire('rimraf') as {
    rimraf: (pattern: string, options: {
      glob: { cwd: string; ignore: string[]; braceExpandMax: number };
    }) => Promise<boolean>;
  };
  const directory = await mkdtemp(join(tmpdir(), 'functions-dependency-'));
  try {
    const names = ['remove.tmp', 'keep.tmp', 'retain.tmp', 'unrelated.txt'];
    await Promise.all(names.map(name => writeFile(join(directory, name), 'fixture')));
    assert.equal(await rimraf('*.tmp', {
      glob: { cwd: directory, ignore: ['{keep,retain}.tmp'], braceExpandMax: 8 },
    }), true);
    assert.deepEqual((await readdir(directory)).sort(), ['keep.tmp', 'retain.tmp', 'unrelated.txt']);
  } finally {
    // Always remove only the test-owned temporary directory using Node itself.
    await rm(directory, { recursive: true, force: true });
  }
});
