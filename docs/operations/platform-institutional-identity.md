# PREP-01.1 — Fundação da identidade institucional canônica

Fonte de verdade: `config/platform-institutional-identity.json`. A marca existente no título público, Entretenimento Sexual, é mantida provisoriamente, sem aprovação comercial, de domínio ou titularidade. URL legada preservada sem confirmar propriedade. Não houve compra, DNS, deploy ou alteração de identificadores Firebase.

O gerador projeta o nome e ativo no Angular e título, SEO, classificação 18+ e redes sociais no HTML estático. Logo, texto alternativo, título da aplicação e ambos os rodapés consomem a projeção. Copyright segue o ano corrente. Não há serviço remoto, chamada Firebase, listener, Observable para valor estático ou nova dependência.

Alterar o JSON e executar `npm run institution:identity:build` e `npm run institution:identity:check`. A verificação integra test:ci, build:safe e validações local/staging/prod, sem reescrever arquivos. Testes cobrem consistência, idempotência, escape HTML, idade e limites de URL/caminho. Não editar manualmente a projeção nem o bloco HTML.

## Limites

Fundação nas superfícies de entrada, shell, rodapés e metadados estáticos; não equivale a inventário exaustivo. Próximo bloco: inventariar e integrar demais consumidores, comunicação transacional e contatos aprovados. Não inventar endereços, operador jurídico, marca final ou versão legal. Confirmação de marca, domínio, contatos e provedor permanece no checklist pré-deploy. Status provisório não equivale a prontidão para lançamento; alteração do status exige decisão expressa e atualização do contrato. Preservar 18+, segurança e separação de ambientes. Firebase, OAuth, URLs de autenticação, Rules e documentos legais não foram alterados.

## PREP-01.2 — Cobertura e fronteira jurídica

O nome no meta description é composto a partir de displayName + descriptionSuffix. Os metadados gerados permanecem iguais nesta revisão, mas uma futura troca de nome não deixará o anterior nessa descrição. Fragmentos de apresentação não devem incorporar denominações comerciais independentes; keywords são termos de busca, não autoridade de nome.

A Central de Documentos Legais consome a identidade canônica na apresentação e no nome acessível de sua região principal, sem alterar conteúdo, versões, registros ou política de aceite. Os três documentos legais vigentes ainda contêm a denominação SEXO É O LIMITE. Preservados integralmente: não substituir automaticamente um nome em conteúdo versionado nem tratar uma marca provisória como identificação jurídica aprovada. Resolver essa divergência antes da release.

A inspeção dirigida de login, cadastro, recuperação, rodapé, notificações e worker não encontrou referências fixas adicionais nos arquivos examinados. A busca remota por código não retornou resultados confiáveis; não afirmar cobertura exaustiva. Execute `npm run institution:identity:audit` para inventário determinístico local de arquivos textuais em src e functions/src, com caminhos, linhas e categorias. Não emite conteúdo de linhas, não altera arquivos, não presume que toda ocorrência seja defeito. O relatório não é gate de ausência de referências até sua revisão; testes do inventário integram institution:identity:check. Identificadores técnicos e contratos de autenticação permanecem separados.

Próximo bloco: revisar o inventário completo e migrar ocorrências efetivamente institucionais, sem alterar as jurídicas ou técnicas indevidamente. Contatos, comunicação externa e marca definitiva dependem de informação e aprovação do operador.

## PREP-01.3 — Comunicação institucional e projeções privadas

Os canais de suporte, privacidade, denúncias, segurança, operações, remetente transacional e resposta transacional passam a integrar communication.channels na mesma fonte canônica. Estado UNCONFIGURED, todos null, sem endereço inventado. Rodapé público, rodapé autenticado e Central de Documentos Legais consomem a projeção única de contatos públicos; não exibem links ou seção vazia enquanto não houver aprovação. Remetente e reply-to nunca integram a projeção de contatos públicos. Não ativar envio, mudar templates do Firebase Auth, domínios autorizados, SMTP, contatos jurídicos ou rotas de denúncias existentes. A ativação futura exige confirmação de domínio, operador, caixas e destinatários responsáveis, revisão do contrato e testes de entrega; o gerador rejeita qualquer tentativa de ativar por edição isolada.

Web Push externo: preservar exatamente o título neutro Entretenimento e o corpo genérico Você tem uma nova notificação. O mesmo JSON gera as constantes do backend e um bloco delimitado no service worker, sem alterar regras de vínculo, deduplicação, destino ou logout. Não derivar o título de notificações visíveis na tela bloqueada da marca comercial adulta. Mudança de conteúdo neutro exige revisão de privacidade separada. O Firebase Auth e os provedores externos continuam dependentes de configuração autorizada no pré-deploy. Nenhum deploy.

O gerador compara conteúdo normalizado antes de gravar as quatro projeções e conserva CRLF em arquivos alterados com checkout CRLF. Teste de arquivo temporário comprova o no-op e preservação de terminações de linha. A validação também integra functions:prepare. Inventário local da PREP-01.2 reportou 2917 arquivos: 2 projeções e 3 documentos jurídicos, nenhuma referência não classificada dentro dos padrões examinados; não é auditoria exaustiva de contatos externos ou titularidade.

### PREP-01.3-A — Compatibilidade com lint das Functions

Quality Gate 47568968810 reprovou exclusivamente no lint por duas ocorrências de aspas duplas na projeção TypeScript do Web Push. Os 3576 testes Angular, 2223 testes Functions, build (2576276 bytes iniciais), testes de reconciliação e validação canônica passaram. Corrigir o gerador e a projeção para emitir literais com aspas simples; teste de regressão verifica escape e preservação de valores. Não alterar o ESLint, conteúdo do aviso, worker, regras, dependências ou configuração. Homologação condicionada ao novo Quality Gate.

## PREP-01.4 — Identidade visual canônica

A fonte JSON passa a conter visual.faviconPath, visual.browserTheme, visual.actionPalette e visual.logoLightFilter. O favicon raiz existente é declarado explicitamente no HTML; meta theme-color e paletas de ação claro/escuro são projetados sem alteração dos valores anteriores. O bloco do logotipo preserva o filtro claro atual. São seis projeções verificadas: HTML, Angular, Functions, service worker, variáveis CSS e CSS do logotipo. Nenhum novo arquivo binário, imagem, stylesheet carregado, dependência, listener ou requisição de configuração.

A autoridade visual não substitui a arquitetura semântica de temas: os overrides de alto contraste, foco, feedback, superfícies, tipografia, movimento reduzido, dimensões e demais estados continuam intactos. O gerador rejeita cores inválidas, caminhos remotos, filtros CSS arbitrários e contraste inferior a 4,5:1 entre texto de ação e fundo primário/hover (verificação matemática restrita a esses pares; não certifica acessibilidade global). Preserva as paletas atuais; valores calculados não equivalem à homologação visual real. O favicon publicado já existe em src/favicon.ico; não inventar ativo novo. A marca e a paleta permanecem provisórias. Não alterar documentos legais, mensagens privadas ou Firebase. A aprovação visual final da marca/domínio/ativos e a revisão de todos os estados permanecem no pré-deploy.

## PREP-01.5 — Homologação transversal e encerramento técnico (05/12/2026, horário de Brasília)

**Estado: PREP-01 encerrada no escopo de preparação técnica; NÃO é autorização de produção.** Revisão certificada: `447779c4353f3975b9682ecc99b68f07030d3bb6`. A homologação refere-se à infraestrutura canônica provisória e às superfícies efetivamente testadas; não à titularidade, marca comercial definitiva, operação dos contatos, adequação jurídica integral ou segurança global. Não reabrir esta frente sem necessidade material.

| Evidência | Resultado |
| --- | --- |
| [Quality Gate 47588748754](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748754) | success; 3576 testes Angular, 2223 Functions, 392 Rules, 101 reconciliação; lint e build aprovados |
| Validação local informada pelo operador | 15/15, changed=0, PLATFORM_INSTITUTIONAL_IDENTITY_VERIFIED, main limpa no commit 447779c43 |
| Projeções canônicas | 6/6 verificadas pelo check: HTML, Angular, Functions, worker, variáveis CSS e CSS do logotipo |
| [Discovery 47588748745](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748745) | success |
| [Community Discovery 47588748913](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748913) | success |
| [Community Page 47588748771](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748771) | success |
| [Community Mural 47588748738](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748738) | success |
| [Explore Social 47588748790](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748790) | success |
| [Registration 47588748727](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748727) | success |
| [Preferences 47588748748](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748748) | success |

Artefato Quality Gate 15961619978 (440201 bytes), SHA-256 conferido: `d1b8d9cf45a184e07c101a3abe6b45d2344b62f633353f23c1a6d300767a36a4`. Relatório angular-bundle-reconciliation.json: 2576276 bytes brutos iniciais, 624360 bytes estimados de transferência, 368601 bytes CSS conforme log, 23724 bytes abaixo da meta de 2600000 bytes; auditoria npm do frontend de produção sem achados. Sem novo orçamento ou flexibilização de checks.

Inventário: evidência local PREP-01.2 no commit 5af80732, 2917 arquivos, duas projeções e três documentos legais, zero REVIEW/ENVIRONMENT_REVIEW/TEST_FIXTURE. Não é nova execução do inventário no commit final nem prova de ausência universal de referências. Os testes de inventário e consistência permanecem no check. O título neutro do Web Push foi deliberadamente separado do nome comercial. Nenhum endereço aprovado ou contato ativo. Os quatro pares de ação preservam contraste calculado >=4,5:1; não equivale a certificação de acessibilidade global.

**Pendências independentes:** migração oficial [47588748736](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748736), quatro jobs aprovados e WebKit reprovado por seis pageerrors unsupported-signature; cancelamento funcional 2/2, zero tentativas de transporte após cancelamento, observação de 5000 ms. Chat oficial [47588748779](https://github.com/entretenimento-sexual/entretenimento/actions/runs/47588748779): estado agregado in_progress na coleta; job WebKit reprovado por 24 pageerrors unsupported-signature, histórico de 181 mensagens recuperado. Não declarar certificação oficial integral, não ativar V2 nem reabrir investigação experimental sem hipótese material. A pendência continua no checklist de release.

**Bloqueios de release preservados:** operador jurídico e dados públicos aprovados; marca neutra definitiva, titularidade e domínio verificado; revisão dos três documentos legais que ainda usam SEXO É O LIMITE, versionamento e avaliação de reaceite; canais reais de suporte, privacidade, denúncias, segurança e operações, remetente e reply-to; configuração e homologação de Google OAuth, Firebase Auth, e-mail, App Check e Web Push no host aprovado; revisão de termos de provedores, privacidade cadastral e auditoria LIVE conforme orçamento e autorização. Não inventar contato, não mudar versões legais, não adquirir domínio, não executar deploy. Referência: [checklist pré-deploy](production-release-deferred-audit-checklist.md).

**Próxima prioridade exclusiva: PREP-02 — Segurança, privacidade e proteção de menores (P0).** Retomar a frente 3 do [roteiro de preparação](../production-preparation-phase.md), verificando a autoridade de elegibilidade etária no backend e nas Rules, as superfícies de exposição e revogação de acesso e os fluxos de denúncia, antes de mudanças. Priorizar lacunas demonstráveis, testes negativos em emulador e integração com a arquitetura existente. Não criar novos mecanismos concorrentes nem reduzir proteções. Esta homologação é documental, sem mudança de runtime, dependências, Rules, dados ou ambientes.
