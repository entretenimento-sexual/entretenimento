// Adaptador de apresentação; fórmula canônica em scoring/community.
import type { PreferenceProfile } from 'src/app/preferences/models/preference-profile.model';
import type { CommunityPreviewCard } from '../data-access/community-preview.model';
import type { CommunityTagDefinition } from '../data-access/community-tag.model';
import type { CommunityDiscoverySessionBehaviorState } from './community-discovery-session-behavior.service';
import { resolveCommunityCombinedRelevance } from '../../scoring/community/community-contextual-relevance';
import type { CommunityContextualPreviewCard } from '../../scoring/community/community-contextual-relevance';

export { resolveCommunityContextualRelevance } from '../../scoring/community/community-contextual-relevance';
export type {
  CommunityContextualMatch,
  CommunityContextualRelevance,
  CommunityContextualPreviewCard,
} from '../../scoring/community/community-contextual-relevance';

/**
 * Compatibilidade de API com a apresentação existente.
 *
 * O backend define integralmente a ordem da descoberta e o cursor que continua
 * essa ordem. O cliente pode ocultar um card por decisão efêmera do próprio
 * viewer e anexar metadados contextuais, mas nunca reordenar os sobreviventes.
 */
export function personalizeCommunityDiscoveryCards(
  items: readonly CommunityPreviewCard[],
  catalog: readonly CommunityTagDefinition[],
  profile: Readonly<PreferenceProfile> | null,
  sessionBehavior?: Readonly<CommunityDiscoverySessionBehaviorState>
): readonly CommunityContextualPreviewCard[] {
  const hidden = new Set(sessionBehavior?.hiddenCommunityIds ?? []);

  return items
    .filter((item) => !hidden.has(item.communityId))
    .map((item) => ({
      ...item,
      contextualRelevance: resolveCommunityCombinedRelevance(
        item,
        catalog,
        profile
      ),
    } satisfies CommunityContextualPreviewCard));
}

export function communityContextualMatchLabel(
  item: Readonly<CommunityPreviewCard>
): string | null {
  const relevance = (item as CommunityContextualPreviewCard).contextualRelevance;
  const count = relevance?.matches.length ?? 0;

  if (count <= 0) return null;
  return count === 1
    ? 'Combina com 1 interesse seu'
    : `Combina com ${count} interesses seus`;
}
