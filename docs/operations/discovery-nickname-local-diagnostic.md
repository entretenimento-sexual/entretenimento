# DISCOVERY-02.1 — Diagnóstico local de pesquisa por apelido

O cenário observado envolve uma conta existente (truecaller RJ) que não aparece na pesquisa por `true` de outro visitante. Isso não prova erro de índice nem ausência de autorização. O fluxo direto de pesquisa não exige preferências preenchidas.

Com o emulador local já iniciado e as Functions compiladas na versão atual:

```powershell
npm.cmd --prefix functions run build
node scripts/dev/diagnose-discovery-nickname.mjs "serale" "truecaller RJ" "true"
```

O script usa exclusivamente o host Firestore loopback da configuração e o projeto dev (ou FIREBASE_PROJECT_ID explícito para outro namespace local). Não executa mutations, backfill, recuperação de dados, chamadas ao ambiente de produção ou exportação de documentos. Resolve os dois apelidos exatos (sensíveis a maiúsculas/minúsculas na consulta de igualdade); se houver ambiguidade, encerra o diagnóstico sem selecionar arbitrariamente uma conta. Usa as políticas compiladas de lifecycle, finalidade e projeção para reportar indicadores, sem divulgar UIDs, e-mails, valores das preferências ou a direção de bloqueio.

Interpretação: projeção ausente ou índice ausente/divergente requer investigar criação e sincronização canônicas; não criar projeções automaticamente. Campos privados legados exigem a governança da Issue #236; não apagar para recuperar visibilidade. Lifecycle, finalidade técnica e bloqueio podem impedir exposição legitimamente. Se o alvo entra na consulta indexada e as verificações de exposição passam, examinar o retorno real do callable e o filtro de sessão/UI. O indicador hideFromDiscovery é contextual e não afirma que o callable de pesquisa direta o aplique. A consulta tem o mesmo limite de 96 candidatos da leitura de 24 resultados atual. O script não simula a autorização integral do visitante nem comprova acesso.

Nenhum diagnóstico específico do banco local foi concluído pelo CI; a execução local é necessária.
