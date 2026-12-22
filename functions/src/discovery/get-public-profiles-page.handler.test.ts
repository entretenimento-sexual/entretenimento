import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import { buildIntimateInterestOrder, optedInIntimateInterests } from './intimate-interest-order';

import {
  discoveryReadRateLimitCost,
  serializePublicProfileForDiscovery,
  attachViewerCompatibilityToPublicCards,
  finalizeDiscoveryViewerCompatibility,
  filterDiscoveryCardsByOwnerLifecycle,
  filterDiscoveryCardsByViewerBlocks,
  filterDiscoveryRecommendations,
  selectVisibleDiscoveryBatch,
} from './get-public-profiles-page.handler';

const NOW = 1_800_000_000_000;

function profile(overrides: Record<string, unknown> = {}) {
  return {
    nickname: 'Perfil público',
    updatedAt: {
      toMillis: () => NOW - 1_000,
    },
    ...overrides,
  };
}

describe('get-public-profiles-page boundary', () => {
  it('usa milissegundos Unix em timestamps do Firestore e preserva valores numéricos', () => {
    const at = NOW - 123;
    for (const updatedAt of [Timestamp.fromMillis(at), at, new Date(at)]) {
      const card = serializePublicProfileForDiscovery('target', profile({ updatedAt }), NOW);
      assert.equal(card?.['updatedAt'], at);
    }
  });

  it('omite a completude legada da projeção pública sem remover o engajamento', () => {
    const card = serializePublicProfileForDiscovery('target', profile({
      profileCompletenessScore: 100,
      engagementScore: 1,
    }), NOW);
    assert.ok(card);
    assert.equal('profileCompletenessScore' in card, false);
    assert.equal(card['engagementScore'], 1);
  });

  it('preserva pontos de engajamento e distingue ausência de zero', () => {
    const points = (data: Record<string, unknown>) =>
      serializePublicProfileForDiscovery('target', profile(data), NOW)?.['engagementScore'];
    assert.equal(points({}), null);
    for (const engagementScore of [null, '1', true, -1, 101, NaN, Infinity]) {
      assert.equal(points({ engagementScore }), null);
    }
    for (const engagementScore of [0, 1, 2, 100]) {
      assert.equal(points({ engagementScore }), engagementScore);
    }
  });

  it('prioriza interesse em comum com adesão bilateral e ignora códigos desconhecidos', () => {
    const preferences = (optedIn: boolean, interests: Record<string, string>) => ({
      visibility: { useIntimateInterestsInSuggestions: optedIn },
      softRules: { intimateInterests: interests },
    });
    const viewer = optedInIntimateInterests(preferences(true, { shibari: 'explore', unexpected: 'familiar' }));
    const candidates = new Map([
      ['opted-out', preferences(false, { shibari: 'familiar' })],
      ['no-overlap', preferences(true, { tantra: 'familiar', unexpected: 'familiar' })],
      ['match', preferences(true, { shibari: 'familiar' })],
    ]);
    const uids = [...candidates.keys()];
    assert.deepEqual(buildIntimateInterestOrder(viewer, uids, candidates),
      ['match', 'opted-out', 'no-overlap']);
    candidates.set('match', preferences(false, { shibari: 'familiar' }));
    assert.equal(buildIntimateInterestOrder(viewer, uids, candidates), undefined);
    assert.equal(buildIntimateInterestOrder(optedInIntimateInterests({}), uids, candidates), undefined);
  });

  it('mantém a escolha anterior de alta intensidade sem inferir afinidade por opções específicas', () => {
    const selected = (key: string) => optedInIntimateInterests({
      visibility: { useIntimateInterestsInSuggestions: true },
      softRules: { intimateInterests: { [key]: 'explore' } },
    });
    assert.deepEqual([...selected('high_intensity')], ['high_intensity']);
    for (const key of ['impact_play', 'discipline_protocols', 'sensory_deprivation']) {
      assert.deepEqual([...selected(key)], [key]);
      assert.equal(selected('high_intensity').has(key), false);
    }
  });

  it('serializa perfil público sem depender de assurance etário', () => {
    const serialized = serializePublicProfileForDiscovery(
      'profile-1',
      profile({
        age: 41,
        ageEligibilityVerifiedAdult: false,
        ageEligibilityValidUntil: null,
      }),
      NOW
    );

    assert.ok(serialized);
    assert.equal(serialized['uid'], 'profile-1');
    assert.equal(serialized['age'], 41);
    assert.equal('ageEligibilityVerifiedAdult' in serialized, false);
    assert.equal('ageEligibilityValidUntil' in serialized, false);
  });

  it('reduz a precisão da localização em perfis legados antes da resposta pública', () => {
    const card = serializePublicProfileForDiscovery('legacy-location', profile({
      latitude: -22.93091,
      longitude: -43.35364,
      geohash: '75cjtabcd',
      role: 'vip',
    }), NOW);

    assert.ok(card);
    assert.equal(card['latitude'], -22.93);
    assert.equal(card['longitude'], -43.35);
    assert.equal(card['geohash'], '75cjt');
  });

  it('entrega somente a apresentação pública e ignora descrição privada residual', () => {
    const serialized = serializePublicProfileForDiscovery(
      'profile-about',
      profile({
        descricao: 'Texto privado',
        publicDescription: 'Apresentação autorizada',
      }),
      NOW
    );

    assert.ok(serialized);
    assert.equal(serialized['publicDescription'], 'Apresentação autorizada');
    assert.equal('descricao' in serialized, false);
    assert.deepEqual(serialized['publicSeekingGenders'], null);
  });

  it('inclui somente métricas públicas e ID da capa aprovada em perfil limpo', () => {
    const serialized = serializePublicProfileForDiscovery(
      'profile-media', profile({ photosCount: 12, videosCount: 3,
        coverPhotoId: 'cover-public-1', storagePath: 'users/private/secret.jpg' }), NOW
    );
    assert.ok(serialized);
    assert.equal(serialized['photosCount'], 12);
    assert.equal(serialized['videosCount'], 3);
    assert.equal(serialized['coverPhotoId'], 'cover-public-1');
    assert.equal(Object.hasOwn(serialized, 'storagePath'), false);
  });

  it('nega integralmente cartões de perfil com qualquer chave privada legada', () => {
    for (const key of [
      'interestedInGenders', 'interestedInOrientations', 'preferences',
      'generosDeInteresse', 'discoveryPreferences', 'hardRules', 'registrationEmail',
    ]) {
      assert.equal(serializePublicProfileForDiscovery(
        'secret-target', profile({ [key]: ['SECRET'], publicSeekingGenders: ['women'] }), NOW
      ), null, key);
    }
  });

  it('calcula reciprocidade usando documento privado sem revelar preferências do alvo', () => {
    const viewer = {
      normalizedGender: 'man',
      normalizedOrientation: 'heterosexual',
      interestedInGenders: ['woman'],
      interestedInOrientations: ['heterosexual'],
      discoveryPreferences: { genderInterests: ['women'] },
      email: 'private-viewer@example.test',
    };
    const privateOwner = {
      normalizedGender: 'woman',
      normalizedOrientation: 'heterosexual',
      interestedInGenders: ['man'],
      interestedInOrientations: ['heterosexual'],
      discoveryPreferences: { genderInterests: ['men'] },
      email: 'private-owner@example.test',
    };
    const publicCard = serializePublicProfileForDiscovery(
      'owner', profile({ gender: 'woman', publicSeekingGenders: [] }), NOW
    );
    assert.ok(publicCard);
    const owners = new Map<string, Record<string, unknown> | null>([
      ['owner', privateOwner],
    ]);
    const [visible] = attachViewerCompatibilityToPublicCards(
      [publicCard], 'viewer', viewer, owners
    );

    assert.equal(visible['viewerCompatibilityAllowed'], true);
    assert.equal(visible['viewerCompatibilityReason'], 'compatible');
    for (const field of [
      'interestedInGenders', 'interestedInOrientations',
      'discoveryPreferences', 'email',
    ]) {
      assert.equal(Object.hasOwn(visible, field), false, field);
    }

    owners.set('owner', {
      ...privateOwner,
      discoveryPreferences: { genderInterests: ['women'] }, // A projeção ampla legada ainda aponta para homens.
    });
    const [denied] = attachViewerCompatibilityToPublicCards(
      [publicCard], 'viewer', viewer, owners
    );
    assert.equal(denied['viewerCompatibilityAllowed'], false);
    assert.equal(denied['viewerCompatibilityReason'], 'incompatible');
    // A projeção pública representa listas vazias como null; a recusa de
    // compatibilidade não pode expor as escolhas privadas da proprietária.
    assert.equal(denied['publicSeekingGenders'], null);
    assert.equal(Object.hasOwn(denied, 'interestedInGenders'), false);
  });

  it('filtra bloqueios bilaterais inclusive em leituras por UID', () => {
    const cards = [
      { uid: 'active', nickname: 'Ativo' },
      { uid: 'blocked-by-viewer', nickname: 'Bloqueado' },
      { uid: 'blocked-by-owner', nickname: 'Bloqueou o visitante' },
    ];
    assert.deepEqual(filterDiscoveryCardsByViewerBlocks(
      cards,
      new Set(['blocked-by-viewer', 'blocked-by-owner'])
    ), [{ uid: 'active', nickname: 'Ativo' }]);
  });

  it('descarta idade social fora da faixa sem bloquear o perfil', () => {
    const serialized = serializePublicProfileForDiscovery(
      'profile-invalid-social-age',
      profile({ age: 17 }),
      NOW
    );

    assert.ok(serialized);
    assert.equal(serialized['age'], null);
  });

  it('exige apenas identidade pública mínima para serialização', () => {
    assert.equal(
      serializePublicProfileForDiscovery('', profile(), NOW),
      null
    );
    assert.equal(
      serializePublicProfileForDiscovery(
        'profile-no-nickname',
        profile({ nickname: '' }),
        NOW
      ),
      null
    );
  });

  it('descarta projeção pública residual após restrição da conta dona', () => {
    const cards = [
      { uid: 'active', nickname: 'Ativa' },
      { uid: 'age-review', nickname: 'Sob revisão' },
      { uid: 'minor-confirmed', nickname: 'Suspensa' },
      { uid: 'locked', nickname: 'Bloqueada' },
      { uid: 'missing', nickname: 'Sem conta' },
    ];
    const owners = new Map<string, Record<string, unknown> | null>([
      ['active', { accountStatus: 'active', publicVisibility: 'visible' }],
      ['age-review', {
        accountStatus: 'active', publicVisibility: 'hidden',
        interactionBlocked: true,
      }],
      ['minor-confirmed', {
        accountStatus: 'moderation_suspended', suspended: true,
        publicVisibility: 'hidden',
      }],
      ['locked', {
        accountStatus: 'active', accountLocked: true,
      }],
      ['missing', null],
    ]);
    assert.deepEqual(
      filterDiscoveryCardsByOwnerLifecycle(cards, owners),
      [{ uid: 'active', nickname: 'Ativa' }]
    );
  });

  it('exclui contas explicitamente técnicas sem discriminar administradores sociais', () => {
    const cards = [
      { uid: 'technical', nickname: 'Pessoa' },
      { uid: 'social-admin', nickname: 'Admin QA' },
      { uid: 'legacy-admin', nickname: 'Outro admin' },
      { uid: 'ordinary', nickname: 'Usuário' },
    ];
    const owners = new Map<string, Record<string, unknown>>([
      ['technical', { accountStatus: 'active', publicVisibility: 'visible', accountPurpose: 'technical' }],
      ['social-admin', { accountStatus: 'active', accountPurpose: 'social', roles: ['admin'] }],
      ['legacy-admin', { accountStatus: 'active', roles: ['admin'] }],
      ['ordinary', { accountStatus: 'active' }],
    ]);
    const visible = filterDiscoveryCardsByOwnerLifecycle(cards, owners);
    assert.deepEqual(visible, cards.slice(1));
    assert.ok(visible.every(card => !('accountPurpose' in card)));
  });

  it('mantém cartões com conteúdo voluntário igual ao e-mail cadastral', () => {
    const cards = [
      { uid: 'owner-a', publicDescription: 'Contato: titular+qa@example.test' },
      { uid: 'owner-b', publicDescription: 'Contato pelo perfil' },
    ];
    const owners = new Map([
      ['owner-a', { accountStatus: 'active', email: 'titular+qa@example.test' }],
      ['owner-b', { accountStatus: 'active', email: 'outra@example.test' }],
    ]);

    assert.deepEqual(filterDiscoveryCardsByOwnerLifecycle(cards, owners), cards);
  });

  it('exige compatibilidade explícita antes da paginação, inclusive para VIP e booster', () => {
    const cards = [
      { uid: 'vip', viewerCompatibilityAllowed: false, role: 'vip', boosted: true },
      { uid: 'unknown', viewerCompatibilityScore: 100 },
      { uid: 'viewer', viewerCompatibilityAllowed: true },
      { uid: 'a', viewerCompatibilityAllowed: true },
      { uid: 'b', viewerCompatibilityAllowed: true },
    ];
    const candidates = cards.map(card => ({ card, position: { uid: card.uid, updatedAtMs: NOW } }));
    const eligible = filterDiscoveryRecommendations(cards, 'viewer');
    assert.deepEqual(eligible.map(card => card['uid']), ['a', 'b']);
    const visible = new Map(eligible.map(card => [card['uid'], card]));
    const first = selectVisibleDiscoveryBatch(candidates, visible, 1);
    assert.deepEqual(first.filledAt, candidates[3].position);
    assert.deepEqual(first.items, [cards[3]]);
    assert.deepEqual(filterDiscoveryRecommendations(cards.slice(0, 3), 'viewer'), []);
  });

  it('repõe perfis válidos e mantém cursor sem perder candidatos pré-carregados', () => {
    const candidates = Array.from({ length: 8 }, (_, index) => ({
      card: { uid: `owner-${index + 1}` },
      position: { uid: `owner-${index + 1}`, updatedAtMs: NOW - index },
    }));
    const visibleByUid = new Map(['owner-3', 'owner-5', 'owner-7', 'owner-8'].map((uid) =>
      [uid, { uid, viewerCompatibilityAllowed: uid !== 'owner-3' }]
    ));
    const first = selectVisibleDiscoveryBatch(candidates, visibleByUid, 2);
    assert.deepEqual(first.items.map((item) => item['uid']), ['owner-3', 'owner-5']);
    assert.deepEqual(first.items.map((item) => item['viewerCompatibilityAllowed']), [false, true]);
    assert.deepEqual(first.filledAt, candidates[4].position);
    const remaining = candidates.slice(5);
    const next = selectVisibleDiscoveryBatch(remaining, visibleByUid, 2);
    assert.deepEqual(next.items.map((item) => item['uid']), ['owner-7', 'owner-8']);
    assert.deepEqual(next.filledAt, candidates[7].position);
    const partial = selectVisibleDiscoveryBatch(candidates, new Map([['owner-8', { uid: 'owner-8' }]]), 2);
    assert.equal(partial.filledAt, null);
    assert.deepEqual(partial.items.map((item) => item['uid']), ['owner-8']);
  });

  it('finaliza cartões de vários lotes com uma única leitura atual do visitante', async () => {
    const validViewer = {
      accountStatus: 'active',
      profileCompleted: true,
      acceptedTerms: {
        accepted: true,
        version: 'v3',
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      },
      normalizedGender: 'man',
      normalizedOrientation: 'heterosexual',
      discoveryPreferences: { genderInterests: ['women'] },
      publicVisibility: 'hidden',
    };
    const cards = ['owner-3', 'owner-5', 'owner-8'].map(uid => ({ uid }));
    const owners = new Map(cards.map(card => [card.uid, {
      normalizedGender: 'woman',
      normalizedOrientation: 'heterosexual',
      discoveryPreferences: { genderInterests: ['men'] },
    }]));
    let reads = 0;
    const loadViewer = async (uid: string) => {
      assert.equal(uid, 'viewer');
      reads++;
      return validViewer;
    };
    const result = await finalizeDiscoveryViewerCompatibility(
      cards, 'viewer', owners, loadViewer
    );
    assert.equal(reads, 1);
    assert.deepEqual(result.map(card => card['uid']), cards.map(card => card.uid));
    assert.ok(result.every(card => card['viewerCompatibilityAllowed'] === true));
    assert.ok(result.every(card => !Object.hasOwn(card, 'discoveryPreferences')));
    assert.deepEqual(
      await finalizeDiscoveryViewerCompatibility([], 'viewer', owners, loadViewer), []
    );
    assert.equal(reads, 1);
  });

  it('nega resposta se o visitante for revogado durante a varredura', async () => {
    const validViewer = {
      accountStatus: 'active',
      profileCompleted: true,
      acceptedTerms: {
        accepted: true,
        version: 'v3',
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      },
    };
    const cards = [{ uid: 'owner' }];
    const owners = new Map();
    for (const viewer of [
      null,
      { ...validViewer, suspended: true },
      { ...validViewer, interactionBlocked: true },
      { ...validViewer, acceptedTerms: null },
    ]) {
      await assert.rejects(finalizeDiscoveryViewerCompatibility(
        cards, 'viewer', owners, async () => viewer
      ));
    }
  });

  it('dimensiona a quota de leitura proporcionalmente ao custo da consulta', () => {
    assert.equal(discoveryReadRateLimitCost({ pageSize: 24 }), 1);
    assert.equal(discoveryReadRateLimitCost({ pageSize: 48 }), 2);
    assert.equal(discoveryReadRateLimitCost({ pageSize: 120 }), 5);
    assert.equal(discoveryReadRateLimitCost({ uidCount: 25 }), 1);
    assert.equal(discoveryReadRateLimitCost({ uidCount: 50 }), 2);
    assert.equal(discoveryReadRateLimitCost({}), 1);
  });
});
