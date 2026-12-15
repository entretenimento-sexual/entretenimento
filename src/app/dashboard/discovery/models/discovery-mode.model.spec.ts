import { describe, expect, it } from 'vitest';

import {
  DISCOVERY_MODE_CONFIGS,
  DISCOVERY_MODE_TABS,
  discoveryModeRequiresLocation,
  discoveryModeRequiresOnlinePresence,
  getDiscoveryModeAccessPolicy,
  getDiscoveryContextualFilter,
  isDiscoveryPublicFeedMode,
  isDiscoveryModeEnabled,
  normalizeDiscoveryExperienceMode,
  normalizeDiscoveryMode,
} from './discovery-mode.model';

describe('discovery-mode.model', () => {
  it('mantém todos como fallback para valores desconhecidos', () => {
    expect(normalizeDiscoveryMode('desconhecido')).toBe('all');
  });

  it('separa experiência de hoje do pipeline de ranking de perfis', () => {
    expect(normalizeDiscoveryExperienceMode('today')).toBe('today');
    expect(normalizeDiscoveryMode('today')).toBe('all');
  });

  it('habilita Explorar sem criar um modo de ranking ou exigir localização', () => {
    expect(isDiscoveryModeEnabled('explore')).toBe(true);
    expect(normalizeDiscoveryExperienceMode('explore')).toBe('explore');
    expect(normalizeDiscoveryMode('explore')).toBe('all');
    expect(DISCOVERY_MODE_CONFIGS.explore.source).toBe('public_profiles');
    expect(discoveryModeRequiresLocation('explore')).toBe(false);
    expect(discoveryModeRequiresOnlinePresence('explore')).toBe(false);
    expect(DISCOVERY_MODE_TABS.find(tab => tab.id === 'explore')?.disabled).toBe(false);
  });

  it('reutiliza all para os três modos contextuais sem criar novo modo de ranking', () => {
    for (const mode of ['friends', 'visited', 'interests'] as const) {
      expect(isDiscoveryModeEnabled(mode)).toBe(true);
      expect(isDiscoveryPublicFeedMode(mode)).toBe(true);
      expect(getDiscoveryContextualFilter(mode)).toBe(mode);
      expect(normalizeDiscoveryMode(mode)).toBe('all');
    }
    expect(getDiscoveryContextualFilter('all')).toBe('recommended');
    expect(isDiscoveryPublicFeedMode('today')).toBe(false);
  });

  it('declara hoje como modo habilitado baseado em status temporário', () => {
    expect(isDiscoveryModeEnabled('today')).toBe(true);
    expect(DISCOVERY_MODE_CONFIGS.today.source).toBe('intent_status');
  });

  it('não exige GPS nem presença online para o modo hoje', () => {
    expect(discoveryModeRequiresLocation('today')).toBe(false);
    expect(discoveryModeRequiresOnlinePresence('today')).toBe(false);
  });

  it('mantém os modos atuais sem bloqueio de assinatura implícito', () => {
    expect(getDiscoveryModeAccessPolicy('all')).toBeNull();
    expect(getDiscoveryModeAccessPolicy('today')).toBeNull();
  });

  it('expõe hoje como aba navegável e mantém perto planejado', () => {
    expect(
      DISCOVERY_MODE_TABS.find((tab) => tab.id === 'today')?.disabled
    ).toBe(false);
    expect(
      DISCOVERY_MODE_TABS.find((tab) => tab.id === 'nearby')?.disabled
    ).toBe(true);
  });
});
