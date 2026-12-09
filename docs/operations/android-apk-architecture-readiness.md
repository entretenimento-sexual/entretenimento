# PREP-07.7 — Preparação arquitetural do APK Android

Status: projeto arquitetural e critérios de aceitação; implementação nativa e distribuição NÃO autorizadas. Baseline de código: `dc538d1bb15711e2d2587c996db0317bc5d2494f`.

## 1. Autoridades e fronteiras

A base Angular existente continua sendo a única implementação de UI, navegação, estado reativo e políticas de apresentação. Firebase Auth, Functions, Firestore/Storage Rules e autoridades de domínio existentes continuam responsáveis pelas decisões de acesso. O futuro contêiner Android será uma fronteira de capacidades do dispositivo, não uma nova autoridade de identidade, idade, privacidade, assinatura comercial, consentimento, moderação ou publicação.

A distribuição futura será exclusivamente pelo canal institucional, mediante APK assinado, sem depender do Google Play. Essa decisão não seleciona o framework de empacotamento, nem autoriza instalação de Capacitor, SDK, criação de projeto nativo, alteração de ambiente, registro de app Firebase ou publicação. Não fixar applicationId, minSdk, targetSdk, versão de WebView ou provedor de atestação sem ensaio e verificação das regras vigentes. Manter a autoridade de marca em `config/platform-institutional-identity.json`, sem duplicar o catálogo.

## 2. Inventário verificado na baseline

| Fronteira | Evidência no repositório | Condição de integração |
| --- | --- | --- |
| Build web | `angular.json` (application builder, base dist/entretenimento), `firebase.json` (hosting dist/entretenimento/browser) | Consumir build rastreável, sem duplicar UI nem incorporar configuração de teste. |
| Origem e roteamento | `src/index.html` (base href="/"), `src/app/app-routing.module.ts`, rewrite Hosting para index.html | Deep links, recarga de rota, voltar/avançar e links externos devem funcionar na origem escolhida. |
| Auth e persistência | `src/app/core/firebase/firebase.providers.ts`, `firebase-auth-session.initializer.ts`, `pending-logout.ts`, `auth-invalid-session-marker.ts` | Preservar sessão canônica, recuperação, revogação e isolamento; não copiar credenciais entre origens. |
| App Check | `src/app/core/firebase/firebase-environment.config.ts`, `firebase.providers.ts`, `src/environments/environment.prod.ts` | Produção mantém App Check habilitado com reCaptchaV3; demonstrar emissão e validação no runtime escolhido. Não aceitar debug token ou bypass como solução. |
| Ações de e-mail | Rotas register/continuar-por-email, post-verification/action e __/auth/action; headers específicos em firebase.json | Validar links de verificação/recuperação, retorno do navegador e proteção de tokens; nenhuma URL de destino livre. |
| Notificações | `push-notification-device.service.ts`, `src/assets/firebase-messaging-sw.js`, configuração webPush/VAPID | Suporte condicionado à capacidade; entrega nativa eventual deve respeitar vinculação, revogação, privacidade e destino canônicos. |
| Câmera e mídia | `camera-capture.service.ts`, `community-camera-capture.component.ts`, seletores Media | Gesto e permissão explícitos, sem áudio na captura fotográfica, cancelar pedidos tardios, preservar editor e confirmação manual. |
| Localização | `geolocation.service.ts` | Permissão explícita, precisão e política existentes; revogação e cancelamento testados. |
| Ambiente emulado | `firebase-environment.config.ts`, `environment.dev-emu.ts`, `firebase.json` | Endpoints loopback obrigatórios; sem fallback para cloud. Loopback do PC não deve ser presumido como loopback do Android. |
| Canal institucional | `platform-institutional-identity.generated.ts` (contatos vazios, status UNCONFIGURED) | Definir canal oficial e atendimento antes de distribuição. |
| Endpoint | `environment.prod.ts` contém apiEndpoint https://api.seuprojeto.com | Inventariar consumidores e comprovar configuração efetiva antes de release; não substituir por endpoint presumido nem concluir que todos os fluxos dependem dele. |

## 3. Decisão de origem ainda aberta

Avaliar com protótipo isolado e dados sintéticos duas alternativas, sem alterar a origem de produção:

- Carregamento da origem HTTPS institucional: preserva a origem web existente, mas depende da disponibilidade do site; demonstrar integridade do canal, comportamento offline, navegação externa controlada e compatibilidade de Auth/App Check.
- Empacotamento dos assets Angular em origem local segura: permite recursos locais versionados, mas exige comprovar roteamento SPA, contexto seguro, CORS, armazenamento, retorno de links e compatibilidade Firebase/App Check. Não usar permissões amplas de file://, acesso universal, mixed content, TLS ignorado ou domínios não autorizados.

A escolha deve ser registrada em decisão arquitetural posterior, baseada em evidência de ambos os contratos ou justificativa de inviabilidade. Não assumir equivalência entre WebView e Chrome do desktop. Se nenhuma alternativa mantiver as autoridades existentes, bloquear a distribuição.

## 4. Contrato mínimo do contêiner futuro

- Navegação e links: allowlist de origens e esquemas efetivamente necessários, tratar destinos externos em superfície adequada e rejeitar intent/URL arbitrária, redirecionamentos abertos e acesso não autorizado à bridge. Preservar parâmetros e fragmentos legítimos sem registrar tokens.
- Capacidade nativa: exposição mínima, tipada e limitada à origem confiável; Angular solicita somente capacidades autorizadas e recebe resultados/cancelamentos. Não transportar tokens administrativos, credenciais de serviço ou chaves privadas ao cliente. Não criar API paralela de autorização.
- Sessão: suspensão/retomada, destruição de processo, revogação e troca de conta devem reutilizar os orquestradores existentes. Nada de reativar publicação, câmera, microfone, geolocalização ou autorização por restauração automática de estado.
- Permissões e arquivos: testar negar, revogar, cancelar seletor, reabrir, mídia incompatível e resultado tardio; manter tratamento central de erros e limpeza de recursos. Não solicitar permissões fora do gesto e da finalidade correspondente.
- Notificações: capacidade ausente não bloqueia login ou uso da plataforma; eventual transporte nativo deve usar política de conteúdo/destino e registro de dispositivo existentes, sem expor conteúdo privado em tela bloqueada.
- Segurança de rede e armazenamento: TLS válido, sem cleartext em release; bridge mínima, armazenamento segregado, nenhum segredo no APK ou logs. Depuração e acesso a conteúdo local restritos conforme perfil de release.

## 5. Critérios objetivos para aceitar um futuro APK

| Gate | Evidência necessária | Estado inicial |
| --- | --- | --- |
| A — origem e compatibilidade | Decisão registrada; origem, roteamento, TLS, Auth/App Check, e-mail e persistência aprovados em ambiente controlado | Pendente |
| B — integração nativa | Matriz de aparelhos/versões de Android e WebView, teclado, safe areas, rotação, TalkBack, back, suspensão, morte de processo, câmera, localização e arquivo; permissões negativas | Pendente |
| C — segurança e isolamento | Negative controls de origem, bridge, sessão, logout, revogação, maioridade, regras, App Check e dados entre contas | Pendente |
| D — artefato | Build de SHA exato, identificação/versionamento aprovados, assinatura release verificada, SHA-256 publicado por canal autenticado, custódia e continuidade da chave, teste de instalação/atualização e recuperação | Pendente |
| E — distribuição | HTTPS institucional, confirmação de origem e assinatura, atualização autorizada, política de versão mínima com decisão backend, canal de suporte, verificação de desenvolvedor e requisitos legais/contratuais vigentes | Pendente |
| F — release | Gate de produção vigente, evidências nativas e Safari/WebKit conforme escopo de suporte, auditorias externas/operacionais e autorização expressa do proprietário | Pendente |

Registrar a revisão Android/OS, WebView, build, SHA, configuração, data, dados sintéticos e resultado de cada célula; não equiparar screenshots, testes Angular ou execução Chromium à certificação nativa. Evidência de falha não pode ser removida da matriz. Nenhum dado real de usuário deve ser necessário para os ensaios.

## 6. Execução local permitida neste recorte

No checkout existente, conferir branch e mudanças locais antes de sincronizar. Com main limpa, executar `git pull --ff-only origin main`, conferir `git rev-parse --short HEAD` e `git status --short`. Caso haja mudanças locais ou divergência, parar e preservar o trabalho; não usar reset/force. Opcionalmente executar `npm.cmd run test:ci` no ambiente já instalado; não conectar produção, não executar deploy, não instalar dependências nativas. O CI da revisão documental não substitui a certificação do binário.

## 7. Encerramento do escopo

A presente etapa entrega inventário, fronteira arquitetural, decisões ainda abertas e matriz de aceitação verificável. Não entrega APK, projeto Android, provedor de atestação, implementação de bridge, distribuição ou certificação nativa. Depois da validação documental, próxima prioridade: consolidação da preparação operacional e dos bloqueios de lançamento já registrados, sem reabrir refinamentos estéticos nem iniciar o protótipo nativo sem autorização. NO-GO mantido. O WebKit oficial permanece pendência independente.
