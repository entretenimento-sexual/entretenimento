# Manutenção das dependências de desenvolvimento do Angular

Base 86ca1d21e. Os intervalos e overrides do package.json permanecem intactos.
O lock da raiz atualiza rimraf para 6.1.7 e sua cadeia de glob, Hono para
4.13.28, @isaacs/nonrecursive-glob-match para 1.1.15, quatro cópias de semver
6 para 6.3.2, o Express interno do Firebase CLI para 4.22.3 e qs da raiz
para 6.16.3. Essa versão de Express permite resolver qs na linha 6.16.
O Express 5 e o Firebase CLI continuam nas versões anteriores.

Em auditorias simultâneas com npm audit, os alertas da raiz passaram de 40
para 35. Saíram quatro moderados e um baixo, associados a Express, qs, rimraf,
@isaacs/nonrecursive-glob-match e Hono. Restam 31 moderados e quatro altos.
A cadeia de beasties permanece limitada pelas versões do Angular Build 21.
Com npm audit --omit=dev o resultado foi zero. Essas contagens dependem dos
avisos disponíveis no registro. As Functions não foram alteradas.

Verificações locais em Linux com Node 24 e npm 10.9.4 e 11.21.3 incluíram
npm ci --ignore-scripts, teste de remoção de diretório temporário, padrões
de arquivos, consulta aninhada no Express 4 do CLI, rota Hono, comparação
de versões e dois testes Vitest de DOM e de foco e atualização de aria-pressed
por signal Angular. Também passaram os seletores de foto e comunidade em um Firestore Emulator
descartável com Admin SDK e a nova árvore da CLI, sem validar as regras
de acesso nesse ensaio isolado. O CI cobre o postinstall e a suíte completa.
Para desfazer, reverta este commit e rode npm ci com os serviços locais parados.
