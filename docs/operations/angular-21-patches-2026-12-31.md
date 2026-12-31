# Manutenção do Angular 21 em 31/12/2026

Atualizamos as resoluções dentro das faixas existentes para manter os pacotes do framework em 21.2.28 e CLI/build em 21.2.34. O package.json permanece intacto. Devkit, schematics e yargs acompanham a CLI. O npm 11 exigiu também as entradas de @emnapi/core, runtime e wasi-threads para resolver a árvore de dependências do runtime WASM.

Validamos a árvore com `npm ls --package-lock-only --all` e simulamos a instalação com `npm ci --dry-run --ignore-scripts --no-audit --no-fund` nos npm 10.9.4 e 11.21.3. A compilação e os testes integrados dependem do CI. Para desfazer, reverta o commit desta manutenção e execute `npm ci` com os serviços locais parados.
