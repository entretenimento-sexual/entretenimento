# Font Awesome: catálogo inicial reduzido

PERF-04.5: produção e dev-emu-chat-certification usam os estilos gerados em generated/vendor-css. Desenvolvimento comum mantém o catálogo completo. A lista mínima contém os 125 nomes certificados no workflow 47429605031; o gerador também conserva referências textuais atuais de src e ng-bootstrap. Não altera node_modules, fontes, utilitários, ordem da cascata ou regras complexas.

npm ci gera o catálogo; npm run build:safe, npm run build e npm run build:prod regeneram antes da compilação. Para ng build direto após editar templates, execute npm run css:catalog:generate. Novos nomes usados exclusivamente por composição dinâmica devem ser adicionados à lista mínima revisada. O Quality Gate rejeita referências literais removidas no bundle oficial e verifica as contribuições geradas. O monitoramento do DOM permanece na réplica CSS.

Fallback local: definir FONT_AWESOME_FULL_CATALOG=1 e executar npm run build:prod. A certificação oficial exige o catálogo reduzido. Remover a variável para voltar à configuração padrão. Cobertura limitada aos cenários testados; WebKit permanece pendente. Não altera budgets ou regras de negócio.

## Bootstrap: catálogo utilitário certificado (PERF-04.8)

As mesmas configurações produtivas e de certificação usam generated/vendor-css/bootstrap.css. O conjunto de remoções é fixado pelo SHA-256 dos 1.237 nomes certificados no workflow 47523147971 (artefato 15934147880), com Bootstrap 5.3.8. São preservadas as 17 classes certificadas, incluindo p-1 observada apenas no artefato compilado, e quaisquer novas referências textuais. Alteração da versão do Bootstrap ou do conjunto certificado exige revisão. O verificador canônico rejeita referências removidas nos arquivos JS/HTML compilados. Não altera fontes, componentes, ordem dos estilos ou budgets.

Fallback explícito: BOOTSTRAP_FULL_CATALOG=1 com npm run build:prod. Remover a variável e regenerar para retornar ao reduzido. A certificação canônica exige o reduzido. O controle positivo e a paridade responsiva foram aprovados; os fluxos naturais do Chat não encontraram utilitários selecionados. Perfis próximos e demais rotas continuam exigindo revisão visual conforme necessidade. WebKit permanece pendente. Não constitui autorização de deploy.
