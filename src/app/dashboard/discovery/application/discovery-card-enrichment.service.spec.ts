// src/app/dashboard/discovery/application/discovery-card-enrichment.service.spec.ts
import { simulateExploreDiversity } from '../../../../../scripts/quality/discovery-explore-diversity.simulation.mjs';
import { visitSimulation } from '../../../../../scripts/quality/discovery-visit-ranking.simulation.mjs';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { IUserDados } from 'src/app/core/interfaces/iuser-dados';
import type { IUserDiscoveryPreferences } from 'src/app/core/interfaces/preferences/user-discovery-preferences.interface';
import { DistanceCalculationService } from 'src/app/core/services/geolocation/distance-calculation.service';

import { DiscoveryCardEnrichmentService } from './discovery-card-enrichment.service';

describe('DiscoveryCardEnrichmentService preference pipeline', () => {
  let service: DiscoveryCardEnrichmentService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        DiscoveryCardEnrichmentService,
        {
          provide: DistanceCalculationService,
          useValue: {
            calculateDistanceInKm: vi.fn(() => 10),
          },
        },
      ],
    });

    service = TestBed.inject(DiscoveryCardEnrichmentService);
  });

  for (const mode of ['all', 'compatible'] as const) {
    it(`mantém a negativa do servidor em ${mode} mesmo com plano, engajamento e prioridade local`, () => {
      const denied = {
        ...candidate('denied', {
          role: 'vip',
          viewerCompatibilityAllowed: false,
          viewerCompatibilityScore: 0,
          viewerCompatibilityReason: 'incompatible',
        }),
        engagementScore: 100,
      };
      const result = service.buildCardsResult({
        profiles: [denied, candidate('allowed', {
          viewerCompatibilityAllowed: true,
          viewerCompatibilityScore: 0.83,
          viewerCompatibilityReason: 'compatible',
          compatibilityReady: true,
        })],
        currentUser: user('viewer'),
        mode,
        applyVisibility: true,
        suggestedOrders: [['denied', 'allowed']],
        contextualInterestUids: new Set(['denied']),
        recentVisitTimestamps: new Map([['denied', Date.now()]]),
      });
      expect(result.profiles.map(profile => profile.uid)).toEqual(['allowed']);
      expect(result.rejected).toContainEqual(expect.objectContaining({
        uid: 'denied', reason: 'reciprocal_mismatch',
      }));
    });
  }

  it('deriva qualidade do cartão mesmo quando o cache traz uma nota legada', () => {
    const cached = { ...candidate('cached'), profileCompletenessScore: 100 };
    const result = service.buildCardsResult({
      profiles: [cached, candidate('fresh')],
      currentUser: user('viewer'),
      mode: 'all',
      applyVisibility: false,
    });
    expect(result.profiles).toHaveLength(2);
    for (const card of result.profiles) {
      expect(card).not.toHaveProperty('profileCompletenessScore');
      const score = result.scores.find(row => row.uid === card.uid)?.score;
      expect(score?.quality).toBeCloseTo(18 * 11 / 17, 8);
    }
  });

  it('R1.6.30 mantém filtros e pontuação quando uma visita altera a ordem da recomendação', () => {
    const viewer = user('viewer');
    const ranked = (uid: string, engagementScore: number, allowed = true) => ({
      ...candidate(uid, { viewerCompatibilityAllowed: allowed, viewerCompatibilityScore: 0.83 }),
      engagementScore,
    });
    const input = {
      currentUser: viewer, mode: 'all' as const,
      profiles: [ranked('cold', 6), ranked('hot', 58), ranked('denied', 100, false)],
      suggestedOrders: [['denied', 'cold', 'hot']],
    };
    const result = service.buildCardsResult(input);
    expect(result.profiles.map(card => card.uid)).toEqual(['hot', 'cold']);
    const contribution = (uid: string) => result.scores.find(row => row.uid === uid)?.score.engagement;
    expect(contribution('hot')).toBeCloseTo(3.48, 8);
    expect(contribution('cold')).toBeCloseTo(0.36, 8);
    const at = Date.now();
    const recent = service.buildCardsResult({
      ...input, recentVisitTimestamps: new Map([['cold', at], ['denied', at]]),
    });
    expect(recent.profiles.map(card => card.uid)).toEqual(['cold', 'hot']);
    expect(recent.scores).toEqual(result.scores);
    const expired = service.buildCardsResult({
      ...input, recentVisitTimestamps: new Map([['cold', at - 24 * 3600_000]]),
    });
    expect(expired.profiles.map(card => card.uid)).toEqual(['hot', 'cold']);
  });

  it('transporta os pontos do perfil até a classificação sem inferir outra escala', () => {
    const result = service.buildCardsResult({
      profiles: [
        candidate('absent'),
        ...[0, 1, 2, 100].map(engagementScore => ({
          ...candidate('points-' + engagementScore), engagementScore,
        })),
      ],
      currentUser: user('viewer'),
      mode: 'all',
      applyVisibility: false,
    });
    expect(result.profiles.find(card => card.uid === 'absent')?.engagementScore).toBeNull();
    expect(result.scores.find(row => row.uid === 'absent')?.score.engagement).toBe(0);
    for (const points of [0, 1, 2, 100]) {
      const uid = 'points-' + points;
      expect(result.profiles.find(card => card.uid === uid)?.engagementScore).toBe(points);
      expect(result.scores.find(row => row.uid === uid)?.score.engagement)
        .toBeCloseTo(6 * points / 100, 8);
    }
  });

  it('respeita decisão de reciprocidade do backend sem importar filtros do alvo', () => {
    const viewer = user('viewer');
    const result = service.buildCardsResult({
      profiles: [
        candidate('allowed', {
          viewerCompatibilityAllowed: true,
          viewerCompatibilityScore: 0.83,
          viewerCompatibilityReason: 'compatible',
        }),
        candidate('denied', {
          viewerCompatibilityAllowed: false,
          viewerCompatibilityScore: 0,
          viewerCompatibilityReason: 'incompatible',
        }),
      ],
      currentUser: viewer,
      mode: 'all',
      applyVisibility: false,
    });
    expect(result.profiles.map((p) => p.uid)).toEqual(['allowed']);
    expect(result.rejected).toEqual([
      expect.objectContaining({ uid: 'denied', reason: 'reciprocal_mismatch' }),
    ]);
    expect(result.profiles[0].compatibilityScore).toBeGreaterThan(0.5);
    expect(result.profiles[0]).not.toHaveProperty('interestedInGenders');
    expect(result.profiles[0]).not.toHaveProperty('interestedInOrientations');
  });

  it('usa o código de identidade publicado para filtrar a composição do casal', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({ genderInterests: ['couple_mm'] }),
    });
    const result = service.buildCardsResult({
      profiles: [
        candidate('wanted', { gender: 'couple', identityCode: 'casal-ele-ele' }),
        candidate('other', { gender: 'couple', identityCode: 'casal-ele-ela' }),
      ],
      currentUser: viewer,
      mode: 'all',
      applyVisibility: false,
    });

    expect(result.profiles.map((profile) => profile.uid)).toEqual(['wanted']);
    expect(result.rejected[0]).toMatchObject({ uid: 'other', reason: 'profile_type_not_selected' });
  });

  it('prioriza a localização de runtime sobre coordenadas persistidas do viewer', () => {
    const viewer = user('viewer', {
      latitude: -10,
      longitude: -50,
    });
    const target = candidate('target', {
      latitude: -22.91,
      longitude: -43.17,
    });
    const calculator = TestBed.inject(DistanceCalculationService);

    service.buildCardsResult({
      profiles: [target],
      currentUser: viewer,
      currentUid: viewer.uid,
      mode: 'all',
      fallbackLocation: {
        latitude: -22.9,
        longitude: -43.2,
      },
      applyVisibility: false,
    });

    expect(calculator.calculateDistanceInKm).toHaveBeenCalledWith(
      -22.9,
      -43.2,
      -22.91,
      -43.17
    );
  });

  it('remove candidato fora da faixa etária obrigatória', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({
        ageRange: { min: 25, max: 40 },
      }),
    });

    const result = service.buildCardsResult({
      profiles: [candidate('young', { age: 22 })],
      currentUser: viewer,
      mode: 'all',
      applyVisibility: false,
    });

    expect(result.profiles).toEqual([]);
    expect(result.rejected).toEqual([
      expect.objectContaining({ uid: 'young', reason: 'age_out_of_range' }),
    ]);
  });

  it('mantém amigo autorizado fora da faixa preferencial sem ampliar os demais candidatos', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({ ageRange: { min: 25, max: 40 } }),
    });
    const profiles = ['friend', 'stranger'].map((uid) => candidate(uid, {
      age: 22,
      viewerCompatibilityAllowed: true,
      viewerCompatibilityScore: 0.83,
    }));
    const result = service.buildCardsResult({
      profiles,
      currentUser: viewer,
      mode: 'all',
      contextualFriendUids: new Set(['friend']),
    });
    expect(result.profiles.map(({ uid }) => uid)).toEqual(['friend']);
    expect(result.rejected).toEqual([
      expect.objectContaining({ uid: 'stranger', reason: 'age_out_of_range' }),
    ]);
  });

  it('não dispensa reciprocidade explícita, visibilidade ou exclusão do próprio perfil', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({ ageRange: { min: 25, max: 40 } }),
    });
    const result = service.buildCardsResult({
      profiles: [
        candidate('denied', { age: 30, viewerCompatibilityAllowed: false }),
        candidate('incomplete', { age: 22, municipio: '', viewerCompatibilityAllowed: true }),
        candidate('viewer', { age: 22, viewerCompatibilityAllowed: true }),
      ],
      currentUser: viewer,
      mode: 'all',
      contextualFriendUids: new Set(['denied', 'incomplete', 'viewer']),
    });
    expect(result.profiles).toEqual([]);
    expect(result.rejected).toEqual(expect.arrayContaining([
      expect.objectContaining({ uid: 'denied', reason: 'reciprocal_mismatch' }),
      expect.objectContaining({ uid: 'incomplete', reason: 'missing_municipio' }),
      expect.objectContaining({ uid: 'viewer', reason: 'current_user' }),
    ]));
  });

  it('usa a distância canônica uma vez por candidato e atenua somente a pontuação geográfica do amigo', () => {
    const viewer = user('viewer', { latitude: -22.9, longitude: -43.2, estado: 'RJ', municipio: 'Rio de Janeiro' });
    const profiles = [
      candidate('near', { latitude: -22.91, longitude: -43.17, viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83 }),
      candidate('far', { latitude: -8.05, longitude: -34.9, estado: 'PE', municipio: 'Recife', viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83 }),
    ];
    const calculator = vi.mocked(TestBed.inject(DistanceCalculationService).calculateDistanceInKm);
    calculator.mockClear();
    calculator.mockReturnValueOnce(10).mockReturnValueOnce(2000);
    const input = { profiles, currentUser: viewer, mode: 'all' as const };
    const baseline = service.buildCardsResult(input);
    expect(calculator).toHaveBeenCalledTimes(2);
    expect(calculator).toHaveBeenNthCalledWith(2, -22.9, -43.2, -8.05, -34.9);
    expect(baseline.profiles.map(p => p.uid)).toEqual(['near', 'far']);
    const farScore = baseline.scores.find(p => p.uid === 'far')!.score;
    calculator.mockReturnValueOnce(10).mockReturnValueOnce(2000);
    const contextual = service.buildCardsResult({ ...input, contextualFriendUids: new Set(['far']) });
    expect(calculator).toHaveBeenCalledTimes(4);
    expect(contextual.profiles.find(p => p.uid === 'far')?.distanciaKm).toBe(2000);
    expect(contextual.scores.find(p => p.uid === 'far')!.score.distance).toBeGreaterThan(farScore.distance);
    expect(contextual.scores.find(p => p.uid === 'far')!.score.compatibility).toBe(farScore.compatibility);
    expect(contextual.rejected).toEqual(baseline.rejected);
  });

  it('R4.24 compara ordens independentes na fronteira de página sem acumular visitas', () => {
    const sim = visitSimulation();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(sim.now);
    try {
      const input = {
        currentUser: user('viewer'), mode: 'all' as const,
        profiles: [
          ...Array.from({ length: 14 }, (_, i) => candidate('card-' + i, {
            viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83,
          })),
          candidate('denied', { viewerCompatibilityAllowed: false }),
        ],
      };
      const baseline = service.buildCardsResult(input);
      const ids = baseline.profiles.map(card => card.uid);
      expect(ids).toHaveLength(14);
      expect(ids).not.toContain('denied');
      const target = ids[sim.pageSize];
      const session = { ...sim.session, viewer: 'viewer' };
      const compare = (reference: typeof baseline, visits: Map<string, number>,
        protectedIds = new Set<string>(), active = session) => {
        const scores = new Map(reference.scores.map(row => [row.uid, row.score.total]));
        const order = reference.profiles.map(card => card.uid);
        const rows = order.map(id => ({
          fixed: protectedIds.has(id),
          id, score: scores.get(id)!, eligible: true, blocked: false,
        }));
        const ranked = sim.rank(rows, 'two', { ...session, entries: [...visits] }, active);
        const result = ranked.map(row => row.id);
        expect([...result].sort()).toEqual([...order].sort());
        return result;
      };
      const visits = new Map([[target, sim.now], ['denied', sim.now]]);
      const current = service.buildCardsResult({ ...input, recentVisitTimestamps: visits });
      expect(current.scores).toEqual(baseline.scores);
      const actual = current.profiles.map(card => card.uid);
      expect([...actual].sort()).toEqual([...ids].sort());
      expect(actual.indexOf(target)).toBe(7);
      const candidateOrder = compare(baseline, visits);
      expect(candidateOrder.indexOf(target)).toBe(8);
      expect(candidateOrder.filter(id => id !== target)).toEqual(ids.filter(id => id !== target));
      expect(compare(baseline, new Map())).toEqual(ids);
      for (const at of [sim.now + 1, sim.now - 24 * sim.hour]) {
        expect(compare(baseline, new Map([[target, at]]))).toEqual(ids);
      }
      for (const patch of [{ authorized: false }, { generation: 2 }, { viewer: 'other' }]) {
        expect(compare(baseline, visits, new Set<string>(), { ...session, ...patch })).toEqual(ids);
      }
      const protectedIds = new Set([ids[0], ids[1]]);
      const context = { ...input, contextualFriendUids: new Set([ids[0]]),
        contextualInterestUids: new Set([ids[1]]) };
      const fixed = service.buildCardsResult(context);
      const original = fixed.profiles.map(card => card.uid);
      const mixed = new Map([...visits, [ids[0], sim.now] as const, [ids[1], sim.now] as const]);
      const proposed = compare(fixed, mixed, protectedIds);
      // R4.25: use the final Angular order, including reserved cards.
      const edge = sim.pageSize;
      const pinned = new Set([original[edge - 1], original[edge - 3]]);
      const simultaneous = new Map<string, number>();
      for (const index of [edge - 3, edge - 1, edge, edge + 1]) {
        simultaneous.set(original[index], sim.now);
      }
      const paged = compare(fixed, simultaneous, new Set([...protectedIds, ...pinned]));
      for (const uid of pinned) expect(paged.indexOf(uid)).toBe(original.indexOf(uid));
      expect(paged.indexOf(original[edge])).toBe(edge - 2);
      expect(paged.indexOf(original[edge + 1])).toBe(edge);
      expect(paged.slice(0, edge).filter(uid => !original.slice(0, edge).includes(uid)))
        .toEqual([original[edge]]);
      const ordinary = service.buildCards({ ...context, recentVisitTimestamps: mixed });
      for (const id of protectedIds) {
        expect(original).toContain(id);
        expect(proposed.indexOf(id)).toBe(original.indexOf(id));
        expect(ordinary.map(card => card.uid).indexOf(id)).toBe(original.indexOf(id));
      }
    } finally {
      clock.mockRestore();
    }
  });

  it('promove visita recente somente na ordenação, com perda de relevância ao envelhecer', () => {
    const viewer = user('viewer');
    const profiles = ['one', 'two', 'three', 'four'].map(uid => candidate(uid, {
      viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83,
    }));
    const input = { profiles, currentUser: viewer, mode: 'all' as const };
    const baseline = service.buildCardsResult(input);
    expect(baseline.profiles).toHaveLength(4);
    const uids = baseline.profiles.map(card => card.uid);
    const now = Date.now();
    const recent = service.buildCardsResult({ ...input, recentVisitTimestamps: new Map([[uids[3], now]]) });
    expect(recent.profiles.map(card => card.uid)).toEqual([uids[3], ...uids.slice(0, 3)]);
    expect(recent.scores).toEqual(baseline.scores);
    const older = service.buildCards({ ...input, recentVisitTimestamps: new Map([[uids[3], now - 17 * 60 * 60 * 1000]]) });
    expect(older.map(card => card.uid)).toEqual([uids[0], uids[1], uids[3], uids[2]]);
    const expired = service.buildCards({ ...input, recentVisitTimestamps: new Map([[uids[3], now - 24 * 60 * 60 * 1000]]) });
    expect(expired.map(card => card.uid)).toEqual(uids);
  });

  it('não acumula relevância de visita com amizade ou interesse e preserva os filtros', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({ ageRange: { min: 25, max: 40 } }),
    });
    const profiles = [
      ...['one', 'two', 'three'].map(uid => candidate(uid, { age: 30, viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83 })),
      candidate('denied', { age: 30, viewerCompatibilityAllowed: false }),
      candidate('young', { age: 22, viewerCompatibilityAllowed: true }),
    ];
    const input = { profiles, currentUser: viewer, mode: 'all' as const,
      contextualFriendUids: new Set(['one']), contextualInterestUids: new Set(['two']) };
    const baseline = service.buildCardsResult(input);
    expect(baseline.profiles).toHaveLength(3);
    const now = Date.now();
    const result = service.buildCardsResult({ ...input,
      recentVisitTimestamps: new Map(['one', 'two', 'denied', 'young'].map(uid => [uid, now])) });
    expect(result.profiles).toEqual(baseline.profiles);
    expect(result.rejected).toEqual(baseline.rejected);
    expect(service.buildCards({ ...input, currentUid: 'another', recentVisitTimestamps: new Map([['three', now]]) }))
      .toEqual(service.buildCards({ ...input, currentUid: 'another' }));
  });

  it('simula diversidade no trio inicial de Explorar em 42 combinações sem ampliar elegibilidade', () => {
    const viewer = user('viewer');
    const profiles = ['a', 'b', 'c', 'd', 'e', 'f'].map(uid => candidate(uid, {
      viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83,
    }));
    const input = { profiles, currentUser: viewer, mode: 'all' as const };
    const base = service.buildCardsResult(input);
    const ids = Object.freeze(base.profiles.map(card => card.uid));
    expect(ids).toHaveLength(6);
    const scores = new Map(base.scores.map(item => [item.uid, item.score.total] as const));
    const first = ids.slice(0, 3);
    let before = 0;
    let after = 0;
    let changed = 0;
    const now = Date.now();
    for (const pending of [...ids, null]) {
      for (const visited of [...ids, null]) {
        if (pending === visited) continue;
        const reference = service.buildCards({
          ...input,
          contextualInterestUids: new Set(pending ? [pending] : []),
          recentVisitTimestamps: new Map(visited ? [[visited, now]] : []),
        }).slice(0, 3).map(card => card.uid);
        const result = simulateExploreDiversity(ids, reference, scores);
        before += first.filter(uid => reference.includes(uid)).length;
        after += result.slice(0, 3).filter(uid => reference.includes(uid)).length;
        if (result !== ids) changed++;
        expect(result.slice(0, 2)).toEqual(ids.slice(0, 2));
        expect([...result].sort()).toEqual([...ids].sort());
        expect(result.every((uid, index) => Math.abs(ids.indexOf(uid) - index) <= 1)).toBe(true);
      }
    }
    expect({ before, after, changed }).toEqual({ before: 90, after: 78, changed: 12 });
  });

  it('preserva Explorar quando falta alternativa comparável ou já existe diversidade', () => {
    const ids = Object.freeze(['a', 'b', 'c', 'd']);
    const scores = new Map([['c', 90], ['d', 88]]);
    expect(simulateExploreDiversity(ids, ids, scores)).toEqual(['a', 'b', 'd', 'c']);
    expect(simulateExploreDiversity(ids, ['other', 'a', 'b'], scores)).toBe(ids);
    expect(simulateExploreDiversity(ids.slice(0, 3), ids, scores)).toEqual(ids.slice(0, 3));
    expect(simulateExploreDiversity(ids, ids, new Map())).toBe(ids);
    for (const value of [87.99, 93, NaN, Infinity]) {
      scores.set('d', value);
      expect(simulateExploreDiversity(ids, ids, scores)).toBe(ids);
    }
  });

  it('prioriza interesse pendente elegível sem alterar score ou ordem dos demais', () => {
    const viewer = user('viewer');
    const profiles = ['one', 'two', 'three'].map(uid => candidate(uid, {
      viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83,
    }));
    const input = { profiles, currentUser: viewer, mode: 'all' as const };
    const baseline = service.buildCardsResult(input);
    expect(baseline.profiles).toHaveLength(3);
    const target = baseline.profiles[2].uid;
    const result = service.buildCardsResult({ ...input, contextualInterestUids: new Set([target]) });
    expect(result.profiles.map(card => card.uid)).toEqual([
      target, ...baseline.profiles.slice(0, 2).map(card => card.uid),
    ]);
    expect(result.scores).toEqual(baseline.scores);
    expect(service.buildCards({ ...input, contextualInterestUids: new Set([target]),
      contextualFriendUids: new Set([target]) }).map(card => card.uid))
      .toEqual(baseline.profiles.map(card => card.uid));
  });

  it('interesse unilateral não amplia elegibilidade nem a prioridade de outra sessão', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({ ageRange: { min: 25, max: 40 } }),
    });
    const profiles = [
      candidate('denied', { age: 30, viewerCompatibilityAllowed: false }),
      candidate('young', { age: 22, viewerCompatibilityAllowed: true }),
      candidate('incomplete', { age: 30, municipio: '', viewerCompatibilityAllowed: true }),
      candidate('viewer', { age: 30, viewerCompatibilityAllowed: true }),
      candidate('one', { age: 30, viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83 }),
      candidate('two', { age: 30, viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.83 }),
    ];
    const input = { profiles, currentUser: viewer, mode: 'all' as const };
    const baseline = service.buildCardsResult(input);
    expect(baseline.profiles).toHaveLength(2);
    const result = service.buildCardsResult({ ...input,
      contextualInterestUids: new Set(['denied', 'young', 'incomplete', 'viewer']) });
    expect(result.profiles).toEqual(baseline.profiles);
    expect(result.rejected).toEqual(baseline.rejected);
    const otherSession = { ...input, currentUid: 'different-viewer' };
    expect(service.buildCards({ ...otherSession, contextualInterestUids: new Set(['two', 'viewer']) }))
      .toEqual(service.buildCards(otherSession));
  });

  it('aplica a ordem sugerida entre perfis comparáveis somente após os filtros', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({ ageRange: { min: 25, max: 40 } }),
    });
    const profiles = [candidate('one', { age: 30 }), candidate('two', { age: 30 }), candidate('young', { age: 20 })];
    const input = { profiles, currentUser: viewer, mode: 'all' as const, applyVisibility: false };
    const baseline = service.buildCards(input).map(({ uid }) => uid);
    const recommended = [...baseline].reverse();
    const result = service.buildCards({
      ...input,
      suggestedOrders: [['young', ...recommended]],
    });

    expect(baseline).toHaveLength(2);
    expect(result.map(({ uid }) => uid)).toEqual(recommended);
    expect(service.buildCards(input).map(({ uid }) => uid)).toEqual(baseline);
  });

  it('Básico mantém todos e ordena por prática preferida', () => {
    const viewer = subscribedUser('viewer', 'basic', {
      discoveryPreferences: preferences({
        sexualPractices: ['bdsm'],
        sexualPracticeMode: 'prefer',
      }),
    });

    const result = service.buildCardsResult({
      profiles: [
        candidate('without-match', { publicSexualPractices: ['tantra'] }),
        candidate('with-match', { publicSexualPractices: ['bdsm'] }),
      ],
      currentUser: viewer,
      mode: 'all',
      applyVisibility: false,
    });

    expect(result.profiles.map((profile) => profile.uid)).toEqual([
      'with-match',
      'without-match',
    ]);
    expect(result.profiles[0].preferenceMatchScore).toBe(1);
    expect(result.profiles[1].preferenceMatchScore).toBe(0);
  });

  it('Premium remove candidato que não atende característica obrigatória', () => {
    const viewer = subscribedUser('viewer', 'premium', {
      discoveryPreferences: preferences({
        bodyPreferences: ['tattoos'],
        bodyPreferenceMode: 'require',
      }),
    });

    const result = service.buildCardsResult({
      profiles: [
        candidate('without-trait', { publicBodyTraits: ['curvy'] }),
        candidate('with-trait', { publicBodyTraits: ['tattoos'] }),
      ],
      currentUser: viewer,
      mode: 'all',
      applyVisibility: false,
    });

    expect(result.profiles.map((profile) => profile.uid)).toEqual(['with-trait']);
    expect(result.rejected).toEqual([
      expect.objectContaining({
        uid: 'without-trait',
        reason: 'body_trait_mismatch',
      }),
    ]);
  });

  it('intenção em modo preferir influencia ranking sem excluir', () => {
    const viewer = user('viewer', {
      discoveryPreferences: preferences({
        relationshipIntents: ['serious'],
        relationshipIntentMode: 'prefer',
      }),
    });

    const result = service.buildCardsResult({
      profiles: [
        candidate('casual', { publicRelationshipIntents: ['casual'] }),
        candidate('serious', { publicRelationshipIntents: ['serious'] }),
      ],
      currentUser: viewer,
      mode: 'all',
      applyVisibility: false,
    });

    expect(result.profiles.map((profile) => profile.uid)).toEqual([
      'serious',
      'casual',
    ]);
    expect(result.rejected).toEqual([]);
  });
});

function preferences(
  patch: Partial<IUserDiscoveryPreferences> = {}
): IUserDiscoveryPreferences {
  return {
    genderInterests: [],
    relationshipIntents: [],
    acceptsCouples: true,
    acceptsSingles: true,
    acceptsTransProfiles: null,
    ageRange: null,
    maxDistanceKm: null,
    locationRequired: false,
    relationshipIntentMode: 'require',
    sexualPractices: [],
    sexualPracticeMode: 'prefer',
    bodyPreferences: [],
    bodyPreferenceMode: 'prefer',
    updatedAt: 1,
    ...patch,
  };
}

function user(uid: string, patch: Partial<IUserDados> = {}): IUserDados {
  return {
    uid,
    nickname: uid,
    email: null,
    photoURL: null,
    role: 'free',
    lastLogin: 0,
    descricao: '',
    isSubscriber: false,
    ...patch,
  };
}

function candidate(uid: string, patch: Partial<IUserDados> = {}): IUserDados {
  return user(uid, {
    gender: 'mulher',
    estado: 'RJ',
    municipio: 'Rio de Janeiro',
    ...patch,
  });
}

function subscribedUser(
  uid: string,
  role: 'basic' | 'premium' | 'vip',
  patch: Partial<IUserDados> = {}
): IUserDados {
  const now = Date.now();
  return user(uid, {
    role,
    tier: role,
    billingProjectionVersion: 1,
    isSubscriber: true,
    subscriptionStatus: 'active',
    subscriptionScope: 'platform_subscription',
    subscriptionStartedAt: now - 60_000,
    subscriptionEndsAt: now + 3_600_000,
    ...patch,
  });
}
