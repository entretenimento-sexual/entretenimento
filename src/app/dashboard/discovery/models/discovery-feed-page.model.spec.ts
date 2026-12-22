// src/app/dashboard/discovery/models/discovery-feed-page.model.spec.ts

import { describe, expect, it } from 'vitest';

import {
  buildDiscoveryFeedQueryKey,
  buildDiscoveryViewerCachePrefix,
  normalizeDiscoveryCursor,
  normalizeDiscoveryPageSize,
  normalizeDiscoveryRequest,
} from './discovery-feed-page.model';

describe('discovery-feed-page.model', () => {
  it('prefixo privado delimita todos os cursores e modos sem atingir outro viewer', () => {
    const prefix = buildDiscoveryViewerCachePrefix('viewer-a');
    const query = buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-a', mode: 'compatible', pageSize: 48,
    });
    expect(prefix).toBe('discovery:public_profiles:uids:v6|viewer=viewer-a|');
    for (const cursor of ['first', '1700000000000:profile-b']) {
      expect((query + '|cursor=' + cursor).startsWith(prefix)).toBe(true);
    }
    expect(buildDiscoveryViewerCachePrefix('viewer-b')).not.toBe(prefix);
    expect(buildDiscoveryViewerCachePrefix('../../viewer')).toBe('');
  });

  it('deve limitar o tamanho da página dentro do intervalo seguro', () => {
    expect(normalizeDiscoveryPageSize(1)).toBe(6);
    expect(normalizeDiscoveryPageSize(24)).toBe(24);
    expect(normalizeDiscoveryPageSize(500)).toBe(48);
  });

  it('deve rejeitar consulta sem viewerUid válido', () => {
    expect(normalizeDiscoveryRequest({
      viewerUid: ' ',
      mode: 'all',
      pageSize: 24,
    })).toBeNull();
  });

  it('deve produzir chave distinta por usuário, modo, tamanho e revisão das preferências', () => {
    const base = buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-a',
      mode: 'all',
      pageSize: 24,
    });

    expect(buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-b',
      mode: 'all',
      pageSize: 24,
    })).not.toBe(base);

    expect(buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-a',
      mode: 'compatible',
      pageSize: 24,
    })).not.toBe(base);

    expect(buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-a',
      mode: 'all',
      pageSize: 12,
    })).not.toBe(base);

    expect(buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-a',
      mode: 'all',
      pageSize: 24,
      preferencesRevision: 123,
    })).not.toBe(base);
  });

  it('deve usar prefixo removido pela limpeza sensível de logout', () => {
    const key = buildDiscoveryFeedQueryKey({
      viewerUid: 'viewer-a',
      mode: 'all',
      pageSize: 24,
    });

    expect(key.startsWith('discovery:public_profiles:uids:')).toBe(true);
  });

  it('deve diferenciar primeira página de páginas com cursor', () => {
    expect(normalizeDiscoveryCursor(null)).toBeNull();
    expect(normalizeDiscoveryCursor({ updatedAtMs: 1_700_000_000_000, uid: 'profile-z' }))
      .toEqual({ updatedAtMs: 1_700_000_000_000, uid: 'profile-z' });
  });

  it('deve manter cursor serializável em epoch e uid', () => {
    expect(normalizeDiscoveryCursor({
      updatedAtMs: 1_700_000_000_000.9,
      uid: 'profile-a',
    })).toEqual({
      updatedAtMs: 1_700_000_000_000,
      uid: 'profile-a',
    });
  });
});
