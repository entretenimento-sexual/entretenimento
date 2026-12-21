# R1.7.1 — Autoridades de pontuação

Base examinada em [fb435ba8](https://github.com/entretenimento-sexual/entretenimento/commit/fb435ba8992f5e795f35656997e111aea06d366a).
Cada linha identifica um módulo e uma entrada representativa. A cobertura
automática inclui os dois diretórios de scoring, exceto testes e declarações.
As linhas externas identificam dependências conhecidas. A revisão de chamadas
fora desses diretórios continua aberta. Sem versão expressa, vale o código
do commit indicado. Os números documentam a política, sem configurar o produto.

| Caminho no repositório | Entrada | Papel | Regra ou limite |
| --- | --- | --- | --- |
| `functions/src/scoring/comment-relevance.shadow.ts` | `accumulateComments` | Observação | Comentários por data, meia-vida de 30 dias. Alimenta a projeção temporal. |
| `functions/src/scoring/community/community-ranking-candidate-v3.policy.ts` | `buildCommunityDiscoveryRankingCandidateV3` | Candidata V3 | Qualidade, atividade e frescor 15/55/30. Reutiliza segurança V2. Momentum V2 e confiança V1. |
| `functions/src/scoring/community/community-ranking.policy.ts` | `buildCommunityDiscoveryRanking` | Global V2 | Qualidade, atividade e frescor 25/45/30 em pontos até 100. Segurança e ciclo de vida condicionam a exposição. |
| `functions/src/scoring/media/media-audience-score.ts` | `calculateMediaViewScore` | Global | 4 por visualização e 6 por pessoa única. Inteiros não negativos até MAX_SAFE_INTEGER. |
| `functions/src/scoring/media/media-engagement-score.ts` | `buildMediaEngagementScore` | Global e observação | Reações, comentários e avaliações alimentam engajamento e ranking 0–100. Projeções temporais separadas. |
| `functions/src/scoring/media/media-rebuild-pages.store.ts` | `pagedMediaStore` | Persistência experimental | Páginas de reconstrução de mídia. Preserva o cursor, sem fórmula de ranking. |
| `functions/src/scoring/media/media-signal-relevance.shadow.ts` | `projectMediaSignals` | Observação | Projeta sinais por janela para comparação com a reconstrução. |
| `functions/src/scoring/media/media-signal-window.shadow.ts` | `mergeMediaFragments` | Observação | Agrupa pulsos por partição e janela antes da projeção. |
| `functions/src/scoring/media/media-signal-window.store.ts` | `mediaWindowStore` | Persistência experimental | Estado das janelas de mídia. Não autoriza exposição. |
| `functions/src/scoring/media/media-trend-score-shadow.policy.ts` | `buildMediaTrendScoreShadow` | Observação V1 | Raiz do produto de engajamento e frescor, arredondada. Janela de 24 h. |
| `functions/src/scoring/media/video-audience-score.ts` | `normalizeVideoAudienceScore` | Global | Delega a contagem de audiência e normaliza com 12 × ln(1 + valor), de 0 a 100. |
| `functions/src/scoring/media/video-retention-score.ts` | `buildVideoRetentionAggregate` | Global | Base de 10.000 pontos, conclusão a partir de 9.000. Média percentual com confiança plena em cinco participantes. |
| `functions/src/scoring/profile/author-credit-queue.ts` | `enqueueCredit` | Emulador | Fila de crédito por autor. Sem escrita produtiva de score. |
| `functions/src/scoring/profile/author-rating-credit.policy.ts` | `calculateAuthorRatingCredit` | Observação | Notas inteiras 1–5 por avaliador. Curva u/(u+5) por tipo de mídia, fator 0,84 e arredondamento final. |
| `functions/src/scoring/profile/profile-compatibility.server.ts` | `evaluateProfileCompatibility` | Espelho servidor | Decisão de compatibilidade para a página de perfis. Espelho gerado da política compartilhada. |
| `functions/src/scoring/profile/profile-engagement-score.ts` | `calculatePublicProfileEngagementScore` | Global e observação | Mídias, vídeos, vistas, pessoas únicas e reações com tetos 20/8/32/24/16. Atividade temporal separada. |
| `functions/src/scoring/signal-relevance.shadow.ts` | `projectSignal` | Observação V1 | Decaimento por idade. Meias-vidas em dias para vista, reação, comentário, retenção e nota de 7/14/30/60/90. |
| `src/app/scoring/community/community-contextual-relevance.ts` | `resolveCommunityCombinedRelevance` | Local | Maior peso por etiqueta compatível. Intenção 4, prática 3, gênero 2. Sem sinal retorna null. |
| `src/app/scoring/profile/discovery-profile-score.utils.ts` | `scoreDiscoveryProfile` | Local | Soma ponderada de nove dimensões e desempate. Sete modos em DISCOVERY_SCORE_PRESETS. |
| `src/app/scoring/profile/profile-compatibility-preview-score.ts` | `calculateProfileCompatibilityPreviewScore` | Prévia local | Intenção, prática, disponibilidade, modo, geografia e prontidão com pesos 28/24/14/10/10/14. |
| `src/app/scoring/profile/profile-compatibility.util.ts` | `evaluateProfileCompatibility` | Origem compartilhada | Compatibilidade obrigatória replicada no servidor. A cópia local não autoriza leitura. |
| `src/app/scoring/profile/profile-contextual-compatibility-score.ts` | `calculateProfileContextualCompatibilityScore` | Local | 70% de compatibilidade canônica e 30% de preferência quando combinadas, limitado a 0–1. |
| `src/app/scoring/profile/profile-preference-affinity-score.ts` | `calculateProfilePreferenceAffinityScore` | Local | Fração de preferências atendidas. Valor neutro 0,5 quando inativo. |
| `functions/src/media/application/media-audience-score.ts` | `*` | Adaptador | Reexportação de mídia para consumidores anteriores à centralização. |
| `functions/src/media/application/media-engagement-score.ts` | `*` | Adaptador | Reexportação de mídia para consumidores anteriores à centralização. |
| `functions/src/media/application/media-trend-score-shadow.policy.ts` | `*` | Adaptador | Reexportação de mídia para consumidores anteriores à centralização. |
| `functions/src/media/application/video-audience-score.ts` | `*` | Adaptador | Reexportação de mídia para consumidores anteriores à centralização. |
| `functions/src/media/application/video-retention-score.ts` | `*` | Adaptador | Reexportação de mídia para consumidores anteriores à centralização. |
| `functions/src/community-boost/community-boost-selection.service.ts` | `selectCommunityBoostSponsoredPlacementWithDiagnostics` | Comercial | Campanhas de comunidade por déficit de entrega em milésimos de centavo, desempate por ID e rotação por pessoa. |
| `functions/src/promotion-boost/photo-promotion-selection.service.ts` | `selectPhotoPromotionPlacement` | Comercial | Campanhas de foto por menor entrega diária e chave. Revalida a foto antes da reserva. |
| `functions/src/promotion-boost/video-promotion-calibration.policy.ts` | `VIDEO_PROMOTION_RUNTIME_ENABLEMENT` | Calibração V1 | Ativação de promoção de vídeo desabilitada no código auditado. |
| `src/app/core/services/places/hot-places.service.ts` | `HotPlacesService` | Leitor regional | Consulta metrics.score em ordem decrescente. Origem da escrita ainda a confirmar. |

## Produção, leitura e reversão

- **Perfis.** public-profile-media-metrics.ts chama o cálculo de engajamento.
  get-public-profiles-page.handler.ts aplica a compatibilidade no servidor.
  As consultas usam geohash, apelido normalizado ou atualização conforme o modo.
  A ordenação Angular soma os pesos do modo e o desempate apenas sobre os itens
  recebidos. O total local não é uma porcentagem nem uma chave de paginação.
  No modo all, os pesos de qualidade, mídia, distância, região, recência,
  papel, presença, compatibilidade e engajamento são 18/14/14/12/14/8/6/10/6.
  O desempate pesa 0,1. Manter o espelho e o teste de paridade
  check-discovery-compatibility-mirror.mjs enquanto houver dois ambientes.
- **Comunidades.** community-ranking-sync.policy.ts consome V2 e V3.
  community-discovery-ranking-mode.policy.ts seleciona o campo usado por
  get-community-discovery-page.handler.ts. Os índices de community_discovery_index
  cobrem rankingCandidate.discoveryScore, discoveryScore e rankScore.
  Preservar a alternativa V2 quando pronta e o campo legado em caso contrário.
  Retirar rankScore somente com prova de migração, cobertura de índices,
  equivalência de paginação e reversão exercitada.
- **Fotos e vídeos.** Os índices de public_photos e public_videos incluem
  score. A [política de mídia](README.md) descreve composição, normalização
  e bloqueio por segurança ausente. Os cinco módulos em media/application
  apenas encaminham a implementação homônima. Migrar importadores, provar
  ausência de consumidores e repetir os testes de equivalência antes de
  remover qualquer um deles. Preservar as verificações de mídia e tendência.
- **Publicações.** A [auditoria de origem](README.md#r1647--auditoria-de-saída-de-integridade-e-escala)
  separa a postagem no mural das projeções e da timeline de mídia.
  Não atribuir score independente às cópias. A prova entre domínios fica na R2.
- **Comercial.** get-community-boost-placement e get-photo-promotion-placement
  têm fluxos separados da classificação orgânica. Preservar elegibilidade,
  controle de frequência, cobrança no backend e moderação. A seleção por
  campanha não altera os pesos orgânicos. Não inferir venda ou entrega efetiva
  a partir da existência de código. Não habilitar vídeo por analogia.
- **Lugares.** O índice de regional_hot_places contém metrics.score.
  HotPlacesService filtra e ordena a projeção. Identificar o produtor
  operacional antes de classificar a fórmula ou substituir o campo.

## Cobertura e manutenção

Executar `node --test scripts/quality/check-scoring-inventory.test.mjs` na raiz.
A tabela acima alimenta o teste. Registrar cada novo módulo e sua entrada
exportada na mesma alteração. O teste verifica caminhos, duplicidade de
registro, presença das declarações e reexportações simples. Não reconhece
fórmulas equivalentes escritas de formas distintas nem valida pesos comerciais.
Para a próxima etapa, rastrear importadores diretos e indiretos, inclusive
testes, e documentar o produtor regional. Manter as políticas existentes
até demonstrar equivalência e reversão. Para desfazer R1.7.1, retirar juntos
o passo do CI e o teste, restaurando a documentação anterior sem alterar
as políticas nem os consumidores.
