# Auditoria de dependências de 31/12/2026

Base 3b0cfe64f. Atualizamos os overrides existentes de grpc-js e tar na raiz e glob em Functions. Os locks incorporam também js-yaml nas duas árvores, ws, http-cache-semantics e parse5 na linha 8 da raiz. Mantivemos a classificação anterior das dependências do Firebase CLI. Uma regeneração ampla com npm 10 reclassificou a CLI de dev para devOptional e apontou 12 alertas com --omit=dev. Reavalie essa diferença se regenerar o lock ou usar a CLI em produção.

Amostras de npm audit com npm 11 antes e depois, sujeitas a mudanças no registro.

| Escopo | Total | Altos | Moderados | Baixos |
|---|---|---|---|---|
| Raiz | 51 → 43 | 11 → 7 | 34 → 35 | 6 → 1 |
| Functions | 23 → 2 | 1 → 0 | 2 → 2 | 20 → 0 |

Sem críticos. Com npm audit --omit=dev, ambas passaram de quatro baixos para zero. Isso descreve a árvore registrada e não certifica o ambiente implantado. A raiz passou a listar @google-cloud/firestore via google-gax como moderado. Verificar a cadeia antes de migrar firebase-admin.

Os sete altos restantes envolvem parse5 7 em jsdom e @types/jsdom, e domutils 3 na cadeia de beasties. As versões corrigidas indicadas estão fora das faixas atuais. Evitar substituição forçada entre versões principais. Validar os consumidores com testes DOM e compilação de produção. Functions mantém dois moderados em firebase-functions-test e ts-deepmerge.

Em cada diretório rodamos npm ls --package-lock-only --all e npm ci --dry-run --ignore-scripts --no-audit --no-fund com instalação simulada nos npm 10.9.4 e 11.21.3. Conferir CI antes da homologação. Para reverter, reverta este commit e rode npm ci em cada diretório com os serviços locais parados. Isso reintroduz as versões anteriores.
