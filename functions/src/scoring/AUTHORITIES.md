# R1.7.1 — Autoridades de pontuação

Base examinada em [fb435ba8](https://github.com/entretenimento-sexual/entretenimento/commit/fb435ba8992f5e795f35656997e111aea06d366a).
Cada linha identifica um módulo e uma entrada representativa. A cobertura
automática inclui os dois diretórios de scoring, exceto testes e declarações.
As linhas externas identificam dependências conhecidas. O fechamento da R1.7 abaixo registra
o alcance da revisão estática e seus limites. Sem versão expressa, vale o código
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
| `functions/src/scoring/profile/author-credit.policy.ts` | `incrementalCredit` | Observação | Composição incremental por participante com avaliações e respostas elegíveis. Sem publicação no perfil. |
| `functions/src/scoring/profile/author-rating-credit.policy.ts` | `calculateAuthorRatingCredit` | Observação | Notas inteiras 1–5 por avaliador. Curva u/(u+5) por tipo de mídia, fator 0,84 e arredondamento final. |
| `functions/src/scoring/profile/author-rating-decay.shadow.ts` | `projectRatingDecay` | Observação | Compara três curvas por voto com parcelas fixas por avaliador. Apenas ensaio R2.19. |
| `functions/src/scoring/profile/profile-compatibility.server.ts` | `evaluateProfileCompatibility` | Espelho servidor | Decisão de compatibilidade para a página de perfis. Espelho gerado da política compartilhada. |
| `functions/src/scoring/profile/profile-engagement-score.ts` | `calculatePublicProfileEngagementScore` | Global e observação | Mídias, vídeos, vistas, pessoas únicas e reações com tetos 20/8/32/24/16. Atividade temporal separada. |
| `functions/src/scoring/signal-relevance.shadow.ts` | `projectSignal` | Observação V1 | Decaimento por idade. Meias-vidas em dias para vista, reação, comentário, retenção e nota de 7/14/30/60/90. |
| `src/app/scoring/community/community-contextual-relevance.ts` | `resolveCommunityCombinedRelevance` | Local | Maior peso por etiqueta compatível. Intenção 4, prática 3, gênero 2. Sem sinal retorna null. |
| `src/app/scoring/profile/discovery-profile-score.utils.ts` | `scoreDiscoveryProfile` | Local | Soma ponderada de nove dimensões e desempate. Sete modos em DISCOVERY_SCORE_PRESETS. |
| `src/app/scoring/profile/profile-compatibility-preview-score.ts` | `calculateProfileCompatibilityPreviewScore` | Prévia local | Intenção, prática, disponibilidade, modo, geografia e prontidão com pesos 28/24/14/10/10/14. |
| `src/app/scoring/profile/profile-compatibility.util.ts` | `evaluateProfileCompatibility` | Origem compartilhada | Compatibilidade obrigatória replicada no servidor. A cópia local não autoriza leitura. |
| `src/app/scoring/profile/profile-contextual-compatibility-score.ts` | `calculateProfileContextualCompatibilityScore` | Local | 70% de compatibilidade canônica e 30% de preferência quando combinadas, limitado a 0–1. |
| `src/app/scoring/profile/profile-preference-affinity-score.ts` | `calculateProfilePreferenceAffinityScore` | Local | Fração de preferências atendidas. Valor neutro 0,5 quando inativo. |
| `functions/src/community-boost/community-boost-selection.service.ts` | `selectCommunityBoostSponsoredPlacementWithDiagnostics` | Comercial | Campanhas de comunidade por déficit de entrega em milésimos de centavo, desempate por ID e rotação por pessoa. |
| `functions/src/promotion-boost/photo-promotion-selection.service.ts` | `selectPhotoPromotionPlacement` | Comercial | Campanhas de foto por menor entrega diária e chave. Revalida a foto antes da reserva. |
| `functions/src/promotion-boost/video-promotion-calibration.policy.ts` | `VIDEO_PROMOTION_RUNTIME_ENABLEMENT` | Calibração V1 | Ativação de promoção de vídeo desabilitada no código auditado. |
| `src/app/core/services/places/hot-places.service.ts` | `HotPlacesService` | Leitor regional | Consulta metrics.score em ordem decrescente. Seed do emulador confirmado. Escrita operacional sem evidência. |

## Produção, leitura e reversão

- **Perfis.** public-profile-media-metrics.ts chama o cálculo de engajamento.
  get-public-profiles-page.handler.ts calcula a decisão bilateral no servidor.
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
  e bloqueio por segurança ausente. As cinco políticas de mídia são importadas
  diretamente do núcleo. Preservar as verificações de mídia e tendência.
- **Publicações.** A [auditoria de origem](README.md#r1647--auditoria-de-saída-de-integridade-e-escala)
  separa a postagem no mural das projeções e da timeline de mídia.
  Não atribuir score independente às cópias. A prova entre domínios fica na R2.
- **Comercial.** get-community-boost-placement e get-photo-promotion-placement
  têm fluxos separados da classificação orgânica. Preservar elegibilidade,
  controle de frequência, cobrança no backend e moderação. A seleção por
  campanha não altera os pesos orgânicos. Não inferir venda ou entrega efetiva
  a partir da existência de código. Não habilitar vídeo por analogia.
- **Lugares.** O índice de regional_hot_places contém metrics.score.
  HotPlacesService filtra e ordena a projeção. Ver a análise da escrita abaixo.

## Cobertura e manutenção

Executar `node --test scripts/quality/check-scoring-inventory.test.mjs` na raiz.
A tabela acima alimenta o teste. Registrar cada novo módulo e sua entrada
exportada na mesma alteração. O teste verifica caminhos, duplicidade de
registro, presença das declarações e retorno dos adaptadores retirados. Não reconhece
fórmulas equivalentes escritas de formas distintas nem valida pesos comerciais.
Manter as políticas existentes
até demonstrar equivalência e reversão. Para desfazer R1.7.1, retirar juntos
o passo do CI e o teste, restaurando a documentação anterior sem alterar
as políticas nem os consumidores.

## R1.7.2 — Consumidores e dependências externas

Base [c2d3913a](https://github.com/entretenimento-sexual/entretenimento/commit/c2d3913a2639f96d222b5d638af934c4af150065).
O levantamento abaixo considera os 331 arquivos TypeScript em functions/src/media
e a entrada functions/src/index.ts. Cada par de arquivos conta uma vez por
adaptador. Um mesmo consumidor pode usar duas políticas. As colunas indiretas
incluem testes e excluem quem já importa diretamente o adaptador.

| Adaptador em media/application | Diretos fora dos testes | Testes diretos | Indiretos nesse recorte |
| --- | ---: | ---: | ---: |
| media-audience-score | 1 | 1 | 3 |
| media-engagement-score | 10 | 1 | 7 |
| media-trend-score-shadow.policy | 1 | 1 | 10 |
| video-audience-score | 2 | 1 | 4 |
| video-retention-score | 2 | 1 | 4 |

- Audiência de foto passa por record-photo-view.handler e pelo orquestrador
  da visualização. O teste media-engagement-score.test usa também a audiência.
- Engajamento atende comentários, avaliações e reações de foto e vídeo,
  registro de vista e retenção de vídeo, denúncia e revisão de denúncia de
  vídeo. O teste media-engagement-score.test usa a mesma entrada.
- Tendência chega a comentários e reações pelo serviço de observação.
  media-trend-score-shadow.policy.test cobre o adaptador. Preservar OBSERVE_ONLY.
- Audiência e retenção de vídeo compartilham record-video-view.handler e
  record-video-retention.handler. Cada política tem seu teste homônimo.

Os cinco caminhos chegam a functions/src/index.ts pelo índice de mídia.
O grafo inclui referências de tipo e reexportações. A existência de um
caminho indica dependência estática, sem provar que uma função foi executada.

### Lugares em destaque

[HotPlacesService](../../../src/app/core/services/places/hot-places.service.ts)
consulta regional_hot_places por metrics.score decrescente com mínimo padrão 1.
[O widget](../../../src/app/dashboard/hot-places/hot-places-widget/hot-places-widget.component.ts)
injeta esse serviço. As [regras](../../../firestore-rules/regional_hot_places.rules)
exigem administrador e carga válida para criação e atualização pelo cliente.
A faixa aceita é de 0 a 100.000. Isso não identifica quem grava via Admin SDK.

O [seed](../../../scripts/dev/seed-regional-hot-places.mjs) exige
FIRESTORE_EMULATOR_HOST e usa valores fixos, inclusive 99 para o exemplo
oculto. Não há evidência suficiente para atribuir uma fórmula ou produtor
de produção. Preservar campo, índice, filtros e controle de acesso.

### Leitura do Quality Gate

O teste de inventário usa o pré-processador TypeScript nos arquivos rastreados
em src, functions/src e scripts. O log SCORING-R1.7.2 registra para cada módulo
os importadores diretos, testes, totais indiretos e um exemplo de cadeia.
O alcance maior pode gerar totais diferentes da tabela acima. O levantamento
de referências regionais procura o nome literal da coleção, incluindo textos
de teste e comentários. Caminhos montados dinamicamente, consumidores externos
e operações manuais exigem verificação separada.

**Decisão na R1.7.2.** Manter os cinco adaptadores. Começar pela audiência de foto,
migrando o handler e o teste para a mesma função canônica após conferir o
relatório completo e as auditorias de fronteira. Só remover a reexportação
com zero consumidores, regressão aprovada e reversão disponível. Para desfazer
R1.7.2, restaurar o teste e a documentação da base e retirar apenas o módulo
de rastreamento adicionado nesta etapa. Nenhuma fórmula ou política mudou.

## R1.7.3 — Audiência de fotos

O [relatório de fa4c3ab1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50893385829/job/157095071157)
confirmou os dois importadores diretos da reexportação de audiência e três
indiretos. A busca regional encontrou somente o seed e o leitor Angular.
A origem da escrita de produção permanece sem comprovação.

O handler record-photo-view.handler.ts e o teste media-engagement-score.test.ts
agora importam calculateMediaViewScore diretamente de scoring/media.
Os pesos 4 e 6, o limite numérico e a contabilização das visualizações
permanecem iguais. A tabela de R1.7.2 registra a situação anterior.

A R1.7.3 manteve a reexportação enquanto o CI verificava os dois vínculos
diretos com a política. A reversão conjunta está descrita na R1.7.4.

## R1.7.4 — Retirada do adaptador de audiência de fotos

A [auditoria de dependências de 39c96791](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50910902938/job/157155035701)
confirmou ausência de consumidores diretos e indiretos, inclusive nos testes,
no grafo rastreado. O Quality Gate agregado reprovou a R1.7.3 porque a
verificação production-orphans apontou o adaptador como único arquivo de
Functions fora do grafo exportável. Repetir esse commit manteria a falha.
A correção preserva a verificação sem exceções e remove só a reexportação
functions/src/media/application/media-audience-score.ts. O cálculo continua
em scoring/media/media-audience-score.ts. Nenhuma alteração de pesos,
contabilização de eventos, visibilidade ou impulsionamento.

A auditoria de mídia exige a ausência do arquivo e a função canônica.
O inventário inclui o caminho retirado apenas durante a resolução de
dependências para capturar importações que ficariam sem destino. Os vínculos
diretos do handler e do teste com a política continuam obrigatórios.
Para reverter sem reintroduzir um órfão, restaurar na mesma alteração a
reexportação, seus dois consumidores, o inventário e as verificações de
fa4c3ab1. Não usar 39c96791 isoladamente como ponto de reversão.

Na R1.7.4 restaram os adaptadores de engajamento, tendência, audiência de vídeo e
retenção de vídeo. Rastrear os consumidores da tendência antes de migrar
o serviço de observação e o teste. Se forem os últimos consumidores,
retirar a reexportação no mesmo commit para evitar outro órfão. Preservar
OBSERVE_ONLY.

## R1.7.5 — Tendência de mídia em observação

O [grafo de 1e6362f4](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50915391113/job/157170403773)
registrou um serviço e um teste como consumidores diretos do adaptador de
tendência, mais dez consumidores indiretos. O serviço de observação e o teste
da política passaram a importar scoring/media/media-trend-score-shadow.policy
diretamente. A reexportação em media/application foi retirada na mesma alteração.

Enquanto vigorar OBSERVE_ONLY, o inventário exige exatamente esses dois
importadores diretos da política e rejeita a restauração do arquivo ou
importações do caminho retirado. A auditoria de tendência preserva a janela
de 24 horas e a emissão de telemetria. Não há mudança em pesos, descoberta,
ranking, notificações, persistência ou impulsionamento.

Na R1.7.5 restaram engajamento, audiência de vídeo e retenção de vídeo. Os dois últimos
compartilham os handlers de vista e retenção. Conferir o grafo e os testes
individuais antes de migrá-los. Para reverter a R1.7.5, restaurar em conjunto
o adaptador, os dois imports, as verificações e o inventário da base 1e6362f4.

## R1.7.6 — Audiência e retenção de vídeo

O [grafo de f54f4bb2](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50925970148/job/157206087937)
identificou os mesmos dois consumidores de execução para cada reexportação,
mais um teste direto por política e quatro dependências indiretas por módulo.

record-video-view.handler.ts e record-video-retention.handler.ts passaram a
importar ambas as políticas diretamente de scoring/media. Cada teste de vídeo
passou a consumir sua política nesse mesmo diretório. As duas reexportações
foram retiradas na mesma alteração. A tabela da R1.7.2 é histórica.

O inventário exige os seis vínculos diretos e rejeita arquivos restaurados
ou imports sem destino nos caminhos aposentados. A auditoria de mídia exige
as funções canônicas. As fórmulas, a janela de contabilização, as verificações
de acesso e o tratamento de erros foram preservados. Nenhuma mudança em
OBSERVE_ONLY, preço ou impulsionamento.

Na R1.7.6 restou o engajamento de mídia. Para reverter a R1.7.6, restaurar
as duas reexportações, os quatro arquivos consumidores, as verificações e
a documentação da base f54f4bb2 em conjunto.

## R1.7.7 — Engajamento de mídia

O [grafo completo de 3fc6ece9](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50930726071/job/157222114722)
encontrou onze consumidores diretos de execução, dois testes e dez importadores
indiretos do adaptador. O recorte da R1.7.2 não incluía a anonimização de
publicações no ciclo de vida da conta nem o teste interno do núcleo.

Os handlers de comentários, avaliações, reações, visualização e retenção de
vídeo, denúncia e revisão, além da anonimização, usam a política canônica
diretamente. O teste da aplicação também usa o núcleo. O teste do núcleo
já importava a política e deixou de importar a reexportação para comparar
a identidade da função. Em seu lugar, verifica duas saídas completas medidas
na base, com engajamento 69 e ranking 78 para foto e 74 para vídeo.

Os cinco arquivos de reexportação de mídia foram retirados. O inventário
verifica os treze vínculos diretos de engajamento, rejeita os cinco caminhos
retirados e identifica arquivos com nomes de políticas do núcleo em
media/application. A cobertura é estática. Não comprova a ausência de
fórmulas equivalentes com outro nome em outros domínios.

Não houve mudança de pesos, acesso, anonimização, persistência, impulsionamento
ou OBSERVE_ONLY. Para reverter esta etapa, restaurar juntos a reexportação
de engajamento, os treze consumidores, as duas auditorias e a documentação
da base 3fc6ece9. Preservar as retiradas anteriores.

## R1.7.8 — Perfil e Descoberta

A [base 02d28e0c](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50934820884/job/157235975363)
permite distinguir três decisões. A auditoria do inventário confere os
importadores diretos de sete políticas do perfil, excluindo os arquivos de
teste. Mudanças de consumidor exigem revisar a lista no mesmo commit.

### Engajamento global

[O cálculo do perfil](profile/profile-engagement-score.ts) recebe agregados
de public-profile-media-metrics, record-photo-view e record-video-view.
A soma arredondada usa mídia até 10 itens, vídeo até 4 e log10 de contagem
mais um para vistas, pessoas únicas e reações. Os divisores logarítmicos são
4, 4 e 3. Os tetos respectivos dos cinco termos são 20, 8, 32, 24 e 16.
O parâmetro photosCount não produz um sexto termo. A fórmula não lê o plano.

[A página do servidor](../discovery/get-public-profiles-page.handler.ts)
serializa engagementScore de 0 a 100 ou null. A ordenação local divide os
pontos válidos por 100 e usa zero se ausentes ou inválidos. Um ponto de
engajamento vale 0,01 antes da ponderação. Fotos e vídeos também influenciam
qualidade e mídia localmente. Essa sobreposição de sinais merece calibração,
sem concluir que houve duas gravações do mesmo evento.

### Compatibilidade e entrega

O backend usa profile-compatibility.server.ts, espelho da política pura
[do cliente](../../../src/app/scoring/profile/profile-compatibility.util.ts).
A comparação integral após o cabeçalho passou. Manter ambos enquanto os
ambientes exigirem o espelho. A prévia de preferências tem pesos próprios
e só serve à prévia. Não usar seu resultado como autorização de leitura.

Na consulta padrão por atualização, o modo compatible exige compatibilityReady.
O backend calcula a reciprocidade com dados privados e devolve a decisão,
a nota e um motivo resumido. O filtro viewerCompatibilityAllowed === true
limita candidatos à sugestão opcional, mas o retorno de items usa finalizedItems.
Portanto, esta leitura do código não garante que todo cartão incompatível
seja excluído antes da resposta. A filtragem de exibição no Angular não
constitui um controle de acesso. Verificar separadamente a resposta da API
no emulador, inclusive paginação, busca por apelido e proximidade. Usar
dados sintéticos e distinguir recomendações de histórico autorizado.

[O enriquecimento](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts)
prioriza a decisão do servidor. O filtro de preferências rejeita uma negativa
explícita por reciprocal_mismatch. Na ausência da decisão existem caminhos
locais de compatibilidade. A afinidade combina 70% de compatibilidade e 30%
de preferência. A normalização de compatibilidade aparece em
profile-contextual-compatibility-score e discovery-profile-score.utils.
Ambas aceitam fração e percentual, com 1 interpretado como fração inteira.
Antes de unificar essas rotinas, testar os limites e preservar a escala
distinta de engagementScore.

### Ordenação e comércio

O cliente pontua somente os candidatos recebidos e elegíveis. O total local
não altera o cursor global. Sugestões podem reordenar grupos com diferença
de até dois pontos. No modo geral, interesse pendente e visitas recentes
também afetam a posição. O bônus de visita decai de até três posições
durante 24 horas. É uma regra de histórico local.

A pontuação de role usa vip 1, premium 0,86, basic 0,68, free 0,42 e
visitante 0,20. O papel do candidato já diferencia a ordenação. Não deduzir
pagamento vigente pelo valor desse campo. Para o mesmo cartão sintético,
a troca de free para vip produziu os deltas locais abaixo.

| Modo | Peso de role | Diferença em pontos |
| --- | ---: | ---: |
| all | 8 | 4,64 |
| online | 6 | 3,48 |
| nearby, region, recent, trending | 5 | 2,90 |
| compatible | 4 | 2,32 |

Os campos sintéticos sponsored, campaignId e boost não modificaram a função
local nos sete modos. Essa prova não cobre faturamento nem entrega de campanha.
As políticas de promoção continuam separadas. Os testes de cartões exercitam
a negativa do servidor em all e compatible com papel vip e engajamento máximo.
Nenhum peso, permissão, índice ou código de execução foi alterado. Reverter
apenas os testes e registros desta etapa para restaurar a base.

## R1.7.9 — Entrega de cartões antes da filtragem local

O [ensaio bilateral](../../../scripts/tests/bilateral-block-two-sessions.e2e.mjs)
usa o projeto demo e um cliente autenticado separado para respeitar a cota.
O alvo inicialmente compatível é visitado antes da troca de preferência.
O controle continua elegível depois da troca. As respostas são lidas
diretamente das Functions do emulador, sem passar pelo Angular.

O log SCORING-R1.7.9 registra returnedIncompatible, com 1 quando o cartão
marcado como incompatível chegou ao cliente e 0 quando não chegou. Avaliar
separadamente all, compatible, nickname, nearby e historyHydration. O último
usa uma referência obtida pelo histórico privado de prévia e a consulta por
UIDs que revalida os cartões. Não implica ativação do histórico em produção.
A presença de um cartão no histórico não autoriza sua recomendação.

O teste verifica dois cursores com empate no horário, ausência de duplicação,
controle positivo, motivo resumido e ausência dos campos privados examinados.
Os dez cenários de bloqueio usam documentos sintéticos em cada sentido.
As operações reais de bloquear e desbloquear já são exercitadas no mesmo
ensaio. Verificar ainda duas tentativas de registrar visita sob bloqueio
e a revalidação após retirar o bloqueio. Não registrar dados dos cartões.

A aprovação do ensaio confirma a execução das verificações. A decisão sobre
entrega depende dos valores observados. Se um cartão rejeitado chegar nas
recomendações, revisar o filtro antes de preencher a página e preservar o
cursor do último candidato examinado. Atualizar as expectativas históricas
que hoje verificam o marcador de incompatibilidade em cartões devolvidos.
Separar a política de histórico, busca e recomendação antes de qualquer
mudança. Para reverter, retirar apenas o cenário e os registros da R1.7.9.

### R1.7.9.1 — Conversão de horário na paginação

Na [primeira execução](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50943604865)
a segunda página do modo geral voltou vazia. O conversor compartilhado da
descoberta tentava Number antes de toMillis. A representação ordenável do
Timestamp podia passar como um número válido em outra unidade. O cursor
voltava ao Firestore por Timestamp.fromMillis com o valor incorreto.

Dar precedência a toMillis preserva a unidade dos horários de cartões e do
cursor. Manter o caminho numérico para datas e épocas legadas. O ensaio usa
empate exato em milissegundos e não certifica precisão abaixo de um milissegundo.
Não houve alteração da política de compatibilidade ou dos critérios de
bloqueio. Para reverter a correção de horários, restaurar o conversor e os
testes da base fd61d6a8, ciente da falha de continuidade.

## R1.7.10 — Compatibilidade antes da paginação

O [ensaio de 42a3a0e1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50951178974/job/157290674962)
confirmou que o alvo recusado chegava nas cinco consultas. A listagem geral,
o modo compatível, o prefixo de apelido e a proximidade agora exigem
viewerCompatibilityAllowed igual a true e excluem o próprio visitante.
A decisão continua em evaluateProfileCompatibility. Preservar as regras
atuais para dados insuficientes. Plano, promoção e afinidade não dão acesso.

Manter assertInteractionAccess antes da quota. O primeiro lote com cartões
visíveis lê o visitante após a verificação de bloqueios e valida a conta
com assertPlatformAccountAccessData. Reutilizar essa leitura na seleção.
Se houver mais lotes, revalidar uma vez na saída com os donos já lidos.
Nesse caso há no máximo uma leitura adicional do visitante por chamada.
Manter o limite de quatro vezes o tamanho da página, até 480. Uma página
cheia continua do último cartão selecionado. Ao atingir o limite sem
preencher a página, continuar do último registro examinado. Uma mudança de
preferência durante a leitura pode encurtar a resposta na validação final.
Apelido e proximidade filtram antes do corte dentro da janela já consultada.

A consulta explícita por UIDs continua com lifecycle, bloqueios bilaterais
e sinal de compatibilidade. Ela pode devolver um cartão incompatível e
não comprova vínculo com o histórico. Auditar os consumidores na R1.7.11.
O ensaio exige zero entregas incompatíveis nas quatro consultas de descoberta
e uma na hidratação após a troca de preferência, salvo bloqueio.
Não há mudança de fórmula, peso, espelho, adaptador ou política comercial.
Reverter em conjunto o handler e os testes desta etapa para 42a3a0e1
restauraria a exposição documentada.

## R1.7.11 — Consultas por UID

O [ensaio de 439ba8b1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50960723772/job/157322218361)
validou os 16 tipos, a troca de preferência, dois cursores e dez bloqueios.
A consulta por UID devolveu o cartão incompatível com sinal negativo.
O cenário usa uma visita legítima. O código da função não exige essa visita.

### Contratos de leitura

- getPublicProfilesPage exige App Check conforme configuração e
  assertInteractionAccess. Para IDs válidos, normaliza e deduplica até 50,
  cobra uma unidade por 25 e prioriza a consulta pontual sobre os modos.
  Serializa a projeção, verifica a conta dona, bloqueios bilaterais e o
  visitante. Entrega o sinal de compatibilidade sem exigir resultado positivo.
  Não verifica amizade nem histórico. Sem IDs válidos segue para a listagem
  filtrada. Revisar a ambiguidade de pedidos mistos antes de alterar o contrato.
- PublicProfileReadBoundaryService compartilha requisições em andamento por
  sessão. DiscoveryPublicProfilesRepository limita a resposta aos IDs pedidos,
  rejeita hideFromDiscovery e hideFromOnline e interrompe a leitura na troca
  de usuário ou invalidação. Essas verificações locais não autorizam acesso.
- DiscoveryPublicProfilesFacade repõe até 24 amigos ausentes. A preferência
  unilateral só ordena cartões já presentes. A seleção Visitados começa vazia
  e confere sessão, validade e pertinência à lista. O histórico efêmero tem
  até 24 entradas por 24 horas. A prévia persistente admite consulta de até
  50 e exige estado pronto. O repositório de visitas revalida exposição e
  bloqueios na gravação. Uma entrada de histórico não concede acesso.
- PublicProfileDiscoveryService.getPublicProfileByUid$ observa diretamente
  o documento. Em firestore-rules/public_profiles_next.rules, list é negado.
  O get exige acesso social adulto, exposição bilateral e lifecycle. Para
  terceiros também verifica campos privados, localização e texto. Não há
  decisão de compatibilidade recíproca nessa regra. A leitura direta do
  documento não equivale à resposta sanitizada da função.

### Verificação e limites

O inventário de scoring registra no Quality Gate as referências literais
em src, chamadas de métodos e importadores diretos dos três serviços.
Os registros SCORING-R1.7.11 contêm caminhos de código, sem dados de usuários.
Uma referência pode ser escrita, comentário ou outro método de mesmo nome.
Caminhos dinâmicos e clientes externos exigem revisão separada. Não inferir
que todo acesso pontual seja recomendação ou que conhecer o UID prove vínculo.

Na próxima etapa, testar separadamente amigos incompatíveis, visitados antes
da troca de preferência, sessões trocadas e bloqueios. Não aceitar uma origem
declarada pelo cliente como prova. Revisar as leituras diretas antes de mudar
Rules para preservar perfil visitado, chat e edição pelo titular.
Nenhuma mudança de acesso, score, booster ou persistência nesta auditoria.
Não foram removidos adaptadores. Para desfazer, retirar só o inventário de
UID e os registros desta etapa, mantendo os demais controles de scoring.

## R1.7.12 — Reposição de amigos

A reposição de amigos usa readContextualFriends$ com até 24 IDs e o modo
compatible. O filtro Visitados mantém readContextualProfiles$ sem modo.
O método privado readContextualBatch$ compartilha normalização, sessão,
geração e cancelamento. A chave de requisições em curso já inclui o pedido
completo, portanto as duas consultas não compartilham uma resposta.

Em getPublicProfilesPage, a combinação de uids com qualquer modo restringe
a resposta. Depois da validação de exposição e bloqueios, aplicar
filterDiscoveryRecommendations e excluir hideFromDiscovery e hideFromOnline.
IDs inválidos nessa combinação não iniciam uma listagem. O cliente também
exige decisão positiva para recomendações quando recebe uma resposta antiga.
A seleção dos IDs de amigos continua na fachada. O modo não atesta vínculo.
A consulta pontual sem modo continua disponível a outros consumidores e
pode devolver incompatíveis. A leitura direta por Rules permanece inalterada.

O ensaio bilateral usa amigos antes e depois de uma alteração de preferência,
verifica bloqueio e compara recomendações e Visitados para os mesmos IDs.
O teste Angular cobre a separação dos pedidos e a troca de sessão.
Sem nova autoridade, cache, adaptação de legado, fórmula ou peso comercial.
Para reverter, restaurar o handler, o repositório e seus testes de 73bcd254.
Isso voltaria a entregar cartões recusados ao Angular na reposição.

## R1.7.18 — Auditoria de saída

Base [f0788966](https://github.com/entretenimento-sexual/entretenimento/commit/f0788966b9c42beeed82fda2277dcbdae289d4ed).
O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51115392607/job/157846468751)
registra 17 módulos do servidor, seis do cliente e quatro entradas externas.
Os 73 vínculos diretos fora dos testes envolvem 45 arquivos consumidores.
Outros 48 vínculos vêm de 28 arquivos de teste. Cada par origem e destino
conta uma vez, inclusive nas referências de tipo. Todos os 27 destinos têm
consumidor direto fora dos testes. Estes números descrevem esta revisão.

| Domínio | Autoridade e consumo verificado | Limite de interpretação |
| --- | --- | --- |
| Perfis | A política global alimenta métricas e registros de visualização. A compatibilidade do servidor decide a entrega nas recomendações. | O enriquecimento local ordena candidatos já recebidos. A prévia usa sua própria finalidade. Nenhum dos dois define o cursor do servidor. |
| Fotos e vídeos | Os handlers e a anonimização importam as políticas do núcleo. Os cinco adaptadores de mídia retirados na R1.7 continuam ausentes. | Tendência e janelas em observação não autorizam exposição. |
| Comunidades | O servidor seleciona a versão e a ordem. O adaptador de apresentação com o mesmo nome da política contextual filtra cartões ocultados e anexa a explicação. | Manter o adaptador permanente. Ele consome a fórmula e preserva a ordem dos cartões restantes. |
| Publicações | A origem e as projeções estão descritas na R1.6.47. | A deduplicação entre mural, mídia, comunidade e autoria precisa de prova integrada na R2. |
| Comercial | As seleções de comunidade e foto chegam aos respectivos handlers de entrega. A calibração de vídeo é consumida pela política de promoção. | Não se certificam venda, cobrança ou ativação de vídeo por este grafo. |
| Lugares | As referências literais a regional_hot_places estão no seed e no leitor. O widget consome o leitor. | A origem produtiva da projeção continua sem comprovação no repositório. Revalidar antes de ativar a escrita. |

### Leitura e entrega

A fronteira de perfis tem sete importadores no cliente. São a consulta de
usuários, os serviços de descoberta e visibilidade, o gateway de proximidade,
a fachada e o repositório de amizades e o repositório da Descoberta.
O teste passa a exigir revisão dessa lista quando um importador entra ou sai.
Os quatro modos de recomendação retornaram zero incompatíveis na massa
sintética. A hidratação histórica devolveu um incompatível previsto. Os dois
cursores, dez verificações de bloqueio e duas recusas de gravação passaram.
Uma leitura por UID não comprova vínculo e não deve abastecer recomendações
sem a decisão de elegibilidade correspondente.

Nas [três réplicas Chromium](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51115393239),
a mesma lista permaneceu montada. Cada réplica registrou uma leitura inicial,
uma no retorno após bloqueio recebido, uma interrompida e uma na nova tentativa.
O cartão de controle voltou e o bloqueado teve zero reaparições.
A verificação usa o contexto padrão de um navegador isolado, sem emulação
de foco. A certificação específica de troca de abas se limita ao Chromium.

### Decisão e reversão

Não foi identificada segunda implementação global nos vínculos revisados.
O teste de inventário passa a rejeitar reexportações ES diretas dos 27 destinos,
inclusive por nomes locais importados. Não detecta fórmulas reescritas, cópias
por atribuição, caminhos dinâmicos ou produtores externos. Revisar esses casos
ao integrar cada evento. Nenhuma política ou adaptação foi retirada nesta etapa.

Com o Quality Gate desta revisão aprovado, encerrar R1.7 para desenvolvimento
e iniciar R2 em OBSERVE_ONLY. A pendência do WebKit permanece para lançamento.
Para reverter a auditoria, restaurar somente as alterações desta etapa no teste
de inventário, neste documento e no roadmap a partir de f0788966. Preservar
as proteções de acesso e os ensaios de navegador já existentes.
