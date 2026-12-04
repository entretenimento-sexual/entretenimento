# Font Awesome: catálogo inicial reduzido

PERF-04.5: produção e dev-emu-chat-certification usam os estilos gerados em generated/vendor-css. Desenvolvimento comum mantém o catálogo completo. A lista mínima contém os 125 nomes certificados no workflow 47429605031; o gerador também conserva referências textuais atuais de src e ng-bootstrap. Não altera node_modules, fontes, utilitários, ordem da cascata ou regras complexas.

npm ci gera o catálogo; npm run build:safe, npm run build e npm run build:prod regeneram antes da compilação. Para ng build direto após editar templates, execute npm run css:catalog:generate. Novos nomes usados exclusivamente por composição dinâmica devem ser adicionados à lista mínima revisada. O Quality Gate rejeita referências literais removidas no bundle oficial e verifica as contribuições geradas. O monitoramento do DOM permanece na réplica CSS.

Fallback local: definir FONT_AWESOME_FULL_CATALOG=1 e executar npm run build:prod. A certificação oficial exige o catálogo reduzido. Remover a variável para voltar à configuração padrão. Cobertura limitada aos cenários testados; WebKit permanece pendente. Não altera budgets ou regras de negócio.
