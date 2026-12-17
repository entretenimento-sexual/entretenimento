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
