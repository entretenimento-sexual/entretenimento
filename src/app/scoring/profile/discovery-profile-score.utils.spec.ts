import { describe, expect, it } from 'vitest';
import { scoreDiscoveryProfile, type DiscoveryScoreContext } from './discovery-profile-score.utils';

describe('DiscoveryProfileScoreUtils / geografia contextual', () => {
  const context: DiscoveryScoreContext = {
    mode: 'all', viewerUid: 'viewer', viewerEstado: 'RJ', viewerMunicipio: 'Rio de Janeiro',
    maxUsefulDistanceKm: 20, contextualGeography: { friendUids: new Set() },
  };
  const score = (distance: number | null, estado = 'RJ', municipio = 'Rio de Janeiro', ctx = context) =>
    scoreDiscoveryProfile({ uid: 'target', distanciaKm: distance, estado, municipio }, ctx);

  it('continua diferenciando distâncias além da referência sem aplicar corte', () => {
    const values = [1, 10, 20, 80, 2000].map(km => score(km).distance);
    expect(values.every((value, index) => index === 0 || value < values[index - 1])).toBe(true);
    expect(values[4]).toBeGreaterThan(0);
  });

  it('usa município e estado como fallback sem atribuir quilômetros', () => {
    const local = score(null);
    const sameState = score(null, 'RJ', 'Niterói');
    const distant = score(null, 'PE', 'Recife');
    const unknown = score(null, '', '');
    expect(local.distance).toBeGreaterThan(sameState.distance);
    expect(sameState.distance).toBeGreaterThan(distant.distance);
    expect(distant.distance).toBeGreaterThan(unknown.distance);
    expect(score(Number.NaN).distance).toBe(local.distance);
    expect(score(-1).distance).toBe(local.distance);
  });

  it('não trata municípios homônimos de estados distintos como a mesma cidade', () => {
    expect(score(null, 'PE', 'Rio de Janeiro').region).toBe(score(null, 'PE', 'Recife').region);
    expect(score(null, '', 'Rio de Janeiro').region).toBeLessThan(score(null).region);
  });

  it('reduz a influência geográfica de amizade confirmada sem alterar outros componentes', () => {
    const friend = { ...context, contextualGeography: { friendUids: new Set(['target']) } };
    const ordinary = score(2000, 'PE', 'Recife');
    const contextual = score(2000, 'PE', 'Recife', friend);
    expect(contextual.distance).toBeGreaterThan(ordinary.distance);
    expect(contextual.region).toBeGreaterThan(ordinary.region);
    expect(contextual.compatibility).toBe(ordinary.compatibility);
    expect(contextual.quality).toBe(ordinary.quality);
    const gap = score(1).distance - ordinary.distance;
    expect(score(1, 'RJ', 'Rio de Janeiro', friend).distance - contextual.distance).toBeCloseTo(gap * 0.25);
  });

  it('mantém modos legados e não cria prioridade de amizade sem localização', () => {
    const legacy = { ...context, contextualGeography: undefined };
    const online = { ...context, mode: 'online' as const, contextualGeography: { friendUids: new Set(['target']) } };
    expect(score(2000, 'PE', 'Recife', online)).toEqual(score(2000, 'PE', 'Recife', { ...online, contextualGeography: undefined }));
    expect(score(80, 'RJ', 'Rio de Janeiro', legacy).distance).toBe(score(2000, 'RJ', 'Rio de Janeiro', legacy).distance);
    const noLocation = { ...context, viewerEstado: null, viewerMunicipio: null };
    expect(score(null, '', '', { ...noLocation, contextualGeography: { friendUids: new Set(['target']) } })).toEqual(score(null, '', '', noLocation));
  });
});

describe('DiscoveryProfileScoreUtils / composição', () => {
  it.each(['constructor', '__proto__', 'desconhecido'])(
    'usa a contribuição de free para role ou tier desconhecido (%s)',
    value => {
      const expected = scoreDiscoveryProfile({ role: 'free' });
      expect(scoreDiscoveryProfile({ role: value })).toEqual(expected);
      expect(scoreDiscoveryProfile({ tier: value })).toEqual(expected);
      expect(Number.isFinite(expected.total)).toBe(true);
    }
  );

  it('preserva normalização e precedência de role sobre tier', () => {
    expect(scoreDiscoveryProfile({ role: ' VIP ', tier: 'free' }).role).toBe(8);
    expect(scoreDiscoveryProfile({ tier: 'premium' }).role).toBeCloseTo(6.88);
  });

  it('usa os pesos de all para chaves herdadas recebidas em tempo de execução', () => {
    for (const mode of ['constructor', '__proto__']) {
      const context = { mode } as DiscoveryScoreContext;
      const score = scoreDiscoveryProfile({}, context);
      expect(score.total).toBe(scoreDiscoveryProfile({}).total);
      expect(Number.isFinite(score.total)).toBe(true);
    }
  });

  const totals = {
    all: 102, online: 108, nearby: 103, region: 99,
    recent: 99, trending: 99, compatible: 100,
  } as const;

  for (const mode of Object.keys(totals) as Array<keyof typeof totals>) {
    it(`preserva a soma ponderada de ${mode} e o desempate por UID`, () => {
      const nowMs = 1_700_000_000_000;
      const score = scoreDiscoveryProfile({
        uid: 'a', nickname: 'Ana', gender: 'mulher', orientation: 'bissexual',
        photoURL: 'avatar.jpg',
        photosCount: 6, videosCount: 3, distanciaKm: 0, municipio: 'Rio de Janeiro',
        estado: 'RJ', lastSeen: nowMs, role: 'vip', isOnline: true,
        compatibilityScore: 1, engagementScore: 100,
      }, { mode, nowMs, viewerMunicipio: 'Rio de Janeiro', viewerEstado: 'RJ' });

      expect(score.mode).toBe(mode);
      expect(score.tieBreaker).toBeCloseTo(0.0097, 8);
      expect(score.total).toBeCloseTo(totals[mode] + 0.0097, 8);
    });
  }
});

describe('DiscoveryProfileScoreUtils / engajamento público', () => {
  it('aplica a escala de 0 a 100 sem salto entre 1 e 2', () => {
    for (const engagementScore of [0, 1, 2, 50, 100]) {
      const score = scoreDiscoveryProfile({ engagementScore }, { mode: 'trending' });
      expect(score.engagement).toBeCloseTo(30 * engagementScore / 100, 8);
    }
  });

  it('não substitui pontos ausentes, inválidos ou zero por atividade inferida', () => {
    for (const engagementScore of [undefined, null, 0, -1, 101, NaN, Infinity]) {
      const score = scoreDiscoveryProfile({
        engagementScore, viewsCount: 9999, likesCount: 999, mediaCount: 10,
      });
      expect(score.engagement).toBe(0);
      expect(Number.isFinite(score.total)).toBe(true);
    }
  });

  it('preserva o ganho da primeira mídia antes e depois da projeção', () => {
    const context = { mode: 'trending', nowMs: 1_700_000_000_000 } as const;
    const empty = scoreDiscoveryProfile({}, context);
    const photo = { mediaCount: 1, photosCount: 1 };
    const video = { mediaCount: 1, videosCount: 1 };
    const gain = (item: Parameters<typeof scoreDiscoveryProfile>[0]) =>
      scoreDiscoveryProfile(item, context).total - empty.total;
    expect(gain(photo)).toBeCloseTo(0.81, 8);
    expect(gain(video)).toBeCloseTo(1.05, 8);
    expect(gain({ ...photo, engagementScore: 2 })).toBeCloseTo(1.41, 8);
    expect(gain({ ...video, engagementScore: 4 })).toBeCloseTo(2.25, 8);
  });
});

describe('DiscoveryProfileScoreUtils / qualidade do cartão público', () => {
  const base = { uid: 'a', nickname: 'Ana' };

  it('ignora valores legados mesmo em cartões antigos no cache', () => {
    const expected = scoreDiscoveryProfile(base);
    expect(expected.quality).toBeCloseTo(18 * 5 / 17, 8);
    for (const profileCompletenessScore of [null, 0, 1, 50, 100]) {
      const cached = { ...base, profileCompletenessScore };
      expect(scoreDiscoveryProfile(cached)).toEqual(expected);
    }
  });

  it('preserva as contribuições do avatar e a saturação de mídia', () => {
    const before = scoreDiscoveryProfile(base);
    const avatar = { ...base, photoURL: 'avatar.jpg' };
    const after = scoreDiscoveryProfile(avatar);
    expect(after.quality - before.quality).toBeCloseTo(18 * 4 / 17, 8);
    expect(after.media - before.media).toBeCloseTo(14 * 0.58, 8);
    const gallery = scoreDiscoveryProfile({ ...avatar, photosCount: 6, videosCount: 3 });
    expect(gallery.quality).toBe(after.quality);
    expect(gallery.media).toBe(14);
  });

  it('ignora imagens padrão nos dois componentes', () => {
    for (const photoURL of ['', 'imagem-padrao.png', 'DEFAULT.jpg', 'placeholder.png']) {
      expect(scoreDiscoveryProfile({ ...base, photoURL })).toEqual(scoreDiscoveryProfile(base));
    }
  });
});

describe('R1.6.3 / sensibilidade do perfil em all', () => {
  it('mede o efeito da galeria e do avatar antes da hipótese de autoria', () => {
    const context = { mode: 'all', nowMs: 1_700_000_000_000 } as const;
    const base = { uid: 'target', nickname: 'Ana', role: 'free' };
    const initial = scoreDiscoveryProfile(base, context).total;
    // Controles sem audiência de profile-contribution.policy.test.ts.
    const gain = (photosCount: number, videosCount: number, engagementScore: number, photoURL = '') =>
      scoreDiscoveryProfile({
        ...base, photosCount, videosCount, mediaCount: photosCount + videosCount, engagementScore, photoURL,
      }, context).total - initial;
    const pair = gain(1, 1, 6);
    const gallery = gain(6, 3, 24);
    const avatar = gain(0, 0, 0, 'avatar.jpg');
    expect(pair).toBeCloseTo(2.53, 8);
    expect(gallery).toBeCloseTo(10.4, 8);
    expect(avatar).toBeCloseTo(12.36, 2);
    // Limite superior teórico da parcela autoral mista da R1.4.21.
    expect(pair + 3 * 0.84).toBeLessThan(gallery);
    expect(gallery).toBeLessThan(avatar);
  });
});

describe('R1.6.30 / influência da projeção do perfil por modo', () => {
  it('mantém a queda do engajamento separada da afinidade e dos sinais estruturais', () => {
    const card = { uid: 'same', mediaCount: 2, photosCount: 1, videosCount: 1, compatibilityScore: 0.8 };
    for (const [mode, delta] of [['all', 3.12], ['trending', 15.6], ['compatible', 2.08]] as const) {
      const context = { mode, nowMs: 1_700_000_000_000 };
      const hot = scoreDiscoveryProfile({ ...card, engagementScore: 58 }, context);
      const cold = scoreDiscoveryProfile({ ...card, engagementScore: 6 }, context);
      expect(hot.total - cold.total).toBeCloseTo(delta, 8);
      expect(hot.media).toBe(cold.media);
      expect(hot.quality).toBe(cold.quality);
      expect(hot.compatibility).toBe(cold.compatibility);
    }
  });
});

describe('DiscoveryProfileScoreUtils / separação de sinais', () => {
  for (const mode of ['all', 'online', 'nearby', 'region', 'recent', 'trending', 'compatible'] as const) {
    it(`isola o peso do plano em ${mode} e ignora metadados de campanha`, () => {
      const context = { mode, nowMs: 1_700_000_000_000 };
      const profile = { uid: 'target', role: 'free', engagementScore: 65, compatibilityScore: 0.8 };
      const free = scoreDiscoveryProfile(profile, context);
      const vip = scoreDiscoveryProfile({ ...profile, role: 'vip' }, context);
      expect(vip.role).toBeGreaterThan(free.role);
      expect(vip.total - free.total).toBeCloseTo(vip.role - free.role, 8);
      expect({ ...vip, role: free.role, total: free.total }).toEqual(free);
      const withCampaign = { ...profile, sponsored: true, campaignId: 'fixture', boost: 100 };
      expect(scoreDiscoveryProfile(withCampaign, context)).toEqual(free);
    });
  }
});
