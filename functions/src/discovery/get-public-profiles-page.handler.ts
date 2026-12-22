// functions/src/discovery/get-public-profiles-page.handler.ts
// -----------------------------------------------------------------------------
// DISCOVERY PUBLIC PROFILES READ BOUNDARY
// -----------------------------------------------------------------------------
// Todas as listagens/hidratações públicas passam por uma fronteira backend.
// O viewer é validado pela autoridade de conta; a existência da projeção pública
// representa a exposição do perfil e não carrega assurance etário como gate.
// -----------------------------------------------------------------------------

import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { warn } from 'firebase-functions/logger';

import {
  assertInteractionAccess,
  assertPlatformAccountAccessData,
} from '../account_lifecycle/interaction-access.policy';
import { evaluateCanonicalOwnerLifecycle } from '../account_lifecycle/public-owner-exposure.policy';
import { isDiscoveryOwnerPurposeAllowed } from './discovery-owner-exposure.policy';
import { evaluateProfileCompatibility } from '../scoring/profile/profile-compatibility.server';
import { buildIntimateInterestOrder, optedInIntimateInterests } from './intimate-interest-order';
import { FUNCTIONS_REGION } from '../config/functions-region';
import { db } from '../firebaseApp';
import {
  buildPublicLocationProjection,
  PUBLIC_LOCATION_GEOHASH_LENGTH,
  publicProfileHasPrivateEmailFields,
  resolvePublicProfileAge,
} from './public-profile-discovery-projection';
import { hasLegacyPrivateDiscoveryFields } from './legacy-public-profile-preservation.policy';
import {
  REQUIRE_CALLABLE_APP_CHECK,
  assertCallableAppCheck,
} from '../shared/security/callable-app-check';
import {
  consumeBackendRateLimitQuota,
} from '../shared/security/backend-rate-limit.service';

type DiscoveryMode = 'all' | 'compatible';

interface DiscoveryCursor {
  updatedAtMs?: unknown;
  uid?: unknown;
}

interface DiscoveryFiltersInput {
  gender?: unknown;
  orientation?: unknown;
  municipio?: unknown;
  estado?: unknown;
  nicknamePrefix?: unknown;
}

interface DiscoveryNearbyInput {
  latitude?: unknown;
  longitude?: unknown;
  maxDistanceKm?: unknown;
  bounds?: unknown;
}

interface DiscoveryPageRequest {
  mode?: unknown;
  pageSize?: unknown;
  cursor?: DiscoveryCursor | null;
  uids?: unknown;
  filters?: DiscoveryFiltersInput | null;
  nearby?: DiscoveryNearbyInput | null;
  suggestByIntimateInterests?: unknown;
}

interface DiscoveryPageCursor {
  updatedAtMs: number;
  uid: string;
}

interface DiscoveryFilters {
  gender: string | null;
  orientation: string | null;
  municipio: string | null;
  estado: string | null;
  nicknamePrefix: string | null;
}

interface DiscoveryNearbyBound {
  start: string;
  end: string;
}

interface DiscoveryNearby {
  latitude: number;
  longitude: number;
  maxDistanceKm: number;
  bounds: DiscoveryNearbyBound[];
}

interface DiscoveryPageResponse {
  items: Record<string, unknown>[];
  nextCursor: DiscoveryPageCursor | null;
  reachedEnd: boolean;
  fetchedAt: number;
  scanned: number;
  suggestedOrder?: string[];
}

const MIN_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 120;
const MAX_SCAN_MULTIPLIER = 4;
const MAX_SCAN_ABSOLUTE = 480;
const MAX_UIDS_PER_REQUEST = 50;
const MAX_NEARBY_BOUNDS = 12;

const DISCOVERY_READ_RATE_LIMIT = Object.freeze({
  burstWindowMs: 60_000,
  burstMax: 20,
  sustainedWindowMs: 10 * 60_000,
  sustainedMax: 100,
});

export function discoveryReadRateLimitCost(input: {
  pageSize?: number;
  uidCount?: number;
}): number {
  const uidCount = Number(input.uidCount ?? 0);
  if (Number.isFinite(uidCount) && uidCount > 0) {
    return Math.max(1, Math.ceil(uidCount / 25));
  }

  const pageSize = Number(input.pageSize ?? 24);
  return Math.max(
    1,
    Math.ceil((Number.isFinite(pageSize) && pageSize > 0 ? pageSize : 24) / 24)
  );
}

function cleanUid(value: unknown): string {
  const uid = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(uid) ? uid : '';
}

function positiveEpoch(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
}

function timestampToMillis(value: unknown): number | null {
  // Firestore Timestamp.valueOf() is a sortable string, not Unix milliseconds.
  // Read the explicit unit before any numeric coercion, including for page cursors.
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return positiveEpoch((value as { toMillis: () => number }).toMillis());
  }

  return positiveEpoch(value);
}

function normalizePageSize(value: unknown): number {
  const parsed = Number(value);
  const pageSize = Number.isFinite(parsed) ? Math.trunc(parsed) : 24;
  return Math.min(MAX_PAGE_SIZE, Math.max(MIN_PAGE_SIZE, pageSize));
}

function normalizeMode(value: unknown): DiscoveryMode {
  return value === 'compatible' ? 'compatible' : 'all';
}

function normalizeCursor(value: unknown): DiscoveryPageCursor | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const uid = cleanUid(raw['uid']);
  const updatedAtMs = positiveEpoch(raw['updatedAtMs']);

  return uid && updatedAtMs ? { uid, updatedAtMs } : null;
}

function normalizeUidList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return Array.from(
    new Set(
      value
        .map((item) => cleanUid(item))
        .filter(Boolean)
    )
  ).slice(0, MAX_UIDS_PER_REQUEST);
}


function normalizeNearby(value: unknown): DiscoveryNearby | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const raw = value as Record<string, unknown>;
  const latitude = Number(raw['latitude']);
  const longitude = Number(raw['longitude']);
  const maxDistanceKm = Number(raw['maxDistanceKm']);
  const rawBounds = Array.isArray(raw['bounds']) ? raw['bounds'] : [];

  if (
    !Number.isFinite(latitude)
    || latitude < -90
    || latitude > 90
    || !Number.isFinite(longitude)
    || longitude < -180
    || longitude > 180
    || !Number.isFinite(maxDistanceKm)
    || maxDistanceKm < 1
    || maxDistanceKm > 500
  ) {
    throw new HttpsError(
      'invalid-argument',
      'Parâmetros de proximidade inválidos.'
    );
  }

  const bounds = rawBounds
    .slice(0, MAX_NEARBY_BOUNDS)
    .map((item): DiscoveryNearbyBound | null => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return null;
      }

      const bound = item as Record<string, unknown>;
      const start = String(bound['start'] ?? '').trim();
      const end = String(bound['end'] ?? '').trim();

      if (!start || !end || start > end) return null;

      // A consulta por raio pode gerar intervalos mais precisos que o índice
      // público. Inclui a célula inteira no índice e refina por distância abaixo.
      return {
        start: start.slice(0, PUBLIC_LOCATION_GEOHASH_LENGTH),
        end: end.length > PUBLIC_LOCATION_GEOHASH_LENGTH
          ? end.slice(0, PUBLIC_LOCATION_GEOHASH_LENGTH) + '~'
          : end,
      };
    })
    .filter((bound): bound is DiscoveryNearbyBound => bound !== null);

  if (!bounds.length) {
    throw new HttpsError(
      'invalid-argument',
      'Intervalos de geohash inválidos.'
    );
  }

  return {
    latitude,
    longitude,
    maxDistanceKm,
    bounds,
  };
}

function distanceKmBetween(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number
): number {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadiusKm = 6371.0088;
  const deltaLatitude = toRadians(latitudeB - latitudeA);
  const deltaLongitude = toRadians(longitudeB - longitudeA);
  const latA = toRadians(latitudeA);
  const latB = toRadians(latitudeB);
  const haversine =
    Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(latA)
      * Math.cos(latB)
      * Math.sin(deltaLongitude / 2) ** 2;

  return 2 * earthRadiusKm * Math.asin(Math.sqrt(haversine));
}

function cleanText(value: unknown): string | null {
  return typeof value === 'string' && value.trim()
    ? value.trim()
    : null;
}

function normalizedComparableText(value: unknown): string | null {
  const text = cleanText(value);
  return text ? text.toLocaleLowerCase('pt-BR') : null;
}

function normalizeFilters(value: unknown): DiscoveryFilters {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};

  return {
    gender: normalizedComparableText(raw['gender']),
    orientation: normalizedComparableText(raw['orientation']),
    municipio: normalizedComparableText(raw['municipio']),
    estado: normalizedComparableText(raw['estado']),
    nicknamePrefix: normalizedComparableText(raw['nicknamePrefix']),
  };
}

function finiteNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function cleanStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;

  const result = Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );

  return result.length ? result : null;
}

function matchesDiscoveryFilters(
  card: Record<string, unknown>,
  filters: DiscoveryFilters
): boolean {
  return (
    (!filters.gender
      || normalizedComparableText(card['gender']) === filters.gender)
    && (!filters.orientation
      || normalizedComparableText(card['orientation']) === filters.orientation)
    && (!filters.municipio
      || normalizedComparableText(card['municipio']) === filters.municipio)
    && (!filters.estado
      || normalizedComparableText(card['estado']) === filters.estado)
    && (!filters.nicknamePrefix
      || String(card['nicknameNormalized'] ?? '')
        .toLocaleLowerCase('pt-BR')
        .startsWith(filters.nicknamePrefix)
      || normalizedComparableText(card['nickname'])?.startsWith(filters.nicknamePrefix) === true)
  );
}

export function serializePublicProfileForDiscovery(
  uid: string,
  data: Record<string, unknown>,
  _nowMs: number
): Record<string, unknown> | null {
  const nickname = cleanText(data['nickname']);

  // Admin SDK bypasses Rules. Reject the entire contaminated document.
  if (!uid || !nickname || hasLegacyPrivateDiscoveryFields(data) || publicProfileHasPrivateEmailFields(data)) {
    return null;
  }
  // Perfis antigos também passam pela limitação de precisão na saída.
  const location = buildPublicLocationProjection(data);
  const engagement = data['engagementScore'];

  return {
    uid,
    profileId: cleanText(data['profileId']),
    nickname,
    nicknameNormalized:
      cleanText(data['nicknameNormalized']) ?? nickname.toLowerCase(),
    publicDescription: cleanText(data['publicDescription']),
    photoURL: cleanText(data['photoURL'] ?? data['avatarUrl']),
    gender: cleanText(data['gender']),
    identityCode: cleanText(data['identityCode']),
    identityCatalogVersion: finiteNumber(data['identityCatalogVersion']),
    identityLabel: cleanText(data['identityLabel']),
    identityShortLabel: cleanText(data['identityShortLabel']),
    identityDiscoveryGroup: cleanText(data['identityDiscoveryGroup']),
    orientation: cleanText(data['orientation']),
    age: resolvePublicProfileAge(data['age'] ?? data['idade']),
    normalizedGender: cleanText(data['normalizedGender']),
    normalizedOrientation: cleanText(data['normalizedOrientation']),
    compatibilityReady:
      typeof data['compatibilityReady'] === 'boolean'
        ? data['compatibilityReady']
        : null,
    partner1Orientation: cleanText(data['partner1Orientation']),
    partner2Orientation: cleanText(data['partner2Orientation']),
    // Interesses privados são consumidos exclusivamente no backend.
    publicRelationshipIntents:
      cleanStringArray(data['publicRelationshipIntents']),
    publicSeekingGenders:
      cleanStringArray(data['publicSeekingGenders']),
    publicSexualPractices:
      cleanStringArray(data['publicSexualPractices']),
    publicBodyTraits: cleanStringArray(data['publicBodyTraits']),
    preferenceBadgesVisible:
      typeof data['preferenceBadgesVisible'] === 'boolean'
        ? data['preferenceBadgesVisible']
        : null,
    publicPreferencesUpdatedAt:
      timestampToMillis(data['publicPreferencesUpdatedAt']),
    municipio: cleanText(data['municipio']),
    estado: cleanText(data['estado']),
    role: cleanText(data['role']) ?? 'free',
    ...location,
    hideFromDiscovery: data['hideFromDiscovery'] === true,
    hideFromOnline: data['hideFromOnline'] === true,
    isOnline: data['isOnline'] === true,
    lastSeen: timestampToMillis(data['lastSeen']),
    lastOnlineAt: timestampToMillis(data['lastOnlineAt']),
    lastOfflineAt: timestampToMillis(data['lastOfflineAt']),
    createdAt: timestampToMillis(data['createdAt']),
    updatedAt: timestampToMillis(data['updatedAt']),
    mediaCount:
      finiteNumber(data['mediaCount'] ?? data['publicMediaCount']),
    photosCount:
      finiteNumber(data['photosCount'] ?? data['publicPhotosCount']),
    // Capa derivada somente das fotos públicas aprovadas pelo backend.
    // Não expor conteúdo de imagens nem storage paths nesta projeção.
    coverPhotoId: cleanText(data['coverPhotoId']),
    videosCount:
      finiteNumber(data['videosCount'] ?? data['publicVideosCount']),
    viewsCount:
      finiteNumber(data['viewsCount'] ?? data['profileViewsCount']),
    profileUniqueViewersCount:
      finiteNumber(
        data['profileUniqueViewersCount'] ?? data['uniqueViewersCount']
      ),
    uniqueViewersCount:
      finiteNumber(
        data['profileUniqueViewersCount'] ?? data['uniqueViewersCount']
      ),
    mediaUniqueViewersCount:
      finiteNumber(data['mediaUniqueViewersCount']),
    likesCount:
      finiteNumber(data['likesCount'] ?? data['publicLikesCount']),
    reactionsCount:
      finiteNumber(data['reactionsCount'])
      ?? finiteNumber(data['likesCount'] ?? data['publicLikesCount']),
    viewScore: finiteNumber(data['viewScore']),
    // Pontos do perfil (0 a 100). Preservar ausência sem converter null em zero.
    engagementScore:
      typeof engagement === 'number' && engagement >= 0 && engagement <= 100
        ? engagement : null,
    mediaMetricsUpdatedAt:
      timestampToMillis(data['mediaMetricsUpdatedAt']),
  };
}

/**
 * Public profile projection is not a lifecycle authority. All response paths
 * must be filtered through users/{uid}; stale indexed cards cannot be leaked.
 */
export function filterDiscoveryCardsByOwnerLifecycle(
  cards: readonly Record<string, unknown>[],
  owners: ReadonlyMap<string, Record<string, unknown> | null>
): Record<string, unknown>[] {
  return cards.filter((card) => {
    const uid = cleanUid(card['uid']);
    const owner = uid ? owners.get(uid) : null;
    return evaluateCanonicalOwnerLifecycle(owner).allowed
      && isDiscoveryOwnerPurposeAllowed(owner);
  });
}

/** Bloqueio bilateral é filtro de exposição, inclusive em consultas diretas por UID. */
export function filterDiscoveryCardsByViewerBlocks(
  cards: readonly Record<string, unknown>[],
  blockedUids: ReadonlySet<string>
): Record<string, unknown>[] {
  return cards.filter((card) => !blockedUids.has(cleanUid(card['uid'])));
}

async function readDiscoveryExposureBatch(
  page: DiscoveryPageResponse,
  viewerUid: string
): Promise<{
  page: DiscoveryPageResponse;
  owners: ReadonlyMap<string, Record<string, unknown> | null>;
}> {
  const uids = Array.from(new Set(page.items
    .map((card) => cleanUid(card['uid']))
    .filter(Boolean)));
  if (!uids.length) {
    return { page: { ...page, items: [] }, owners: new Map() };
  }

  // Bounded candidate scan: never issue an unbounded getAll.
  const owners = new Map<string, Record<string, unknown> | null>();
  for (let offset = 0; offset < uids.length; offset += 120) {
    const chunk = uids.slice(offset, offset + 120);
    const snapshots = await db.getAll(...chunk.map((uid) => db.doc(`users/${uid}`)));
    snapshots.forEach((snapshot, index) => {
      owners.set(chunk[index],
        snapshot.exists ? snapshot.data() as Record<string, unknown> : null);
    });
  }
  const eligible = filterDiscoveryCardsByOwnerLifecycle(page.items, owners);
  const blockedUids = new Set<string>();
  const otherUids = eligible
    .map((card) => cleanUid(card['uid']))
    .filter((uid) => uid && uid !== viewerUid);

  // Somente candidatos elegíveis são verificados. Duas leituras pontuais por
  // alvo, em batches limitados; nunca consulta coleções de bloqueios em lista.
  for (let offset = 0; offset < otherUids.length; offset += 50) {
    const chunk = otherUids.slice(offset, offset + 50);
    const refs = chunk.flatMap((uid) => [
      db.doc(`users/${viewerUid}/blocks/${uid}`),
      db.doc(`users/${uid}/blocks/${viewerUid}`),
    ]);
    const snapshots = await db.getAll(...refs);
    chunk.forEach((uid, index) => {
      if (
        snapshots[index * 2]?.data()?.['isBlocked'] === true ||
        snapshots[index * 2 + 1]?.data()?.['isBlocked'] === true
      ) {
        blockedUids.add(uid);
      }
    });
  }

  const visible = filterDiscoveryCardsByViewerBlocks(eligible, blockedUids);
  return { page: { ...page, items: visible }, owners };
}

async function readDiscoveryViewer(
  viewerUid: string
): Promise<Record<string, unknown> | null> {
  const snapshot = await db.doc(`users/${viewerUid}`).get();
  return snapshot.exists ? snapshot.data() ?? null : null;
}

/** One fresh viewer read for the selected page, not one per scanned batch. */
export async function finalizeDiscoveryViewerCompatibility(
  cards: readonly Record<string, unknown>[],
  viewerUid: string,
  owners: ReadonlyMap<string, Record<string, unknown> | null>,
  loadViewer: (uid: string) => Promise<Record<string, unknown> | null> = readDiscoveryViewer
): Promise<Record<string, unknown>[]> {
  if (!cards.length) return [];
  // The initial callable gate still runs before quota and candidate reads.
  // Revalidate the same canonical lifecycle/terms policy at finalization.
  const viewer = await loadViewer(viewerUid);
  assertPlatformAccountAccessData(viewer);
  if (!viewer) return [];
  return attachViewerCompatibilityToPublicCards(cards, viewerUid, viewer, owners);
}

async function enforceDiscoveryOwnerLifecycle(
  page: DiscoveryPageResponse,
  viewerUid: string
): Promise<DiscoveryPageResponse> {
  const exposed = await readDiscoveryExposureBatch(page, viewerUid);
  return {
    ...exposed.page,
    items: await finalizeDiscoveryViewerCompatibility(
      exposed.page.items, viewerUid, exposed.owners
    ),
  };
}

/**
 * A decisão usa dados privados apenas em memória. O retorno herda unicamente
 * o card sanitizado e os três sinais agregados; não projeta campos de users/.
 */
export function attachViewerCompatibilityToPublicCards(
  cards: readonly Record<string, unknown>[],
  viewerUid: string,
  viewer: Record<string, unknown>,
  owners: ReadonlyMap<string, Record<string, unknown> | null>
): Record<string, unknown>[] {
  return cards.map((card) => {
    const targetUid = cleanUid(card['uid']);
    const owner = owners.get(targetUid) ?? null;
    const match = evaluateProfileCompatibility(
      { ...viewer, uid: viewerUid },
      owner ? { ...owner, uid: targetUid } : null
    );
    const insufficient = match.reason === 'viewer_data_missing'
      || match.reason === 'candidate_data_missing';
    return {
      ...card,
      viewerCompatibilityAllowed: match.compatible,
      viewerCompatibilityScore: match.score,
      // Não indicar qual preferência privada causou incompatibilidade.
      viewerCompatibilityReason: insufficient
        ? 'insufficient_data'
        : match.compatible ? 'compatible' : 'incompatible',
    };
  });
}

// Explicit UID hydration keeps its compatibility signal. Discovery requires
// a positive decision before any page limit, ranking or commercial ordering.
export function filterDiscoveryRecommendations(
  cards: readonly Record<string, unknown>[],
  viewerUid: string
): Record<string, unknown>[] {
  return cards.filter(card =>
    card['uid'] !== viewerUid && card['viewerCompatibilityAllowed'] === true
  );
}

/** Preserve the cursor of the last delivered result, not the scan-ahead. */
export function selectVisibleDiscoveryBatch(
  candidates: readonly {
    card: Record<string, unknown>;
    position: { uid: string; updatedAtMs: number };
  }[],
  visibleByUid: ReadonlyMap<unknown, Record<string, unknown>>,
  capacity: number
): {
  items: Record<string, unknown>[];
  filledAt: { uid: string; updatedAtMs: number } | null;
} {
  const items: Record<string, unknown>[] = [];
  for (const entry of candidates) {
    const visibleCard = visibleByUid.get(entry.card['uid']);
    if (!visibleCard) continue;
    items.push(visibleCard);
    if (items.length >= capacity) {
      return { items, filledAt: entry.position };
    }
  }
  return { items, filledAt: null };
}

async function getIntimateInterestOrder(
  viewerUid: string,
  candidates: readonly string[]
): Promise<string[] | undefined> {
  if (candidates.length < 2) return undefined;

  const viewer = await db.doc(`users/${viewerUid}/preferences/profile`).get();
  const viewerInterests = optedInIntimateInterests(viewer.data());
  if (!viewerInterests.size) return undefined;

  // A leitura se limita aos candidatos já liberados desta página (até 120).
  const snapshots = await db.getAll(
    ...candidates.map((uid) => db.doc(`users/${uid}/preferences/profile`))
  );
  const profiles = new Map(candidates.map((uid, index) => [uid, snapshots[index].data()]));
  return buildIntimateInterestOrder(viewerInterests, candidates, profiles);
}

async function getNearbyProfiles(
  nearby: DiscoveryNearby,
  pageSize: number,
  filters: DiscoveryFilters,
  nowMs: number
): Promise<DiscoveryPageResponse> {
  const maxScanned = Math.min(
    MAX_SCAN_ABSOLUTE,
    Math.max(pageSize, pageSize * MAX_SCAN_MULTIPLIER)
  );
  const perBoundLimit = Math.max(
    1,
    Math.min(60, Math.ceil(maxScanned / nearby.bounds.length))
  );
  const snapshots = await Promise.all(
    nearby.bounds.map((bound) =>
      db
        .collection('public_profiles')
        .where('geohash', '>=', bound.start)
        .where('geohash', '<=', bound.end)
        .orderBy('geohash', 'asc')
        .limit(perBoundLimit)
        .get()
    )
  );
  const byUid = new Map<string, Record<string, unknown>>();
  let scanned = 0;

  for (const snapshot of snapshots) {
    for (const document of snapshot.docs) {
      scanned += 1;
      if (scanned > maxScanned || byUid.has(document.id)) {
        continue;
      }

      const card = serializePublicProfileForDiscovery(
        document.id,
        document.data() as Record<string, unknown>,
        nowMs
      );

      if (!card || !matchesDiscoveryFilters(card, filters)) {
        continue;
      }

      const latitude = card['latitude'];
      const longitude = card['longitude'];
      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        continue;
      }

      const distanceKm = distanceKmBetween(
        nearby.latitude,
        nearby.longitude,
        latitude,
        longitude
      );

      if (distanceKm <= nearby.maxDistanceKm) {
        byUid.set(document.id, {
          ...card,
          distanciaKm: distanceKm,
          distanceKm,
        });
      }
    }
  }

  const items = [...byUid.values()]
    .sort((left, right) =>
      Number(left['distanciaKm'] ?? Number.POSITIVE_INFINITY)
      - Number(right['distanciaKm'] ?? Number.POSITIVE_INFINITY)
    )
    .slice(0, maxScanned);

  return {
    items,
    nextCursor: null,
    reachedEnd: true,
    fetchedAt: nowMs,
    scanned: Math.min(scanned, maxScanned),
  };
}

async function getProfilesByUids(
  uids: readonly string[],
  nowMs: number
): Promise<DiscoveryPageResponse> {
  if (!uids.length) {
    return {
      items: [],
      nextCursor: null,
      reachedEnd: true,
      fetchedAt: nowMs,
      scanned: 0,
    };
  }

  const refs = uids.map((uid) => db.collection('public_profiles').doc(uid));
  const snapshots = await db.getAll(...refs);
  const byUid = new Map<string, Record<string, unknown>>();

  for (const snapshot of snapshots) {
    if (!snapshot.exists) continue;

    const card = serializePublicProfileForDiscovery(
      snapshot.id,
      snapshot.data() as Record<string, unknown>,
      nowMs
    );

    if (card) byUid.set(snapshot.id, card);
  }

  return {
    items: uids
      .map((uid) => byUid.get(uid) ?? null)
      .filter((item): item is Record<string, unknown> => item !== null),
    nextCursor: null,
    reachedEnd: true,
    fetchedAt: nowMs,
    scanned: snapshots.length,
  };
}

export const getPublicProfilesPage = onCall<DiscoveryPageRequest>(
  {
    region: FUNCTIONS_REGION,
    invoker: 'public',
    enforceAppCheck: REQUIRE_CALLABLE_APP_CHECK,
  },
  async (request): Promise<DiscoveryPageResponse> => {
    assertCallableAppCheck(request.app);

    const viewerUid = cleanUid(request.auth?.uid);

    if (!viewerUid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    await assertInteractionAccess(viewerUid);

    const nowMs = Date.now();
    const requestedUids = normalizeUidList(request.data?.uids);

    // A discovery mode only narrows UID reads. It never proves a social link.
    const uidRecommendation = request.data?.mode !== undefined && request.data?.uids !== undefined;
    if (requestedUids.length || uidRecommendation) {
      await consumeBackendRateLimitQuota({
        action: 'discovery-public-profile-read',
        subject: viewerUid,
        cost: discoveryReadRateLimitCost({ uidCount: requestedUids.length }),
        config: DISCOVERY_READ_RATE_LIMIT,
        message: 'Muitas consultas de perfis foram feitas em pouco tempo.',
        now: nowMs,
      });

      const page = await enforceDiscoveryOwnerLifecycle(
        await getProfilesByUids(requestedUids, nowMs),
        viewerUid
      );
      if (!uidRecommendation) return page;
      return {
        ...page,
        items: filterDiscoveryRecommendations(page.items, viewerUid)
          .filter(card => card['hideFromDiscovery'] !== true && card['hideFromOnline'] !== true),
      };
    }

    const pageSize = normalizePageSize(request.data?.pageSize);
    const nearby = normalizeNearby(request.data?.nearby);

    await consumeBackendRateLimitQuota({
      action: 'discovery-public-profile-read',
      subject: viewerUid,
      cost: discoveryReadRateLimitCost({ pageSize }),
      config: DISCOVERY_READ_RATE_LIMIT,
      message: 'Muitas consultas de perfis foram feitas em pouco tempo.',
      now: nowMs,
    });
    const mode = normalizeMode(request.data?.mode);
    const filters = normalizeFilters(request.data?.filters);

    if (nearby) {
      const nearbyPage = await enforceDiscoveryOwnerLifecycle(
        await getNearbyProfiles(nearby, pageSize, filters, nowMs),
        viewerUid
      );
      return { ...nearbyPage, items: filterDiscoveryRecommendations(nearbyPage.items, viewerUid).slice(0, pageSize) };
    }

    const initialCursor = normalizeCursor(request.data?.cursor);
    const maxScanned = Math.min(
      MAX_SCAN_ABSOLUTE,
      Math.max(pageSize, pageSize * MAX_SCAN_MULTIPLIER)
    );
    const batchSize = Math.min(120, Math.max(24, pageSize * 2));

    if (filters.nicknamePrefix) {
      const prefix = filters.nicknamePrefix.split(/\s+/, 1)[0];
      const searchSnapshot = await db
        .collection('public_profiles')
        .where('nicknameNormalized', '>=', prefix)
        .where('nicknameNormalized', '<=', prefix + '\uf8ff')
        .orderBy('nicknameNormalized', 'asc')
        .orderBy(FieldPath.documentId(), 'asc')
        .limit(maxScanned)
        .get();
      const searchItems: Record<string, unknown>[] = [];

      for (const document of searchSnapshot.docs) {
        const card = serializePublicProfileForDiscovery(
          document.id,
          document.data() as Record<string, unknown>,
          nowMs
        );

        if (card && matchesDiscoveryFilters(card, filters)) {
          searchItems.push(card);
        }

      }

      const visiblePage = await enforceDiscoveryOwnerLifecycle({
        items: searchItems,
        nextCursor: null,
        reachedEnd: true,
        fetchedAt: nowMs,
        scanned: searchSnapshot.size,
      }, viewerUid);
      return { ...visiblePage, items: filterDiscoveryRecommendations(visiblePage.items, viewerUid).slice(0, pageSize) };
    }

    let cursor = initialCursor;
    let scanned = 0;
    let reachedEnd = false;
    const items: Record<string, unknown>[] = [];
    const considerIntimateInterests = mode === 'all'
      && request.data?.suggestByIntimateInterests === true
      && Object.values(filters).every((value) => value === null);
    let scanViewer: Record<string, unknown> | null = null;
    let revalidateSelection = false;
    const selectedOwners = new Map<string, Record<string, unknown> | null>();

    while (
      items.length < pageSize
      && scanned < maxScanned
      && !reachedEnd
    ) {
      let profilesQuery: FirebaseFirestore.Query = db
        .collection('public_profiles');

      if (mode === 'compatible') {
        profilesQuery = profilesQuery
          .where('compatibilityReady', '==', true);
      }

      profilesQuery = profilesQuery
        .orderBy('updatedAt', 'desc')
        .orderBy(FieldPath.documentId(), 'desc');

      if (cursor) {
        profilesQuery = profilesQuery.startAfter(
          Timestamp.fromMillis(cursor.updatedAtMs),
          cursor.uid
        );
      }

      const remainingScan = maxScanned - scanned;
      const currentBatchSize = Math.min(batchSize, remainingScan);
      const snapshot = await profilesQuery
        .limit(currentBatchSize)
        .get();

      if (snapshot.empty) {
        reachedEnd = true;
        break;
      }

      const candidates: Array<{
        card: Record<string, unknown>;
        position: DiscoveryPageCursor;
      }> = [];
      let batchCursor = cursor;
      for (const document of snapshot.docs) {
        scanned += 1;
        const updatedAtMs = timestampToMillis(document.data()['updatedAt']);
        if (updatedAtMs === null) {
          // Cannot safely construct a client cursor for an invalid record.
          reachedEnd = true;
          break;
        }
        const position = { uid: document.id, updatedAtMs };
        batchCursor = position;
        const card = serializePublicProfileForDiscovery(
          document.id, document.data() as Record<string, unknown>, nowMs
        );
        if (card && matchesDiscoveryFilters(card, filters)) {
          candidates.push({ card, position });
        }
        if (scanned >= maxScanned) break;
      }

      const visibleBatch = await readDiscoveryExposureBatch({
        items: candidates.map((entry) => entry.card),
        nextCursor: null, reachedEnd: true,
        fetchedAt: nowMs, scanned,
      }, viewerUid);
      // Read the viewer after exposure checks. A single batch already has
      // the final snapshot. Revalidate once if the scan goes on to read more.
      if (scanViewer) {
        revalidateSelection = true;
      } else if (visibleBatch.page.items.length) {
        scanViewer = await readDiscoveryViewer(viewerUid);
        assertPlatformAccountAccessData(scanViewer);
      }
      const eligible = scanViewer ? filterDiscoveryRecommendations(
        attachViewerCompatibilityToPublicCards(
          visibleBatch.page.items, viewerUid, scanViewer, visibleBatch.owners
        ), viewerUid
      ) : [];
      const visibleByUid = new Map(eligible.map((item) => [item['uid'], item]));
      const selected = selectVisibleDiscoveryBatch(
        candidates, visibleByUid, pageSize - items.length
      );
      items.push(...selected.items);
      for (const item of selected.items) {
        const uid = cleanUid(item['uid']);
        if (uid) selectedOwners.set(uid, visibleBatch.owners.get(uid) ?? null);
      }
      const pageFull = selected.filledAt !== null;
      cursor = selected.filledAt ?? batchCursor;
      if (!pageFull && snapshot.size < currentBatchSize) {
        reachedEnd = true;
      }
    }

    const finalizedItems = revalidateSelection
      ? filterDiscoveryRecommendations(
        await finalizeDiscoveryViewerCompatibility(items, viewerUid, selectedOwners),
        viewerUid
      )
      : items;
    const suggestionCandidates = considerIntimateInterests
      ? finalizedItems.map((item) => cleanUid(item['uid']))
      : [];
    const suggestedOrder = await getIntimateInterestOrder(viewerUid, suggestionCandidates)
      .catch(() => {
        warn('[discovery] Falha ao consultar afinidade opcional.');
        return undefined;
      });

    return {
      items: finalizedItems,
      ...(suggestedOrder ? { suggestedOrder } : {}),
      nextCursor: reachedEnd ? null : cursor,
      reachedEnd,
      fetchedAt: nowMs,
      scanned,
    };
  }
);
