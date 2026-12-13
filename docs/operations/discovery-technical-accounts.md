# Contas exclusivamente técnicas na descoberta

O documento privado `users/{uid}` pode conter `accountPurpose: 'technical'`, exclusivamente por operação backend/admin confiável. A finalidade não representa privilégio, assinatura, suspensão ou permissão de login. Não é derivada de apelido, e-mail ou papéis administrativos.

- Contas sem o marcador continuam com o comportamento existente.
- A marcação técnica exclui o proprietário de novas respostas de `getPublicProfilesPage` (inclusive pesquisa por apelido e hidratação por UID utilizada em Online) e de `getUserIntentStatuses`.
- O marcador não integra o card público. A regra de usuários bloqueia criação, alteração e remoção pelo cliente.
- Não modifica as demais fronteiras de exposição (mídias, comunidades, acesso direto ao perfil etc.), nem os documentos de presença.
- Para contas já existentes, confirme o UID e a finalidade exclusivamente técnica no ambiente correto antes de marcar o documento privado. Não use buscas por prefixo de apelido para classificar em lote. Não execute migração automática. A reversão administrativa remove somente esse marcador.
- Revalide a descoberta em nova sessão após a marcação: cards anteriormente armazenados podem permanecer até a revalidação normal do feed/da presença. Não conceda autorização a partir de cache.
- Use as regras e Functions da mesma revisão. A publicação do código não classifica automaticamente contas preexistentes.
