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
