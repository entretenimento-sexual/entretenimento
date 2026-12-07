# Fase de preparação para produção — roteiro preservado

Estado em 24/11/2026: fase adiada até conclusão da auditoria abrangente do módulo Chat e tratamento dos bloqueantes identificados. Não autoriza implantação.

Baseline operacional: `75b90c0e9a03f879f26ce24e585e1b52d1bfb9b9`; 22 testes operacionais aprovados, auditoria estrita de órfãos aprovada, reinicialização Windows com checkpoint e sessão pronta confirmadas pelo operador. QA de mídia documentado em `docs/qa/media-reactivity-manual-validation-20261124.md`.

| Ordem | Frente | Prioridade |
| --- | --- | --- |
| 1 | Implantação da marca institucional | P0 |
| 2 | Identidade visual e canais de contato | P0 |
| 3 | Segurança, privacidade e proteção de menores | P0 |
| 4 | Autenticação e ciclo de vida das contas | P0 |
| 5 | Moderação e controle de exposição das mídias | P0 |
| 6 | Performance, reatividade e custos Firebase | P1 |
| 7 | Tratamento centralizado de erros | P1 |
| 8 | Acessibilidade e responsividade | P1 |
| 9 | Dependências e código residual | P1 |
| 10 | Validação final para implantação | P0 |

## Diretrizes

Exclusivamente `main`, sem novas branches ou PRs, sincronização por fetch explícito e merge --ff-only; preservar nomenclaturas, Observables, acessibilidade, reatividade e tratamento centralizado de erros. Não enfraquecer regras de segurança. Exigir evidência de testes e validação operacional antes de liberar produção. Retomar este roteiro após o Chat; não considerar QA local uma certificação de produção.

## Requisito transversal P0 para preparação de produção (05/12/2026)

Natureza adulta e sexual nativa do serviço, compatibilidade contratual de
todos os fornecedores (incluindo bancos de dados e pagamentos) e privacidade
da equipe, gestores e administradores são requisitos de projeto e de GO/NO-GO,
não ajustes estéticos. O contrato operacional de seleção, evidências e
privacidade está no [checklist de pré-deploy](operations/production-release-deferred-audit-checklist.md#requisito-p0-de-admissibilidade-do-negócio-adulto-e-privacidade-institucional).
A PREP-02 deve preservar maioridade, consentimento, privacidade e moderação
sem descaracterizar a finalidade adulta. Não aprovar fornecedor, migrar
infraestrutura ou assumir compromisso comercial nesta fase.

## Política de maioridade com mínima fricção

**Diretriz expressa do proprietário, inclusive para a beta.** Nunca impor
revisão manual universal. A comprovação interativa confiável de maioridade
deve concentrar-se na admissão inicial, com fluxo automatizado, discreto e
minimização de dados. Uma pessoa adulta não regride biologicamente à
menoridade. Distinguir o fato etário comprovado da validade, autenticidade,
vínculo e revogabilidade da credencial de acesso.

- Não solicitar documento, selfie, declaração, confirmação de idade ou
  contato com provedor externo repetidamente em logins, navegação ou ações
  sociais sem justificativa material. Não criar verificações por módulo.
  Preservar Account Access/lifecycle, autoridade canônica e estado reativo.
- Validar de forma transparente e confiável a autorização nos acessos
  protegidos, sem presumir que um marcador persistente ou autodeclaração
  atende sozinho ao requisito jurídico. Credenciais reutilizáveis vinculadas
  à conta/sessão, quando admissíveis, são preferíveis; revalidar quando
  houver perda de validade, comprometimento, revogação, indício fundamentado
  ou outra exigência aplicável. Não confundir essa validação com nova coleta
  de evidência pessoal.
- Denúncia isolada sem fundamento não provoca bloqueio automático.
  Para automação baseada em denúncias, exigir múltiplas manifestações
  independentes e qualificadas, com deduplicação e proteção contra abuso
  coordenado; não fixar limiar arbitrário nem considerar volume suficiente
  por si só. Evidência confiável de menoridade, fraude ou risco fundamentado
  deve produzir a restrição necessária mesmo sem pluralidade de denúncias.
  Denúncias, indícios e confirmação são estados distintos.
- Revisão humana excepcional, por autoridade competente e evidência
  confiável, com comunicação discreta, contestação acessível e recuperação
  célere. Não bloquear restauração legítima por atualização ordinária do
  perfil; provar a titularidade da restrição e preservar bloqueios
  independentes. Aperfeiçoar a solução conservadora da PREP-02.1-B antes
  da homologação, sem relaxar a segurança.
- Beta interna em emulador com fixtures sintéticas: preservar rapidez do
  desenvolvimento, sem compra de provedor ou ativação de serviços reais.
  Beta com usuários reais: manter as proteções legais e contratuais exigidas
  para conteúdo adulto, sem exceção por ser beta ou ter acesso por convite.
  Não liberar conteúdo proibido a menores com mera autodeclaração.
- Aceite pré-deploy: comprovar admissão confiável, autorização a cada acesso
  protegido, ausência de verificações interativas redundantes, ausência de
  bloqueio por denúncia isolada infundada ou duplicada, intervenção perante
  risco fundamentado, contestação e restauração preservando outras
  restrições. Medir fricção de cadastro, consultas redundantes e custos,
  sem enfraquecer os critérios de segurança.

Base jurídica a revisar no pré-deploy: Lei 15.211/2025, art. 9º, § 1º
(verificação confiável a cada acesso; autodeclaração insuficiente), e
Decreto 12.880/2026, inclusive orientações vigentes da ANPD.
https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm
https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d12880.htm
A aceitação de uma implementação específica de credenciais reutilizáveis
deverá ser comprovada, não presumida. Não autoriza deploy nem seleção de
fornecedor, mudança de modo de admissão ou flexibilização de controles.

## Requisito transversal do Chat (24/11/2026)

Reatividade de ponta a ponta é critério obrigatório de aceite: lista e thread, prévias, mensagens, exclusões, reações, recibos, badges individuais e globais, contadores de não lidas, notificações internas e push (sujeitas a entrega do sistema), mudanças de perfil, bloqueio/desbloqueio, amizade, revogação e restauração de acesso, logout e troca de sessão. Nenhum refresh manual para convergência da UI. Usar autoridade canônica, não contadores paralelos; garantir limpeza de dados antigos, cancelamento de listeners e teste em duas sessões. Validar a recuperação após bloqueios prolongados e o comportamento quando a aplicação está em primeiro/segundo plano. O requisito não implica que notificações push possam ser recolhidas após entrega pelo sistema operacional.

### CHAT-A5.1 — autoridade de não lidas (transição)

Recibos persistidos são a fonte canônica; o estado compartilhado em ChatNotificationService agrega somente snapshots autorizados. Badges do menu e da inbox usam o mesmo mapa por conversa; a abertura da thread não altera o contador. O caminho intermediário mantém uma consulta de mensagens não lidas por conversa autorizada, reaproveitada enquanto o par não muda. O custo e a escalabilidade desse modelo precisam ser medidos antes da produção. Não habilitar a projeção experimental nem declarar cobertura integral de bloqueio prolongado antes dos testes; a consulta ampla de chats ainda exige validação das Rules. A inbox continua limitada a sua janela atual de 50 conversas; o badge do menu representa a coleção consultada pelo serviço, e o subtotal da inbox representa os itens exibidos.

### CHAT-A5.2 — Central de Atividades

O atalho Mensagens consome a mesma contagem de recibos que o menu lateral e a inbox; não infere pendências a partir de notificações de chat. A Central conserva a autoridade de AppNotificationService (documentos de notificação), sem aplicar Math.max com a janela recente. A mudança de UID limpa imediatamente a lista e a contagem e cancela o Observable de agregação anterior antes da janela de coalescência. A contagem global de notificações ainda depende dos eventos da janela recente e das mutações locais: alterações remotas fora dessa janela exigem futura projeção agregada validada. Não somar mensagens com notificações nem marcar notificações como lidas por efeito colateral de recibos sem contrato explícito.

### CHAT-A5.3 — restauração e revogação

A projeção de abertura do chat exige snapshot confirmado pelo servidor; cache não autoriza nem aciona reconciliação. Lista e thread rejeitam snapshots exclusivamente em cache; paginação histórica usa leitura de servidor. Após a sequência finita de retries, o listener aguarda evento de reconexão ou retorno à aba visível, cancelado com a sessão. Isso não garante recuperação após bloqueio prolongado enquanto a aba fica continuamente visível: exige projeção de autorização de leitura independente da amizade e descoberta de conversas por usuário, sem flexibilizar Rules. A projeção direct_chat_access vigente inclui amizade e não pode governar a contagem do histórico após desfazer amizade. Notificações gerais e eventos push ainda exigem auditoria de revogação específica.

### CHAT-A5.4 — notificações internas

O total global usa uma única consulta compartilhada de todas as notificações não lidas do UID atual, sem depender da janela recente de 20 itens nem de refresh por mutação local. Cache não confirma leitura. O custo inicial cresce com o número de não lidas; medir antes de produção e substituir por projeção agregada validada se necessário. Marcar todas usa transações e corte fixo de criação/atualização; atividade nova não é consumida silenciosamente, e lote com item ignorado não declara conclusão total. Revogação por ator bloqueado exige política backend por tipo de notificação, preservando avisos legais e operacionais; não resolvida nesta etapa.

### CHAT-A5.5 — contexto de autorização da thread

A autorização observável contém UID, epoch, chatId e peer. A thread compara o identificador e UID antes de abrir ou executar comandos; não combina autorização booleana de um chat com seleção de outro. Removidos resíduos sintáticos das facades e restaurado loaded na leitura bem-sucedida. A sincronização integral entre sessões ainda requer execução dos testes, validação das Rules, recuperação prolongada e revisão das operações assíncronas de notificações.

### CHAT-A5.6 — Web Push

Worker exige vínculo ativo e identidade opaca estável do evento; alertas legados sem identidade são descartados. Conteúdo externo é neutralizado novamente no worker; tag estável substitui duplicatas ainda visíveis sem renotify. Clique exige vínculo atual e abre somente a Central autenticada, sem redirecionar aba arbitrária para deep link privado. Deploy coordenado backend/worker necessário: durante transição, alertas Web antigos podem ser descartados, mas documentos canônicos continuam na Central. Não garante deduplicação após dispensar alerta, nem revogação de push já entregue pelo SO. Supressão de qualquer aba visível e revalidação de lifecycle/bloqueio de chat no backend ainda precisam de revisão; não alterar registro de tokens nesta etapa. Teste isolado: npm run webpush:worker:test.

### CHAT-A5.7 — eficiência de leitura

Corrigido fragmento duplicado/incompleto em ChatRepository, preservando rethrow e leitura histórica de servidor. DirectChatService compartilha uma única instância de Observable da lista, com gate/UID distintos e refCount. O mapa de não lidas evita reemissões idênticas e não é reconstruído por simples mudança de preview. Não restringir query a senderId sem migração dos aliases legados. O modelo provisório ainda utiliza 1 listener de descoberta + N listeners de recibos (N conversas), além da lista paginada e thread ativa; total geral de notificações também lê todos os documentos não lidos. Esses limites são bloqueadores de escala a validar em A5.8, não uma solução final. Sem estimativa monetária sem medições reais. Compilação e homologação pendentes.

### CHAT-A5.8.8 — governança de ativação

Contrato puro de decisão com bloqueio estrutural da projeção experimental e retorno a RECEIPTS em qualquer condição inválida. Shadow não alimenta a UI. Não há switch operacional ativo. Exigir homologação, cobertura completa, reconciliação incremental, autorização global reativa e rollback real antes de conectar o contrato ao runtime. Ver docs/architecture/direct-unread-backfill-readiness.md.

### CHAT-A5.8.9 — revisão de homologação

Lista compartilhada transporta ownerUid antes de replay; facade rejeita snapshot de outra sessão e limpa a lista na transição. Mantida API getMyDirectChats$. Identificador documental prevalece na paginação de mensagens. Testes de auditoria não transacional atualizados para INCONCLUSIVE; teste de replay entre UIDs adicionado. Não substitui listeners por projeção. Compilação, testes unitários, Rules e integração emulador ainda precisam ser executados no checkout. Não declarar homologação concluída.

### CHAT-A5.9 — CI recovery

Quality Gate run 45454233878 on 42295701: 8/13 checks successful; Functions lint/build-tests, Angular tests/build and chat reconciliation failed. Corrected reported TypeScript index signature access and optional chat ID, 36 reported lint issues, outdated worker navigation tests and missing simulated App Check in delete-message integration fixture. No security checks disabled. Re-run CI before further feature work; no projection activation or production deployment.

### CHAT-A6.1 — exclusão lógica e minimização de conteúdo

Base Quality Gate 08d762ca aprovado. Exclusão valida a estrutura canônica de conversa direta antes da existência da mensagem e rejeita aliases conflitantes de autoria. Tombstone remove referência de vídeo e reações por FieldValue.delete e normaliza messageType, incluindo preview identificado pelo ID exato; retry autorizado saneia tombstone legado sem alterar deletedAt/deletedBy. Mantido direito de apagar mensagem própria após bloqueio; status explícito inativo segue política estrutural de envio. Previews sem messageId não são inferidos por texto. Não há varredura retroativa ou revogação de mídia original; pendentes A6.3/A6.6. Testes adicionados, aguardando CI.

### CHAT-A6.2 — rascunhos privados

Quality Gate de87da49 aprovado. Rascunhos de chat ficam exclusivamente no composer em memória; troca de contexto, revogação de envio e destruição descartam texto, sem restauração. Diretiva mantém nomenclatura e elimina somente chaves sessionStorage chat-draft: legadas quando montada/alterada/destruída. Usa permissão de compose existente; não introduz listener de autenticação. Perda de acesso limpa também pendingSend em memória. Intenções de envio com digest permanecem separadas, sujeitas a revisão posterior. Reload/navegação perde rascunho deliberadamente. Limpeza de abas que não montam chat não comprovada. CI e QA pendentes.

### CHAT-R1.1 — contrato de recuperação estrutural

Base 726ac680: Quality Gate aprovado; QA manual revelou false for list. ChatRepository.watchChats$/getChatsPageOnce$ e ChatNotificationService.observeUnreadForUser$ consultam chats por array-contains, incompatível com canUseDirectChat (dupla + bloqueio bilateral); Rules não filtram resultados. Regressão de Rules reproduz consulta ampla negada mesmo quando get individual é autorizado, e prova isolamento entre duas conversas após bloqueio/desbloqueio. Nenhuma regra de produção flexibilizada.

Próxima etapa: projetar descoberta owner-scoped com referências mínimas, sem conteúdo de mensagens/previews e sem usar amizade como requisito de histórico. Resolver exposição de identificadores em registros obsoletos, inicialização de históricos legados, criação/remoção de referências e ciclo de vida antes de ativar. Conteúdo continuará protegido por leitura documental individual e regras bilaterais; compartilhar uma única fonte de descoberta entre lista e unread sem impor limite de 50 ao total. Distinguir loading/erro/vazio e validar recuperação reativa de listeners. Nenhum cutover neste commit. CHAT-A6.3 suspensa até recuperação funcional.

### CHAT-R1.2 — referências internas de descoberta

Base e92eb679: Quality Gate e E2E cadastro/foto/vídeo aprovados. ensureDirectChat materializa duas referências mínimas (version, chatId) em direct_chat_discovery/{ownerUid}/chats/{chatId}, na mesma transação de resolução, em todos os seis caminhos de sucesso. Não copia conteúdo, peerUid, preview, amizade ou unread. Reutiliza identidade canônica do par; nenhuma nova autoridade de acesso. Rules negam todo acesso cliente às referências. Testes cobrem concorrência, forma mínima e negação de get/list/write. Referências são candidatos internos, nunca autorização. Ainda não há consumidor, backfill, limpeza de lifecycle ou mecanismo reativo de revogação; não liberar leitura cliente nem substituir consultas até esses contratos serem implementados. A escrita em ensure depende da política existente de abertura, não representa política de histórico. Duas escritas adicionais por ensure bem-sucedido, inclusive retry; otimização pendente. CHAT-R1.3 deve tratar migração e lifecycle (inclusive remoção de referências na purga), antes do cutover.

### CHAT-R1.3 — reconciliação segura de históricos e limpeza no lifecycle

Preparação de compatibilidade dos históricos antigos sem cutover do frontend. O reconciliador administrativo `reconcileHistoricalDirectChatDiscovery` inspeciona a coleção de chats de UM participante com paginação e teto rígido; confirma que há exatamente um histórico direto elegível para o par, mesmo se o documento não tiver `participantsKey`. Não consulta amizade nem mensagens. Em pares ambíguos, registry inválido, conta excluída, limite excedido ou referências corrompidas, bloqueia a materialização para revisão manual. Um único histórico validado fixa o registro canônico v2 e as duas referências mínimas em uma transação, evitando que `ensureDirectChat` crie outra conversa ao reabrir. Execução repetida é idempotente. Sem cópia, exclusão ou reescrita de mensagens.

A entrada CLI de reconciliação e `--apply` é restrita ao Firestore Emulator local, projeto `demo-entretenimento`, sem credenciais externas. Nenhum job de migração de dados reais é executado por este commit; uma futura migração operacional exige inventário, métricas, aprovação e revisão de ambiguidades. A estrutura continua invisível ao cliente pelas Firestore Rules e não substitui consultas `array-contains`, nem concede permissão de leitura ou envio.

Na purga definitiva, a anonimização do chat remove as referências dos participantes na mesma transação da pseudonimização; uma etapa paginada adicional esvazia referências residuais pertencentes à conta excluída. Falha de paginação/limpeza mantém o domínio `shared_messages` parcial/fracassado e impede a finalização normal. A política de envio (amizade aceita, lifecycle e bloqueio bilateral) e a leitura documental continuam intactas. Referências legadas deixadas por exclusões anteriores a esta intervenção precisam de auditoria antes de qualquer abertura das Rules.

CHAT-R1.3 — correção arquitetural: os dois arquivos administrativos de descoberta integram o registro explícito de artefatos operacionais da auditoria de órfãos, sem exceção por diretório ou exportação de Cloud Functions. O teste de integração executa o CLI real em dry-run e apply no emulador isolado, verifica rejeição de host remoto, projeto divergente e credenciais externas, preservação do histórico e ausência de identificadores no resumo. A validação de argumentos antecede o carregamento do Admin SDK.

CHAT-R1.4 — fonte reativa compartilhada: ChatRepository.discoveryScope$ centraliza o transporte legado por UID e gate canRunChatRealtime$, com estados loading/ready/revoked/error e compartilhamento refCount. Listagem e notificações consomem a mesma fonte, sem cache legado. A consulta ampla continua incompatível com Rules; R1.5 substitui o transporte, sem liberar direct_chat_discovery. Nenhum ponto de entrada visual foi removido; restauração e auditoria transversal continuam previstas na R1.7/R1.9.

CHAT-R1.5 — descoberta por callable autenticado, App Check e quota; scan transitório server-side de até 500 históricos incluindo não migrados, sem amizade obrigatória para leitura; apenas IDs autorizados são retornados. Rules permanecem fechadas para referências internas e consultas amplas de chats. Frontend atualiza descoberta a cada 60s enquanto ativo e observa documentos individualmente sob Rules. R1.6 deverá integrar invalidação imediata de descoberta, granularidade de listeners e restauração por eventos; limite de 500 falha fechado e demanda paginação escalável posterior. Nenhuma alteração de navegação ou dados históricos.

CHAT-R1.6: opaque owner-only revision at direct_chat_discovery/{uid}; candidate subcollection remains denied. Creation/backfill and block transitions increment transactionally; account eligibility transitions fan out via retryable trigger over legacy chats. Client switchMap clears the previous generation and revalidates via the existing callable, without periodic polling. Permanent deletion removes the owner's revision. Lifecycle fan-out is asynchronous; all listeners currently restart on revision changes, and temporal hold expiry without a write still needs explicit event integration. No navigation changes.

## PREP-02.1-A — Autoridade etária: conflito de evidências do provider (05/12/2026)

A admissão 18+ permanece canônica em age_eligibility_records; a autorização de produto em contas já admitidas permanece no Account Access/lifecycle, e segurança do conteúdo não é inferida da idade do autor. A arquitetura existente admite autodeclaração no modo SELF_DECLARATION; VERIFIED_REQUIRED exige prova confiável. Para a release adulta, reavaliar o modo efetivo de admissão e o fluxo de verificação confiável conforme obrigações aplicáveis, produto e provedor aprovado. Não ativar configuração de produção neste bloco.

Lacuna demonstrada por inspeção: a decisão contraditória de provider produzia REVIEW_REQUIRED sem atualizar a restrição de lifecycle; a conta ativa podia continuar com a autorização anterior. A correção materializa ocultação e bloqueio de interações na mesma transação da decisão, reutilizando a política de lifecycle sem redefinir suspensão, lock, login ou exclusão preexistentes. Resultado automático não substitui um caso REVIEW_REQUIRED pendente; assertion adulta futura ou expirada no instante transacional não modifica autoridade. Estados de processamento terminais preservam idempotência. Não descartar indício negativo apenas por expiração da prova. Não criar autoridade concorrente nas mídias nem flexibilizar Rules.

Testes: política de provider (revisão pendente e validade temporal), lifecycle (bloqueio de autorização e exposição, preservação de bloqueios independentes), Rules (transição materializada para owner/viewer de perfil, foto e vídeo). Os testes de Rules modelam o estado resultante, não executam o trigger real. Homologação CI pendente. Próximos itens da PREP-02.1: prova de ponta a ponta no emulador do trigger e resolução administrativa recuperável de conflitos novos de provider, atribuição/ordenação e autenticidade das assertions, preservação das restrições independentes em decisões definitivas de menoridade, admissão forte e reconciliação de contas já existentes. Nenhuma escolha de fornecedor ou mudança no Firebase real; não declarar certificação de produção ou revogação de URLs já entregues.

## PREP-02.1-B — Revisão administrativa recuperável de conflito de provider

Novos conflitos passam a abrir relatório privado do tipo age_verification_request na mesma transação da autoridade e da restrição de lifecycle. O caseId canônico referencia a fila administrativa existente; resultados posteriores não substituem o caso, e uma nova solicitação inicial do titular não troca o ponteiro do conflito. O callable reviewInitialAgeVerification mantém autorização staff e referência confiável pseudonimizada, verifica o caso atual e registra a resolução. Rules bloqueiam encerramento direto de casos etários de sistema pelo cliente administrativo; assumir análise continua permitido.

Restauração conservadora: apenas restrição originada em conta completa, ativa e previamente livre de bloqueios, com timestamp de restrição correspondente e updateTime do documento do usuário igual ao timestamp de criação do relatório (prova de ausência de escrita posterior), além de elegibilidade pública resultante e ausência de outras restrições. Se qualquer escrita posterior impedir a prova, decidir a evidência etária sem liberar automaticamente interações: revisar lifecycle separadamente com autorização específica; não inferir propriedade por flags idênticos. O caso fica resolvido com providerConflictAccessRestored=false. Decisão negativa de conflito sem propriedade demonstrada preserva status, lock e login independentes, mantém ocultação/bloqueio. Não alterada a política de decisões negativas nos outros fluxos nesta intervenção. Não recriar perfil/nickname nem remover bloqueios por conveniência. A recuperação automática pode ser conservadora inclusive após atualização legítima do usuário.

Testes de política cobrem propriedade e escrita posterior; Rules cobrem negação de encerramento direto; o E2E existente de revalidação de perfil passa a exercitar trigger real, fila, preservação de ponteiro, rejeição de usuário comum, decisão staff e lock independente em ambiente demo. Execução: npm run test:compliance:age:e2e. Testes ainda não executados nesta revisão. Pendências: provar também o caminho positivo de restauração no emulador, tratar casos legados sem relatório e conflitos/indícios em revisão inicial já existente, ordenar/autenticar evidências do provedor e homologar modo de admissão forte antes do deploy. Sem migração ou ativação real.

## PREP-02.1-C — Recuperação da certificação local, sem fricção adicional

Quality Gate 47592648500, Media E2E 47592648549 e Registration Nickname Callables E2E 47592648565 do commit 1dfd56c2 aprovados. O teste dedicado de maioridade informado pelo operador falhou antes de executar a lógica: Storage Emulator ausente no --only; a proteção de runtime impediu a carga das Functions (404 decorrente). O log também sinalizou ADC. Corrigir o executor para iniciar auth,firestore,storage,functions no projeto demo, aplicar o preflight canônico de credenciais antes do spawn e isolar configuração do CLI por subprocesso (inclusive APPDATA no Windows), sem remover credenciais reais, mudar PATH global ou importar/exportar dados de desenvolvimento. Em Linux/macOS o preflight continua recusando ADC local detectado. Não alterar o guard, os modos de admissão ou a política de acesso.

O E2E passa a exigir tanto a restauração positiva de restrição do próprio conflito quanto a preservação de bloqueio administrativo independente posterior. Teste de contrato verifica dependências e preflight do executor. A execução integrada permanece pendente: npm run test:compliance:age:e2e. A guarda conservadora baseada em updateTime permanece até auditar as autoridades concorrentes de lifecycle; removê-la apenas comparando flags poderia restaurar indevidamente uma conta bloqueada. Não confundir prova de ausência de alteração com prova de propriedade de restrição. A próxima correção deve isolar a propriedade das restrições e evitar que atualizações ordinárias impeçam a recuperação, mantendo decisões de segurança independentes. Nenhuma nova etapa ou solicitação etária para cadastro ou navegação nesta intervenção.

### PREP-02.1-C.1 — Isolamento da entrega de eventos e certificação dedicada

Quality Gate 47597618848 e Media E2E 47597618876 aprovados no commit a3c8f721; nenhum executava o E2E dedicado de idade. Log Windows informado: as Functions e Storage inicializaram, os cenários legados avançaram até a criação da assertion sintética, e a espera de 20 s terminou sem processingStatus e sem registro de início do trigger processAgeVerificationProviderAssertion. Havia vários triggers concorrentes e recargas de definições. Contenção/atraso de entrega é hipótese, não causa comprovada.

O cenário provider passa a executar primeiro em uma sessão nova e separada de emuladores, com a mesma assertion real, todas as asserções positivas/negativas e prazo de 20 s preservados. A sessão seguinte executa os testes legados de perfil e mídia somente se a primeira passar; não usar import/export, não ignorar falhas. Resultado terminal divergente no primeiro evento falha imediatamente. Acrescentado job obrigatório ao workflow Media E2E para executar e registrar a suite dedicada em Linux com Java 21/Node 22, sem alterar Quality Gate ou remover cenários. A certificação integrada e a causa do timeout permanecem pendentes dos resultados. Nenhuma alteração no código executável de produto, verificação etária, cadastro, Rules ou ambiente real. A propriedade de restrições e restauração após alterações comuns do perfil permanecem para a PREP-02.1-D.

### PREP-02.1-C.2 — Diagnóstico de recuperação e prontidão da fixture

No commit 0cd0438d, preflight local 14/14, Rules e build aprovados; Windows repetiu o timeout de 20 s antes de iniciar o trigger. Quality Gate 47600800575 e Video Reconciliation 47600800573 aprovados; Media E2E 47600800584 aprovou foto/vídeo, mas o job dedicado 145928326331 falhou no caminho positivo: primeiro trigger iniciou cerca de 11,75 s após criação, segundo evento preservou o caso, decisão staff confirmou maioridade, porém providerConflictAccessRestored=false. Isso demonstra uma falha da recuperação no cenário exercitado, não identifica isoladamente qual condição falhou.

O teste anterior criava uma conta sintética imediatamente antes da assertion, enquanto onUserCreate pode preencher profileId e syncAccountLifecycleSubscriptionProjection pode atualizar a projeção financeira. A fixture agora confirma prontidão real desses campos, confirma o e-mail do reporter no Auth e usa nickname normalizado dentro do limite, sem forçar campos das projeções. Janela exclusiva de entrega/prontidão de evento de 60 s (cold starts e fila local observados), mantendo 20 s nos cenários de domínio existentes. Medir latência do primeiro evento; não mascarar resultados terminais divergentes, nem relaxar a asserção positiva ou negativa.

O callable registra somente os booleanos de diagnóstico no caso privado e no log administrativo para distinguir propriedade, versão do documento, timestamp, lifecycle e elegibilidade pública. Não altera a decisão de autorização, não cria revisão adicional, não consulta provedor, não registra dados civis e não flexibiliza a guarda updateTime. Mesmo após a fixture estar pronta, alterações ordinárias futuras podem impedir a recuperação; a substituição dessa guarda exige prova de propriedade restrita às mutações de segurança, sem remover bloqueios independentes. Certificação e diagnóstico pendentes do CI dedicado; não exigir novas execuções Windows repetidas enquanto houver falha funcional reproduzível no CI.

## PREP-02.1-D — Recuperação baseada na propriedade do lifecycle

Evidência: Media E2E 47601890481/job 145931747858 do commit 0cad33a2, fixture pronta, primeiro evento processado em 14529 ms, decisão staff executada. Diagnóstico: publicProjectionEligible=true, ownsInitialRestriction=true, lifecycleRestorable=true, restrictionTimestampMatches=true, unchangedSinceRestriction=false, ownsRestriction=false. Confirmado bloqueio excessivamente conservador pela comparação do documento inteiro. Quality Gate 47601890532 cancelado; Registration E2E 47601890509 aprovado. Não declarar homologação anterior.

A política de Account Lifecycle passa a gerar prova histórica versionada (SHA-256 v1) exclusivamente dos campos existentes de segurança no estado resultante da restrição: status, visibilidade, interação, lock, login, suspensão, revalidação, hold de moderação, exclusão e marcadores de mutações administrativas. O caso existente em moderation_reports registra somente o digest, não os dados originais. A revisão transacional compara com o estado canônico atual; exige ainda ponteiro do caso, propriedade inicial, timestamp correspondente, elegibilidade de exposição e ausência de restrições independentes. Campos comuns, cobrança e sincronização não invalidam a prova. Valores não suportados ou prova inválida falham fechados; casos antigos sem campo de prova conservam a comparação integral anterior. Não cria coleção, autoridade ou fila adicional, nem leitura extra no fluxo. Os marcadores statusUpdatedAt/statusUpdatedBy e moderatedAt/moderatedBy são preservados; não tratar o digest como autorização ou como prova absoluta de todas as mutações históricas. A cobertura dos produtores de lifecycle deve continuar a ser revisada nas frentes de autenticação e moderação, especialmente caminhos que gravem flags idênticas sem registrar mudança de autoridade.

Rules protegem o marcador preexistente ageReverificationSuspensionCaseId de criação/alteração/remoção pelo titular. Testes unitários cobrem alterações comuns, mudança de autoridade mesmo com flags iguais, timestamps, formato inválido; Rules cobrem propriedade e edição ordinária; E2E exige recuperação após edição comum e projeção financeira, e preservação de lock independente. Nenhuma nova etapa de cadastro, revisão universal ou consulta externa. Certificação pendente; não migrar casos legados nem alterar Firebase real. Próximo passo após validação: fechar frente de maioridade com auditoria de denúncias e ausência de consultas redundantes, sem expandir arquitetura.

## PREP-02.1-E.1 — Canal único para denúncias de perfil por possível menoridade

Base f50cbd88: Media E2E 47602536139 aprovado, incluindo job dedicado 145933788616 (primeiro evento 13431 ms; conflito, revisão pendente, restauração e lock independente aprovados). Registration E2E 47602536129 aprovado. Quality Gate 47602536142 falhou em functions_lint por duas linhas max-len no handler de revisão inicial; ajuste exclusivamente de formatação. Chat Integrated Browser e Pending Read Browser falharam no WebKit por exceções de navegador não tratadas (25 e 6, respectivamente); não mascarar, nem declarar homologação global.

Rules passam a exigir o canal backend existente para criação e decisão final de denúncias profile/minor_safety; triagem reviewing continua disponível, sem alteração de ação de moderação. O frontend já encaminha essas operações às Callables especializadas. Preservar criação direta de denúncias comuns de perfil e demais categorias legadas. Regressões de Rules cobrem as duas fronteiras e o fluxo comum; aguardar CI para certificação. Não altera limiares, cria coleções, filas, consultas, passos do cadastro ou novas autoridades. Nenhuma migração ou deploy. Próxima prioridade após certificação: independência dos sinais críticos abertos e controle de abuso; auditoria de consultas etárias permanece pendente.

## PREP-02.1-E.2 — Independência de denúncias críticas abertas

Base 7b0f3aa8: Quality Gate 47642540912, Media E2E 47642540867 e Registration E2E 47642540904 aprovados; certificações de navegador reprovadas, sem homologação global.

Hold crítico exige evidência das denúncias canônicas abertas/em triagem da janela, qualificadas pelo backend, do mesmo alvo e deduplicadas por UID. Consulta indexada (até 64 documentos) apenas em novo sinal crítico candidato ao limiar; o contador bruto é prefilter. Relatório atual entra após leitura transacional. Decisão, marca e restrição na mesma transação. Casos encerrados, antigos sem marcador, autodenúncias e denúncias ordinárias não qualificam. Sem prova suficiente, não se aplica hold crítico automático. Limiar, janela, duração, rate limit, autoridade administrativa e suspensão por violação confirmada inalterados. UID distinto não comprova pessoas reais distintas. Abertura atrasada de caso encerrado não incrementa contadores; revisão sem evento de abertura não decrementa contadores alheios. Perfil não dispara hold por quarentena histórica não relacionada; política transversal de quarentena fora deste escopo preservada.

Sem novas coleções, filas, consultas etárias ou etapas de cadastro. Um índice composto na coleção existente e leitura de relatório na abertura; consulta de evidência limitada ao caso candidato. Publicar o índice antes de deploy das Functions. Sem deploy nem migração. Testes unitários e E2E com denúncia rejeitada, contadores desatualizados e três denúncias simultaneamente abertas; certificação pendente.

## PREP-02.1-E.3 — Consulta etária compartilhada e fronteira de navegação

Base b7778ec8: Quality Gate 47646005417, Media E2E 47646005420 (inclusive job dedicado de conflito/recuperação), Video Reconciliation 47646005463 e Explore Social 47646005457 aprovados. Pending Read Browser 47646005431 reprovado, Chat Integrated Browser 47646005534 ainda em execução na consulta. Não declarar certificação global.

RegisterFlowFacade já dispensa reconciliação para cadastro concluído/restrito; Account Lifecycle e Termos vigentes autorizam a navegação cotidiana. AgeEligibilityService passa a compartilhar a Callable real entre reconciliação automática e retry manual enquanto estiver pendente, inclusive após cancelamento da assinatura de rota (Promise não cancelável). Invalidação por mudança de UID preservada; resposta canônica bem-sucedida de declaração aproveitada na sessão. Retry explícito após conclusão/falha continua disponível; não substituir decisão backend por autodeclaração local. Guard histórico mantém nome e retorna /conta/status para conta concluída restrita em vez de reiniciar admissão; projeção de UID divergente não libera acesso. Nenhum novo gate por feature ou dependência.

Testes de serviço e guard cobrem reaproveitamento, cancelamento e restrição posterior. Teste arquitetural percorre fontes runtime de Media, Chat, Comunidades, Discovery, Amizades e perfis (diretórios explicitamente enumerados) contra chamadas diretas de reconciliação/leitura etária; execução CI necessária para inventário completo desses diretórios. A busca remota por símbolos não retornou resultados, portanto não declarar auditoria exaustiva de todo o repositório. Não altera requisitos de admissão no backend, revisão de evidências, lifecycle, Firebase real ou deploy. A homologação funcional da frente depende desta certificação; falhas de navegador permanecem pendências distintas.

## PREP-02.1-F — Recuperação do Quality Gate antes do encerramento

Base a5c25dbd: Quality Gate 47648101615 reprovado no agregado angular_tests e angular_build. Ambos os comandos foram interrompidos pelo check age:authority-boundary, que exige a comparação explícita === 'active' no guard adulto; a inversão da condição em E.3 preservava a lógica, mas violava esse contrato estático. Steps continue-on-error não significam aprovação das suítes. Registration Visual 47648101557, Preferences Visual 47648101549 e Discovery Visual 47648101526 aprovados. Não declarar aprovação dos novos testes Angular antes da execução real.

Reestruturar somente o ramo profileCompleted: lifecycle active exige Termos vigentes e segue sem consulta etária; lifecycle não ativo encaminha à gestão da conta; onboarding continua reconciliando após Termos. Preservar integralmente o check arquitetural. Mock do Router passa a usar parser real e teste de UID divergente exige redirect de retry para login, evitando falso positivo por exceção do mock. Nenhuma alteração de backend, regras de admissão, limiar, coleções, índices, dependências ou deploy. Certificação agregada pendente.

WebKit permanece bloqueante de release independente: Pending Read Browser 47648101606 (7 pageerrors) e Chat job 146077738239 (21 pageerrors), sem erros nativos capturados; não relaxar gates nem repetir investigação experimental sem hipótese material nova. Após Quality Gate aprovado, registrar encerramento funcional da PREP-02.1 e avançar para consentimento e privacidade; requisitos de evidência confiável e avaliação jurídica de pré-deploy permanecem obrigatórios.

## PREP-02.2-A — Fronteira de privacidade de diagnósticos

Base ce31f2e7: Quality Gate 47649183813 aprovado no agregado, incluindo a fronteira etária, suíte Angular, build e testes integrados. Registration 47649183876, Preferences 47649183751 e Discovery 47649183831 Visual aprovados. Encerrar PREP-02.1 no escopo funcional de desenvolvimento, com a validação dedicada de conflito/recuperação etária do commit b7778ec8 preservada como evidência histórica. Não declarar homologação jurídica, de beta real ou de produção. WebKit permanece bloqueante independente (Pending Read Browser 47649183782 reprovado). A PREP-02.2 inicia sem ampliar a arquitetura etária.

GlobalErrorHandlerService já construía uma categoria externa sanitizada, mas imprimia erro original e meta em debug e repassava detalhes livres ao notificante. ErrorNotificationService imprimia details. Remover essas saídas brutas, manter assinaturas e feedback da interface, encaminhar apenas categoria/código/status técnico. PrivacyDebugLoggerService mantém canais opt-in e contadores, mas redige campos de credenciais/conteúdo privado, mensagens de Error, URLs absolutas, query/fragment, Bearer e formatos de token conhecidos. A sanitização local é defesa adicional de campos reconhecidos, não garantia sobre todo texto arbitrário nem auditoria de todos os logs.

Sentry desabilitado nas configurações verificadas de desenvolvimento e produção. Preparar saída explícita mínima: defaultIntegrations=false, sendDefaultPii=false, sem tracing, breadcrumbs ou client reports; beforeSend rejeita eventos sem categoria reconhecida, descarta attachments e reconstrói envelope de evento somente com identificador técnico válido, ambiente, categoria, código e status conhecidos. Não exporta mensagem original, stack, URL, contexto, usuário ou tags livres. Não afirmar ausência de metadados de transporte, IP, headers ou processamento pelo fornecedor; compatibilidade contratual, avaliação jurídica e teste de envelope real com dados sintéticos continuam pré-deploy. Nenhuma ativação de Sentry, dependência, nova autoridade, consulta, coleção ou mudança Firebase. Testes unitários acrescidos; CI pendente.

## PREP-02.2-B — Identidade runtime sem espelho persistente

Base 3464cbf5: Media E2E 47650431188 aprovado, Quality Gate 47650431247 reprovado em angular_tests/angular_build por TS2322: ErrorEvent do SDK Sentry requer type. Corrigir o envelope explícito com type: undefined (evento de erro), sem cast, sem exportar campos do evento original. Preservar todos os controles de saída. A suíte Angular anterior não chegou a executar; nova certificação necessária. WebKit continua bloqueante separado.

CacheService classificava currentUser/currentUserUid como não persistentes, mas espelhava os dois no LocalStorage inclusive em persist:false e getSync restaurava esse conteúdo. Eliminar espelho e fallback; chaves runtime permanecem protegidas da eviction, em memória, com persist:false obrigatório inclusive diante de override explícito, e get não consulta IndexedDB para elas. Remover exclusivamente estas duas chaves legadas na construção do serviço, sem ler seus valores. AuthSessionSyncEffects já usa a transição canônica de UID (inclusive primeira sessão e A→B) para purgar IndexedDB e memória; preservar o mecanismo e o listener users/{uid}. Não criar consultas Firebase nem alterar a persistência de Auth, políticas dos demais namespaces ou UX de logout. Após reload o perfil depende da hidratação canônica existente, não do espelho desatualizado. Testes de cache cobrem remoção, reintrodução por cliente legado sem reidratação, purga de sessão, set/update com override e leitura em memória.

Escopo limitado às duas chaves confirmadas. user:{uid}, preferências, mídia, rascunhos, IndexedDB do SDK, Cache Storage e demais usos diretos de storage ainda exigem inventário e validação próprios; não declarar ausência de dados sensíveis no dispositivo. Limpeza local best-effort não equivale a eliminação forense, nem impede escrita por cliente antigo. Nenhuma migração Firebase, nova autoridade, dependência ou deploy. CI pendente.

## PREP-02.2-C — Minimização dos caches de perfil e preferências

Base a9420112: Media E2E 47651345338 aprovado; Quality Gate 47651345307 ainda em execução na última consulta (Angular/build steps concluídos, resultado agregado pendente). Não tratar steps continue-on-error como homologação. WebKit permanece separado.

UserStateCacheService grava IUserDados sanitizado para o store (inclui campos pessoais e de orientação) em user:{uid}; política de cache permitia persistência desse namespace e de preferences:{uid}. Centralizar regra obrigatória isMemoryOnlyCacheKey na política já existente, incluindo as duas chaves runtime anteriores e os dois namespaces. Override explícito não habilita persistência; CacheService.get retorna miss em memória sem reidratação do IndexedDB. Preservar TTL, LRU, SWR e Observable, sem novas autoridades, listeners, consultas ou dependências. Helpers legados de usuário mantêm nomes e passam a declarar persist:false. Purga de sessão já inclui user: e preferences:, inclusive no bootstrap; conservar sua proteção contra corrida e falha de IndexedDB. Não modificar adaptador genérico de persistência, demais namespaces ou sessão Firebase. Após reload/eviction, consumidores podem precisar recarregar dados pela fonte canônica; volume real de leituras precisa de medição, não presumir custo zero.

Testes de política e cache cobrem override, hit em memória, ausência de reidratação e purga. Auditoria limitada à fronteira CacheService: chamadas diretas a outros storages e persistência do SDK exigem revisão própria. PublicMediaSnapshotService mantém projeções com TTL, vínculo de UID e revalidação de acesso; não alterar sem evidência. ProfileEditDraftFacade ainda persiste localização, orientação, idade e descrição via LocalDraftService: próxima prioridade, com preservação da edição reativa e isolamento da sessão. Nenhuma migração Firebase ou deploy. Certificação pendente.

## PREP-02.2-D — Rascunhos íntimos de edição de perfil

Base d0f241f3: Quality Gate 47652124221 em execução na última consulta; homologação agregada ainda pendente. ProfileEditDraftFacade armazenava orientação, localização, idade, descrição e preferências de visibilidade via LocalDraftService no LocalStorage. Restringir exclusivamente namespace profile-edit: à memória com TTL/limite existentes, sem ler ou migrar conteúdo legado. Limpar chaves legadas na construção e transição de sessão. Usar AuthSessionSyncEffects existente antes da publicação de authSessionChanged, sem novo observador de autenticação. UID e geração de rascunho derivados dessa transição apenas invalidam memória; não são autoridade de acesso. Facade captura geração na vinculação do formulário; gravações atrasadas, restore e remoção verificam geração/UID, inclusive A→B→A. Manter aviso de alterações não salvas, métodos, formulário e debounce existentes. Rascunhos de edição não sobrevivem ao reload/fechamento da página; conteúdo já salvo no backend permanece. Logout voluntário iniciado invalida rascunho íntimo ainda que signOut falhe, decisão de minimização alinhada ao reset operacional existente. Cadastro, outros rascunhos e sessão Firebase não alterados.

Testes de LocalDraftService, facade e effect cobrem memória, legado, UID/generation e callback tardio. Auditoria limitada a esse namespace e aos serviços inspecionados; não equivale a auditoria integral do storage. Não criar novas consultas, coleções, dependências, deploy ou alteração de regras. Certificação pendente.

## PREP-02.2-E — Minimização de snapshots e revisão de armazenamentos

Base e3153456: Media E2E 47652545311 aprovado; Quality Gate 47652545318 reprovado em angular_tests, com 14/15 componentes aprovados, 3599/3600 testes Angular e 398/398 Firestore Rules. Build aprovado. Única falha Angular: notification-error-boundary.architecture.spec.ts procura literalmente GlobalErrorHandlerService em runtime de notificações e encontrou apenas comentário em error-notification.service.ts. Corrigir comentário, sem alterar teste, imports, tratamento de erros ou comportamento. WebKit continua bloqueante separado.

Inspeção: Firebase Auth mantém persistência de sessão deliberada (LocalStorage/IndexedDB fallback do SDK), sem alterar login automático; provider Firestore não configura cache persistente explícito. Pending logout em SessionStorage mantém somente UID/intenção; signup draft usa prazo de 30min e contém email/apelidos, sem mudar fluxo nesta etapa. CacheMaintenance guarda cursor/flag; PrivateVideoPreviewCache usa memória limitada com expiração; worker Web Push mantém binding opaco e notificação neutra. Não foi identificado PWA/data-group de mídia nos arquivos angular.json/firebase.json inspecionados. Isso não prova ausência de Cache Storage ou de HTTP cache no navegador, nem de storage legado do SDK; testes em navegador real, cabeçalhos de mídia no ambiente cloud e inventário de todos os acessos diretos continuam pré-deploy.

Falha concreta: PublicMediaSnapshotService removia campos de acesso conhecidos, mas foto copiava o objeto inteiro; ambas as mídias podiam persistir resumos enriquecidos de identidade (incluindo orientação e URL de avatar). Aplicar allowlist de escalares de publicação e reconstruir scoreBreakdown de foto (preservando safetyScore null), contexto oficial pelo normalizador existente; omitir campos livres desconhecidos/objetos injetados, credenciais de acesso e identidade enriquecida. Vídeo mantém mapper canônico e exclui owner e fallbacks antes de mapear. As projeções futuras de propósito não estão ativadas no snapshot; permanecem no resultado canônico fresco. Manter TTL 5min, escopo de UID, purge, reidratação por access services, SWR, autorização e ranking. Identidade continua sendo enriquecida via public_profiles em lote, sem nova chamada explicitamente introduzida. Testes cobrem escrita e leitura legada com campos extras, score e owner. Não declarar remoção forense de disco; purga já ocorre no ciclo de sessão. Nenhuma alteração de backend, regras, dependências ou deploy.

## PREP-02.2-F — Encerramento funcional da privacidade (06/12/2026)

Baseline certificado: `705f5e72aef60d077ea20f21b87b4cfd5bf08eed`. [Quality Gate 47653648099](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47653648099) aprovado integralmente (15/15 componentes; Angular 3601/3601, 553/553 arquivos de teste; Firestore Rules 398/398, 48/48 arquivos; build Angular e Functions aprovados). [Media E2E 47653648206](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47653648206) e [Video Reconciliation 47653648297](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47653648297) aprovados, inclusive conflito etário e recuperação de contas, publicação/moderação de fotos e vídeos e reconciliação transacional.

Encerrar as seis etapas PREP-02.2 no escopo funcional de desenvolvimento. As cinco intervenções A–E e sua certificação agregada estão consolidadas; não equivale a auditoria integral da privacidade, homologação jurídica, beta real ou GO de lançamento. Preservar a validação efetiva de armazenamento no navegador (incluindo legado e SDK), cabeçalhos HTTP de mídia no ambiente cloud, revisão dos fluxos de dados e fornecedores, e validação de envelope real de diagnóstico antes de eventual ativação. Manter o checklist de pré-deploy como autoridade de pendências.

Bloqueante independente: [Pending Read Browser 47653648119](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47653648119) 4/5 jobs e [Chat Integrated Browser 47653648169](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47653648169) 7/8 jobs, ambos reprovados exclusivamente no WebKit oficial (respectivamente 5 e 24 pageerrors; zero falhas nativas observadas; correlação causal individual inconclusiva). Todos os cinco workflows terminaram; nenhum cancelado. Preservar as evidências independentes do candidato experimental WEBKIT-05 em docs/operations/webkit-native-integrated-certification.md. Não substituir o navegador oficial, relaxar asserções, ativar V2, repetir investigação sem hipótese material nova ou declarar compatibilidade Safari. O bloqueante permanece de lançamento; não impede desenvolvimento independente. Retomar certificação oficial diante de correção upstream admissível ou nova evidência material.

## PREP-02.3 — Próxima prioridade: aceite dos documentos legais e governança do consentimento

Auditar o contrato existente entre manifesto legal frontend/backend, aceite versionado de Termos, ciência do aviso de privacidade, registro de auditoria, troca de sessão e atualização material. Distinguir aceite de Termos e ciência de aviso de eventual consentimento específico e da autoridade etária; não equiparar esses conceitos nem presumir base jurídica. Preservar Account Access/lifecycle, admissão canônica, Observables, acessibilidade e tratamento centralizado de erros. Examinar TermsAcceptanceService, handler acceptPlatformTerms, ensureCurrentLegalNotice, guards, Rules e respectivos testes. Confirmar idempotência, isolamento por UID, consistência de versões, ausência de reaceites redundantes e proteção contra escrita direta de aceite. Corrigir somente lacunas demonstradas; não criar gate paralelo, reintroduzir adultConsent v1, alterar versões legais por conveniência ou exigir nova etapa do cadastro sem necessidade comprovada. A decisão de compatibilidade/despublicação de acceptAdultConsent permanece NO-GO até inventário e autorização de pré-deploy conforme docs/operations/adult-consent-cutover-decision-3-2c4.md.

Esta transição é documental e não altera runtime, regras, workflows, dependências ou ambiente Firebase. Nenhum deploy.

### PREP-02.3 — Isolamento operacional do aceite jurídico

Base ffb95109: publicação exclusivamente documental; Quality Gate 47660393121 ainda em execução na consulta. Manifestos frontend/backend coincidem (aceite v3, Termos e Privacidade 2026-09-29.1); teste arquitetural verifica as versões das Rules. acceptPlatformTerms valida UID esperado, confirmação explícita, versões e transação canônica; para registro vigente com Timestamp preserva o instante original. Rules protegem acceptedTerms e vedam criação de users pelo cliente. Acrescentar regressão explícita de escrita, alteração parcial e remoção pelo titular.

Falha de isolamento demonstrada por inspeção: TermsAcceptanceService verificava apenas UID e isTerminatingSnapshot, insuficientes após retorno da mesma conta ou logout iniciado e revertido. Reutilizar identidade do objeto Firebase User e terminationVersionSnapshot já existentes, verificar após getIdToken e antes de efeitos locais da resposta; erro atrasado de versão não remove rascunho da sessão nova. Não cancelar ou reverter gravação já autorizada no servidor, nem criar autoridade de sessão, consulta ou observador adicional. Testes unitários cobrem sessão válida, substituição de objeto com mesmo UID, encerramento revertido e erro tardio. Nenhuma alteração de versões, interface, callable, política de maioridade, Rules de produção ou dependência. Certificação pendente; revisão de idempotência transacional do aviso legal e governança dos aceites permanece aberta. Sem deploy.

### PREP-02.3 — Resultado confirmado da transação de aviso legal

Base 77191dc5: Quality Gate 47660702704 aprovado (15/15, Angular 3605/3605 e Rules 399/399); Registration Visual 47660702707, Registration Nickname Callables 47660702721 e Media E2E 47660702715 aprovados. Chat 47660702733 e Pending Read Browser 47660702697 reprovados exclusivamente no WebKit. O E2E anterior já comprova dois aceites concorrentes com recibos idênticos e um único registro de auditoria.

Falha concreta: ensureCurrentLegalNotice mantinha required e noticeCreated fora do callback transacional; uma tentativa descartada por contenção podia deixar noticeCreated=true mesmo quando a tentativa confirmada não criava o aviso (inclusive após aceite concorrente). Retornar o resultado exclusivamente de db.runTransaction, preservar os IDs determinísticos, leituras, writes, condição de reaceite e política de notificação. Nenhuma nova leitura ou escrita em produção. Teste unitário simula a repetição do callback com aviso concorrente ou aceite já efetivado; E2E existente passa a exigir exatamente uma criação em duas chamadas concorrentes, recibos de aceite iguais, remoção do aviso, ausência de recriação e dois registros de auditoria (um aviso e um aceite). A fixture histórica sem versão continua exercitada antes da transição sintética a v2. Testes ainda não executados neste commit.

Não alterar UX, versões legais, regras, autoridade etária, integração de consentimento específico, dependências ou deploy. A correção não constitui auditoria jurídica nem repara notificações legadas inconsistentes de maneira retroativa. Após certificação, consolidar o encerramento funcional do aceite legal e manter governança de consentimento de mídias e demais requisitos de pré-deploy nas frentes existentes, sem reintroduzir adultConsent v1.

### PREP-02.3 — Encerramento funcional (06/12/2026)

Baseline `359efacd6ab94660e6bec42018ccba89b2bc7e9b`: [Quality Gate 47665898712](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47665898712) aprovado (15/15 componentes, Angular 3605/3605 em 553 arquivos, Firestore Rules 399/399 em 48 arquivos). [Registration Nickname Callables E2E 47665898739](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47665898739) aprovado, com log explícito PASS concurrent legal notices and acceptance remain idempotent. [Media E2E 47665898673](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47665898673) aprovado nos três jobs. A validação visual de cadastro do baseline anterior 77191dc5 (47660702707) permanece evidência histórica, não nova execução desta revisão.

Encerrar funcionalmente a PREP-02.3 no escopo de aceite versionado de Termos, ciência do aviso de privacidade, isolamento operacional, proteção de registro e resultado transacional de avisos. Não equivale a validação jurídica dos documentos, base legal de cada tratamento, consentimento de terceiros retratados ou autorização para lançamento. Preservar NO-GO de despublicação de acceptAdultConsent legado. Não alterar versões ou reintroduzir gates paralelos.

[Pending Read Browser Migration 47665898728](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47665898728) 4/5 jobs, WebKit reprovado. [Chat Integrated Browser 47665898713](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47665898713) ainda em execução na consulta, com job WebKit reprovado; não presumir resultado dos demais jobs. A pendência de lançamento permanece independente, sem alterar os critérios oficiais. Publicação apenas documental para preservar o workflow Chat em execução (filtro de paths não inclui docs); nenhuma alteração de runtime ou workflow.

## PREP-02.4 — Consentimento das pessoas retratadas e proteção da mídia

Inspeção inicial: foto e vídeo já compartilham media-report-safety.ts; non_consensual_sexual_content é HIGH e determina quarentena na primeira denúncia válida, sem confundir nudez/sexo consensual adulto com violação. Os handlers de denúncia usam deduplicação, rate limit, autorização e transação; revisões KEEP/REMOVE, contestação e evidência isolada já existem. Isso não comprova consentimento das pessoas retratadas nem acessibilidade do canal a vítimas sem acesso à mídia/conta.

Lacuna concreta de coerência: EVIDENCE_PRESERVATION_REASONS omite non_consensual_sexual_content, embora docs/moderation-evidence-and-legal-requests.md inclua esse motivo no fluxo de risco grave com preservação backend-only. Os dois handlers derivam a necessidade de preservação da mesma policy; as revisões também consomem essa decisão. A próxima prioridade é avaliar e alinhar essa fronteira, com prova de quarentena, preservação estritamente restrita quando necessária e liberação após KEEP, não divulgação automática, revisão da retenção e de REMOVE; não ampliar retenção indiscriminadamente. Manter testes existentes de illegal_content e proteção de menores. Verificar em seguida a acessibilidade da denúncia por pessoa retratada, inclusive sem conta ou acesso ao ativo, sem abrir a mídia a pessoas não autorizadas, e o contrato de consentimento do publicador. Não presumir que aceite geral ou idade do autor prova autorização de terceiros. Nenhuma nova coleção, dependência, mudança de limiar ou deploy nesta transição. Homologação jurídica, política de retenção e canal de atendimento permanecem requisitos de pré-deploy.

### PREP-02.4 — Preservação restrita de evidência de não consentimento

Base 7d92ac1f: alteração exclusivamente documental; Quality Gate 47667321841 e Chat anterior 47665898713 ainda em execução na consulta. Alinhar a lista de preservação à política HIGH já existente, por referência a HIGH_SEVERITY_REASONS; única categoria acrescida é non_consensual_sexual_content. Menoridade, illegal_content e sexual_boundary conservam a política anterior. Nenhum novo limiar, autorização, coleção, endpoint, integração externa ou gate de publicação.

Foto e vídeo já acionam a infraestrutura de preservação backend-only com isolamento de Storage e revalidação do report, bloqueiam remoção física antes da evidência quando requerida e reutilizam liberação após KEEP e revisão jurídica após REMOVE. Não tratar denúncia como conclusão de infração nem compartilhar evidência automaticamente. O novo motivo pode gerar os jobs, cópias e leituras já existentes (custo incremental somente para denúncias válidas nessa categoria); não afirmar custo zero. Não criar cópias retroativas, nem alterar prazos de retenção ou copiar material de outras categorias. Avaliação jurídica da necessidade, prazo e descarte continua pré-deploy.

Testes de policy mantêm categorias anteriores e negativas; os E2E de fotos e vídeos preservam o cenário original de illegal_content e repetem o fluxo em fixtures sintéticas distintas com motivo explícito de não consentimento, verificando quarentena, evidência backend-only e REMOVE sem perda de evidência. Foto também exige KEEP, restauração e liberação efetiva da evidência. Repetição de fixture aumenta duração do CI; não amplia consultas normais de produto. Ainda sem execução local/CI neste commit; KEEP específico de vídeo não tem novo E2E neste bloco. Próximo passo: validar CI e acesso ao canal de denúncia por pessoa retratada, inclusive sem conta ou acesso ao ativo, preservando a confidencialidade. Sem deploy.

### PREP-02.4 — Recuperação da certificação de revisão jurídica

Baseline 6edf092d: Quality Gate 47667871904 aprovado (Angular 3605/3605, Rules 399/399), Video Reconciliation 47667871902 aprovado. Media E2E 47667871879 reprovado nos jobs foto 146139893889 e vídeo 146139894170; maioridade/recuperação aprovada. Ambos executaram quarentena e preservação de non_consensual_sexual_content; REMOVE excluiu a publicação e manteve evidência BACKEND_ONLY, mas legalReviewStatus e caso jurídico permaneceram nulos. Foto também registrou PASS non-consensual photo report KEEP releases restricted evidence. Os cenários originais de conteúdo ilegal avançaram. Pending Read 47667871884 e Chat 47667871992 reprovados exclusivamente em WebKit, demais jobs aprovados.

Causa comprovada por inspeção: o trigger queueHighRiskModerationLegalReview mantinha uma segunda lista de motivos que omitia non_consensual_sexual_content. Substituir essa lista pela policy compartilhada shouldPreserveMediaEvidence na fronteira de resolução de motivo, mantendo restrições de status resolved, ação REMOVE, tipo de alvo e acesso BACKEND_ONLY. Não alterar o gatilho, estados de moderação, retenção, política de divulgação ou testes E2E reprovados. Teste unitário cobre a categoria ausente, motivos legados, normalização e rejeição de categorias comuns/desconhecidas. Nenhuma comunicação automática, migração de casos históricos ou deploy. Resultado da nova certificação pendente. O comportamento de eventos repetidos do trigger em casos jurídicos já decididos não foi alterado e deve ser auditado antes de lançamento.

Prioridade exclusiva imediata: obter Media E2E aprovado sem relaxar as asserções jurídicas. Canal público de retirada permanece próxima frente após recuperação; nenhum contato institucional aprovado, nenhum endpoint externo ativado.

### PREP-02.4 — Certificação da preservação e orientação pública de retirada

Baseline 21918472: Quality Gate 47683180101 aprovado (15/15; Angular 3605/3605 e Rules 399/399), Media E2E 47683180267 aprovado 3/3 e Video Reconciliation 47683180130 aprovado. Logs de foto 146188692460 e vídeo 146188692667 confirmam REMOVE com evidência mantida e abertura de revisão jurídica sem divulgação automática; foto confirma KEEP com liberação. Pending Read 47683180096 e Chat 47683180085 reprovados exclusivamente em WebKit. Certificar funcionalmente a correção de preservação/revisão jurídica; não encerrar PREP-02.4.

Entrada pública: criar rota informativa /solicitar-retirada-de-conteudo sem guards, fora do shell autenticado; reutilizar classificação de leitura jurídica pública para que estados de conta não redirecionem a orientação. Links no rodapé jurídico (também compacto) e autenticado. Componente não coleta dados, não solicita login, idade, arquivo íntimo, identidade ou URL como query param; não consulta/publica mídia nem confirma existência. Orienta identificação suficiente do material, relato breve e meio seguro de resposta; não orienta baixar ou reproduzir material. Usa exclusivamente o contato role=reports de PLATFORM_PUBLIC_CONTACTS, se disponível e comunicação aprovada. O canal atual está UNCONFIGURED, e o gerador veta ativação sem revisão. Exibir indisponibilidade explícita, sem formulário, endereço fictício ou confirmação de protocolo. Não criar um endpoint anônimo que contorne App Check, autorização ou proteção contra abuso.

Esta entrega é infraestrutura de orientação e encaminhamento por contato futuro, NÃO um canal operacional de recebimento nem automação de retirada. Antes de lançamento, aprovar e testar endereço/operador responsável, acesso sem cadastro, triagem confidencial, tratamento proporcional e célere, encaminhamento humano à moderação existente, resposta segura, proteção de dados, controle de abuso e retenção; decidir se e-mail institucional suficiente ou se entrada backend adicional é necessária. Preservar NO-GO de lançamento enquanto ausente. Testes adicionados de rota pública, classificação e renderização fail-closed; certificação pendente. Sem alterar documentos jurídicos versionados, contatos, identidade, Rules, dependências, coleções ou deploy. Próxima prioridade: validar a certificação e definir governança da entrada externa com o operador, sem reabrir a correção de preservação.

### PREP-02.4 — Encerramento funcional da proteção de mídias (07/12/2026)

Baseline `2fb3d33729fb729754b611393463ed231ecbe0e6`: [Quality Gate 47801371862](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47801371862) aprovado, Functions 2234/2234, Angular 3608/3608 em 554 arquivos, Firestore Rules 399/399 em 48 arquivos. [Media E2E 47801371993](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47801371993) aprovado nos três jobs; [Video Reconciliation 47801371836](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47801371836) aprovado. O commit cf79738e introduziu inicialização atômica do caso e marcador no report, revalidação do snapshot atual, criação única e proteção de estados existentes; 3963b3d6 corrigiu exclusivamente max-len no teste, com lint aprovado. 2fb3d337 adicionou integração isolada do gatilho real com Firestore, reutilizando o executor de cleanup.

Log do [job 146568016204](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47801371993/job/146568016204): 48/48 testes do executor de moderação, zero falhas; testes 45–48 aprovados explicitamente (concorrência e replay de foto e vídeo, REMOVE obsoleto após KEEP/exclusão e caso legado sem marcador). Decisões e timestamps preservados no cenário sintético. Não declarar teste de entrega real de eventos em produção, nem fluxo jurídico decisório operacional. Encerrar o escopo de desenvolvimento da proteção reativa de mídias, preservação, revisão jurídica e orientação pública. Sem novas subdivisões da idempotência, sem migração retroativa.

Manter NO-GO de lançamento: canal institucional ainda não operacional, validação do contrato de consentimento do publicador e autorização das pessoas retratadas (aceite geral não prova consentimento), homologação jurídica da retenção e descarte, revisão do procedimento humano e teste de atendimento sem cadastro; KEEP específico de vídeo não demonstrado por novo E2E de não consentimento. Essas pendências não são certificadas por este encerramento técnico e devem permanecer rastreáveis no checklist de pré-deploy. Se a validação apontar deficiência de produto, corrigi-la antes de lançamento. Pending Read 47801371983 reprovado exclusivamente em WebKit (4/5 jobs); Chat 47801371789 ainda em execução na consulta. WebKit oficial permanece bloqueante independente.

Próxima prioridade exclusiva de desenvolvimento: iniciar a frente de autenticação e ciclo de vida das contas (ordem 4 do roteiro), inventariando os contratos e evidências existentes antes de selecionar a primeira lacuna comprovada, sem duplicar maioridade, aceite legal ou autoridades de acesso. Não autoriza deploy, ativação de contatos, fornecedor ou mudança de política.


## PREP-03 — Encerramento funcional de autenticação e ciclo de vida (07/12/2026)

Baseline certificada: `9b43f2ed780aa31e0c4732bd5641bd9b5efa8341`. [Quality Gate 47839646737](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47839646737) concluído com sucesso; [job canônico 146699623901](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47839646737/job/146699623901) confirma os 15/15 componentes agregados, Functions 2238/2238, Angular 3617/3617 em 554 arquivos, Firestore Rules 399/399 em 48 arquivos, builds e verificadores arquiteturais aprovados, reconciliação do Chat, bloqueio bilateral, revogação autenticada de mídias e comunidades/notificações E2E aprovados. O status Quality Gate / aggregate foi publicado como success. Nesta baseline foi identificado somente esse workflow de push; não atribuir a ela uma nova certificação visual de cadastro ou de navegadores oficiais.

| Etapa | Evidência de implementação | Estado funcional |
| --- | --- | --- |
| PREP-03.1 — Isolamento entre sessões | `cae80f92`: limpeza de logout preserva a sessão nova | Homologada |
| PREP-03.2 — Integridade das operações assíncronas | `1f4ab217`: isolamento do orquestrador inclusive no retorno do mesmo UID | Homologada |
| PREP-03.3 — Suspensão e reativação | `8c7876b4`, `ebf007e5`: fencing de resultado financeiro pela obrigação original e certificação de integração em emulador; preservação da autoridade de suspensão em `d03768ba` | Homologada |
| PREP-03.4 — Exclusão e recuperação | `d03768ba`, `13a9bd69`: preservação de suspensão na reversão de exclusão e fencing das fases/resultados de purga pelo lease ativo | Homologada |
| PREP-03.5 — Revogação e restauração de permissões | `e029e372`, `9b43f2ed`: política compartilhada de privilégio administrativo e alinhamento do verificador arquitetural | Homologada |
| PREP-03.6 — Certificação integrada | Quality Gate da baseline acima | Homologada |

PREP-03.5: a reprovação anterior (run 47837573013, Angular Tests e Angular Build) foi superada pela adequação do verificador check-auth-signout-boundary.mjs à política administrativa compartilhada adminPrivilegeSnapshotAllows(). O contrato preserva Custom Claim, sessão antes/depois de operações assíncronas, rejeição de cache/escritas pendentes, papéis autorizados e restrições independentes de lifecycle. O log confirma os 5/5 testes de AdminPrivilegeWatch, incluindo os três cenários administrativos adicionados. Não flexibilizar autorização nem reintroduzir verificações literais incompatíveis com a autoridade compartilhada.

Encerrar PREP-03 no escopo funcional de desenvolvimento (6/6). Não confundir esta certificação com garantia de todos os cenários de produção, revogação de dados já entregues, homologação jurídica, certificação WebKit/Safari ou GO de lançamento. Preservar a pendência independente do WebKit oficial e os requisitos do checklist de pré-deploy; nenhuma ativação de V2, fornecedor, serviço real ou deploy. Este registro é exclusivamente documental e não altera o código da baseline certificada.

## PREP-04 — Moderação e controle de exposição das mídias

Próxima prioridade exclusiva de desenvolvimento: revisar o contrato já existente entre autoridade de mídia, visibilidade, publicação/moderação, lifecycle do autor, bloqueio bilateral e distribuição das projeções (feed, perfil, comunidades, notificações e acesso ao ativo). Usar como ponto de partida os contratos e testes existentes de PREP-02.4 e da arquitetura de mídia; não duplicar mecanismos de maioridade, evidência, revisão jurídica ou acesso. Identificar uma lacuna material reproduzível antes de corrigir runtime. Exigir comportamento fail-closed em revogação, quarentena e remoção, restauração somente autorizada, isolamento de sessões, convergência reativa e ausência de reexposição indevida por cache ou resultado assíncrono obsoleto. Preservar nomes, Observables, acessibilidade, tratamento centralizado de erros e controle de custos; não criar autoridade concorrente, nova coleção, dependência ou workflow. Não equiparar finalidade adulta consensual à violação de política. O canal externo de retirada, consentimento das pessoas retratadas e demais requisitos de produção permanecem NO-GO conforme PREP-02.4. Nenhum deploy. Somente main.

## PREP-04 — Encerramento funcional de moderação e exposição (07/12/2026)

Baseline de runtime certificada: `ee862b6a17c112c60657f15360e47b282a20eb11`. [Quality Gate 47895543729](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47895543729) concluído com sucesso, job canônico 146896980796: Functions 2246/2246, Angular 3628/3628, Firestore Rules 399/399; build, verificadores arquiteturais e gate agregado aprovados. PublicPhotoAccessService 11/11; PublicVideoAccessService / session lifecycle 16/16. [Media E2E 47895543736](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47895543736) aprovado 3/3; [Video Reconciliation 47895543917](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47895543917) aprovado. [Pending Read Browser 47895543773](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47895543773) 4/5, falha WebKit; [Chat Integrated Browser 47895543835](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47895543835) ainda em execução na verificação deste registro. Não atribuir aprovação de navegador pendente ao gate funcional.

| Etapa | Evidência de implementação | Estado funcional |
| --- | --- | --- |
| PREP-04.1 — Matriz canônica de exposição | d70f88c1: rejeição de autorização de foto expirada durante materialização | Homologada |
| PREP-04.2 — Revogação e invalidação reativa | 5aa1f80d: invalidação por identidade, proteção de respostas pendentes e fechamento do viewer de foto | Homologada |
| PREP-04.3 — Quarentena, remoção e restauração | e929a7d7: restauração KEEP de foto condicionada à denúncia, versão e ausência de restrição independente; E2E de evidência | Homologada no escopo alterado |
| PREP-04.4 — Distribuição intermodular | aa987ebf, a792f326: revalidação de exposição dentro da transação de notificação e antes do push, vínculo com versão e audiência | Homologada no escopo alterado |
| PREP-04.5 — Concorrência, performance e custos | 7fcedc5c, d58620aa, ee862b6a: fencing antes de enriquecimento de vídeo, limitação de memória e coalescência por versão | Homologada |
| PREP-04.6 — Certificação integrada | Quality Gate, Media E2E e Video Reconciliation da baseline acima | Homologada funcionalmente |

Oito commits de runtime e testes, 18 arquivos distintos desde a abertura da PREP-04. Caches de acesso de foto e vídeo mantêm limites de 192 e 128 entradas; histórico de invalidação limitado a 512 identidades por serviço, com rotação integral do namespace ao exceder a capacidade, sem logout. Não evictar fences isoladamente nem reautorizar replay obsoleto. O limite é defensivo, não dimensionamento empírico de produção; a rotação pode exigir novas autorizações. Renovações de vídeo coalescem por sessão e versão apenas após assinatura do Observable; não criar listener ou polling para essa finalidade. A distribuição mantém dedupe e caps existentes, com quatro leituras transacionais adicionais por destinatário elegível; push usa lote final de dez leituras, não por dispositivo. Notificações legadas sem vínculo de exposição comprovável ficam in-app only.

Encerrar a frente no escopo das alterações certificadas, não declarar auditoria exaustiva de todas as projeções, todos os caminhos históricos de restauração ou todos os cenários de corrida. KEEP sem prova causal em caso de foto sob quarentena permanece bloqueado para resolução autorizada. Não declarar revogação de URLs assinadas, bytes ou push já entregues, nem entrega FCM real testada no emulador. A revalidação anterior ao FCM não constitui transação atômica com o serviço externo. Preservar os requisitos de consentimento, canal institucional de retirada sem cadastro, retenção e descarte, governança jurídica e operacional, maioridade e admissibilidade dos fornecedores do negócio adulto; WebKit oficial permanece bloqueante independente. Nenhum GO de lançamento, ativação ou deploy.

## PREP-05 — Performance, reatividade e custos Firebase

Próxima prioridade exclusiva de desenvolvimento (ordem 6 do roteiro): inventariar as medições e contratos de custo e reatividade existentes por superfície (Chat, notificações, descoberta, Media, comunidades e autenticação), incluindo limites de consultas, listeners, paginação, caches, transações, Storage e Functions. Partir das evidências de certificação, scripts de orçamento e telemetria já existentes; selecionar a primeira lacuna material mensurável e reproduzível, com baseline e critérios de regressão antes de alterar runtime. Não repetir as correções certificadas de PREP-04 nem criar coleções, projeções de autoridade, dependências ou workflows sem decisão específica. Preservar nomenclaturas, Observables, acessibilidade, tratamento centralizado de erros, isolamento de sessão e autorização fail-closed. Medir redução de leituras/escritas, listeners e tempo de convergência sem flexibilizar segurança, sem estimativas monetárias sem tráfego e tarifação comprovados. Nenhum deploy. Somente main.

### PREP-05.1 — Inventário inicial e primeira hipótese mensurável (07/12/2026)

- Comunidades: `functions/src/shared/observability/operational-cost-budget.policy.ts`, baseline real (mínimo 14 dias) e `ops/monitoring/community-cost/contract.json`. Cinco budgets, oito métricas exigidas na janela real. Reads/card (p95) target 2,5; exposure writes/accepted (média) target 1,25; callables/sessão (p95 sintético) target 4. Não confundir proxies com cobrança; não capturar dados reais ou ativar monitoring nesta intervenção.
- Chat: `docs/chat-r1-10-3-4-3a-performance-certification.md` e `scripts/tests/chat-integrated-browser-metrics.mjs`. Evidência histórica 9d4c779d: 8 amostras envio/recepção P50 232 ms, P95 256 ms; 6 alternâncias P50 119 ms, P95 218 ms; recuperação 2306 ms; convergência residual 10 ms. Ambiente demo, não baseline atual nem SLO de produção.
- Descoberta: `PublicProfileReadBoundaryService` já utiliza `SessionReadInFlight`, com testes de um POST simultâneo, remontagem de rota, sessão, geração, quota e ausência de cache de resposta concluída. Não duplicar coalescência de consultas idênticas. Cache de hidratação por UID não persiste projeções sem prova temporal; não restaurar campos privados para produzir cache hit.
- Notificações: AppNotificationService compartilha consulta de janela e consulta de contagem de não lidas; contagem geral depende do tamanho do conjunto. Comunidades já possui summary global O(1) por usuário. Não introduzir nova projeção nesta etapa.
- Media: PREP-04 certificou limites de cache/invalidação, coalescência de refresh e fencing de sessão; preservar.
- Autenticação: SessionReadInFlight mantém escopo por instância do usuário e versão de término; não relaxar revalidação.

Primeiro alvo: `functions/src/discovery/get-public-profiles-page.handler.ts`, função `enforceDiscoveryOwnerLifecycle`. A callable executa assertInteractionAccess (uma leitura do viewer) e, para cada lote com cards visíveis, outra leitura do mesmo documento do viewer para compatibilidade. Em paginação com B lotes não vazios após filtros e bloqueios, são 1+B leituras explícitas do viewer, sem contar eventual presença do próprio viewer no conjunto de owners e quota. Hipótese: reduzir leituras repetidas estritamente dentro da mesma invocação, sem cache compartilhado entre chamadas, sem enfraquecer lifecycle, bloqueio bilateral, preferências ou autorização. Antes de alterar runtime, testar contagem de leituras, preservação de ordem/cursor, compatibilidade e alterações de estado do viewer durante paginação; se a leitura repetida for necessária à consistência, conservar e selecionar outro alvo. Não declarar ganho de billing a partir dessa contagem estática. Não modificar autoridade de conta nesta etapa.
