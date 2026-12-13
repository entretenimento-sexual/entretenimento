# DISCOVERY-02.5 — operação local autorizada, Issue #236

Exceção estritamente operacional para o emulador local do desenvolvedor. Não autoriza produção, writer de Functions, mudanças de Rules, publicação de preferências, consentimento do titular nem migração semântica. O operador autorizou o saneamento de dois perfis após auditoria e ensaio isolado com 776 documentos. O procedimento mantém o checkpoint anterior intacto.

Com a aplicação sem ações concorrentes, emuladores ativos e o checkpoint já exportado antes do saneamento:

```powershell
node --test scripts/tests/discovery-legacy-local-sanitation.policy.test.mjs
node scripts/dev/sanitize-discovery-legacy-local.mjs --dry-run
# Somente se dry-run aprovado, CI aprovado e escopo exatamente 2/8:
node scripts/dev/sanitize-discovery-legacy-local.mjs --apply-local-only
```

A rotina confronta em memória os candidatos do checkpoint importado na porta 28080 com os candidatos atuais na porta 8080. Não envia valores, IDs ou hashes ao console. Exige o projeto local esperado, Hub local e ausência de credenciais remotas. Verifica regras carregadas por tentativas de leitura de clientes anônimo, titular, visitante e administrador; não carrega regras novas. Uma transação cria somente cópias privadas PENDING_REVIEW, outra verifica as cópias confirmadas e remove exclusivamente os dois campos de origem. Revalida proprietário e escopo dentro de ambas as transações. Se a segunda falhar, mantém a quarentena e a origem, sem apagar a cópia. Uma repetição com o MESMO checkpoint anterior é idempotente; não substituir esse checkpoint antes de concluir a operação. Não restaurar os campos privados à projeção pública como rollback automático. Se necessário, preservar a base atual e realizar restauração isolada do checkpoint sob revisão, sem reintroduzir dados privados em superfície consultável. A recuperação semântica e o consentimento continuam pendentes. Nenhuma autorização para base remota.

Depois do sucesso, repetir o diagnóstico por apelido e auditoria somente leitura. Não presumir elegibilidade ou aprovação de navegador apenas pelo saneamento. O apelido normalizado não é modificado.
