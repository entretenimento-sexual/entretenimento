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
