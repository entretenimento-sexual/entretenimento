// src/app/dashboard/discovery/models/discovery-mode.model.ts
// -----------------------------------------------------------------------------
// DiscoveryModeModel
// -----------------------------------------------------------------------------
//
// Registro central dos modos nativos de descoberta.
//
// Responsabilidade:
// - evitar strings soltas em componentes;
// - manter "Todos" como modo padrão;
// - alimentar a barra visual DiscoveryModeTabsComponent;
// - declarar regras de produto por modo:
//   - exige localização;
//   - exige presença online;
//   - origem principal dos dados;
//   - disponibilidade atual;
// - preparar evolução para Região, Recentes, Bombando, Compatíveis e outros.
//
// Regra importante:
// - este arquivo NÃO busca dados;
// - este arquivo NÃO calcula score;
// - este arquivo NÃO filtra perfis sozinho;
// - ele apenas descreve os modos disponíveis para outras camadas.
//
// Camadas consumidoras esperadas:
// - DiscoveryModeTabsComponent: usa tabs visuais;
// - ProfilesDiscoveryPageComponent: decide qual fluxo renderizar;
// - DiscoveryCardEnrichmentService: usa apenas modos de ranking de perfis;
// - futuras facades/orchestrators: usam source/requiresLocation/requiresOnlinePresence.

import type { ContentAccessPolicy } from 'src/app/core/access/content-access-policy.model';

export const DISCOVERY_MODE_VALUES = [
  'all',
  'explore',
  'friends',
  'visited',
  'interests',
  'online',
  'today',
  'nearby',
  'region',
  'recent',
  'trending',
  'compatible',
] as const;

export type DiscoveryMode = (typeof DISCOVERY_MODE_VALUES)[number];

/** Seleções de apresentação; não compõem a consulta nem a chave de cache. */
export type DiscoveryContextualFilter = 'recommended' | 'friends' | 'visited' | 'interests';

export function getDiscoveryContextualFilter(mode: DiscoveryMode): DiscoveryContextualFilter {
  return mode === 'friends' || mode === 'visited' || mode === 'interests'
    ? mode : 'recommended';
}

export function isDiscoveryPublicFeedMode(mode: DiscoveryMode): boolean {
  return mode === 'all' || mode === 'explore' || getDiscoveryContextualFilter(mode) !== 'recommended';
}

/**
 * Modos compatíveis com o pipeline de public_profiles + score.
 *
 * "today" fica fora porque usa user_intent_statuses como fonte própria e não
 * deve ser encaminhado ao motor de ranking de perfis.
 */
// As seleções de apresentação reutilizam o score e a consulta all.
export type DiscoveryProfileRankingMode = Exclude<DiscoveryMode,
  'today' | 'explore' | 'friends' | 'visited' | 'interests'>;

export type DiscoveryModeSource =
  | 'public_profiles'
  | 'presence'
  | 'intent_status'
  | 'geolocation'
  | 'score'
  | 'compatibility';

export type DiscoveryModeAvailability =
  | 'enabled'
  | 'disabled'
  | 'planned';

export interface DiscoveryModeConfig {
  id: DiscoveryMode;

  /**
   * Origem conceitual principal do modo.
   *
   * Isso não obriga a implementação a usar uma única fonte.
   * Exemplo:
   * - "Todos" nasce de public_profiles, mas pode receber presença como bônus;
   * - "Online" nasce da presence, mas usa public_profiles para o card;
   * - "Hoje" nasce de status temporários publicados pelo próprio usuário;
   * - "Perto" pode nascer de public_profiles + geohash/localização.
   */
  source: DiscoveryModeSource;

  /**
   * Quando true, o modo precisa de localização ativa do usuário.
   *
   * Exemplo:
   * - nearby: true;
   * - all/online/today/region: false.
   */
  requiresLocation: boolean;

  /**
   * Quando true, o modo só faz sentido para perfis com presença online.
   *
   * Exemplo:
   * - online: true.
   */
  requiresOnlinePresence: boolean;

  /**
   * Disponibilidade atual do modo.
   *
   * enabled:
   *   pode ser clicado.
   *
   * disabled/planned:
   *   aparece na barra para comunicar evolução, mas não é clicável.
   */
  availability: DiscoveryModeAvailability;

  /** Campos visuais usados pela barra. */
  label: string;
  shortLabel?: string;
  icon: string;
  ariaLabel: string;
  badge?: string;
  description?: string;

  /**
   * Política opcional de acesso. Mantém perfil, assinatura e elegibilidade em
   * um único contrato, sem acoplar a descoberta ao provedor de pagamento.
   */
  accessPolicy?: Readonly<ContentAccessPolicy>;
}

export interface DiscoveryModeTab {
  id: DiscoveryMode;
  label: string;
  shortLabel?: string;
  icon: string;
  ariaLabel: string;
  disabled?: boolean;
  badge?: string;
  description?: string;
}

/**
 * Default recomendado:
 * - "Todos" como entrada principal da descoberta;
 * - não exige localização;
 * - usa ranking refinado;
 * - online, distância e compatibilidade entram como bônus, não como bloqueio.
 */
export const DEFAULT_DISCOVERY_MODE: DiscoveryProfileRankingMode = 'all';

export const DISCOVERY_MODE_CONFIGS: Record<DiscoveryMode, DiscoveryModeConfig> = {
  all: {
    id: 'all',
    source: 'public_profiles',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'enabled',

    label: 'Todos',
    icon: 'fas fa-users',
    ariaLabel: 'Ver todos os perfis',
  },

  explore: {
    id: 'explore',
    source: 'public_profiles',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'enabled',
    label: 'Explorar',
    icon: 'fas fa-compass',
    ariaLabel: 'Explorar perfis sem prioridades de conexões',
  },

  friends: {
    id: 'friends',
    source: 'public_profiles',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'enabled',
    label: 'Amigos',
    icon: 'fas fa-user-friends',
    ariaLabel: 'Ver meus amigos',
  },

  visited: {
    id: 'visited',
    source: 'public_profiles',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'enabled',
    label: 'Visitados',
    icon: 'fas fa-history',
    ariaLabel: 'Ver perfis visitados recentemente',
  },

  interests: {
    id: 'interests',
    source: 'public_profiles',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'enabled',
    label: 'Interesses',
    icon: 'fas fa-heart',
    ariaLabel: 'Ver solicitações de amizade pendentes que enviei',
  },

  online: {
    id: 'online',
    source: 'presence',
    requiresLocation: false,
    requiresOnlinePresence: true,
    availability: 'enabled',

    label: 'Online',
    icon: 'fas fa-bolt',
    ariaLabel: 'Ver perfis online',
  },

  today: {
    id: 'today',
    source: 'intent_status',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'enabled',

    label: 'Hoje',
    icon: 'fas fa-calendar-day',
    ariaLabel: 'Ver pessoas disponíveis hoje',
    description: 'Status temporários por região, sem localização precisa.',
  },

  nearby: {
    id: 'nearby',
    source: 'geolocation',
    requiresLocation: true,
    requiresOnlinePresence: false,
    availability: 'planned',

    label: 'Perto',
    icon: 'fas fa-location-dot',
    ariaLabel: 'Ver perfis próximos',
    badge: 'em breve',
  },

  region: {
    id: 'region',
    source: 'public_profiles',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'planned',

    label: 'Região',
    icon: 'fas fa-map-location-dot',
    ariaLabel: 'Ver perfis por região',
    badge: 'em breve',
  },

  recent: {
    id: 'recent',
    source: 'score',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'planned',

    label: 'Recentes',
    icon: 'fas fa-clock',
    ariaLabel: 'Ver perfis recentes',
    badge: 'em breve',
  },

  trending: {
    id: 'trending',
    source: 'score',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'planned',

    label: 'Bombando',
    icon: 'fas fa-fire',
    ariaLabel: 'Ver perfis em destaque',
    badge: 'em breve',
  },

  compatible: {
    id: 'compatible',
    source: 'compatibility',
    requiresLocation: false,
    requiresOnlinePresence: false,
    availability: 'planned',

    label: 'Compatíveis',
    icon: 'fas fa-heart',
    ariaLabel: 'Ver perfis compatíveis',
    badge: 'em breve',
  },
} as const;

/**
 * Lista visual usada pela barra.
 *
 * Mantém o nome atual para não quebrar ProfilesDiscoveryPageComponent.
 */
export const DISCOVERY_MODE_TABS: readonly DiscoveryModeTab[] =
  DISCOVERY_MODE_VALUES.map((mode) => {
    const config = DISCOVERY_MODE_CONFIGS[mode];

    return {
      id: config.id,
      label: config.label,
      shortLabel: config.shortLabel,
      icon: config.icon,
      ariaLabel: config.ariaLabel,
      disabled: config.availability !== 'enabled',
      badge: config.badge,
      description: config.description,
    };
  });

export function isDiscoveryMode(value: unknown): value is DiscoveryMode {
  return DISCOVERY_MODE_VALUES.includes(value as DiscoveryMode);
}

export function isDiscoveryProfileRankingMode(
  value: unknown
): value is DiscoveryProfileRankingMode {
  return isDiscoveryMode(value) && value !== 'today' && value !== 'explore'
    && getDiscoveryContextualFilter(value) === 'recommended';
}

/**
 * Normaliza a navegação completa da descoberta, incluindo experiências com
 * fonte própria, como o modo "Hoje".
 */
export function normalizeDiscoveryExperienceMode(value: unknown): DiscoveryMode {
  return isDiscoveryMode(value) ? value : DEFAULT_DISCOVERY_MODE;
}

/**
 * Mantém o nome histórico usado pelo pipeline de cards públicos.
 *
 * Modos com fonte própria não entram no score. Caso "today" seja recebido por
 * um consumidor antigo, o fallback defensivo é "all".
 */
export function normalizeDiscoveryMode(
  value: unknown
): DiscoveryProfileRankingMode {
  return isDiscoveryProfileRankingMode(value)
    ? value
    : DEFAULT_DISCOVERY_MODE;
}

export function getDiscoveryModeConfig(
  mode: DiscoveryMode | null | undefined
): DiscoveryModeConfig {
  return DISCOVERY_MODE_CONFIGS[normalizeDiscoveryExperienceMode(mode)];
}

export function getDiscoveryModeAccessPolicy(
  mode: DiscoveryMode | null | undefined
): Readonly<ContentAccessPolicy> | null {
  return getDiscoveryModeConfig(mode).accessPolicy ?? null;
}

export function isDiscoveryModeEnabled(
  mode: DiscoveryMode | null | undefined
): boolean {
  return getDiscoveryModeConfig(mode).availability === 'enabled';
}

/**
 * Define se o modo de descoberta precisa de localização do navegador.
 *
 * Mantém o nome atual para compatibilidade com OnlineUsersComponent e demais
 * consumidores já existentes.
 */
export function discoveryModeRequiresLocation(mode: DiscoveryMode): boolean {
  return getDiscoveryModeConfig(mode).requiresLocation;
}

export function discoveryModeRequiresOnlinePresence(
  mode: DiscoveryMode | null | undefined
): boolean {
  return getDiscoveryModeConfig(mode).requiresOnlinePresence;
}
