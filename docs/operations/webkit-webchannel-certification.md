# Certificação WebKit e comparação histórica

Em 3d282c26a, o chat e as duas variantes WebKit do Pending Read usaram
Playwright 1.66.1 e WebKit 27.2 (v2413). A comparação registrou erros
de página em 16 de 32 casos com 1.56.1 e 1.65.1, e em zero com 1.66.1.
Consulte [chat](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53052412880),
[leitura](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53052412881)
e [comparação](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53052412803).

WebKit WebChannel Certification executa a versão operacional 1.66.1.
WebKit Playwright Historical Comparison executa 1.56.1 e 1.65.1.
Os dois workflows rodam nos mesmos pushes relevantes da main e podem
ser iniciados manualmente. Cada um reporta sua própria conclusão.
Uma falha histórica permanece vermelha no GitHub e pode afetar o estado
agregado do commit. Nenhuma regra de proteção foi alterada.

Ambos chamam webkit-webchannel-runner.yml com as mesmas oito etapas,
controles de erro, Firebase local e artefatos por SHA e versão.
Para promover outra versão, conferir primeiro chat e Pending Read,
ajustar os dois chamadores e comparar as evidências no mesmo SHA.
Validar os três YAML com actionlint e conferir as três execuções no CI.
Para reverter a separação, reverta este commit na main.
