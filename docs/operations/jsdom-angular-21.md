# Ambiente DOM dos testes Angular

A atualização conjunta de jsdom 26.1.0 para 29.1.1 e @types/jsdom 21.1.7
para 30.0.0 permite que ambos usem parse5 8.1.1 sem forçar resoluções fora
das faixas declaradas. São dependências de desenvolvimento. O Angular
permanece na linha 21. Para Node 22, usar pelo menos 22.13.0.

Na comparação local com o lock anterior, npm audit passou de sete para
quatro alertas altos. npm audit --omit=dev manteve zero. Os quatro altos
restantes envolvem beasties, css-select, htmlparser2 e domutils.
O Angular Build 21.2.34 fixa beasties 0.4.1. Evitar substituir manualmente
a cadeia de processamento de CSS sem validar a compilação de produção.

Validações isoladas em Node 24 com npm ci --ignore-scripts, npm ls
--package-lock-only --all, TypeScript e Vitest 4.1.12 com ambiente jsdom.
Dois cenários cobriram parsing HTML e um componente Angular com foco,
clique, signal e aria-pressed. A validação completa fica no Quality Gate.
Para desfazer apenas a atualização DOM, reverta este commit e rode npm ci.
