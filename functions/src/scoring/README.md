# Núcleo canônico de scoring

[Roadmap de scoring e critérios de aceite](ROADMAP.md)

## Diretriz permanente

Este diretório é a autoridade de fórmulas de score do backend. Serviços
contabilizam eventos e consomem políticas; não reproduzem seus cálculos.
O frontend apresenta projeções, sem autoridade sobre a pontuação global.
A afinidade local explicativa possui autoridade própria em src/app/scoring,
sem alterar ranking global, persistência ou paginação.
Preservar elegibilidade, privacidade, moderação e limites de segurança.
Compatibilidade individual não equivale à relevância global.

## Inventário e migração

| Política | Autoridade / situação |
| --- | --- |
| Engajamento e ranking de mídia | media/media-engagement-score.ts (R1.1) |
| Audiência de mídia e vídeo | scoring/media (R1.2) |
| Retenção de vídeo | scoring/media (R1.2) |
| Trend score shadow | scoring/media (R1.2); OBSERVE_ONLY |
| Comunidades | scoring/community (V2/V3), src/app/scoring/community (afinidade local); encerramento do escopo R1.3.29 |
| Perfis | Engajamento em scoring/profile e classificação contextual em src/app/scoring/profile (R1.4) |
| Contribuição autoral e visitas | Política experimental pura em profile/profile-contribution.policy.test.ts (R1.5.1) |
| Publicações | Origens mapeadas na R1.6.47, integração entre domínios na R2 |

O [inventário de autoridades](AUTHORITIES.md) separa módulos, adaptadores,
políticas comerciais e lacunas de rastreamento a partir da R1.7.1.

## Política de engajamento de mídia (baseline histórico, sem mudança de modelo)

Autoridade: media/media-engagement-score.ts.
Entrada: contadores de reações, comentários e avaliações e média de
avaliações, além do breakdown de qualidade, segurança, audiência e retenção.
Contadores finitos não negativos são truncados para baixo; média limitada
a 0–5; scores arredondados e limitados a 0–100.

- Peso bruto: 2 × reações + 4 × comentários + 3 × avaliações × média / 5.
- Engajamento: clamp(round(18 × ln(1 + peso bruto)), 0, 100).
- Ranking sem sinais de vídeo: 25% qualidade, 45% engajamento, 30% segurança.
- Ranking com audiência ou retenção: 20% qualidade, 30% engajamento,
  10% audiência, 10% retenção, 30% segurança.
- Segurança não avaliada (null ou ausente): ranking zero.
- Sinais opcionais de vídeo ausentes valem zero na composição de vídeo.

Consumidores de fotos e vídeos importam a política diretamente do núcleo. A contabilização e autorização
de eventos permanecem sob responsabilidade dos serviços existentes.
Testes de regressão e auditorias de autoridade preservam a fórmula.
Não ativar trendScore em ranking, descoberta, notificações ou comércio
durante OBSERVE_ONLY.

## Governança

Alterações de pesos e fórmulas exigem versão explícita da política,
documentação, testes de regressão e calibração autorizada. A migração
R1.1 não altera pesos nem acrescenta versão a contratos persistidos.
Composição futura deve deduplicar eventos, evitar benefício artificial
de autointerações, normalizar contribuições e limitar saturação.
Não adicionar consultas sem justificativa.

## Encerramento R1.7

Inventariar todas as fórmulas, concentrar autoridades no núcleo por domínio,
documentar finalidade, entradas, pesos, normalização, versão, consumidores,
proteções e composição de cada política; eliminar autoridades concorrentes
e dupla contabilização; certificar auditoria automatizada e Quality Gate.

## Audiência, retenção e tendência (R1.2; baseline preservado)

- media/media-audience-score.ts: visualizações contabilizadas × 4 +
  visualizadores únicos × 6; entradas truncadas para inteiros não negativos,
  total limitado a Number.MAX_SAFE_INTEGER. Recência não altera audiência.
- media/video-audience-score.ts: delega o contador à política de mídia;
  audiência normalizada = clamp(round(12 × ln(1 + audiência bruta)), 0, 100).
  O serviço de playback continua responsável pela qualificação dos eventos.
- media/video-retention-score.ts: progresso = round(10000 × playback/duração),
  limitado a 0–10000. Agrega somente a melhora do melhor progresso por viewer;
  conclusão a partir de 9000 pontos. Média percentual = round(total /
  contribuintes / 100); confiança = min(1, contribuintes / 5).
  Retenção = round(média × confiança), limitada a 0–100; taxa de conclusão
  = round(100 × concluintes / contribuintes), ou zero sem contribuintes.
  Identidade e evidência de playback permanecem responsabilidade do serviço.
- media/media-trend-score-shadow.policy.ts: modelo V1, janela de 24 horas.
  Frescor = round(100 / (1 + idade em horas / 24)), ou zero sem timestamps
  válidos; tendência = round(sqrt(engajamento × frescor)), ambos limitados
  a 0–100. Exclusivamente OBSERVE_ONLY: sem ranking, descoberta, notificações,
  comércio ou persistência. Revisão depende da política de evidência existente.

A R1.7.4 retirou a reexportação de audiência de fotos e a R1.7.5 retirou a
de tendência. A R1.7.6 retirou as de audiência e retenção de vídeo.
A R1.7.7 retirou a de engajamento, completando a migração dos cinco
adaptadores de mídia do [inventário](AUTHORITIES.md). Os testes históricos
continuam exercitando os mesmos contratos. A auditoria verifica a origem
da fórmula e rejeita referências ao caminho retirado.

## Comunidades — ranking V2 e candidato V3 (R1.3.1)

Autoridades: community/community-ranking.policy.ts (V2 produtivo) e
community/community-ranking-candidate-v3.policy.ts (V3 shadow-only).
Entradas: comunidade, projeção discovery e instante de cálculo. Scores
arredondados e limitados a 0–100; contadores truncados e limitados a 1 bilhão.
Segurança exige status e moderação ativos, caso contrário discoveryScore zero.

- V2: 25% qualidade, 45% atividade, 30% frescor. Qualidade: descrição
  (0/25/45/60 pontos nos limiares 0/1/40/120 caracteres), avatar e capa HTTPS
  (20 pontos cada). Atividade: 40% membros (saturação 250), 35% posts (500),
  10% mídias (100), 15% densidade (5 posts por membro). Sinais de contagem
  usam ln(1 + min(valor, saturação)) / ln(1 + saturação).
- Frescor V2/V3: 100/90/75/50/25/10 pontos para idade de até 1/7/30/90/180
  dias ou acima de 180; última atividade significativa, atualização, criação
  ou instante atual como fallback, nessa ordem.
- V3: 15% qualidade, 55% atividade, 30% frescor; reutiliza qualidade, frescor
  e segurança V2. Momentum modelo 2: deltas positivos de posts × 4, mídias × 2,
  interações × 1; perdas de membros × 3 para churn. Crescimento de membros
  não gera momentum positivo. Meias-vidas 7 e 30 dias; limite 10000.
- Confiança modelo 1: evidência = momento curto + 20% do médio (limitada
  a 10000), confiança = evidência / (evidência + 18), arredondada a 4 casas.
  Atividade V3 = clamp(round((60 × L(curto,80) + 25 × L(médio,300)) × confiança
  + 15 × L(membros,250) - 20 × L(churn curto,40) - 10 × L(churn médio,150)),
  0, 100), onde L é o sinal logarítmico V2. Sem baseline anterior válido,
  deltas e momentum começam em zero.

Consumidores migrados para imports canônicos; reexportações retiradas em
R1.3.19 e certificadas em R1.3.20; testes históricos preservados. A auditoria de congelamento verifica as autoridades físicas e
mantém OBSERVE_ONLY. Nenhuma promoção V3, alteração de pesos, versão ou
persistência. Políticas auxiliares de ranking e diagnósticos permanecem
pendentes de inventário específico; esta etapa não encerra R1.3.

## Comunidades — afinidade contextual (R1.3.5)

Autoridade local: src/app/scoring/community/community-contextual-relevance.ts.
Baseline histórico sem versão persistida. Entradas: tags do card, catálogo
canônico de tags e preferências explícitas do viewer. Cada tag compatível
contribui com o maior peso entre seus sinais correspondentes: intenção de
relacionamento 4, prática sexual 3, interesse de gênero 2. A soma não é
normalizada a 100; sem correspondências retorna null. Rank de sessão é zero.
O adaptador de descoberta mantém ordem e cursor do backend, ocultação local
e rótulos explicativos. Nenhuma preferência nova é enviada ao backend.
Não há persistência, ordenação local, efeito comercial ou alteração de V2/V3.
Testes históricos permanecem no domínio consumidor. Rank Score Legacy:
criação inicializa rankScore com now; atualização de configurações e trigger
de ranking não o alteram. Inventário dos demais produtores ainda pendente.

## Saneamento contínuo — checklist obrigatório por domínio

Política transversal: [AGENTS.md](../../../AGENTS.md). Centralizar não encerra
a migração: migrar imports, organizar testes, certificar e retirar adaptadores
sem consumidores. Manter comentários de transição e inventário até a retirada.

| Pendência | Destino / justificativa | Condição de retirada ou encerramento | Etapa |
| --- | --- | --- | --- |
| Reexports de mídia (5 arquivos em media/application) | scoring/media; compatibilidade temporária | Imports e auditorias migrados, testes preservados, Quality Gate aprovado | R1.7 (ou antes, em intervenção certificada) |
| Reexports de ranking V2 e V3 em community | scoring/community | Retirados em R1.3.19; Quality Gate 49933108759 aprovado | R1.3.20 |
| Adaptador contextual em community/discovery | Apresentação permanente; fórmula e tipos em src/app/scoring/community | Quatro reexports retirados em R1.3.22; Quality Gate 50035810399 aprovado | R1.3.22 |
| Testes históricos de scoring | Próximos das autoridades canônicas quando viável | Cobertura e execução equivalentes, sem exclusão de testes | Por domínio / R1.7 |
| rankScore legado | Fallback de rollout/rollback; não é score normalizado | Evidência de cutover seguro, ausência de consumidores e autorização de retirada; não remover agora | R1.3.8 / revisão de rollout |

### Rank Score Legacy — evidência identificada

Criação de comunidade em create-community.handler.ts inicializa rankScore com
now. scripts/dev/seed-community-preview.mjs usa valores predefinidos de fixture.
Atualização de configurações e trigger de ranking preservam o campo; scheduler
o mantém como fallback. A política community-discovery-ranking-mode.policy.ts
resolve o campo de ordenação e fallback. Não misturar rankScore com discoveryScore
V2/V3, nem converter fixtures em fórmula de negócio. Rastreamento complementado em R1.3.28; preservar o contrato legado até
cutover seguro, auditoria de consumidores e autorização de retirada.

### Critério de encerramento

- [ ] Inventário de produtores, consumidores, fórmulas, versões e auditorias.
- [ ] Imports canônicos e ausência de implementações concorrentes.
- [ ] Adaptadores temporários identificados, com condição de retirada.
- [ ] Testes preservados e organizados; Quality Gate aprovado.
- [ ] Fallbacks ativos e pendências remanescentes documentados.

Este checklist deve ser aplicado a cada domínio, inclusive perfis, autoria,
visitas e publicações. Não declarar 100% de centralização ou limpeza antes da
auditoria final R1.7. Certificações específicas de navegador são registradas
separadamente e não são substituídas pelo Quality Gate agregado.

### R1.3.10 — Migração de consumidores produtivos comunitários

Os consumidores community-discovery-ranking-mode.policy.ts,
community-ranking-rollout.policy.ts, community-ranking-sync.policy.ts,
community-ranking-v3-promotion-evidence.policy.ts e run-community-ranking.schedule.ts
passam a importar diretamente as políticas de scoring/community. A alteração
se limita aos caminhos de import: fórmulas, contratos e versões permanecem.
As reexportações anteriores são mantidas nesta etapa para compatibilidade
com consumidores ainda não inventariados e testes históricos. Próxima etapa:
certificar os imports migrados, inventariar as referências restantes e organizar
os testes antes de autorizar a retirada das reexportações. Não considerar
esta lista exaustiva nem retirar arquivos com consumidores não verificados.

### R1.3.12 — Organização dos testes unitários de ranking comunitário

Os três arquivos de testes puros de ranking V2, V3 e migração de momentum V3
foram realocados de functions/src/community/ para functions/src/scoring/community/.
Todos os 18 casos e suas assertions foram preservados; somente o comentário
de caminho foi atualizado quando existente. Imports relativos agora resolvem
diretamente as políticas canônicas. O runner recursivo exige os três artefatos
compilados no destino e rejeita a presença duplicada no caminho anterior.
A certificação CI deve confirmar execução equivalente. Testes de integração,
rollout e projeções permanecem em seus domínios. Reexports produtivos ainda
mantidos até inventário exaustivo e certificação da retirada. Não remover
fallback rankScore nem alterar OBSERVE_ONLY nesta intervenção.

### R1.3.14 — Referências residuais dos testes comunitários

Migrados 10 imports legados em 6 arquivos de testes de descoberta,
rollout, sincronização, evidência de promoção, custo e readiness:
- community-discovery-ranking-mode.policy.test.ts
- community-ranking-rollout.policy.test.ts
- community-ranking-sync.policy.test.ts
- community-ranking-v3-promotion-evidence.policy.test.ts
- community-ranking-runtime-cost.policy.test.ts
- community-ranking-shadow-readiness.policy.test.ts

Somente os caminhos de import foram alterados; testes e assertions preservados.
As reexportações permanecem até aprovação do Quality Gate e verificação
exaustiva dos demais consumidores, incluindo scripts de qualidade. A busca
indexada remota não comprovou ausência de referências; não tratar o inventário
atual como exaustivo. Preservar rankScore, rollback e OBSERVE_ONLY.

### R1.3.16 — Inventário integral de referências antes da retirada

Quality Gate 49923093928 (6317e65c) aprovado. A busca indexada remota não
permite concluir ausência de consumidores: a árvore contém 3727 blobs.
A auditoria check-community-calibration-freeze.mjs passa a emitir a lista
ordenada de arquivos rastreados com os nomes das duas políticas (git grep
literal, excluindo binários), incluindo scripts, testes e documentação.
Revisar as ocorrências e resolução de imports, inclusive indiretos/dinâmicos,
antes da exclusão. O inventário é diagnóstico, não prova automática de ausência
nem autorização de retirada. As duas reexportações seguem preservadas até
revisão da evidência. Nenhuma alteração de fórmula ou contrato.

### R1.3.18 — Consumidores adicionais e auditoria de autoridade

Quality Gates 49925775123 e 49928300169 aprovados em 466ce278.
Inventário CI retornou 25 arquivos com referências textuais. Migrados quatro
imports em três consumidores produtivos adicionais:
- community-ranking-shadow-readiness.policy.ts
- community-ranking-v3-acceptance.policy.ts
- inspect-community-ranking-readiness.handler.ts
A auditoria de autoridade passa a inspecionar as implementações reais em
scoring/community, não as reexportações. A proteção de imports inclui os
três consumidores adicionais. Reexports preservados até nova certificação
e revisão integral das ocorrências restantes, inclusive referências indiretas.
Sem alteração de fórmulas, testes, versões ou rollback.

### R1.3.19 — Retirada das reexportações órfãs

Quality Gate 49931039269 reprovado em angular_tests e angular_build: a
auditoria production-orphans identificou as duas reexportações de ranking
fora do grafo exportável após a migração dos consumidores. Inventário de
25 arquivos e migrações anteriores sustentam a retirada; nenhum teste ou
fórmula removido. A auditoria de congelamento agora exige ausência dos
dois caminhos legados e mantém verificação das autoridades canônicas.
A imagem estática sem referência textual já aparecia no Quality Gate
aprovado 49928300169; permanece fora desta intervenção. Nova certificação
necessária para concluir a retirada. Preservados rankScore e OBSERVE_ONLY.

### R1.3.20 — Certificação da retirada comunitária (16/12/2026)

Quality Gate 49933108759, head ef1e4af1d7c6a10351389b8b459455ac6b7c3bb6:
success. Árvore completa confirma ausência dos dois caminhos antigos e
presença das autoridades V2/V3 e dos três arquivos de testes canônicos.
Inventário textual caiu de 25 para 23 arquivos; production-orphans não
identifica Functions órfãs; community-calibration-freeze aprovado.
A certificação agregada não substitui a revisão exaustiva de consumidores
nem a comparação individual de execução dos 18 casos históricos.

Checklist específico:
- [x] Retirada das duas reexportações e certificação agregada.
- [x] Autoridades V2/V3 e arquivos de testes canônicos presentes.
- [x] OBSERVE_ONLY preservado pela auditoria de congelamento.
- [ ] Inventário residual de produtores, consumidores e políticas auxiliares.
- [ ] Revisão de consumidores das reexportações contextuais e equivalência
  individual dos testes históricos.

O adaptador contextual não é código morto: personalizeCommunityDiscoveryCards
filtra ocultações efêmeras e anexa relevância sem reordenar; communityContextualMatchLabel
produz rótulos de apresentação. Preservar ambos. As reexportações de função e
tipos exigem inventário próprio antes de retirada. A política de modo de
ranking confirma rankScore como ordenação legacy e fallback quando V2 não
está pronto; preservar contrato e rollback. Inventário de produtores ainda
não exaustivo. Chat Integrated Browser 49933108652 e Pending Read Browser
Migration 49933108993 reprovados, separadamente do agregado.
Próxima prioridade R1.3.20.1: concluir inventário residual e equivalência
individual; não declarar encerramento integral nem iniciar R1.4 ainda.

### R1.3.21 — Saneamento contextual: consumidor de teste e inventário

Quality Gate 49946523976 (434de840) aprovado. O teste contextual passa a
importar resolveCommunityContextualRelevance diretamente de scoring/community;
continua usando o adaptador para ocultação local e rótulos, sem mudar casos
ou assertions. A auditoria imprime inventário textual dos nomes do módulo,
função e tipos em todos os arquivos rastreados. Reexports mantidos até revisão
das ocorrências e certificação; não confundir adaptador de apresentação com
código morto. Comparação individual dos 18 casos backend ainda pendente.
Preservar ordenação, cursor, privacidade, pesos e OBSERVE_ONLY.

### R1.3.22 — Retirada das reexportações contextuais (17/12/2026)

Quality Gate 50033727347 (a53e88a2acc7f9baeaae6dbfde49c827d41df407) aprovado.
Inventário textual CI: sete arquivos únicos. Revisados os imports dos três
consumidores: página de descoberta, teste contextual e teste de comportamento
de sessão. Nenhum usa os quatro símbolos via adaptador; o teste da fórmula
importa diretamente scoring/community. Os demais arquivos são autoridade,
adaptador, auditoria e documentação. Retirados um reexport de função e três
de tipos; preservados ocultação, rótulos, ordem e cursor. Auditoria rejeita
reexports da autoridade pelo adaptador. Sem alteração de fórmula ou testes.

Equivalência backend: comparados os três arquivos anteriores à realocação
(cb7b78afe358e7fe780f08c3e259195000d122d7) com os atuais, ignorando apenas
comentário de caminho e espaços externos: conteúdo equivalente. Logs do
Quality Gate 50033727347, job 154237842496, confirmam individualmente 18/18
casos aprovados (V2 6, V3 11, migração 1). Pendência individual resolvida.
Retirada contextual certificada pelo Quality Gate 50035810399 e validação visual 50035810337. Inventário de produtores
e políticas auxiliares comunitárias permanece aberto; não iniciar R1.4.

### R1.3.24 — Prontidão compartilhada do ranking

Ranking Mode e Rollout duplicavam sete gates operacionais. A autoridade
community-ranking-readiness.policy.ts concentra os predicados V2/V3 e a
constante do modo V3; os exports públicos anteriores permanecem compatíveis.
Cada consumidor preserva normalização de entrada, ordem das decisões,
razões de rejeição, fallback e congelamento OBSERVE_ONLY no rollout.
Ranking Sync permanece responsável pela projeção; Acceptance, Promotion
Evidence e Shadow Readiness são governança, não fórmulas concorrentes.
Testes de equivalência de rejeições adicionados; certificação CI pendente.
Inventário integral de produtores permanece aberto. Não iniciar R1.4.

### R1.3.26.1 — Recuperação do Quality Gate (17/12/2026)

Quality Gate 50041620129 (a43b2bc7): functions_lint reprovado por nove
linhas acima de 120 caracteres no teste novo; angular_tests e angular_build
reprovados porque community-authority-boundary ainda buscava os gates V3
no rollout após a extração. Formatação do teste ajustada sem mudar casos
ou assertions. Auditoria verifica os gates na autoridade física e a delegação,
rejeição e congelamento no rollout. Nenhuma mudança de política produtiva.
Quality Gate 50044912473 (63f57501) aprovado. Pending Read Browser Migration
permanece separado.

### R1.3.27 — Retirada dos reexports de modo V3 (17/12/2026)

Inventário local em a43b2bc7, após fast-forward e sem alterações locais:
git grep da constante retornou seis arquivos, incluindo a autoridade,
dois consumidores produtivos e três testes. Migrados os três imports de
teste para community-ranking-readiness.policy.ts; removidos os dois
reexports. Nenhum caso, assertion, fórmula, gate ou fallback alterado.
Auditoria exige import direto e rejeita a reintrodução dos reexports.
Quality Gate 50047611226 (7c4309c5) aprovado; retirada certificada.

O inventário de rankScore, discoveryScore e rankingCandidate identificou
também create-official-community.handler.ts, create-venue-community.handler.ts,
community-lifecycle-execution.policy.ts e run-community-lifecycle.schedule.ts.
Classificar suas referências antes de encerrar R1.3. Preservar índices,
fixtures e isolamento comercial; não remover rankScore nem iniciar R1.4.

### R1.3.28 — Produtores adicionais e ciclo de vida (17/12/2026)

Inventário local a43b2bc7 e revisão de código em 7c4309c5:
- create-community, create-official-community e create-venue-community
  inicializam rankScore com now e delegam V2/V3 à projeção canônica.
- sync-community-ranking e run-community-ranking delegam à mesma projeção;
  preservam rankScore legado.
- community-lifecycle-execution.policy.ts inclui rankScore = now no plano
  de transição para active. O teste histórico exige essa renovação.
- run-community-lifecycle.schedule.ts, na reativação de comunidade comum,
  reconstrói a projeção com buildCommunityRankingProjectionPatch e rankScore
  = now; grava a projeção ativa OU o patch de outros estados, não ambos.
  Se não conseguir reconstruir, oculta a projeção existente. Não há dupla
  escrita de rankScore pelos dois caminhos da mesma transação.
- update-community-settings preserva rankScore. Seed de desenvolvimento,
  índices e isolamento de Boost não constituem fórmulas concorrentes.

Nos quatro arquivos adicionais revisados não há fórmula concorrente V2/V3.
rankScore é uma chave temporal de compatibilidade, não score normalizado;
seus produtores incluem criação e reativação. Preservar integralmente o
contrato, índices e rollback. Não centralizar mutações de lifecycle no
núcleo de fórmulas. Não alterar lógica produtiva nesta etapa.
A revisão foi dirigida pelas referências do inventário local; não prova
resolução de todos os imports indiretos nem autoriza retirada do fallback.
Próxima etapa: revisar checklist de encerramento e pendências documentais.
Pending Read Browser Migration 50047611279 reprovado; Chat Integrated
Browser 50047611266 em execução na consulta. Certificações separadas.

### R1.3.29 — Encerramento do escopo comunitário (17/12/2026)

Quality Gate 50050792269 (580e4f30) aprovado. Este registro consolida
as etapas anteriores; pendências históricas nelas descritas não são o
estado atual quando resolvidas por etapas posteriores.

- [x] Autoridades V2/V3 e afinidade contextual centralizadas.
- [x] Inventário textual dos campos e constante V3 em a43b2bc7; produtores
  adicionais classificados em R1.3.28, sem fórmula concorrente identificada.
- [x] Oito reexports retirados (dois módulos de ranking, quatro símbolos
  contextuais e dois exports de modo V3); auditorias atualizadas.
- [x] Sete gates de prontidão compartilhados; testes históricos 18/18
  preservados e equivalência de rejeições certificada em 63f57501.
- [x] Quality Gates de retirada e classificação aprovados; validação visual
  contextual 50035810337 aprovada.
- [x] Fallback rankScore, índices, criação e reativação documentados.

Permanecem no domínio comunitário: projeção e sincronização, rollout,
prontidão operacional, aceitação, evidências, diagnósticos e ciclo de vida.
O adaptador contextual é apresentação permanente, não compatibilidade órfã.
V3 permanece OBSERVE_ONLY; preservar privacidade, segurança e isolamento
comercial. rankScore e índices legados só podem ser retirados após cutover
seguro, revisão de consumidores e autorização explícita. Revisão transversal
R1.7 deve verificar dependências indiretas e compatibilidades residuais,
incluindo os cinco reexports de mídia já registrados. Não afirmar ausência
absoluta de legado nem certificação integral de navegadores.

Pending Read Browser Migration 50050792327 reprovado; Chat Integrated
Browser 50050792331 em execução na consulta. Pendências independentes do
Quality Gate agregado, sem diagnóstico causal nesta etapa.

Encerramento do escopo de saneamento comunitário sujeito à certificação
deste registro. Após aprovação, iniciar R1.4 pelo inventário de fórmulas,
produtores, consumidores e testes de perfis, sem recalibração ou alteração
de contratos. Nenhuma mudança produtiva nesta intervenção.

### R1.4.2 — Baseline de compatibilidade e descoberta de perfis (17/12/2026)

Encerramento comunitário certificado: Quality Gate 50054037322 (7eb928a9).
Inspeção no mesmo commit: profile-compatibility.util.ts é a origem pura;
profile-compatibility.server.ts é espelho gerado. Comparação integral após
cabeçalho e normalização CRLF confirmou igualdade, conforme auditoria
check-discovery-compatibility-mirror.mjs. Preservar isolamento de runtimes.
Compatibilidade individual: aceitação explícita 0.62/0.38 (viewer/candidate),
inferida 0.50/0.30, indeterminada 0.22/0.18; rejeições bilaterais ou
unilaterais retornam incompatibilidade conforme política existente.
Há fallbacks específicos de dados ausentes (0.28/0.30) e piso inferido 0.32.
Não converter compatibilidade em relevância global.

Discovery-profile-score.utils.ts: composição contextual de dez componentes
em sete presets. Somas máximas teóricas: all 102.1, online 108.1, nearby
103.1, region/recent/trending 99.1, compatible 100.1. Não é percentual
universal. Candidatos a calibração futura, sem alteração nesta fase:
- avatar participa da qualidade e da mídia; mídia agrega fotos, vídeos e
  contagem total, com saturação em 1; mídia também participa do engajamento
  quando não há score explícito. Verificar sobreposição intencional.
- role/tier possui peso em todos os presets; avaliar separação comercial.
- score opcional aceita escala 0..1 ou divide valores maiores que 1 por 100;
  verificar contratos dos produtores antes de normalizar.
- presença e recência podem compartilhar sinais; geografia contextual
  suaviza somente componentes geográficos de amizade confirmada.

Testes localizados: seis casos de compatibilidade e cinco de geografia
na pontuação de descoberta. Contagem textual, não execução individual.
Não inferir ausência de outros testes pelo nome dos arquivos.
Próxima etapa R1.4.3: inventário de consumidores e produtores dos scores,
contratos de escala e persistência, incluindo auditorias e scripts de build.
Não mover espelho nem recalibrar pesos antes desse inventário. R1.5/R1.6
continuam separados. Nenhum código produtivo alterado.

### R1.4.5 — Engajamento agregado de perfis (17/12/2026)

Baseline 8ac1ccfe certificado pelo Quality Gate 50057342353. A descoberta
compõe compatibilidade canônica e preferências em 70/30 no serviço de
cards; preservar esse comportamento, elegibilidade e privacidade.
Extraída literalmente calculatePublicProfileEngagementScore para
scoring/profile/profile-engagement-score.ts. Pesos 20/8/32/24/16, limites,
arredondamento, assinatura e retorno vazio preservados. Reconciliação e
views de foto/vídeo importam a autoridade diretamente; nenhuma mudança
nas transações, índices privados ou contabilização. Reexport temporário
em public-profile-media-metrics.ts: retirar em R1.4.6 após inventário
integral dos consumidores e certificação. Auditoria de custo preservada
e ampliada; testes puros adicionados. CI pendente.
viewScore continua agregado de mídia; origem de profileCompletenessScore
não confirmada. Não alterar campos ou recalibrar. Sem deploy.

### R1.4.6 — Retirada da compatibilidade de engajamento (17/12/2026)

Quality Gate 50064066967, Media E2E 50064066986 e Video Reconciliation
Firestore Emulator 50064066805 aprovados em a22037bf. Inventário local
fornecido pelo proprietário no HEAD a22037bf2: 21 ocorrências textuais
em sete arquivos rastreados. Os três consumidores produtivos e o teste
importam diretamente scoring/profile/profile-engagement-score.ts; as
outras referências são declaração, reexport, documentação e auditoria.
Retirada a reexportação temporária de public-profile-media-metrics.ts;
auditoria rejeita sua reintrodução. Fórmula, assinatura, testes,
transações e persistência intactos. Certificação da retirada pendente.
Pending Read Browser Migration 50064067126 reprovado e Chat Integrated
Browser 50064066835 em execução na consulta; pendências independentes.
Próxima etapa: inventário de imports e scripts da compatibilidade pura
frontend/backend antes de realocar sua autoridade e espelho. Preservar
privacidade, equivalência e comportamento. Sem recalibração ou deploy.

### R1.4.8 — Realocação da compatibilidade bilateral (17/12/2026)

Quality Gate 50066647182, Media E2E 50066647188 e Video Reconciliation
50066647234 aprovados em 901ec7ee. Inventário textual fornecido pelo
proprietário: dois consumidores frontend, um backend e teste histórico;
auditoria do espelho invocada pelo build Functions. Origem realocada para
src/app/scoring/profile/profile-compatibility.util.ts, espelho para
functions/src/scoring/profile/profile-compatibility.server.ts. Conteúdo
da política preservado integralmente, exceto referências de caminho
nos cabeçalhos; igualdade do espelho verificada. Imports diretos e
auditoria atualizados; teste histórico preservado no caminho atual.
Dois adaptadores temporários nos caminhos originais: retirar em R1.4.9
após inventário de consumidores e certificação. Não alterar rootDir,
contratos de privacidade, reatividade ou fórmula. CI pendente.

Prévia CompatibilityPreviewService é política distinta: intenção 28%,
práticas 24%, disponibilidade 14%, modo 10%, geografia 10%, prontidão
14%. Prontidão inclui assinatura; geografia considera nomes iguais de
cidades antes de UF. Registrar para calibração posterior, sem alterar
comportamento nesta etapa. Pending Read 50066647340 reprovado; Chat
50066647187 em execução na consulta, certificações independentes.

### R1.4.9.1 — Recuperação do harness visual (17/12/2026)

Em 40b8e004, Discovery Visual Validation 50071198976 falhou nos três
ambientes; log de Production confirma TS2339 no facade substituto.
Quality Gate 50071198840 falhou em angular_tests e angular_build
(causas detalhadas dessas etapas ainda não confirmadas). Facade de
produção já possui o contrato; corrigido apenas o harness com estado
reativo online/contextual/explore e relações sintéticas determinísticas.
Workflow atualizado de três para seis abas conforme contrato vigente
do componente, acrescentando verificações de filtro, aria-pressed e
restauração da seleção. Nenhuma consulta real ou alteração de scoring.
Adaptadores R1.4.8 mantidos até certificação; CI da correção pendente.

### R1.4.10.2 — Retirada de órfãos (17/12/2026)

Discovery Visual Validation 50074455687 aprovada nos três ambientes em
7fbd05f2. Quality Gate 50074455561 reprovado em angular_tests e
angular_build: ambos interrompidos por production-orphans antes da
respectiva execução Angular. Lint/build/test Functions aprovados.
A auditoria identificou os dois adaptadores R1.4.8 fora dos grafos
produtivos, confirmando a migração dos consumidores conhecidos e o
inventário anterior do proprietário. Retirados ambos os adaptadores;
a auditoria do espelho rejeita sua reintrodução. Removida também a
imagem FastStoneEditor1-removebg-preview.png, sem referência textual
segundo a mesma auditoria, presente desde o baseline a117f02c.
A imagem é recuperável no histórico Git (blob c23afed17fbd6ab295fab85334a595f571f4614c).
Nenhum teste, fórmula ou critério do gate alterado. Sem exceções na
verificação de órfãos. Certificação da retirada pendente. Pending Read
50074455484 reprovado; Chat 50074455636 em execução na consulta.

### R1.4.11 — Composição contextual de compatibilidade (17/12/2026)

Quality Gate 50079120088 aprovado em 5ef84eea, certificando a retirada
dos órfãos. Extraída a composição 70/30 de DiscoveryCardEnrichmentService
para src/app/scoring/profile/profile-contextual-compatibility-score.ts.
Único consumidor identificado: withPreferencePolicy; helpers privados
usados exclusivamente nessa composição foram transferidos, sem adaptador.
Preservados fallback 0.5, conversão de valores acima de 1 por divisão
por 100, clamp de entrada e saída e propagação de NaN de preferência.
Resultado não é autorização; elegibilidade e rejeição permanecem no
pipeline existente. Testes históricos mantidos; testes puros adicionados.
Não recalibrar, não alterar persistência, reatividade ou contratos.
CI da extração pendente. Pending Read 50079120090 reprovado e Chat
50079120169 em execução na consulta.

### R1.4.12.1 — Afinidade de preferências (17/12/2026)

Quality Gate 50081971402 e Discovery Visual 50081971459 aprovados em
3ba3679e. Extraída a autoridade matemática para
src/app/scoring/profile/profile-preference-affinity-score.ts: interseção
sobre quantidade única selecionada, média dos componentes ativos, neutro
0.5, normalização textual histórica. A política original continua sendo
a autoridade de rejeição, reciprocidade, idade, distância e assinatura.
Mantidos nomes averageOrNeutral e uniqueTokens, motivos de rejeição e
ordem das decisões. Nenhum adaptador ou reexportação criado; testes
históricos preservados e testes puros adicionados. CI pendente.
Pending Read 50081971338 reprovado; Chat 50081971348 em execução.

### R1.4.13.1 — Prévia de compatibilidade (17/12/2026)

Quality Gate 50087489763 aprovado em 95b55d0. Extraídas as seis
componentes e a composição agregada para
src/app/scoring/profile/profile-compatibility-preview-score.ts.
MatchProfile importado apenas como tipo; nomes e corpos dos helpers
preservados. Serviço compare mantém razões, limiares, UIDs e timestamp;
facade e tratamento de erros intactos. Jaccard, arredondamentos, pesos,
precedência de cidade sobre UF e contribuição da assinatura preservados
para calibração posterior, sem confundir preview com autorização.
Seis testes puros adicionados; sem adaptadores. CI pendente.
Pending Read 50087489770 e Chat 50087489959 em execução na consulta.

### R1.4.14.1 — Score contextual de descoberta (17/12/2026)

Quality Gate 50089997093 e Preferences Visual 50089997037 aprovados
em e401438a. Inventário git grep fornecido pelo proprietário: 15 linhas
em três arquivos, incluindo declaração, teste e consumidor produtivo.
Pull local não avançou HEAD; comparação remota 7fbd05f2...e401438a
(4 commits, 14 arquivos) não apresentou referências novas aos cinco
termos pesquisados. Autoridade e teste histórico realocados para
src/app/scoring/profile/discovery-profile-score.utils[.spec].ts.
Conteúdo matemático e teste preservados, exceto cabeçalho de caminho;
import direto em DiscoveryCardEnrichmentService atualizado. Sem shim.
Preservados sete presets, dez componentes, desempate, escalas e
geografia contextual; nenhuma normalização ou recalibração introduzida.
CI da realocação pendente. Pending Read 50089997317 reprovado; Chat
50089997090 em execução na consulta. Sem deploy.

### R1.4.15.2.3 — Diagnóstico de retorno à descoberta (17/12/2026)

Quality Gate 50095649300 reexecutado e aprovado; Discovery Visual
50095649174 aprovado. Chat 50095649142: Edge e CSS Candidate falham
na linha 1134 ao retornar do perfil de controle, após resposta 200
contendo controle e excluindo bloqueado. WebKit registra 24 exceções
no Chat e 6 no Pending Read 50095649207; causa não comprovada.
Teste de integração determinístico em discovery-public-profiles.facade.spec.ts
combina facade, Effect e Reducer reais com transporte e invalidação simulados.
Verifica cancelamento da leitura anterior, bypassCache após invalidação,
retorno do controle e ausência do bloqueado. Não reproduz DOM nem IndexedDB.
Hipótese de concorrência ainda não confirmada; sem alterações produtivas,
sem flexibilização de assertions, sem recalibração. CI pendente.

### R1.4.15.2.4 — Correção de tipagem do teste (17/12/2026)

Quality Gate 50109866711 reprovado em 3af5989f: TS2345 na linha 745
(Observable<void> incompatível com Observable<undefined> inferido pelo
mock). O mock agora declara explicitamente Observable<void>, conforme
contrato do repository; nenhuma assertion ou lógica produtiva alterada.
Angular build e Firestore Rules aprovados; 400/400 testes de Rules.
Discovery Visual 50109866432 aprovado. A hipótese de concorrência ainda
não foi testada em execução: compilação anterior impediu o teste Angular.
Nova CI pendente.

### R1.4.15.2.7 — Invalidação por prefixo e escrita pendente (17/12/2026)

Quality Gate 50112606008 aprovado (3929 testes Angular; 400 Rules);
Discovery Visual 50112606191 aprovado. Teste integrado de facade aprovado
com transporte simulado. CachePersistenceService.deletePersistentByPrefix
enumerava apenas chaves no IndexedDB, sem incluir mutações admitidas ainda
não visíveis no disco. Agora inclui chaves pendentes do mesmo prefixo e
encadeia sua exclusão na fila existente; evita duplicar exclusões de chaves
já enumeradas. API Observable preservada. Teste com gate de escrita e store
IndexedDB isolado verifica exclusão, isolamento do outro prefixo e nova
escrita autorizada após purga. Não implica prova da causa do timeout E2E;
sem alteração de scoring, autorização ou NgRx. CI pendente.

### R1.4.16 — Pontuação finita na descoberta (18/12/2026)

Em 6bedf4f0, Quality Gate 50205820185 e Media E2E 50205820319 aprovados.
Chat 50205820232 passou em 7/8 após reexecução do Firefox. Pending Read
50205820192 passou em 4/5. WebKit permanece pendente nos dois fluxos
(24 e 6 pageerrors). A reexecução não comprova a causa do timeout do Firefox.

A consulta por role, tier e modo deve considerar somente chaves próprias
dos mapas de pontuação. Antes, constructor e __proto__ podiam produzir
NaN no total e comprometer a ordenação. Mantidos os padrões existentes
de free para a contribuição de papel e all para os pesos desconhecidos.
Esses padrões não concedem acesso nem alteram permissões. Os testes
cobrem as sete somas ponderadas, incluindo o desempate por UID.
Sem recalibração de pesos ou alteração dos critérios de certificação.

### R1.4.17 — Sobreposição de sinais na descoberta (18/12/2026)

Base auditada em `7a1d32df`. Quality Gate 50272886505 aprovado (3.946
testes Angular e 400 de regras). Chat 50272886446 em 7/8 após reexecução
do Chromium e Pending Read 50272886449 em 4/5. WebKit segue pendente.

#### Caminho dos dados

- `functions/src/discovery/get-public-profiles-page.handler.ts` projeta
  contagens, engagementScore e profileCompletenessScore. Em finiteNumber,
  um campo ausente (undefined) vira null e um null explícito vira 0 por
  Number(null). Verificar essa diferença antes de migrar dados.
- `src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts`
  mapeia engagementScore e contagens em toPublicProfileCard, mas omite
  profileCompletenessScore. Nesse caminho, a qualidade usa os campos do
  cartão. O tipo PublicProfileCard admitir o campo não comprova seu uso.
- `src/app/scoring/profile/discovery-profile-score.utils.ts` atribui ao
  avatar reconhecido 4/17 da qualidade inferida e 0,58 da mídia antes
  do teto. Em all, sem outras mídias, são 4,2353 + 8,12 pontos.
  Fotos e vídeos recebem parcelas próprias e afetam o volume agregado.
  O volume usa max(mediaCount, photosCount + videosCount), sem somar o
  total aos subtotais. O componente satura em 1, inclusive com avatar,
  seis fotos e três vídeos. A soma bruta nesse caso é 1,22.
- `functions/src/scoring/profile/profile-engagement-score.ts` atribui
  até 20 pontos ao volume e mais 8 aos vídeos, mesmo sem interação.
  Dez mídias, das quais quatro vídeos, geram 28/100 sem audiência.
  No modo trending, são 8,4 pontos de engajamento além do componente
  de mídia. A regra local de contingência só roda sem valor finito.
  Não se acumulam os dois cálculos de engajamento.

#### Variação no total antes de ordenar

Execução isolada das duas funções puras no Node 22.22.1. Mesmo UID,
apelido e relógio, sem avatar ou publicações na base, demais sinais
constantes e zero visualizações, espectadores únicos, reações e curtidas.
Cada coluna altera apenas o item indicado, atualizando os respectivos
contadores. Em servidor, recalcular calculatePublicProfileEngagementScore
na base e no cenário. Em local, omitir o score nos dois. Usar
scoreDiscoveryProfile e subtrair o total da respectiva base.
Unidade em pontos, arredondada a três casas.

| Modo | Avatar isolado | 1 foto, servidor | 1 vídeo, servidor | 1 foto, local | 1 vídeo, local |
| --- | ---: | ---: | ---: | ---: | ---: |
| all | +12,355 | +1,065 | +1,465 | −1,935 | −1,655 |
| online | +10,725 | +0,930 | +1,290 | −2,070 | −1,830 |
| nearby | +8,624 | +0,755 | +1,035 | −1,245 | −1,045 |
| region | +9,094 | +0,755 | +1,035 | −1,245 | −1,045 |
| recent | +9,094 | +0,755 | +1,035 | −1,245 | −1,045 |
| trending | +9,784 | +1,410 | +2,250 | −13,590 | −13,350 |
| compatible | +8,624 | +0,755 | +1,035 | −1,245 | −1,045 |

Em trending, sem score explícito e sem atividade, o engajamento local
começa em 0,5 × 30 = 15. A primeira foto leva a 0,02 × 30 = 0,6
e acrescenta 0,0675 × 12 = 0,81 em mídia. Variação líquida de −13,59.
Com o cálculo do servidor, a base é zero e a mesma foto acrescenta 1,41.
A sobreposição é comprovada nas fórmulas. Frequência em produção e
mudança de posição no feed não foram medidas.

Próxima etapa recomendada: testar o contrato de engagementScore desde
a projeção até o cartão para campo ausente, null, zero e primeira mídia.
Verificar também o limite 1, pois o cliente interpreta 1 como máximo
e 2 como 2%. Preservar pesos, filtros e permissões durante essa análise.

### R1.4.18 — Contrato de engajamento na descoberta (18/12/2026)

A autoridade de cálculo permanece em calculatePublicProfileEngagementScore.
O campo público engagementScore transporta pontos numéricos entre 0 e 100.
O backend devolve null para ausência, null, tipos não numéricos ou valores
fora da faixa. Zero é um valor medido. O cartão mantém os pontos e
scoreEngagement divide por 100 uma única vez, inclusive para 1 ponto.

Sem projeção válida, a contribuição é zero. Foi retirada a estimativa local
por visualizações, curtidas e mídia, inclusive o valor inicial de 0,5 sem
atividade. Cartões sem projeção podem mudar de posição. O componente de
mídia permanece ativo. Em trending, partindo de um perfil sem atividade,
a primeira foto soma 0,81 antes da projeção e 1,41 quando chegam os
2 pontos do servidor. O primeiro vídeo soma 1,05 e depois 2,25 com 4 pontos.
Os testes cobrem produtor, serialização, cartão e composição ponderada.

A mudança não recalibra pesos, não altera escalas de compatibilidade ou
qualidade e não reescreve dados persistidos. A sobreposição entre avatar,
qualidade e mídia permanece separada desta correção. Sem deploy.

### R1.4.19 — Qualidade do cartão de descoberta (18/12/2026)

A busca em TypeScript, scripts MJS e regras em a33a5e65, complementada
pelos 13 commits até 9bcfb217, encontrou leituras e repasses de
profileCompletenessScore, sem produtor de domínio identificado. Isso não
exclui documentos antigos ou escritores externos. O enriquecimento da
descoberta já montava o cartão sem esse valor.

A única fonte da qualidade na descoberta é scoreQuality em
src/app/scoring/profile/discovery-profile-score.utils.ts. A composição
considera UID (2), apelido (3), gênero (2), orientação (2), estado (2),
município (2) e avatar (4), divididos por 17. Mede os campos disponíveis
no cartão. Não serve como requisito de cadastro ou autorização.

A projeção pública da descoberta omite a nota legada. Removidos os
mapeamentos explícitos, a comparação e a sobreposição no cálculo.
Dados antigos no cache não substituem a fórmula. Sem migração no banco.
Os testes dos sete modos agora usam cartões completos de fato.

O avatar é verificado uma vez por cartão. Permanecem as parcelas de
4/17 em qualidade e 0,58 em mídia antes da saturação. No modo all, com
os demais contadores de mídia zerados, o ganho conjunto é 12,3553 pontos.
Eliminar uma das parcelas exigiria uma decisão de recalibração separada.
Nenhum peso, filtro, permissão ou critério de certificação foi alterado.

### R1.4.20 — Influência do avatar na ordem da descoberta (18/12/2026)

Recomendação para validação: manter o avatar na qualidade (4/17) e
retirar a parcela de mídia atribuída ao avatar. A fórmula em uso continua
inalterada. O critério adotado nesta comparação é que um avatar isolado
não deveria superar uma vantagem de 50 pontos percentuais na compatibilidade
contextual entre perfis elegíveis, nem uma galeria de seis fotos e três
vídeos sem audiência. É uma proposta de produto, não uma regra vigente.

#### Como reproduzir a comparação

Executado com scoreDiscoveryProfile de 0e06e4a6 em Node 22.22.1.
Comparar versões do mesmo cartão com UID fixo para isolar o desempate,
mesmos dados de perfil, papel free, localização e relógio fixos.
Usar compatibilidade já composta de 0,40, engajamento zero e nenhuma
mídia na base. Variar apenas a presença de avatar válido. Para as
alternativas, manter o resultado calculado de qualidade e substituir
apenas a mídia por min(peso de mídia, mídia ponderada sem avatar +
coeficiente × peso de mídia) no cartão com avatar. Conferir o resultado
de 0,58 contra a função original com e sem galeria.

As quatro primeiras colunas numéricas mostram o ganho do avatar sem
galeria. A quinta mostra o ganho atual ao adicionar avatar a uma galeria
existente. A última mede a galeria isolada contra a base sem avatar.
A galeria tem seis fotos e três vídeos, nove mídias no total e 24 pontos
de engajamento do servidor (18 por volume e 6 por vídeos, sem audiência).

| Modo | Atual 0,58 | 0,29 | 0,12 | Só qualidade | Avatar com galeria | Só galeria |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 12,36 | 8,30 | 5,92 | 4,24 | 9,28 | 10,40 |
| online | 10,72 | 7,24 | 5,20 | 3,76 | 8,08 | 9,12 |
| nearby | 8,62 | 5,72 | 4,02 | 2,82 | 6,42 | 7,36 |
| region | 9,09 | 6,19 | 4,49 | 3,29 | 6,89 | 7,36 |
| recent | 9,09 | 6,19 | 4,49 | 3,29 | 6,89 | 7,36 |
| trending | 9,78 | 6,30 | 4,26 | 2,82 | 7,14 | 14,88 |
| compatible | 8,62 | 5,72 | 4,02 | 2,82 | 6,42 | 7,36 |

Em cada modo, comparar o cartão com avatar a cartões sem avatar com
compatibilidade de 0,50 a 1,00 em passos de 0,10, sem galeria. Em 42
comparações, o cartão menos compatível com avatar vence 38 vezes no
modelo atual, 37 com 0,29, 31 com 0,12 e 21 apenas com qualidade.
Com vantagem de 0,50, o perfil mais compatível vence em 1/7 modos nos
três primeiros cenários e em 7/7 apenas com qualidade. Em all, passa
de uma desvantagem de 7,3553 pontos para vantagem de 0,7647. A presença
online vale 6 pontos nesse modo, entre os ganhos de 4,2353 e 12,3553.

#### Consequências e limites

Sem a parcela de avatar, fotos, vídeos e volume atingem juntos no máximo
0,64 do peso de mídia (0,24 + 0,18 + 0,22). Em all, o teto efetivo de
mídia cai de 14 para 8,96. Não redistribuir automaticamente a diferença,
pois isso também alteraria os pontos de perfis sem avatar. A próxima
comparação deve verificar o efeito desse teto e a ordem dos cartões
após as regras de sugestões, interesses e visitas.

São cenários sintéticos antes dessas regras. Não estimam a frequência
de inversões no feed real nem medem preferência dos usuários. Nenhuma
mudança de elegibilidade, autorização, dados persistidos ou pesos.

### R1.4.21 — Simulação de redistribuição e contribuição por domínio

Base b7c67f86, em 18/12/2026. Somente análise. Não ativar pesos,
contadores ou migrações com base neste ensaio.

#### Histórico e limites da auditoria

Na comparação com a33a5e65, os sete conjuntos de pesos e dez componentes
de descoberta foram preservados. As políticas media-engagement-score.ts,
community-ranking.policy.ts e profile-engagement-score.ts também coincidem
nas duas revisões. Houve mudanças internas de comportamento na descoberta:

- 7a1d32df protegeu consultas de papel e modo contra chaves herdadas.
- 9bcfb217 adotou pontos públicos 0–100 e retirou a estimativa local de
  engajamento por visualizações, curtidas e volume. Sem nota válida, o
  componente agora vale zero. Isso afeta cartões sem projeção e merece
  medição de cobertura. A fórmula anterior podia penalizar a primeira mídia.
- 0e06e4a6 retirou a sobreposição por profileCompletenessScore sem produtor
  confirmado. Os sete sinais de qualidade do cartão foram preservados.
  Isso não identifica escritores externos nem apaga dados persistidos.

Foto e vídeo têm resultados por item. O cálculo compartilhado diferencia
a composição com sinais de audiência ou retenção. O ranking V2 de uma
comunidade avalia o coletivo. O engajamento público do perfil usa volume,
vídeos, visualizações, espectadores únicos e reações de mídia. A classificação
contextual ainda usa contagens diretamente, além desse engajamento.
Portanto existe sobreposição anterior ao ensaio. A contribuição individual
em comunidades não integra essa fórmula. Afinidade entre duas pessoas não
deve ser persistida como reputação global do autor.

#### Simulação reproduzível

Executar scoreDiscoveryProfile com o mesmo UID, papel free, apelido e
relógio fixos. Base sem avatar nem mídia e compatibilidade composta 0,40.
Usar calculatePublicProfileEngagementScore com contagens coerentes e
zero visualizações, espectadores e reações. Cada célula é a diferença
contra a base da própria variante, antes de sugestões, interesses e visitas.

M é o peso de mídia do modo. Sem avatar em mídia, a parcela da galeria G
vai até 0,64 M. O espaço de teto disponível é R = 0,36 M, distinto da
perda de 0,58 M de um avatar sem galeria. Manter avatar na qualidade.
Comparar a retirada simples com G / 0,64, G + R × C, G + R × A e
G + R × (C + A) / 2. C é a compatibilidade contextual normalizada.
A é a média de três sinais autorais sintéticos independentes (foto,
vídeo e comunidade), cada qual limitado a min(1, n / 5). O número cinco
e a divisão igual servem apenas para testar sensibilidade. Nenhuma
interação de produção foi consultada. Na coluna mista, em all, R = 5,04
e cada domínio autoral pode contribuir com até 0,84 ponto adicional.

| Variação em all | Atual | Retirada | Galeria | Compatibilidade | Autoria | Mista |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Avatar isolado | 12,36 | 4,24 | 4,24 | 4,24 | 4,24 | 4,24 |
| Compatibilidade de 0,40 para 0,90 | 5,00 | 5,00 | 5,00 | 7,52 | 5,00 | 6,26 |
| Seis fotos e três vídeos | 10,40 | 10,40 | 15,44 | 10,40 | 10,40 | 10,40 |
| Uma foto e sinal autoral de foto máximo | 1,065 | 1,065 | 1,5966 | 1,065 | 2,745 | 1,905 |
| Um vídeo e sinal autoral de vídeo máximo | 1,465 | 1,465 | 2,1541 | 1,465 | 3,145 | 2,305 |
| Só contribuição comunitária máxima | 0 | 0 | 0 | 0 | 1,68 | 0,84 |
| Uma foto, um vídeo e três sinais máximos | 2,53 | 2,53 | 3,7506 | 2,53 | 7,57 | 5,05 |

No ensaio de 42 pares da R1.4.20, vitórias do avatar menos compatível,
na ordem das colunas: 38, 21, 21, 12, 21, 16. Como os pares não têm
contribuição autoral, esse ensaio mede o peso relativo da compatibilidade
e do avatar. Não permite escolher sozinho a melhor política de autoria.

#### Critérios para a composição futura

Testar a variante mista em separado. Distinguir a nota de cada objeto
do crédito atribuível à pessoa. Exemplos a validar incluem avaliações
independentes de fotos, retenção qualificada de vídeos e contribuições
autorais em comunidades com resposta de terceiros. Não transferir o
ranking coletivo, pontos pela mera associação, nem notas brutas inteiras.
Um mesmo evento não deve alimentar novamente o perfil por outra via.
Definir origem, identificador, janela temporal, limite por autor e
participante, elegibilidade, revogação e tratamento de autointerações.
Não revelar participação privada, valorizar denúncias ou remunerar
atividade artificial. Separar visitas reais ao perfil das visualizações
de mídia e dos efeitos locais de navegação. Avaliar publicações em R1.6.
Antes de calibrar, verificar cobertura de projeções e medir inversões
com e sem atividade, inclusive para quem opta por não publicar mídia.

### R1.5.1 — Contribuição autoral e visitas recebidas (18/12/2026)

A função pura summarizeProfileContribution em profile/profile-contribution.policy.test.ts
é experimental (V1, OBSERVE_ONLY). Apenas testes a invocam. Não faz consultas,
não persiste resultados, não altera descoberta, não expõe visitantes e
não substitui calculatePublicProfileEngagementScore. Não adicionar sua
saída a projeções públicas ou ao score de produção.

Visitas recebidas usam exclusivamente registros diários autorizados de
profile_visit_events, agrupados por visitante. summarizeProfileVisitReciprocity
valida a identidade, recorrência, retenção e registros antigos. O resultado
separa pessoas distintas, visitas qualificadas e pessoas com mais de uma
visita qualificada, inclusive no mesmo dia. Histórico privado, acessos
de saída e contadores de mídia não são entradas. A qualificação continua
no registro transacional. Não há bônus de ranking por visita.

Autoria usa uma fotografia atual de evidências qualificadas pelo backend.
Os candidatos são avaliações independentes de foto, conclusões qualificadas
de vídeo e respostas de terceiros à contribuição do autor em comunidade
pública. A nota da comunidade e a mera associação não geram crédito.
Reutiliza-se no ensaio a janela de 30 dias das visitas. Cada participante
conta no máximo uma vez por domínio e autor. A hipótese de R1.4.21 usa
min(1, participantes / 5) em cada domínio e a média das três frações.
O parâmetro cinco e a média não estão calibrados para produção.

O produtor deve fornecer um identificador estável e único por evento de
origem entre domínios, autor, participante, instante e elegibilidade atual.
Repetir um evento idêntico não soma. Divergência na mesma identidade
invalida o lote. Autointerações, crédito anterior, ausência de elegibilidade,
expiração e eventos futuros não pontuam. O recálculo parte do zero.
Os marcadores de elegibilidade e crédito anterior dependem de verificação
no servidor. Não confiar em valores do cliente nem em histórico parcial.

R1.5.2: verificar as fontes reais e a revogação de crédito por domínio,
começando por avaliações de fotos. Demonstrar autoria, moderação, bloqueios,
unicidade, remoção e ausência de sobreposição com o engajamento atual.
Antes de qualquer integração, definir limites de leitura em lote e aferir
a cobertura. Não consultar eventos por cartão na descoberta.

R1.5.1a — Os seis casos passaram em b0991b47, mas o Quality Gate
50318380911 identificou a política isolada como órfã em produção.
A simulação e os testes ficam juntos até existir um consumidor real.
Ao integrar, extrair a função uma única vez, mantendo os testes.
Sem exceções na auditoria, exports artificiais ou ativação do ranking.

### R1.5.2 — Origem das avaliações de fotos (18/12/2026)

Na revisão c0fe85fd, photo-rating é uma hipótese da simulação R1.5.1.
A fórmula de mídia aceita ratingsCount e ratingAverage. A existência
desses campos não demonstra a existência de avaliações individuais de foto.

- Em functions/src/media/index.ts, rateVideo grava uma nota por avaliador
  em ratings do vídeo. Não foi localizado um produtor equivalente de fotos.
- toggle-photo-reaction.handler.ts usa likes por UID, impede autorreação,
  valida o dono, a audiência e a moderação, e remove o documento ao descurtir.
  public-profile-media-metrics.ts agrega reações na reconciliação de mídias
  públicas aprovadas. Creditar likes como avaliações duplicaria o sinal.
- manage-photo-comment.handler.ts distingue comentários raiz e respostas
  do autor. Ocultar, restaurar ou excluir uma raiz altera a contagem da
  foto. O agregado de engajamento do perfil não recebe commentsCount.
  Comentário não equivale a nota. Não há conversão automática.
- A média e o total de notas não permitem identificar avaliadores distintos,
  autointeração, duplicidade ou revogação. Os testes recusam esses agregados
  e documentos de curtida como evidência individual de nota.

Antes de conectar uma origem, verificar elegibilidade atual do avaliador,
autoria e publicação pública aprovada, bloqueio bilateral, moderação,
remoção, retenção e ausência de crédito anterior. Sem leitura de dados
de usuários, alteração do ranking ou nova função implantável.

### R1.5.3 — Notas individuais de fotos (18/12/2026)

A auditoria R1.5.2 não encontrou gravação de nota individual de foto.
A nova Callable ratePhoto centraliza leitura sob demanda, inclusão,
alteração e retirada. MediaReactionsService usa o tratamento de erros
existente e o viewer não abre listeners por item. O acesso exige conta
autorizada, ausência de bloqueio bilateral, proprietário elegível e
publicação e projeção públicas aprovadas e consistentes. A preferência
reactionsEnabled governa também as notas. FRIENDS fica fora desta versão.
A consulta do dono mostra somente o resumo. App Check segue a configuração
de mídia e o limite public-media-rating é compartilhado com vídeos.

Uma nota inteira de 1 a 5 por conta, no caminho
public_profiles/{ownerUid}/public_photos/{photoId}/ratings/{uid}.
Sem permissão nova de leitura ou escrita direta. A transação usa a revisão
do ativo, substitui a nota pela diferença e preserva o total ao repetir.
A troca da imagem zera o agregado. Notas de versões antigas não são lidas
como vigentes e podem ser sobrescritas pelo mesmo usuário. A limpeza
recursiva da árvore continua vinculada à despublicação. Não há migração.

O cálculo reutiliza video-rating-aggregate.ts com os nomes existentes,
sem segunda fórmula. Curtidas e comentários preservam as avaliações.
Nenhum peso novo no perfil ou descoberta. A atribuição autoral continua
experimental até verificar revogação, ciclo de vida de contas, cobertura
e impacto de notas baixas. Não gerar crédito apenas pelo envio de uma nota.
Sem deploy. A Callable deverá estar disponível antes da liberação do controle.

### R1.5.5 — Sensibilidade a notas de fotos e vídeos (18/12/2026)

Ensaio OBSERVE_ONLY em media/media-engagement-score.test.ts, sobre a main
aa5a89ffc. Nenhuma alteração de produção, crédito de perfil ou leitura
de usuários. A R1.5.4 simulou autoria no perfil. Aqui a unidade é uma
versão de uma mídia e a métrica da tabela é engajamento, antes do ranking.
Usar uma nota vigente por UID para essa versão. Curtidas e comentários
ficam em zero para isolar o efeito das notas.

Para n notas e média m, a contribuição bruta atual é 3n × m/5.
A alternativa centralizada troca m/5 por max(0, (m − 3)/2).
A limitada também multiplica por 5/(n + 5). Cinco é um parâmetro
experimental de sensibilidade que dá metade do teto bruto com cinco
notas máximas. Os testes usam entradas equivalentes apenas em memória
para reutilizar o cálculo canônico. Não gravar uma média transformada.

| Notas | Atual | Centralizada | Limitada |
| --- | ---: | ---: | ---: |
| 1 × 5 | 25 | 25 | 23 |
| 5 × 1 | 25 | 0 | 0 |
| 5 × 3 | 41 | 0 | 0 |
| 5 × 4 | 46 | 39 | 28 |
| 5 × 5 | 50 | 50 | 39 |
| 20 × 5 | 74 | 74 | 46 |
| 100 × 1 | 74 | 0 | 0 |
| 100 × 5 | 100 | 100 | 49 |
| 10.000 × 5 | 100 | 100 | 50 |

Na limitada, o teto de 50 vale apenas para notas isoladas. Com qualidade
60 e segurança 80, o ranking da foto passa de 39 para 62 e o do vídeo
de 46 para 61, com audiência 40 e retenção 60. O teste preserva a distinção
entre as fórmulas. O limite contém volume positivo, mas não identifica
coordenação. Uma nota 1 após cinco notas 5 reduz o bônus de 39 para 34.
Removê-la restaura 39. Cinco notas 1 e cinco notas 5 zeram o bônus e são
indistinguíveis de dez notas 3 por média e contagem.

Não promover esta variante. Comparar a seguir uma alternativa que separe
apoio positivo de polarização em votos individuais sintéticos, medindo
ataques nos dois sentidos e repetição entre itens. Não presumir fraude
por divergência. Antes de integrar, validar elegibilidade, revogação,
cobertura e custo de agregação sem leituras por cartão. Nenhum segundo
motor, export ou listener foi acrescentado.

### R1.5.6 — Apoio, oposição e repetição entre mídias (18/12/2026)

Ensaio OBSERVE_ONLY em media/media-engagement-score.test.ts sobre f1f82a59.
Amostra sintética de um autor numa janela comum de 30 dias, seguindo R1.5.1.
A entrada pressupõe apenas votos vigentes de terceiros elegíveis, um por
UID, tipo, item e versão atual. Os testes simulam a retirada e a perda de
elegibilidade removendo entradas. Não verificam permissões nem leem dados
reais. Não há mudança de ranking, perfil, média exibida ou persistência.

As notas 5 e 4 dão 1 e 0,5 de apoio. A nota 3 é neutra. As notas 2 e 1
dão 0,5 e 1 de oposição. Dividir cada intensidade pelo número de itens
do autor que o mesmo UID avaliou no mesmo sentido, juntando fotos e vídeos.
Somar por item para obter apoio P e oposição N. Assim cada UID fornece
no máximo uma unidade por sentido ao autor, antes da curva de engajamento.
Contar separadamente as pessoas em cada grupo. O índice de polarização
é duas vezes o menor grupo entre positivos e negativos, dividido pelo
total de avaliadores, incluindo neutros. Sem votos o índice é zero.
É um diagnóstico de divisão de opiniões, sem inferência de fraude.

Comparar duas entradas equivalentes para a parcela bruta das notas na
fórmula canônica. Apoio isolado usa 15 × P/(P + 5). A segunda multiplica
esse termo por 1 − 0,20 × N/(N + 5). O parâmetro 5 mantém a escala da
R1.5.5. O desconto experimental de até 20% atinge somente o apoio bruto,
antes do logaritmo e arredondamento. Não incide sobre curtidas ou comentários.
A tabela mede apenas engajamento por item, sem outros sinais.

| Cenário | Apoio isolado | Desconto limitado |
| --- | ---: | ---: |
| Dez notas 3 | 0 | 0 |
| Cinco notas 5 | 39 | 39 |
| Cinco notas 5 e uma nota 1 | 39 | 38 |
| Cinco notas 5 e cinco notas 1 | 39 | 37 |
| Cinco notas 5 e cem notas 1 | 39 | 35 |
| Cinco notas 5 e dez mil notas 1 | 39 | 35 |
| Cem notas 5 | 49 | 49 |
| Dez mil notas 5 | 50 | 50 |
| Mesmas cinco contas dando 5 em dez itens | 15 | 15 |
| Cinco contas distintas por item dando 5 em dez itens | 39 | 39 |

A mesma média 3 com dez votos pode representar neutralidade ou divisão
completa. O desconto preserva parte do apoio mesmo sob oposição extrema,
mas também favorece uma minoria diante de rejeição legítima. O teto limita
a promoção artificial sem distinguir contas coordenadas de pessoas
independentes. O rateio contém repetição, mas dilui também o apoio legítimo
de quem acompanha o autor. Retirar os outros nove itens faz o primeiro
voltar de 15 para 39. Um recálculo apenas no item alterado ficaria obsoleto.

Manter ambas as hipóteses fora da produção. Na próxima avaliação, comparar
o rateio por item com um limite aplicado apenas à contribuição ao perfil.
Medir estabilidade dos itens, cobertura, custo e revogação antes de integrar.
Não consultar votos por cartão. Nenhum export, serviço ou adaptador novo.

### R1.5.7 — Mérito local e crédito por autor (18/12/2026)

OBSERVE_ONLY sobre 7b33cf48 em media/media-engagement-score.test.ts.
Mesma entrada sintética elegível da R1.5.6, por autor e janela de 30 dias.
Na variante local, retirar o divisor entre itens para os dois sentidos.
As avaliações de outra mídia deixam de alterar o resultado desta. Com
cinco notas máximas por item, o apoio experimental vale 39 em cada uma
das dez mídias, mesmo após a retirada das outras nove. Com o rateio
anterior valia 15 e depois 39. A fórmula vigente produz 50 nessas
condições. Os números de engajamento não são pontos de perfil.

Para isolar o efeito da repetição, usar nos dois cenários de perfil a
escala linear da R1.5.1 e o teto experimental de 0,84 por domínio da
variante mista em all da R1.4.21. Não comparar diretamente com a curva
de sensibilidade da R1.5.4. Por UID, obter a maior intensidade positiva
em fotos e a maior em vídeos (5 vale 1, 4 vale 0,5 e demais valem zero).
Somar por domínio, limitando cada soma a cinco unidades. No cenário
compartilhado limitar também o total à soma do maior valor de cada UID
entre os dois domínios. Uma unidade equivale a 0,168 ponto. Recalcular
a partir dos votos vigentes após troca, retirada ou perda de elegibilidade.

| Cinco notas 5 na foto e cinco no vídeo | Por domínio | Limite compartilhado |
| --- | ---: | ---: |
| Cinco UIDs em comum | 1,680 | 0,840 |
| Três em comum | 1,680 | 1,176 |
| Nenhum em comum | 1,680 | 1,680 |

Com cem pessoas dando nota máxima em fotos, cinco delas podem avaliar
um vídeo e elevar o total de 0,84 para 1,68. As outras 95 já cobrem o
teto de fotos. O limite restringe o total agregado, sem vincular cada
pessoa a um domínio fixo. Não garante crescimento apenas com novos UIDs.
Contas coordenadas distintas ainda podem atingir os tetos. O pico também
favorece uma única nota máxima mesmo entre muitas avaliações fracas.

Não integrar ainda. Comparar pico com média por avaliador e medir a
saturação com grupos menores, mistos e parcialmente sobrepostos. Este
ensaio não soma notas a conclusões de vídeo, visitas ou comunidade.
Nenhum dado real, alteração de produção, leitura por cartão, serviço,
export ou adaptador novo. O teste anterior continua como controle.

### R1.5.8 — Decisão experimental sobre reconhecimento do autor (18/12/2026)

Recomendar para a integração em observação a média por domínio com limite
progressivo. Manter OBSERVE_ONLY. A prioridade é que o volume publicado
em um tipo de mídia não determine a opinião atribuída a cada avaliador.
A escolha é de produto, baseada em cenários sintéticos, sem calibração
estatística em dados reais. A nota da mídia e o perfil vigente não mudam.

Em media/media-engagement-score.test.ts, usar o mesmo recorte da R1.5.7
de votos vigentes e elegíveis por autor e UID em 30 dias. Comparar a maior
nota, a média de todas as notas e a média das médias de fotos e vídeos.
Cada domínio presente pesa igualmente na terceira opção. Ausência não
vira zero. Converter a nota resultante r em apoio max(0, (r − 3)/2).
Cada pessoa dispõe de até uma unidade por autor. Uma opinião negativa
pode reduzir apenas o apoio da própria pessoa.

Distribuir a unidade efetiva entre fotos e vídeos proporcionalmente ao
apoio das respectivas médias. Se ambas forem neutras ou negativas, só o
controle de pico pode ter crédito. Nesse caso ele vai ao domínio com a
maior nota ou é dividido igualmente no empate. Nos três cenários, somar
as unidades por domínio e aplicar 0,84 × x/(x + 5) a cada soma x. Somar os
dois resultados e arredondar apenas no fim para três casas. Cinco unidades
atingem metade do teto de cada domínio. O limite conjunto é 1,68 ponto.
A curva é comum para separar seu efeito da escolha da média.

| Notas de uma pessoa para um autor | Pico | Simples | Por domínio |
| --- | ---: | ---: | ---: |
| Nove fotos 5, sem vídeo | 0,140 | 0,140 | 0,140 |
| Nove fotos 5, um vídeo 1 | 0,140 | 0,116 | 0,000 |
| Nove fotos 5, um vídeo 3 | 0,140 | 0,128 | 0,076 |
| Nove fotos 5, um vídeo 5 | 0,153 | 0,153 | 0,153 |
| Uma foto 5 e nove fotos 1 | 0,140 | 0,000 | 0,000 |

O pico preserva aprovação isolada apesar de rejeição recorrente.
A média simples favorece o domínio mais avaliado. A recomendada dá à
única nota de vídeo o mesmo peso da média das nove fotos e vice-versa.
Retirar a nota 1 pode elevar o crédito de 0 a 0,140. Recalcular a partir
dos votos atuais, inclusive após perda de elegibilidade ou troca de versão.

| Cinco notas máximas por domínio | Linear R1.5.7 | Progressiva |
| --- | ---: | ---: |
| Cinco pessoas em comum | 0,840 | 0,560 |
| Três em comum | 1,176 | 0,692 |
| Nenhuma em comum | 1,680 | 0,840 |

Com cem avaliadores de fotos, cinco deles também avaliando um vídeo,
o total passa de 0,800 para 1,079 em vez de 0,840 para 1,680. A curva
mantém um bônus de diversidade mesmo sem novos UIDs. Não detecta fraude
nem comprova independência entre contas. Os casos uniformes isolam a
mudança da curva e do rateio, pois as três médias coincidem.

Decisão para a etapa seguinte: validar um consumidor interno em observação
com entradas autorizadas, cobertura e custo limitados, sem leitura por
cartão. Validar revogação e ausência de crédito duplicado com conclusões
de vídeo e demais sinais antes de qualquer promoção. Extrair a lógica
uma única vez ao integrá-la. Sem export novo, migração, deploy ou remoção
de testes nesta etapa.

### R1.5.9 — Integração interna das avaliações (18/12/2026)

A função calculateAuthorRatingCredit sai do experimento de testes e passa
a residir em profile/author-rating-credit.policy.ts. Os controles de pico
e média simples continuam exclusivamente nos testes. A política recebe
um mapa por UID e item já elegível. Uma nota por pessoa e versão atual,
sem somar curtidas, conclusões de vídeo, comunidade ou visitas.

Em media/application/author-rating-observation.service.ts a observação
é opt-in do servidor (AUTHOR_RATING_OBSERVATION=true). Desligada por
padrão, sem leituras adicionais nesse estado. Quando ligada, roda depois
da gravação de nota de vídeo, alteração ou remoção efetiva de nota de foto
e reconciliação de métricas públicas. Não há callable novo, consulta por
cartão, listener, fila ou escrita de score. A leitura usa transação separada
somente de leitura. Falha gera aviso genérico. Somente diagnósticos agregados
OBSERVE_ONLY, sem UID ou valores individuais de votos. Mede eventos e não
uma amostra uniforme de autores. Não usar como ranking nem como autorização.

Conta e perfil do autor, publicação, projeção pública aprovada, preferência
de interação, identidade, revisão do ativo, acesso de cada avaliador e
bloqueios nas duas direções são reavaliados a cada execução. A janela
é de 30 dias da criação do voto vigente. Edição não reinicia a janela.
A próxima execução reflete revogações, sem invalidação imediata de logs
históricos. Novas gravações de vídeo incluem assetVersion se a versão for
comprovada nos dois documentos. Registros sem versão ficam fora do crédito
e entram em unversioned. Sem migração. A cobertura pode ser parcial.

Limites experimentais por execução: cinco documentos de mídia por tipo
antes da filtragem, vinte documentos de notas no conjunto antes de excluir
votos antigos ou inválidos. Uma sentinela detecta excesso. Em item_limit,
vote_limit ou unverified_asset não há crédito. Ativos fora do escopo
não geram consultas de notas. Limite conservador de 105 documentos lidos
por tentativa (2 de autor, até 12 mídias, 10 publicações, 21 votos e até
60 documentos de conta e bloqueios). Consultas vazias podem ter custo
mínimo adicional. Não extrapolar o resultado para grandes galerias.
Sem deploy ou ativação da variável. Conferir custo e cobertura antes de
ampliar o recorte. Para reverter a observação basta desativar a variável.

### R1.5.10 — Consolidação incremental em observação (18/12/2026)

A reconciliação completa de R1.5.9 continua sendo o controle para amostras
pequenas. Sem AUTHOR_RATING_OBSERVATION=true não há custo adicional.
Para testar a variante, habilitar também AUTHOR_RATING_INCREMENTAL=true
no servidor. Desligar só a segunda variável retorna ao controle anterior.
Não alternar modos tratando os resultados como uma série contínua.

As notas individuais e as permissões continuam nas fontes de R1.5.9.
Faltava localizar os itens de cada avaliador sem varrer galerias e votos.
A projeção privada users/{autor}/author_rating_observations/v1 conserva
somente somas de unidades de foto e vídeo e cursor. Em contributors/{uid}
ficam referências limitadas aos itens, unidades anteriores e cursor ou
prazo de exclusão. Nenhuma nota bruta ou score público é gravado.
Sem permissão nova de cliente. Não usar para acesso, ranking ou cobrança.

Após a escrita, o evento interno identifica autor, avaliador, tipo e item.
A transação lê o estado atual, revalida IDs, titularidade, conta, bloqueios,
audiência, moderação, versão, janela e preferências nas mesmas funções do
controle. Subtrai as unidades anteriores, acrescenta as recalculadas e
aplica a curva canônica uma vez. Repetição e entrega fora de ordem leem a
fonte atual. Uma transação concorrente disputa o mesmo resumo do autor.
A reconciliação de métricas sem voto revisa o participante mais antigo.
Cada alteração também revisa esse participante se distinto do afetado.
Retirada, bloqueio e expiração deixam de contar ao revalidar o participante.

Orçamento lógico por tentativa: três documentos iniciais, até um retorno
da consulta de rotação e mais um participante se necessário. Para cada
um de até dois participantes, três documentos de acesso e três por item
(mídia, publicação e voto). Máximo de oito itens por pessoa e uma sentinela
para o afetado, até 62 leituras e três escritas. A contagem instrumentada
inclui chaves inexistentes, sem estimar faturamento, índices, custo mínimo
de consulta vazia ou repetições da transação. Não depende do número total
de itens do autor ou dos votos de outras pessoas.

Acima do limite individual descartar a contribuição inteira e aguardar
30 dias sem alteração desse participante. Não calcular sobre um prefixo.
A amostra inclui só referências observadas após a ativação. Não substitui
a consulta completa. Votos ausentes, falhas após commit e mudanças de
permissão de terceiros podem deixar a amostra incompleta ou defasada.
A rotação depende de novos eventos. O prazo de crédito não é uma política
de limpeza física. Sem varredura inicial, expurgo automático independente,
migração ou deploy. Antes de uso fora de emulador, garantir expurgo de
projeções inativas e após exclusão de contas, recuperação de eventos,
controle de contenção e medição da cobertura. Não habilitar em produção.

### R1.5.11 — Recuperação e expurgo automáticos (18/12/2026)

A rotação durante novas interações não atende perfis inativos e não encontra
o primeiro evento perdido. A rotina interna maintainAuthorRatingObservations
é agendada a cada hora. Não há endpoint de cliente. Os dois controles da
R1.5.10 precisam estar ativos no servidor. Sem eles a função retorna antes
de acessar o Firestore. Desativar a manutenção também suspende a limpeza.
Sem deploy, alteração de configuração ou migração nesta etapa.

A cada rodada, uma página de até quatro nomes de documento por grupo
(author_rating_observations, contributors e ratings). Buscar só chaves,
validar os caminhos exatos e agrupar por autor. Isso permite localizar uma
subcoleção mesmo quando o documento pai sumiu. O documento privado
author_rating_maintenance/v1 guarda a última posição de cada página cheia.
A transação verifica a versão do cursor para impedir regressão por rodadas
concorrentes. No fim da lista a busca retorna ao início. Os caminhos podem
conter UIDs e não devem ser expostos nos logs. Uma falha por autor é contada
e o autor volta a ser considerado na próxima passagem.

A mesma leitura canônica da R1.5.9 é usada dentro da transação de reparo.
Quando completa, recalcular as unidades por participante, substituir
divergências, remover contribuições obsoletas e recompor os totais.
O caminho sem divergência não regrava a projeção. Contas ausentes ou
inelegíveis e amostras vazias perdem o estado derivado em páginas de até
20 participantes. O marcador draining suspende deltas durante a limpeza.
Votos originais não são alterados. O vencimento de 30 dias continua
contado da criação do voto. A limpeza física depende da passagem do cursor.

Em caso de limite ou versão não verificável, não substituir o resumo por
um cálculo parcial. Revalidar incrementalmente os eventos encontrados e
o participante mais antigo. Uma releitura agendada não prolonga a exclusão
por excesso de itens. Para grandes galerias continua sendo uma amostra,
sem garantia de equivalência ao histórico completo. O ciclo de varredura
e seu custo dependem da cardinalidade dos grupos, inclusive notas antigas.
O orçamento de manutenção é separado do caminho de interação. Validar
vazão, retenção, custo e cobertura antes de ativar. Sem influência sobre
ranking, elegibilidade, moderação ou perfil público.

### R1.5.12 — Capacidade de recuperação autoral (18/12/2026)

O modo permanece OBSERVE_ONLY e exige os dois controles explícitos.
Não houve deploy, ativação ou mudança nos pesos. A manutenção substitui
a página uniforme de quatro documentos por até quatro resumos, 16
participantes e 64 avaliações a cada dez minutos. Até quatro autores
por grupo, no máximo 12 por rodada. Após 180 segundos não iniciar outro
autor. O prazo da Function continua em 300 segundos. Avançar só pelo
prefixo processado em cada cursor. Falha isolada volta no próximo ciclo.

Em galerias acima do limite da auditoria completa, agrupar por autor e
avaliador, transacionar até oito entradas por lote e reutilizar leituras
de mídia e publicação comuns. A rotação do participante mais antigo
continua ativa. Os participantes da página do cursor são revalidados
mesmo sem atividade para recuperar exclusões e retiradas. Evitar regravar
participantes inalterados fora da rotação. Nenhuma mudança de esquema.
O caminho unitário lê 15 documentos em vez de 17 com dois avaliadores
da mesma mídia. Continua limitado a 62 leituras lógicas por tentativa.

Orçamento conservador de uma rodada sem repetição transacional:
até 84 nomes e duas leituras de cursor, 12 verificações completas de até
127 documentos e até 80 entradas de replay. Um lote de n entradas lê
até 31 × (n + 1) documentos incluindo o participante de rotação. Até
20 lotes por rodada, inclusive autores sem voto. Limite de 4.710 leituras
lógicas e 613 escritas (12 × 41 no reparo, até 120 no replay e um cursor).
Consultas vazias, índices e novas tentativas podem ter custos adicionais.
Os contadores replayReads e replayWrites medem só o processamento incremental.

Cenário reproduzível em scripts/tests/photo-social.e2e.mjs no emulador
isolado: 100 fotos, 100 vídeos, 400 pessoas, cinco votos por pessoa e
2.000 votos no total. O teste executa as páginas sem esperar o agendador,
compara os conjuntos individuais e o crédito com a fórmula canônica
sobre todos os votos, e testa retirada e bloqueio após a primeira volta.
O log registra leituras lógicas, escritas de replay, pico e tempos.

Para um único autor e conjunto estável, 32 rodadas de até 64 votos
correspondem a até 5h20 de espera pelos disparos, mais a duração da
última execução. Antes seriam 500 disparos horários. Não é um SLA.
O cursor é global. Muitos autores, páginas cheias, limite de tempo e
novos registros alteram a latência. A amostra não cobre integralmente
mais de oito itens por pessoa e autor. A conferência em produção segue
limitada a cinco mídias de cada tipo e vinte votos por perfil. A prova
de carga não autoriza promover o resultado ao ranking.

### R1.6 — Contribuição individual em comunidades (19/12/2026)

Auditoria sobre fb03747a. Hipótese OBSERVE_ONLY em
profile/profile-contribution.policy.test.ts. Nenhuma leitura de pessoas,
mudança em produção, export novo ou nova autoridade de pontuação.

#### O que já existe

- O V2 calcula descoberta coletiva com 25% de qualidade, 45% de
  atividade e 30% de frescor. Exige comunidade e moderação ativas.
  Dentro da atividade, membros pesam 40%, publicações 35%, mídias 10%
  e densidade 15%. O candidato V3 continua separado. Nenhum desses
  totais identifica a autoria de uma contribuição útil.
- create-community.handler.ts grava createdBy e ownerUid, além do papel
  inicial. Criação, titularidade atual e manutenção efetiva são fatos
  diferentes. Uma transferência não deve transferir mérito histórico.
- community-feed-write.handler.ts cria o documento operacional
  community_feed_posts/{communityId}/items/{postId} com actorUid e
  a projeção community_public_feed. Uma resposta no mural também é um
  post e aponta para replyToPostId. O contador postCount inclui respostas.
  Não duplicar crédito por publicar e responder.
- community-feed-comment-write.handler.ts grava comments/{commentId}.
  Sem referência, o destinatário é o autor do post. Com replyToCommentId,
  é o autor do comentário citado. community-feed-comment-reply-write.handler.ts
  também grava comments/{commentId}/replies/{replyId}. Tratar esta forma
  de compatibilidade enquanto houver documentos válidos. Nunca atribuir
  a resposta a dois níveis de autoria.
- sync-community-feed-activity.trigger.ts e community-feed-activity.policy.ts
  consolidam atividade e crescimento de comentários. O acumulado não
  comprova autoria, independência ou permanência de uma interação.
- community-feed-reaction.handler.ts grava reactions por UID. A reação é
  reversível e fica separada de resposta. As rotinas de moderação e revisão
  registram ações, não uma medida validada da qualidade da decisão.

#### Critérios propostos para o perfil

| Situação | Decisão no ensaio | Motivo |
| --- | --- | --- |
| Fundação, cargo, manutenção cadastral ou filiação | Sem bônus direto | Não comprovam resultado para terceiros |
| Publicação própria com comentário ou resposta direta elegível | Reconhecer o autor da publicação | Há interlocutor identificável |
| Participação por comentário que recebe resposta | Reconhecer o autor diretamente citado | Evita crédito ao dono do grupo ou da discussão |
| Responder, curtir ou postar em massa | Sem bônus pelo envio | Reduz incentivo ao volume |
| Denunciar, remover, punir ou restaurar | Sem bônus por ação | Evita premiar punições ou conflito |
| Manutenção e moderação efetivas | Pendentes de evidência independente | Exigir resultado revisado e atribuível antes de criar peso |

Reusar os sanitizadores do mural, comentários e respostas e a decisão
resolveCommunityMembershipVisibility. Só considerar origem community,
prévia pública autenticada, moderação ativa e vínculos ativos com opção
visível na versão vigente para ambas as partes. Esta última restrição
é uma hipótese conservadora. A autorização para mostrar o vínculo não
constitui por si só autorização para uso em ranking. Não converter
participação privada em sinal público.

O ensaio mantém a janela de 30 dias da R1.5.1 e um participante por
autor em todas as comunidades. Um interlocutor representa 0,2 na fração
experimental do domínio. Cinco atingem 1. Não são pontos de perfil.
O mesmo UID em cem comunidades continua em 0,2. Eventos com a mesma
identidade e autores conflitantes invalidam o lote. Não somar histórico
de visita, popularidade do grupo ou contadores de reação.

O ensaio usa fixtures para elegibilidade das contas, bloqueios bilaterais
e crédito anterior. Recalcular sobre estado atual, sem identificar pessoas
no resultado. A repetição por UID não detecta conluio de contas distintas
e uma resposta não comprova avaliação favorável. Nenhuma promoção.

### R1.6.1 — Revogação no emulador (OBSERVE_ONLY)

O cenário de criação de comunidade usa duas contas de teste e as callables
de publicação, comentário, citação, resposta aninhada e moderação.
Cada observação relê os documentos operacionais, as projeções, as contas,
os vínculos e os bloqueios na mesma transação de leitura. O cálculo é
compartilhado com o ensaio unitário. O cenário altera diretamente no emulador
os estados de privacidade, vínculo, perfil e bloqueio. A mudança da política
exige renovar os dois consentimentos. Remover o comentário invalida seus
descendentes, preservando a resposta independente à publicação. Excluir a
publicação retira o crédito restante.

O crédito prévio continua simulado como ausente. Não há escrita de score,
alteração de pesos, exposição de identidades nem promoção ao ranking.

### R1.6.2 — Sobreposição de crédito no perfil (OBSERVE_ONLY)

O ensaio substitui o indicador individual de crédito por um conjunto de
origens já representadas para o autor na mesma janela. A entrada precisa
conter o lote completo atual, inclusive as origens já contabilizadas.
O resultado mede somente a fração adicional. Não persistir nem acumular
esse valor entre janelas. Recalcular após remoção ou mudança de acesso.

- A avaliação de foto usa a origem individual por autor, foto e avaliador.
  Curtidas e totais de mídia não são avaliações. A conclusão de vídeo usa
  uma chave lógica de teste por autor, vídeo e espectador.
- Uma resposta no mural pode compor a atividade coletiva. Para o perfil
  do destinatário só vale a origem operacional, nunca a projeção pública
  ou o contador de publicações. A descoberta coletiva mantém sua fórmula.
- Dentro de cada domínio, limitar a cinco participantes distintos antes de
  descontar os já representados e elegíveis. Outra ação da mesma pessoa em
  outro domínio continua independente. Visitas permanecem separadas.

O emulador simula crédito parcial e integral com os caminhos dos documentos
gravados pelas callables. Não existe histórico persistente de créditos neste
ensaio. O formato da chave não comprova sozinho a origem de um evento.
A simulação não soma essas frações aos pontos de avaliação da R1.5.

### R1.6.3 — Concentração de público e influência no perfil (OBSERVE_ONLY)

Simulação sintética em profile/profile-contribution.policy.test.ts e
src/app/scoring/profile/discovery-profile-score.utils.spec.ts. Os testes
separam o ganho atual do cartão em all da hipótese de crédito adicional.
As parcelas abaixo não são gravadas nem consumidas pela descoberta.

#### Público e mérito individual

Cada participante de mídia avalia com nota 5 um único item por domínio.
Aplicar calculateAuthorRatingCredit uma vez ao conjunto das avaliações,
sem somar conclusões de vídeo, curtidas ou outra parcela pelas fotos.
Cada interlocutor responde uma vez ao autor em comunidade elegível.
Multiplicar a fração comunitária da R1.6.2 por 0,84, teto experimental
da variante mista em all. A, B e C são grupos disjuntos de cinco contas.

| Foto | Vídeo | Comunidade | Pessoas distintas | Mídia | Comunidade em pontos | Adicional hipotético |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| A | — | — | 5 | 0,420 | 0 | 0,420 |
| — | A | — | 5 | 0,420 | 0 | 0,420 |
| — | — | A | 5 | 0 | 0,840 | 0,840 |
| A | A | A | 5 | 0,560 | 0,840 | 1,400 |
| A | A | B | 10 | 0,560 | 0,840 | 1,400 |
| A | B | A | 10 | 0,840 | 0,840 | 1,680 |
| A | B | C | 15 | 0,840 | 0,840 | 1,680 |

Com 15 ações, cinco pessoas alcançam 83,3% do resultado de quinze.
A mídia já reparte apoio por avaliador. O cálculo é insensível à
sobreposição entre avaliadores e interlocutores. Redistribuir as mesmas
dez pessoas entre os domínios muda o resultado em 0,280. Uma única
pessoa nos três domínios rende 0,321 mesmo com cem repetições por
domínio. Cinco pessoas com uma ação cada, distribuídas em 2/2/1,
rendem 0,648. Mais ações legítimas e coordenação artificial podem gerar
o mesmo padrão. Esses exemplos não permitem concluir fraude.

#### Controle do perfil

Mesmo cartão e relógio em all, variando somente avatar e galeria.
Zerar visualizações, espectadores e reações para isolar publicação.
Comparar diferenças no total contra o cartão sem avatar e sem mídia.

| Controle | Engajamento do servidor | Ganho em all |
| --- | ---: | ---: |
| Uma foto e um vídeo | 6 | 2,530 |
| Seis fotos e três vídeos | 24 | 10,400 |
| Só avatar | 0 | 12,355 |

Mesmo somando ao primeiro controle o limite teórico de 2,520 da
hipótese autoral, o ganho de 5,050 fica abaixo de 10,400. Este é um
teste de limite, sem simular que uma audiência real geraria zero
visualizações. O avatar participa da qualidade e da mídia no cartão
atual. Não extrapolar para outros modos ou somar ganhos isolados,
pois há saturação. Não houve recalibração.

Próximo controle proposto: manter fixas as ações e os públicos acima e
comparar a curva comunitária linear com uma curva gradual, separando o
efeito da saturação do efeito de compartilhar um limite por pessoa.

### R1.6.4 — Curva da comunidade e limite por pessoa (OBSERVE_ONLY)

Quatro testes em profile/profile-contribution.policy.test.ts reutilizam
as entradas da R1.6.3. Cada execução confere o controle linear separado
contra simulateAudience. São ações sintéticas elegíveis com avaliações 5.
O efeito medido é o adicional experimental do perfil em all. Os demais
componentes do cartão ficam fixos. Nenhum peso ou cálculo público mudou.

- Linear: 0,84 × min(1, x/5). Gradual: 0,84 × x/(x + 5), usando a curva
  canônica de um domínio de mídia como controle de sensibilidade. Para
  1, 5, 10 e 100 interlocutores distintos, o linear rende 0,168, 0,840,
  0,840 e 0,840. O gradual rende 0,140, 0,420, 0,560 e 0,800.
- Separado: preservar o limite de mídia por avaliador e contar uma
  unidade por interlocutor na comunidade. Compartilhado: dividir as
  unidades de foto, vídeo e comunidade de cada pessoa pelo maior valor
  entre 1 e a soma das suas unidades. A divisão ocorre antes das curvas.
  Com nota máxima nos dois tipos de mídia e uma resposta, as unidades
  ficam em 0,25, 0,25 e 0,50. Essa divisão é uma hipótese do ensaio.
- x é a soma das unidades comunitárias. Preservar a precisão de três
  casas retornada por authorRatingPoints para mídia e para o controle
  gradual, sem arredondar por participante.

A, B e C são grupos disjuntos de cinco contas. Cada linha tem 15 ações.
A primeira coluna identifica os grupos de foto, vídeo e comunidade, nessa
ordem. A mistura 3A+2C usa três pessoas de A e duas de C.

| Grupos | Pessoas | Linear separado | Gradual separado | Linear compartilhado | Gradual compartilhado |
| --- | ---: | ---: | ---: | ---: | ---: |
| A / A / A | 5 | 1,400 | 0,980 | 0,756 | 0,616 |
| A / A / B | 10 | 1,400 | 0,980 | 1,400 | 0,980 |
| A / B / A | 10 | 1,680 | 1,260 | 1,120 | 0,980 |
| A / B / 3A+2C | 12 | 1,680 | 1,260 | 1,354 | 1,112 |
| A / B / C | 15 | 1,680 | 1,260 | 1,680 | 1,260 |

A proporção entre a primeira e a última linha cai de 83,3% para 77,8%
com a troca isolada da curva e para 48,9% com as duas mudanças. Uma
pessoa nos três domínios mantém o mesmo resultado após cem repetições
em cada domínio. A curva gradual separada continua insensível à
sobreposição entre avaliadores e interlocutores.

#### Contraexemplo e decisão experimental

Com um avaliador de foto e cinco outros interlocutores, acrescentar uma
resposta válida do avaliador reduz sua unidade de foto para metade.
O total compartilhado cai de 0,980 para 0,916 no linear e de 0,560 para
0,516 no gradual. Revogar essa resposta elevaria o total. No gradual
separado o total sobe de 0,560 para 0,598 como esperado.

Manter o gradual separado como referência experimental. Descartar a
divisão proporcional para promoção. A conclusão vale para os cenários
acima e não identifica contas coordenadas. Próxima comparação: testar
um limite que preserve o crédito existente e verificar se acrescentar
uma resposta elegível jamais reduz o total, inclusive com notas mistas,
remoção, bloqueio e mudanças na ordem de processamento.

### R1.6.5 — Preservação do crédito ao receber respostas (OBSERVE_ONLY)

Referência exaustiva em profile/profile-contribution.policy.test.ts.
Usar avaliações vigentes de mídias elegíveis e respostas válidas do
mesmo retrato. Reutilizar a validação de origem, janela e unicidade da
R1.6.2. Bloqueios simulados excluem os dois tipos de sinal da pessoa.

Para cada pessoa presente nos dois conjuntos com apoio positivo de
mídia, testar três escolhas. Preservar as unidades de authorRatingUnits,
usar uma unidade comunitária ou usar metade de cada alternativa. A soma
por pessoa fica em até uma unidade. Avaliar as combinações pelas curvas
graduais de R1.6.4 e escolher o maior total, com precisão de milésimos.
A escolha é conjunta porque as curvas dependem do público de cada domínio.
Não persistir a alocação nem o maior valor histórico.

Com notas, tempo e elegibilidade fixos, acrescentar uma resposta de um
avaliador mantém disponível a combinação anterior. Para um novo
interlocutor, a curva comunitária é crescente. Repetir a pessoa não
acrescenta unidade. Logo uma resposta adicional não reduz o total.
A retirada de evidência recalcula o conjunto inteiro.

| Cenário | Proporcional gradual R1.6.4 | Melhor das combinações R1.6.5 |
| --- | ---: | ---: |
| Um avaliador de foto e cinco outros interlocutores | 0,560 | 0,560 |
| Mesmo caso após resposta do avaliador | 0,516 | 0,560 |
| Cinco pessoas nos três domínios | 0,616 | 0,630 |
| Cinco avaliadores de ambas as mídias e cinco outros interlocutores | 0,980 | 0,980 |
| Cinco avaliadores de foto também respondem e cinco outros avaliam vídeo | 0,980 | 0,980 |
| Quinze pessoas distintas, cinco por domínio | 1,260 | 1,260 |

O ensaio cobre 108 combinações de notas e audiência. Cada mídia pode
estar ausente ou receber uma nota de 1 a 5, com 0, 5 ou 20 outros
interlocutores. Também verifica repetição, ordem inversa, bloqueio,
expiração, revogação e mudança de nota. Com foto 5 e vídeo 1 da mesma
pessoa, a política de mídia mantém zero apoio. Uma resposta elegível
dessa pessoa ainda pode valer 0,140. Revogada a resposta, volta a zero.

#### Limites da conclusão

A busca testa três opções discretas e cresce como 3 elevado ao número
de sobreposições positivas. O teste rejeita mais de oito. Não é um
algoritmo de produção nem prova de ótimo entre divisões contínuas.

A garantia acima vale para respostas, sem modificar a política de mídia.
No controle sem comunidade, cinco pessoas dão nota 5 a uma foto e uma
sexta dá nota 5 a um vídeo. Se a sexta também der 5 à foto, sua unidade
passa de somente vídeo a metade em cada mídia. A soma cai de 0,560
para 0,516 por saturação da foto, inclusive em calculateAuthorRatingCredit.
Esse comportamento independe da escolha comunitária. Próxima prioridade:
testar a preservação de apoio ao acrescentar nota máxima entre mídias,
sem ocultar avaliações divergentes nem conservar crédito revogado.

### R1.6.6 — Preservação de apoio entre mídias (OBSERVE_ONLY)

O ensaio em profile/profile-contribution.policy.test.ts mantém a divisão
proporcional como controle da R1.6.5. A alternativa usa a mesma função
authorRatingUnits para obter três valores por pessoa. T é o apoio total
com todas as notas. F e V são os limites de apoio calculados apenas com
as fotos ou apenas com os vídeos, respectivamente. Cada média inclui
também as notas baixas e neutras. Não somar F e V como crédito.

Para distribuir T, reservar pelo menos max(0, T − V) para fotos e
max(0, T − F) para vídeos. O restante pode variar entre os dois sem
ultrapassar nenhum limite. Uma nota 5 em foto e 4 em vídeo dá T de 0,75.
Pelo menos 0,25 fica em fotos e até 0,50 pode ir para vídeo. Com 5 e 1,
T continua zero. Revogar a nota 1 restaura o apoio do item restante.

Somar as reservas e a parcela flexível das pessoas elegíveis. Como as
duas curvas de authorRatingPoints são iguais e côncavas, a melhor soma
fica na divisão mais próxima de metade permitida pelas reservas.
A soma de intervalos também é um intervalo. Isso evita enumerar divisões
por avaliador. As escolhas de comunidade da R1.6.5 continuam discretas
e limitadas a oito sobreposições no ensaio. Cada escolha reduz na mesma
proporção as reservas e a parcela flexível antes de otimizar a mídia.

Com elegibilidade e demais notas fixas, adicionar uma nota 5 nunca
reduz a média do domínio nem o apoio conjunto. Mesmo ao passar de um
para dois domínios, a média anterior não excede 5. Os limites individuais
continuam suficientes para a distribuição anterior e o apoio adicional
cabe no espaço livre. A curva crescente preserva o total. Uma opinião
divergente ou uma revogação exige novo cálculo, sem guardar máximos.

| Cenário com seis avaliadores | Proporcional | Flexível |
| --- | ---: | ---: |
| Cinco avaliam foto e um avalia vídeo, todos com nota 5 | 0,560 | 0,560 |
| O avaliador do vídeo também dá 5 à foto | 0,516 | 0,560 |
| Mesmo caso com os tipos de mídia invertidos | 0,516 | 0,560 |
| Bloqueio do avaliador presente nos dois domínios | 0,420 | 0,420 |

Os testes percorrem 432 combinações. São seis estados iniciais por
domínio (ausente ou nota de 1 a 5), duas mídias para a nova nota,
três distribuições de público e dois cenários de comunidade. Cada caso
confere nova nota máxima, comparação com o controle, ordem inversa e
remoção da nova avaliação. A distribuição serve apenas à simulação do
perfil e não altera a nota dos itens ou o ranking da comunidade.

O cálculo incremental existente conserva a divisão proporcional. Antes
de adotar a alternativa, comparar a recomposição completa com a atualização
das somas de reservas e parcela flexível em inclusões, trocas, exclusões
e bloqueios. Não reaproveitar somas proporcionais como se fossem reservas.

### R1.6.7 — Atualização incremental da distribuição flexível (OBSERVE_ONLY)

Ensaio em memória em profile/profile-contribution.policy.test.ts. O
controle completo da R1.6.6 e a alternativa reutilizam mediaAllocation
e a avaliação final das curvas. O controle percorre o público atual.
A alternativa recebe só o retrato autorizado do participante afetado,
remove sua parcela anterior e inclui a nova. Uma notificação atrasada
deve consultar novamente a origem. Não aplicar a nota antiga do evento.

Guardar as reservas de foto e vídeo, a parcela móvel e a quantidade de
interlocutores exclusivos. A unidade inteira vale 3.360 frações, quatro
vezes o mínimo múltiplo comum de 1 a 8. Assim cabem os denominadores das
médias, da divisão entre domínios e da conversão de nota em apoio.
Substituir frações inteiras antes de aplicar a curva evita acumular erros
de arredondamento. Não acumular pontos já arredondados. A soma anterior
da modalidade proporcional não é compatível com esse estado.

Participantes com apoio de mídia e resposta elegível ficam exclusivamente
no conjunto de sobreposição. Reavaliar as escolhas desse conjunto em
ordem estável preserva a regra da R1.6.5. O custo por atualização depende
dos itens e respostas fornecidos para a pessoa e das três escolhas por
sobreposição, sem percorrer os demais avaliadores. O ensaio mantém o
limite de oito sobreposições positivas. Acima dele a busca recusa a
atualização. A nona mídia do mesmo avaliador exclui sua participação
inteira no ensaio. Não há simulação do prazo de reentrada da R1.5.10.

Comparar o crédito em milésimos após cada transição, incluindo 1.024
substituições com notas fracionadas nas médias, repetições e notificações
em ordem inversa. Verificar bloqueio e retorno, remoção de votos,
revogação e expiração de respostas, entrada e saída da sobreposição,
rejeição de entradas inválidas e esvaziamento. Em uma base de 2.048
avaliadores, trocar uma avaliação de foto por vídeo fornecendo só o
participante alterado e conferir contra a recomposição completa.

Sem escrita em Firestore ou mudança no cálculo incremental em operação.
A equivalência cobre os cenários simulados. Concorrência, persistência,
custo de consultas e recuperação após interrupção exigem testes próprios.

### R1.6.8 — Persistência transacional no emulador (OBSERVE_ONLY)

O cenário scripts/tests/community-creation.e2e.mjs usa somente o projeto
demo e o Firestore local. Cada execução cria um documento aleatório em
scoring_emulator_tests e remove as origens e parcelas de teste no fim.
As origens simulam notas, respostas e bloqueios já resolvidos. Não há
integração com a projeção v1, leitura de contas reais ou score público.
Executar com npm run test:community:e2e.

As funções compartilhadas de cálculo completo e incremental das etapas
anteriores ficam em profile/author-evidence.test.ts, sem importação pela
aplicação. O resumo contém as reservas inteiras, o saldo flexível, a
quantidade de interlocutores exclusivos e até oito sobreposições.
A subcoleção fixed guarda somente a parcela fixa de cada participante.
Uma pessoa compartilhada sai da parcela fixa na mesma transação.
Não persistir o resultado arredondado como fonte para o próximo cálculo.

Cada tentativa lê três documentos em transação, inclusive os ausentes.
São o resumo, a parcela fixa da pessoa e sua origem sintética atual.
Reconstituir o estado a cada tentativa. Gravar somente diferenças, de
zero a duas escritas. Uma notificação repetida sem mudança não grava.
As contagens do log separam tentativas, leituras, escritas solicitadas
e escritas confirmadas. Excluem preparação, conferência independente
e limpeza. Não estimam cobrança ou custo de montar a origem em produção.

O teste concorre pelo mesmo resumo com pessoas diferentes e pela mesma
parcela com entregas duplicadas. Uma exceção após agendar as escritas e
antes do commit deve preservar integralmente o estado anterior. Outra
exceção após o commit simula perda de confirmação. Reprocessar deve
conservar o resultado sem nova escrita. Conferir bloqueio, retorno,
exclusões e saldo final zero. A cada ponto de controle comparar parcelas,
resumo e crédito reidratado com a recomposição a partir das origens.

A simulação não encerra o processo nem mede recuperação de infraestrutura.
Ainda exige origem atual autorizada e o limite de sobreposições da R1.6.5.

### R1.6.9 — Sobreposição sem corte por quantidade de participantes (OBSERVE_ONLY)

A simulação incremental em profile/author-evidence.test.ts substitui a
busca de três escolhas por pessoa pelo cálculo agrupado. A referência
exaustiva continua limitada a oito pessoas para comparação de amostras.
O limite distinto de oito itens de mídia por avaliador continua vigente.

Cada contribuição compartilhada tem três reservas em frações inteiras
de 1/3.360. Pessoas com reservas iguais formam um grupo. Para n pessoas,
qualquer número inteiro de zero a 2n meias unidades pode ir para mídia.
As demais vão para a comunidade. Isso representa as mesmas escolhas de
0%, 50% ou 100% de mídia da R1.6.5. Usar escala dupla para as metades.

Para cada quantidade de metades, somar os maiores apoios e permitir
distribuição livre dessa soma entre foto e vídeo fornece um limite
superior. Uma distribuição viável que atinge o melhor limite encerra a
busca. Se houver diferença, usar programação dinâmica nos grupos.
Para o mesmo número de metades e as mesmas reservas fixas de foto e
vídeo, basta preservar o maior saldo móvel. Qualquer continuação da
alternativa menor também cabe na maior. O cálculo usa as curvas e a
precisão em milésimos da referência, sem descartar grupos por tamanho.

O resumo do emulador passa a guardar contagens por combinação de
reservas, sem lista de UIDs. A linha individual também identifica
participação compartilhada para permitir subtração exata na próxima
transação. O nome da subcoleção experimental fixed foi preservado.
O formato mudou apenas nos documentos efêmeros de teste. A gravação
da linha adicional eleva de 19 para 22 as escritas confirmadas no
cenário R1.6.8. A repetição sem alteração continua sem escrita.

- Comparar com a referência em 32 sequências até oito pessoas, inclusive
  bloqueio, retorno, notas divergentes e processamento em ordem inversa.
- Comparar 2.048 pessoas de um grupo com varredura unidimensional e 600
  de dois grupos com o limite superior. Conferir restauração e remoção.
- No Firestore local, usar 12 pessoas em três grupos de quatro. Verificar
  o ótimo de 1,120 ponto, repetição, bloqueio, retorno e exclusão total.

Os casos grandes medem grupos repetidos. O custo inicial cresce com a
quantidade de meias unidades. Quando a estimativa não fecha o resultado,
tempo e memória dependem dos estados distintos da programação dinâmica.
Não há garantia de latência para públicos heterogêneos. Medir essa
distribuição antes de considerar uso em produção. Nenhuma mudança na
projeção pública, na configuração do servidor ou nas regras de acesso.

### R1.6.10 — Estresse com públicos heterogêneos (OBSERVE_ONLY)

Executar npm run test:community:e2e e procurar [SCORING-R1.6.10].
O cenário executa scripts/tests/author-credit-stress.mjs em um processo
Node isolado por público, com coleta de lixo explícita antes e depois
da montagem. A população sintética usa uma a oito notas por pessoa.
A montagem substitui parcelas individuais e calcula o score ao fim.
Não confundir esse tempo com o de milhares de transações sequenciais.

- balanced: 4.096 e 16.384 pessoas com notas de 1 a 5 e distribuição
  espelhada entre fotos e vídeos. Um par a cada 13 não responde.
- two-groups: 2.048 pessoas com resposta, sete fotos avaliadas com 5
  para cada vídeo avaliado com 4. Exercita a programação dinâmica.
- skewed: mesmos tamanhos e notas de balanced, com aproximadamente
  uma avaliação de vídeo em 23. Mede o efeito da concentração em fotos.

O log informa montagem e primeiro cálculo em ms. Os percentis usam
21 atualizações de uma pessoa sobre cópias do mesmo resumo após três
aquecimentos, sem instrumentar a busca durante as amostras cronometradas.
As medidas de memória incluem variação de heap retido após a montagem,
crescimento amostrado do heap durante a busca e pico de RSS do processo
inteiro em KiB. summaryBytes mede JSON, não o tamanho faturável.
A quantidade de estados mede as entradas das duas tabelas simultâneas.
As transições contam tentativas de combinação na programação dinâmica.

Para proteger o executor, o ensaio verifica até 50 mil estados vivos
e quatro milhões de transições a cada 4.096 passos e ao fim de cada
grupo. Pode haver pequena ultrapassagem entre amostragens. Somente o
cenário skewed admite budget-exceeded como diagnóstico. Isso significa
cálculo inconclusivo, sem crédito parcial. Não é uma aprovação de
capacidade. Os limites pertencem ao teste e não alteram a política.

No emulador, carregar o resumo equilibrado de 16.384 pessoas e medir
20 transações de inclusão ou bloqueio de um participante adicional e
20 reentregas. Cronometrar somente as transações com mudança. Excluir
do custo preparação, escritas de origem, verificação e limpeza. A base
sintética inicial não grava 16.384 documentos. Não extrapolar esses
tempos para produção nem inferir preço a partir das operações lógicas.

### R1.6.11 — Limites por mídia em distribuições assimétricas (OBSERVE_ONLY)

Na R1.6.10, 4.096 e 16.384 pessoas com avaliações concentradas em
fotos excederam o orçamento de estados. Na R1.6.11, todos os cinco
cenários precisam concluir. Atingir o limite reprova o ensaio. Mantidos
os mesmos geradores, 50 mil estados, quatro milhões de transições e
as regras de crédito. Executar npm run test:community:e2e.

Para cada quantidade de meias unidades destinadas à mídia, manter o
limite T dado pelos maiores apoios disponíveis. Calcular também F e V,
os máximos de foto e vídeo com todos os grupos e toda a parcela móvel
atribuída à respectiva mídia. Esses máximos são limites independentes.
Com total T, a reserva mínima de foto passa a ser o maior valor entre
a reserva fixa e T − V. Aplicar a regra simétrica ao vídeo. O teto
continua válido porque qualquer distribuição com soma menor pode ser
completada até T dentro desses máximos relaxados, sem reduzir nenhuma
das duas parcelas. A curva de comunidade fica fixa para essa quantidade
de meias unidades.

Se a primeira ordenação não certificar o máximo, testar uma segunda
ordenação dando preferência ao domínio com menor capacidade. Só aceitar
o encerramento quando uma alocação viável atingir o limite na precisão
canônica. Caso contrário, manter a programação dinâmica exata para os
estados que ainda podem melhorar o resultado. Não alterar pesos, notas,
unidades de apoio, resumo persistido ou critérios de elegibilidade.

Os testes comparam 128 públicos assimétricos pequenos com a busca
exaustiva e exigem a busca complementar em um caso de duas pessoas.
Nos dois cenários concentrados e no de dois grupos, trocar as reservas
de foto e vídeo deve preservar a pontuação. A simetria é do ensaio
autoral e não implica pesos idênticos na descoberta pública. A medição
de heap inclui essa verificação adicional. O tempo do primeiro cálculo
e os percentis das atualizações não a incluem.

O pior caso da programação dinâmica segue dependente da diversidade
dos estados. Aprovação desses públicos sintéticos não garante tempo
máximo para qualquer distribuição ou autorização para uso em produção.

### R1.6.12 — Origens operacionais no emulador (OBSERVE_ONLY)

Executar npm run test:community:e2e e procurar [SCORING-R1.6.12].
Duas contas de teste criam publicações e comentários pelas callables.
O cenário prepara projeções e publicações de uma foto e um vídeo por
Admin SDK. A mesma pessoa responde ao autor por dois caminhos e grava
as duas notas com ratePhoto e rateVideo. As chaves das origens são
conhecidas pelo cenário. Não há descoberta automática de todo o histórico.

A reconciliação de mídia e o ensaio compartilham buildAuthorRatingPlan,
resolveAuthorRatingItems e authorRatingOwnerEligible. Essas funções
internas não são endpoints. O ensaio usa o UID do autor e o instante
da leitura em vez do autor e relógio fixos dos testes sintéticos.
Uma transação reúne as origens, calcula o crédito incremental, confere
o resultado com a referência exaustiva e grava somente diferenças em
scoring_emulator_tests. Não usar essa projeção temporária no ranking.

Por tentativa são 21 leituras lógicas, inclusive documentos ausentes.

| Origem | Leituras |
| --- | ---: |
| Comunidade, dois vínculos, duas contas e bloqueios nos dois sentidos | 7 |
| Post original, resposta, respectivas projeções e comentário | 5 |
| Perfil público do autor | 1 |
| Duas mídias, respectivas publicações e votos individuais | 6 |
| Resumo experimental e contribuição anterior | 2 |

Não contar o mesmo participante duas vezes por responder e comentar.
Revogar consentimento comunitário preserva as notas elegíveis. Bloquear
em qualquer direção retira os três sinais. Uma versão divergente do voto
de vídeo elimina somente esse voto. Remover o comentário conserva o
crédito da outra resposta. Excluir o post remove o sinal comunitário.
Remover a nota da foto e invalidar a versão do voto restante zera o saldo.

Consentimento, bloqueios e divergência de versão são alterações diretas
de teste no emulador. Os contadores medem a transação de observação,
sem preparação, callables de origem, limpeza ou estimativa de cobrança.
Sem ativação de consumidor automático, migração ou deploy.

### R1.6.13 — Observação automática de eventos no emulador (OBSERVE_ONLY)

Executar npm run test:community:e2e. O adaptador experimental
scripts/tests/author-credit-observer.mjs acompanha um par autor e
participante desde o início da sessão. Rodar nos dois sentidos para
distinguir o destinatário do post do destinatário de uma citação.
O cenário não entrega IDs de mídia, grupo, postagem ou comentário
ao observador. O controle da R1.6.12 continua com referências explícitas.
A verificação aguarda a convergência sem disparar atualização.

A descoberta usa ratings por UID e os índices community_feed_user_posts,
community_feed_user_comments e community_feed_user_replies do participante.
Restringir createdAt ao início da sessão. Mudanças dos índices localizam
as origens operacionais. Assinaturas específicas acompanham as dependências
atuais, inclusive publicações, projeções, vínculos, consentimentos, contas
e bloqueios nos dois sentidos. Remover assinaturas sem origem ativa.
Não assinar o resumo produzido pelo próprio observador.

Notificações simultâneas são agrupadas. Se houver mudança durante uma
transação, reler o estado atual na próxima passagem. Validar os documentos
e a autoria na transação antes de substituir a parcela do participante.
Persistir apenas diferenças em scoring_emulator_tests. Fechar assinaturas,
aguardar a última transação e limpar o estado do ensaio ao sair.

O controle verifica identificação nos quatro caminhos comunitários,
notas autenticadas, alteração e retirada de nota, versão divergente,
permissão de reação revogada, moderação, saída, renovação de consentimento,
bloqueio e retorno. O log dos observadores mede leituras transacionais
e escritas confirmadas. Exclui o tráfego das assinaturas e a preparação.
Não usar esses números como estimativa de cobrança.

Escopo limitado ao emulador, janela da sessão e pares inscritos. Não há
busca retroativa, varredura periódica ou ativação de gatilho em produção.
A validade temporal é reavaliada a cada evento. O consumidor durável
ainda precisa recuperar eventos perdidos e processar expiração sem nova
atividade antes de substituir o adaptador de teste.

### R1.6.14 — Retomada e expiração no emulador (OBSERVE_ONLY)

Executar npm run test:community:e2e. O marcador [SCORING-R1.6.14]
registra o custo da sessão inicial, retomada, repetição e bloqueio.
O observador da R1.6.13 grava no mesmo commit do saldo o par observado,
o início da janela e a próxima verificação. O caminho é exclusivo da
execução de teste, sob scoring_emulator_tests/{run}/sessions/{id}.
pause encerra as assinaturas preservando o estado. close também exclui
o resumo e a parcela individual no encerramento definitivo do cenário.

resumeAuthorCredit recebe somente os identificadores da execução e da
sessão. Reconsultar os quatro índices desde o maior valor entre o início
da sessão e o início da janela válida. A recuperação recompõe o saldo
vigente, inclusive quando uma nota foi excluída durante a interrupção.
Não há diário de eventos intermediários nem busca sobre todo o histórico.

A próxima verificação é o menor prazo entre os vencimentos válidos e
uma revisão periódica experimental de 15 minutos. O prazo de mídia vem
de AUTHOR_RATING_WINDOW_MS, o de comunidade da política de histórico
privado já usada no ensaio. Um temporizador acorda a sessão ativa.
Sem assinaturas, maintainAuthorCredits processa até 16 sessões vencidas
por chamada em ordem de prazo. O teste invoca a rotina com relógio
controlado, sem instalar agendamento em produção. A transação relê as
origens atuais e reutiliza documentos já lidos nas consultas. Se outra
execução avançou o prazo, a repetição não grava.

As notificações próximas são agrupadas por 25 ms. A primeira leitura
de cada assinatura de dependência antecede a transação e não dispara
uma segunda passagem por si só. Os números excluem tráfego das
assinaturas, leitura inicial do identificador, listagem de vencimentos,
preparação e limpeza. Contam documentos retornados e leituras pontuais
na transação, sem estimar cobrança.

O teste recupera notas após a pausa, reinicia novamente sem escrita,
remove uma nota e bloqueia o participante sem observador. Desbloqueia
durante a pausa e confere a única nota restante um milissegundo antes
do vencimento, no instante limite e após nova chamada. A simulação
preserva o Firestore local entre instâncias e não testa uma queda
física do banco. Não altera o score público.

### R1.6.15 — Fila transacional de crédito (OBSERVE_ONLY)

No emulador, os produtores do cenário gravam a mutação da origem, o
recibo por sessão e evento e uma pendência por sessão na mesma transação.
O produtor deve reutilizar o identificador em reentregas e apenas preparar
escritas no callback, que pode ser repetido pelo Firestore. Uma nova
invalidação substitui a anterior porque o consumidor relê o estado atual.
Os recibos duram até a limpeza do cenário.

Cada chamada busca até oito pendências disponíveis. A versão do documento
impede que um consumidor atrasado apague trabalho novo. A confirmação
ocorre junto com o resumo e a contribuição. Cada consulta admite até 64
candidatos e lê no máximo 65 para detectar excesso. Acima desse limite ou
de 256 referências adicionais, o cálculo é interrompido sem publicar
resultado parcial. Após esperas de um e dois segundos, a terceira falha
retira a pendência da consulta até uma nova invalidação da sessão.
Os contadores das execuções concluídas incluem leitura e exclusão da
pendência na transação, excluem listagem, publicação, falhas e limpeza
e não medem cobrança.

O teste pausa ambas as assinaturas e verifica rollback do produtor,
concorrência, duplicatas antes e após confirmação, falha do consumidor,
recuperação e bloqueio bilateral. A sessão vem da etapa anterior. O
consumidor é invocado pelo teste. A manutenção por vencimento da R1.6.14
continua independente. Não há gatilhos implantados, migração dos produtores
reais, alteração de pesos ou efeito no ranking público.

### R1.6.16 — Produtores Firestore no emulador (OBSERVE_ONLY)

No projeto demo de mídia, gatilhos de escrita recebem mudanças de notas
e publicações de fotos e vídeos, membros, posts, comentários, respostas
aninhadas e bloqueios. A sessão de teste registra caminhos de interesse
antes das mutações. Cada entrega consulta as rotas pelo caminho exato e
revalida a rota na transação para não recriar uma sessão encerrada.
O recibo identifica caminho e evento, sem armazenar a nota ou o conteúdo.
A gravação de origem precede o gatilho. Apenas o recibo e a pendência
são atômicos entre si nessa modalidade. A manutenção da R1.6.14 permanece
necessária para reconciliar entregas perdidas.

Uma sessão independente começa por leitura única e não abre assinaturas.
O teste usa os callables de avaliação e moderação e escritas locais de
controle. Ele aguarda recibos por origem e aciona o consumidor da fila.
O recálculo lê o estado vigente, sem somar novamente os eventos.
Os testes de concorrência e falha da R1.6.15 mantêm o produtor transacional.
O cadastro de rotas e o acionamento do consumidor ainda pertencem ao ensaio.
Não há implantação, mudança de pesos ou publicação no ranking.

### R1.6.17 — Consumo automático no emulador (OBSERVE_ONLY)

A sessão recebe autor, participante e início da janela. Na primeira
leitura e a cada confirmação, a transação registra as referências do
plano de cálculo. Chaves do par para votos e do participante para índices
comunitários permitem descobrir itens ainda ausentes do plano. O gatilho
relê a rota antes de enfileirar. O evento é uma invalidação, nunca uma
fonte de pontos.

Uma gravação automática em pending aciona o mesmo consumidor da R1.6.15.
Ele valida evento, tentativa e versão da pendência. A confirmação atualiza
o resultado observado e as dependências junto com a exclusão do trabalho.
Uma nova tentativa persistida dispara outra execução após o intervalo
previsto. A exclusão e o estado terminal não iniciam outra tentativa.
O encerramento remove a rota antes da limpeza. Trabalhos dos testes
manuais de concorrência não são consumidos por esse gatilho.

O cenário verifica a descoberta de publicações após os primeiros votos,
injeta falha antes da primeira confirmação e aguarda recibo da revisão,
conclusão e score esperado sem chamar o consumidor. O carregamento do
calculador de teste é restrito ao projeto demo local. O ensaio não cria
sessões para toda a base, não agenda a manutenção periódica de vencimentos
e não simula perda definitiva de eventos do emulador. Pesos e ranking
público permanecem inalterados.

### R1.6.18 — Ciclo de vida por participante no emulador (OBSERVE_ONLY)

O agendador recebe o participante, o início da janela e um identificador
de execução. Descobre autores pelas notas e pelos destinatários das respostas
nos posts e comentários. Os índices fornecem candidatos. A transação canônica
verifica elegibilidade antes de abrir uma sessão. A chave da rota é estável
por execução, participante, janela e autor. Reiniciar com o mesmo escopo
preserva a sessão e os prazos já gravados.

Por padrão o agendador verifica vencimentos a cada minuto, sem sobrepor
execuções. Redescobre candidatos a cada 15 minutos, com até 64 documentos
por origem e detecção de excesso no 65º. A cada passagem trata até oito
rotas vencidas e oito candidatos. O recálculo periódico independe de uma
entrega de evento e restaura também as dependências. Prazos usam as janelas
canônicas. Após 15 minutos sem evidências elegíveis, uma nova leitura
transacional confirma a inatividade antes de apagar rota, sessão, contribuição
e pendência. Recibos são removidos em lotes de até 64 por passagem.

No E2E, o relógio do agendador avança sem reduzir a validade dos votos.
A indisponibilidade das rotas simula eventos perdidos. O teste verifica a
recuperação de um bloqueio, a retomada com o mesmo identificador, o limite
exato da nota de vídeo e a limpeza sem outra interação. O agendador é local
ao processo do ensaio e precisa ser iniciado por participante. Não existe
varredura global, agendamento em produção ou alteração do ranking.

### R1.6.19 — Escala e custo operacional no emulador (OBSERVE_ONLY)

A descoberta e o recálculo limitado agora usam o mesmo leitor paginado.
O cursor inclui o documento, preservando empates de data. Cada origem
admite quatro páginas de 64 registros. O 257º interrompe a leitura antes
de aplicar um resultado parcial. O limite de 256 referências adicionais
do cálculo permanece independente. Em sobrecarga a atualização ainda pode
ficar pendente. A paginação não garante capacidade ilimitada.

O ensaio grava dois lotes concorrentes de 65 votos em fotos e vídeos
de 13 autores. Inverte a ordem temporal por participante, empata as datas
dos votos 64 e 65 e confere os caminhos e o resultado dos 26 pares com o
cálculo exaustivo. Verifica também bloqueio e desbloqueio simultâneos em
dois pares, sem alteração nos demais, e testa isoladamente a fronteira
de 256 e 257 documentos.

As métricas de abertura cobrem descoberta, consultas de rotas, transações
de cálculo e escritas confirmadas pelo agendador. Contam documentos
retornados e leituras pontuais, sem estimar cobrança. Excluem preparação,
limpeza, consultas de verificação e trabalho dos gatilhos de eventos.
Tempo, CPU e variação de memória residente são medidos no processo Node
do ensaio durante a abertura, incluindo esperas e verificações. Não medem
pico de memória nem custo dos demais processos do emulador.

### R1.6.20 — Leituras de avaliações por autor e participante

A descoberta continua consultando a janela de cada participante. Depois
de identificar o autor, o cálculo restringe a consulta de ratings pelo
caminho do perfil, mantendo o filtro de participante, a janela temporal
e a validação dos documentos originais de foto e vídeo. A comparação
por segmentos de caminho separa inclusive identificadores em que um é
prefixo do outro. O limite superior usa a ordenação anterior a qualquer
sufixo permitido pela validação de UID. Revisar esse limite se o alfabeto
dos identificadores mudar.

O cenário da R1.6.19 mantém 13 autores, dois participantes, 130 notas e
26 pares. Dois autores compartilham um prefixo de UID. O ensaio exige
cinco votos lidos por tentativa de cálculo, 0,153 por par, 78 escritas
na abertura e redução frente às 2.314 leituras de e7f2a6a0. A contagem
de votos já integra as leituras da transação. A comparação mede documentos
no emulador, sem medir entradas de índice, faturamento ou requisitos de
índices em produção. Os limites de descoberta e de referências permanecem.

### R1.6.21 — Continuidade da descoberta no emulador

A descoberta lê até quatro páginas de 64 registros por origem em cada
passagem. O cursor persistido contém a data e o caminho completo do último
documento, a janela inicial e as origens restantes. O identificador da
partição separa execução, participante e início da janela. O agendador
só avança depois de tratar os candidatos do lote. Em caso de interrupção
antes da confirmação, a repetição reutiliza as rotas dos pares já abertos.
Uma transação compara a versão do cursor antes de avançar ou limpar as posições (R2.29).
Um lote cheio pode exigir uma consulta vazia para confirmar o fim.

Cada par continua sendo recalculado em uma transação sobre as fontes
atuais. As páginas de votos e índices e os lotes de até 256 referências
são lidos antes da gravação do crédito. Não há soma de pontuações parciais.
A retomada persistente é da descoberta. Uma transação de par interrompida
é refeita por inteiro. Tempo, memória e tamanho do documento de rota ainda
limitam pares muito grandes. Alterações anteriores ao cursor são revistas
na próxima varredura periódica.

A certificação verifica datas empatadas, remoção do documento do cursor,
258 avaliações, retomada após o primeiro lote e equivalência do crédito
dos dois autores com o cálculo completo. As 256 primeiras avaliações
apontam para mídias ausentes. As métricas de leitura de rotas incluem a
consulta inicial de retomada. Escritas de cursor são contadas separadamente.
O cenário anterior de 130 avaliações continua verificando a economia por par.

### R1.6.22 — Atualização incremental de mídia por par (OBSERVE_ONLY)

A fila acumula os caminhos alterados enquanto o trabalho está pendente.
Uma invalidação geral, um trabalho anterior sem caminhos ou mais de 16
caminhos distintos exigem reconstrução integral. A rota mantém uma projeção
descartável das notas elegíveis, limitada pela política existente de oito
itens por avaliador e autor. Esse limite não restringe a população da
plataforma. A regra atual desconsidera a contribuição do par ao excedê-lo,
inclusive a resposta comunitária combinada. A etapa não altera essa regra.

Para mudanças de mídia, a transação relê o voto, a publicação e o item
afetados, além de contas, perfil, bloqueios e evidências comunitárias.
Retira a versão anterior do conjunto, preserva as demais notas vigentes e
recalcula a alocação canônica. A projeção não prolonga vencimentos e não
é editável pelo cliente. Os caminhos anteriores continuam permitindo
reativação de itens temporariamente inelegíveis. O consumidor confirma
resultado, projeção e retirada da pendência na mesma transação. Uma falha
antes da confirmação preserva o trabalho para a tentativa seguinte.

A primeira leitura, a reconciliação periódica, uma projeção ausente ou
vencida e alterações de conta, comunidade ou bloqueio usam a leitura
completa. Uma notificação perdida pode deixar um valor antigo até a
reconciliação. O ensaio compara alterações de foto e vídeo, remoção e
recriação com o cálculo completo. Também mede votos lidos por tentativa
após a recuperação de uma falha em um histórico de 257 votos. Esse número
exclui as demais dependências, a fila e as consultas de verificação.

A população pode crescer sem um limite global de usuários definido pelo
score. A capacidade simultânea depende da carga e dos recursos disponíveis.
O ensaio não certifica capacidade de produção. O roteamento por caminhos
e a reconstrução integral de um par ainda crescem com seu histórico.

### R1.6.23 — Continuidade após a oitava avaliação (OBSERVE_ONLY)

Esta regra substitui a exclusão por volume descrita nas etapas anteriores.
Oito itens é o tamanho da projeção rápida do par. Não há corte de crédito
na nona mídia. O cálculo mantém as médias por domínio, a curva e a alocação
por participante. Uma pessoa continua com a mesma capacidade de contribuição
independentemente do número de avaliações. A nota adicional pode mudar a
média. A resposta comunitária continua elegível pelas regras próprias.
A escala de 3.360 é mantida e aceita frações para médias não representáveis
em unidades inteiras. O arredondamento final continua na curva canônica.

Ao superar a capacidade da projeção, o observador de mídia guarda a indicação
de releitura e as unidades derivadas. A partir daí consulta os votos atuais
do par em páginas de 64, revalida mídias e publicações e volta ao caminho
rápido quando couber. A indicação overflow descreve a capacidade do cache.
Registros antigos com excludedUntil são revalidados na próxima reconciliação
sem estender a exclusão. O ensaio integrado usa a mesma consulta por par.
As cotas de leitura do diagnóstico amostral e o tamanho do lote de replay
permanecem independentes da elegibilidade.

Os testes exercitam 8, 9, 10, 257 e 10.000 itens sintéticos, bloqueio,
autoavaliação, inversão da ordem, notas baixas e sobreposição comunitária.
O emulador verifica a passagem de oito para nove, edição, recuperação de
exclusão antiga e remoção. O custo da releitura integral cresce com o
histórico do par. Esses cenários não medem usuários simultâneos.

### R1.6.24 — Relevância temporal dos comentários V1 (OBSERVE_ONLY)

O total histórico permanece disponível e não informa a idade da conversa.
A simulação aceita apenas evidências de um alvo específico, com data de
criação e elegibilidade já validadas pelo servidor. Exclui autointeração,
datas futuras e duplicatas. Como hipótese de calibração, usa a primeira
participação elegível por pessoa, alvo e dia UTC. Recontar após moderação
ou entrega atrasada usa a data original. Nunca atribuir a data de hoje
ao estoque de comentários. Sem datas confiáveis, manter o sinal indisponível.

Para fotos e vídeos o componente isolado de comentários tem meia-vida
experimental de 30 dias. A curva atual 18 × ln(1 + 4 × quantidade) é
limitada a 100 antes do envelhecimento. Decorrido o tempo, convertemos
a força restante em quantidade equivalente pela curva inversa e somamos
apenas as novas participações. Assim o excedente de uma onda antiga não
sustenta o teto. A composição usa a função de mídia existente, mantendo
reações, notas, qualidade, audiência, retenção e segurança. Um engajamento
já saturado por outros fatores pode continuar no teto. A projeção temporal
lê um estado de tamanho fixo sem novas gravações. A entrada incremental
pressupõe lotes ordenados e deduplicados. Reconstruções percorrem as fontes.

Na comunidade a medição isolada usa os parâmetros de 7 e 30 dias, as
saturações e a confiança do candidato V3. Não somar o resultado ao V3,
pois o crescimento de interações já pode incluir comentários. No perfil
o ensaio mede por par apenas o incremento das respostas diretas sobre
o crédito de mídia, reduzindo-o suavemente até zero na janela canônica.
Uma resposta de uma pessoa não renova a contribuição das demais.

A validação inclui 100 mil participações simultâneas simuladas, retomada,
moderação de foto no emulador e a projeção de resposta do perfil na fila
experimental. Não há alteração de ranking público, migração de contadores,
consumidor de produção ou penalidade por tempo no topo. Atividade renovada
pode sustentar a relevância. A calibração e a integração com os fluxos
de gravação e ordenação públicos continuam pendentes.

## SCORING-R1.6.25 — Esfriamento independente em observação

A tabela HALF_LIFE_DAYS reúne os parâmetros de mídia e perfil. A comunidade
mantém as constantes congeladas no próprio candidato V3. Cada
intervalo reduz pela metade a força isolada do sinal sem atividade nova,
antes do arredondamento e da composição. O score final combina vários
sinais e pode continuar no teto durante parte desse período.

| Sinal | Dias | Aplicação |
| --- | ---: | --- |
| Visualização qualificada | 7 | Audiência de vídeo e alcance do perfil |
| Reação, incluindo curtida | 14 | Foto, vídeo e perfil |
| Comentário | 30 | Foto e vídeo, política R1.6.24 |
| Retenção | 60 | Confiança na melhor reprodução por espectador |
| Avaliação | 90 | Voto vigente por participante e mídia |
| Atividade comunitária | 7 e 30 | Publicações, mídias e interações nas duas escalas do V3 |

A entrada é uma fotografia completa dos eventos autorizados, datados pelo
servidor, por caminho e versão da mídia. Preservar a data original nas
edições. Recalcular o alvo após remoção, moderação ou correção. Não inferir
datas de totais históricos. Curtir já é reagir. Uma reprodução igual não
renova o melhor resultado do espectador. A média de retenção é ponderada
pela confiança restante, limitada a cinco espectadores equivalentes.
O perfil conserva o acervo e deduplica o alcance por pessoa entre mídias.
A simulação comunitária isola a atividade, sem estoque de membros ou churn.
Não somá-la ao V3 nem repetir comentários entre as interações.

O ensaio ordena eventos em memória, com custo O(n log n) e espaço O(n).
A projeção temporal de uma mídia já agregada custa O(1). Não reconstruir
históricos por acesso em produção. Antes de ativar, validar agregação
incremental, idempotência e custo sob carga concorrente. Sem gravação
pública, varredura agendada, mudança de pesos ou alteração dos contadores.

## SCORING-R1.6.26 — Agregação incremental de mídia em observação

Fotos e vídeos reutilizam a mesma composição de sinais no recálculo e no
avanço por janela. A entrada é um intervalo fechado à direita (após, até],
de uma única versão da mídia, confirmado completo pelo produtor. O primeiro
intervalo começa em zero. Períodos ociosos podem integrar o próximo intervalo
ativo. Consultar a projeção em outra data não produz gravações.

- Encaminhar cada ator à mesma partição determinística entre 16. O produtor
  deve entregar eventos canônicos novos e o estado anterior dos participantes
  envolvidos. Nunca presumir que um ator já existente seja novo. A origem
  garante identidade imutável dos eventos, versão e deduplicação entre atores.
- Gravar uma vez por janela ativa e partição, inclusive as vazias. No ensaio
  cada fragmento contém até 1.000 instantes distintos. Para respeitar o limite
  usar intervalos ativos de até um segundo ou fechar antes de excedê-lo.
  Nenhum identificador de participante é necessário nos totais.
- Reunir todas as partições antes do teto e do decaimento. Somar contagens,
  notas e retenção do mesmo instante antes da média. Reenvios idênticos
  são idempotentes. Lacunas, conflitos e versões divergentes impedem o avanço.
  Guardar o estado por janela concluída, sem atualizar a mídia por interação.
- Alteração de voto, remoção, moderação, chegada tardia ou melhora da melhor
  retenção anterior exigem reconstrução controlada do alvo. O produtor precisa
  identificar revogações mesmo quando não houver novas interações.

A simulação processa dois milhões de curtidas em 200 lotes. A memória de
trabalho depende do lote atual e o estado entre janelas tem tamanho limitado.
O teste no emulador grava fragmentos imutáveis em paralelo. Ainda faltam o
produtor persistente, a coordenação do fechamento, a recuperação após falha
e medições de custo e concorrência reais. Não há agendador, escrita pública,
mudança de pesos ou alteração no ranking. Perfil e comunidade permanecem com
os ensaios anteriores.

## SCORING-R1.6.27 — Persistência e retomada no emulador

O adaptador openMediaWindowShadow usa a subcoleção de teste
testSignalWindows já presente na certificação de mídia. Seu uso fica
restrito ao emulador local de demonstração. Não há endpoint, trigger,
alteração de Rules nem escrita no score público. A origem continua
responsável por elegibilidade e revogação. O adaptador verifica caminho,
proprietário e versão do ativo ao fechar a janela.

O produtor envia fragmentos imutáveis pelo método persist. Uma repetição
idêntica é reconhecida e um conteúdo divergente é rejeitado. O método
close lê as partições em transação. Se faltar alguma, devolve os índices
pendentes e não grava estado parcial. O produtor pode reenviar apenas as
faltantes ou repetir o lote. As partições vazias também exigem confirmação.

O fechamento reutiliza advanceMediaWindow e cria dois registros atômicos
por intervalo. O vínculo indexado pelo início impede dois sucessores do
mesmo estado. O resultado indexado pelo fim serve como comprovante e
estado inicial do próximo lote. Cada chave inclui a identidade da mídia,
a versão do ativo e do modelo. A primeira janela começa em zero. As outras
exigem o resultado anterior. Uma confirmação perdida pode ser recuperada
repetindo close, mesmo depois de outros fechamentos. Não há ponteiro
mutável compartilhado por todas as interações nem consulta ao histórico.

A certificação de foto e vídeo substitui a gravação manual dos fragmentos
pelo adaptador. Cobre interrupção, retomada com outro cliente, concorrência,
conflitos, identidade da versão, duas janelas e equivalência com o recálculo.
Usa uma interação sintética adicional na segunda janela. Os registros de
teste são removidos ao final. A integração do produtor real, a reconstrução
por revogação, a retenção de comprovantes e os custos sob carga permanecem
pendentes antes de qualquer ativação.

## SCORING-R1.6.28 — Reconstrução seletiva de fotos e vídeos

A unidade de reconstrução é uma mídia em uma versão específica. Fragmentos
saturados e anônimos não permitem descontar um participante com exatidão.
Por isso, rebuild recebe do produtor a fotografia completa e autorizada
dessa mídia até o fim da última janela fechada. Uma retirada pode ser
representada pela ausência do evento ou pela perda de elegibilidade.
A mudança de nota conserva a data original. O produtor mantém identidade,
datas, versão e elegibilidade canônicas, sem enviar simultaneamente versões
antigas e novas do mesmo evento. O ensaio não consulta outras mídias.

A recomposição reutiliza mediaSignalSnapshot para recalcular as primeiras
visualizações, melhores retenções e primeiras respostas válidas por pessoa
e dia UTC. Nenhuma contribuição é rejuvenescida por usar a data da correção.
O custo depende do histórico da mídia afetada, O(n log n) em tempo e O(n)
em memória. A projeção normal não reconstrói o histórico.

O adaptador de emulador compara o digest esperado com o resultado vigente
e verifica em transação a versão da mídia e a ausência de sucessor. Uma
correção grava apenas uma substituição por fluxo em testSignalWindows.
Os registros originais permanecem imutáveis. Uma repetição idêntica recebe
o mesmo resultado. Divergência ou avanço simultâneo exige reler o estado
e preparar uma nova fotografia. Recibos anteriores ao corte são recusados.
A perda de elegibilidade da mídia impede a leitura do score e o avanço
até uma restauração explícita com evidência autorizada.

Após a correção o produtor deve usar o digest retornado em revision nas
janelas seguintes até outra correção e refazer o histórico dos participantes
afetados antes de gerar novos fragmentos. A revisão altera a identidade do
lote sem mudar a identidade da mídia. O fechamento consome o estado corrigido
e rejeita fragmentos preparados com a revisão antiga. Os fluxos sem correção
preservam as chaves originais. Há uma leitura adicional por fechamento.

A certificação exercita correções simuladas e retomada no emulador com
fotos e vídeos. Permanecem pendentes a integração com os produtores de
revogação, a obtenção consistente das evidências sob concorrência e a
reconstrução limitada por páginas para mídias muito grandes. Sem gatilho
de produção, alteração de pesos, escrita pública ou mudança de moderação.

## SCORING-R1.6.29 — Reconstrução paginada e efeito nos demais domínios

O ensaio pages no emulador mantém o mesmo replace transacional da R1.6.28.
O recálculo completo continua como referência de equivalência e caminho
de bloqueio imediato. O caminho paginado só aceita mídia elegível.
Nenhum consumidor público, peso ou autoridade de moderação foi alterado.

O produtor fornece uma fonte congelada e autorizada por alvo, versão,
instante final, identificação de snapshot e quantidade exata. Deve usar
chaves opacas estáveis de participantes e documentos, sem nomes ou contatos.
Cada evento canônico aparece uma vez, com a data original, em ordem crescente
de participante, data e desempate por tipo/id (comparação de strings JS).
Não misturar revisões. Uma lacuna ou repetição de posição exige consultar
progress e retomar pelo offset confirmado. A garantia de integridade do
conjunto de origem ainda depende do produtor.

1. append processa até 128 eventos. A cada página, grava em transação o
   cursor do participante em andamento e os totais intermediários por data.
   A melhor retenção só entra quando o participante termina.
2. reduce lê os totais em ordem cronológica pelo índice de key, com limite
   de 128 registros e cursor persistente. Registros do mesmo instante são
   somados antes da saturação e da média, mesmo ao cruzar páginas.
3. finish exige as duas etapas concluídas. A revisão esperada e a janela
   ainda precisam ser atuais. Nenhum estado parcial substitui o score.
   Uma confirmação perdida permite repetir finish.

A memória de trabalho do redutor depende do tamanho da página. O armazenamento
temporário e o trabalho total crescem com a entrada. A simulação de um milhão
de curtidas simultâneas mede os cursores serializados em memória. O emulador
exercita separadamente a retomada das duas etapas para foto e vídeo. Os
dados temporários ficam restritos ao ensaio e são limpos com a coleção de
teste. Antes de ativar, validar produtor com leitura consistente e paginação
na origem, descarte de tarefas abandonadas, custo de indexação e concorrência.

O ensaio integrado em profile/profile-contribution.policy.test.ts exercita
participantes compartilhados por foto, vídeo e comunidade. Compara o crédito
autoral incremental com a referência exaustiva após retirada e restauração.
O alcance do perfil deduplica pessoas entre mídias. Respostas comunitárias
afetam a autoria individual e a atividade coletiva conforme suas próprias
políticas. Não converter a nota coletiva em bônus automático do autor.

## SCORING-R1.6.30 — Auditoria integrada de pontuação e descoberta

Base 7d92e1a6, somente observação. Foram rastreados produtores, fórmulas,
projeções, filtros e ordenação. Não foi consultada configuração de produção.
Os testes exercitam as políticas existentes, sem instalar outra fórmula.

### Como os sinais chegam à tela

| Domínio | Cálculo | Consumo e limite |
| --- | --- | --- |
| Foto | media-engagement-score combina qualidade, engajamento e segurança em 25/45/30. Curtida integra reação. | get-public-media-discovery ordena TOP por score, publicação e ID. LATEST usa publicação e ID. A galeria PROFILE começa por orderIndex. |
| Vídeo | Com audiência ou retenção presentes, a composição é 20/30/10/10/30. A publicação inicializa os dois sinais em zero com segurança não avaliada. | TOP desempata score com espectadores únicos, visualizações, data e ID. Audiência pode persistir no desempate mesmo após eventual mudança da fórmula. |
| Comunidade | community-ranking.policy V2 usa qualidade, atividade e frescor em 25/45/30. V3 experimental usa 15/55/30 com crescimento, confiança e perdas. | get-community-discovery-page usa o modo efetivo do servidor. rankScore é fallback, discoveryScore é V2 e rankingCandidate.discoveryScore exige prontidão V3. A afinidade local não substitui o cursor. |
| Perfil | public-profile-media-metrics agrega acervo, visualizações, alcance único e reações. O crédito experimental de autoria combina votos e respostas diretas à pessoa. | get-public-profiles-page seleciona por atualização, busca nominal ou geografia. discovery-card-enrichment.service classifica candidatos elegíveis recebidos. O resultado local não estabelece uma posição global entre páginas. |

Todas as rotas de mídia inspecionadas exigem projeção pública aprovada e
verificam exposição e publicação. A segurança ausente zera o ranking.
A comunidade exige status e moderação ativos. Visitas, autoria e score
alto não autorizam exposição. A reação, o comentário e o voto pesam
respectivamente 2, 4 e 3 vezes a fração da nota máxima na base logarítmica.
A proteção de um comentário por participante/dia UTC é do ensaio temporal.
Não presumir que o contador histórico faça a mesma deduplicação.

### Simulações reproduzíveis

Fixtures em profile/profile-contribution.policy.test.ts, com qualidade 80
e segurança 100 nas mídias, 100 mil comentaristas na foto e 500 pessoas
com reprodução, retenção de 90% e curtida no vídeo. Perfil com os dois
itens. A comunidade parte de 250 membros e cresce até 500 publicações e
100 mídias. Sem nova atividade após o pico, cada linha usa o mesmo relógio.

| Dias | Foto experimental | Vídeo experimental | Engajamento do perfil experimental | Comunidade V2 | Candidata V3 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 95 | 95 | 58 | 71 | 84 |
| 30 | 73 | 60 | 11 | 63 | 75 |
| 90 | 56 | 50 | 6 | 56 | 35 |
| 180 | 51 | 47 | 6 | 48 | 18 |

São escalas distintas. Não somar as colunas. Os 6 pontos do perfil vêm
do acervo. Os pisos de mídia refletem qualidade e segurança preservadas.
Aos 90 dias, 20 comentários atuais rendem 86 pontos para uma concorrente.
A publicação antiga conserva 95 na fórmula acumulada, cai para 56 no ensaio
e volta a 91 com 40 participações novas. O TOP ainda lê o valor persistido.
A passagem do tempo sozinha não reordena documentos no Firestore.

Mil comentários do mesmo participante no mesmo dia valem 29 pontos
isolados de engajamento no ensaio. Mil participantes distintos chegam
a 100. Autointeração e eventos inelegíveis ficam em zero. Isso limita
repetição e não comprova independência entre contas coordenadas.
Na hipótese de autoria, uma pessoa em foto, vídeo e comunidade gera
0,156 de crédito, três pessoas distintas geram 0,420 e o bloqueio do
único participante zera sua parcela. A nota do coletivo não é atribuída
ao proprietário. Visitas recíprocas e recorrentes não geram crédito autoral.

### Exposição, recomendações e riscos antes de calibrar

- A queda simulada de 58 para 6 no perfil retiraria 3,12 pontos em all,
  15,60 em trending e 2,08 em compatible mantendo o restante fixo.
  São sensibilidades dos modos de discovery-profile-score.utils. A escala
  total depende dos pesos do modo. O avatar entra em qualidade e mídia,
  enquanto o volume do acervo entra em mídia e engajamento. Essa sobreposição
  merece comparação controlada antes de ajustar pesos.
- Sugestões atuam entre candidatos separados por até 2 pontos. Em all,
  visitas recentes podem adiantar até três posições ordinárias por até
  24 horas, sem mudar a nota. Amizades e interesses não acumulam esse
  deslocamento. O histórico visitado é cronológico. Reciprocidade de
  visita, compatibilidade e interesse pendente têm finalidades diferentes.
- O índice histórico de espectadores do perfil lê views das duas coleções
  no preenchimento inicial. Já o agregado corrente filtra PUBLIC e APPROVED.
  refreshPublicProfileMediaMetrics conserva o máximo entre a contagem anterior
  e a indexada. O cenário auditViewerScope em photo-social.e2e.mjs compara
  uma mídia aprovada, pendente e restaurada com o alcance só dos itens ativos.
  Definir a separação de histórico e alcance elegível antes da calibração.
- O caminho V3 usa campo aninhado na consulta e cursorData[orderField] na
  validação do cursor. Uma projeção aninhada comum não expõe uma chave
  literal com ponto. Certificar a segunda página antes de habilitar V3.
  Trata-se de risco identificado por leitura do código, sem ativação real.
- O recálculo temporal e a autoria continuam isolados. A integração requer
  fonte consistente, atualização de projeções, controle de custos e testes
  de paginação. Nenhuma recalibração, reexportação ou remoção nesta etapa.

## SCORING-R1.6.31 — Separação entre alcance histórico e elegível

O índice privado profile_viewers, preenchido pelas evidências anteriores e
pelas transações de visualização, preserva a audiência histórica por pessoa.
Os campos uniqueViewersCount/profileUniqueViewersCount utilizados hoje pela
fórmula permanecem históricos; o refresh conserva o máximo entre o contador
anterior e o índice. Não reinterpretar esses campos nem alterar a fórmula.

O agregado de mídia já filtra visibility PUBLIC e moderationStatus APPROVED.
O alcance elegível em observação é a união de espectadores distintos das
projeções de mídia desse mesmo escopo. A soma de pessoas únicas por mídia
não equivale à união por perfil. Fotos e vídeos com o mesmo ID permanecem
alvos distintos; uma pessoa presente nos dois conta uma vez na união.
A referência exclui autoatividade. Esse recorte não substitui as outras
autoridades de acesso, ciclo de vida do proprietário, bloqueio de atores
ou versão do ativo.

O ensaio em scripts/tests/photo-social.e2e.mjs usa dados fictícios no
emulador, duas fotos, um vídeo e quatro pessoas, uma compartilhada pelos
três alvos. Compara contagem histórica, união elegível, soma por mídia e
a fórmula vigente aplicada às duas entradas, sem publicar o candidato.

| Estado | Histórico | União elegível | Soma por mídia |
| --- | ---: | ---: | ---: |
| Três mídias aprovadas | 4 | 4 | 6 |
| Primeira foto pendente | 4 | 3 | 4 |
| Segunda foto privada | 4 | 2 | 2 |
| Projeção do vídeo ausente | 4 | 0 | 0 |
| Vídeo restaurado | 4 | 2 | 2 |
| Primeira foto restaurada | 4 | 3 | 4 |
| Todas restauradas | 4 | 4 | 6 |

A restauração é de mesma versão e usa a evidência de visualização preservada
na fixture; não simula reversão de exclusão física nem autoriza reaproveitar
eventos entre versões. A repetição do refresh deve manter os resultados.

A referência exaustiva serve apenas de oráculo de teste. Não acrescentar
leitura de subcoleções views ao refresh produtivo. Para a fase seguinte,
avaliar uma projeção derivada por participante e alvo/versão, com
idempotência, revisão de elegibilidade, processamento paginado de
revogações/restaurações e reconciliação de falhas. O estado de elegibilidade
continua sob autoridade de mídia e conta; não criar autoridade paralela.
O cálculo de alcance elegível não será fonte de autorização, não terá
identidades expostas ao cliente e não poderá manter benefício de mídia
inelegível na eventual promoção. Sem novo índice, trigger, escrita
produtiva, mudança de pesos, ranking ou configuração real nesta etapa.
A certificação de Media E2E deve demonstrar o ensaio antes de concluir
a etapa. O WebKit oficial continua bloqueador de lançamento; não reabrir
experimentos equivalentes sem hipótese material nova.

## SCORING-R1.6.32 — Modelo incremental de alcance elegível

R1.6.31 certificada: Quality Gate 50765016513 e Media E2E 50765016436
aprovados no commit aecccca7. O job de foto 156653487036 registrou os sete
estados previstos. Com nenhuma mídia elegível, o score atual conservou 4
pontos e o cálculo com a união elegível retornou 0; a restauração voltou a 19
em ambos. Histórico 4, união inicial 4 e soma por mídia 6. Somente emulador.

O modelo de referência incremental permanece dentro de
scoring/profile/profile-eligible-reach.shadow.test.ts, sem consumidor
produtivo. O estado da mídia chega do produtor autorizado com tipo, ID,
versão e revisão monotônica. O ensaio parte do fluxo completo desde o início;
não presume que uma mídia existente sem histórico carregado tenha zero
espectadores. A projeção registra a primeira participação por versão/ator.
A consulta só lê três contadores, sem varrer o histórico. A mesma pessoa
em vários alvos incrementa a união apenas na primeira associação ativa.
Ao remover uma associação, a pessoa só sai da união quando sua última
associação ativa desaparece.

A mudança de elegibilidade na mesma versão mantém as associações de origem
para retirada e restauração idempotentes. Uma substituição de versão não
herda espectadores antigos. A história do ensaio preserva pessoas já
observadas. Repetições idênticas não incrementam; revisões antigas, eventos
sem autorização e versões incompatíveis não avançam a projeção. Uma
revisão repetida com conteúdo divergente falha fechada. A origem deve
reconciliar evidências válidas que cheguem fora de ordem; rejeitá-las não
constitui uma política de perda permanente. O modelo não redefine o índice
histórico existente nem resolve a revogação individual de espectadores.

Complexidade no ensaio: O(1) amortizado por associação nova e O(1) para
ler contadores; O(k) para mudar uma mídia com k associações. Memória do
modelo em processo cresce com a quantidade de associações e participantes.
O teste de 128 mídias, 128.000 vínculos e 64.500 pessoas compara a referência
exaustiva nos pontos de controle. Repetir 10.000 eventos não altera a
projeção; retirar e restaurar uma mídia toca somente seus 1.000 vínculos.
Não equivale a uma medição de latência, custo ou capacidade de Firestore
em produção.

Próxima etapa: paginar a transição por mídia e versão, preservar idempotência
e retomada, evitar publicar união parcialmente revogada e medir contenção.
Não usar um documento por perfil atualizado por toda interação. Determinar
como o produtor garante a completude e a revisão das associações, inclusive
revogação individual/reconciliação de eventos atrasados. Somente depois
validar persistência e custos no emulador. Não há nova coleção, trigger,
autoridade de acesso, fórmula, peso nem consumidor de ranking nesta etapa;
o modelo permanece OBSERVE_ONLY. Certificação integral do build pendente.
WebKit oficial mantém o bloqueio de lançamento.

## SCORING-R1.6.33 — Transição paginada do alcance elegível

R1.6.32.1 certificada no commit 7cbb7e6c, Quality Gate 50781427523:
2.397 testes Functions, 3.959 Angular e 400 Rules aprovados. Os ensaios
integrados de Chromium, Chrome, Edge e Firefox também passaram. WebKit
oficial continua reprovado por pageerrors e permanece bloqueador da release.

O mesmo modelo de referência (sem segundo redutor) separa beginMedia,
advanceMedia e finishMedia. Uma transição por alvo/versão/revisão altera
até 128 associações por avanço. O ensaio conserva uma sequência de inserção
por alvo, além do Set de deduplicação, sem copiar o conjunto a cada página.
O cursor representa a próxima associação ainda não aplicada. Repetir
uma página confirmada retorna o cursor atual sem reaplicar deltas.
Cursor adiantado ou inválido é rejeitado. Uma revisão incompatível não
avança a tarefa. O novo estado da mídia só é consolidado ao final.

A mídia em transição não admite novas evidências no ensaio; uma revisão
mais recente retorna blocked e exige reentrega pelo produtor, não descarte.
Outras mídias podem continuar e ter transições independentes. A projeção
de alcance não é disponibilizada enquanto houver transições incompletas,
inclusive se uma delas já terminou. Não publicar o último alcance
conhecido como se ainda fosse válido. O histórico continua preservado e
uma nova versão não recebe o alcance da versão anterior.

O teste de 128.000 vínculos mantém a união esperada de 64.500 pessoas:
a retirada de uma mídia com 1.000 vínculos percorre oito páginas
(sete de 128 e uma de 104), reduz a união a 64.000 e a restauração
volta a 64.500. O teste de 300 vínculos verifica perda de confirmação,
repetição, bloqueio de projeção parcial, revisão concorrente e atividade
em outra mídia. Outro ensaio intercala duas transições, substituição de
versão e restauração com espectadores compartilhados.

Limites: o cursor e deltas são mantidos no mesmo processo e o avanço
é síncrono. A retomada simula perda de confirmação de página, não queda
de processo ou transação distribuída. O Set e a sequência consomem memória
proporcional ao acervo; apenas a quantidade de associações por avanço é
limitada. 128 é um tamanho de ensaio, não limite de escrita do Firestore.
Não foi medida contenção, custo ou latência de armazenamento real.
Não há uso produtivo, nova coleção, mudança de score ou remoção de testes.

Próxima etapa após Quality Gate: verificar atomicidade de cursor/deltas
e retomada após reinício no emulador, com isolamento por alvo/versão,
conflitos transacionais, reentrega de evidências bloqueadas e um mecanismo
de publicação que não dependa de um documento quente por perfil.
Separar essa prova da revogação individual e da integração produtiva;
não presumir completude da origem nem liberar V2.

## SCORING-R1.6.34 — Atomicidade e retomada em armazenamento

R1.6.33 certificada no commit 67937472, Quality Gate 50786238690:
2.399 testes Functions, 3.959 Angular e 400 Rules aprovados. Chromium,
Chrome, Edge e Firefox passaram; WebKit oficial permanece bloqueador.

O ensaio scripts/tests/eligible-reach-transaction.e2e.mjs é executado
no mesmo emulador isolado de test:media:callables:e2e, já exigido pelo
Quality Gate. Não é importado por Functions. Antes de inicializar o SDK,
valida o host de Firestore, a presença do hub e o projeto demonstrativo.
Cada execução tem raiz sintética exclusiva, removida ao final.

O fixture completo registra evidências por alvo/versão e referências
ativas por espectador. Uma transação lê a revisão da mídia, o cursor,
até 129 evidências ordenadas por ID (uma apenas para indicar próxima
página) e até 128 referências; modifica até 128 referências e o cursor
ou conclui a revisão na mesma transação. Não há documento global de
perfil atualizado por interação. Substituir a versão não copia evidências.
Novas evidências e revisões do alvo em processamento exigem reentrega.

O cenário verifica abortar antes do commit, recuperar a primeira página
confirmada por um processo Node independente que termina sem devolver
cursor, repetir uma confirmação perdida e disputar a mesma página com
dois workers. Intercala retirada/restauração de mídias com espectadores
compartilhados, reentrega evidência bloqueada e substitui uma versão.
O resultado esperado final é histórico 261, alcance 130 e 131 vínculos.
A leitura diagnóstica em transação recusa qualquer projeção enquanto
existir alvo pendente e compara as contagens depois da convergência.

A verificação local de sintaxe e as recusas fora do emulador/projeto
demonstrativo não equivalem à certificação de armazenamento. A execução
integral ainda depende do Quality Gate. A consulta diagnóstica lê todas
as referências; não é mecanismo de publicação escalável nem novo
consumidor de score. O tamanho de página é experimental; a prova não
garante capacidade, ausência de contenção entre alvos, recuperação após
queda do próprio emulador ou completude do produtor em produção.
Não altera regras, índices, pesos, autorizadores ou dados reais.

Próxima etapa após homologação: comparar uma projeção particionada de
contadores com o oráculo de união e medir contenção/retries por faixa
de espectadores, inclusive quando vários alvos compartilham audiência.
Preservar o bloqueio de publicação parcial; a revogação individual e
a integração com os produtores canônicos continuam pendentes.

## SCORING-R1.6.35 — Contadores particionados de alcance

R1.6.34 certificada no commit 1b03eca4, Quality Gate 50791452791.
O job 156742443868 registrou a recuperação com página 128, três páginas
na retirada inicial, abort, processo independente, dois workers,
reentrega e resultado histórico 261, elegível 130, vínculos 131.
2.399 testes Functions, 3.959 Angular e 400 Rules aprovados. Media E2E
50791452733 aprovado. WebKit continua bloqueador oficial de lançamento.

O mesmo ensaio transacional passa a manter 32 documentos de contagem
por raiz sintética. A partição é SHA-256 do identificador do espectador,
independente do alvo ou versão. A entrada inicial na história incrementa
uma vez o total histórico; a união muda somente na travessia zero/positivo
da referência do espectador. Vínculos variam por associação. Uma página
agrupa deltas por partição antes das escritas. Referências, cursor e os
contadores atingidos são alterados na mesma transação, com todas as
leituras antes das escritas. Uma página de 128 toca no máximo 32
contadores além das referências e do checkpoint; a proteção de revisão
e replays continua preservada.

A projeção candidata usa consulta de pendência (limit 1) e leitura
consistente de 32 documentos, independentemente do total de espectadores.
A referência exaustiva permanece exclusiva do ensaio: em cada checkpoint
confere o total e todas as partições contra as referências por pessoa.
A projeção falha fechada se faltar uma partição, e não fornece contagem
quando uma transição estiver em curso. Não se transforma em cache
autorizador ou publicador produtivo. O ensaio prévio continua verificando
recuperação; o abort agora verifica também todos os contadores.

O experimento de contenção usa quatro alvos concorrentes, quatro rodadas
de observação, mais replays sem alteração, em três cenários: quatro
partições diferentes (16 pessoas), uma partição com 16 pessoas distintas,
uma partição com quatro pessoas compartilhadas. Registra operações,
tentativas do callback SDK, retentativas, p50/p95 e tempo decorrido por
cenário; registra separadamente duas páginas com cursor repetido e duas
com audiência sobreposta. Não há limiar temporal de aprovação.
O oráculo verifica a união e os vínculos após cada cenário; o resultado
final esperado é histórico 297, elegível 166, vínculos 179. Bloqueios
pessimistas também podem aumentar latência sem repetir o callback.

32 é uma escolha experimental, não capacidade contratada nem garantia
de escrita distribuída sem contenção. Páginas grandes podem tocar todas
as partições; mesmo espectador em vários alvos continua a serializar
sua referência e a partição. A leitura limitada não resolve publicação
distribuída, atualização de posição global, completude do produtor,
revogação individual ou promoção V2. A verificação local de sintaxe,
deltas e distribuição das fixtures passou; o emulador ainda deve
certificar os resultados e registrar as métricas. Sem alterações em
Functions produtivas, índices, Rules, pesos, ranking ou configuração.

Próxima etapa: usar os dados de contenção para avaliar granularidade
de páginas/partições e evitar concentração de escritas em transições
simultâneas; depois definir reconciliação da evidência e revogação
individual com as autoridades existentes. Não ampliar produção antes
das provas de consistência e custo.

## SCORING-R1.6.36 — Incrementos atômicos e análise de granularidade

R1.6.35 certificada no commit 33f62aff, Quality Gate 50797477748 e
Media E2E 50797477707 aprovados. O job 156762913641 registrou:

| Cenário (4 workers, 16 operações) | Retentativas | p95 (ms) |
| --- | ---: | ---: |
| Partições distintas | 0 | 36 |
| Mesma partição, pessoas distintas | 13 | 3438 |
| Mesmos espectadores | 13 | 5281 |

As disputas de duas páginas repetidas e de audiência compartilhada
tiveram uma retentativa cada. O resultado foi histórico 297, elegível
166, vínculos 179. 2.399 testes Functions, 3.959 Angular e 400 Rules
aprovados. WebKit permanece bloqueador de lançamento.

Em vez de mudar imediatamente o número de partições, o ensaio compara
o read-modify-write anterior com FieldValue.increment para deltas
agrupados por partição. A variante candidata não lê os contadores na
transação de escrita. A leitura das referências por espectador, da
evidência e do cursor continua obrigatória, assim como a deduplicação
e a atomicidade entre cursor, referências e incrementos. O update
exige documento previamente criado; o ensaio remove uma partição
sintética e verifica que a projeção falha e que nem evidência nem
referência são criadas na transação recusada. Restaura apenas o dado
sintético após o teste.

As transições de recuperação e as seis rodadas de cenários (três por
estratégia) mantêm o mesmo oráculo, inclusive por partição. O modelo
read-modify-write fica somente como controle do ensaio, não como
fallback produtivo. Registra tentativas e retentativas do callback,
latências e leituras/escritas de contadores solicitadas em cada
tentativa; isso não equivale a cobrança real de documentos.
Replays não solicitam leituras nem escritas de contador.
Resultado esperado após ambos os grupos: histórico 333, elegível 202,
vínculos 227. A comparação de latência é exploratória e sequencial,
sem garantia estatística, sem limiar temporal de aprovação. A métrica
elapsedMs inclui a conferência do primeiro checkpoint do cenário.

Dimensionamento estrutural separado: 512 IDs sintéticos ordenados,
páginas 32/64/128 e partições 32/64/128. Para páginas de 128 foram
observadas em memória 125, 228 e 326 escritas de contador, respectivamente,
além de 512 referências e quatro checkpoints. Mais partições também
aumentam o custo da leitura consolidada. Essas contagens não são ensaio
de contenção nem faturamento. Nesta etapa permanecem 32 partições e
páginas de 128 até observar a alternativa no emulador.

O incremento elimina a leitura prévia, não a contenção de escrita
nem a serialização da referência de um mesmo espectador. Também não
valida o valor anterior do contador: depende de partições inicializadas
corretamente, produtor exclusivo e reconciliação independente; corrupção
numérica preexistente exige verificação específica antes de produção.
Nenhuma mudança produtiva, migração, regra ou promoção V2. Sintaxe e
fixtures de dimensionamento verificadas localmente; certificação
transacional e comparação real pendentes do CI.

Próxima etapa: analisar os resultados comparativos, decidir se o
incremento é aceitável no modelo, e preparar reconciliação de
contadores/evidências com barreira de consistência e revogação individual.
Não declarar escalabilidade ilimitada nem escolher shard count pela
latência de um único ensaio.

## SCORING-R1.6.37 — Reconciliação dos contadores derivados

R1.6.36: Quality Gate 50803318453 e Media E2E 50803318492 aprovados
no commit 13c33638. O log de R1.6.36 observou p95 antes/depois de
37/24 ms (partições distintas), 3419/26 ms (mesma partição com pessoas
distintas), 7053/3457 ms (espectadores compartilhados). Retentativas
respectivamente 0/0, 12/0 e 13/10. Resultado histórico 333, elegível
202, vínculos 227, com aborto por partição ausente certificado.
A variante de incrementos permanece candidata de observação.
WebKit continua bloqueador de lançamento.

O ensaio acrescenta uma barreira de manutenção por raiz sintética.
beginRepair só abre uma geração monotônica quando não há transição
pendente de alvo. beginMedia (begin no ensaio), advance, observe e
project leem a barreira na mesma transação; durante a manutenção,
mutações retornam blocked (exigem reentrega) e a projeção retorna
pending. O documento de controle não é escrito pelas interações
normais. A barreira evita mudança da fonte durante o percurso,
não substitui autorização ou autoridade de elegibilidade.

advanceRepair lê até 129 referências ordenadas por ID, acumula até
128 (uma de lookahead) nos 32 totais e persiste cursor e totais na
mesma transação. A geração, o cursor e o estado concluído protegem
contra repetição, adiantamento e replays atrasados. A tarefa pode
retomar com novo processo usando apenas o checkpoint durável.
finishRepair exige percurso concluído, compara os 32 contadores
e escreve somente partições divergentes ou ausentes; reabre a
projeção e grava a confirmação de geração no mesmo commit.
Uma confirmação perdida não repete a correção.

O cenário injeta deriva numérica plausível em um contador e remove
outro. Confere a detecção pelo oráculo, aborto de página, perda de
confirmação, retomada em outro processo, concorrência, bloqueio de
projeção e reentrega. A primeira recuperação deve corrigir duas
partições em três páginas de 333 referências. Uma segunda geração
rejeita referência negativa e fica bloqueada; depois da restauração
manual exclusivamente da fixture, termina sem escrita de contadores.
O modelo não corrige a fonte de evidência nem deduz valor de referência
inválida. Resultado esperado depois da reentrega: histórico 334,
elegível 203, vínculos 228. A sintaxe e a recusa sem emulador foram
verificadas localmente; certificação integral pendente.

A correção é exclusivamente sobre referências por pessoa já derivadas,
não reconcilia essas referências com a origem de visualizações. Uma
deriva positiva plausível pode passar numa leitura limitada antes da
auditoria; ainda não existe detector automático contínuo. A pausa global
do perfil durante o percurso é uma prova de consistência, não estratégia
escalável para o ranking de produção. O custo de leitura da barreira e
a latência devem ser avaliados. Nenhum arquivo produtivo, Rules, índice,
fórmula, fonte de autoridade ou dado real foi alterado.

Próxima etapa após certificação: delimitar reconciliação por partição,
com origem/revisão verificáveis e bloqueio isolado, sem congelar a
atividade de um perfil inteiro; depois reconciliar referências com
evidências canônicas e implementar revogação individual.

## SCORING-R1.6.38 — Reconciliação por partição

O Quality Gate 50809652501 e o Media E2E 50809652449 aprovaram a
R1.6.37 em 78208636. O job 156804208988 confirmou 333 referências em
três páginas, duas correções e zero reescritas de contador na repetição.
A retomada, a recusa de fonte inválida e a reentrega passaram no emulador.
O resultado foi histórico 334, alcance 203 e 228 vínculos.

O mesmo reconciliador aceita uma partição opcional. Cada referência
sintética recebe o índice derivado do ID do espectador. O percurso
filtra por esse índice, valida a distribuição dos resultados e só
consolida o contador selecionado. Uma geração não pode trocar de
partição. O percurso integral permanece disponível para auditoria
e para detectar inconsistências de distribuição que um filtro por
partição não enxerga. Não há migração de dados reais.

Durante o reparo localizado, observações de outras partições continuam
admitidas. O cenário registra duas observações externas em momentos
distintos, verifica que o reparo preserva o instante da última escrita
do outro contador e reentrega a observação bloqueada uma única vez.
O oráculo verifica os totais finais esperados de 337 pessoas históricas,
206 elegíveis e 231 vínculos. O Quality Gate 50815941936 aprovou o ensaio.

O ensaio admite uma manutenção por vez. Mudanças de elegibilidade de
mídia que podem afetar múltiplas partições e a projeção consolidada
continuam aguardando a conclusão. A leitura do controle da manutenção
ainda pode causar retentativas em observações externas. Uma referência
com índice ausente ou incorreto pode escapar ao filtro local. A completude
dos produtores e a revogação individual ainda exigem validação. Sem
alteração de ranking, Booster, Rules ou Functions produtivas.

## SCORING-R1.6.39 — Referências sem partição ou na partição errada

No emulador, a abertura do reparo localizado compara os IDs do índice com
a origem completa e verifica a distribuição derivada de cada ID. Em caso
de divergência, a mesma transação bloqueia todas as partições. A geração
preserva o escopo solicitado para reconhecer repetições. Cada página
corrige apenas o campo derivado slot junto com o avanço do cursor.
Contagens inválidas continuam interrompendo a operação.

O ensaio injeta duas falhas, aborta a primeira página, retoma e compara
os documentos e os instantes de escrita. Esperam-se duas correções de
índice e nenhuma reescrita na repetição. O custo da conferência inicial
é linear no total de referências e inclui a consulta da partição.
Essa estratégia fica restrita ao emulador. Para reverter o ensaio,
reverter o commit da R1.6.39. Sem migração ou efeito em produção.

## SCORING-R1.6.40 — Reconciliação das referências a partir das evidências

No emulador, a geração global 6 reconstrói o histórico pela união dos
espectadores de todas as versões retidas. Somente a versão atual de cada
alvo elegível contribui para a contagem individual. A conferência ocorre
antes da primeira página do reconciliador de contadores, sob o mesmo bloqueio.
O teste substitui um espectador histórico por outro fictício e troca duas
contagens na mesma partição. Os totais por partição continuam corretos.

O ensaio exige reversão integral da transação interrompida, restauração
exata das referências, repetição sem novas escritas e projeção bloqueada
até a conclusão. O custo inclui todas as evidências e referências em
uma transação. A fonte sintética conserva todos os alvos e versões desde
a versão 1. Os totais conhecidos são uma verificação adicional do ensaio
e não provam a completude de fontes reais. A exclusão de excedentes fica
restrita a esses dados sintéticos. Sem alteração de produtores, permissões,
ranking ou Booster. A reversão consiste em reverter o commit R1.6.40.

## SCORING-R1.6.41 — Reconciliação paginada das evidências

A geração 7 repete os defeitos da geração 6. A geração 8 confere a
idempotência. O ensaio integral permanece como referência independente.
A manutenção global bloqueia observações, transições e projeção enquanto
a coleta e a comparação estão em andamento. A etapa de contadores só
pode avançar após a conclusão da comparação.

Cada transação de coleta lê o controle, um alvo por vez, até 129 evidências
de uma versão e até 128 acumuladores temporários por espectador. A comparação
lê até 129 documentos de cada lado em ordem de ID e consome até 128 IDs
distintos. O registro temporário por geração é removido junto com a correção
e o avanço do cursor. O passo persistido rejeita saltos e evita reaplicação.
A prova cobre retomada após saída do processo, trabalhadores concorrentes
e cancelamento de uma página de comparação antes do commit.

O percurso total e o armazenamento temporário ainda crescem com a audiência.
A prova usa IDs ASCII, versões sequenciais retidas e totais sintéticos
conhecidos. A leitura exaustiva dos oráculos fica fora do caminho paginado.
Não há agendador produtivo nem limpeza automática de gerações abandonadas
fora da remoção da execução sintética. Reverter o commit R1.6.41 restaura
o ensaio anterior. Sem alteração de ranking, Booster ou dados reais.

## SCORING-R1.6.42 — Recuperação de reconciliação abandonada

No emulador, a geração 9 simula inatividade durante a comparação e depois
durante a conferência dos contadores. O relógio controlado usa 60 segundos
apenas para testar o limite. A retomada transacional verifica a geração e
o instante da última gravação do controle. O vencedor recebe um novo token.
Avanço e conclusão com token anterior são recusados. O cursor e o bloqueio
de projeção permanecem até a conclusão da geração.

A limpeza recebe uma geração conhecida e já encerrada da mesma execução.
Cada transação remove até 128 temporários, sempre a partir do início.
O teste injeta 129 resíduos na geração 8, aborta uma transação e verifica
a repetição sem exclusões adicionais e a preservação dos dados ativos.
Não há descoberta automática de gerações órfãs nem agendador em produção.
A recuperação exige a execução de outro trabalhador. Sem mudança de
ranking, Booster, dados reais ou permissões. Reverter o commit R1.6.42
restaura o ensaio anterior.

## SCORING-R1.6.43 — Revogação de uma evidência individual

No ensaio OBSERVE_ONLY, a decisão sintética por espectador, alvo e versão
tem revisão monotônica independente da revisão de mídia. Uma observação
repetida não restaura crédito. Uma revisão posterior pode restaurá-lo.
A transação atualiza decisão, referência e contador da partição em conjunto.
A audiência histórica é preservada. Exclusão de dados pessoais exige
tratamento próprio e está fora deste ensaio.

O cenário usa a mesma pessoa em uma foto e um vídeo. A retirada do primeiro
vínculo mantém 206 pessoas elegíveis. Ao retirar o segundo, espera-se
337 históricas, 205 elegíveis e 229 vínculos. Verificar que a republicação
do vídeo e a reconstrução paginada não recuperam crédito indevido, que a
reentrega de decisão após manutenção funciona e que a restauração explícita
volta a 337/206/231. O teste local em memória cobre deltas, repetição,
decisão antiga, aborto e restauração. A transação real depende do emulador.

A decisão simulada não autoriza acesso nem substitui as autoridades reais.
A prova cobre vínculos já existentes. Ainda falta tratar revogação anterior
à chegada da primeira evidência e propagação entre todos os alvos de um
ator. Nenhum dado real, fórmula, Booster ou permissão foi alterado.

## SCORING-R1.6.44 — Decisão anterior à primeira visualização

O ensaio de alcance guarda uma decisão antecipada por alvo, versão e
espectador em pendingViewerDecisions, separada das visualizações. Ela
não cria referência, crédito ou histórico. A reconstrução da geração 10
deve preservar a decisão pendente sem incluir o espectador nos totais.

Enquanto a decisão negar crédito, o evento retorna revoked. Depois de
uma liberação explícita, apenas uma observação que traga a revisão exata
dessa decisão pode criar o vínculo. Revisões antigas, futuras ou ausentes
não bastam. A transação transfere a decisão para o vínculo e remove a
pendência junto com os incrementos. Eventos repetidos não renovam crédito.
Uma decisão posterior de revogação mantém o histórico já adquirido.

O cenário exercita conflito, aborto, versão antiga, reentrega duplicada
e revogação posterior. Totais previstos de 338/207/232 após a admissão e
338/206/231 após a retirada. A simulação local serializada não mede
concorrência do Firestore. A validação integrada depende do Quality Gate.

A revisão é fornecida pela fixture sintética. Uma integração produtiva
precisaria de revisão confiável do produtor, controle da retenção de
pendências sem visualização e propagação entre alvos. Há uma leitura
adicional por transação de decisão ou visualização. Nenhuma alteração
comercial, de acesso ou de pontuação produtiva.

## SCORING-R1.6.45 — Revogação coordenada por espectador

Uma decisão sintética por pessoa no escopo de um perfil retira de uma
só vez o crédito agregado de suas mídias, preservando histórico e decisões
individuais. A referência mantém o subtotal por mídia. A projeção e o
reparo aplicam a exclusão da pessoa ao subtotal. A revisão do espectador
também protege as novas versões contra entregas atrasadas.

O ensaio retira dois vínculos e confere 339/206/231 na geração 11.
A substituição da foto e a restrição individual do vídeo persistem
após a liberação do espectador. Uma nova visualização na versão correta
e a liberação específica do vídeo devem restaurar 339/207/233.
A simulação local serializada cobre os deltas e a troca de versão.
Concorrência e reconstrução paginada ainda dependem do emulador.

A decisão requer leitura adicional por pessoa nas observações, decisões
individuais, páginas de mídia e reparos. A referência precisa estar íntegra.
O escopo é um perfil sintético. Sem integração com autoridades reais,
propagação entre perfis, alteração de acesso, Booster ou score produtivo.

## R1.6.46 — Leituras da revogação coordenada

No ensaio OBSERVE_ONLY, validar a decisão da pessoa antes de buscar o vínculo,
a referência e a decisão individual evita três leituras quando a pessoa está
revogada ou a revisão da pessoa está atrasada. A decisão repetida ou antiga
também dispensa a referência. O custo depende da distribuição dos eventos.

| Cenário | Documentos antes → depois | Escritas preparadas depois |
| --- | --- | --- |
| Pessoa revogada ou revisão da pessoa atrasada | 6 → 3 | 0 |
| Decisão repetida ou antiga | 3 → 2 | 0 |
| Retirada com um ou dois vínculos | 3 → 3 | 2 |
| Primeira visualização sem decisão individual | 6 → 6 | 3 |
| Visualização repetida na revisão vigente | 6 → 6 | 0 |
| Mídia pendente, inelegível ou desatualizada | 2 → 3 | 0 |
| Decisão bloqueada por reparo | 1 → 2 | 0 |

Os dois últimos casos refletem as leituras agrupadas da decisão com a mídia
ou com o controle do reparo. O ensaio instrumenta as chamadas pontuais por
tentativa do SDK e registra o número de tentativas e as operações da última
em actor transaction costs. Não mede faturamento, consultas nem tráfego real.
A referência negativa ou na partição errada deve abortar a revogação sem
alterar a decisão nem as 32 partições. O cenário restaura a referência antes
de conferir a projeção. Nenhuma mudança em produção ou nos boosters.

## R1.6.47 — Auditoria de saída de integridade e escala

Base avaliada em [fc496cbf](https://github.com/entretenimento-sexual/entretenimento/commit/fc496cbfdf5947cb27d313eb77752c073b3b9dac).
O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50877167926/job/157038993476)
executou o [ensaio de alcance](../../../scripts/tests/eligible-reach-transaction.e2e.mjs)
em OBSERVE_ONLY. Media E2E passou. WebKit segue pendente para lançamento.

| Critério | Evidência e limite |
| --- | --- |
| Falha e concorrência | R1.6.34 interrompe uma página e retoma em outro processo. R1.6.41 percorreu 492 evidências em 35 etapas por passagem. A segunda não corrigiu referências. |
| Recuperação | R1.6.42 retomou duas vezes, removeu 129 temporários e recuperou 337 históricos, 206 elegíveis e 231 vínculos. |
| Revogações | R1.6.43–45 cobrem decisão individual, antecipada e coordenada, evento atrasado, troca de versão e restauração. A retirada coordenada levou de 339/207/233 a 339/206/231 e a restauração desfez a diferença. |
| Custo pontual | R1.6.46 confirmou os nove cenários em uma tentativa cada, duas corrupções rejeitadas e 340/207/233. Não extrapolar para concorrência. |

### Custo e tempo

Por transação de coleta, ler um controle, até um alvo, até 129 evidências e
128 acumuladores. Na comparação, ler o controle e até 129 documentos de cada
lado para consumir até 128 IDs. Na reconstrução de contadores, ler o controle,
até 129 referências e 128 decisões. O documento extra detecta continuação.
O custo total depende de audiência, versões retidas e tentativas.

Em R1.6.36, com 16 operações por cenário, o incremento atômico na mesma
partição com pessoas distintas teve zero retentativas e p95 de 18 ms.
Com pessoas compartilhadas houve 14 retentativas e p95 de 3.525 ms.
Permanece contenção por pessoa. Medidas do emulador não definem capacidade
de produção nem faturamento. Dimensionamento real fica em R8.

O log anterior não isolava a duração da recuperação. A partir desta auditoria,
o registro R1.6.42 inclui recoveryScenarioMs, da disputa pela primeira retomada
até a confirmação do reparo final. Inclui limpeza, verificações de falha e a
segunda retomada. A inatividade de 60 segundos por abandono é simulada.
Registrar o valor observado na certificação, sem limiar arbitrário de tempo.

### Publicações e risco de duplicidade

| Superfície | Identidade e relação com o score |
| --- | --- |
| [Mural](../community/community-feed-write.handler.ts) | O documento operacional em community_feed_posts/{communityId}/items/{postId} associa actorUid à comunidade. postId vem de requestId. Texto e localização são publicações independentes de mídia. A resposta tem ID próprio e replyToPostId aponta para a origem. |
| [Foto do mural](../community/community-feed.model.ts) | O fluxo de escrita usa postId como photoId para o arquivo. Não inferir outra publicação de perfil nem conceder crédito extra só pela existência do anexo. |
| Projeções do mural | community_public_feed, community_feed_user_posts e community_explore_content_index derivam da escrita. Usar a origem operacional para conferir autoria e estado. Não somar as cópias como novos posts. |
| [Publicações do perfil visitado](../../../src/app/layout/other-user-profile-view/application/visited-profile-timeline.facade.ts) | A fachada combina páginas autorizadas de fotos e vídeos do titular. A mesma mídia exibida em duas abas continua sendo um item. |

Este mapa delimita as fontes examinadas. O inventário de consumidores e
duplicações de fórmula pertence à R1.7. A prova de crédito único entre domínios
no fluxo real pertence à R2.

### Decisão de passagem

O oráculo de partições usa referências. Uma troca de créditos pode preservar
totais. A auditoria final reutiliza a leitura integral da R1.6.40 para conferir
cada referência contra as evidências das versões retidas, antes de aplicar
a exclusão por pessoa. Com as escritas encerradas, compara o resultado com
a projeção e o oráculo das 32 partições. A varredura integral só atende à
massa sintética pequena e pressupõe versões sequenciais disponíveis.

Encerrar R1.6 para desenvolvimento quando o Quality Gate confirmar o tempo
do cenário e a auditoria final 340/207/233. Em caso de divergência, investigar
a primeira referência inconsistente antes de avançar. Preservar os ensaios
como regressão. Nenhuma fórmula, peso, chave comercial, regra de acesso ou
adaptador foi removido. Para reverter, restaurar apenas as alterações desta
etapa nos três arquivos a partir de fc496cbf, preservando edições posteriores.

## R2.1 — Comentário em foto do mural

Base [0b01b9f7](https://github.com/entretenimento-sexual/entretenimento/commit/0b01b9f736fe4e27d7c694f6536fc149f549bc75).
O [ensaio de comunidade](../../../scripts/tests/community-creation.e2e.mjs)
publica uma imagem sintética no emulador e repete o mesmo pedido de comentário.
Somente as leituras e comparações de score são OBSERVE_ONLY. A massa de teste
usa os handlers de publicação, comentário, consulta, moderação e exclusão.

| Destino | Evidência e limite |
| --- | --- |
| Origem | community_feed_posts/{communityId}/items/{postId}/comments/{commentId} identifica o evento lógico. O recibo inclui os três identificadores. O índice do participante aponta para a mesma origem. |
| Foto e publicação | A imagem pertence ao item do mural. Origem e projeção pública espelham um comentário. O anexo não cria um item em public_photos nem recebe outro crédito de mídia. |
| Autor | O observador usa o caminho operacional e as regras de consentimento. Dois exemplares do evento preservam o mesmo valor experimental. O bloqueio em qualquer direção retira a evidência e o desbloqueio permite reavaliá-la. |
| Comunidade | O aumento de commentCount na projeção alimenta interactionCount. O candidato V3 mede o crescimento entre duas leituras. A repetição da mesma linha de base não gera crescimento. |
| Descoberta | V3 é calculada em memória. A consulta real de comentários testa o filtro bilateral. A posição personalizada na tela e o ranking produtivo não são medidos aqui. |

Distinguir o reenvio do pedido da reentrega do evento do Firestore. O ensaio
reavalia a mesma transição duas vezes em memória e compara a soma bruta com
a contribuição por origem. O trigger syncCommunityFeedActivity aplica um
incremento sem recibo transacional. Uma repetição pode inflar a atividade.
A moderação reduz o contador do post, mas a política de crescimento positivo
não desfaz o histórico agregado. Não somar communityCommentShadow à V3.
O desbloqueio restaura a elegibilidade. Não se reativa um comentário removido.

Nenhuma fórmula, autoridade ou adaptação retirada. Preservar os controles
do mural e os limites comerciais. Para reverter o ensaio, restaurar só o
recorte R2.1 do script, deste documento e do roteiro a partir de 0b01b9f7.

## R2.2 — Reentrega concorrente no emulador

O [ensaio de comunidade](../../../scripts/tests/community-creation.e2e.mjs)
usa a transição de foto da R2.1 e o mesmo comentário operacional. Na massa
de teste, há um comentário novo identificável e incremento unitário.
Uma mudança de contador por si só não fornece esse identificador.

O controle chama quatro vezes em paralelo a função registrada em
syncCommunityFeedActivity com o mesmo evento sintético e os snapshots
originais. O grupo é descartável e o controle ocorre após as verificações
normais, com a publicação já excluída. O campo triggerExtra mede a diferença
no contador histórico do grupo. Não se mede a frequência de reenvio do serviço.

Em OBSERVE_ONLY, uma transação lê o recibo por caminho operacional e o
estado corrente usado por responseEvidence. A primeira entrega registra uma
unidade histórica. Mudanças posteriores aplicam apenas a diferença de
elegibilidade autoral. O indicador elegível é binário e não representa
o peso do autor, a visibilidade pública ou uma decisão comercial.
Recibo e totais de teste vivem em scoring_emulator_tests e são removidos
na limpeza. A falha injetada antes do commit deve deixar ambos ausentes.

O registro SCORING-R2.2 exige uma única alteração nas quatro entregas
iniciais e na concessão de consentimento. Repetir sem mudança não grava.
Os dois sentidos de bloqueio e o desbloqueio alternam o indicador. Após
moderação, reenvio e exclusão, permanece uma origem histórica sem crédito.
Somente o ensaio invoca essa comparação. Não há assinatura produtiva,
teste de carga, alteração de ranking ou autorização para deploy.
Preservar a política atual até provar a ligação entre a origem e o evento
de projeção em lotes e fora de ordem. Nenhum adaptador foi retirado.
Reverter apenas o recorte R2.2 do ensaio e dos documentos a partir de 4fd77e0f.

## R2.3.1 — Identidade de comentários distintos

Primeira intervenção da R2.3, em OBSERVE_ONLY: o mesmo
[ensaio de comunidade](../../../scripts/tests/community-creation.e2e.mjs)
cria uma publicação textual independente no grupo descartável, depois dos
controles R2.1/R2.2, sem reutilizar suas origens ou modificar seus contadores
de publicação. O callable real recebe três IDs de requisição distintos do
mesmo participante. A cada criação, o documento operacional, a resposta e
a transição unitária da projeção devem corresponder à origem identificada.
Os três caminhos de comentários, os índices do autor e os recibos são
conferidos; reentregar a segunda requisição após a terceira deve manter
três origens e os dois contadores em três, mesmo com o recibo histórico
informando dois. A limpeza inclui todas as novas origens, índices, recibos,
auditorias, notificações e a publicação de teste.

O registro SCORING-R2.3.1 documenta a distinção entre identidade de origem,
histórico e saldo corrente. O mapa de transições é apenas uma observação em
memória de operações sequenciais identificadas; não correlaciona eventos
assíncronos do gatilho nem prova reconciliação em lote. Não implica somar
três créditos autorais: a política atual de elegibilidade e limitação de
crédito permanece intacta. Não há nova autoridade, peso, ativação, deploy
ou retirada de legado.

Critério de saída: evidência do Quality Gate e dos três comentários únicos,
um replay sem incremento e contadores operacional/projetado iguais a três.
Certificado no commit 98e3221c, Quality Gate 51860639899, job 160334563947
([evidência](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51860639899/job/160334563947)),
com o registro SCORING-R2.3.1: origins=3, actors=1, replay=1,
operationalCount=3, projectedCount=3 e historicalReplayCount=2.
Os quatro workflows aplicáveis passaram.
Depois da certificação, testar a correlação fora de ordem, em lote,
reentregas concorrentes e revogação individual por moderação. Reversão:
restaurar somente o recorte R2.3.1 do ensaio e da documentação a partir de
d7c83add. R2.3 permanece aberta até completar esses controles.

## R2.3.2 — Entregas distintas, concorrência e moderação

O ensaio reaproveita exclusivamente as três origens operacionais e os
incrementos unitários correlacionados pelo callable da R2.3.1. A ordem
de entrega experimental começa pela terceira origem, seguida da primeira
em um lote com duplicação e, depois, da segunda em quatro lotes
concorrentes e sobrepostos. Cada transação deduplica seus próprios
insumos e lê recibos por hash do caminho operacional, documentos,
recibos do callable e as dependências correntes usadas por
responseEvidence. Registra uma unidade histórica por origem e somente
a diferença da elegibilidade individual. Recibos e totais de teste
ficam em scoring_emulator_tests e entram na limpeza mesmo em falha.

Após a contabilização das três origens, o callable real de moderação
remove somente o comentário intermediário. Os contadores operacional e
projetado devem cair para dois; o histórico deve permanecer em três,
com indicadores individuais [1, 0, 1]. Reenvio tardio da origem
moderada não pode restabelecer elegibilidade. Esses indicadores não
representam três créditos de autor nem alteram a política de limites.

A ordem e os lotes são simulados a partir de origens explicitamente
identificadas; o ensaio não liga eventos anônimos do gatilho à sua
origem automaticamente, nem estabelece recuperação produtiva após
expiração de recibos. Não há mudança de fórmula, autoridade, consumidor
real, infraestrutura ou deploy. Nenhum legado foi removido.
Critério de saída: Quality Gate registrar SCORING-R2.3.2 com uma
alteração nos quatro lotes concorrentes, histórico 3, elegíveis 2 e
estados individuais [1, 0, 1]. Certificado no commit fe1f7d18:
[Quality Gate 51890669141](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51890669141/job/160431124610),
SCORING-R2.3.2: initialOrder=[2,0,1], concurrent=4, concurrentChanges=1,
historical=3, eligible=2, perOrigin=[1,0,1], projectedCount=2.
Quatro workflows aprovados. R2.3 permanece em OBSERVE_ONLY.
Reversão: restaurar só o recorte R2.3.2 e seus registros documentais,
preservando a certificação R2.3.1.

## R2.3.3 — Identificação a partir da origem operacional

A R2.2 expôs a possibilidade de duplicação no gatilho
syncCommunityFeedActivity, cujo evento em community_public_feed não
carrega a identidade individual do comentário. Evitar inferir a origem
pelo saldo e evitar um novo cadastro de interações. O callable existente
grava atomicamente o comentário raiz, seu recibo em
community_feed_requests e os contadores. A política de atividade do
mural ganha um resolvedor puro, ainda sem consumidor produtivo:
resolveCommunityRootCommentOrigin exige caminho operacional, IDs,
ator, tipo e correspondência exata com o recibo do callable. Respostas
com citação, subcoleções legadas, recibo ausente, ação de moderação e
origem cruzada são rejeitados neste recorte de comentário raiz.
A associação retorna somente caminhos internos, não dados de ator.
Identidade histórica após remoção não concede crédito.

O ensaio registra uma assinatura isolada na coleção de comentários da
publicação descartável antes das criações; os eventos reais do listener
Firestore no emulador fornecem os caminhos e IDs, a partir dos quais são
lidos os recibos. O conjunto de origens é comparado ao das operações
certificadas, e o ledger R2.3.2 revalida cada identidade durante os
lotes e após moderação. A assinatura é encerrada também em falha.
Não há listener produtivo, novo índice, escrita de autoridade,
alteração de peso ou correção ativa do gatilho agregado. A escolha
da origem canônica evita dependência do contador para identificar
comentários, mas não substitui a futura definição de entrega,
retenção dos recibos e recuperação de origem após expiração.

Critério de saída: testes unitários de associação e rejeição, registro
SCORING-R2.3.3 no Quality Gate com observed=3, resolved=3,
modifiedByModeration=1 e anonymousProjectionRequiredForIdentity=false,
sem regressão nos ensaios anteriores. A entrega de criação observada
por listener do emulador não certifica um gatilho Cloud Functions.
Reversão: restaurar o recorte R2.3.3 do resolvedor, testes e documentação
a partir de fe1f7d18; preservar evidências R2.3.2.

### R2.3.3.1 — Recuperação da certificação

O commit bfaf1a19 produziu o registro esperado SCORING-R2.3.3:
observed=3, resolved=3, modifiedByModeration=1,
anonymousProjectionRequiredForIdentity=false. Media E2E, Chat Integrated
Browser e Pending Read Migration aprovados. O
[Quality Gate 51922880242](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51922880242/job/160534084031)
reprovou unicamente em functions_lint: max-len na linha 67 de
community-feed-activity.policy.ts (150 caracteres; limite 120).
O build/test de Functions, as Rules e o E2E de comunidade passaram.

A correção divide a expressão regular em segmentos, compilados uma vez
na mesma política, sem alterar a expressão, a associação histórica,
a elegibilidade, a configuração de lint ou o gatilho produtivo.
Manter os testes anteriores e OBSERVE_ONLY. Certificação integral ainda
pendente no novo commit; não declarar R2.3.3 concluída antes do gate.
Certificado no commit 35be7ba5, [Quality Gate 51925855576](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51925855576/job/160543549579):
lint, E2E de comunidade e os três workflows aplicáveis aprovados;
SCORING-R2.3.3 reproduziu observed=3, resolved=3, modifiedByModeration=1,
anonymousProjectionRequiredForIdentity=false. R2.3.3 aprovada no emulador.
Reversão: restaurar apenas a apresentação da expressão e este registro
a partir de bfaf1a19, o que reabriria a falha de lint.

## R2.3.4 — Recuperação pela auditoria após expiração do recibo

A política community-operational-retention define sete dias para
community_feed_requests; esses recibos são cercas de idempotência,
não evidência durável. O callable de criação grava atomicamente a
origem, recibo, índice e auditoria existente em
community_feed_audit/comment-ID. A auditoria fica fora dessa política
de retenção. O mesmo resolvedor da R2.3.3 passa a aceitar explicitamente
a prova de criação da auditoria: ação, caminho, IDs, ator, vínculo raiz
e instante original de criação exatamente correspondente ao documento.
Não aceitar moderação, outra origem ou instante divergente. A prova
não é autorização e não substitui a elegibilidade corrente.

O ensaio confirma o prazo real dos recibos, simula exclusivamente
sua exclusão física no emulador, reentrega as três origens pela
auditoria e exige zero gravações no ledger experimental. Depois simula
perda do ledger derivado e o reconstrói com as mesmas três origens
por leitura transacional dos documentos e auditorias, sem usar os
mapas em memória da criação para determinar identidade. Exigir
histórico 3, elegíveis 2, estados [1,0,1] após a moderação
anterior e zero reescritas na repetição. Não se simula a passagem real
de sete dias nem se testa o serviço TTL hospedado.

Sem alteração de retenção, novos documentos de autoridade, gatilhos
produtivos, consumidores ou política de pontuação. O resolvedor exige
a origem operacional existente; exclusão física ou expurgo da
auditoria impedem reconstrução por este caminho. A recuperação
de toda uma partição, paginação e custo em escala exigem solução
delimitada antes de qualquer ativação. Preservar OBSERVE_ONLY.

Critério de saída: testes de prova durável e rejeições, além do
registro SCORING-R2.3.4 no Quality Gate. Reversão: restaurar apenas
o recorte R2.3.4 do resolvedor, ensaio e documentação a partir de
35be7ba5, preservando as evidências da R2.3.3.

## R2.3.9 — Auditoria de encerramento

O [Quality Gate de 812ba1d4](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51944968260/job/160603753579)
registrou os oito ensaios no mesmo job. Os quatro workflows passaram.
Encerrar a R2.3 para desenvolvimento em OBSERVE_ONLY. A R2 continua
aberta para integração com os consumidores reais.

| Ensaio | Evidência observada |
| --- | --- |
| R2.3.1 | Três comentários de um participante, uma repetição e ambos os contadores em três. |
| R2.3.2 | Quatro lotes concorrentes produziram uma mudança. Após moderação, elegibilidade individual [1,0,1]. |
| R2.3.3 | Três origens observadas e identificadas, uma modificação por moderação. |
| R2.3.4 | Após remoção simulada dos três recibos, a auditoria recuperou três históricos e dois elegíveis, sem reescrita na repetição. |
| R2.3.5 | Páginas de 2, 2 e 1 documentos produziram 2, 0 e 1 alterações após interrupção. |
| R2.3.6 | Criação e moderação entre páginas exigiram duas correções individuais apesar do saldo estável. |
| R2.3.7 | Seis alternâncias deixaram a recuperação pendente com 86 leituras estimadas. A retomada estável usou 43 por chamada. |
| R2.3.8 | A versão lida na transação revelou o bloqueio transitório. Duas mudanças em seis páginas, zero em três páginas estáveis. |

O ensaio paginado cobre quatro origens conhecidas em uma publicação.
A comparação de revisões monitora um sentido de bloqueio. Mudanças
invisíveis a todas as leituras, perda da própria origem ou auditoria,
custo em escala e consistência global continuam fora do aceite.
As leituras são estimativas lógicas do ensaio. Os indicadores de
elegibilidade não determinam pesos autorais.

### Pendência de integração

Na mesma execução, o controle R2.2 invocou quatro vezes a mesma
transição no [gatilho atual](../community/sync-community-feed-activity.trigger.ts).
O contador recebeu quatro incrementos adicionais (triggerExtra=4).
O registro experimental manteve uma origem histórica (historical=1).
O gatilho aplica incremento e horário do servidor sobre a projeção
agregada. A medição comprova o risco de repetição no emulador.
A frequência em produção permanece desconhecida.

Para R2.4, comparar em isolamento o contador e o relógio antes e
depois de repetir a mesma transição. Exigir efeito único e preservar
o efeito de uma segunda origem legítima. Documentar a chave de
deduplicação, retenção, custo e reversão antes de propor ativação.
Preservar os testes de controle. Nenhuma alteração de código, peso,
autoridade, dado real ou infraestrutura nesta auditoria. Para reverter
o aceite, restaurar os trechos desta revisão documental em 812ba1d4.

## SCORING-R2.4.1 — Reentrega por versão no emulador

Após aprovação dos três workflows de 12bf8a22, o ensaio de criação
de comunidade preserva o controle R2.2 e testa separadamente uma
transação candidata em scoring_emulator_tests. OBSERVE_ONLY.
A chave é SHA-256 do caminho da projeção e do updateTime em segundos
e nanossegundos. Identifica uma versão gravada, sem provar unicidade
do comentário entre versões ou corrigir entregas fora de ordem.

Para cada uma das duas primeiras versões de comentários distintos,
quatro chamadas concorrentes devem produzir um único incremento.
Repetir a primeira versão após cada rodada deve preservar o documento
inteiro e seu updateTime. A segunda versão deve avançar o relógio
e elevar o contador de um para dois. Procurar SCORING-R2.4.1 no CI.

Cada tentativa lê um recibo. Uma versão inédita grava recibo e
agregado atomicamente. Contenção pode repetir leituras. Os recibos
duram apenas o ensaio e a limpeza em lote remove também o agregado.
Sem retenção definida para produção, expirar recibos reabriria a
janela de duplicação. Nenhuma ativação no gatilho ou mudança de pesos.
Reversão limitada ao ensaio e a esta seção.

## SCORING-R2.4.2 — Transação de atividade no backend

Os quatro workflows de 142038a6 passaram. No Quality Gate 51951341162,
o controle registrou quatro incrementos extras e o candidato processou
duas versões com quatro entregas por versão e zero escritas tardias.

O ensaio agora importa applyCommunityFeedActivityOnce do módulo do
gatilho. A montagem do incremento e dos horários é compartilhada com
syncCommunityFeedActivity. A transação só aceita destino na coleção
raiz scoring_emulator_tests com FIRESTORE_EMULATOR_HOST definido.
O gatilho registrado mantém o comportamento anterior e o controle R2.2.
Não há ativação em produção, implantação ou mudança de pesos.

Por tentativa, uma repetição lê o recibo. Uma versão inédita também
lê a comunidade na transação para validar origem e estado. Uma comunidade
arquivada deve manter seu horário sem consumir recibo. Após reativação
da fixture, a mesma versão deve ser aceita uma vez. A gravação do recibo
e a atualização do agregado são atômicas. Mantêm-se a chave, a limpeza
e as limitações de R2.4.1. Definir retenção e avaliar contenção antes
de ativar. Verificar os marcadores R2.4.1 e R2.4.2 no Quality Gate.
Para reverter, restaurar os trechos do gatilho, do ensaio e desta
documentação à versão 142038a6.

### R2.4.2.1 — Recuperação do Quality Gate 51954653055

Em 84dcee82, o SDK Firestore da raiz rejeitou ServerTimestampTransform
criado pela instalação de Functions. O ensaio passa a usar o cliente
de firebaseApp das Functions para destino, transação e limpeza. Mantém
as verificações de host, projeto e coleção. Os snapshots da raiz
fornecem apenas dados de entrada. Sem alteração no gatilho registrado.

O teste de mídia também recebeu 404 ao iniciar a sessão logo após
reativar o proprietário. A causa do atraso não foi comprovada.
Somente nessa preparação positiva, waitFor admite functions/not-found
por até 25 segundos e exige token na primeira resposta bem-sucedida.
Demais erros e verificações de revogação continuam imediatos.
Reversão restrita aos dois ensaios e a esta nota em 84dcee82.

### R2.4.3 — Versões concorrentes no mesmo agregado

Os quatro workflows de d16f1816 passaram. No Quality Gate 51958234628,
a mídia concluiu as verificações de revogação. O ensaio do backend
registrou zero gravações em comunidade arquivada e em repetição tardia.

Em um novo agregado isolado, submeter duas versões de comentários
distintos duas vezes cada, alternadas, começando pela mais recente.
Cada versão deve produzir um único efeito. Exigir contador dois e
dois recibos. Repetir o lote e conferir conteúdo e horário do agregado,
identidade e horário de ambos os recibos. Aguardar todas as respostas
antes da limpeza, inclusive em falha. Manter o controle sequencial.
O marcador SCORING-R2.4.3 depende de todas essas verificações.

A ordem de submissão não garante ordem de confirmação. O ensaio não
mede capacidade em escala nem resolve o tratamento de eventos antigos
inéditos. OBSERVE_ONLY, sem ativação ou alteração de retenção.
Reversão limitada a esta seção e ao cenário misto em community-creation.e2e.mjs.

### R2.4.4 — Primeira entrega fora de ordem

Os quatro workflows de 79ce1930 passaram após reexecução do Firefox
(job 160671088232). A causa do timeout inicial continua indeterminada.

No candidato isolado, updatedAt marca a escrita no agregado. O relógio
de relevância mantém o maior horário entre o valor Timestamp existente
e updateTime da projeção, comparando segundos e nanossegundos dentro da
transação. Esse horário representa a gravação da projeção e pode diferir
da ação original. A repetição de uma versão continua sem escritas.

O cenário inverso confirma a segunda versão antes de entregar a primeira.
Exige dois incrementos, dois recibos, relógio da segunda versão e nenhuma
reescrita na repetição da primeira. Os cenários sequencial e concorrente
também verificam o horário exato da projeção. O gatilho registrado mantém
o comportamento anterior. Sem implantação. Reversão pelos trechos desta
etapa no módulo, ensaio e documentação em 79ce1930.

### R2.4.5 — Isolamento por comunidade no emulador

Os quatro workflows de 1766c611 passaram. O Quality Gate 51971371321
confirmou reverse=2 e clockPreserved=true.

O destino de teste usa ID aleatório. Por isso o ensaio grava communityId
no próprio agregado. A transação candidata exige o caminho exato
community_public_feed/{communityId}/items/{itemId} e confere a comunidade
do caminho com o vínculo lido dentro da transação. O controle registrado
já deriva o destino do caminho e permanece inalterado.

Exigir zero escritas e zero recibos para destino ativo sem vínculo ou
vinculado a outra comunidade. Depois de testar também o estado arquivado,
reativar com o vínculo correto e exigir um único incremento para a mesma
versão. O marcador R2.4.5 confirma esses controles. Campo exclusivo da
fixture, sem migração, ativação ou mudança de esquema em produção.
Reversão pelos trechos do módulo, ensaio e desta nota em 1766c611.

### R2.4.6 — Retenção de recibos no emulador

Os quatro workflows de fc6a5416 passaram. O Quality Gate 51974701637
confirmou dois vínculos rejeitados, zero escritas indevidas e um crédito.

O recibo experimental registra versionAt da projeção. Para simular uma
janela já conciliada, o teste grava activityClosedThrough e exclui um
recibo no mesmo lote no alvo descartável. A transação rejeita versões
até esse instante inclusive, mesmo sem recibo. Exigir quatro reentregas
sem escrita, nova versão aceita uma vez, contador dois e um recibo final.
Sem fronteira, continua valendo o ensaio de ordem inversa.

Limite crítico para ativação futura — a fronteira também exclui uma
primeira entrega atrasada dentro da janela encerrada. Só avançar após
comprovar completude e conciliação de todas as origens da comunidade,
sem retrocesso. O horário social não comprova completude. Nenhum TTL,
prazo comercial, coletor ou mudança em produção. Reversão pelos trechos
do ensaio, módulo e nota desta etapa em fc6a5416.

### R2.4.7 — Lacuna na janela de retenção

Os quatro workflows de 20266143 passaram após reexecução do Chromium R2
(job 160717122457). A causa dos dois HTTP 429 anteriores continua aberta.

No emulador, a janela conhecida contém as versões 1 e 2 da mesma
publicação. Com recibos 2 e 3 disponíveis, a transação deve recusar
o fechamento. A contagem isolada daria um falso positivo. Usar a mesma
chave do backend para conferir cada recibo esperado. Após receber 1,
fechar até 2 e retirar ambos os recibos atomicamente. Exigir contador
três, relógio da versão 3, recibo 3 intacto e reentregas sem incremento.

O conjunto esperado é fornecido pelo ensaio. A descoberta completa de
origens em produção permanece pendente. Sem coletor ou ativação real.
Reversão pelos trechos do ensaio, módulo e nota em 20266143.

### R2.4.8 — Reconciliação de comentários de primeiro nível no emulador

Os quatro workflows de 39bdc448 passaram. No Quality Gate 51987598559
a lacuna bloqueou o fechamento, com três créditos e um recibo final.

O cenário de lacuna consulta os comentários da publicação e valida
cada origem com community_feed_requests e resolveCommunityRootCommentOrigin.
A transação cruza o caminho operacional com a versão capturada após cada
comando sequencial. Para a janela até a segunda versão, descobre os recibos
ausentes e retorna sem escrever. Fora da transação, reaplica só as versões
pendentes pela rotina idempotente. Uma nova leitura transacional verifica
os recibos antes de fechar e limpar a janela. O teste exige recuperar uma
origem e preservar o terceiro recibo. Marcador SCORING-R2.4.8.

Limite do ensaio por publicação de 32 comentários com leitura de um extra
para detectar excesso. Conjunto vazio, cobertura incompleta ou evidência
inválida interrompem o teste. O vínculo histórico ainda depende de snapshots
capturados no processo. Sem reconstrução após reinício, varredura global,
limpeza real ou mudança no gatilho. Reversão pelos trechos do ensaio e
desta seção em 39bdc448.

### R2.4.9 — Recuperação em processos independentes

Em 2a92ae60, os quatro workflows passaram. O Quality Gate 51991598394
registrou três origens e uma recuperação com snapshots em memória.

No cenário de lacuna, um lote grava o alvo e um diário descartável
por versão no emulador. Guarda caminhos, instante, tipo, estado,
moderação e contagem anterior e posterior, sem corpo de comentário.
O processo pai aplica as versões 2 e 3. O primeiro processo novo recebe
apenas o ID do alvo, lê o diário e cruza os comentários e comprovantes
canônicos. Deve recuperar 1 sem fechar a janela. Outro processo novo
repete a leitura e só então pode retirar os recibos 1 e 2. O pai confere
contador, horário, recibo posterior e reentregas e remove o diário.

Limite de 32 versões de uma publicação. O diário é imutável durante
o ensaio e acrescenta uma escrita por versão e leitura a cada retomada.
O teste cobre reinício do processo de reconciliação com Firestore
disponível. A captura inicial ainda é feita pelo ensaio. Não cobre
falha antes de gravar o diário nem reinício do emulador. Sem implantação.
Reversão em 2a92ae60 pelos trechos do ensaio e desta nota, retirando
a chamada ao auxiliar community-activity-recovery.mjs.

### R2.4.10 — Retomada após fechamento confirmado no Firestore

Em 046bba00 os quatro workflows passaram, incluindo 8/8 no chat.
O ensaio anterior encerrava com erro se a confirmação do fechamento
se perdesse e o processo fosse executado novamente.

O fechamento grava na mesma transação o instante e as chaves ordenadas
das versões encerradas e remove os recibos correspondentes. Um terceiro
processo valida comunidade, publicação, limite, conjunto exato de versões
e ausência dos recibos encerrados. Divergências interrompem a execução.
Exigir alreadyClosed, zero recuperações, mesmo updateTime do agregado,
contador três e recibo posterior intacto.

Somente no emulador, uma janela por alvo e até 32 versões. O manifesto
adiciona armazenamento ao alvo descartável. Não define retenção em
produção. Reversão nos dois scripts de teste e nesta seção em 046bba00.

### R2.4.11 — Fechamento concorrente no emulador

Em 46bd1c86 os quatro workflows passaram. O Quality Gate 52005181849
confirmou reconhecimento da janela encerrada sem nova escrita.

O ensaio agora usa quatro processos Node. O primeiro recupera a lacuna.
Dois são iniciados em paralelo para o mesmo alvo, sem ordem imposta.
Exigir exatamente um fechamento e um reconhecimento de janela encerrada,
ambos sem recuperações adicionais. Aguardar ambos mesmo em caso de erro.
O quarto processo verifica novamente a janela após a conclusão dos dois.
Manter os controles de contador, horário, recibo posterior e reentrega.

O lançamento paralelo não garante sobreposição das transações no servidor
nem mede capacidade de produção. Sem mudanças no gatilho ou em dados reais.
Reversão pelos trechos do ensaio e desta nota em 46bd1c86.

### R2.4.12 — Recuperação concorrente da mesma lacuna

Os quatro workflows de cabbea72 passaram. O Quality Gate 52009692241
confirmou um fechamento e um reconhecimento entre dois processos.

O ensaio passa a iniciar cinco processos. Os dois primeiros gravam
sinais temporários em ready e precisam confirmar a mesma chave pendente
antes de aplicar a versão. Exigir uma recuperação e uma confirmação
do recibo pelo outro processo. Um retorno falso isolado é insuficiente.
Conferir applied e o instante exato da versão. A espera pelo outro
processo é limitada a 20 segundos. O encerramento continua separado
em dois processos e o quinto verifica a retomada sem escritas.
A limpeza inclui os sinais de sincronização e o diário.

Somente no emulador. A barreira garante que os dois observaram a lacuna,
sem garantir execução simultânea das transações. Não cobre fechamento
durante a confirmação. Reversão pelos dois scripts e esta nota em cabbea72.

<a id="r2413"></a>
### R2.4.13 — Auditoria de prontidão para integração

**Decisão.** Encerrar a demonstração isolada por versão em OBSERVE_ONLY.
A integração efetiva e o aceite de R2 permanecem abertos. Sem implantação.

No commit 38b48bf4 os quatro workflows passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52012946101/job/160819331795)
registrou os doze cenários R2.4.1 a R2.4.12. Dois processos observaram a
mesma lacuna, um recuperou a contribuição e o outro confirmou o recibo.
Um dos dois processos seguintes fechou a janela. O outro reconheceu o
fechamento. A retomada final preservou três créditos e um recibo posterior.

**Limite da prova.** No mesmo job, o controle R2.2 registrou triggerExtra=4
em quatro chamadas diretas repetidas. Isso demonstra duplicação possível,
sem estimar frequência real. Em [syncCommunityFeedActivity](../community/sync-community-feed-activity.trigger.ts)
o caminho registrado ainda chama update com incremento e horário do servidor.
A transação candidata só aceita scoring_emulator_tests no emulador.
A chave identifica uma versão da projeção. Duas versões distintas podem
representar a mesma interação.

**Próxima entrega R2.5.** Executar o caminho registrado no emulador com
destino descartável e uma única rotina de escrita por evento. Derivar o
destino do caminho canônico. Preservar a verificação de elegibilidade na
transação. Repetir uma transição válida quatro vezes, exigir apenas um
incremento e nenhuma renovação posterior do relógio. Entregar outra origem
válida e exigir novo incremento. Incluir evento atrasado, comunidade
arquivada e falha antes do commit. Comparar resultados com o controle
histórico sem manter dois escritores ativos. Não alterar produção nessa etapa.

**Condições para ativação posterior**

- O [ensaio](../../../scripts/tests/community-creation.e2e.mjs) monta o diário
  após observar os comandos. Definir captura durável na origem e provar
  recuperação após interrupção antes da gravação desse diário.
- A [reconciliação](../../../scripts/tests/community-activity-recovery.mjs)
  cobre uma publicação e até 32 versões. Antes de descartar recibos, provar
  cobertura de toda a comunidade com paginação, alterações concorrentes e
  entrega tardia. Sem essa prova, manter a limpeza desativada.
- Medir leituras, escritas, tentativas repetidas e latência por comunidade
  sob carga. A versão inédita elegível lê recibo e agregado e grava ambos.
  Essa conta exclui diário, reconciliação e novas tentativas.
- Testar transição e reversão sem reaplicar eventos já reconhecidos.
  Preservar recibos e comparar contadores antes de qualquer implantação.

O [roadmap](ROADMAP.md) registra separadamente o teto experimental de
visitas da R4. Esta revisão altera apenas documentação. Para desfazer,
restaurar os trechos desta revisão em 38b48bf4.

### SCORING-R2.5 — Gatilho registrado no emulador

Os três workflows da auditoria d82866fe passaram. No projeto
demo-entretenimento-media-e2e com FIRESTORE_EMULATOR_HOST igual a
127.0.0.1:18080, syncCommunityFeedActivity agora usa a transação
applyCommunityFeedActivityOnce e retorna antes da atualização anterior.
O ID da comunidade deve coincidir com o caminho da projeção e o item
com o parâmetro do evento. As demais configurações mantêm a escrita
anterior. Sem deploy, alteração de pesos, Rules ou coleta automática.

O controle R2.2 passa a exigir recibo da entrega pelo emulador e zero
incrementos extras contra quatro em 38b48bf4. Em outro destino descartável,
o ensaio R2.5 chama o handler diretamente com snapshots adaptados.
Exigir recusa de comunidade arquivada, erro antes da escrita por limite
inválido, uma contribuição em quatro entregas simultâneas, repetição
sem escrita, preservação do relógio com atraso e avanço na versão nova.
A falha de validação não simula indisponibilidade durante o commit.

Recibos em communities/{id}/versions são restritos a este ensaio no
projeto demo. Sem garantia de limpeza automática dos recibos de eventos
normais. A ativação real continua condicionada aos critérios de R2.4.13.
Reversão pelos trechos do gatilho, ensaio e documentação em d82866fe,
reiniciando o ambiente descartável sem reaproveitar seus agregados.

### SCORING-R2.6 — Rastreabilidade de comentário na foto do mural

Os quatro workflows de d325c657 passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52021148776/job/160845581472)
registrou triggerExtra=0 e três contribuições com três recibos no emulador.

O cenário R2.1 vincula o comentário criado à versão observada em uma
publicação isolada. R2.6 cruza em uma leitura transacional por etapa o
recibo do gatilho, a origem operacional, o histórico experimental, as
condições de acesso e os caminhos de mídia do perfil. Exigir uma unidade
de crescimento inicial e recibo de versão intacto nas dez etapas. Outras
interações legítimas podem alterar o total comunitário depois dessa versão.

O crédito comunitário calculado para o autor começa em zero sem consentimento,
passa a 0,2 quando elegível, zera sob bloqueio em cada sentido, volta após
cada desbloqueio e permanece zero após moderação e exclusão. A origem já
creditada deve contribuir zero adicional. Os valores são do cenário de
teste. O histórico continua em um mesmo com elegibilidade zero.

A foto pertence ao mural. Nos IDs do ensaio, exigir ausência de ativo e
comentário espelhados em public_photos e public_videos. Isso não certifica
interações em vídeos ou fotos independentes, afinidade pessoal, ordenação
das telas ou pontuação publicada no perfil. A correlação controlada não
reconstrói a identidade a partir de contadores agregados em produção.
Sem alteração de pesos ou deploy. Reversão pelos trechos do ensaio,
desta seção e do roteiro em d325c657.

### SCORING-R2.6.1 — Crédito de autoria por combinação de fontes

Os quatro workflows de 283a7af5 passaram. O Quality Gate 52024459534
registrou dez etapas da foto do mural, crescimento um, zero incremento
extra e zero cópias nos caminhos de mídia verificados.

No ensaio de avaliações independentes, a mesma pessoa atribui nota cinco
à foto e ao vídeo e participa da comunidade. Na repetição sem escrita,
usar a mesma leitura transacional e o mesmo horário para oito combinações.
O vetor subsets segue a ordem sem fontes, foto, vídeo, foto e vídeo,
comunidade, foto e comunidade, vídeo e comunidade, todas. Exigir crédito
positivo de cada mídia isolada. Para os pares e o conjunto completo,
comparar com os resultados do cenário operacional. Em cada combinação,
conferir equivalência entre cálculo integral e incremental e repetir
os eventos comunitários sem alterar o resultado.

Sem leituras adicionais ou alteração dos pesos. As funções de autoria
são modelos de teste em OBSERVE_ONLY. O resultado não certifica score
publicado, engajamento por curtidas ou comentários de mídias independentes.
Reversão pelos trechos do ensaio, desta seção e do roteiro em 283a7af5.

### SCORING-R2.6.2 — Troca de fontes e reversão do crédito

Os quatro workflows de c2af2dda passaram após reexecução do WebKit
(job 160874809666). O Quality Gate 52027480631 confirmou as oito
combinações. Foto, vídeo e comunidade isolados deram 0,14 cada no
cenário. Só comparar o total poderia esconder uma contribuição antiga.

Para cada par ordenado das oito combinações, reconstruir o estado
incremental do participante, aplicar o destino e comparar o crédito
com o cálculo integral. Comparar também resumo e contribuição individual
com o estado construído do zero. Recriar a instância, repetir o destino
e voltar à origem exigindo os mesmos estados. São 56 mudanças e oito
permanências. Usar a leitura existente e o mesmo relógio.

Ensaio em memória com um participante, sem reinício do processo ou
persistência adicional. Não altera pesos ou produção. Reversão pelos
trechos do ensaio, desta nota e do roteiro em c2af2dda.

### SCORING-R2.6.3 — Isolamento do crédito entre participantes

Os quatro workflows de eaef8213 passaram. O Quality Gate 52030967527
registrou 64 transições de um participante. O novo ensaio mantém essas
verificações e combina cada uma das oito configurações com um segundo
avaliador sintético das mesmas mídias, sem participação comunitária.

Bloquear cada participante duas vezes e conferir o total recalculado,
a remoção da contribuição individual e a preservação do outro registro.
Restaurar e comparar com o estado inicial. Em cada combinação, bloquear
também ambos, exigir zero e restaurar em ordem inversa. O marcador
isolation conta os 16 casos individuais, incluindo ausência de crédito.

Simulação de autoria em memória com sinal de bloqueio explícito. Não
exercita acesso real de outra conta nem altera pesos ou gravações.
Reversão pelos trechos do ensaio, desta nota e do roteiro em eaef8213.

### SCORING-R2.6.4 — Concorrência sobre o crédito persistido

Os quatro workflows de a973c2f0 passaram. O Quality Gate 52033837064
confirmou os 16 casos individuais da simulação em memória.

Em scoring_emulator_tests, iniciar duas transações para o mesmo resumo.
Cada uma lê o agregado e somente o registro individual afetado. A primeira
pessoa conserva os eventos comunitários e as duas têm as mesmas notas
de mídia. A segunda é simulada. Comparar o resumo e as contribuições
persistidas com uma reconstrução do zero e conferir o score integral.
Repetir o par sem alterar os três horários de gravação. Bloquear e
restaurar cada participante sem regravar o registro do outro.

O ensaio acrescenta leituras e escritas descartáveis ao emulador.
A submissão paralela não garante sobreposição no servidor. Os sinais
de bloqueio são simulados e o modelo de autoria permanece experimental.
Sem mudança em pesos, perfil publicado ou produção. Reversão pelos
trechos do ensaio, desta nota e do roteiro em a973c2f0.

### SCORING-R2.6.5 — Desbloqueio parcial e crédito do autor

Os quatro workflows de 312135e7 passaram. O Quality Gate 52038737043
confirmou duas restaurações e zero regravações na repetição.

No ensaio de dois participantes, substituir o parâmetro de bloqueio pela
leitura transacional das duas direções. Usar buildBilateralBlockPaths
sob o alvo descartável e isBilateralBlockActive para a decisão. Cada
tentativa lê quatro documentos em vez de dois. Manter as avaliações e
eventos disponíveis para simular uma notificação atrasada.

Inverter a ordem dos bloqueios entre os participantes. Depois de remover
só o primeiro bloqueio, repetir duas atualizações em paralelo. Exigir
crédito individual ausente, resumo e registro do outro participante sem
reescrita. Restaurar somente após retirar o último bloqueio. A limpeza
inclui as duas direções de cada par. O teste usa documentos sintéticos
no emulador e não certifica a interface ou a publicação do score.
Reversão pelos trechos do ensaio, desta nota e do roteiro em 312135e7.

### SCORING-R2.6.6 — Bloqueio bilateral no processamento automático

Os quatro workflows de 76ac2094 passaram. O Quality Gate 52041580306
confirmou duas liberações parciais sem crédito prematuro no alvo isolado.

No emulador, usar os caminhos operacionais de bloqueio entre autor e
participante com notas cinco em foto e vídeo e duas respostas comunitárias.
Ativar os dois sentidos e desativar um por vez, reativando o primeiro
antes de desativar o segundo. Para cada mudança, exigir recibo da revisão
e conclusão do processamento automático com crédito zero. Conferir também
que o resumo de referência não foi regravado e a contribuição segue ausente.
Remover o último bloqueio ativo deve restaurar 0,156 neste cenário.
Excluir o documento inativo restante não deve somar novo crédito.

Sem mudança de política, pesos ou produção. O ensaio observa o crédito
calculado no emulador e não cobre a interface. Reversão pelos trechos
do ensaio, desta nota e do roteiro em 76ac2094.

### SCORING-R2.6.7 — Revalidar fontes após desbloqueio

Os quatro workflows de 1b77ce7e passaram. O Quality Gate 52079657700
confirmou dois desbloqueios parciais com crédito zero e restauração
de 0,156 quando todas as fontes permaneceram elegíveis.

O cenário agora altera duas fontes durante o último bloqueio. Desativar
reações na publicação da foto e ocultar a participação na comunidade.
Exigir zero e resumo sem reescrita. Após o desbloqueio, somente o vídeo
contribui (0,14). Excluir o bloqueio já inativo deve preservar esse valor.
Reativar reações da foto eleva o total a 0,153. Só após restaurar a
visibilidade da participação o total volta a 0,156. O marcador R2.6.6
registra o estado final após essas restaurações.

Em cada etapa conferir o cálculo de referência, a observação do autor e
a entrega automática da revisão no emulador. Valores específicos do ensaio,
sem alteração de pesos ou publicação no perfil. Para reverter, restaurar
os trechos do ensaio, desta nota e do roteiro em 1b77ce7e.

<a id="r268"></a>
### SCORING-R2.6.8 — Auditoria de encerramento do crédito de autoria

**Decisão.** Encerrar a validação experimental da R2.6. Manter R2 aberta
até demonstrar convergência entre backend e telas. A ativação pública
continua pendente. Esta revisão altera somente documentação.

**Evidência.** Os quatro workflows de [5f579f3c](https://github.com/entretenimento-sexual/entretenimento/commit/5f579f3ccb75785d2159bd442e0f0b1b5cdbc70d)
passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52091315958/job/161070557375)
registrou os oito cenários abaixo. Marcadores repetidos foram considerados
uma única vez. Valores de crédito pertencem ao ensaio.

| Cenário | Resultado observado |
| --- | --- |
| R2.6 | Dez etapas, crescimento um, zero incremento extra e zero cópias nos caminhos de mídia verificados |
| R2.6.1 | Oito combinações, de zero a 0,156 |
| R2.6.2 | 64 transições com repetição e reversão |
| R2.6.3 | 16 casos de isolamento com segundo avaliador simulado |
| R2.6.4 | Dois participantes, zero regravações na repetição e duas restaurações |
| R2.6.5 | Dois desbloqueios parciais sem crédito prematuro |
| R2.6.6 | Processamento automático manteve zero durante bloqueio |
| R2.6.7 | Vídeo 0,14, mídias 0,153, conjunto 0,156 após revalidação |

**Fronteira da integração.** O [ensaio](../../../scripts/tests/community-creation.e2e.mjs)
usa o [serviço de observação](../media/application/author-rating-observation.service.ts)
para resolver avaliações elegíveis. O resumo testado fica em
scoring_emulator_tests. A composição incremental e a referência integral
ainda vêm de [author-evidence.test.ts](profile/author-evidence.test.ts).
A função calculatePublicProfileEngagementScore em
[profile-engagement-score.ts](profile/profile-engagement-score.ts)
recebe contagens de mídia, visualizações, visitantes únicos e reações.
Ela não recebe diretamente o crédito combinado. A contribuição comunitária
de 0,2 observada isoladamente não é uma parcela a somar ao total de 0,156.

**Próxima entrega R2.7**

1. Mover a rotina incremental e seus tipos compartilhados para uma política
   pura sem dependência de arquivos de teste. Preservar nomes e manter
   bestCurrentCredit como referência independente nos testes.
2. Usar os mesmos dados e relógio para verificar paridade do incremental
   com a referência nas oito combinações, 64 transições e revogações.
   Verificar que a fórmula histórica permanece inalterada. As duas fórmulas
   medem grandezas diferentes e não precisam produzir o mesmo número.
3. Antes de combinar sinais, mapear sobreposições com reações, curtidas e
   comentários de mídias independentes. Demonstrar retirada e recuperação
   de crédito nas telas e no backend, sem expor os participantes.
   Não autorizar escrita no perfil, novos pesos ou deploy por este aceite.

Reversão documental pelos trechos desta revisão no README e no ROADMAP
em 5f579f3c. Nenhuma migração necessária.

### SCORING-R2.7 — Política incremental de autoria

Os três workflows de 1fa34509 passaram. O cálculo incremental, os tipos
de estado, a identificação dos participantes e a alocação de mídia passam
a residir em [author-credit.policy.ts](profile/author-credit.policy.ts).
Fornecer explicitamente autor, instante e evidências autorizadas. O módulo
não lê Firestore, não importa testes e não publica crédito.

O adaptador de testes conserva os valores padrão para chamadas anteriores.
A busca exaustiva bestCurrentCredit continua no teste. Ela usa as mesmas
regras de elegibilidade e alocação, mas compara o agrupamento incremental
com uma busca independente. O ensaio de comunidade importa a política
diretamente e exige paridade nas oito combinações, 64 transições e
16 casos de isolamento. No controle histórico, uma foto e um vídeo sem
visualizações ou reações mantêm seis pontos em todas as combinações.
Esse controle fixo não mede sobreposição de sinais em perfis reais.

Validação local com dados sintéticos e tipos removidos, sem emulador.
Aceite integrado depende do marcador SCORING-R2.7 no Quality Gate.
Manter OBSERVE_ONLY. Antes de propor composição, mapear sinais comuns
entre contagens históricas e autoria, inclusive reações e comentários.
Reversão pelos trechos do módulo, adaptador, ensaio e documentos em
1fa34509. Nenhuma migração, alteração de pesos ou implantação.

### R2.7.1 — Inventário e importações diretas

Em bcc6d638, o Quality Gate 52097714593 interrompeu a certificação por
ausência de author-credit.policy.ts em AUTHORITIES.md. A política passa
a constar como observação, com entrada incrementalCredit. Removida a
reexportação pelo módulo de testes. Os consumidores usam a política
diretamente para validação de UID, tipos, alocação e resumo de autoria.
O adaptador incremental com relógio sintético permanece para ensaios
que omitem o contexto. Preservar a verificação de inventário e a proibição
de reexportações. Sem alteração de cálculo ou publicação. Reverter os
trechos desta correção em conjunto com a extração da R2.7 se necessário.

### R2.7.2 — Validação compartilhada no observador

Em f3ddd2d8, o inventário reconheceu a política, mas o Quality Gate
52100886393 apontou author-credit.policy.ts fora do grafo de produção.
O serviço author-rating-observation usa validUid com o nome local validId
para os identificadores de autor, participante e mídia. A regra continua
aceitando de 1 a 128 caracteres ASCII alfanuméricos, hífen e sublinhado.
Valores fora do tipo string agora são rejeitados sem coerção pela regex.
Somente a validação é compartilhada. O serviço não chama incrementalCredit.
Manter OBSERVE_ONLY, sem alteração de pesos, perfil ou ranking.

Verificação local sem emulador e com tipos removidos em Node 24.
Paridade em 136 entradas de texto e rejeição de cinco entradas de outros
tipos. A certificação integrada depende do Quality Gate. Para reverter,
restaurar o validador local junto com a reversão da extração R2.7.

### R2.8 — Sobreposição entre engajamento e autoria

Base 4657c406 aprovada nos cinco workflows, incluindo Quality Gate 52104167062.
Auditoria das entradas diretas, sem leitura de perfis reais. Em
media/application/public-profile-media-metrics.ts a soma usa reactionsCount
com fallback para likesCount, sem somar ambos. O histórico recebe inventário,
visualizações, pessoas únicas no perfil e reações. O viewScore agregado é
gravado separadamente. A observação de notas não integra essa fórmula.

| Sinal isolado sobre uma foto e um vídeo | Perfil histórico | Engajamento do item |
| --- | ---: | ---: |
| Inventário sem interação | 6 | 0 |
| Uma reação | 8 | 20 |
| Um comentário | 6 | 29 |
| Uma nota 5 | 6 | 25 |
| Uma visualização e uma pessoa | 10 | 0 |
| Duas visualizações da mesma pessoa | 12 | 0 |
| Reação, comentário e nota juntos | 8 | 41 |

Teste R2.8 em profile-contribution.policy.test.ts. As colunas têm escalas
distintas. Não somar o engajamento do item ao histórico, pois repetiria
reações. Não somar esse agregado ao crédito de autoria, pois notas elegíveis
também alimentam authorRatingUnits. Um comentário de mídia não equivale
a uma resposta de comunidade. O ensaio R2.7 combina notas por item e
respostas elegíveis por participante. Nenhuma dessas respostas entra
diretamente no histórico. Visualizar não comprova conclusão de vídeo.

Manter OBSERVE_ONLY. A matriz testa fórmulas puras, não a independência
das escritas. Antes de compor, verificar no emulador os deltas persistidos
de reação, comentário e nota do mesmo participante, inclusive edição,
remoção e repetição. Reversão pela retirada do teste e desta seção.

### R2.9 — Interações persistidas em uma foto

Base 57f378dc aprovada nos três workflows, incluindo Quality Gate 52107261440.
Em test:media:e2e, photo-social.e2e.mjs acompanha uma foto sem visitas
e um visitante elegível. Após as chamadas, refreshPublicProfileMediaMetrics
recalcula o perfil. O ensaio lê os contadores gravados na foto e no perfil
e compara o crédito calculado por readAuthorRatingObservation no Firestore
emulado. Não mede latência de gatilhos nem a persistência do cache privado.

| Operação | Histórico esperado | Autoria esperada |
| --- | ---: | ---: |
| Dois envios simultâneos de nota 5 | 2 | 0,14 |
| Alteração para 4 | 2 | 0,076 |
| Curtida | 4 | 0,076 |
| Retirada da curtida | 2 | 0,076 |
| Comentário raiz | 2 | 0,076 |
| Remoção da nota mantendo comentário | 2 | 0 |
| Repetição da remoção | 2 | 0 |

Aceite pelo marcador SCORING-R2.9 e conclusão de Media E2E. A linha de
base é uma foto, diferente do inventário misto da R2.8. Não extrapolar
para vídeo ou comunidade. Manter OBSERVE_ONLY e os pesos vigentes.
Reversão pela retirada de checkOverlap, chamadas, marcador e desta seção.

### R2.10 — Foto e vídeo avaliados pela mesma pessoa

Base 2ccb4146 aprovada nos quatro workflows. Media E2E 52113856158
confirmou os sete controles da R2.9. Em photo-social.e2e.mjs, manter o
comentário raiz e incluir um vídeo do mesmo autor, sem visualizações ou
reações. Conferir primeiro o crédito incremental e depois recalcular o
perfil e consultar a observação completa. Exigir um avaliador elegível,
uma nota vigente no vídeo e histórico 6 em todas as etapas.

| Operação | Foto | Vídeo | Crédito esperado |
| --- | ---: | ---: | ---: |
| Nota apenas no vídeo | sem nota | 5 | 0,140 |
| Mesmo participante nas duas mídias | 5 | 5 | 0,153 |
| Edição no vídeo | 5 | 4 | 0,116 |
| Repetição da edição | 5 | 4 | 0,116 |
| Restauração | 5 | 5 | 0,153 |

O cálculo usa a média dos dois domínios por participante, distribui as
unidades e aplica a curva por domínio. Somar dois créditos de 0,140
duplicaria a contribuição do participante. O histórico sobe de 2 para 6
pelo inventário. A autoria continua em OBSERVE_ONLY. Aceite pelo marcador
SCORING-R2.10 e Media E2E aprovado. Reverter o bloco entre videoChange e
a injeção de voto legado para 2ccb4146 e remover esta seção.

### R2.11 — Mesmas notas, participantes distintos

Base be44b884 aprovada nos quatro workflows. Media E2E 52125261899
confirmou os cinco controles da R2.10. Em photo-social.e2e.mjs, o
emulador troca atomicamente o avaliador da foto mantendo uma nota 5
por mídia. A nota do vídeo continua com o visitante original. Esta
escrita administrativa isola a identidade no ensaio e não testa a API
de votação de um segundo cliente nem prova que contas são independentes.

| Estado esperado | Avaliadores elegíveis | Crédito |
| --- | ---: | ---: |
| Uma conta por mídia | 2 | 0,280 |
| Reprocessamento do par | 2 | 0,280 |
| Avaliador da foto bloqueia o autor | 1 | 0,140 |
| Desbloqueio | 2 | 0,280 |
| Conta original nas duas mídias | 1 | 0,153 |

Comparar reconciliação incremental e leitura completa de dois votos.
O histórico permanece em 6 e os totais das mídias ficam constantes.
Restaurar a nota original e excluir a conta auxiliar antes do caso legado.
Manter OBSERVE_ONLY. Aceite pelo marcador SCORING-R2.11 e Media E2E
aprovado. Para reverter, retirar o bloco R2.11 e esta seção.

### R2.12 — Segundo avaliador pelo Firebase Auth emulado

Base 882e988c aprovada nos quatro workflows. Media E2E 52129455961
confirmou os cinco controles de identidade e bloqueio da R2.11.
Em photo-social.e2e.mjs, manter as notas 5 do primeiro visitante na foto
e no vídeo. Criar outra sessão no Auth emulado, aguardar o documento da
conta e preparar a elegibilidade pela fixture de mídia. A segunda conta
usa ratePhoto para todas as operações. Não há gravação administrativa
de votos nesta etapa. São três votos com dois participantes enquanto
a segunda nota existe, diferentemente dos dois votos da R2.11.

| Operação do segundo avaliador | Total de pontos na foto | Crédito esperado |
| --- | ---: | ---: |
| Nota 5 | 10 | 0,270 |
| Edição para 4 | 9 | 0,216 |
| Repetição da edição | 9 | 0,216 |
| Remoção | 5 | 0,153 |
| Repetição da remoção | 5 | 0,153 |

Conferir os votos individuais, o agregado da foto, a paridade incremental
e completa e o histórico 6 após recálculo. A sessão distinta testa isolamento
entre contas, sem comprovar independência entre pessoas. Manter OBSERVE_ONLY.
Aceite pelo marcador SCORING-R2.12 e Media E2E aprovado. Reverter removendo
o bloco R2.12 e esta seção.

### R2.13 — Chamadas concorrentes de dois avaliadores

Base 695c1ccf aprovada nos quatro workflows. Media E2E 52133042490
confirmou as cinco etapas sequenciais da R2.12. Em photo-social.e2e.mjs,
as duas sessões autenticadas disparam ratePhoto em paralelo. Verificar
o estado após as duas respostas, sem presumir ordem de confirmação.
A primeira conta mantém a nota 5 no vídeo durante todo o ensaio.

| Operação | Nota de A | Nota de B | Média | Crédito esperado |
| --- | ---: | ---: | ---: | ---: |
| Editar e adicionar | 4 | 5 | 4,5 | 0,244 |
| Trocar notas na mesma foto | 5 | 4 | 4,5 | 0,216 |
| Repetir o par | 5 | 4 | 4,5 | 0,216 |
| Manter A e remover B | 5 | ausente | 5 | 0,153 |

A e B são contas. A média da foto não identifica quem também avaliou
o vídeo. Conferir votos por UID, contagem, soma, média, histórico 6 e
paridade entre reconciliação do par e leitura completa. O ensaio não
garante sobreposição de transações no servidor nem mede capacidade.
Manter OBSERVE_ONLY. Aceite pelo marcador SCORING-R2.13 e Media E2E
aprovado. Reverter o trecho da segunda sessão para 695c1ccf e retirar
esta seção.

### R2.13.1 — Cota do ensaio de fotos

No [Media E2E de d865c183](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52141878040/job/161232499570)
os quatro pares terminaram antes do 429 de ratePhoto (retryAfterMs de
28.247 ms). Na retirada e reposição sequenciais posteriores, aceitar uma
única repetição por operação se a função indicar esgotamento de cota com
prazo inteiro de 1 a 60.000 ms. Somar 250 ms de margem. Confirmar ausência
do voto e depois nota 5. Rejeitar esgotamento como prova de acesso negado.
Preservar pares concorrentes sem repetição, OBSERVE_ONLY, limites do
servidor e pesos. Registrar apenas o prazo. Aceite exige Media E2E completo
e Quality Gate aprovados. Para reverter, restaurar o teste de d865c183 e
remover esta seção.

### R2.14 — Votos simultâneos na foto e no vídeo

Os quatro workflows de 7949367a passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52144458504)
confirmou os quatro pares da R2.13 e a espera pedida pelo servidor.
Em photo-social.e2e.mjs, reconfirmar a nota 5 da foto com a espera
limitada da R2.13.1 antes de iniciar os pares. Um único avaliador autenticado
dispara ratePhoto e rateVideo em paralelo, sem repetição automática.
Conferir o estado após as duas respostas, sem presumir ordem de confirmação
ou sobreposição de transações no servidor.

| Etapa | Foto | Vídeo | Unidades de foto | Unidades de vídeo | Crédito |
| --- | ---: | ---: | ---: | ---: | ---: |
| Reduzir ambas | 4 | 4 | 0,25 | 0,25 | 0,080 |
| Elevar foto | 5 | 4 | 0,50 | 0,25 | 0,116 |
| Inverter | 4 | 5 | 0,25 | 0,50 | 0,116 |
| Repetir | 4 | 5 | 0,25 | 0,50 | 0,116 |
| Restaurar | 5 | 5 | 0,50 | 0,50 | 0,153 |

A inversão preserva o total. Verificar a distribuição privada por avaliador
e no agregado com tolerância absoluta de 1e-9, votos individuais, contagens,
somas, um ator elegível, histórico 6 e paridade entre reconciliação
incremental e leitura completa. Manter OBSERVE_ONLY, sem alterar pesos,
cotas, visibilidade ou distribuição comercial. Registrar somente contagens
e o histórico sintético. Aceite pelo marcador SCORING-R2.14, Media E2E e
Quality Gate aprovados. Para reverter, retirar o bloco R2.14 anterior ao
voto legado e esta seção, preservando a R2.13.1.

### R2.15 — Bloqueio bilateral e crédito de foto e vídeo

Os quatro workflows de 4b4c287e passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52147657461)
confirmou os cinco pares da R2.14. Reutilizar as duas notas 5 da mesma
conta sem reenviar votos ou mudanças de mídia. No emulador, alterar os
documentos de bloqueio e solicitar uma rotação do único contribuinte.
Conferir o resultado incremental antes da leitura completa.

| Estado após a escrita | Atores elegíveis | Unidades por mídia | Crédito |
| --- | ---: | ---: | ---: |
| Autor bloqueia avaliador | 0 | 0 | 0 |
| Bloqueio mútuo | 0 | 0 | 0 |
| Apenas o avaliador mantém o bloqueio | 0 | 0 | 0 |
| Último bloqueio desativado | 1 | 0,5 | 0,153 |
| Registro inativo excluído | 1 | 0,5 | 0,153 |

Uma direção ativa exclui as duas contribuições. Preservar os documentos
de voto e as referências privadas para revalidação. Conferir dois votos
versionados, unidades individuais e totais com tolerância de 1e-9 e
histórico 6. Registrar apenas contagens e histórico sintético. A rotação
explícita verifica a próxima reconciliação, sem garantir latência de
propagação em produção. Manter OBSERVE_ONLY e a política comercial vigente.
Aceite pelo marcador SCORING-R2.15, Media E2E e Quality Gate aprovados.
Para reverter, remover o bloco R2.15 antes do voto legado e esta seção.

### R2.16 — Revogação seletiva de crédito por mídia

Os quatro workflows de 69c8d4e0 passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52153201562)
confirmou os cinco estados de bloqueio da R2.15. Copiar a foto, o vídeo,
as publicações, as duas notas 5 e as contas sintéticas para um projeto
descartável no emulador. Isolar a limpeza automática para testar o período
em que ainda há um voto armazenado sob uma projeção ausente.

| Estado | Unidades de foto | Unidades de vídeo | Crédito |
| --- | ---: | ---: | ---: |
| Ambas elegíveis | 0,5 | 0,5 | 0,153 |
| Só a foto elegível | 1 | 0 | 0,140 |
| Só o vídeo elegível | 0 | 1 | 0,140 |

Conferir o estado inicial e seis transições para cada mídia. Despublicar
e republicar na origem, marcar a projeção como pendente e aprovar, excluir
a projeção e recriar a mesma versão. A rotação deve excluir o crédito
mesmo com o voto residual e retirar a chave ausente. Na recriação, enviar
a referência da mídia restaurada. A redistribuição considera um único
avaliador. Verificar as unidades do participante e do agregado, os dois
votos armazenados e a paridade entre reconciliação e leitura completa.
Os 13 controles não medem latência de gatilhos nem validam a troca de
versão do arquivo. Manter OBSERVE_ONLY, sem mudar pesos ou exposição.
Registrar apenas contagens. Aceite pelo marcador SCORING-R2.16, Media E2E
e Quality Gate aprovados. Para reverter, retirar a função de teste
certifySelectiveRatingRevocation, sua chamada e esta seção.

### R2.17 — Substituição de arquivos sem herança de votos

Os quatro workflows de 43fc14c4 passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52159077142)
confirmou os 13 controles da R2.16. Reutilizar o projeto isolado do emulador.
Manter os IDs e alterar assetVersion primeiro na publicação e depois na
projeção, uma mídia de cada vez. Durante a divergência, a leitura completa
deve retornar unverified_asset, sem total parcial. O cálculo incremental
privado mantém apenas 0,140 da outra mídia.

| Voto na mídia substituída | Crédito conjunto |
| --- | ---: |
| Documento anterior intacto | 0,140 |
| Data recente com versão antiga | 0,140 |
| Versão nova com data anterior | 0,140 |
| Versão nova com data igual à revisão | 0,153 |
| Repetição da referência após o voto válido | 0,153 |

Nas dez verificações com versões alinhadas, os dois documentos de voto
continuam armazenados e são examinados. Conferir a parcela de cada mídia,
o agregado, um só avaliador e a paridade com a leitura completa. A referência
inválida deve sair da lista privada. Somente o voto válido recompõe o par.
Os dois estados de divergência são verificados à parte. Os dados simulam
a troca de versão e a gravação da nota no Firestore. O ensaio não executa
upload nem mede tempo de limpeza. Manter OBSERVE_ONLY e registrar somente
contagens. Aceite pelo marcador SCORING-R2.17, Media E2E e Quality Gate
aprovados. Para reverter, remover o bloco R2.17 e restaurar o cálculo de
scanned na função check da R2.16, além de excluir esta seção.

### R2.18 — Efeito do vencimento das avaliações

Base f93be7b8 com [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52163138253)
e [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52163138242)
aprovados. Em photo-social.e2e.mjs, ler a amostra isolada da R2.17
uma vez. Variar o relógio passado a resolveAuthorRatingItems e as cópias
dos votos em memória. Usar calculateAuthorRatingCredit sem alterar dados
persistidos ou a hora global. Alternar foto e vídeo como voto mais antigo.

| Um avaliador | 1 ms antes de 30 dias | Aos 30 dias | Variação |
| --- | ---: | ---: | ---: |
| Nota 5 isolada | 0,140 | 0 | −0,140 |
| Duas notas 5, intervalo de um dia | 0,153 | 0,140 | −0,013 |
| Nota 4, depois 5 no dia seguinte | 0,116 | 0,140 | +0,024 |
| Duas notas 5 simultâneas | 0,153 | 0 | −0,153 |

São 13 amostras em cada direção. A nota isolada mantém o mesmo valor
na criação, aos 7, 15 e 29 dias e até o último milissegundo elegível.
A janela usa createdAt. Atualizar updatedAt não renova a contribuição.
Quando a nota menor sai da média, a maior passa a representar sozinha
o avaliador. Esse aumento sem interação deve ser medido na comparação
de curvas. O teste descreve a regra vigente e não define a curva futura.

Manter OBSERVE_ONLY. A simulação não mede a latência da manutenção nem
altera o ranking. Para avaliar um decaimento gradual, comparar também
a continuidade na borda, o aumento sem interação, a recuperação com
novos votos e o limite por avaliador. Preservar as exclusões imediatas por
bloqueio ou perda de elegibilidade. Registrar somente totais sintéticos.
Aceite pelo marcador SCORING-R2.18, Media E2E e Quality Gate aprovados.
Para reverter, remover auditAuthorRatingAge, sua chamada e esta seção.

### R2.19 — Comparação de curvas de envelhecimento

Base d91ca2ff com [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52166039132)
e [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52166039174)
aprovados. Experimento isolado em scripts/tests/author-rating-decay.shadow.mjs. Sem
persistência, chamadas de produção, leitura de impulsionamentos ou
alteração da classificação. A R2.18 continua medindo a política vigente.

Para cada avaliador, calcular authorRatingUnits na entrada da interação.
Dividir as unidades de cada domínio proporcionalmente ao apoio de cada
nota isolada. Manter essas parcelas durante o envelhecimento. Remover
uma contribuição vencida sem redistribuí-la. Recalcular a média apenas
porque o tempo passou provocaria o ganho de 0,024 da R2.18. Aplicar a
curva desde createdAt e usar authorRatingPoints uma vez após a soma.
O chamador deve fornecer votos elegíveis da versão correta e revalidar
a elegibilidade a cada leitura. Ausência de autorização exclui a parcela
imediatamente. Uma nova versão exige descartar a alocação anterior.

Usar a janela AUTHOR_RATING_WINDOW_MS da observação. Para x igual à
fração da janela decorrida, limitar a zero no vencimento. Comparar
1 − x, a cúbica (1 − x)²(1 + 2x) e a exponencial (E(t) − E(T))/(1 − E(T)).
E usa remainingSignal e HALF_LIFE_DAYS.rating (90 dias) e T vale 30 dias.
A normalização força zero no limite. Os números abaixo já incluem o
arredondamento final de uma nota 5 isolada.

| Curva | Dia 0 | Dia 7 | Dia 15 | Dia 29 | Dia 30 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Atual | 0,140 | 0,140 | 0,140 | 0,140 | 0 |
| Linear | 0,140 | 0,112 | 0,076 | 0,006 | 0 |
| Cúbica | 0,140 | 0,124 | 0,076 | 0,001 | 0 |
| Exponencial ajustada | 0,140 | 0,109 | 0,072 | 0,005 | 0 |

A cúbica é candidata para o próximo ensaio pela inclinação nula nas
extremidades. Preserva mais crédito inicial e concentra a queda no meio.
O arredondamento pode zerar a exibição numérica antes do vencimento.
A divisão fixa evita ganhos passivos, mas pode reduzir a parcela do voto
que continua válido. Verificar se uma reconstrução após expiração mantém
a mesma distribuição antes de considerar adoção. Não persistir votos
vencidos para esse fim.

Em photo-social.e2e.mjs, comparar 31 dias de hora em hora em quatro
cenários por curva (8.928 intervalos). Incluir a inversão foto/vídeo,
100 avaliações de uma conta, a borda de 1 ms, ausência de elegibilidade,
exclusão seletiva e recuperação com novo voto. O ensaio usa dados
sintéticos, sem medir retenção ou efeitos comerciais. Aceite pelos três
marcadores SCORING-R2.19, Media E2E e Quality Gate. Para reverter, retirar
o módulo de teste e sua chamada na R2.18, além desta seção.

R2.19.1. O [Quality Gate de 475e13a1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52168607267)
identificou o módulo experimental fora do grafo exportável das Functions.
Manter a simulação junto ao ensaio, importando as políticas compiladas.
Nenhuma exceção na auditoria de órfãos e nenhuma exportação de produção.

### R2.20 — Reconstrução da curva cúbica após expiração

Os quatro workflows de 43f92993 passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52170234268)
confirmou as três curvas da R2.19. A nova simulação em
scripts/tests/author-rating-decay.shadow.mjs usa um avaliador, nota 4 no
dia zero e nota 5 no dia 15. Inverter foto e vídeo e repetir o ensaio.

| Crédito no dia 30 | Valor |
| --- | ---: |
| Projeção contínua | 0,040 |
| Recalcular a divisão apenas com o voto restante | 0,076 |
| Restaurar a parcela original do voto vigente | 0,040 |

Ao vencer a nota 4, redistribuir as unidades dobra a parcela da nota 5
de 0,5 para 1. A curva de pontos e o arredondamento convertem essa diferença
em aumento de 90% no exemplo. Um histórico com apenas a nota 5 desde o
início teria o mesmo voto vigente e outra parcela. Por isso a lista de
votos atuais, sozinha, não permite recuperar o valor original.

No ensaio, serializar em memória o instante da divisão, a janela e as
parcelas com chave, revisão sintética, criação e unidades. Revalidar com
os votos elegíveis a cada restauração e excluir parcelas expiradas sem
redistribuir. Conferir unidades de foto, vídeo e pontos a cada hora do
dia 15 ao 45 e a 1 ms de cada lado dos dois vencimentos. São 725 instantes
por ordem de mídia. Conferir também ausência de elegibilidade, mudança de
revisão, duplicação de chave, excesso de unidades, janela divergente,
novo voto no dia 31 e nova restauração no dia 32.

Manter OBSERVE_ONLY. A ausência do estado retorna null e impede recalcular
como se todo o peso pertencesse ao voto restante. Esse resultado representa
indisponibilidade da simulação. Não gravar zero nem promover o recálculo
ao ranking. O ensaio usa JSON em memória, sem persistir votos ou alterar
a distribuição comercial. A revisão é simulada. Antes de adotar a curva,
validar integridade e recuperação de estado parcial ou atrasado com uma
fonte confiável, inclusive depois de novas interações e revogações.

Aceite pelo marcador SCORING-R2.20, Media E2E e Quality Gate aprovados.
Para reverter, retirar o bloco R2.20 e a chamada de verifyCubicRecovery
em compareAuthorRatingDecay, além desta seção. Preservar o ensaio R2.19.

### R2.21 — Recuperação com fonte independente simulada

Base 3ecc0c0d. Media E2E 52174226997 confirmou as 1.450 comparações
da R2.20. Em author-rating-decay.shadow.mjs, reconstruir a distribuição
com o conjunto completo de votos do instante original e validar a geração
contra uma referência independente, inclusive quando não há cache.
Só depois aplicar expiração, revisão e elegibilidade atuais à projeção.
Uma revogação retira a parcela da projeção sem redistribuir o peso.

Para cada ordem de foto e vídeo, simular quatro reparos. Cache ausente,
parcial ou com unidades reduzidas deve recuperar 0,040 no dia 30.
Repetir a leitura no dia 31 não exige novo reparo. A quarta recuperação
substitui uma geração antiga após nova interação. Recusar fonte ausente,
incompleta ou atrasada. Retorno null significa simulação indisponível.

OBSERVE_ONLY. A fonte, a declaração de completude e a geração corrente
são dados sintéticos em memória. O ensaio não estabelece que o Firestore
guarda histórico suficiente para reconstruir parcelas. Antes de integrar,
verificar como obter versão e conjunto completos em leitura consistente
sem reter votos revogados além das regras de privacidade. Sem escrita
ou alteração de ranking. Aceite pelo marcador SCORING-R2.21 com oito
reparos e Media E2E aprovado. Reverter o bloco R2.21, sua chamada,
a importação de isDeepStrictEqual e esta seção.

### R2.22 — Limites da recuperação pelo estado atual do Firestore

Base dec03a2a. Media E2E 52177135067 confirmou os oito reparos da R2.21.
Auditoria de código e simulação local, sem ler dados de usuários.

Em media/application/author-rating-observation.service.ts, currentVote
valida identidade, versão da mídia, criação e janela de 30 dias. A versão
da mídia não identifica a geração da distribuição. O resumo privado em
users/{autor}/author_rating_observations/v1 contém unidades por domínio e
checkedAt. Em contributors/{uid}, repairAuthorRatings recompõe unidades
com os votos atuais, até oito chaves ou rescan. checkedAt indica a última
verificação. Nenhum desses campos garante as parcelas originais por voto.

O caminho de leitura completa limita a cinco itens por tipo e vinte votos.
O caminho incremental pode paginar ratings em grupos de 64. A manutenção
em author-rating-maintenance.schedule.ts percorre nomes e solicita reparo.
Ampliar varreduras não recupera votos removidos. Preservar esses limites.

Em author-rating-decay.shadow.mjs, comparar uma nota 5 no dia 15 com a
mesma nota precedida de uma nota 4 em outra mídia no dia zero. No dia 30,
após retirada da nota antiga, os votos disponíveis e o participante
reconstruído coincidem. A projeção cúbica que preserva as parcelas vale
0,076 no primeiro caso e 0,040 no segundo. Repetir invertendo foto e vídeo.
Estes números são projeções experimentais, não o score publicado.

Decisão: manter OBSERVE_ONLY. Sem fonte completa e geração independente,
tratar a reconstrução histórica como indisponível. Não gravar zero, não
redistribuir e não arquivar votos removidos para suprir a lacuna. Antes de
persistir, testar no emulador uma versão por participante e parcelas mínimas
dos votos vigentes, com invalidação por revogação e perda de estado.
Aceite pelo marcador SCORING-R2.22 e Media E2E aprovado. Para reverter,
remover verifyCurrentStateAmbiguity, sua chamada e esta seção.

### R2.23 — Parcelas mínimas no emulador

Base aa4770f5 aprovada nos quatro workflows. Media E2E 52183874809
confirmou os quatro históricos da R2.22. Em photo-social.e2e.mjs,
verifyStoredShares usa exclusivamente o projeto descartável demo-selective
no Firestore local. Sem alterações em coleções de usuários, regras ou ranking.

Em scoring_emulator_tests/decay guardar geração e quantidade. Na subcoleção
allocations, um participante sintético guarda geração, instante de alocação,
janela e parcelas com chave, criação, revisão e unidades. Sem nota bruta.
Ler os dois documentos na transação. Ao retirar uma parcela, substituir
a lista e avançar a geração atomicamente. Excluir o documento de parcelas
quando a última expirar. Limpar a árvore ao encerrar o teste.

Nas duas ordens de foto e vídeo, revogar no dia 20 a primeira contribuição,
preservar 0,040 no dia 30 e verificar expiração no dia 45. Documento
ausente, lista truncada ou geração atrasada tornam a projeção indisponível.
Zero só é esperado neste cenário após observar a expiração válida.
A restauração após perda usa cópia conhecida do ensaio. A contagem não
detecta troca de unidades mantendo o tamanho. Elegibilidade e geração
esperada ainda são fornecidas pelo teste. Antes de uso real, validar
atualizações concorrentes e a versão da fonte de elegibilidade.

Manter OBSERVE_ONLY. Aceite pelo marcador SCORING-R2.23 e Media E2E
aprovado. Para reverter, retirar verifyStoredShares, sua importação,
a chamada no ensaio de foto e esta seção.

### R2.24 — Revogações concorrentes e gravação atrasada

Base 5c7a243b aprovada nos quatro workflows. Media E2E 52187133944
confirmou 0,040 após a remoção e zero na expiração nas duas ordens.
No projeto descartável da R2.23, simular uma versão de elegibilidade
em eligibility/actor, separada da geração da distribuição. O ensaio
aceita uma gravação de controle com ambas as versões atuais. Rejeita
uma geração antiga, uma versão de elegibilidade antiga ou ambas.

Na transação de revogação, reler a lista e retirar somente a chave e
revisão indicadas. Atualizar as duas versões junto com as parcelas.
Duas chamadas simultâneas para a mesma revisão devem produzir uma
remoção. Uma revisão errada preserva a parcela restante. Reiniciar com
duas parcelas sintéticas e revogar foto e vídeo em paralelo. Exigir
duas remoções, geração e versão 11, contagem zero e documento ausente
após nova tentativa atrasada. Limpar a árvore ao terminar.

OBSERVE_ONLY. A versão é sintética e o controle usa uma cópia conhecida.
O teste não comprova que todos os caminhos de produção atualizam a versão
nem que houve contenção no servidor. Antes de integrar, mapear as escritas
de elegibilidade e como invalidar parcelas em bloqueio e despublicação.
Aceite pelo marcador SCORING-R2.24 e Media E2E aprovado. Reverter retirando
o bloco R2.24 em verifyStoredShares e esta seção.

### R2.25 — Invalidação de autoria com restrições simultâneas

Base 64847977 aprovada nos quatro workflows. Media E2E 52190344337
confirmou a revogação duplicada, duas distintas e quatro rejeições de
gravações atrasadas. O novo ensaio usa as funções de observação de notas
no projeto demo-selective. A versão sintética da R2.24 permanece isolada.

| Mudança | Verificação em author-rating-observation.service.ts | Efeito esperado |
| --- | --- | --- |
| Bloqueio em qualquer direção | canContribute consulta os dois sentidos | Excluir o avaliador mesmo quando só o bloqueio inverso permanece |
| Conta do avaliador bloqueada | assertPublicMediaConsumptionAccessData | Desbloquear a relação não libera a conta |
| Despublicação | currentVersion cruza mídia e publicação | Liberar o avaliador recupera só o vídeo, com 0,140 |
| Republicação | currentVersion e currentVote revalidam versão e data | 0,153 somente com ambas as notas vigentes |
| Autor sem elegibilidade | authorRatingOwnerEligible | Leitura completa e reconciliação retornam ineligible |
| Reparo e retorno do autor | repairAuthorRatings | Remover resumo e participante, impedir recriação por evento atrasado e reconstruir apenas das notas atuais |

A reconciliação incremental do autor inelegível retorna sem escrever.
Os documentos anteriores podem existir até o reparo. Nunca usar a presença
do resumo privado como autorização para pontuar. O reparo remove até 20
participantes por passagem e pode exigir drenagem. A manutenção em
author-rating-maintenance.schedule.ts é agendada a cada dez minutos e
depende de AUTHOR_RATING_OBSERVATION e AUTHOR_RATING_INCREMENTAL ativos.
A frequência não garante prazo de remoção para cada perfil.

O ensaio chama os serviços diretamente com votos preservados para isolar
as restrições. Não mede entrega de gatilhos, limpeza recursiva de mídias
ou latência em produção. Manter OBSERVE_ONLY. Antes de integrar, verificar
a recuperação após perda de eventos durante a drenagem de vários lotes.
Aceite pelo marcador SCORING-R2.25 e Media E2E aprovado. Reverter o bloco
R2.25 de certifySelectiveRatingRevocation, a importação local do reparo
e esta seção.

### R2.26 — Retomada da limpeza após perda de eventos

Base 6e2eba01. O job de fotos do Media E2E 52194074345 confirmou os
controles da R2.25. A primeira tentativa do job de recuperação de conta
parou após três timeouts no download de setup-java, antes dos cenários.
A repetição isolada passou e os quatro workflows foram aprovados.

Em certifySelectiveRatingRevocation, inserir 100 registros sintéticos
obsoletos junto ao único participante real da fixture. Bloquear o autor e
executar repairAuthorRatings em transações separadas. Após a primeira
passagem, restaurar o autor e despublicar a foto sem enviar os eventos.
Esperar 81, 61, 41, 21, 1 e 0 registros restantes. Enquanto houver
limpeza pendente, o resumo fica zerado e as cinco reconciliações tardias
devem retornar draining sem gravar.

Depois do sexto lote, exigir reparo e verificação idempotente antes de
reprocessar referências. Só o participante vigente deve retornar. O vídeo
vale 0,140 sozinho. Republicar a foto sem notificação e exigir novo reparo
para as duas notas vigentes, com crédito 0,153. Os votos são preservados
no projeto descartável para isolar o comportamento da manutenção.

OBSERVE_ONLY. São 101 documentos de projeção, não 101 votos nem uma
medição de capacidade. As chamadas diretas não exercitam a paginação
do agendador. Aceite pelo marcador SCORING-R2.26 e Media E2E aprovado.
Reverter removendo o bloco R2.26 em photo-social.e2e.mjs e esta seção.

### R2.27 — Paginação e retomada da manutenção

Os quatro workflows de f865b81f passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52197643294)
confirmou a drenagem direta da R2.26. Em certifyMaintenanceResume, usar
runAuthorRatingMaintenance no projeto descartável da R2.16. Não chamar
o reparo ou a reconciliação diretamente durante esse ensaio.

| Grupo | Documentos iniciais | Primeira página |
| --- | ---: | ---: |
| Resumos privados | 1 do autor e 8 órfãos | 4 |
| Participantes | 1 vigente e 100 obsoletos | 16 |
| Notas | 2 da amostra e 65 sem mídia pai | 64 |

Bloquear o autor na primeira passagem. Depois de gravar os três cursores,
restaurar o autor e despublicar a foto sem evento. Na segunda passagem,
interromper somente a leitura transacional do cursor final. As transações
de reparo já confirmadas devem permanecer válidas. Conferir a mesma versão
do cursor e 61 participantes restantes. Retomar sem injeção de falha,
exigir o consumo das três notas da página final e remover as 65 notas
sintéticas do ensaio. As seis passagens deixam 81, 61, 41, 21, 1 e 0
participantes e mantêm o resumo zerado. Conferir a remoção dos oito
resumos órfãos e o encerramento dos cursores.

O agendador deve recuperar um só participante, primeiro com unidades
0 e 1 e depois 0,5 e 0,5 após republicação. Repetir cada leitura para
confirmar estabilidade. Manter OBSERVE_ONLY e registrar apenas contagens.
A interrupção é simulada na transação de controle do emulador. Não mede
latência de produção nem invoca o relógio do Cloud Scheduler. Nenhuma
mudança nos limites, persistência produtiva ou distribuição comercial.
Aceite pelo marcador SCORING-R2.27, Media E2E e Quality Gate aprovados.
Para reverter, retirar certifyMaintenanceResume, sua chamada e esta seção.

### R2.28 — Execução atrasada durante a paginação

Base 97a14ccf aprovada nos quatro workflows. Media E2E 52205553916
confirmou a interrupção da R2.27 e os seis lotes da R2.26. Em
certifyMaintenanceResume, somar 193 notas sintéticas sem mídia pai
às duas da amostra. As quatro páginas de ratings contêm 64, 64, 64 e 3
referências. A função de manutenção usa a versão do cursor lido antes
das consultas para decidir se ainda pode confirmar seu progresso.

Suspender a execução após selecionar a página e antes de abrir a primeira
transação. Deixar duas passagens normais terminarem e retomar a atrasada.
Conferir três situações no projeto descartável do emulador.

| Estado inicial | Após duas passagens | Efeito exigido da execução atrasada |
| --- | --- | --- |
| Ausente | Página 2 | Preservar conteúdo e versão |
| Página 2 | Fim da varredura | Não recriar o cursor |
| Página 1 | Página 3 | Preservar conteúdo e versão e permitir consumir as três últimas notas |

Confirmar estabilidade do participante e remover as notas auxiliares.
O ensaio controla a ordem de chamadas e não exige agendamentos simultâneos
em produção. Não cobre o caso em que o cursor começa e termina ausente
durante uma volta completa. Manter OBSERVE_ONLY, sem alteração de limites,
pesos ou agendamento. Aceite pelo marcador SCORING-R2.28 e Media E2E
aprovado. Reverter retirando o bloco R2.28 e esta seção.

### R2.29 — Impedir a restauração de posição após uma volta completa

Base a8ec1ecb aprovada nos quatro workflows. Media E2E 52273834589
confirmou os três casos da R2.28. Quando a leitura inicial e a confirmação
encontravam o documento ausente, a comparação de versões não detectava
uma volta inteira entre as duas operações. A execução antiga podia então
gravar a primeira página e pular novos registros no início da próxima volta.

Em author-rating-maintenance.schedule.ts, ao concluir uma varredura
paginada, substituir as três posições por null no mesmo documento privado
author_rating_maintenance/v1. A versão updateTime do Firestore distingue
voltas sucessivas. O marcador não guarda caminhos ou identificadores.
A próxima consulta começa no início. Uma varredura de página única sem
posição anterior não cria documento nem regrava o marcador vazio.
Sem novas leituras, campos, coleções ou migração. O marcador deve ser
preservado entre execuções. A exclusão manual concorrente ou uma versão
antiga que ainda apaga o cursor pode reintroduzir a ambiguidade.

No projeto descartável, iniciar sem cursor e depois com marcador vazio.
Em cada caso, intercalar quatro páginas de 64, 64, 64 e 3 referências
antes da confirmação atrasada. Exigir a mesma versão da execução vencedora,
nova versão entre voltas e nenhuma escrita do cursor na passagem ociosa.
Manter OBSERVE_ONLY. Aceite pelo marcador SCORING-R2.29 e Media E2E
aprovado. Para reverter, restaurar agendador e ensaio de a8ec1ecb juntos.
A versão anterior aceita posições nulas e remove o marcador ao finalizar.

<a id="r230"></a>

### R2.30 — Auditoria da manutenção e decisão de integração

**Decisão.** Encerrar a sequência de testes de manutenção da autoria em
OBSERVE_ONLY. R2 continua aberta. O crédito experimental permanece fora
do perfil publicado e da ordenação. Esta revisão atualiza só a documentação.

**Base verificada.** Os cinco workflows do [commit 4d0f3ada](https://github.com/entretenimento-sexual/entretenimento/commit/4d0f3ada572a176f82711690770900fc40eac790)
passaram na main. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52281105751/job/161681343753)
confirmou R2.7. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52281105638/job/161681343177)
registrou os resultados abaixo. Também passaram [Chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52281105747),
[Pending Read](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52281105739) e
[Video Reconciliation](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52281105733).

| Ensaio | Evidência | Limite |
| --- | --- | --- |
| R2.25 | Três exclusões, crédito parcial 0,140, limpeza e retorno a 0,153 | Reparo chamado explicitamente |
| R2.26 | 101 projeções em seis lotes, cinco eventos atrasados sem escrita | Um participante vigente |
| R2.27 | Páginas de 4, 16 e 64, retomada de três notas e remoção de oito resumos órfãos | Interrupção simulada |
| R2.28 e R2.29 | Três intercalamentos, duas voltas completas, duas confirmações antigas rejeitadas e zero escritas ociosas do cursor | Ordem controlada no emulador |

**Caminho atual.** Em media/application/public-profile-media-metrics.ts,
refreshPublicProfileMediaMetrics grava o engagementScore histórico antes
de chamar observeAuthorRatings. Falhas na observação não devem repetir a
ação do usuário. media/index.ts exporta maintainAuthorRatingObservations.
A rotina de dez minutos exige AUTHOR_RATING_OBSERVATION e
AUTHOR_RATING_INCREMENTAL ativos. A auditoria não verificou variáveis
implantadas, execução em produção ou prazo real de convergência.

**Condições para integrar.**

1. Demonstrar a convergência exigida pelo [roteiro](ROADMAP.md) com uma
   interação rastreada da origem até as telas. Reações já entram no histórico.
   Não somar o score da mídia ao perfil nem atribuir uma resposta de
   comunidade a um comentário de mídia sem validar a origem.
2. Definir quando o crédito é completo, atual e autorizado. A leitura
   completa admite até cinco itens por tipo e vinte votos. sampleCredit
   representa uma amostra. Não tratar limites, falhas ou limpeza pendente
   como crédito zero. Manter a pontuação histórica nessas condições.
   Revalidar bloqueios, conta, publicação e revisão antes do consumo.
3. Medir custo e tempo de recuperação por volume. A manutenção limita
   autores por grupo e verifica o tempo entre autores. A releitura de um
   par pode consumir várias páginas de 64 dentro da mesma transação.
   O tamanho da página não limita o total de leituras. Medir também
   atrasos, falhas e ciclos completos sem registrar identificadores.
4. Antes da promoção, validar a escala e o arredondamento no consumidor.
   O histórico é inteiro. Somar 0,153 a seis e arredondar ainda produz
   seis. Não inferir um peso dessa simulação. A curva temporal e a versão
   independente da elegibilidade continuam experimentais. Exigir decisão
   explícita, comparação com o histórico e reversão antes de ativar.

**Próxima intervenção exclusiva.** R2.31, rastrear o comentário em foto
de comunidade e verificar se os quatro domínios compartilham uma origem
identificável. Se não houver esse percurso, registrar a lacuna antes
de criar qualquer adaptador. Não transportar identificadores de votos
para o cliente. Reversão desta auditoria pela retirada desta seção e
restauração dos itens correspondentes do roteiro em 4d0f3ada.

<a id="r231"></a>

### R2.31 — Uma foto do mural, duas vistas e um comentário

Base a54fbd9f aprovada nos três workflows. No ensaio community-creation.e2e.mjs,
traceRootComment envia duas vezes o mesmo requestId para createCommunityFeedComment.
A origem é community_feed_posts/{communityId}/items/{postId}/comments/{commentId}.
O índice do participante e a projeção de leitura não são novas interações.

| Domínio | Efeito a verificar |
| --- | --- |
| Publicação | Um comentário raiz. Documento operacional e projeção passam de zero a um. A moderação diminui a contagem em um, preservando os demais comentários. |
| Mídia | O arquivo pertence ao post. Nenhuma foto independente ou cópia do comentário em public_photos no caminho testado. |
| Comunidade | Um crescimento de interação, zero adicional na reavaliação. A remoção não gera crescimento positivo. |
| Perfil | Sem entrada direta de comentário na fórmula histórica. A observação de autoria revalida o destinatário, a divulgação e os bloqueios. Não publicar esse crédito. |

Na página Angular de prévia, Mural e Fotos usam CommunityFeedComponent.
community-feed-access.policy.ts restringe photos ao tipo photo.
CommunityFeedCommentStateFacade usa a contagem local por postId quando
presente e, na ausência dela, item.metrics.commentCount. O template
condiciona a exibição do contador à permissão e à contagem positiva.

A nova verificação consulta getCommunityFeedPage como autor em ambas as
vistas antes do comentário, após a repetição e após a moderação. Exigir
uma ocorrência do post, imagem disponível, contagem correta e ausência
de actorUid no autor. Não registrar URL temporária. No bloqueio e na
restauração, a verificação existente consulta getCommunityFeedCommentsPage
para conferir a entrega do comentário, sem presumir alteração do total global.

Aceite pelo marcador SCORING-R2.31 e Quality Gate aprovado. A resposta da
API não prova atualização da tela já aberta. Verificar a seguir o estado
local e o contador acessível quando a projeção muda. Manter OBSERVE_ONLY.
Reverter retirando assertPhotoViews, chamadas, marcador e esta seção,
e restaurando o item do roteiro.

### R2.31.1 — Ordem das leituras no ensaio da foto do mural

No [Quality Gate de b1529f13](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52323298228/job/161823245574),
a verificação inicial foi inserida em certifyDistinctCommentOrigins,
que usa outra publicação e roda após a exclusão da foto. A consulta ao
Mural encontrou zero ocorrências da foto já excluída. O marcador anterior
registrou três etapas antes dessa falha e não comprova o aceite da R2.31.

Mover a leitura de contagem zero para traceRootComment, após confirmar
a existência da foto e antes de criar o comentário. Registrar cada etapa
somente após validar Mural e Fotos. Exigir a sequência initial, replay,
moderated e emitir o marcador apenas após o ensaio de origens distintas.
Manter os controles de exclusão e privacidade. Nenhuma alteração produtiva.
Aceite pelo marcador corrigido e Quality Gate aprovado. A atualização
reativa em tela aberta continua pendente. Reversão pelo diff desta correção.

<a id="r232"></a>

### R2.32 — Contador reativo e fechamento do painel sem comentários

Base ed5a13aa aprovada nos quatro workflows. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52334834496/job/161862861836)
confirmou as duas vistas da R2.31 nas três etapas, após a correção da ordem.
Isso certifica as respostas da API verificadas no ensaio.

Em CommunityFeedComponent, a remoção do último comentário ocultava o
botão de fechar mesmo com o painel aberto. Usar canToggleComments tanto
no rodapé quanto no botão. Exigir permissão para visualizar comentários
e manter o controle enquanto o painel estiver aberto ou a contagem for
positiva. Fechado e sem comentários, o botão volta a ficar oculto.
Preservar o fluxo Observable da timeline e a reconciliação dos sinais
em CommunityFeedCommentStateFacade. Sem nova consulta ou assinatura.

No teste de componente, simular a projeção modified em feed e photos.
Substituir o valor local 3 por 1 e depois 0. Verificar singular, plural,
aria-expanded, contagem visível e fechamento. Restaurar a contagem 2 sem
reabrir o painel nem buscar a página de novo. A entrega do evento é
simulada. Este teste não mede sincronização entre sessões ou itens fora
da janela observada. Aceite pelo Quality Gate. Sem mudança de pontuação.
Reversão conjunta do método, template, testes e registros da R2.32.

<a id="r233"></a>

### R2.33 — Entrega do contador a duas sessões autenticadas

Base ed5a13aa certificou a API e 4e863536 passou nos cinco workflows,
incluindo o [Quality Gate da R2.32](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52342433732).
O componente foi exercitado com eventos simulados. Em community-creation.e2e.mjs
usar agora os clientes Firebase do autor e do participante na consulta de
CommunityFeedRepository.watchLatestChanges$. Observar os 20 itens mais
recentes por eventAt em community_feed_realtime/{communityId}/items.

Antes do comentário, exigir zero nos dois clientes. Após envio e repetição,
exigir um. Encerrar as assinaturas durante os testes independentes de
restrição de acesso. Reabrir antes da moderação, conferir a contagem de
partida e exigir a redução em um nas duas sessões. Ignorar cache e escritas
pendentes. Conferir a lista de campos permitidos sem registrar conteúdo,
IDs ou URLs. Encerrar os leitores mesmo em caso de falha.

Aceite pelo marcador SCORING-R2.33 e Quality Gate aprovado. São quatro
pontos de verificação por sessão, sem pressupor quantidade de eventos de
rede. O ensaio não abre dois navegadores nem comprova o comportamento de
itens fora da janela. Manter OBSERVE_ONLY. Reverter o bloco de observação,
suas chamadas e importações e restaurar a documentação para 4e863536.

<a id="r234"></a>

### R2.34 — Evento atrasado após moderação

Base 1e52fcc3 aprovada nos quatro workflows. O [WebKit](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52355065823/job/161932283285)
passou junto com os outros sete jobs do Chat. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52355065764)
confirmou o marcador da R2.33 com duas sessões e quatro etapas.

O gatilho syncCommunityFeedRealtime relia a comunidade mas podia aplicar
uma projeção anterior à moderação. Agora lê comunidade e item público na
mesma transação que grava o sinal. Em comunidade ativa, conferir existência
e versão do item em segundos e nanossegundos. Ignorar atualização superada,
atualização de item excluído e exclusão anterior à recriação. Manter a
remoção para comunidade terminal e o marcador de remoção para item ausente.

Custo normal de uma leitura adicional do item por tentativa. Uma escrita
concorrente pode exigir nova tentativa. Nenhum campo ou índice adicional.
O controle não deduplica entregas idênticas da versão vigente nem ordena
duas exclusões quando o documento continua ausente.

No emulador, após ambas as sessões receberem a redução, chamar o gatilho
com a versão anterior e conferir contador e updateTime inalterados.
Aceite pelo marcador SCORING-R2.34 e Quality Gate aprovado. Sem alterar
pesos ou ranking. Reversão conjunta do gatilho, ensaio e documentação
para 1e52fcc3. A reversão reabre o risco de regressão da contagem.

<a id="r235"></a>

### R2.35 — Exclusão antiga com item novamente ativo

Em 687efc5c os quatro workflows passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52365288158)
registrou [SCORING-R2.34] delayed=1 staleWrites=0.

Uma exclusão atrasada não deve ocultar um item que já existe novamente.
No emulador, injetar no gatilho uma exclusão sintética com o snapshot
anterior à moderação e um estado final ausente. A fonte e a projeção
são reais no emulador. O ensaio não exclui nem recria fisicamente o item
e não mede a ordem de entrega do transporte. Exigir estado ativo, contador
preservado e mesma versão da projeção. Aceite pelo marcador SCORING-R2.35
e Quality Gate aprovado. Sem mudança em produção ou nos pesos.
Para reverter, remover o ensaio R2.35 e restaurar a documentação de 687efc5c.

<a id="r236"></a>

### R2.36 — Contagem do mural durante bloqueio e restauração

Os quatro workflows de 3f8e8373 passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52373163068)
confirmou R2.35 com a publicação ativa e zero gravações atrasadas.
Também confirmou R2.31 em duas vistas, três etapas, repetição e zero
fotos independentes. Fechamos esse critério de API em OBSERVE_ONLY.

Em cada sentido do bloqueio, o autor deixa de receber o comentário do
outro participante e volta a recebê-lo ao desbloquear. Comparar o total
de Mural e Fotos com a projeção pública capturada após as respostas e
antes dos bloqueios. A visibilidade individual não altera o total global.
A moderação continua testada separadamente. São oito chamadas adicionais
no emulador. O marcador R2.31 passa de três a sete etapas.

Aceite pelo marcador SCORING-R2.36 e Quality Gate aprovado. O teste cobre
as respostas da API, sem certificar a tela aberta. R2 continua aberta,
sem publicar crédito de autoria nem alterar pesos. Para reverter, restaurar
o teste e a documentação de 3f8e8373.

<a id="r237"></a>

### R2.37 — Permissão de leitura no painel de comentários

Os quatro workflows de 8d688356 passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52378210289)
confirmou sete etapas em duas vistas e bloqueios nos dois sentidos.

O foco de uma notificação pode definir commentsPostId antes de o card
chegar. A fachada agora exige também canViewComments do item atual para
montar ou manter o painel. O foco permanece disponível para o post.
Sem permissão, o teste exige painel ausente e nenhuma consulta de
comentários. Com permissão, preservar o teste de foco no comentário.

A interface depende da atualização das capacidades do item. A autorização
continua no backend. Bloquear uma pessoa não equivale a perder acesso a
todos os comentários. Sem alteração de score, consulta adicional ou deploy.
Aceite pelo Quality Gate. Para reverter, restaurar fachada, teste e
documentação de 8d688356.

<a id="r238"></a>

### R2.38 — Isolamento dos comentários entre comunidades

Os cinco workflows de a51f5d58 passaram, incluindo o [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52383900465).

A fachada identifica publicações por postId dentro de uma comunidade.
Ao mudar o identificador normalizado da comunidade no mesmo componente,
limpar antes da renderização o painel, a intenção de resposta, as contagens
locais e a chave de foco externo. Preservar o estado ao alternar apenas
Mural e Fotos. A versão dos pedidos de resposta permanece monotônica.

No teste Angular, repetir post-1 em duas comunidades e conferir que a
segunda inicia sem painel nem resposta e usa a contagem 2 em vez de 9.
Aceite pelo Quality Gate. Sem nova assinatura, consulta ou mudança de score.
Reversão pelos arquivos desta alteração na versão a51f5d58.

<a id="r239"></a>

### R2.39 — Auditoria de saída e retomada da conversa

Os cinco workflows de acfea170 passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52389042717)
registrou os seguintes resultados no emulador.

| Critério | Evidência |
| --- | --- |
| Publicação e mídia | Duas requisições, um comentário, zero fotos independentes |
| Comunidade | Soma bruta de replay 2, crescimento único 1 |
| Autoria | 0,2 em OBSERVE_ONLY, sem ativar crédito no ranking |
| Moderação | Duas sessões, quatro etapas e zero escritas nas duas entregas atrasadas |
| Bloqueio e restauração | Dois sentidos, duas vistas e sete etapas da API |

R2 continua aberta. O comentário pode ficar invisível sem alterar o total
global. O painel de leitura de comentários legados ignorava a primeira
emissão de cada nova assinatura e podia manter dados antigos ao retornar.
Reconsultar a primeira página uma vez por retorno ao modo detalhado,
descartando a lista anterior durante a carga e em caso de erro. A paginação
recomeça nessa página. Não duplicar a carga inicial nem reagir a modos
consecutivos iguais. Preservar o tratamento central de erros.

O teste Angular simula bloqueio e restauração com total 1. Exigir três
leituras no total. Aceite pelo Quality Gate. Ainda verificar a invalidação
com o painel continuamente ativo, sem mudança de modo ou contador, antes
de declarar convergência e avançar à R3. Sem alteração de pesos ou deploy.
Reverter componente, teste e documentação para acfea170.

<a id="r240"></a>

### R2.40 — Conversa aberta e bloqueios do próprio usuário

Os cinco workflows de 7e38eb57 passaram após [reexecução do Edge](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52395962389/job/162086974365).
O primeiro script retornou zero antes do cancelamento durante o desligamento.

Enquanto o painel estiver montado, acompanhar watchBlockedUids da sessão.
Usar o primeiro conjunto como referência, ignorando ordem e duplicatas.
Cada alteração posterior reinicia a leitura pela primeira página e a
assinatura do contador. Descartar respostas antigas via switchMap.
O servidor continua decidindo a visibilidade. O componente recebe apenas
um aviso sem IDs. Uma mudança alheia à conversa também custa uma releitura.
Em erro do observador, reportar na camada central e reconsultar uma vez.
A observação de bloqueios volta ao remontar o painel.

O teste injeta avisos de bloqueio e restauração, com contador constante
e resposta antiga atrasada. Aceite pelo Quality Gate. O teste não cobre
a entrega real pelo Firestore nem a janela anterior ao primeiro snapshot.
Bloqueios recebidos seguem sob autoridade do backend. Falta validar sua
invalidação sem expor quem bloqueou, antes de fechar R2. Sem alterar pesos.
Reversão pelos cinco arquivos de 7e38eb57.

<a id="r2401"></a>

### R2.40.1 — Recuperação da certificação visual

Em 080a267f, Quality Gate e Pending Read passaram. Os testes de
[Mural](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52401726916)
e [Página](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52401726793)
pararam na compilação TS1360. Os dois repositórios simulados não
implementavam watchOwnBlockChanges$. Usar NEVER para representar uma
sessão estável sem eventos de bloqueio. Preservar a verificação de tipos
e a implementação real. Estes cenários visuais não certificam bloqueios.

No [Chat Firefox](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52401726730),
o segundo observador permaneceu em /dashboard/explorar por 60 segundos
apesar do link de controle presente. Reexecução isolada solicitada.
Causa pendente. Sem alterar o limite, os critérios ou o fluxo de navegação.
Para reverter, restaurar os simuladores e a documentação de 080a267f.

<a id="r241"></a>

### R2.41 — Revalidação de comentários por aviso privado

Em 58035826 os cinco workflows passaram, incluindo os dois visuais e
[Chat 8/8 após reexecução do WebKit](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52407854335).
A reexecução não determina a causa do timeout anterior.

manage-user-block.handler.ts já incrementa a revisão privada de ambos
os participantes na transação. ChatRepository compartilha a observação
existente e emite apenas void após a primeira revisão confirmada. A
comunidade não recebe UID, direção, motivo ou número da revisão.
O aviso não concede acesso. Reiniciar a consulta autorizada da primeira
página e descartar a geração anterior, mesmo sem alteração do contador.
Manter a lista própria independente, com erros tratados por fonte.

Sem varredura ou temporizador. O painel pode manter a assinatura privada
ativa enquanto o realtime do Chat for permitido. Outros eventos de Chat
também podem revalidar a página. Um bloqueio próprio pode gerar duas
reconsultas e reiniciar a paginação. O primeiro snapshot é referência.
Não há garantia de aviso antes dele ou com realtime do Chat desabilitado.

O teste Angular simula dois avisos com contador constante, remoção e
restauração. Simuladores visuais usam NEVER. Aceite pelo Quality Gate
e workflows aplicáveis. Ainda verificar entrega real de ponta a ponta
com duas sessões antes de encerrar R2. Sem alterar pesos ou publicar
crédito. Reversão pelos arquivos desta alteração na versão 58035826.

<a id="r242"></a>

### R2.42 — Aviso privado em duas sessões

Os cinco workflows de fb493884 passaram, incluindo o [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52492993352).

No ensaio de foto do mural substituir a escrita administrativa do bloqueio
pelas callables blockUser e unblockUser, nos dois sentidos. Cada cliente
Firebase observa apenas sua própria revisão. Estabelecer as duas referências
iniciais no servidor e exigir avanço de ambas após cada operação. Descartar
cache e gravações pendentes. Permitir somente version e revision no aviso.
A revisão não identifica a causa e não concede acesso.

Depois de cada entrega, verificar pela API do autor a ausência ou o retorno
do comentário, a contagem global nas duas vistas e o crédito em observação.
Encerrar as assinaturas antes dos próximos cenários ou no finally.
Aceite pelo marcador SCORING-R2.42 e Quality Gate aprovado. O ensaio
valida SDK e backend no emulador. A reconsulta é explícita no script,
sem montar duas telas Angular. Não alterar pesos nem fazer deploy.
Reverter teste e documentação para fb493884.

<a id="r2-exit"></a>

### R2 — Aceite para desenvolvimento

Os quatro workflows de a81fe034 passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52498006320/job/162412433298)
confirmou as seguintes evidências.

| Domínio | Resultado |
| --- | --- |
| Foto e publicação | Duas requisições, um comentário, zero fotos independentes |
| Comunidade | Crescimento único 1 mesmo com soma bruta de replay 2 |
| Perfil | Crédito observado 0,2 sem publicação |
| Visibilidade | Duas sessões, dois sentidos, quatro transições com aviso opaco |
| Moderação | Duas vistas em sete etapas, zero gravações pelos dois eventos atrasados |

Aceite por camadas. A R2.41 exercitou a tela com avisos simulados.
A R2.42 usou clientes Firebase e reconsulta explícita no emulador.
Para promoção, validar duas telas montadas, reconexão, primeira revisão
e indisponibilidade do realtime. Medir consultas duplicadas. Não ativar
crédito nem autorizar deploy. Reabrir R2 se a integração divergir.

<a id="r31"></a>

### R3.1 — Disputa temporal entre fotos em OBSERVE_ONLY

Reutilizar a política experimental existente com relógio controlado,
qualidade e segurança iguais e sem reações. Resultados locais do score
composto em comment-relevance.shadow.test.ts, antes da certificação CI.

| Instante | Foto A | Foto B |
| --- | ---: | ---: |
| Dia 0, 100 mil comentários em A | 93 | Ausente |
| Dia 30, 10 participações recentes em B | 70 | 78 |
| Dia 30, reentrega de 20 eventos antigos de A | 70 | 78 |
| Dia 31, 20 participações novas em A | 84 | 77 |
| Dia 31, moderação das 20 novas participações | 70 | 77 |

O teste exige mudança de liderança, estabilidade no replay e restauração
da pontuação sem as participações removidas. Os números não são metas
fixas de calibração. Não há alteração na fórmula nem escrita de ranking.
Aceite pelo marcador SCORING-R3.1 e Quality Gate aprovado. Próximo passo
é validar ordenação persistida e atualização seletiva sem varredura global.
Para reverter o ensaio e a decisão documental, restaurar os três arquivos
de a81fe034.

<a id="r32"></a>

### R3.2 — Ordenação persistida e atualização seletiva de fotos

Os três workflows de adf7db10 passaram. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52502980876/job/162429340806)
confirmou as notas da R3.1, inclusive 70 no replay e 84 na retomada.

Em photo-social.e2e.mjs, usar uma coleção temporária por execução no
emulador. Persistir o estado agregado, o total, o score e o próximo dia
em que o score arredondado muda. Busca binária válida apenas no cenário
monótono de comentários com outros sinais fixos. Horizonte de 365 dias.
Não agendar se não houver mudança nesse intervalo. Essa escolha experimental
não define a cadência de produção.

Dia 30, consultar dueAt até o relógio do ensaio em lotes de até dois.
Reler cada candidato em transação e recalcular diretamente no instante
atual. Das 34 fotos, só A deve vencer. Conferir liderança por consulta
ordenada no Firestore, repetição vazia e versões de A e B inalteradas
na repetição. Dia 31, aplicar 20 participações em A, processar os demais
vencimentos sem duplicação e conferir que A volta à liderança.

Aceite pelo marcador SCORING-R3.2 e Quality Gate aprovado. Simulação local
com armazenamento em memória retornou 33 vencimentos no dia 31. O número
de documentos selecionados não mede a cobrança de índices. Sem scheduler,
ranking público, índices novos ou deploy. Próxima validação proposta
para concorrência entre atualização temporal e evento legítimo.
Reverter teste e documentação para adf7db10.

<a id="r33"></a>

### R3.3 — Concorrência entre esfriamento e interação

Os quatro workflows de 758c97af passaram. O marcador R3.2 foi registrado
no [Media E2E de fotos](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52507782514/job/162445564639).
Entre 34 fotos houve um vencimento, zero repetições e 33 vencimentos no
dia seguinte. A liderança passou de A para B e voltou a A.

No ensaio isolado do Firestore, usar updateTime da seleção como condição
de versão na transação. Conferir também existência e vencimento. Contar
somente gravações efetivadas. Uma versão mais nova ainda vencida fica
para a próxima seleção. O ensaio verifica que essa seleção a processa.

Partir de 100 mil comentários e aplicar um lote elegível de 20 no dia 31.
Executar primeiro a interação, primeiro o esfriamento e iniciar ambos
em paralelo. A execução paralela não garante colisão física. As duas
ordens determinísticas complementam o teste. Exigir igualdade de estado,
total, score e próximo vencimento com a projeção esperada. Reapresentar
a seleção antiga e exigir updateTime inalterado.

Aceite pelo marcador SCORING-R3.3 no Media E2E de fotos e workflows
aprovados. O ensaio não mede contenção em produção nem implementa
deduplicação do lote de entrada. Sem ativar agendador ou ranking público.
Para reverter, restaurar teste e documentação de 758c97af.

<a id="r34"></a>

### R3.4 — Reentrega de comentários após esfriamento

Os quatro workflows de 31754e63 passaram. O [Media E2E de fotos](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52512587474/job/162461802744)
confirmou três ordens de concorrência, total de 100020 e zero gravações
obsoletas na R3.3.

No ensaio isolado, usar o ID canônico do comentário dentro da foto como
chave do recibo. Criar recibo e atualizar a projeção na mesma transação.
Usar a data original para a participação e o relógio do processamento
para projetar a nota. Rejeitar mudança da data associada ao mesmo ID.

Exigir um único incremento em duas entregas simultâneas. Após 60 dias
de esfriamento, a reentrega deve preservar estado, total, nota, prazo e
updateTime. Um segundo comentário elegível deve elevar a nota e levar
o total a 100002. Repetir o primeiro depois disso sem alterar a versão.

Aceite pelo marcador SCORING-R3.4 no Media E2E de fotos e workflows
aprovados. Cenário com entradas elegíveis em ordem e um recibo por
comentário novo. Não cobre reconstrução histórica, moderação de um
evento já contabilizado ou expiração de recibos. A coleção temporária
é removida no finally. Sem ativação em produção ou alteração dos pesos.
Reverter teste e documentação para 31754e63.

<a id="r341"></a>

### R3.4.1 — Navegação do observador após bloqueio entre abas

Em c2798126, Quality Gate, Pending Read e Media E2E passaram. O marcador
R3.4 confirmou duas entregas, um aceite, zero regravações e total 100002.
No [Firefox](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52516890056/job/162476227003),
o observador 0 permaneceu em Explorar por 60 segundos. O link de controle
estava presente e correto no diagnóstico e o perfil bloqueado não voltou.
Isso não confirma se o clique chegou ao link. O foco é uma hipótese.

Verificar remoção nas duas abas antes de ativar qualquer uma. Para a
interação, trazer a aba à frente, aguardar visibilidade e conferir destino
e ausência do perfil bloqueado. Registrar no diagnóstico de falha se o
clique chegou ao documento, correspondeu ao link, era confiável e ocorreu
com foco e visibilidade, além da prevenção da ação padrão quando disponível.
Manter um clique, mesmo prazo de navegação, rota esperada e documento
montado. Sem recarga, segunda tentativa ou mudança de produto.
Aceite pendente no Chat integrado. Reverter os três arquivos para c2798126.

<a id="r35"></a>

### R3.5 — Moderação sem renovação artificial

Os quatro workflows de 9726c804 passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52523219651)
confirmou R3.4 com um aceite em duas entregas. O [Chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52523219658)
fechou 8/8 após reexecução do WebKit. A causa do HTTP 429 na descoberta
permanece aberta. A aprovação não estabelece que o foco causou o timeout
anterior do Firefox.

Na projeção temporária de fotos, partir de 100 mil comentários agregados e
três participações elegíveis em datas distintas. Remover a segunda sete dias
após a terceira. Recalcular a partir do estado anterior às três, usando as
datas originais das duas restantes. O teto e o decaimento tornam imprecisa
a simples subtração de uma unidade. Registrar a remoção e a nova projeção
na mesma transação. Preservar o recibo para rejeitar uma reentrega.

Comparar a nota com e sem a segunda participação no mesmo instante.
Exigir total 100002, estado e vencimento equivalentes ao histórico válido.
Repetição da moderação, reentrega e recálculo obsoleto devem manter updateTime.
Aceite pelo marcador SCORING-R3.5 no Media E2E de fotos e workflows aprovados.
O ensaio usa três recibos conhecidos e simula a decisão de moderação.
Não cobre remoções anteriores ao agregado, reconstrução paginada ou
integração produtiva. Sem mudança no ranking público. Para reverter,
restaurar teste e documentação de 9726c804.

<a id="r36"></a>

### R3.6 — Reconstrução paginada após moderação antiga

Os quatro workflows de de1b14b7 passaram. O [Media E2E de fotos](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52533479659/job/162532655570)
confirmou a R3.5 com uma remoção, duas contribuições preservadas,
zero regravações e total de 100002 comentários.

No ensaio de foto
de certifyMediaRecovery, usar o mecanismo existente de reconstrução em
duas passagens, sem outro algoritmo de pontuação. A entrada sintética
congelada contém 130 comentários e três sinais de mídia. Os três últimos
comentários são da mesma pessoa no mesmo dia UTC, 45 dias antes do corte.

Marcar o comentário 128 como inelegível e retomar a entrada pelo segundo
cliente administrativo após a página de 128 registros. O próximo
comentário válido mantém o horário original e o terceiro não gera uma
segunda participação diária. Retomar também a redução cronológica.
Exigir que o estado anterior continue disponível até a conclusão, que
o resultado coincida com a reconstrução integral sem o comentário e que
uma repetição do fechamento preserve o resultado publicado no ensaio.

Aceite pelo marcador SCORING-R3.6 no Media E2E de fotos e workflows
aprovados. A fonte sintética é materializada em memória para comparação.
O limite de página se aplica ao processamento, sem medir custo ou escala
da extração em produção. Sem alteração do ranking público. Reverter teste
e documentação para de1b14b7.

<a id="r37"></a>

### R3.7 — Leitura paginada da fonte persistida

Os quatro workflows de 16409226 passaram. O [Media E2E de fotos](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52543802569/job/162568138399)
confirmou 130 comentários, uma remoção, duas páginas, duas retomadas
e fechamento repetido na R3.6.

No emulador, gerar em lotes uma fonte temporária congelada, com ordinais
contíguos em ordem de participante e data. Usar o offset confirmado por
append como posição de retomada. Consultar por ID com startAfter e limite
MEDIA_REBUILD_PAGE_SIZE. Conferir quantidade e sequência antes de avançar.
O segundo cliente retoma após a primeira página. A redução cronológica
também muda de cliente. O estado anterior permanece até o fechamento.

Com limite 128, são 385 comentários e três outros eventos em quatro
páginas. Cada participante contribui uma vez por dia UTC. O primeiro
comentário do segundo participante está moderado. Comparar o estado final
com as três contribuições válidas mais antigas, uma por participante,
e os demais sinais originais. Conferir repetição do fechamento.

Aceite pelo marcador SCORING-R3.7 no Media E2E de fotos e workflows
aprovados. O pico mede documentos por página de entrada, não memória
total do processo. A simulação local também rejeitou lacuna sem avançar
o offset. O ensaio pressupõe fonte imutável já ordenada. Não demonstra
custo de produção, escala de milhões ou proteção contra alteração de
conteúdo sob o mesmo ID. Sem alteração no ranking público.
Reverter teste e documentação para 16409226.

<a id="r38"></a>

### R3.8 — Histórico alterado durante a reconstrução

Os quatro workflows de 1003a995 passaram. O [Media E2E de fotos](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52549467189/job/162587708585)
confirmou 388 registros em quatro páginas, pico de 128 por consulta,
retomada e repetição do fechamento.

No emulador, criar o documento de controle da fonte após gravar a carga
inicial. Cada alteração posterior deve atualizar também esse documento no
mesmo lote ou transação. Fixar sua versão Firestore na abertura do trabalho.
Segundos e nanossegundos de updateTime distinguem os progressos de cada
versão. Dentro da transação de publicação, rejeitar documento ausente ou
versão diferente antes de aceitar inclusive uma repetição. A fonte
imutável em memória mantém o caminho anterior sem versão.

O ensaio altera a elegibilidade do primeiro comentário após a primeira
página, preservando identificador e contagem. O fechamento antigo deve
falhar e preservar a projeção anterior. Reabrir na nova versão com offset
zero, conferir a contribuição do segundo comentário na data original e
recusar outro fechamento antigo após publicar o resultado correto.

Aceite pelo marcador SCORING-R3.8 no Media E2E de fotos e workflows
aprovados. O controle custa uma leitura adicional no fechamento e pode
descartar trabalho já processado. Escritas que contornam a atualização
do documento de controle não são detectadas. Não ativar em produção
sem integrar todos os produtores. Sem alteração de pesos ou ranking
público. Para reverter, restaurar os seis arquivos de 1003a995.

<a id="r39"></a>

### R3.9 — Interrupção antecipada da reconstrução

O [Media E2E de e4e390e6](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52555087380/job/162607281293)
confirmou duas rejeições e uma retomada com contagem constante na R3.8.
Os quatro workflows de e4e390e6 passaram após a reexecução dos três
cenários cancelados do [Pending Read](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52555087317), com seis aprovações.

Para fontes versionadas, ler progresso e documento de controle juntos.
Verificar a versão antes de consultar a página de entrada, nas transações
de inclusão e redução e na leitura de fechamento. Preservar a conferência
transacional final da R3.8 contra alterações posteriores à leitura.
Fontes imutáveis sem versão continuam com a leitura anterior.

No ensaio, alterar a fonte após 128 de 388 registros. Exigir interrupção
antes da segunda consulta, rejeitar página em trânsito, redução e fechamento.
Retomar na nova versão e invalidar novamente após a conclusão para testar
o trabalho já pronto. O marcador R3.9 deve mostrar stoppedAt 128 e skipped
260. São registros de entrada evitados na execução antiga. A versão nova
ainda lê toda a fonte. Há uma leitura adicional de controle por operação
de progresso versionada, inclusive em cada tentativa transacional.
Não inferir economia líquida de cobrança. Sem mudança no ranking público.
Reversão pelos quatro arquivos de e4e390e6.

<a id="r391"></a>

### R3.9.1 — Acesso ao perfil pelo cartão compartilhado

O [Media E2E de 26825c06](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52561204250/job/162628612843)
confirmou stoppedAt 128 e skipped 260 em 26825c06. O Quality Gate passou.
O Pending Read teve cancelamento do candidato WebKit loopback.
No [Firefox](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52561204305/job/162628612255),
o overlay da prévia interceptou o ponteiro e o documento não recebeu o
clique. Focar a aba não bastou. Desabilitar a abertura automática apenas
no cartão compartilhado. Preservar o botão Ver resumo, foco, teclado,
toque e aria-expanded. Demais consumidores da diretiva não mudam.

No cenário entre abas, manter o ponteiro no link por 500 ms, acima dos
340 ms da diretiva, exigir ausência de prévia visível e navegar com o
clique normal. Sem clique forçado, redirecionamento ou aumento de timeout.
Reverter os cinco arquivos para 26825c06 se necessário.

Auditoria preliminar R3.10. Cada página versionada consulta progresso e
manifesto antes da leitura e novamente na transação de inclusão. São
quatro leituras de controle por página sem repetição. A redução lê dois
documentos de controle por tentativa, além dos totais. O fechamento lê
progresso e manifesto e a publicação relê o manifesto na transação.
Avaliar eliminar a consulta de progresso após a última página usando
o offset devolvido por append. Preservar as verificações transacionais.
Os 260 registros evitados não representam economia líquida de cobrança.

<a id="r310"></a>

### R3.10 — Custo de leitura da reconstrução

Os cinco workflows de 56547e69 passaram, incluindo o [Firefox](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52566549400/job/162647254437).
O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52566549455)
confirmou 128 registros lidos e 260 evitados no percurso obsoleto.

No leitor experimental de photo-social.e2e.mjs, encerrar a entrada pelo
offset confirmado por append. Continuar lendo progresso e versão antes
de cada página. Conferir a posição inicial e a retomada nas próprias
leituras, dispensando também duas consultas exclusivas de diagnóstico.

| Entrada válida de 388 registros | Antes | Depois |
| --- | ---: | ---: |
| Consultas de progresso no percurso normal | 5 | 4 |
| Documentos de controle nessas consultas | 10 | 8 |
| Documentos de controle nas quatro transações de inclusão | 8 | 8 |
| Total de controle da entrada sem novas tentativas | 18 | 16 |

Cada consulta de progresso lê dois documentos. Os dois diagnósticos
retirados não entram na comparação. A redução, o fechamento, a publicação,
as tentativas adicionais e as leituras de índice ficam fora desta conta.
O marcador mede chamadas do leitor. A quantidade de documentos de controle
é derivada do código. Não extrapolar para a fatura nem para o ranking público.

Simulação local com Firestore substituído em memória e rotina de progresso
real para 0, 1, 127, 128, 129, 256, 388 e 1024 registros. A fonte vazia
exige uma consulta inicial. Aceite pelo marcador SCORING-R3.10 no Media E2E
com quatro páginas, quatro consultas e zero consultas terminais no cenário
de 388 registros, preservando os testes de alteração do histórico.
Reverter os três arquivos para 56547e69.

<a id="r311"></a>

### R3.11 — Leitor comum de fotos e vídeos

Os quatro workflows de 77aa1aa4 passaram. O [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52572367583)
confirmou quatro consultas de progresso para 388 registros, sem consulta terminal.

Em OBSERVE_ONLY, readNext centraliza no pagedMediaStore a leitura antes feita
pelo teste. O produtor deve congelar a entrada em ordem de ator e tempo,
numerar os documentos de input a partir de zero com 12 dígitos e atualizar
o manifesto atomicamente com qualquer alteração. O leitor exige versão,
confere tamanho e sequência antes de gravar e usa o deslocamento confirmado
por append para encerrar. A transação revalida versão e posição. O observador
opcional conta chamadas e linhas para o teste, sem registrar identidades.

Aceite pendente no Media E2E para photo e video. Cada marcador SCORING-R3.11
deve confirmar 388 registros em quatro páginas com pico de 128, após retomada,
rejeição de histórico alterado e comparação com o cálculo integral.
Sem mudança de pesos, exposição pública ou deploy. Para reverter, restaurar
os quatro arquivos desta intervenção em 77aa1aa4.

<a id="r3111"></a>

### R3.11.1 — Compatibilidade do leitor com o SDK do cliente

Em 0909c592, três workflows passaram. O [teste social de mídia](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52578284073/job/162688172103)
parou em orderBy antes da primeira página. O cliente da raiz rejeitou o
FieldPath criado pelo SDK de Functions. A simulação em memória não exercitava
essa validação de instância.

O chamador fornece FieldPath.documentId() do mesmo SDK que criou o cliente.
O leitor importa apenas o tipo e conserva ordenação, limites, validação do
manifesto e retomada. Sem mudança de pesos ou deploy. O aceite continua
pendente dos dois marcadores da R3.11 no emulador. Para desfazer somente
esta correção, restaurar os quatro arquivos em 0909c592.

<a id="r4-visitas"></a>

### Aceite da R3.11.1 e preparação da R4 — fontes de visitas no backend

Em f7865155, passaram [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52583849976),
[Chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52583849868),
[Pending Read](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52583849957)
e [Media E2E](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52583849939/job/162707456503).
Os marcadores R3.11 e R3.10 confirmaram, para cada mídia, 388 registros,
quatro páginas, pico de 128, quatro consultas de progresso e nenhuma
consulta terminal. Aceite restrito ao leitor compartilhado em OBSERVE_ONLY.

#### Qual fonte respeita a limpeza de Visitados?

O [índice de descoberta](../discovery/index.ts) exporta as operações de
[prévia](../discovery/private-visit-history-preview.handler.ts). Elas exigem
o emulador de Functions, verificam App Check conforme configuração e vinculam
a chamada ao usuário autenticado. A existência do handler interno não demonstra
que o histórico persistente esteja disponível em produção.

O [repositório](../discovery/private-visit-history.repository.ts) registra
duas informações na mesma transação, com ciclos de vida diferentes.

| Fonte | Uso e limite | Efeito da limpeza |
| --- | --- | --- |
| [Histórico privado](../discovery/private-visit-history.policy.ts) | Até 50 perfis em 30 dias, com identificador do destino e horário da visita | Remove destinos e avança a geração para rejeitar gravações atrasadas |
| [Eventos de audiência](../discovery/profile-visit-event.policy.ts) | Registro diário por par direcionado, intervalo mínimo de 30 minutos e até seis visitas qualificadas por dia | Preserva eventos e limites de qualificação |

Decisão para a simulação futura de redescoberta individual. Avaliar apenas
o histórico privado vigente do próprio visitante. Excluir eventos de audiência
como complemento ou substituto, pois poderiam reintroduzir destinos apagados.
O [teste de histórico](../../../scripts/quality/private-visit-history.emulator.test.mjs)
já distingue esses efeitos. Esta revisão foi estática e não reexecutou essa suíte.

Manter peso zero enquanto faltar autorização específica ou fonte válida.
Na simulação, limitar o conjunto dos sinais de visita ao teto já proposto
de 5%, somente após validar elegibilidade bilateral, bloqueios e visibilidade.
Ao limpar, revogar ou trocar de conta, descartar também páginas e respostas
pendentes da sessão anterior. Testar que uma visita apagada deixa de influir
mesmo quando o evento diário permanece. Um perfil elegível ainda pode aparecer
pela ordenação normal. Não inferir gênero ou orientação a partir do histórico.

Pendente mapear o fluxo Angular e comprovar os controles de personalização.
Esta etapa altera apenas README e ROADMAP. Reversão documental por restauração
dos dois arquivos em f7865155.

<a id="r4-angular-visitas"></a>

### Preparação da R4 — auditoria Angular de Visitados

Revisão estática da main em 36d3c875. Escopo restrito ao percurso abaixo.

1. O [bootstrap do perfil](../../../src/app/layout/other-user-profile-view/application/visited-profile-bootstrap.orchestrator.ts)
   captura a sessão antes da consulta e registra a visita quando o UID
   retornado corresponde ao destino. O próprio perfil segue outro fluxo.
2. O [serviço de sessão](../../../src/app/core/services/discovery/discovery-session-visit-history.service.ts)
   valida o usuário atual, a geração e o encerramento da sessão. No modo
   comum mantém um Map em memória com até 24 destinos distintos. Uma nova
   visita atualiza a data. A gravação descarta entradas de 24 horas ou mais.
   A validade também é conferida na leitura. Não há gravação em armazenamento
   do navegador nesse serviço.
3. A troca do objeto User, mesmo com UID igual, ou a emissão de null
   reinicia o mapa, a fila pendente e o estado da sessão. O switchMap
   cancela a assinatura anterior. Isso não apaga dados remotos.
4. O [transporte](../../../src/app/core/services/discovery/private-visit-history-transport.service.ts)
   só habilita persistência em dev-emu com emuladores e Functions configurados
   e produção desativada. A prévia usa até 50 entradas por 30 dias. A fila
   serializa operações e rejeita gravações antigas após mudança de geração.
   O transporte oferece clear$, mas o serviço de sessão auditado não expõe
   uma ação de limpeza manual. Não considerar comprovado o percurso de
   exclusão pela interface.
5. A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
   separa a consulta de Visitados da recomendação. Para a ordenação, exige
   coincidência entre sessão, solicitação e usuário atual, fora da exploração.
   Restringe datas aos candidatos presentes e exclui o próprio perfil,
   ocultos, amigos contextuais e interesses contextuais.

#### Risco de dupla contagem

O [enriquecimento](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts)
já usa discoveryRecentVisitRankBoost no modo all com visibilidade aplicada.
A chave de ordenação dos candidatos comuns subtrai 3, 2 ou 1 do índice em
faixas sucessivas de oito horas. A partir de 24 horas o ajuste é zero.
Isso não equivale a um percentual do score. O efeito depende dos demais
candidatos e dos desempates. A pontuação calculada permanece separada.

Não foi identificado controle específico de autorização comportamental no
trecho que encaminha as datas. Autenticação e permissão para visualizar
o perfil não demonstram essa autorização. O peso zero proposto para a R4
não desliga a promoção atual. Nenhuma regra foi alterada nesta auditoria.

#### Critérios para a próxima simulação

Comparar três ordens sobre os mesmos candidatos sintéticos e relógio fixo.
Usar uma referência sem visitas, a regra atual isolada e a alternativa
isolada com teto de 5% do peso total. Nunca aplicar as duas juntas.
Sem autorização, após limpeza ou revogação, a alternativa deve reproduzir
a referência, inclusive após troca de conta e resposta atrasada. Verificar
0, 8, 16 e 24 horas, repetição, empates, páginas consecutivas, diversidade
e preservação de bloqueios. Não usar gênero nem eventos de audiência.

Cobertura existente consultada, sem reexecução nesta revisão:
[serviço](../../../src/app/core/services/discovery/discovery-session-visit-history.service.spec.ts),
[fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts)
e [ordenação](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.spec.ts).
Para desfazer esta revisão documental, restaurar README e ROADMAP em 36d3c875.

<a id="r41"></a>

### R4.1 — Simulação de redescoberta em OBSERVE_ONLY

Executar na raiz com `node --test scripts/quality/discovery-visit-ranking.simulation.test.mjs`.
Três testes locais aprovados. O [experimento](../../../scripts/quality/discovery-visit-ranking.simulation.test.mjs)
modela os candidatos comuns após filtros e a ordenação de 4804646e.
Não chama Angular ou Firebase. Nenhum dado pessoal ou sinal de gênero.

Hipóteses experimentais. Cem amostras pareadas com semente 42, cada uma
com 12 destinos visitados entre 60 elegíveis, seis páginas de dez e dois
destinos excluídos. Pontuações normalizadas começam em 1 e caem a cada par
de candidatos. A referência conserva a ordem. A regra atual desloca o índice
por 3, 2, 1 ou 0. A alternativa independente combina 95% da nota com 5%
de recência linear, de 1 na visita até 0 em 24 horas. Empates conservam a
ordem inicial na alternativa. Nenhuma combinação das duas promoções.

| Regra e distância entre pares | Visitados nos dez | Entradas novas sobre a referência | Maior avanço | Grupos nos dez | Mantidos nos dez |
| --- | ---: | ---: | ---: | ---: | ---: |
| Referência, todas | 1,82 | 0 | 0 | 6 | 10 |
| Atual, todas | 2,30 | 0,48 | 3 | 6 | 9,84 |
| 5%, 0,030 | 2,17 | 0,35 | 3 | 6 | 9,88 |
| 5%, 0,015 | 2,86 | 1,04 | 7 | 6 | 9,65 |
| 5%, 0,005 | 5,15 | 3,33 | 21 | 5,81 | 8,89 |

As quatro primeiras métricas usam visitas simultâneas recentes. O avanço
é o máximo na lista completa. As demais são médias. Grupos são seis rótulos
artificiais cíclicos. Mantidos mede a interseção da primeira página em
leituras sucessivas a 0, 8, 16 e 24 horas com o mesmo conjunto de candidatos.
Não mede satisfação, diversidade real nem frequência de exposição em produção.

O modelo verificou expiração, datas inválidas, deduplicação, bloqueio,
inelegibilidade e páginas sem duplicatas dentro de cada ordem congelada.
Na alternativa, ausência de autorização, limpeza, revogação e divergência de
conta ou geração reproduzem a referência. Simular um retrato antigo não testa
concorrência real, controles da interface ou cursores do servidor.

Decisão. Não ativar 5% fixos. A densidade das notas altera fortemente o
deslocamento. Avaliar pesos menores com limites explícitos de avanço e de
entradas adicionais por página. Sem mudança em produção. Para reverter,
remover o script e restaurar os dois documentos em 4804646e.

<a id="r42"></a>

### R4.2 — Calibração sintética com limites por página

Executar `node --test scripts/quality/discovery-visit-ranking.simulation.test.mjs`.
Cinco testes locais aprovados. O experimento preserva os três comparadores
da R4.1 e usa as mesmas cem amostras por distância, com relógio fixo.
Para cada peso p, a chave vale (1 − p) × nota + p × recência linear de 24 h.
A promoção por índice da aplicação fica fora das três alternativas.

Na ordem de referência congelada, cada visitado pode ultrapassar até dois
vizinhos sem visita válida, somente com nota ponderada estritamente maior.
Visitados preservam sua ordem relativa. Cada fronteira de dez permite uma
única promoção da página seguinte. O limite se aplica às entradas promovidas,
não ao total de visitados que já entrariam naturalmente. A regra experimental
depende da ordem completa e não resolve sozinha paginação remota.

| Distância entre pares | Sem ajuste | Atual | 5% livre | 1% limitado | 2% limitado | 3% limitado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0,030 | 1,82 | 2,30 | 2,17 | 1,82 | 1,82 | 2,16 |
| 0,015 | 1,82 | 2,30 | 2,86 | 1,82 | 2,16 | 2,18 |
| 0,005 | 1,82 | 2,30 | 5,15 | 2,18 | 2,18 | 2,18 |

Média de destinos visitados entre os dez primeiros com visitas recentes.
Os três modos limitados preservaram os seis grupos artificiais na primeira
página. Com 2%, entraram 0, 34 e 36 perfis adicionais em cem primeiras páginas,
respectivamente. Entre leituras sucessivas, permaneceram em média 10, 9,89 e
9,88 dos dez perfis. Essa estabilidade não comprova que a exposição repetida
seja agradável. A diferença para 5% combina mudança de peso e de algoritmo.

Escolha experimental para a próxima simulação, 2%. É o menor peso testado
que permite redescoberta entre páginas na distância intermediária, preservando
a composição na maior distância. A 1%, uma visita de 16 horas já não supera
a diferença de 0,005 no teste de idades mistas. O teste também cobre página
final parcial, lista vazia, isolamento, duplicatas e expiração.

Sem ativação ou coleta de dados. Reverter restaurando script, README e
ROADMAP em 5cd120ba. A validação local não certifica o Angular nem o servidor.

<a id="r43"></a>

### R4.3 — Repetição entre sessões simuladas

Os três workflows da R4.1 passaram em 5cd120ba. A R4.2 e a R4.3 seguem
juntas para certificação. Sete testes locais passaram com
`node --test scripts/quality/discovery-visit-ranking.simulation.test.mjs`.

Mantivemos o peso experimental de 2%, avanço máximo de duas posições e uma
entrada promovida por fronteira de dez. Cada amostra da R4.2 abre a descoberta
a 0, 1, 4, 8, 12 e 20 horas com as mesmas visitas e candidatos. Uma página
lida equivale a uma impressão simulada de todos os seus cartões. Só um avanço
sobre a posição natural nessa página inicia o intervalo. Reconsultar a mesma
página congelada não renova o prazo.

| Distância | Repetições sem intervalo | Com 8 h | Com 24 h | Perfis distintos sem intervalo / com 24 h |
| --- | ---: | ---: | ---: | ---: |
| 0,030 | 390 | 156 | 0 | 10 / 10 |
| 0,015 | 630 | 156 | 0 | 10,34 / 10,37 |
| 0,005 | 890 | 282 | 0 | 10,36 / 10,37 |

Repetições contam avanços do mesmo perfil após o primeiro em cada amostra,
somados em 600 primeiras páginas por linha e intervalo. Perfis distintos são
a média da união das seis primeiras páginas por amostra. Os seis grupos
artificiais permaneceram representados. A baixa variação da diversidade
não permite concluir que houve aumento relevante na descoberta.

Escolha para avaliação futura, 24 horas por perfil e visitante. O intervalo
impede nova promoção pela visita, inclusive após revisita dentro do prazo,
sem ocultar resultados naturais. A janela observada termina em 20 horas.
Um teste separado confirma nova promoção com visita fresca na hora 24.

O registro em memória pertence a uma conta e geração de histórico simuladas.
A ordem fica congelada entre páginas. Trocar conta, geração, autorização ou
revisão invalida a leitura antiga no modelo. A simulação não demonstra
visibilidade real, concorrência entre abas ou persistência após recarregar.
Antes de integrar, validar o controle de autorização, a limpeza, a expiração
e a medição de exposição sem coletar histórico adicional desnecessário.
Sem mudança produtiva. Para reverter somente R4.3, restaurar script, README
e ROADMAP em 4584ca85.

<a id="r44"></a>

### R4.4 — Auditoria estática da exposição de cartões

Base 43ad736c. Os sete testes da simulação passaram localmente. A R4.3
considera visível a página inteira na leitura. Essa hipótese serve para
comparar intervalos, mas não comprova exposição na interface.

#### Percurso observado

- A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
  combina sessão, acesso e preferências. visibilitychange leva request$ a
  null quando a aba fica oculta. Isso não informa qual cartão entrou na tela.
- O [template](../../../src/app/dashboard/discovery/public-profiles-list/public-profiles-list.component.html)
  cria app-user-card por perfil. A [lista](../../../src/app/dashboard/discovery/public-profiles-list/public-profiles-list.component.ts)
  rastreia pelo UID, permitindo reutilização após reordenação.
  O [cartão compartilhado](../../../src/app/shared/user-card/user-card.component.ts)
  não emite confirmação de exposição nesse percurso. Uma visita ao perfil,
  a criação do elemento e o carregamento da foto são eventos diferentes.
- A [diretiva de comunidades](../../../src/app/community/discovery/community-discovery-visibility.directive.ts)
  usa IntersectionObserver, 60% de interseção e 1.000 ms contínuos.
  Os [testes](../../../src/app/community/discovery/community-discovery-visibility.directive.spec.ts)
  cobrem duração, queda abaixo do limiar e emissão única por instância.
  A diretiva usa o primeiro registro correspondente do lote e lê o ID ao
  vencer o temporizador. Não verifica a visibilidade da aba nem a geração
  da sessão. Evitar conectá-la diretamente aos perfis.

#### Proposta experimental para a R4.5

Observar o host de app-user-card somente na lista de recomendações, sem
alterar o cartão global. Separar a regra temporal da identificação de
comunidades. Encaminhar eventos por Observable e cancelar a janela anterior
com switchMap quando o contexto mudar. Não adicionar listeners de documento
por cartão. O observador geométrico não prova atenção ou ausência de oclusão.

Confirmar somente um avanço efetivo por visita sobre a posição de referência,
com autorização vigente. Manter esse vínculo no contexto privado da fachada,
sem expor score ou histórico no DOM. A confirmação afeta a próxima ordenação,
preservando a página atual. O intervalo experimental de 24 horas começa na
confirmação. Não gravar dados, criar telemetria ou alterar a ordem nesta fase.

| Ensaio com tempo controlado | Resultado esperado |
| --- | --- |
| Pré-carregamento, cartão fora da tela, área nula ou observador ausente | Nenhuma confirmação |
| 59% por 2 s ou 60% por 999 ms | Nenhuma confirmação |
| 60% por 1.000 ms contínuos na aba visível | Uma confirmação |
| Entrada e saída no mesmo lote ou queda abaixo do limiar | Processar em ordem temporal e zerar a duração |
| Aba oculta antes do prazo e depois reaberta | Exigir nova medição e intervalo completo |
| Mesmo UID em nova ordem, troca de conta, limpeza, bloqueio ou revogação | Invalidar o temporizador e rejeitar a confirmação antiga |
| Destruição, remontagem ou callback atrasado | Liberar recursos e impedir duplicata no mesmo contexto |
| Posição natural, Visitados ou outra tela | Não consumir a oportunidade de redescoberta |

Verificar em navegador cartões maiores que a área útil, rolagem, sobreposições,
zoom e navegação por teclado antes de fixar o limiar. Nenhum teste de interface
foi executado nesta auditoria. Reversão documental pelos dois arquivos em
43ad736c.

<a id="r45"></a>

### R4.5 — Qualificação temporal em simulação

O [modelo](../../../scripts/quality/discovery-visit-exposure.simulation.mjs)
recebe um relógio, um leitor do contexto vigente e uma função de confirmação.
Os [ensaios](../../../scripts/quality/discovery-visit-exposure.simulation.test.mjs)
usam cartões sintéticos. Executar na raiz:

```sh
node --test scripts/quality/discovery-visit-exposure.simulation.test.mjs scripts/quality/discovery-visit-ranking.simulation.test.mjs
```

Resultado local com Node 24.24.0, sete testes de exposição e sete de ordenação
aprovados. O relógio começa no recebimento da geometria válida, sem crédito
retroativo. A área deve ser positiva e a interseção de pelo menos 60% durante
1.000 ms contínuos. Quedas no mesmo lote são processadas em ordem temporal.
A saída do limiar cancela a contagem. Ao voltar à aba é preciso nova medição.

O chamador fornece um contexto imutável e o substitui a cada transição.
A confirmação revalida a identidade desse contexto mesmo antes da entrega
da notificação de mudança. O modelo só admite cartões promovidos, elegíveis e
autorizados na recomendação. A confirmação é única por destino na mesma ordem,
sessão, conta e geração, inclusive após remontagem. A troca do observador ou a
destruição invalida callbacks atrasados. O teste de autorização usa valor
sintético e não demonstra a existência do controle na interface.

Limites. O modelo ainda não alimenta o intervalo de 24 horas da R4.3.
A simulação anterior continua assumindo que a página lida foi vista inteira.
Falta validar IntersectionObserver real, rolagem, sobreposição, zoom e troca
de aba, inclusive a entrega tardia de eventos geométricos. Sem alterações
em Angular, dados de usuários, telemetria, persistência ou ranking produtivo.
Para reverter apenas R4.5, remover os dois scripts de exposição e restaurar
README e ROADMAP em 699ee40a.

<a id="r46"></a>

### R4.6 — Teste de geometria e visibilidade no Chrome

Os três workflows de 43ad736c passaram. R4.4 e R4.5 seguem no mesmo envio
da R4.6. Os 14 testes com dados sintéticos passaram localmente.

O [ensaio](../../../scripts/quality/discovery-visit-exposure.browser.mjs)
executa o modelo R4.5 em Chrome com interface gráfica e perfil temporário.
O [workflow](../../../.github/workflows/discovery-visit-exposure.yml) usa
Xvfb, Node 24 e o protocolo nativo do Chrome em um perfil temporário. O cartão começa fora da tela,
passa por 59% e rolagem curta em 1280 × 800. Em 390 × 844, 60% de área
inicia a medição. A troca de aba interrompe a janela e a troca de ordem
invalida a medição no mesmo elemento. Exigir uma confirmação na nova ordem
com a aba visível. Tolerância de 1 ms na leitura do relógio do navegador.

Aceite pelo marcador SCORING-R4.6 e término bem-sucedido do job.
O teste usa HTML sintético. Não comprova o layout Angular, atenção,
oclusão por modais ou funcionamento em dispositivo móvel físico.
Não há armazenamento de visitas nem mudança no ranking. Para reverter,
remover o ensaio e o workflow e restaurar os dois documentos em cf9abf87.

#### Correções do ensaio R4.6

Em 8713ff24 e a669a017, o Chrome sob Playwright não confirmou a aba
oculta. A consulta externa e a desativação da emulação em uma sessão
adicional não resolveram. Em 2fb47dda, o controle pelo canal nativo
confirmou ocultação, retorno e uma emissão na ordem 2 após 1.000,1 ms em
Chrome 158. O job falhou na remoção do perfil temporário (ENOTEMPTY).
A R4.6.3 solicita fechamento normal do navegador, aguarda a saída e
repete a remoção em caso de gravações tardias. Falhas de limpeza continuam
reprovando o teste. O aceite exige a conclusão do job inteiro.

<a id="r47"></a>

### R4.7 — Intervalo a partir da confirmação de exposição

Os quatro workflows de aaada311 passaram, inclusive o [Chrome](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52613159258).
O [ensaio integrado](../../../scripts/quality/discovery-visit-ranking.simulation.test.mjs)
usa exposureWindow da R4.5 com a ordenação limitada a 2% da R4.2.
readOrder congela a ordem sem gravar exposições. A hipótese de leitura
integral fica restrita a assumeFullPage para reproduzir as métricas da R4.3.

No novo cenário, somente um perfil que avançou por visita pode iniciar o
intervalo. O relógio de exposição é convertido em instante absoluto na
confirmação. Uma visita nova não reinicia o prazo. A ordem exibida permanece
estável e a seguinte conserva a elegibilidade natural. Após 24 horas exatas,
uma visita ainda válida pode voltar a influenciar a ordem.

Quatro casos integrados e 14 anteriores passaram localmente com
`node --test scripts/quality/discovery-visit-*.simulation.test.mjs`.

- A pré-carga, a posição natural e 999 ms seguidos de queda para 59% não consomem a oportunidade.
- Após 5 s de espera e 1 s a 60%, o prazo começa no segundo 6. Uma nova ordenação
  com visita recente testa os limites de 24 h menos 1 ms e 24 h.
- Ocultação, troca de usuário, mudança de ordem ou revisão, limpeza, bloqueio
  e revogação invalidam a confirmação antiga.
- Duas vistas com o mesmo registro em memória e confirmações separadas por
  300 ms conservam o primeiro instante.

O cenário usa memória compartilhada no mesmo processo. Não valida sincronização
entre abas reais, persistência ou cartões Angular. O Chrome da R4.6 continua
testando a geometria separadamente. Sem alteração na descoberta produtiva.
Reverter os dois documentos e o teste de ordenação para aaada311.

<a id="r48"></a>

### R4.8 — Ciclo de redescoberta no Chrome

Em 1c9720f7, passaram Exposure, Quality Gate e Pending Read. O aceite
experimental da R4.7 não encerra a falha do [chat no WebKit](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52620034540/job/162831914746).
A espera por histórico anterior após reconexão expirou. Sem atribuição de
causa ou alteração de chat nesta intervenção.

O [modelo comum](../../../scripts/quality/discovery-visit-ranking.simulation.mjs)
alimenta os 18 testes locais aprovados e o [ensaio em Chrome](../../../scripts/quality/discovery-visit-exposure.browser.mjs).
A medição usa o cartão sintético como representante do candidato 10.
A geometria, a troca de aba e a duração são reais. As consultas seguintes
usam instantes simulados a partir da confirmação em memória. Cada uma
verifica 60 identificadores distintos em seis páginas.

| Consulta | Posição esperada |
| --- | ---: |
| Ordem inicial mantida após confirmação | 9 |
| Nova consulta imediata | 11 |
| Nova visita a 1 ms do fim do intervalo | 11 |
| Após 24 h apenas com a visita original expirada | 11 |
| Após 24 h com visita nova | 9 |

Exigir marcador SCORING-R4.8 e conclusão do job. A posição 11 confirma
elegibilidade natural na segunda página. O navegador não renderiza os
60 cartões Angular. Sem persistência, coleta de dados ou mudança produtiva.
Para reverter, remover o módulo comum e restaurar os dois documentos,
o teste de ordenação e o ensaio de navegador em 1c9720f7.

<a id="r49"></a>

### R4.9 — Preparação da lista Angular

O [Chrome de a604d122](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52624754470)
confirmou a sequência 9, 11, 11, 11, 9 da R4.8 após preservar a precisão
fracionária do relógio. O Quality Gate passou nesse mesmo commit.
[Chat, inclusive WebKit](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52624652391)
e [Pending Read](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52624652458)
passaram em 234358b6. A causa da falha anterior no WebKit permanece aberta.

A [diretiva](../../../src/app/dashboard/discovery/public-profiles-list/discovery-card-exposure.directive.ts)
fica restrita ao host app-user-card da lista de descoberta. Não muda o
componente compartilhado, sua marcação interna, navegação ou aparência.
DISCOVERY_EXPOSURE_SCOPE não possui provedor padrão. Sem provedor ou fora do
navegador, não há assinatura, observador geométrico nem temporizador.
A única ligação ativa nesta etapa está no teste Angular.

O futuro provedor local deve emitir null ao invalidar a autorização e
substituir o contexto imutável a cada ordem, sessão, revisão ou mudança de
elegibilidade. O conjunto promoted admite somente avanços efetivos por visita.
A diretiva combina o UID reativo do cartão e o contexto com switchMap.
A troca de contexto cancela a assinatura anterior mesmo com UID reutilizado.
A destruição encerra a assinatura. O adaptador deverá desconectar o observador,
cancelar a contagem e revalidar a sessão antes de confirmar. Erros do adaptador
seguem para ErrorHandler sem aviso duplicado pela diretiva.

O [teste da lista](../../../src/app/dashboard/discovery/public-profiles-list/public-profiles-list.component.spec.ts)
exercita dois cartões com dados sintéticos, contexto nulo, promoção seletiva,
reutilização do elemento na reordenação, revogação e destruição. Os 18 testes
locais do simulador passaram. Aceite Angular pendente do Quality Gate.
O teste com adaptador falso não mede geometria. Nenhuma nova coleta,
persistência ou mudança de pesos. A regra anterior de ordenação permanece.
Para reverter, remover a diretiva e restaurar os três arquivos da lista,
README e ROADMAP em a604d122.

<a id="r410"></a>

### R4.10 — Geometria em cartões Angular com perfis sintéticos

Os quatro workflows de adf33593 passaram, incluindo o [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52634254566)
e a [validação visual](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52634254526).

O token de exposição foi separado da diretiva para que apenas as três
configurações discovery-visual de angular.json substituam seu arquivo pelo
[provedor sintético](../../../src/app/dashboard/discovery/visual-validation/discovery-exposure-scope.visual.ts).
O build normal permanece sem provedor. O fluxo de teste só inclui o primeiro
perfil da lista determinística e publica eventos locais de montagem e descarte,
sem transmitir UID, score ou histórico.

O [ensaio](../../../scripts/quality/discovery-card-exposure.visual.mjs)
usa os hosts de UserCardComponent, o modelo temporal da R4.5 e um espaçador
temporário após a grade para permitir rolagem completa, inclusive no desktop.
Após as capturas existentes, mede a interseção em 390 × 844 e 1440 × 1000.
A primeira rolagem deve interromper a exposição. A revogação após o retorno
deve cancelar a assinatura antes da confirmação. Reativar com o cartão
visível deve confirmar uma única vez. Remover o espaçador e os ouvintes ao sair.

Aceite no Discovery Visual Validation em development, production e dev-emu,
com dois relatórios exposure por ambiente, duas montagens, dois descartes e
uma confirmação por relatório. O marcador SCORING-R4.10 cobre geometria
e ciclo da diretiva. Não mede atenção, autorização real ou intervalo de 24 h
no aplicativo. Nenhum sinal novo no ranking. Para reverter, restaurar a
diretiva, angular.json, workflow e documentos em adf33593 e remover os dois
arquivos de escopo e o gerador do ensaio.

<a id="r411"></a>

### R4.11 — Isolamento e invalidação durante a navegação

Os dez workflows de b327496b passaram. A [validação visual](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52638692263)
confirmou duas montagens, dois descartes e uma exposição por relatório
em seis combinações de ambiente e largura.

O [provedor visual](../../../src/app/dashboard/discovery/visual-validation/discovery-exposure-scope.visual.ts)
restringe a promoção à conta, sessão e geração originais da amostra,
com autorização ativa e sem bloqueio. Cada mudança incompatível emite
null para o switchMap da diretiva. NavigationStart invalida a exposição
mesmo que o Angular reutilize o cartão. O provedor normal continua ausente.

O [ensaio](../../../scripts/quality/discovery-card-exposure.visual.mjs)
mantém a confirmação positiva da R4.10 e inicia oito novas observações.
Trocar a conta, sair, substituir a sessão do mesmo usuário, bloquear,
limpar o histórico ou revogar a autorização deve encerrar a observação antes
de um segundo. As seis mudanças são sintéticas. O navegador também volta
pelo histórico com alteração de parâmetro na mesma rota e abre Visitados
pelo botão da interface. O primeiro caso exige que o elemento permaneça
conectado e o segundo exige sua remoção.

Aceite por relatório SCORING-R4.11 em 390 e 1440 px nos três ambientes,
dez montagens, dez descartes, uma confirmação de controle e nenhuma
confirmação tardia. Não certifica logout Firebase, bloqueio ou limpeza
persistente de uma conta real. Sem alterações no score ou coleta de dados.
Para reverter, restaurar provedor visual, gerador, workflow e documentos
em b327496b.

<a id="r412"></a>

### R4.12 — Sinais reais para invalidar a exposição

Revisão estática da main em 16b94ba6. A correção R4.11.1 alternou o
parâmetro de destino após o reload para provocar uma navegação real em ambas
as larguras. A [validação visual](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52644893474)
e o [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52644893522)
passaram nessa revisão. Conferidos seis relatórios com oito interrupções cada,
dez montagens, dez descartes, uma confirmação de controle e zero confirmações
tardias por relatório. [Chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52644421385)
e [Pending Read](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52644421376)
passaram em 2fda75bc. O teste visual simula a identidade e o histórico.

#### Fontes e limites

| Sinal | Evidência | Decisão para a promoção experimental |
| --- | --- | --- |
| Sessão | [AuthSessionService](../../../src/app/core/services/autentication/auth/auth-session.service.ts) emite null no início do encerramento e distingue a substituição do objeto User mesmo com UID igual. | Usar authUser$ e revalidar captureSession antes de confirmar. UID isolado não identifica uma sessão. |
| Acesso | [AccessControlService](../../../src/app/core/services/autentication/auth/access-control.service.ts) combina routerReady$ e isBlocked$ em canRunApp$. A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts) combina acesso, UID e usuário corrente. | Suspender se faltar acesso ou houver divergência de identidade. A liberação do aplicativo não autoriza uso comportamental. |
| Preferências | [IUserDados](../../../src/app/core/interfaces/iuser-dados.ts) separa adultConsent e discoveryPreferences. O [contrato de preferências](../../../src/app/core/interfaces/preferences/user-discovery-preferences.interface.ts) descreve filtros e interesses declarados. | Não foi encontrado nesses contratos um sinal específico para usar visitas. Ausência, erro ou revogação mantêm a nova influência em zero. |
| Bloqueios próprios | [FriendshipService](../../../src/app/core/services/interactions/friendship/friendship.service.ts) delega a [BlocksRepo](../../../src/app/core/services/interactions/friendship/repo/blocks.repo.ts) a consulta de isBlocked em users/{owner}/blocks. | Reutilizar ownBlockedUids$ na fachada. Aceitar apenas ready para a requisição vigente. Não abrir assinatura por cartão. |
| Bloqueios recebidos | O [backend de descoberta](../discovery/get-public-profiles-page.handler.ts) verifica as duas direções em lote. A [gravação da visita](../discovery/private-visit-history.repository.ts) também consulta os dois sentidos. | Uma lista local vazia não prova elegibilidade bilateral. Usar a página revalidada e invalidar com o fluxo de cache existente. Não há garantia de revogação remota instantânea entre consultas. |
| Histórico | [DiscoverySessionVisitHistoryService](../../../src/app/core/services/discovery/discovery-session-visit-history.service.ts) expõe snapshot$ e captureSession. sessionVersion aparece na prévia persistente. revision avança em atualização e serverGeneration é privada. | Não tratar revision como geração de limpeza. Uma lista vazia tampouco prova exclusão. Invalidar ao mudar o contexto e exigir estado pronto para a prévia. |
| Limpeza | O [transporte](../../../src/app/core/services/discovery/private-visit-history-transport.service.ts) oferece clear$ com UID e geração. O [endpoint exportado na prévia](../discovery/private-visit-history-preview.handler.ts) exige emulador. | O serviço de sessão auditado não oferece comando público de limpeza. Antes da ativação, ligar a ação ao dono da fila, cancelar pendências imediatamente e impedir restauração por respostas antigas. |
| Exposição | A [diretiva](../../../src/app/dashboard/discovery/public-profiles-list/discovery-card-exposure.directive.ts) cancela por switchMap e destruição. O [token normal](../../../src/app/dashboard/discovery/public-profiles-list/discovery-exposure-scope.ts) não tem provedor. | Manter assim até a validação. NavigationStart do ensaio visual não está conectado ao fluxo produtivo. |

#### Decisão para R4.13

Testar uma única composição reativa no limite da fachada. Emitir null ao perder
qualquer requisito, inclusive durante carregamento ou erro. Apenas filtrar
emissões inválidas deixaria a observação anterior ativa. Na retomada, exigir
nova página válida e uma janela de visibilidade completa. Revalidar a identidade
do contexto ao confirmar. Não expor ao navegador a lista de bloqueios recebidos.

Cobrir substituição do User com UID idêntico, logout, divergência temporária
do store, autorização ausente ou revogada, bloqueios pendentes ou com erro,
resposta antiga após limpeza e mudança de rota. Verificar que a quantidade de
assinaturas de dados não cresce com os cartões. Sem uma fonte autorizada, o
resultado esperado para o novo sinal é sempre inativo. A promoção anterior por
índice continua separada e precisa ser excluída de qualquer futura combinação.

A auditoria não alterou código, pesos, consultas ou persistência. Não executou
nova suíte. Para reverter, restaurar README e ROADMAP em 16b94ba6.

<a id="r413"></a>

### R4.13 — Elegibilidade reativa experimental

A [decisão](../../../src/app/dashboard/discovery/application/discovery-visit-eligibility.ts)
é compartilhada por lista. O [provedor de validação visual](../../../src/app/dashboard/discovery/visual-validation/discovery-exposure-scope.visual.ts)
substitui a condição exclusiva da R4.11 por esse fluxo. Apenas os cenários
sintéticos fornecem dados. O token normal continua sem provedor.

O adaptador deve entregar um novo contexto imutável para cada mudança
operacional. A identidade da sessão é uma referência estável até a troca
do usuário operacional, inclusive se o UID se repetir. A autorização
específica, o histórico e os bloqueios precisam pertencer à mesma sessão.
O fluxo exige UID coerente com o store, acesso, visibilidade, recomendação,
histórico válido e não vazio e bloqueios prontos. A origem deve fornecer
visitas já filtradas por validade e emitir nova revisão na expiração.

Cada admissão cria uma requisição local distinta. O carregador deve devolver
a mesma referência junto da página, sem enviá-la ao servidor. O conjunto
resultante inclui apenas destinos visitados, autorizados pelo backend,
efetivamente promovidos e ausentes dos bloqueios próprios. O visitante
fica excluído. Nova requisição, contexto inválido, falha ou fim do contexto
emitem null para interromper a observação. Respostas antigas não autorizam
cartões. Erros seguem ao ErrorHandler no adaptador visual. O compartilhamento
por shareReplay com refCount libera a origem ao sair o último assinante.

Os seis [testes](../../../src/app/dashboard/discovery/application/discovery-visit-eligibility.spec.ts)
passaram localmente em Vitest com RxJS 7.8.2. Cobrem troca de sessão,
ausência ou revogação de autorização, limpeza, retorno à rota, bloqueios,
falhas e cancelamento de observação ativa. Sessenta assinantes simultâneos
usaram uma assinatura de página. A verificação TypeScript isolada usou
Angular 21.2.24 e a interface da diretiva. Não substitui o build completo.

Limites. A página visual é simulada em memória. O teste não mede leituras
Firestore, não cria consentimento e não comprova a atualização de bloqueios
recebidos em tempo real. A decisão não calcula os 2% nem altera a regra
produtiva anterior. Para reverter, remover os dois arquivos de elegibilidade
e restaurar provedor visual, README e ROADMAP em 2da03956.

<a id="r414"></a>

### R4.14 — Revalidação no instante da confirmação

Os quatro workflows de 25267e42 passaram, incluindo o [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52653195040)
e os três ambientes de [validação visual](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52653194982).

A decisão de admissão é comum à abertura e à confirmação. O provedor
sintético conserva a última referência imutável recebida antes de notificar
os observadores. A confirmação vinculada à montagem exige a mesma referência,
assinatura ativa, host conectado, documento visível e destino promovido,
visitado e sem bloqueio próprio. Uma tentativa consome a função mesmo se
rejeitada. Isso não consome o intervalo de 24 horas. Uma nova medição deve
receber sua própria função. A página autorizada continua sendo a fonte do
conjunto promovido. Mudanças exigem substituir o contexto ou cancelar a
assinatura. Não há nova leitura de rede.

Nove testes locais passaram em Vitest, com verificação TypeScript isolada
do provedor. O ensaio visual exige uma confirmação positiva, rejeita
duplicidade e invoca explicitamente a função antiga após cada uma das oito
interrupções da R4.11. Conferir SCORING-R4.14 a 390 e 1440 px nos três
ambientes. A montagem é real, a autorização é simulada. Não há garantia
sobre mudanças remotas ainda não comunicadas ao cliente, nem persistência
ou ativação em produção. Restaurar os seis arquivos em 25267e42 para reverter.

<a id="r415"></a>

### R4.15 — Intervalo após remontagem do cartão

Em 8aa7bb6d a validação visual e Pending Read passaram. Firefox foi
cancelado na suíte de chat. O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52671244919)
falhou em functions_audit. Atualizados os overrides de Functions para
@grpc/grpc-js 1.14.6 e minimatch 11.0.25. O npm atualizou também
@isaacs/nonrecursive-glob-match para 1.1.14 no lockfile. A instalação
local sem scripts e npm audit --omit=dev retornaram zero vulnerabilidades
de produção. O ambiente local usa Node 24, o alvo de Functions é Node 22.

O provedor visual mantém em memória um prazo por identidade operacional e
destino, fora do ciclo de vida do cartão. A confirmação válida inicia o prazo
com relógio monotônico. Recusas não renovam o prazo nem consomem nova
oportunidade. A próxima confirmação exige nova qualificação, elegibilidade
e ao menos 24 horas desde a anterior. A limpeza de prazos vencidos ocorre
na próxima tentativa. O WeakMap permite liberar sessões sem referências.

O ensaio abre Visitados, aguarda a remoção do host, volta a Para você e
verifica que o novo elemento completa a janela de exposição. Exigir duas
tentativas, uma confirmação, onze montagens e descartes e nenhuma confirmação
tardia nas duas larguras de cada ambiente. A regra atua na confirmação do
provedor sintético. Não altera a posição natural, não persiste entre recargas
nem sincroniza abas. O tempo de 24 horas é validado com relógio controlado
nos testes unitários. A suíte local de elegibilidade passou em 11 casos.

Para reverter apenas a experiência, restaurar os quatro arquivos de código
e teste de descoberta e os dois documentos em 8aa7bb6d. Preservar as
correções das dependências de Functions.

<a id="r416"></a>

### R4.16 — Avaliação entre recargas e abas

Os oito workflows de b67ae640 passaram, incluindo
[Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52715533887)
e [Chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52715534450).
O [teste visual](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52715533987)
confirmou duas tentativas, uma confirmação, onze montagens e onze descartes
em cada combinação de largura e configuração da R4.15.

Após a verificação de remontagem, o [ensaio](../../../scripts/quality/discovery-card-exposure.visual.mjs)
abre um documento novo e mede o mesmo candidato sintético com o observador
real. Os valores são confirmações aceitas após uma janela válida por etapa.

| Campo | Condição |
| --- | --- |
| first | Uma confirmação inicial na aba A é obrigatória. |
| otherTab | Abrir B no mesmo contexto do navegador, com URL e largura equivalentes. |
| originalTab | Voltar a A sem recarga. Exigir zero confirmações adicionais. |
| reloaded | Fechar B, recarregar A e repetir a medição. |

Um em otherTab ou reloaded identifica perda do intervalo entre documentos.
Zero indica supressão nesse cenário. O sucesso do workflow comprova a execução
e os controles, sem exigir que a limitação permaneça. Não mede uma corrida
simultânea nem sessões Firebase reais. O teste mantém apenas contagens no
relatório e não acrescenta consultas de histórico por cartão.

A memória do provedor e a identidade de sessão são locais a cada documento.
Não transportar UIDs, listas de visitas ou prazos pessoais por armazenamento
local ou mensagens entre abas nesta fase. Antes de produção, comparar em
simulação uma decisão atômica por visitante e destino com vencimento no
servidor e invalidação por geração. Medir custo, revogação e indisponibilidade
sem ampliar o acesso aos perfis. Não ativar o sinal em caso de dúvida.

Reverter os dois documentos, o gerador visual e o workflow para b67ae640.

<a id="r417"></a>
### R4.17 — Confirmação centralizada simulada

A R4.16 permanece local ao documento. Executar
`node --test scripts/quality/discovery-visit-ledger.simulation.test.mjs`.
A simulação usa um documento em memória por visitante com geração,
autorização, até 50 visitas elegíveis sintéticas e confirmações por destino.
Uma leitura por ordem congelada evita consultar cada cartão. Destinos
distintos do mesmo visitante disputam a mesma versão. Após três tentativas
sem sucesso, a confirmação falha. Sem leitura válida, a ordem é natural.

Duas abas já abertas podem promover o mesmo perfil antes da confirmação.
Somente uma grava. Uma nova ordem passa a mostrar o perfil na posição
natural 11 em vez de 9. A repetição não renova o prazo. Com nova visita,
a promoção volta exatamente em 24 h pelo relógio simulado do servidor.
Exibição natural ou incompleta não consome o prazo. Revogação, remoção
do destino e troca de geração invalidam a tentativa em curso.

Para 1.000 visitantes com duas confirmações simultâneas cada, foram
3.000 leituras, 1.000 gravações e 1.000 novas tentativas, excluídas
preparação e leituras de ordenação. São operações lógicas em memória.
Faturamento, latência e contenção reais seguem em aberto. A qualificação
da exposição é premissa sintética. Antes de integrar, validar a origem da
evidência, sua validade e a invalidação transacional no emulador.
Nenhuma persistência no navegador ou alteração da aplicação.
Para reverter, remover o teste e restaurar estes documentos em 5086de9c.

Em d8722fb6 as duas tentativas passaram nos 22 testes e excederam 10 s
em Browser.getVersion. Reservar 45 s só para a inicialização do Chrome.
Manter 10 s nos demais comandos e preservar todos os critérios visuais.
Reverter também o script browser.mjs para retornar à R4.16.

<a id="r418"></a>
### R4.18 — Concorrência e acesso no emulador

O job ledger de Discovery Visit Exposure usa apenas demo-discovery-ledger
em 127.0.0.1:8080. Reproduzir com o comando do workflow e GCLOUD_PROJECT
igual ao projeto de demonstração. A coleção syntheticVisitLedgers contém
um par fictício. As regras atuais devem negar leitura e gravação a clientes
anônimos, ao titular e a terceiros. Nenhuma regra é alterada.

Dois clientes privilegiados do SDK Web simulam o serviço com transações
otimistas. Uma barreira força a leitura da mesma versão. Exigir uma única
confirmação e releitura após conflito. Também intercalar revogação, troca
de geração e remoção do destino. Repetição não estende o prazo e a janela
reabre em 24 h somente com visita vigente. O relógio é injetado.

Os logs race e complete contam leituras transacionais e gravações aceitas,
excluindo preparação, mudanças externas e verificações. Não estimam cobrança,
latência nem bloqueios do SDK Admin. A evidência ainda é sintética e confiada
pelo teste. Nenhum sinal ativado. Para reverter, remover o teste e restaurar
workflow e documentos em 3b4c5d5c.

Em 18316f99 a leitura anônima passou indevidamente no emulador sem o
arquivo gerado. Executar npm run rules:build e npm run rules:check antes
de iniciar o emulador e abortar se firestore.rules estiver ausente ou vazio.

<a id="r419"></a>
### R4.19 — Origem e validade da confirmação

No job ledger, o serviço simulado emite um identificador aleatório para
um avanço de posição sintético. O registro privado vincula visitante,
sessão, destino, geração e emissão. O cliente devolve apenas identificador
e indicação de exposição qualificada. A identidade e o relógio são injetados
pelo teste. Exigir idade entre zero inclusive e cinco minutos exclusive,
prazo experimental para limitar o uso tardio. Preservar as 24 h do intervalo
e da validade da visita. Consumir a autorização na mesma transação que
registra a confirmação. Uma substituição invalida a anterior.

Testar emissão futura, limite exato, troca de sessão, substituição durante
a transação, repetição, ausência de avanço e campos extras. Os contadores
excluem a emissão simulada. Uma única autorização por par pode invalidar
a de outra aba. A declaração de visibilidade ainda depende do observador.
As posições são fixas e a autenticação é simulada. Sem ativação em produção.
Reverter o teste e os dois documentos para 9387da0f.

<a id="r420"></a>
### R4.20 — Duas abas sintéticas no emulador

O job ledger compara a ordem natural com duas páginas congeladas pela
simulação compartilhada. Para um único par, a subida de 11º para 9º
permite emitir uma autorização em transação. Abas da mesma sessão
reutilizam a autorização vigente sem renovar o vencimento. A emissão
pode exigir uma gravação adicional fora dos contadores da R4.19.

Cada aba usa o observador compartilhado com relógio e interseção simulados.
Após 999 ms a 60%, cair para 59% interrompe a contagem. Uma nova janela
contínua de um segundo a 60% habilita o retorno. Duas confirmações devem
produzir um único registro. Recarregar após a confirmação deve devolver
o perfil à posição 11 sem autorização nem nova confirmação.

O teste permite dois destaques antes do primeiro registro. Ainda falta
integrar as abas reais do Chrome ao emulador. Nenhuma alteração em produção.
Para reverter, restaurar teste e documentos em b295a978.

<a id="r421"></a>
### R4.21 — Duas abas reais do Chrome e emulador

O job ledger executa o teste sob Xvfb. Os dois jobs compartilham o
lançador do Chrome com perfil temporário. O processo Node fornece a ordem
sintética e o identificador de uso único, recebe o retorno do observador
e chama a transação do emulador. O Chrome mede interseção, tempo e
visibilidade em cartões sintéticos. A aba oculta deve permanecer sem
retorno enquanto a ativa qualifica o perfil em 9º. Ao alternar as abas,
o retorno tardio da ordem antiga deve ser rejeitado. Uma recarga deve
mostrar o perfil em 11º sem renovar o registro.

O teste permite que uma ordem congelada continue visível. A ponte de teste
usa o protocolo do Chrome e identidade simulada. A aplicação e as regras
de produção permanecem intactas. Para reverter, remover o lançador novo
e restaurar os dois scripts, workflow e documentos em 275390f4.

<a id="r422"></a>
### R4.22 — Revogação e retomada no Chrome

No job ledger, revogar a autorização e remover o identificador durante
a contagem do observador. A aba desatualizada ainda pode emitir um retorno.
A transação deve rejeitá-lo durante a revogação e depois da reautorização,
preservando o novo identificador. O teste usa a mesma geração para isolar
a troca de autorização.

Interromper a segunda exposição trocando de aba após cerca de 300 ms.
Aguardar 1,1 s em segundo plano sem registro. Exigir uma nova contagem
de um segundo em primeiro plano e uma confirmação aceita. A medição
do relógio do navegador admite 1 ms de tolerância. O temporizador do
observador permanece em 1.000 ms. A revogação é aplicada pelo serviço
simulado, sem atualizar a interface em tempo real. Nenhuma ativação.
Restaurar o teste e os dois documentos em f4b55216 para reverter.

<a id="r423"></a>
### R4.23 — Auditoria de integração em 56f57480

**Decisão.** Manter a influência atual e a prévia desligada do fluxo normal.
A aprovação do [ensaio](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52750234570)
cobre cartões sintéticos no Chrome. O [chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52750234502)
teve oito jobs cancelados. A causa permanece indeterminada. Quality Gate e
Pending Read passaram. Esta auditoria documental não autoriza deploy.

#### Onde a ordem muda

A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts) entrega recentVisitTimestamps fora da exploração
com UID coerente e filtros de contexto. O [enriquecimento](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts)
aplica o sinal no modo all com visibilidade e identidade conferidas.
Preserva os espaços de amizades e interesses pendentes. Nos demais espaços,
a [função de sessão](../../../src/app/core/services/discovery/discovery-session-visit-history.service.ts) calcula o teto de três vezes a fração
restante de 24 h. A ordenação usa índice menos bônus, depois bônus e índice.
Isso difere da [simulação](../../../scripts/quality/discovery-visit-ranking.simulation.mjs), que combina 98% de score e 2% de
recência no modo two e limita o deslocamento. A passagem de 11º para 9º
é um resultado daquela massa de teste. Usar a lista já beneficiada como
entrada da candidata aplicaria a visita duas vezes.

#### Limites da evidência

| Fronteira | Constatação e condição para avançar |
| --- | --- |
| Ordem | O [teste integrado](../../../scripts/quality/discovery-visit-ledger.emulator.mjs) calcula duas páginas no Node e desenha elementos div. Comparar as ordens a partir da mesma lista elegível anterior ao bônus. Somente avanço efetivo de posição em uma ordem congelada admite confirmação. |
| Observação | A [diretiva Angular](../../../src/app/dashboard/discovery/public-profiles-list/discovery-card-exposure.directive.ts) combina escopo e UID e cancela via switchMap. O [token normal](../../../src/app/dashboard/discovery/public-profiles-list/discovery-exposure-scope.ts) não fornece escopo padrão. O [provedor visual](../../../src/app/dashboard/discovery/visual-validation/discovery-exposure-scope.visual.ts) injeta alvos sintéticos. Testar app-user-card com o UID reciclado e a troca de rota antes de conectar o provedor. |
| Identidade e privacidade | A [elegibilidade](../../../src/app/dashboard/discovery/application/discovery-visit-eligibility.ts) exige autorização da sessão, histórico pronto, bloqueios e página correspondentes. A [página do servidor](../discovery/get-public-profiles-page.handler.ts) filtra bloqueios. Revalidar na confirmação. A identidade fixa do teste e o acesso à aplicação são insuficientes para autorizar a nova influência. |
| Limpeza | serverGeneration é privada no serviço de sessão. A [prévia de limpeza](../discovery/private-visit-history-preview.handler.ts) exige Functions Emulator. Distinguir revisão, sessão e geração de limpeza. Invalidar retornos em trânsito quando o contexto mudar. |
| Persistência | A ponte Node lê o retorno do Chrome e confirma um par com privilégio no emulador. O identificador vincula a autorização à sessão e ao destino. O cliente ainda declara a visibilidade. Medir emissão, repetição, contenção e falha com vários destinos antes de estimar custo. |

#### Critério para R4.24

Em testes isolados do enriquecimento, congelar tempo e entradas e comparar
três saídas independentes — sem visita, atual e candidata. Conferir a mesma
população sem duplicações, posições protegidas, empates, limite de página,
visita futura e expiração em 24 h. Sem autorização ou após revogação,
a candidata deve coincidir com a referência sem visitas. Preservar o
comportamento normal e evitar consultas por cartão. Reverter esta auditoria
restaurando apenas os dois documentos em 56f57480.

<a id="r424"></a>
### R4.24 — Comparação isolada no Angular

Complemento à auditoria anterior. O [chat manual de 616ef884](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52756991517)
passou em oito ambientes. Consultar push e workflow_dispatch pelo mesmo
SHA. As execuções da mesma referência disputam o grupo chat-browser.
Evitar novo disparo enquanto houver uma execução válida.

O [teste de enriquecimento](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.spec.ts) congela o relógio
e compara 14 perfis elegíveis empatados e um rejeitado. A ordem atual vem
do serviço Angular. A candidata recebe somente a referência sem bônus
e os totais do serviço. O teste importa o [simulador compartilhado](../../../scripts/quality/discovery-visit-ranking.simulation.mjs)
com declaração de tipos restrita à comparação. Nenhum import produtivo.

| Modalidade | Posição esperada na massa de teste |
| --- | --- |
| Sem visita | 11ª |
| Atual, visita imediata | 8ª |
| Candidata de 2% | 9ª |

Conferir população, filtros, estabilidade dos demais perfis, amizade,
interesse, data futura, expiração, ausência de visitas, revogação e
trocas de geração e identidade. O ensaio reserva os espaços protegidos
antes de comparar os demais. O limite de página do simulador incide
sobre os espaços ordinários. Validar a fronteira física com espaços
intercalados antes de integrar. A candidata continua experimental.
Para reverter, remover a declaração .d.mts e restaurar teste e documentos
em 616ef884.

<a id="r425"></a>
### R4.25 — Limites físicos com visitas simultâneas

A R4.24 removia posições protegidas antes de contar deslocamentos.
O ensaio agora mantém a ordem completa. No cálculo experimental, cada
posição protegida conta no limite de duas casas e permanece fixa.
Uma visita pode passar sobre ela se houver destino livre dentro do limite.
A fronteira usada é a do cartão na lista, com uma entrada promovida por
fronteira na mesma ordem. O bônus da aplicação permanece inalterado.

O teste Angular usa a ordem do enriquecimento, com amizade e interesse,
e reserva mais dois cartões sintéticos. Na janela de quatro posições de
9º a 12º, o 10º fica fixo, o 11º sobe para 9º e o 12º chega a 11º.
O [teste Node](../../../scripts/quality/discovery-visit-ranking.simulation.test.mjs) cobre duas fronteiras,
64 configurações de posições fixas e 16 de visitas por fronteira
(2.048 combinações), além das duas fronteiras na mesma lista.
Verificar população, posições protegidas, limite de avanço e entradas.
O tamanho de página de dez cartões é próprio da simulação. Uma lista
completa em memória não demonstra o comportamento com cursores reais.
Reverter os testes, simulador, declaração e documentos em 1cbe5b9a.

<a id="r426"></a>
### R4.26 — Carregamento progressivo da descoberta

Os cinco workflows de c7bbc941 passaram. A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
pede 24 perfis por padrão e exclui a lista de visitados da paginação normal.
Na varredura geral, o [servidor](../discovery/get-public-profiles-page.handler.ts)
ordena por updatedAt e ID decrescentes. O cursor avança até o candidato que
completa o lote ou até o fim do trecho examinado. Filtros e revalidação podem
deixar uma página curta. O repositório encerra a sequência com reachedEnd
ou cursor ausente. A lista mescla por UID e o enriquecimento reordena os
candidatos disponíveis. Uma visita não recupera por si só o próximo lote.

**Defeito identificado.** O [redutor](../../../src/app/store/reducers/reducers.discovery/discovery-feed.reducer.ts)
marcava loadingMore ao receber loadDiscoveryNextPage. Quando o
[efeito](../../../src/app/store/effects/effects.discovery/discovery-feed.effects.ts) consultava o estado já reduzido,
a guarda de leitura em curso barrava a própria solicitação. A primeira
página seguia outro caminho.

Preservar a ação pública. Emitir discoveryNextPageStarted com startWith
dentro de exhaustMap somente após as verificações de cursor, estado e UID.
Manter cancelamentos e tratamento centralizado de erros. O
[teste integrado](../../../src/app/store/effects/effects.discovery/discovery-feed.effects.spec.ts) usa Store e efeitos reais
com repositório simulado. Verificar identidade divergente, clique duplo,
repasse de cursor, atualização sem duplicar UID e fim da sequência.
A mudança afeta a paginação normal. O peso experimental permanece inativo.
Para reverter, restaurar ações, efeito, teste, redutor e documentos em c7bbc941.

<a id="r427"></a>
### R4.27 — Continuação limitada e retomada por cursor

A R4.26 passou nos quatro workflows após reexecutar o Chromium CSS
Candidate. Na primeira tentativa ocorreram 22 chamadas de descoberta
em três contextos, duas com HTTP 429 e nenhuma de paginação por cursor.
A causa do consumo adicional continua aberta. Preservar a cota do servidor.

A primeira página continua com uma leitura. Quando o usuário pede mais,
o efeito aceita um segundo lote somente se o primeiro vier vazio do
servidor com cursor novo e sem indicação de fim. Dois vazios devolvem
o controle ao botão. Filtros locais que ocultam cartões não disparam
busca automática. Um cursor que se repete no mesmo clique interrompe
a leitura e passa pelo tratamento centralizado. Não repetir erros
automaticamente. O limite de duas chamadas vale por solicitação admitida.

Em falha de paginação o redutor preserva os cartões e o cursor da leitura
que falhou. A fachada encaminha a tentativa explícita à próxima página.
Erros de entrada, validação de bloqueios e histórico mantêm a atualização
normal. Os testes usam Store real com repositório simulado e fachada
com dependências simuladas. Nenhuma alteração nos pesos ou permissões.
Para reverter, restaurar ações, estado, redutor, efeito, fachada, testes
e estes documentos em 60cb968a.

<a id="r428"></a>
### R4.28 — Auditoria de leituras da descoberta

Nos [oito artefatos de 81ccaf95](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52781670091),
o cenário de bloqueio em três contextos teve 18 chamadas em cinco ambientes
e 19 em três. Foram sete listagens, uma busca e dez ou onze hidratações.
No [CSS Candidate de 60cb968a](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52771755969/job/163338034445)
houve 22 tentativas, 14 hidratações e duas respostas 429. A primeira
rejeição ocorreu na tentativa 21. Nenhuma usou o cursor de continuação.
O limite de rajada é 20 por 60 s. O custo estimado não substitui o servidor.

O [ensaio](../../../scripts/tests/chat-integrated-browser.e2e.mjs)
atribui números sequenciais locais aos conjuntos de UIDs de hidratação.
Somente rótulos temporários e contagens entram no diagnóstico adicional.
O [resumo](../../../scripts/tests/chat-integrated-browser-metrics.mjs)
mede a janela móvel, os lotes presentes em mais de um contexto e repetições
no mesmo documento, incluindo as iniciadas antes do término observado da
anterior. O mesmo lote pode exigir autorização nova após bloqueio ou rota.
A igualdade do conjunto não identifica o componente chamador.

A fronteira PublicProfileReadBoundaryService compartilha leituras em curso
na sessão e isola revalidações explícitas. Manter os limites, a separação
de sessões e a ausência de cache de autorização concluída. Sem alteração
de tráfego produtivo. Reverter os três scripts e documentos em 81ccaf95.

<a id="r429"></a>
### R4.29 — Origem das consultas por identificador

A R4.28 confirmou quatro a cinco repetições sequenciais por ambiente.
No código, VisitedProfileBootstrapOrchestrator usa getPublicUserById$
com atualização forçada pelo FirestoreUserQueryService. A timeline
observa watchMediaIndex$ e lê páginas de mídia. A recuperação de uma
escuta indisponível pode usar readByUids$. Preservar essas verificações.

Separar entrada, publicação, abertura e fechamento da foto, ações e
restauração da lista. Nas réplicas Chromium, discovery-initiators.json
registra somente contexto sintético, fase e caminhos locais reconhecidos
na pilha do transporte. discovery-callers.json lista candidatos estáticos.
O índice depende dos comentários de módulo da compilação de desenvolvimento.
Uma pilha incompleta não comprova ausência de consulta. Não persistir
pilhas, URLs, argumentos ou identificadores pessoais. O protocolo de
depuração pode alterar tempos. Comparar com os demais ambientes.
Reverter scripts e documentos em 5f747e55.

<a id="r4291"></a>
### R4.29.1 — Continuação do visualizador

No [ensaio de 97b5b070](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52792952228),
a réplica Chromium 1 registrou uma hidratação na entrada do perfil, outra
na publicação, uma na abertura e outra após duas buscas de mídia durante
a abertura. A pilha assíncrona ficou incompleta. O encadeamento abaixo
foi verificado no código e a economia deve ser confirmada por comparação.

PublicProfileTimelineViewerService reautoriza a foto selecionada.
PhotoViewerComponent antecipa a continuação. PublicPhotoContinuationService
consulta os rankings e só então descartava itens da lista e do próprio
usuário. PublicPhotoRankingQueryService já havia acionado PublicPhotoAccessService,
que usa PublicPhotoOwnerEnrichmentService e getProfilesByUids$.

Aplicar o mesmo predicado local antes da hidratação e na saída. A identidade
combina proprietário e foto. Conservar hasMore e nextCursor do lote bruto
para procurar a próxima página mesmo quando todos os itens são excluídos.
Nenhuma autorização é reaproveitada. Sem mudança nas cotas, no acesso à
foto selecionada ou nos pesos. Reverter serviços, testes e documentos em
97b5b070 para desfazer o filtro antecipado.

<a id="r430"></a>
### R4.30 — Separar presença e listagem global

Nos oito ambientes de e65bd452 foram 145 consultas agregadas no cenário
de bloqueio, frente a 148 em 97b5b070. O custo de pico continuou entre
18 e 19 unidades por minuto. Comparar novamente discovery-quota-evidence.json
e os retornos dos dois observadores. Essas medições são do ensaio sintético.

DiscoveryPublicProfilesFacade usa UserPresenceQueryService diretamente
para cruzar a presença com os cartões elegíveis. O botão Somente online
altera essa interseção. A rota explorar também ativava OnlineUsersEffects,
que consulta perfis por UID para materializar a listagem global mesmo
quando ela estava ausente. O gate canRunOnlineUsers$ passa a exigir
OnlineUsersComponent montado nessa rota. OnlineUsersDemandService conta
montagens e libera a demanda com DestroyRef após a última desmontagem.
Não retém dados de sessão. Mantêm-se autenticação, elegibilidade, bloqueios,
presença própria, revalidação de página e as rotas online e online-users.

Testar montagens simultâneas, desmontagem, troca de rota e retorno.
Para reverter, remover o serviço de demanda e restaurar controle de acesso,
componente, testes e documentos em e65bd452.

<a id="r431"></a>
### R4.31 — Transição direta entre contas

Na R4.30, os [oito ambientes do chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52803826005)
registraram 13 consultas cada. A troca direta de UID ainda podia reter a
última lista de presença compartilhada até a próxima emissão da nova
escuta. O cancelamento da fonte por switchMap sozinho não limpa o replay.

Na [consulta de presença](../../../src/app/core/services/data-handling/queries/user-presence.query.service.ts), emitir uma lista
vazia antes da resposta ao trocar diretamente de conta. Preservar a primeira
assinatura, recálculo local e encerramento da sessão. A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
suspende os cartões se o perfil corrente e a identidade da consulta divergem.
Presença só restringe os resultados já elegíveis.

O [teste Angular](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts) combina a consulta real
e a fachada com duas identidades simuladas, fontes controladas e cartões
de teste. Conferir emissões intermediárias, resposta tardia, bloqueio,
perfil ausente, filtro, saída e quantidade de assinaturas. O cenário não
autentica duas contas reais no Firebase. O novo peso continua desligado.
Reverter consulta, fachada, teste e documentos em ec41d1f9.

<a id="r432"></a>
### R4.32 — Observação isolada na fachada

O [teste Angular](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts) fornece
DISCOVERY_VISIT_ORDER_OBSERVER somente no TestBed. Sem provedor não há
captura da referência ou cálculo alternativo. A ordem exibida continua
sendo a atual. O observador não devolve perfis, não grava histórico e
não confirma exposições. Falhas seguem o tratamento central sem notificação.

O enriquecimento pode capturar a ordem antes do bônus de visita, com
a mesma partição de interesses. A fachada restringe a referência aos
cartões visíveis em Para você, com histórico da conta atual. A amostra
leva índice atual, total, posição protegida e idade relativa da visita.
Não inclui UID nem apelido. Não persistir nem registrar amostras.
O teste usa índices locais e o simulador de 2% com pageSize da consulta.
O padrão de dez permanece para os ensaios anteriores.

Em 25 cartões elegíveis empatados e um incompatível, verificar posições
25ª sem visita, 22ª atual e 23ª candidata. Conferir ausência de leitura
adicional, desativação em Explorar e troca de titular do histórico.
A lista sintética acumulada não exercita o transporte real do cursor.
Reverter os arquivos alterados para 440434e8.

<a id="r433"></a>
### R4.33 — Continuação e bloqueio na mesma sessão

O [teste da fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts) usa efeitos de entrada
e continuação, redutor e enriquecimento reais. Transporte, ações do Store,
histórico e bloqueios são controlados em memória. A primeira página contém
24 perfis e a segunda repete um UID antes de completar 30 perfis únicos.
Dois cliques durante a leitura devem produzir uma única continuação.

Duas visitas competem na fronteira. Na massa empatada, exigir uma entrada
na primeira página, posição 23 na simulação de 2% e posição 22 na lista
atual para o perfil que ocupava a posição 25. Verificar que amizade e
interesse pendente permanecem fixos. A observação não deve iniciar leituras.

Bloquear o perfil durante a terceira leitura deve cancelar a assinatura,
descartar a resposta tardia e recomeçar com cursor nulo. Após revalidar,
somente a visita ainda elegível participa da amostra. O último lote encerra
a paginação. Não há ativação do peso ou mudança de código produtivo.
Reverter teste e documentos em 10c1934e.

<a id="r434"></a>
### R4.34 — Estabilidade durante a retomada

A [suíte Angular](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts) reutiliza a montagem da R4.33.
Manter a cobertura de bloqueio e exercitar dois erros de transporte
simulados com a mesma lista de 30 perfis. Na falha direta, retomar pelo
cursor da segunda página. Se houve um lote vazio com avanço, usar o cursor
desse lote. Exigir um único encaminhamento ao tratamento centralizado
e nenhuma tentativa automática após a falha.

Ao tentar novamente e clicar em carregar mais antes da resposta, admitir
uma única leitura. A resposta sobreposta contém os dois visitados já
presentes. Comparar todas as emissões da lista e os índices das duas
ordens com a referência anterior ao erro. Depois, aceitar um perfil novo,
preservar 31 identidades únicas e uma promoção na primeira página.
O lote terminal impede novas chamadas. Cenários sintéticos com visitas
vigentes. Sem alteração de tráfego ou classificação em produção.
Restaurar teste e documentos em 925d23e0 para reverter.

Em 79c6040a, o teste exigia o índice anterior (24) após incluir o 31º
cartão. A nova referência situou o candidato no índice 25. Comparar
identidades com a referência recalculada sobre os mesmos 31 cartões.
Verificar a permutação integral, a entrada exclusiva do perfil esperado,
o avanço de duas posições e a reprodução da ordem ao restaurar as visitas.

<a id="r435"></a>
### R4.35 — Expiração antes da retomada

Na mesma suíte da R4.34, simular a falha direta e a falha após um lote
vazio. Avançar o relógio até exatamente 24 horas da visita antes de
repetir a consulta pelo último cursor. A resposta terminal repete cartões
para manter a população constante. Exigir a ordem original dos 30 perfis
na tela e na simulação de 2%. Reemitir os horários antigos um milissegundo
depois e conferir que não recuperam prioridade. Visitas novas devem
restabelecer as duas ordenações sem consulta adicional de paginação.

A validade é verificada na reavaliação da lista. O ensaio não pressupõe
um temporizador em tela ociosa. Apenas dados sintéticos, sem alteração
de pesos ou de código em produção. Para reverter, restaurar o teste e os
dois documentos na versão b7be7b60.

<a id="r436"></a>
### R4.36 — Visitas com vencimentos diferentes

Na suíte da R4.35, renovar apenas a visita ao 26º perfil após 23 horas
de falha simulada. Retomar a paginação no instante em que a visita ao
25º completa 24 horas. Exercitar a falha direta e a falha após lote vazio.

Nas duas ordens, exigir que apenas o 26º perfil entre na primeira página.
Conferir as 30 identidades e os lugares protegidos. Comparar com o cenário
que contém somente a visita vigente, pois a entrada de outro cartão pode
deslocar o perfil expirado. Ao vencer a última visita, reemitir o histórico
e exigir a ordem inicial sem novas consultas. A simulação de 2% permanece
restrita aos testes. Para reverter, restaurar o teste e os dois documentos
em e2a3b5a4.

<a id="r437"></a>
### R4.37 — Expiração em trânsito

Na suíte Angular da R4.36, solicitar a continuação um milissegundo antes
de completar 24 horas da visita. Confirmar que a consulta está ativa e o
25º perfil ainda aparece na primeira página da tela. Repetir com
avanço de cursor após lote vazio. Entregar a resposta no limite de 24 horas
sem reemitir o histórico. Repetir cartões mantém a população constante e
isola a expiração. Cada emissão após a resposta deve preservar a ordem
original dos 30 perfis, inclusive na simulação de 2%. O lote terminal
deve encerrar as leituras sem erros. O teste não cobre tela ociosa.
Sem mudança de produção. Para reverter, restaurar os dois documentos
e o teste em 99c4b96f.

Em 1909312a a simulação de 2% já não promovia o perfil a 1 ms do fim.
Separar validade de promoção. Verificar a idade observada no envio e
repetir os dois cenários com visita de um segundo, exigindo nesse caso
a promoção inicial também na simulação. Manter a verificação integral
das duas ordens após a resposta nos quatro casos.

A auditoria de produção das Functions também reprovou glob 14.0.6 via
rimraf do firebase-admin. Atualizar a versão fixada para 15.0.5 e gerar
o lock com npm. Auditoria local sem vulnerabilidades de produção.
Preservar os critérios de CI. Manter essa atualização de dependências
ao reverter somente os testes.

<a id="r438"></a>
### R4.38 — Renovação em trânsito

A R4.37 passou nos oito workflows de 063d3d0b, incluindo o
[Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52860747584).
O roteiro também incorpora o resultado já registrado na R4.14.

Na suíte Angular, renovar apenas a visita ao 25º cartão no vencimento
da visita anterior, enquanto a consulta permanece ativa. Entregar a
resposta um milissegundo depois. Em cada emissão, exigir o horário novo,
a ordem renovada na tela e a da simulação de 2%, sem leitura adicional.
Cobrir resposta direta e avanço após lote vazio. Para reverter, restaurar
a suíte e os documentos em 063d3d0b.

A aprovação encerra esta série de cenários temporais. Os testes sintéticos
não comprovam a oferta dos controles acessíveis no produto nem autorizam
ativar os 2%. Antes da R5, verificar os critérios de saída da R4 no fluxo
real e separar lacunas comprovadas de itens já cobertos.

<a id="r4-saida"></a>
### Auditoria de saída da R4 em 77d63aec

**Decisão.** Encerrar a série de tempo e paginação. Manter aberta a R4
e adiar a integração comercial da R5. Revisão estática do caminho Angular
e dos testes, sem consulta a dados pessoais ou validação em produção.
Passaram [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52873106457),
[Descoberta](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52873106498),
[Chat, 8/8](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52873106473)
e [Pending Read](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52873106454).

| Critério | Evidência e limite |
| --- | --- |
| Paginação e revisão | A [suíte da fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts) cobre sobreposição, cursores, retomada, expiração, renovação e descarte da página anterior ao mudar preferências. A estabilidade em um recorte não prova completude em toda mudança de versão. |
| Elegibilidade e revogação | O [enriquecimento](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts) reordena candidatos já admitidos. A fachada cobre bloqueio imediato e invalidação. A equivalência bilateral de ponta a ponta precisa de evidência própria. |
| Isolamento e retenção | Os [testes de sessão](../../../src/app/core/services/discovery/discovery-session-visit-history.service.spec.ts) cobrem troca de usuário e descarte de operações pendentes. A validade do bônus é de 24 h. A [persistência experimental](../../../src/app/core/services/discovery/private-visit-history-transport.service.ts) depende de dev-emu. Expirar o bônus não equivale a excluir o histórico. |
| Exposição e diversidade | [R4.3](#r43) mede repetição em simulação. A comparação de 2% permanece experimental. Esta revisão não confirmou concentração por autor, diversidade e exposição inicial no produto. |
| Controles e explicações | Explorar ignora visitas. Não ficou demonstrado o percurso acessível de ocultar, reduzir repetição, redefinir e desativar a personalização, nem a explicação sem revelar histórico. |

**Lacuna confirmada e próxima intervenção.** A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
monta recentVisitTimestamps para a sessão correspondente fora de Explorar
sem consultar uma preferência específica nesse ponto. No modo all com
visibilidade aplicada, discoveryRecentVisitRankBoost já favorece candidatos
comuns em até três posições entre os elegíveis. Desativar a simulação de
2% não neutraliza essa regra. O [serviço de sessão](../../../src/app/core/services/discovery/discovery-session-visit-history.service.ts)
não expõe redefinição manual. O diagnóstico se limita a esse caminho.

**Aceite da correção.** Usar um controle acessível nas configurações.
Sem autorização, exigir a mesma ordem de referência sem visitas. Desativar
deve recompor a lista imediatamente e impedir que respostas atrasadas
restaurem influência. Redefinir deve zerar os sinais de recomendação da
conta sem apagar silenciosamente Visitados. Preservar bloqueios, preferências
declaradas e isolamento. Não criar perguntas por visita ou histórico paralelo.
Vincular as demais evidências pendentes antes do aceite, reaproveitando
testes existentes. Reabrir paginação apenas diante de falha demonstrada.

Reversão documental pela restauração destes dois arquivos em 77d63aec.
