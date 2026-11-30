# Política de iniciação de conversas bilaterais — beta

A autoridade é o backend, em `functions/src/chat/direct-chat/domain/direct-chat.policy.ts`. A configuração de implantação das Functions `DIRECT_CHAT_INITIATION_MODE` admite `accepted-friendship` (padrão beta quando ausente) e `paused` (suspende apenas novas threads). Valores desconhecidos falham fechado. Não é flag do cliente, campo editável de perfil, Remote Config público nem permissão de plano. A configuração deve ser mantida por operador autorizado no ambiente das Functions e validada em emulador antes de implantação.

A abertura/resolução, texto, referência de vídeo e reconciliação usam o predicado bilateral central. A pausa é aplicada na transação imediatamente antes de criar nova thread; histórico, resolução de threads já existentes e autorização de envio não são alterados. Bloqueio bilateral, App Check, verificação de e-mail, lifecycle, elegibilidade, limites de quota e participação continuam independentes. Não há novos modos de contato sem amizade nesta versão.

Para uma política mais permissiva no futuro, revisar conjuntamente criação, envio, projeção direct_chat_access, escritores de amizade/bloqueio, descoberta, CTAs, regras de acesso, consentimento do destinatário, antiflood e testes de regressão. Não ativar um novo modo apenas no cliente ou por alteração isolada da criação. Uma configuração administrativa dinâmica com auditoria e sincronização de CTAs é uma extensão futura; atualmente a mudança é de configuração de ambiente de Functions e requer implantação. A pausa pode ser comunicada pelo erro canônico; a UI ainda não antecipa essa configuração.

Nesta intervenção não houve mudança de ambiente, implantação ou ativação V2.
