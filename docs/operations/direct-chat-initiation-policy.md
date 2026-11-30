# Política de iniciação de conversas bilaterais — beta

A autoridade é o backend, em `functions/src/chat/direct-chat/domain/direct-chat.policy.ts`. A configuração de implantação das Functions `DIRECT_CHAT_INITIATION_MODE` admite `accepted-friendship` (padrão beta quando ausente) e `paused` (suspende apenas novas threads). Valores desconhecidos falham fechado. Não é flag do cliente, campo editável de perfil, Remote Config público nem permissão de plano. A configuração deve ser mantida por operador autorizado no ambiente das Functions e validada em emulador antes de implantação.

A abertura/resolução, texto, referência de vídeo e reconciliação usam o predicado bilateral central. A pausa é aplicada na transação imediatamente antes de criar nova thread; histórico, resolução de threads já existentes e autorização de envio não são alterados. Bloqueio bilateral, App Check, verificação de e-mail, lifecycle, elegibilidade, limites de quota e participação continuam independentes. Não há novos modos de contato sem amizade nesta versão.

Para uma política mais permissiva no futuro, revisar conjuntamente criação, envio, projeção direct_chat_access, escritores de amizade/bloqueio, descoberta, CTAs, regras de acesso, consentimento do destinatário, antiflood e testes de regressão. Não ativar um novo modo apenas no cliente ou por alteração isolada da criação. Uma configuração administrativa dinâmica com auditoria e sincronização de CTAs é uma extensão futura; atualmente a mudança é de configuração de ambiente de Functions e requer implantação. A pausa pode ser comunicada pelo erro canônico; a UI ainda não antecipa essa configuração.

Nesta intervenção não houve mudança de ambiente, implantação ou ativação V2.

## B.4.3.88.3.4N.1 — Autoridade administrativa persistente (candidato)

A configuração persistida fica em `platform_chat_settings/direct_chat_initiation`. Somente
as callables administrativas podem ler a projeção sanitizada e alterar a política; exigem
App Check e autorização administrativa atual dentro da transação. Alterações exigem também
autenticação recente, revisão esperada e justificativa. Cada revisão cria um registro privado
em `platform_chat_initiation_audit`; a escrita de política e auditoria é atômica. Reversões
são novas revisões, nunca edição da trilha anterior. Apenas os dois modos beta são aceitos.

O modo de ambiente original continua sendo a trava de emergência. Durante a transição,
a ausência inicial de documento mantém o beta; documentos malformados suspendem novas
criações. Antes de habilitar a operação administrativa em produção, inicializar e verificar a
política persistida e configurar `DIRECT_CHAT_INITIATION_REQUIRE_PERSISTED=true`, para que
até uma ausência inesperada suspenda novas conversas. Nenhuma dessas mudanças de ambiente
é realizada por este candidato. A leitura da política ocorre na transação de criação, sem cache
permissivo; não altera resolução de históricos, consentimento bilateral ou envio.

O painel administrativo, projeção reativa para CTAs, testes integrados de Rules e emulador,
certificação e implantação permanecem etapas independentes. Não ativar o candidato antes de
certificar a inicialização, a revogação administrativa e a concorrência entre criação e pausa.

## B.4.3.88.3.4N.2A — Painel e projeção reativa (candidato)

Rota administrativa `politica-conversas`: leitura e alteração por callables, justificativa,
revisão esperada, confirmação de privilégios e sessão operacional. Reverter significa
registrar nova revisão. A interface informa separadamente o modo configurado e efetivo.

A transação administrativa publica também `platform_chat_policy_projection/direct_chat_initiation`,
projeção sanitizada de modo configurado e revisão, sem dados de operador ou justificativa.
Somente get autenticado; nenhuma escrita/listagem via cliente. O Observable compartilhado
encerra o listener na revogação e não aceita cache ou escrita pendente. Ausência da projeção
significa estado desconhecido, não permissão. O modo de ambiente continua exclusivo do
backend: a projeção não é prova de disponibilidade efetiva nem de consentimento.

A rota do painel e os contratos de projeção estão implementados neste incremento. A ligação
dos CTAs de Perfis, Explorar, Amizades e Chat fica para N.2B: os controles atuais combinam
criação e abertura de históricos, portanto não se pode aplicar a pausa indiscriminadamente
à disponibilidade bilateral ou ao envio. Antes do deploy, certificar a projeção, sessão,
Rules, concorrência, painel e consumidores; nenhuma ativação foi feita.

## B.4.3.88.3.4N.2B — Integração de consumidores (candidato)

Classificação explícita dos dois exports administrativos na allowlist canônica, mantendo a
verificação de superfície pública. Os CTAs do card compartilhado, perfil visitado e modal
consomem a projeção confirmada por um Observable comum, somente enquanto o acesso bilateral
está disponível. A pausa muda a apresentação para abertura de histórico; não altera a
permissão de envio já existente. A ausência de projeção não concede autorização: o backend
mantém a decisão transacional, inclusive durante inicialização da versão beta.

A intenção `existingOnly: true` restringe o callable existente a localizar/adotar histórico
válido: nunca cria uma thread, mesmo se o administrador retomar a política entre clique e
transação. Clientes antigos mantêm o payload e a autorização de criação atual. O erro por
pausa ou ausência de histórico usa o catálogo central. Deep links com chatId e o compositor
existente não são submetidos à pausa. Ainda é necessário certificar todos os consumidores
legados e as superfícies de mídia, e validar a projeção sob revogação e concorrência.

## B.4.3.88.3.4O — Escopo de listeners por geração

A projeção privada bilateral usa uma registry de listeners por par e geração operacional.
O primeiro consumidor abre o listener; os demais compartilham o snapshot confirmado em voo.
A última saída encerra o listener, sem cache de autorização persistente. Revogar a origem
encerra os observadores e emite indisponibilidade. Nova sessão de mesmo UID recebe outra
registry e outro coordenador de reconciliação, sem herdar cooldown ou operações em voo.
O modal vincula sua abertura à geração, enquanto superfícies persistentes podem revalidar.
Não altera envio, histórico, Rules nem o gate de criação. A certificação deve medir
o número de listeners, os eventos de revogação, zero 429 e a matriz de navegadores.

## B.4.3.88.3.5A — Fronteiras de operações legadas

A abertura de chat pelo serviço canônico e o envio de referência de vídeo capturam a
origem operacional no momento da intenção, rejeitam assinaturas tardias e descartam
respostas e erros de outra geração, mesmo quando o UID não muda. O seletor de conversas
revoga a lista e todas as assinaturas dependentes na troca de geração. Não altera a
política de criação ou o acesso autorizado aos históricos.
O verificador auth:signout-boundary deve exigir simultaneamente ausência de cache
e ausência de escritas pendentes no listener administrativo, preservando a verificação
de privilégios atuais. O próximo Quality Gate certificará os novos testes e a alteração
do verificador; a auditoria de consumidores restantes continua necessária.

## B.4.3.88.3.5B — Operações de thread

Envio, exclusão e paginação histórica passam a capturar a origem operacional antes da assinatura, e operações pendentes são revogadas pela autoridade de sessão. O adaptador de exclusão legado usa a mesma fronteira; não cria um novo listener Firebase. Cancelamento cliente não desfaz gravações já autorizadas no servidor. A validação Angular integrada e a auditoria das notificações e demais consumidores continuam pendentes.

Os comandos de leitura de notificações também compartilham a origem operacional, preservando payloads e resultados válidos. Revogação encerra o fluxo sem emitir sucesso artificial. Nenhum listener adicional foi introduzido; a leitura reativa e os agregados de não lidas permanecem sob auditoria.

## B.4.3.88.3.5C — Observadores agregados

Central de notificações, contagem não lida do Chat e resumo global de Comunidades observam a identidade operacional em vez de deduplicar por UID. Substituição da geração revoga observadores anteriores, limpa estados agregados e reinicia somente observações autorizadas. A supressão local de unread de Comunidades é descartada também em substituição de sessão do mesmo UID. O listener de convergência temporário rejeita cache/escritas pendentes e é cancelado pela origem; o resumo global não reutiliza snapshots de cache. Mantida a arquitetura de um documento global por usuário e consulta limitada de convergência. Certificação Angular e medições de recursos ainda pendentes.

## B.4.3.88.3.5D — Fronteiras sociais residuais

A relação de amizade no perfil passa a usar a identidade operacional e não publica amizade ou pendência a partir de leituras parciais. O feed pessoal de Explorar invalida sua janela na substituição operacional e vincula paginação à origem capturada antes da assinatura; a consulta regional de status deduplica pelo conjunto de autores e identidade operacional, não por alterações visuais. Nenhuma autorização de criação é derivada dessas projeções. A consistência temporal das projeções NgRx e as métricas integradas continuam sujeitas à certificação. Não alterar a política beta administrável nem a autoridade de backend.
