// scripts/quality/check-community-authority-boundary.mjs
// -----------------------------------------------------------------------------
// COMMUNITY AUTHORITY BOUNDARY CHECK
// -----------------------------------------------------------------------------
// Campos de projeção/cache/UI de Comunidades nunca podem ser aceitos como
// autoridade a partir do payload de uma callable. Identidade do ator deve vir de
// request.auth; membership/role/capabilities devem ser relidos do backend; counts
// e scores são projeções materializadas/calculadas pelo backend.
//
// A fronteira Comunidades × Salas também é validada antes deste checker. Assim o
// mesmo Quality Gate impede tanto pseudoautoridade em Comunidades quanto regressão
// do domínio legado de Salas.
//
// O checker também protege a fronteira de custo das notificações de Comunidades:
// - community_notification_summaries possui um único owner de leitura no cliente;
// - o owner mantém um único listener O(1) no documento global por usuário;
// - detalhe por Comunidade é bounded/paginado e nunca usa collectionData global;
// - Explore/Locais não resolvem os serviços privados usados por Minhas comunidades;
// - community_feed_realtime possui owner único de leitura;
// - CommunityFeedTimelineFacade só abre esse listener através do coordenador de primeiro plano;
// - qualquer Comunidade fora do lease ativo permanece no modo agregado.
// -----------------------------------------------------------------------------

import './check-room-deprecation-boundary.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..', '..');
const communityBackendRoot = path.join(root, 'functions', 'src', 'community');
const angularAppRoot = path.join(root, 'src', 'app');

const COMMUNITY_NOTIFICATION_SUMMARY_COLLECTION =
  'community_notification_summaries';
const COMMUNITY_NOTIFICATION_SUMMARY_OWNER = path.normalize(
  'src/app/core/services/notifications/community-notification-unread-summary.service.ts'
);
const COMMUNITY_DISCOVERY_COMPONENT = path.normalize(
  'src/app/community/discovery/community-discovery-page.component.ts'
);
const COMMUNITY_DISCOVERY_MINE_FACADE = path.normalize(
  'src/app/community/discovery/community-discovery-mine.facade.ts'
);
const COMMUNITY_DISCOVERY_SPONSORED_FACADE = path.normalize(
  'src/app/community/discovery/community-discovery-sponsored.facade.ts'
);
const COMMUNITY_FEED_REALTIME_COLLECTION = 'community_feed_realtime';
const COMMUNITY_MEMBER_MANAGEMENT_INDEX_COLLECTION =
  'community_member_management_index';
const COMMUNITY_MEMBER_SEARCH_INDEX_COLLECTION =
  'community_member_search_index';
const COMMUNITY_FEED_REALTIME_OWNER = path.normalize(
  'src/app/community/data-access/community-feed.repository.ts'
);
const COMMUNITY_FEED_REALTIME_COORDINATOR = path.normalize(
  'src/app/community/data-access/community-realtime-attention-coordinator.service.ts'
);
const COMMUNITY_FEED_REALTIME_CONSUMER = path.normalize(
  'src/app/community/feed/community-feed-timeline.facade.ts'
);
const COMMUNITY_FEED_COMPONENT = path.normalize(
  'src/app/community/feed/community-feed.component.ts'
);
const COMMUNITY_FEED_COMMENT_REALTIME_CONSUMER = path.normalize(
  'src/app/community/feed-comments/community-feed-comments.component.ts'
);

const OFFICIAL_CREATE_HANDLER = path.normalize(
  'functions/src/community/create-official-community.handler.ts'
);
const OFFICIAL_CREATE_MODEL = path.normalize(
  'functions/src/community/create-official-community.model.ts'
);
const OFFICIAL_AUTHORITY_CONTEXT = path.normalize(
  'functions/src/community/community-official-authority-context.service.ts'
);
const OFFICIAL_CREATION_ENTITLEMENT_SERVICE = path.normalize(
  'functions/src/community/community-official-creation-entitlement.service.ts'
);
const BUSINESS_OFFICIAL_ENTITLEMENT_POLICY = path.normalize(
  'functions/src/business-official/business-official-entitlement.policy.ts'
);
const BUSINESS_OFFICIAL_MANAGE_HANDLER = path.normalize(
  'functions/src/business-official/manage-business-official-entitlement.handler.ts'
);
const OFFICIAL_SPACE_AUTHORITY_POLICY = path.normalize(
  'functions/src/community/community-official-space.policy.ts'
);
const OFFICIAL_ASSOCIATION_MODEL = path.normalize(
  'functions/src/community/community-official-association.model.ts'
);
const VENUE_CREATE_HANDLER = path.normalize(
  'functions/src/community/create-venue-community.handler.ts'
);
const COMMUNITY_SETTINGS_HANDLER = path.normalize(
  'functions/src/community/update-community-settings.handler.ts'
);
const COMMUNITY_CLAIM_HANDLER = path.normalize(
  'functions/src/community/community-official-claim.handler.ts'
);
const COMMUNITY_CAPACITY_SERVICE = path.normalize(
  'functions/src/community/community-capacity.service.ts'
);
const PERSONAL_CREATE_HANDLER = path.normalize(
  'functions/src/community/create-community.handler.ts'
);
const EVENT_AUTHORITY_SERVICE = path.normalize(
  'functions/src/authority/event-authority-record.service.ts'
);
const EVENT_AUTHORITY_HANDLER = path.normalize(
  'functions/src/authority/event-authority.handler.ts'
);
const OFFICIAL_MEDIA_CONTEXT_SYNC = path.normalize(
  'functions/src/media/application/sync-official-media-context.trigger.ts'
);
const FUNCTIONS_ROOT_INDEX = path.normalize('functions/src/index.ts');
const COMMUNITY_RANKING_ROLLOUT_POLICY = path.normalize(
  'functions/src/community/community-ranking-rollout.policy.ts'
);
const COMMUNITY_RANKING_READINESS_POLICY = path.normalize(
  'functions/src/community/community-ranking-readiness.policy.ts'
);
const COMMUNITY_RANKING_MODE_SERVICE = path.normalize(
  'functions/src/community/community-discovery-ranking-mode.service.ts'
);
const COMMUNITY_RANKING_V3_ACCEPTANCE_POLICY = path.normalize(
  'functions/src/community/community-ranking-v3-acceptance.policy.ts'
);
const COMMUNITY_RANKING_CONFIGURE_HANDLER = path.normalize(
  'functions/src/community/configure-community-ranking-mode.handler.ts'
);
const COMMUNITY_RANKING_V2_POLICY = path.normalize(
  'functions/src/scoring/community/community-ranking.policy.ts'
);
const COMMUNITY_RANKING_V3_POLICY = path.normalize(
  'functions/src/scoring/community/community-ranking-candidate-v3.policy.ts'
);
const COMMUNITY_BOOST_SELECTION_SERVICE = path.normalize(
  'functions/src/community-boost/community-boost-selection.service.ts'
);
const COMMUNITY_DISCOVERY_HANDLER = path.normalize(
  'functions/src/community/get-community-discovery-page.handler.ts'
);
const COMMUNITY_BOOST_PLACEMENT_HANDLER = path.normalize(
  'functions/src/community-boost/get-community-boost-placement.handler.ts'
);
const COMMUNITY_BOOST_MANAGE_CAMPAIGN = path.normalize(
  'functions/src/community-boost/manage-community-boost-campaign.handler.ts'
);
const COMMUNITY_BOOST_RECORD_EVENT = path.normalize(
  'functions/src/community-boost/record-community-boost-event.handler.ts'
);
const COMMUNITY_BOOST_DISPLAY_POLICY = path.normalize(
  'src/app/community/discovery/community-boost-display.policy.ts'
);
const COMMUNITY_BOOST_DISCOVERY_TEMPLATE = path.normalize(
  'src/app/community/discovery/community-discovery-page.component.html'
);

const FORBIDDEN_CLIENT_AUTHORITY_FIELDS = Object.freeze([
  'actorUid',
  'viewerUid',
  'viewerMode',
  'viewerRole',
  'viewerMembershipStatus',
  'canInteract',
  'canManageMemberships',
  'canInviteCommunityMembers',
  'canManageCommunitySettings',
  'canLeaveMembership',
  'metrics',
  'memberCount',
  'postCount',
  'mediaCount',
  'rankScore',
  'ranking',
  'discoveryScore',
  'qualityScore',
  'activityScore',
  'freshnessScore',
  'safetyScore',
  'scoreVersion',
  'scoreUpdatedAt',
  'activeCommunityIds',
  'officialAssociation',
]);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FORBIDDEN_FIELD_PATTERN = FORBIDDEN_CLIENT_AUTHORITY_FIELDS
  .map(escapeRegExp)
  .join('|');

function walkTypeScriptFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...walkTypeScriptFiles(absolutePath));
      continue;
    }

    if (
      entry.isFile()
      && entry.name.endsWith('.ts')
      && !entry.name.endsWith('.spec.ts')
      && !entry.name.endsWith('.test.ts')
    ) {
      files.push(absolutePath);
    }
  }

  return files;
}

function normalizeRelativePath(absolutePath) {
  return path.normalize(path.relative(root, absolutePath));
}

function lineAndColumn(source, index) {
  const before = source.slice(0, index);
  const lines = before.split('\n');

  return {
    line: lines.length,
    column: (lines.at(-1)?.length ?? 0) + 1,
  };
}

function addViolation(violations, source, absolutePath, index, field) {
  const position = lineAndColumn(source, index);
  violations.push(
    `${normalizeRelativePath(absolutePath)}:${position.line}:${position.column} (${field})`
  );
}

function collectCallableRequestIdentifiers(source) {
  const identifiersWithData = new Set();
  const dataAccessPattern = /\b([A-Za-z_$][\w$]*)\.data\b/gm;

  for (const match of source.matchAll(dataAccessPattern)) {
    if (match[1]) identifiersWithData.add(match[1]);
  }

  return [...identifiersWithData].filter((identifier) => {
    const escaped = escapeRegExp(identifier);
    const callableContextPattern = new RegExp(
      String.raw`\b${escaped}\s*(?:\?\.|\.)\s*(?:auth|app)\b`,
      'm'
    );
    return callableContextPattern.test(source);
  });
}

function collectDataAliases(source, requestIdentifiers) {
  const aliases = new Set();

  for (const requestIdentifier of requestIdentifiers) {
    const escapedRequest = escapeRegExp(requestIdentifier);
    const aliasPattern = new RegExp(
      String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*${escapedRequest}\.data\b`,
      'gm'
    );

    for (const match of source.matchAll(aliasPattern)) {
      if (match[1]) aliases.add(match[1]);
    }
  }

  return aliases;
}

function findForbiddenPropertyAccesses(source, rootExpressionPattern) {
  const findings = [];
  const dotPattern = new RegExp(
    String.raw`\b${rootExpressionPattern}\s*(?:\?\.|\.)\s*(${FORBIDDEN_FIELD_PATTERN})\b`,
    'gm'
  );
  const bracketPattern = new RegExp(
    String.raw`\b${rootExpressionPattern}\s*(?:\?\.)?\s*\[\s*['"](${FORBIDDEN_FIELD_PATTERN})['"]\s*\]`,
    'gm'
  );

  for (const pattern of [dotPattern, bracketPattern]) {
    for (const match of source.matchAll(pattern)) {
      findings.push({
        index: match.index ?? 0,
        field: match[1] ?? 'unknown',
      });
    }
  }

  return findings;
}

function findForbiddenDestructuring(source, initializerPattern) {
  const findings = [];
  const destructuringPattern = new RegExp(
    String.raw`\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*${initializerPattern}\b`,
    'gms'
  );

  for (const match of source.matchAll(destructuringPattern)) {
    const binding = match[1] ?? '';
    const matchIndex = match.index ?? 0;

    for (const field of FORBIDDEN_CLIENT_AUTHORITY_FIELDS) {
      const fieldPattern = new RegExp(
        String.raw`(?:^|,)\s*${escapeRegExp(field)}\s*(?::|,|$)`,
        'm'
      );

      if (fieldPattern.test(binding)) {
        findings.push({ index: matchIndex, field });
      }
    }
  }

  return findings;
}

function readRequiredSource(relativePath, architectureViolations) {
  const absolutePath = path.join(root, relativePath);

  if (!fs.existsSync(absolutePath)) {
    architectureViolations.push(`${relativePath} (arquivo obrigatório ausente)`);
    return '';
  }

  return fs.readFileSync(absolutePath, 'utf8');
}

function countMatches(source, pattern) {
  return [...source.matchAll(pattern)].length;
}

function validateCommunityNotificationClientBoundary(architectureViolations) {
  if (!fs.existsSync(angularAppRoot)) {
    architectureViolations.push(
      `${normalizeRelativePath(angularAppRoot)} (diretório Angular ausente)`
    );
    return;
  }

  for (const absolutePath of walkTypeScriptFiles(angularAppRoot)) {
    const source = fs.readFileSync(absolutePath, 'utf8');
    const relativePath = normalizeRelativePath(absolutePath);
    const collectionIndex = source.indexOf(
      COMMUNITY_NOTIFICATION_SUMMARY_COLLECTION
    );

    if (
      collectionIndex >= 0
      && relativePath !== COMMUNITY_NOTIFICATION_SUMMARY_OWNER
    ) {
      const position = lineAndColumn(source, collectionIndex);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + `(${COMMUNITY_NOTIFICATION_SUMMARY_COLLECTION} fora do owner canônico)`
      );
    }

    const managementIndexCollectionIndex = source.indexOf(
      COMMUNITY_MEMBER_MANAGEMENT_INDEX_COLLECTION
    );

    if (managementIndexCollectionIndex >= 0) {
      const position = lineAndColumn(source, managementIndexCollectionIndex);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + `(${COMMUNITY_MEMBER_MANAGEMENT_INDEX_COLLECTION} é backend-only)`
      );
    }

    const memberSearchIndexCollectionIndex = source.indexOf(
      COMMUNITY_MEMBER_SEARCH_INDEX_COLLECTION
    );

    if (memberSearchIndexCollectionIndex >= 0) {
      const position = lineAndColumn(source, memberSearchIndexCollectionIndex);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + `(${COMMUNITY_MEMBER_SEARCH_INDEX_COLLECTION} é backend-only)`
      );
    }

    const realtimeCollectionIndex = source.indexOf(
      COMMUNITY_FEED_REALTIME_COLLECTION
    );

    if (
      realtimeCollectionIndex >= 0
      && relativePath !== COMMUNITY_FEED_REALTIME_OWNER
    ) {
      const position = lineAndColumn(source, realtimeCollectionIndex);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + `(${COMMUNITY_FEED_REALTIME_COLLECTION} fora do owner canônico)`
      );
    }

    const detailedWatcherIndex = source.indexOf('watchLatestChanges$(');
    if (
      detailedWatcherIndex >= 0
      && relativePath !== COMMUNITY_FEED_REALTIME_OWNER
      && relativePath !== COMMUNITY_FEED_REALTIME_CONSUMER
    ) {
      const position = lineAndColumn(source, detailedWatcherIndex);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + '(watchLatestChanges$ fora do consumidor/coordenador canônico)'
      );
    }
  }

  const ownerSource = readRequiredSource(
    COMMUNITY_NOTIFICATION_SUMMARY_OWNER,
    architectureViolations
  );

  if (ownerSource) {
    const globalDocumentPattern = /doc\(\s*this\.firestore\s*,\s*['"]community_notification_summaries['"]\s*,\s*uid\s*\)/m;
    const collectionDataCount = countMatches(ownerSource, /\bcollectionData\s*\(/gm);
    const docDataCount = countMatches(ownerSource, /\bdocData\s*\(/gm);
    const summaryMapDerivesFromAttentionWindow =
      /currentUserSummaryMap\$[\s\S]{0,220}=\s*this\.currentUserSummaries\$\.pipe\s*\(/m.test(
        ownerSource
      );
    const unreadCountDerivesFromGlobal =
      /currentUserUnreadCount\$[\s\S]{0,320}this\.currentUserGlobalSummary\$/m.test(
        ownerSource
      );

    if (!globalDocumentPattern.test(ownerSource)) {
      architectureViolations.push(
        `${COMMUNITY_NOTIFICATION_SUMMARY_OWNER} `
          + '(listener O(1) não aponta para community_notification_summaries/{uid})'
      );
    }

    if (collectionDataCount !== 0) {
      architectureViolations.push(
        `${COMMUNITY_NOTIFICATION_SUMMARY_OWNER} `
          + `(collectionData da coleção inteira é proibido; encontrado ${collectionDataCount})`
      );
    }

    if (docDataCount < 1) {
      architectureViolations.push(
        `${COMMUNITY_NOTIFICATION_SUMMARY_OWNER} `
          + '(resumo global deve usar docData no documento único do usuário)'
      );
    }

    if (!ownerSource.includes('attentionWindow')) {
      architectureViolations.push(
        `${COMMUNITY_NOTIFICATION_SUMMARY_OWNER} `
          + '(listener global deve consumir a janela bounded de atenção)'
      );
    }

    if (!summaryMapDerivesFromAttentionWindow) {
      architectureViolations.push(
        `${COMMUNITY_NOTIFICATION_SUMMARY_OWNER} `
          + '(currentUserSummaryMap$ deve derivar da janela bounded currentUserSummaries$)'
      );
    }

    if (!unreadCountDerivesFromGlobal) {
      architectureViolations.push(
        `${COMMUNITY_NOTIFICATION_SUMMARY_OWNER} `
          + '(currentUserUnreadCount$ deve derivar do documento global O(1))'
      );
    }
  }

  const realtimeOwnerSource = readRequiredSource(
    COMMUNITY_FEED_REALTIME_OWNER,
    architectureViolations
  );
  const realtimeCoordinatorSource = readRequiredSource(
    COMMUNITY_FEED_REALTIME_COORDINATOR,
    architectureViolations
  );
  const realtimeConsumerSource = readRequiredSource(
    COMMUNITY_FEED_REALTIME_CONSUMER,
    architectureViolations
  );
  const realtimeComponentSource = readRequiredSource(
    COMMUNITY_FEED_COMPONENT,
    architectureViolations
  );
  const realtimeCommentConsumerSource = readRequiredSource(
    COMMUNITY_FEED_COMMENT_REALTIME_CONSUMER,
    architectureViolations
  );

  if (
    realtimeOwnerSource
    && !realtimeOwnerSource.includes(
      'community_feed_realtime/${safeCommunityId}/items'
    )
  ) {
    architectureViolations.push(
      `${COMMUNITY_FEED_REALTIME_OWNER} (owner não aponta para a projeção realtime mínima)`
    );
  }

  if (realtimeCoordinatorSource) {
    for (const required of [
      'claimMode$(',
      "'detailed'",
      "'aggregate'",
      "'visibilitychange'",
      'activeLeaseSubject',
    ]) {
      if (!realtimeCoordinatorSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_FEED_REALTIME_COORDINATOR} (contrato de primeiro plano ausente: ${required})`
        );
      }
    }
  }

  if (realtimeConsumerSource) {
    for (const required of [
      'CommunityRealtimeAttentionCoordinatorService',
      '.claimMode$(communityId)',
      "attentionMode !== 'detailed'",
      '.watchLatestChanges$(communityId, 20)',
    ]) {
      if (!realtimeConsumerSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_FEED_REALTIME_CONSUMER} (realtime detalhado sem gate canônico: ${required})`
        );
      }
    }
  }

  if (realtimeComponentSource) {
    for (const required of [
      'CommunityFeedTimelineFacade',
      'this.timeline.connect(',
    ]) {
      if (!realtimeComponentSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_FEED_COMPONENT} (view adapter sem delegação realtime canônica: ${required})`
        );
      }
    }

    for (const forbidden of [
      'CommunityRealtimeAttentionCoordinatorService',
      '.claimMode$(communityId)',
      '.watchLatestChanges$(communityId, 20)',
    ]) {
      if (realtimeComponentSource.includes(forbidden)) {
        architectureViolations.push(
          `${COMMUNITY_FEED_COMPONENT} (view adapter reabsorveu realtime detalhado: ${forbidden})`
        );
      }
    }
  }

  if (realtimeCommentConsumerSource) {
    for (const required of [
      'CommunityRealtimeAttentionCoordinatorService',
      '.modeForCommunity$(communityId)',
      "attentionMode !== 'detailed'",
      '.watchCommentCount$(communityId, postId)',
    ]) {
      if (!realtimeCommentConsumerSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_FEED_COMMENT_REALTIME_CONSUMER} (realtime de comentário sem gate do primeiro plano: ${required})`
        );
      }
    }
  }

  const discoverySource = readRequiredSource(
    COMMUNITY_DISCOVERY_COMPONENT,
    architectureViolations
  );
  const discoveryMineFacadeSource = readRequiredSource(
    COMMUNITY_DISCOVERY_MINE_FACADE,
    architectureViolations
  );

  if (!discoverySource || !discoveryMineFacadeSource) return;

  for (const required of [
    'CommunityDiscoveryMineFacade',
    'this.mineFacade.unreadSummaryMap$(',
    'this.mineFacade.mutedCommunityIds$(',
  ]) {
    if (!discoverySource.includes(required)) {
      architectureViolations.push(
        `${COMMUNITY_DISCOVERY_COMPONENT} (view adapter sem read model mine canônico: ${required})`
      );
    }
  }

  const componentNotificationGuard =
    /toggleCommunityNotifications\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]{0,220}?this\.discoveryMode\s*!==\s*['"]mine['"][\s\S]{0,500}?this\.mineFacade\.toggleNotifications\s*\(/m;
  if (!componentNotificationGuard.test(discoverySource)) {
    architectureViolations.push(
      `${COMMUNITY_DISCOVERY_COMPONENT} (mutação de preferência deve permanecer protegida por discoveryMode mine antes da facade)`
    );
  }

  const privateServices = [
    {
      serviceName: 'CommunityNotificationUnreadSummaryService',
      expectedLazyGetCount: 1,
      guardedReadPattern:
        /unreadSummaryMap\$\s*\([\s\S]{0,180}?enabled[\s\S]{0,260}?enabled\s*\?[\s\S]{0,180}?defer\s*\(\s*\(\)\s*=>[\s\S]{0,240}?this\.injector\.get\s*\(\s*CommunityNotificationUnreadSummaryService\s*\)/m,
    },
    {
      serviceName: 'CommunityNotificationPreferenceService',
      expectedLazyGetCount: 2,
      guardedReadPattern:
        /mutedCommunityIds\$\s*\([\s\S]{0,180}?enabled[\s\S]{0,260}?enabled\s*\?[\s\S]{0,180}?defer\s*\(\s*\(\)\s*=>[\s\S]{0,240}?this\.injector\.get\s*\(\s*CommunityNotificationPreferenceService\s*\)/m,
      guardedCommandPattern:
        /toggleNotifications\s*\([^)]*enabled\s*:\s*boolean[^)]*\)\s*:\s*void\s*\{[\s\S]{0,220}?if\s*\(\s*!enabled[\s\S]{0,600}?this\.injector\.get\s*\(\s*CommunityNotificationPreferenceService\s*\)/m,
    },
  ];

  for (const {
    serviceName,
    expectedLazyGetCount,
    guardedReadPattern,
    guardedCommandPattern,
  } of privateServices) {
    const eagerInjectPattern = new RegExp(
      String.raw`\binject\s*\(\s*${serviceName}\s*\)`,
      'm'
    );
    const constructorInjectionPattern = new RegExp(
      String.raw`\bconstructor\s*\([^)]*\b(?:private|protected|public)?\s*(?:readonly\s+)?[A-Za-z_$][\w$]*\s*:\s*${serviceName}\b`,
      'ms'
    );
    const lazyGetPattern = new RegExp(
      String.raw`\bthis\.injector\.get\s*\(\s*${serviceName}\s*\)`,
      'gm'
    );

    for (const [relativePath, source] of [
      [COMMUNITY_DISCOVERY_COMPONENT, discoverySource],
      [COMMUNITY_DISCOVERY_MINE_FACADE, discoveryMineFacadeSource],
    ]) {
      if (eagerInjectPattern.test(source)) {
        architectureViolations.push(
          `${relativePath} (${serviceName} não pode usar inject() eager em Explore/Locais)`
        );
      }
      if (constructorInjectionPattern.test(source)) {
        architectureViolations.push(
          `${relativePath} (${serviceName} não pode ser dependência de constructor eager)`
        );
      }
    }

    const lazyGetCount = countMatches(
      discoveryMineFacadeSource,
      lazyGetPattern
    );
    if (lazyGetCount !== expectedLazyGetCount) {
      architectureViolations.push(
        `${COMMUNITY_DISCOVERY_MINE_FACADE} (${serviceName} deve possuir ${expectedLazyGetCount} resolução(ões) lazy canônica(s); encontrado ${lazyGetCount})`
      );
    }

    if (!guardedReadPattern.test(discoveryMineFacadeSource)) {
      architectureViolations.push(
        `${COMMUNITY_DISCOVERY_MINE_FACADE} (${serviceName} deve alimentar o read model via defer + Injector.get somente quando mine estiver habilitado)`
      );
    }

    if (
      guardedCommandPattern
      && !guardedCommandPattern.test(discoveryMineFacadeSource)
    ) {
      architectureViolations.push(
        `${COMMUNITY_DISCOVERY_MINE_FACADE} (${serviceName} deve manter a mutação protegida por enabled antes de Injector.get)`
      );
    }
  }
}


function validateCommunityRankingV3Boundary(architectureViolations) {
  const forbiddenAngularRankingTokens = [
    'DISCOVERY_SCORE_WEIGHTS',
    'V3_SCORE_WEIGHTS',
    'buildCommunityDiscoveryRanking(',
    'buildCommunityDiscoveryRankingCandidateV3(',
    'rankingCandidate.discoveryScore',
    'discoveryRankingMode',
  ];

  for (const absolutePath of walkTypeScriptFiles(angularAppRoot)) {
    const source = fs.readFileSync(absolutePath, 'utf8');
    const relativePath = normalizeRelativePath(absolutePath);

    for (const token of forbiddenAngularRankingTokens) {
      const index = source.indexOf(token);
      if (index < 0) continue;
      const position = lineAndColumn(source, index);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + `(ranking/weights de Comunidades devem permanecer backend-only: ${token})`
      );
    }
  }

  const functionsSourceRoot = path.join(root, 'functions', 'src');
  for (const absolutePath of walkTypeScriptFiles(functionsSourceRoot)) {
    const source = fs.readFileSync(absolutePath, 'utf8');
    const relativePath = normalizeRelativePath(absolutePath);
    const writePattern = /\bdiscoveryRankingMode\s*:/m;
    const match = writePattern.exec(source);

    if (
      match
      && relativePath !== COMMUNITY_RANKING_CONFIGURE_HANDLER
    ) {
      const position = lineAndColumn(source, match.index);
      architectureViolations.push(
        `${relativePath}:${position.line}:${position.column} `
          + '(somente configureCommunityRankingMode pode escrever discoveryRankingMode)'
      );
    }
  }

  const rolloutSource = readRequiredSource(
    COMMUNITY_RANKING_ROLLOUT_POLICY,
    architectureViolations
  );
  const readinessSource = readRequiredSource(
    COMMUNITY_RANKING_READINESS_POLICY,
    architectureViolations
  );
  const modeServiceSource = readRequiredSource(
    COMMUNITY_RANKING_MODE_SERVICE,
    architectureViolations
  );
  const acceptanceSource = readRequiredSource(
    COMMUNITY_RANKING_V3_ACCEPTANCE_POLICY,
    architectureViolations
  );
  const configureSource = readRequiredSource(
    COMMUNITY_RANKING_CONFIGURE_HANDLER,
    architectureViolations
  );
  const rankingV2Source = readRequiredSource(
    COMMUNITY_RANKING_V2_POLICY,
    architectureViolations
  );
  const rankingV3Source = readRequiredSource(
    COMMUNITY_RANKING_V3_POLICY,
    architectureViolations
  );
  const boostSelectionSource = readRequiredSource(
    COMMUNITY_BOOST_SELECTION_SERVICE,
    architectureViolations
  );
  const discoveryHandlerSource = readRequiredSource(
    COMMUNITY_DISCOVERY_HANDLER,
    architectureViolations
  );
  const boostPlacementHandlerSource = readRequiredSource(
    COMMUNITY_BOOST_PLACEMENT_HANDLER,
    architectureViolations
  );
  const boostManageCampaignSource = readRequiredSource(
    COMMUNITY_BOOST_MANAGE_CAMPAIGN,
    architectureViolations
  );
  const boostRecordEventSource = readRequiredSource(
    COMMUNITY_BOOST_RECORD_EVENT,
    architectureViolations
  );
  const boostDisplayPolicySource = readRequiredSource(
    COMMUNITY_BOOST_DISPLAY_POLICY,
    architectureViolations
  );
  const boostDiscoveryTemplateSource = readRequiredSource(
    COMMUNITY_BOOST_DISCOVERY_TEMPLATE,
    architectureViolations
  );
  const discoveryComponentSource = readRequiredSource(
    COMMUNITY_DISCOVERY_COMPONENT,
    architectureViolations
  );
  const discoverySponsoredFacadeSource = readRequiredSource(
    COMMUNITY_DISCOVERY_SPONSORED_FACADE,
    architectureViolations
  );

  for (const [rankingPath, rankingSource] of [
    [COMMUNITY_RANKING_V2_POLICY, rankingV2Source],
    [COMMUNITY_RANKING_V3_POLICY, rankingV3Source],
  ]) {
    if (!rankingSource) continue;

    for (const forbidden of [
      'community-boost',
      'CommunityBoost',
      'community_boost_',
      'rateCpmCents',
      'budgetCents',
      'campaignId',
      'Patrocinado',
    ]) {
      if (rankingSource.includes(forbidden)) {
        architectureViolations.push(
          `${rankingPath} (score orgânico não pode incorporar sinal patrocinado: ${forbidden})`
        );
      }
    }
  }

  if (boostSelectionSource) {
    for (const required of [
      'excludedCommunityIds',
      'COMMUNITY_BOOST_DISCLOSURE',
      'evaluateCommunityBoostPacing',
      'orderCommunityBoostRotationCandidates',
      'community_boost_frequency_caps',
      'community_boost_advertiser_accounts',
      'billing_ledger',
      "billingReason: 'served_placement'",
    ]) {
      if (!boostSelectionSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_SELECTION_SERVICE} (domínio patrocinado incompleto: ${required})`
        );
      }
    }

    for (const forbidden of [
      'buildCommunityDiscoveryRanking(',
      'buildCommunityDiscoveryRankingCandidateV3(',
      'discoveryScore:',
      'rankScore:',
      'rankingCandidate.discoveryScore',
    ]) {
      if (boostSelectionSource.includes(forbidden)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_SELECTION_SERVICE} (Boost não pode escrever/derivar score orgânico: ${forbidden})`
        );
      }
    }
  }

  if (discoveryHandlerSource) {
    for (const forbidden of [
      'CommunityBoost',
      'community-boost',
      'community_boost_',
      'sponsoredItems',
      'Patrocinado',
    ]) {
      if (discoveryHandlerSource.includes(forbidden)) {
        architectureViolations.push(
          `${COMMUNITY_DISCOVERY_HANDLER} (handler orgânico não pode depender de Community Boost: ${forbidden})`
        );
      }
    }
  }

  if (boostPlacementHandlerSource) {
    for (const required of [
      'selectCommunityBoostSponsoredPlacement',
      'organicCommunityIds',
      'excludedCommunityIds',
      'COMMUNITY_BOOST_MIN_ORGANIC_CARDS_FOR_PLACEMENT',
      'consumeBackendRateLimitQuota',
      'assertCommunitySocialAccessForUid',
    ]) {
      if (!boostPlacementHandlerSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_PLACEMENT_HANDLER} (entrypoint patrocinado incompleto: ${required})`
        );
      }
    }

    for (const forbidden of [
      'buildCommunityDiscoveryRanking(',
      'buildCommunityDiscoveryRankingCandidateV3(',
      'discoveryRankingMode',
    ]) {
      if (boostPlacementHandlerSource.includes(forbidden)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_PLACEMENT_HANDLER} (entrypoint patrocinado não pode resolver ranking orgânico: ${forbidden})`
        );
      }
    }
  }

  const commercialPath =
    'functions/src/promotion-boost/promotion-boost-commercial-authority.ts';
  const commercialSource = readRequiredSource(commercialPath, architectureViolations);
  if (commercialSource) {
    const compact = commercialSource.replace(/\s+/g, ' ');
    for (const required of [
      "LEGACY_BILLING_CONFIG_COLLECTION = 'community_boost_billing_config'",
      "LEGACY_ADVERTISER_ACCOUNTS_COLLECTION = 'community_boost_advertiser_accounts'",
      "db.collection(LEGACY_BILLING_CONFIG_COLLECTION).doc('current')",
      'db.collection(LEGACY_ADVERTISER_ACCOUNTS_COLLECTION).doc(advertiserUid)',
    ]) {
      if (!compact.includes(required)) {
        architectureViolations.push(`${commercialPath} (referência comercial ausente: ${required})`);
      }
    }
  }

  if (boostManageCampaignSource) {
    for (const required of [
      "from '../promotion-boost/promotion-boost-commercial-authority'",
      'billingConfigRef = promotionBoostBillingConfigRef()',
      'advertiserAccountRef = promotionBoostAdvertiserAccountRef(actor.uid)',
      'transaction.get(billingConfigRef)',
      'transaction.get(advertiserAccountRef)',
      'promotionBoostAdvertiserAccountRef(campaign.advertiserUid)',
      "community_boost_active_slots",
      "community_boost_audit",
      "normalizeCommunityBoostAdvertiserAccount",
    ]) {
      if (!boostManageCampaignSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_MANAGE_CAMPAIGN} (campanha patrocinada sem fronteira comercial/lifecycle: ${required})`
        );
      }
    }

    if (/\bcommunity_boost_(?:billing_config|advertiser_accounts)\b/.test(boostManageCampaignSource)) {
      architectureViolations.push(
        `${COMMUNITY_BOOST_MANAGE_CAMPAIGN} (acesso comercial fora do adaptador)`
      );
    }

    for (const forbidden of [
      'platform_subscription_',
      'business_official',
      'community_official_associations',
      'discoveryScore',
      'rankScore',
    ]) {
      if (boostManageCampaignSource.includes(forbidden)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_MANAGE_CAMPAIGN} (Boost acoplado a plano/oficialidade/ranking: ${forbidden})`
        );
      }
    }
  }

  if (boostRecordEventSource) {
    for (const required of [
      "'qualified_exposure'",
      "'click'",
      "qualifiedExposureCount",
      "clickCount",
      "consumeBackendRateLimitQuota",
    ]) {
      if (!boostRecordEventSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_RECORD_EVENT} (telemetria patrocinada incompleta: ${required})`
        );
      }
    }

    for (const forbidden of [
      "billing_ledger",
      "spentMilliCents",
      "rateCpmCentsSnapshot",
      "dailySpentMilliCents",
    ]) {
      if (boostRecordEventSource.includes(forbidden)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_RECORD_EVENT} (evento do navegador não pode conceder autoridade financeira: ${forbidden})`
        );
      }
    }
  }

  if (boostDisplayPolicySource) {
    for (const required of [
      'COMMUNITY_BOOST_MIN_ORGANIC_CARDS_FOR_SLOT = 4',
      'COMMUNITY_BOOST_ORGANIC_CARDS_BEFORE_SLOT = 3',
      'resolveCommunityBoostInsertionAfterIndex',
    ]) {
      if (!boostDisplayPolicySource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_DISPLAY_POLICY} (política de densidade/posição patrocinada ausente: ${required})`
        );
      }
    }
  }

  if (discoveryComponentSource) {
    for (const required of [
      'CommunityDiscoverySponsoredFacade',
      'sponsoredPlacementAfter',
      'recordSponsoredQualifiedExposure',
      'recordSponsoredClick',
    ]) {
      if (!discoveryComponentSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_DISCOVERY_COMPONENT} (view adapter patrocinado incompleto: ${required})`
        );
      }
    }

    if (discoveryComponentSource.includes('CommunityBoostRepository')) {
      architectureViolations.push(
        `${COMMUNITY_DISCOVERY_COMPONENT} (Boost repository não pode voltar para o view adapter)`
      );
    }
  }

  if (discoverySponsoredFacadeSource) {
    for (const required of [
      'this.injector.get(CommunityBoostRepository)',
      'loadForPage(',
      'recordQualifiedExposure(',
      'recordClick(',
    ]) {
      if (!discoverySponsoredFacadeSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_DISCOVERY_SPONSORED_FACADE} (integração patrocinada lazy incompleta: ${required})`
        );
      }
    }

    if (
      discoverySponsoredFacadeSource.includes(
        'inject(CommunityBoostRepository)'
      )
    ) {
      architectureViolations.push(
        `${COMMUNITY_DISCOVERY_SPONSORED_FACADE} (Boost deve permanecer lazy via Injector.get)`
      );
    }
  }

  if (boostDiscoveryTemplateSource) {
    for (const required of [
      'data-sponsored="true"',
      'placement.disclosure',
      'recordSponsoredQualifiedExposure',
      'recordSponsoredClick',
    ]) {
      if (!boostDiscoveryTemplateSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_BOOST_DISCOVERY_TEMPLATE} (disclosure/mensuração patrocinada ausente: ${required})`
        );
      }
    }
  }

  if (rolloutSource) {
    for (const required of [
      "'promote_v3'",
      "'rollback_v2'",
      "from './community-ranking-readiness.policy'",
      'const v3Denial = resolveCommunityRankingV3Readiness(config, runtime, shadowRuntime)',
      'if (v3Denial)',
      'denialReason: v3Denial',
      'isCommunityCalibrationChangeAllowed()',
      "denialReason: 'calibration_observation_only'",
    ]) {
      if (!rolloutSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_RANKING_ROLLOUT_POLICY} (gate de promoção v3 ausente: ${required})`
        );
      }
    }
  }

  // R1.3.24: inspect the physical authority, not duplicated rollout literals.
  if (readinessSource) {
    for (const required of [
      'export function resolveCommunityRankingV3Readiness(',
      'candidate_shadow_acceptance_not_ready',
      'candidate_real_data_not_ready',
      'isCommunityRankingV3ProductionEvidenceReady',
      "shadowRuntime['promotionReady'] !== true",
      'discoveryCandidateV3IndexReady',
      'candidate_runtime_not_ready',
      'COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION',
    ]) {
      if (!readinessSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_RANKING_READINESS_POLICY} (gate de promoção v3 ausente: ${required})`
        );
      }
    }
  }

  if (
    modeServiceSource
    && !modeServiceSource.includes(
      "db.collection('community_ranking_shadow_runtime').doc('v3').get()"
    )
  ) {
    architectureViolations.push(
      `${COMMUNITY_RANKING_MODE_SERVICE} (resolver deve reler aceitação shadow canônica)`
    );
  }

  if (acceptanceSource) {
    for (const required of [
      'COMMUNITY_RANKING_V3_MIN_OBSERVED_CYCLES = 7',
      'COMMUNITY_RANKING_V3_MIN_CONSECUTIVE_PASSING_CYCLES = 3',
      'lastObservedDay',
      'currentObservationDay',
      'promotionReady',
      'evaluateCommunityRankingV3Acceptance',
    ]) {
      if (!acceptanceSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_RANKING_V3_ACCEPTANCE_POLICY} (critério mensurável ausente: ${required})`
        );
      }
    }
  }

  if (configureSource) {
    for (const required of [
      "'promote_v3'",
      "'rollback_v2'",
      'evaluateCommunityRankingRollout',
      'community_ranking_mode_audit',
      'invalidateCommunityDiscoveryRankingModeCache',
    ]) {
      if (!configureSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_RANKING_CONFIGURE_HANDLER} (cutover canônico incompleto: ${required})`
        );
      }
    }
  }
}


function validateOfficialCreationBoundary(architectureViolations) {
  const handlerSource = readRequiredSource(
    OFFICIAL_CREATE_HANDLER,
    architectureViolations
  );
  const modelSource = readRequiredSource(
    OFFICIAL_CREATE_MODEL,
    architectureViolations
  );
  const contextSource = readRequiredSource(
    OFFICIAL_AUTHORITY_CONTEXT,
    architectureViolations
  );
  const claimSource = readRequiredSource(
    COMMUNITY_CLAIM_HANDLER,
    architectureViolations
  );
  const entitlementSource = readRequiredSource(
    OFFICIAL_CREATION_ENTITLEMENT_SERVICE,
    architectureViolations
  );
  const businessOfficialSource = readRequiredSource(
    BUSINESS_OFFICIAL_ENTITLEMENT_POLICY,
    architectureViolations
  );
  const businessOfficialManageSource = readRequiredSource(
    BUSINESS_OFFICIAL_MANAGE_HANDLER,
    architectureViolations
  );
  const officialSpaceAuthoritySource = readRequiredSource(
    OFFICIAL_SPACE_AUTHORITY_POLICY,
    architectureViolations
  );
  const officialAssociationSource = readRequiredSource(
    OFFICIAL_ASSOCIATION_MODEL,
    architectureViolations
  );
  const venueCreateSource = readRequiredSource(
    VENUE_CREATE_HANDLER,
    architectureViolations
  );
  const communitySettingsSource = readRequiredSource(
    COMMUNITY_SETTINGS_HANDLER,
    architectureViolations
  );
  const capacitySource = readRequiredSource(
    COMMUNITY_CAPACITY_SERVICE,
    architectureViolations
  );
  const personalCreateSource = readRequiredSource(
    PERSONAL_CREATE_HANDLER,
    architectureViolations
  );

  if (handlerSource) {
    for (const required of [
      'resolveCommunityOfficialAuthorityContext',
      'resolveOfficialCommunityCreationEntitlementInTransaction',
      'grantedMemberLimit',
      "sponsorType: 'official'",
      "entitlementCapability: 'officialCommunityCreation'",
      "role: 'owner'",
      "action: 'official_community_create'",
    ]) {
      if (!handlerSource.includes(required)) {
        architectureViolations.push(
          `${OFFICIAL_CREATE_HANDLER} (contrato oficial ausente: ${required})`
        );
      }
    }

    for (const forbidden of [
      'evaluatePlatformSubscriptionEntitlement',
      'platform_subscription_',
      'resolveCommunityCapacitySponsorRole',
      'minimumPersonalCommunityCreationRole',
      'OFFICIAL_COMMUNITY_MEMBER_LIMIT',
    ]) {
      if (handlerSource.includes(forbidden)) {
        architectureViolations.push(
          `${OFFICIAL_CREATE_HANDLER} (criação oficial não pode depender de assinatura pessoal: ${forbidden})`
        );
      }
    }
  }

  if (entitlementSource) {
    for (const required of [
      'resolveBusinessOfficialEntitlementInTransaction',
      'officialCommunityCreation',
      'officialVenueCreation',
    ]) {
      if (!entitlementSource.includes(required)) {
        architectureViolations.push(
          `${OFFICIAL_CREATION_ENTITLEMENT_SERVICE} (adapter Business/Official incompleto: ${required})`
        );
      }
    }

    for (const forbidden of [
      'platform_subscription_',
      'evaluatePlatformSubscriptionEntitlement',
      'community_official_associations',
    ]) {
      if (entitlementSource.includes(forbidden)) {
        architectureViolations.push(
          `${OFFICIAL_CREATION_ENTITLEMENT_SERVICE} (entitlement não pode herdar assinatura pessoal nem associação oficial: ${forbidden})`
        );
      }
    }
  }

  if (businessOfficialSource) {
    for (const required of [
      "BUSINESS_OFFICIAL_ENTITLEMENT_SCOPE = 'business_official'",
      'officialCommunityCreation',
      'officialVenueCreation',
      'buildBusinessOfficialEntitlementId',
      'FORBIDDEN_OFFER_FIELDS',
    ]) {
      if (!businessOfficialSource.includes(required)) {
        architectureViolations.push(
          `${BUSINESS_OFFICIAL_ENTITLEMENT_POLICY} (fonte canônica Business/Official incompleta: ${required})`
        );
      }
    }

    for (const forbidden of [
      "db.collection('community_official_associations')",
      "from '../community/community-official-association",
      'platform_subscription_',
    ]) {
      if (businessOfficialSource.includes(forbidden)) {
        architectureViolations.push(
          `${BUSINESS_OFFICIAL_ENTITLEMENT_POLICY} (entitlement Business/Official acoplado a fonte indevida: ${forbidden})`
        );
      }
    }
  }

  if (businessOfficialManageSource) {
    for (const required of [
      "db.collection('entitlements')",
      'business_official_entitlement_audit',
      'buildBusinessOfficialEntitlementDocument',
      'assertRecentAuthentication',
    ]) {
      if (!businessOfficialManageSource.includes(required)) {
        architectureViolations.push(
          `${BUSINESS_OFFICIAL_MANAGE_HANDLER} (writer canônico Business/Official incompleto: ${required})`
        );
      }
    }

    for (const forbidden of [
      "db.collection('community_official_associations')",
      'planKey',
      'amountCents',
      'priceCents',
    ]) {
      if (businessOfficialManageSource.includes(forbidden)) {
        architectureViolations.push(
          `${BUSINESS_OFFICIAL_MANAGE_HANDLER} (writer de entitlement acoplado a autoridade/oferta: ${forbidden})`
        );
      }
    }
  }

  if (officialSpaceAuthoritySource) {
    for (const required of [
      "scope'] !== 'verified_commercial_authority'",
      'containsCommercialTerms',
    ]) {
      if (!officialSpaceAuthoritySource.includes(required)) {
        architectureViolations.push(
          `${OFFICIAL_SPACE_AUTHORITY_POLICY} (fronteira de autoridade comercial incompleta: ${required})`
        );
      }
    }

    for (const forbidden of [
      'maxOfficialSpaces:',
      'memberLimit:',
      'planKey:',
      'amountCents:',
    ]) {
      if (officialSpaceAuthoritySource.includes(forbidden)) {
        architectureViolations.push(
          `${OFFICIAL_SPACE_AUTHORITY_POLICY} (autoridade não pode conceder capacidade/preço/plano: ${forbidden})`
        );
      }
    }
  }

  if (officialAssociationSource) {
    for (const forbidden of [
      'memberLimit:',
      'maxOfficialSpaces:',
      'maxOfficialCommunities:',
      'planKey:',
      'amountCents:',
      'priceCents:',
    ]) {
      if (officialAssociationSource.includes(forbidden)) {
        architectureViolations.push(
          `${OFFICIAL_ASSOCIATION_MODEL} (associação oficial não pode conter capacidade/preço/plano: ${forbidden})`
        );
      }
    }
  }

  if (venueCreateSource) {
    for (const required of [
      'resolveOfficialVenueCreationEntitlementInTransaction',
      'grantedMemberLimit',
      'business_official_entitlement_usage_audit',
      "entitlementCapability: 'officialVenueCreation'",
    ]) {
      if (!venueCreateSource.includes(required)) {
        architectureViolations.push(
          `${VENUE_CREATE_HANDLER} (criação de Local não usa entitlement Business/Official canônico: ${required})`
        );
      }
    }

    for (const forbidden of [
      'officialSpaceDecision.memberLimit',
      'officialSpaceDecision.maxOfficialSpaces',
    ]) {
      if (venueCreateSource.includes(forbidden)) {
        architectureViolations.push(
          `${VENUE_CREATE_HANDLER} (autoridade comercial ainda concede capacidade: ${forbidden})`
        );
      }
    }
  }

  if (communitySettingsSource) {
    for (const required of [
      'isOfficialCommunityCapacity',
      'resolveBusinessOfficialEntitlementInTransaction',
      'resolveOfficialCommunityCapacityCapabilityName',
      'official_capacity_entitlement_exceeded',
      'business_official_entitlement_usage_audit',
    ]) {
      if (!communitySettingsSource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_SETTINGS_HANDLER} (mutação de capacidade Official fora do entitlement canônico: ${required})`
        );
      }
    }
  }

  if (modelSource) {
    for (const forbiddenField of [
      'authorityRole',
      'sponsorOrganizationId',
      'ownerUid',
      'memberLimit',
    ]) {
      const declarationPattern = new RegExp(
        String.raw`(?:interface\s+CreateOfficialCommunityRequest[\s\S]{0,1200}?\b${forbiddenField}\b|raw\?\.${forbiddenField}|source\.${forbiddenField})`,
        'm'
      );
      if (declarationPattern.test(modelSource)) {
        architectureViolations.push(
          `${OFFICIAL_CREATE_MODEL} (payload oficial não pode aceitar ${forbiddenField})`
        );
      }
    }
  }

  if (
    contextSource
    && !contextSource.includes('resolveCommunityOfficialClaimSubmission')
  ) {
    architectureViolations.push(
      `${OFFICIAL_AUTHORITY_CONTEXT} (deve reutilizar a policy canônica dos claims)`
    );
  }

  if (
    claimSource
    && !claimSource.includes('resolveCommunityOfficialAuthorityContext')
  ) {
    architectureViolations.push(
      `${COMMUNITY_CLAIM_HANDLER} (claim e criação devem compartilhar o mesmo resolver de autoridade)`
    );
  }

  if (capacitySource) {
    for (const required of [
      "capacity['sponsorType']",
      'resolveBusinessOfficialEntitlementInTransaction',
      "db.collection('community_official_associations')",
      'official_entitlement_required',
      'capacity_over_entitlement',
    ]) {
      if (!capacitySource.includes(required)) {
        architectureViolations.push(
          `${COMMUNITY_CAPACITY_SERVICE} (admissão Official deve revalidar associação + entitlement Business/Official: ${required})`
        );
      }
    }

    if (capacitySource.includes("sponsorRole: 'official'")) {
      architectureViolations.push(
        `${COMMUNITY_CAPACITY_SERVICE} (admissão Official não pode usar teto técnico como capacidade vigente)`
      );
    }
  }

  if (
    personalCreateSource
    && !personalCreateSource.includes("sponsorType: 'personal'")
  ) {
    architectureViolations.push(
      `${PERSONAL_CREATE_HANDLER} (criação pessoal deve marcar sponsorType personal)`
    );
  }
}

function validateEventAuthorityLifecycleBoundary(architectureViolations) {
  const serviceSource = readRequiredSource(
    EVENT_AUTHORITY_SERVICE,
    architectureViolations
  );
  const handlerSource = readRequiredSource(
    EVENT_AUTHORITY_HANDLER,
    architectureViolations
  );
  const rootIndexSource = readRequiredSource(
    FUNCTIONS_ROOT_INDEX,
    architectureViolations
  );

  if (serviceSource) {
    for (const required of [
      "EVENT_AUTHORITY_RECORDS_COLLECTION = 'event_authority_records'",
      'issueEventAuthorityRecord',
      'revokeEventAuthorityRecord',
      'transaction.set(recordRef',
      'transaction.update(recordRef',
      'EVENT_AUTHORITY_AUDIT_COLLECTION',
      'EVENT_AUTHORITY_OPERATIONS_COLLECTION',
    ]) {
      if (!serviceSource.includes(required)) {
        architectureViolations.push(
          `${EVENT_AUTHORITY_SERVICE} (lifecycle canônico incompleto: ${required})`
        );
      }
    }
  }

  if (handlerSource) {
    for (const required of [
      'issueEventAuthority',
      'revokeEventAuthority',
      'issueEventAuthorityRecord',
      'revokeEventAuthorityRecord',
      'assertRecentAuthentication',
      'assertCallableAppCheck',
    ]) {
      if (!handlerSource.includes(required)) {
        architectureViolations.push(
          `${EVENT_AUTHORITY_HANDLER} (entrypoint de lifecycle incompleto: ${required})`
        );
      }
    }

    for (const forbidden of [
      'subscription',
      'CommunityMembership',
      'viewerRole',
      'communityRole',
    ]) {
      if (handlerSource.includes(forbidden)) {
        architectureViolations.push(
          `${EVENT_AUTHORITY_HANDLER} (autoridade de Evento não pode depender de ${forbidden})`
        );
      }
    }
  }

  if (
    rootIndexSource
    && (
      !rootIndexSource.includes('issueEventAuthority')
      || !rootIndexSource.includes('revokeEventAuthority')
    )
  ) {
    architectureViolations.push(
      `${FUNCTIONS_ROOT_INDEX} (callables do lifecycle de Evento não exportadas)`
    );
  }

  const allowedEventAuthorityReaders = new Set([
    EVENT_AUTHORITY_SERVICE,
    path.normalize('functions/src/authority/event-authority.policy.ts'),
    OFFICIAL_AUTHORITY_CONTEXT,
    path.normalize(
      'functions/src/community/community-official-claim-evidence.service.ts'
    ),
    path.normalize(
      'functions/src/community/get-community-official-claim-capability.handler.ts'
    ),
    // Consumer somente reativo: usa o reader canônico para materializar uma
    // projeção de UI e nunca decide/escreve autoridade de Evento.
    OFFICIAL_MEDIA_CONTEXT_SYNC,
  ]);

  const officialMediaContextSyncSource = readRequiredSource(
    OFFICIAL_MEDIA_CONTEXT_SYNC,
    architectureViolations
  );
  if (officialMediaContextSyncSource) {
    if (!officialMediaContextSyncSource.includes('readEventAuthorityRecord')) {
      architectureViolations.push(
        `${OFFICIAL_MEDIA_CONTEXT_SYNC} (projeção de Media deve usar reader canônico de Evento)`
      );
    }
    if (
      officialMediaContextSyncSource.includes(
        "db.collection('event_authority_records')"
      )
    ) {
      architectureViolations.push(
        `${OFFICIAL_MEDIA_CONTEXT_SYNC} (projeção de Media não pode ler o ledger de Evento diretamente)`
      );
    }
  }

  const functionsRoot = path.join(root, 'functions', 'src');
  for (const absolutePath of walkTypeScriptFiles(functionsRoot)) {
    const source = fs.readFileSync(absolutePath, 'utf8');
    const relativePath = normalizeRelativePath(absolutePath);

    if (
      source.includes('EVENT_AUTHORITY_RECORDS_COLLECTION')
      && relativePath !== EVENT_AUTHORITY_SERVICE
    ) {
      architectureViolations.push(
        `${relativePath} (somente EventAuthorityRecordService pode importar/usar o identificador de escrita do ledger)`
      );
    }

    if (
      source.includes('event_authority_records')
      && !allowedEventAuthorityReaders.has(relativePath)
    ) {
      architectureViolations.push(
        `${relativePath} (acesso ao ledger de Evento fora dos readers/writer canônicos)`
      );
    }
  }
}

if (!fs.existsSync(communityBackendRoot)) {
  console.error(
    `[community-authority] Diretório não encontrado: ${communityBackendRoot}`
  );
  process.exit(1);
}

const violations = [];

for (const absolutePath of walkTypeScriptFiles(communityBackendRoot)) {
  const source = fs.readFileSync(absolutePath, 'utf8');
  const requestIdentifiers = collectCallableRequestIdentifiers(source);

  for (const requestIdentifier of requestIdentifiers) {
    const requestDataPattern = `${escapeRegExp(requestIdentifier)}\\.data`;

    for (const finding of findForbiddenPropertyAccesses(source, requestDataPattern)) {
      addViolation(violations, source, absolutePath, finding.index, finding.field);
    }

    for (const finding of findForbiddenDestructuring(source, requestDataPattern)) {
      addViolation(violations, source, absolutePath, finding.index, finding.field);
    }
  }

  for (const alias of collectDataAliases(source, requestIdentifiers)) {
    const escapedAlias = escapeRegExp(alias);

    for (const finding of findForbiddenPropertyAccesses(source, escapedAlias)) {
      addViolation(violations, source, absolutePath, finding.index, finding.field);
    }

    for (const finding of findForbiddenDestructuring(source, escapedAlias)) {
      addViolation(violations, source, absolutePath, finding.index, finding.field);
    }
  }
}

const uniqueViolations = [...new Set(violations)].sort();

if (uniqueViolations.length > 0) {
  console.error(
    '[community-authority] Campo derivado/projetado lido do payload da callable:'
  );
  for (const violation of uniqueViolations) {
    console.error(`  - ${violation}`);
  }
  console.error(
    '[community-authority] Derive ator de request.auth; releia membership/role/capabilities '
      + 'do backend; mantenha counts, ranking, índices e associação oficial como projeções '
      + 'backend-owned. O payload do navegador nunca concede autoridade.'
  );
  process.exit(1);
}

const architectureViolations = [];
validateCommunityNotificationClientBoundary(architectureViolations);
validateCommunityRankingV3Boundary(architectureViolations);
validateOfficialCreationBoundary(architectureViolations);
validateEventAuthorityLifecycleBoundary(architectureViolations);

const uniqueArchitectureViolations = [...new Set(architectureViolations)].sort();

if (uniqueArchitectureViolations.length > 0) {
  console.error(
    '[community-authority] Fronteira de custo/autoridade das notificações de Comunidades violada:'
  );
  for (const violation of uniqueArchitectureViolations) {
    console.error(`  - ${violation}`);
  }
  console.error(
    '[community-authority] Mantenha community_notification_summaries com owner único no '
      + 'CommunityNotificationUnreadSummaryService, um listener O(1) no documento global '
      + 'por usuário, detalhe bounded/paginado e resolução lazy dos serviços privados '
      + 'somente em Minhas comunidades.'
  );
  process.exit(1);
}

console.log(
  '[community-authority] OK: payloads de Comunidades não são usados como autoridade derivada.'
);
console.log(
  '[community-authority] OK: notificações preservam owner único e listener O(1); v3 permanece backend-only com promoção mensurável/rollback canônico; Community Boost é patrocinado e separado do score orgânico; criação oficial separa autoridade/assinatura/role; Evento possui lifecycle writer único auditável.'
);
