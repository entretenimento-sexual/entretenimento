import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_AMBIENT_SCENE } from './public-ambient-scene';

describe('Public ambient scene', () => {
  it('uses an immutable default scene with only existing local assets', () => {
    expect(Object.isFrozen(PUBLIC_AMBIENT_SCENE)).toBe(true);
    const paths = [
      PUBLIC_AMBIENT_SCENE.desktopSrc,
      PUBLIC_AMBIENT_SCENE.fallbackSrc,
      ...PUBLIC_AMBIENT_SCENE.portraitSrcset.split(',').map(entry => entry.trim().split(' ')[0]),
    ];
    for (const path of paths) {
      expect(path).toMatch(/^assets\/[a-zA-Z0-9/_-]+\.(webp|svg)$/);
      expect(existsSync(resolve(process.cwd(), 'src', path))).toBe(true);
    }
  });

  it('keeps initial photography sourced from one scene in all three consumers', () => {
    for (const prefix of [
      'src/app/public-home/public-home.component',
      'src/app/authentication/login-component/login-component',
      'src/app/register-module/register.component',
    ]) {
      const ts = readFileSync(resolve(process.cwd(), prefix + '.ts'), 'utf8');
      const html = readFileSync(resolve(process.cwd(), prefix + '.html'), 'utf8');
      expect(ts).toContain('ambientScene = PUBLIC_AMBIENT_SCENE');
      for (const key of ['desktopSrc', 'portraitSrcset', 'fallbackSrc']) {
        expect(html).toContain('ambientScene.' + key);
      }
      expect(html).not.toMatch(/assets\/registration\/signup-(shadow|noir)/);
    }
  });
});
