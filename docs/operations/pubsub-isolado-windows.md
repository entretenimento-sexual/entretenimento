# Recuperação de Pub/Sub isolado no Windows

Se o Hub falhar e a porta 8087 impedir o início, rode `npm run emu:diagnose`
e `npm run emu:orphan-group:diagnose`. Ambos apenas inspecionam.
Com suíte ativa, use o encerramento normal com exportação.

A recuperação isolada exige apenas 127.0.0.1 na porta 8087 entre as portas
monitoradas, Java do emulador no cache padrão do Firebase, pai ausente,
nenhum outro listener do processo e snapshot válido. A linha de comando
não identifica o projeto. Se houver dúvida sobre a origem, pare aqui.

Se reconhecer o processo e aceitar perder mensagens em memória, use o comando
impresso no diagnóstico com o PID atual, incluindo `--confirm-pubsub-pid=<PID>`
e `--accept-unsaved-state-loss`. O script copia e valida o último export,
reconfere portas e identidade e verifica a liberação. O backup não salva
mensagens do Pub/Sub. Depois rode `npm run emu:start`.

Teste com `npm run emu:orphan:test` e `npm run emu:stop:test`. Em Windows
com dados descartáveis, confirme que omitir o PID ou informar outro PID
preserva o processo e que a confirmação correta libera a porta.
Para reverter o código, reverta o commit desta correção na main.
