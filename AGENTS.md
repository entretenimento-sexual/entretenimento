# Instruções obrigatórias para agentes — Entretenimento

## REGRA OBRIGATÓRIA: SOMENTE MAIN — SEM BRANCH, MERGE OU PR

**Ordem expressa do proprietário do repositório. Aplica-se a agentes de IA, automações e colaboradores.**

1. **NÃO criar branches novas**, locais ou remotas, nem worktrees de desenvolvimento, mesmo para correções pequenas, experimentos, testes ou organização.
2. **NÃO criar, abrir, atualizar ou empilhar Pull Requests (PRs)** para novas implementações. PRs antigos não autorizam continuar trabalhando em branches deles.
3. **NÃO executar merges** (nem `git merge`, merge de PRs, merge commits, `git rebase` ou `git cherry-pick` para integrar trabalho). Não usar estratégias equivalentes para contornar esta proibição.
4. **Trabalhar exclusivamente na branch `main` existente**, com alterações pequenas, delimitadas, testes e commits diretos. Antes de gravar, confirmar o HEAD remoto; nunca forçar push nem sobrescrever alterações concorrentes.
5. **Se houver qualquer bloqueio para editar a `main` com segurança, interromper a operação e informar o impedimento.** Nunca criar branch ou PR como alternativa automática.
6. **Sem deploy, migração/destruição de dados, alterações no Firebase real ou remoção de arquivos de testes** sem autorização explícita e separada. Preservar arquivos locais não rastreados (incluindo galerias e backups); não executar `git clean` ou `git reset --hard`.
7. **A regra só muda com uma nova ordem explícita do proprietário**, para a operação específica. Uma prática de Git recomendada, convenção de ferramenta ou sugestão do assistente não substitui essa ordem.

Fluxo: `git branch --show-current` deve retornar `main`; conferir `git status --short`; usar `git pull --ff-only origin main` quando seguro; editar apenas o escopo combinado; testar; realizar commit direto na `main` e verificar o CI. **Não criar branch, não fazer merge e não criar PR.**

Estas instruções têm prioridade operacional sobre orientações históricas de branches ou PRs em outros documentos do repositório. Se houver conflito entre arquivos Markdown, prevalece esta política atual de trabalho na `main`.

## Pré-deploy de staging

Para App Check, reCAPTCHA Enterprise (Fraud Defense) ou Web Push de
`entretenimento-staging`, consulte primeiro a decisão em
[App Check e Web Push no ensaio da release](./docs/operations/production-release-deferred-audit-checklist.md#app-check-e-web-push-no-ensaio-da-release).
A ativação e a homologação hospedada foram adiadas para o pré-deploy por
possível custo. No desenvolvimento, use `dev-emu`.

## Premissa permanente: público adulto e privacidade institucional

A sexualidade integra nativamente o modelo social 18+ da plataforma, inclusive
conteúdo sexual explícito lícito e consensual entre adultos. Na preparação
de produção, aplicar o [requisito P0 de admissibilidade e privacidade](./docs/operations/production-release-deferred-audit-checklist.md#requisito-p0-de-admissibilidade-do-negócio-adulto-e-privacidade-institucional)
a todos os fornecedores, inclusive BD, pagamentos, hosting, mídia,
autenticação e integrações. Não presumir que a infraestrutura atual está
contratualmente autorizada para o uso real. Priorizar proteção de dados e
minimização da exposição pessoal da equipe, gestores, administradores e
operador, sem mascarar a atividade, violar termos, omitir dados obrigatórios
ou reduzir controles de maioridade, consentimento e moderação. Nenhuma
contratação, migração, despesa ou implantação é autorizada por esta diretriz.

## Maioridade e experiência do usuário

Aplicar a [política de maioridade com mínima fricção](./docs/production-preparation-phase.md#política-de-maioridade-com-mínima-fricção):
nunca impor revisão manual universal, privilegiar comprovação confiável na
admissão e autorização transparente nos acessos protegidos. Não perturbar
usuário adulto regularmente admitido com novas comprovações rotineiras.
Denúncias isoladas infundadas não bloqueiam automaticamente; automação por
denúncias exige pluralidade independente e qualificada, sem impedir ação
necessária por evidência confiável ou risco fundamentado. Preservar
contestação e restauração segura. Beta real não é exceção às obrigações
de proteção de menores. Não criar autoridade etária paralela por módulo.

## Autoridade canônica e gestão integrada

**Diretriz transversal do proprietário — 06/12/2026.** Manter uma única
fonte de verdade por domínio de negócio e uma única autoridade de escrita
para cada decisão, reutilizando contratos e serviços existentes. O painel
administrativo deve operar sobre as mesmas autoridades do produto, não
manter estados, cadastros, filas ou decisões paralelas. Antes de criar
coleção, campo de autoridade, serviço, callable, listener ou tela de gestão,
identificar a fonte atual, seus produtores, consumidores e limites de
responsabilidade; justificar qualquer extensão por lacuna demonstrada.

Na PREP-02, preservar age_eligibility_records como autoridade de evidência
etária; users/{uid}.ageEligibility é projeção sanitizada, não fonte
concorrente. Account Access/lifecycle governa a autorização de uso da conta,
respeitando as exigências de admissão, restrições e decisões canônicas.
Reutilizar o fluxo administrativo de moderação e os casos existentes para
decisão e contestação; denúncia, revisão, decisão, restrição e auditoria
têm funções distintas, não autoridades duplicadas. Não exigir do gestor
uma ação por módulo para aplicar ou retirar uma restrição global. A decisão
autorizada deve produzir a transição canônica e suas projeções coordenadas,
com atualização reativa dos consumidores e validação de backend/Rules,
preservando restrições independentes, consentimento e proteção de menores.

A unicidade é semântica por domínio, não obrigação de uma coleção física
única. Projeções, índices, caches e registros históricos podem existir
quando derivados, identificados como tais, com sincronização, isolamento de
sessão e revogação verificáveis; não podem autorizar autonomamente, aceitar
escritas concorrentes de negócio ou sobrepor a autoridade. Diagnósticos e
auditoria não são fontes de decisão. Restrições devem ter propriedade
inequívoca, sem confundir alteração comum de perfil ou financeira com
bloqueio novo; remover apenas a restrição resolvida, sem redefinir outras
autoridades. A interface deve mostrar causa acionável, estado atual e ação
admitida, com privilégios mínimos e privacidade, evitando retrabalho de
gestão. Casos excepcionais não justificam revisão manual universal.

Preservar nomes de métodos, Observables compartilhados, acessibilidade,
reatividade e tratamento centralizado de erros. Não replicar consultas
externas ou listeners por componente sem necessidade comprovada. Exigir
testes de consistência, concorrência, idempotência, revogação/restauração,
ausência de liberações indevidas e ausência de etapas administrativas
redundantes. Nenhuma mudança de infraestrutura ou de política de acesso
fica autorizada apenas por esta diretriz.

## Saneamento contínuo de legado e organização do código

**Diretriz permanente do proprietário — 16/12/2026.** Toda intervenção de
centralização deve incluir avaliação do legado no mesmo domínio. Não apenas
mover código antigo para outro diretório: reduzir duplicidades, dependências
obsoletas e adaptadores temporários, sem alterar comportamento validado.

- Inventariar autoridades, produtores, consumidores, imports, testes, scripts
  de qualidade e contratos persistidos antes de migrar ou remover código.
- Centralizar a implementação, migrar consumidores para a autoridade canônica,
  certificar a equivalência e somente então retirar compatibilidade sem uso.
- Identificar cada adaptador temporário com comentário de finalidade, destino
  canônico, etapa responsável e condição objetiva de remoção. Registrar a
  pendência no inventário documental; não deixar TODO genérico ou sem etapa.
- Preservar fallbacks ativos, rollback, versões, privacidade, segurança,
  nomenclaturas, acessibilidade, Observables e tratamento centralizado de erros
  (global-error-handler.service.ts e error-notification.service.ts).
- Reorganizar testes com suas políticas sem perder cobertura nem remover testes
  sem autorização explícita. Atualizar auditorias e referências físicas.
- Não criar diretório genérico de legado como depósito permanente. Código morto
  só deve ser excluído após evidência verificável de ausência de consumidores.
- Separar migração estrutural de alteração de fórmula, peso ou comportamento;
  preservar OBSERVE_ONLY e exigir Quality Gate antes de encerrar cada etapa.
- Registrar no encerramento o que foi removido, o que continua necessário,
  por quê, e quais pendências ficam para a próxima intervenção. A auditoria
  final deve verificar também reexportações residuais e duplicidades.

Para scoring, consultar [inventário e plano de saneamento](./functions/src/scoring/README.md).
Esta diretriz não autoriza deploy, remoção de testes ou migração de dados.

## Branch policy

All interventions, corrections and certification must be on `main`. Do not create or use parallel intervention or homologation branches. Preserve existing quality and security checks.
