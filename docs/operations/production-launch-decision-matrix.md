# PREP-08 — Matriz consolidada de decisão de lançamento

**NO-GO — preparação operacional, não autorização de execução.** Base documental certificada: `f956acf6b15e2ed204fa7a965fb1a76dc600f15d`; Quality Gate 48279819941, job 148219100349, Angular 3700/3700 e suíte adicional 399/399. Baseline de código: dc538d1bb15711e2d2587c996db0317bc5d2494f. A revisão documental não constitui release fixada nem certificação de produção.

## Autoridade e escopo

Esta matriz é um índice de decisões e evidências, não um segundo sistema de aprovação. Permanecem canônicos o [checklist de pré-deploy](production-release-deferred-audit-checklist.md), o [runbook de implantação](../production-deployment-runbook.md), o [registro de auditorias externas](../compliance/external-audit/approvals.json) e os contratos específicos referenciados. Todos os 19 gates obrigatórios do runbook permanecem vigentes. PREP-01 a PREP-07 foram trabalhadas no escopo de desenvolvimento registrado no [histórico](../production-preparation-phase.md); homologação funcional não equivale a aprovação jurídica, cloud ou nativa. Não criar flags, estados editáveis ou mecanismos de autorização paralelos.

## Matriz de bloqueios

| ID | Frente e estado | Evidência necessária para liberação | Dependência / responsável a designar |
| --- | --- | --- | --- |
| P0-01 | Operador, identidade e domínio — pendente | Operador jurídico e divulgação legítima, marca/domínio/contatos aprovados, revisão dos documentos jurídicos divergentes, privacidade RDAP/WHOIS e canal de denúncias sem cadastro testado | Proprietário e jurídico |
| P0-02 | Admissibilidade dos fornecedores — pendente | Matriz por produto/plano/região/uso real adulto, confirmação escrita, dados tratados, cadeia de fornecedores, retenção, saída/continuidade; não presumir aceitação de Firebase, pagamentos ou mídia | Proprietário, jurídico e operação |
| P0-03 | Maioridade, consentimento e moderação — pendente de validação real | Solução confiável de comprovação etária aprovada, revogação e contestação, consentimento de pessoas retratadas, atendimento e retirada, retenção jurídica, proteção de menores e testes negativos | P0-01/02; jurídico, segurança e moderação |
| P0-04 | Auditorias externas — 0/3 aprovadas | APPROVED em segurança, privacidade/moderação e jurídico adulto/publicidade para SHA fixado; relatório, responsável, metodologia, escopo e remediações. approvals.json contém releaseSha null e três PENDING | SHA de release, revisores independentes |
| P0-05 | Configuração e ensaio cloud — pendente | Projeto correto, App Check e Web Push reais, host definitivo, fluxo de e-mail/recuperação, consumidores do endpoint provisório, cabeçalhos de mídia, persistência/privacidade, ensaio staging e validate:prod no SHA final; sem bypass | P0-01/02, autorização específica |
| P0-06 | Baseline operacional e custos — pendente | Mínimo 14 dias de métricas reais conforme runbook (incluindo oito métricas/cinco budgets de Comunidades), alertas testados, custo e latência, responsáveis e orçamento | Autorização de coleta e ambiente |
| P0-07 | Auditoria Firestore/cutover nickname — adiado por custo | Diagnóstico IAM atualizado, orçamento DATA_WRITE e retenção, cobertura/atribuição, inventário LIVE não truncado, D0 aprovado não retroativo e 720 horas UTC consecutivas; decisão humana | Autorização separada de gasto; prazo ainda não iniciado segundo checklist |
| P0-08 | WebKit/Safari e Pending Read V2 — bloqueado | Correção admissível e matriz oficial estrita no SHA final, Safari real conforme suporte, evidências de transporte/cancelamento e rollback; nenhuma exceção genérica ou ativação V2 | Correção upstream/qualificação autorizada; [decisão V2](pending-read-v2-certification-decision.md) |
| P0-09 | Acessibilidade e dispositivos reais — pendente | Reflow, zoom, teclado físico/virtual, leitores reais, áreas seguras, rotação, suspensão e retomada em matriz aprovada; registrar limites e resultados | Dispositivos e matriz de suporte |
| P0-10 | APK Android — projeto arquitetural entregue, implementação bloqueada | Gates A–F da [matriz Android](android-apk-architecture-readiness.md), origem segura, permissões, Auth/App Check, assinatura, atualização e distribuição; não confundir APK com release web | Decisão de escopo de lançamento e autorização nativa |
| P0-11 | Release, backup, rollback, migrações — pendente | SHA imutável, gates do runbook, exports/índices/Rules compatíveis, backup autorizado, rollback testado, inventário de alterações e rollout seletivo em ondas, frontend por último; revisar cutovers legados | P0 anteriores e autorização operacional |
| P0-12 | Billing real — ativação separadamente bloqueada | Readiness específica, admissibilidade do adquirente, KYC/KYB, liquidação, chargebacks, webhook e rollback; se não aprovado manter desativado conforme runbook | P0-02, decisão comercial e jurídica |

P0-10 condiciona a distribuição Android; não presumir que APK e web precisam ser lançados simultaneamente. O proprietário deve definir escopo e requisitos de suporte antes da decisão final; esta matriz não dispensa nenhum gate existente. P0-12 não autoriza ativar cobrança em uma release sem aprovação específica. Não inferir status LIVE atual de logs, chaves, contas, custos ou fornecedores a partir de configuração versionada. Não alterar approvals.json sem aprovação externa comprovada.

## Sequência executável e condição de parada

1. Sem custo ou escrita cloud: obter decisões do proprietário sobre operador jurídico, marca e canais, escopo inicial web/APK e orçamento; reunir inventário de fornecedores e documentação de uso real. Não presumir aprovação, criar contas ou contratar.
2. Após autorização específica: confirmar admissibilidade por produto, preparar avaliação jurídica e plano de verificação etária e moderação. Definir responsáveis e evidências de aceite.
3. Após aprovação de ambiente e gasto: preparar ensaio staging, baseline de 14 dias e diagnóstico/cobertura DATA_WRITE. O D0 de 720 horas depende das provas previstas no checklist; não iniciar contagem por documentação, teste emulador ou mera ativação. Não sobrepor cronogramas como se seus critérios fossem equivalentes.
4. Manter acompanhamento upstream WebKit independente; ensaiar dispositivos reais apenas no escopo autorizado. Não repetir matriz experimental WPE sem hipótese material ou exigência de release.
5. Quando o escopo e o candidato estiverem estáveis: fixar SHA de release, auditorias externas e ensaios completos; resolver achados, revalidar impacto de qualquer mudança, preparar backup e rollback.
6. Somente com todos os gates aplicáveis comprovados e decisão expressa de GO: executar runbook seletivo, sem usar deploy:prod no primeiro rollout. Não antecipar escrita real ou ativação comercial.

Cada evidência deve registrar ID, SHA/ambiente quando aplicável, data, fonte ou referência de relatório, responsável, resultado e decisão humana. Dados sensíveis, credenciais e relatórios restritos não devem ser publicados. Não usar percentuais de prontidão inventados ou datas de lançamento sem dependências comprovadas.

## Encerramento da preparação incremental

PREP-08 consolida as pendências e encerra a sequência de intervenções documentais de preparação no escopo atual, após aprovação do CI desta revisão. Não encerra os bloqueios acima. Próxima prioridade exclusiva: decisão institucional P0-01 e admissibilidade P0-02, começando pela definição do operador, escopo de lançamento e levantamento de fornecedores; nenhuma nova alteração de runtime sem lacuna demonstrada. Preservar NO-GO, V1 de produção, orçamento diferido, revisões jurídicas e a pendência de certificação WebKit. Nenhuma nova branch, coleção, dependência, workflow, contratação, ativação, migração ou deploy.
