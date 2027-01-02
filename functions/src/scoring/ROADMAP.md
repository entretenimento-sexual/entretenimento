# Roadmap de scoring, descoberta e impulsionamento

Este é o plano de trabalho do domínio. O [inventário técnico](README.md)
registra fórmulas, autoridades, contratos e evidências. Acompanhar uma
prioridade por vez. Para encerrar uma fase, registrar o commit avaliado,
os testes e resultados, os riscos residuais e a decisão de reversão.
Uma simulação aprovada permite avançar no desenvolvimento. A promoção
produtiva exige decisão explícita e evidência do consumidor real.

## Ponto de retomada

- [x] R1.6.37 no emulador. O [Quality Gate de 78208636](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50809652501)
  confirmou 333 referências, duas correções e zero reescritas na repetição.
- [x] R1.6.38 no [Quality Gate de dab9d6fa](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50815941936).
  Uma partição corrigida, duas observações externas, uma reentrega e projeção
  parcial bloqueada. Totais de 337 históricos, 206 elegíveis e 231 vínculos.
- [x] R1.6.39 no [Quality Gate de 25d47b56](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50819962532).
  Dois índices restaurados, zero reescritas na repetição e totais preservados.
- [x] R1.6.40 no [Quality Gate de df747497](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50822689886).
  Uma referência ausente, uma excedente e duas contagens corrigidas, sem reescritas na repetição.
- [x] R1.6.41 no [Quality Gate de c075516c](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50825563710).
  Duas passagens de 492 evidências em 35 etapas, sem reescritas individuais na repetição.
- [x] R1.6.42 no [Quality Gate de aa78eddc](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50839350347).
  Duas retomadas, 129 temporários removidos e totais preservados de 337/206/231.
- [x] R1.6.43 no [Quality Gate de fa3ead9e](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50855520354). Confirmadas no [ensaio de alcance](../../../scripts/tests/eligible-reach-transaction.e2e.mjs)
  a revogação individual, a reconstrução com 337/205/229 e a restauração
  com 337/206/231.
- [x] R1.6.44 no [Quality Gate de 0e0165ab](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50862527276). Confirmadas revogação anterior à primeira evidência, rejeição
  de eventos atrasados, crédito único após liberação e totais 338/206/231.
- [x] R1.6.45. Retirada coordenada em foto e vídeo, reconstrução
  com 339/206/231 e restauração para 339/207/233.
  [Quality Gate a1a8653c](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50869917113).
- [x] R1.6.46 no [Quality Gate de fc496cbf](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50877167926).
  Nove cenários sem retentativas, duas referências inválidas rejeitadas e 340/207/233.
- [x] R1.6.47 no [Quality Gate de fb435ba8](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50883078740/job/157059496990).
  Duas retomadas, 129 temporários removidos, 3.700 ms no cenário com
  inatividade simulada e auditoria de origem 340/207/233. R1.6 encerrada
  para desenvolvimento em OBSERVE_ONLY. Sem autorização de produção.
- [x] R1.7.1. [Quality Gate de c2d3913a](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50888642915/job/157078819026)
  aprovou o inventário dos 23 módulos e dos cinco adaptadores.
- [x] R1.7.2. [Quality Gate de fa4c3ab1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50893385829).
  Confirmados dois consumidores diretos da audiência de fotos. Referências
  regionais limitadas ao seed e ao leitor na busca literal.
- [x] R1.7.3. A [auditoria de 39c96791](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50910902938)
  confirmou zero consumidores. O Quality Gate agregado reprovou o adaptador
  órfão. A R1.7.4 corrige essa pendência sem dispensar a auditoria.
- [x] R1.7.4. [Quality Gate de 1e6362f4](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50915391113)
  aprovado após a retirada do adaptador de audiência de foto, sem Functions órfãs.
- [x] R1.7.5. [Quality Gate de f54f4bb2](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50925970148)
  confirmou os dois importadores da tendência em OBSERVE_ONLY e a ausência de órfãos.
- [x] R1.7.6. [Quality Gate de 3fc6ece9](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50930726071)
  confirmou a migração conjunta de audiência e retenção de vídeo.
- [x] R1.7.7. [Quality Gate de 02d28e0c](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50934820884)
  confirmou os treze vínculos de engajamento e a retirada dos cinco adaptadores de mídia.
- [x] R1.7.8. [Quality Gate de a47c0841](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50939109035)
  aprovou as sete fronteiras de perfil e os testes da rejeição no cliente.
- [x] R1.7.9. [Quality Gate de 42a3a0e1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50951178974)
  confirmou um incompatível nas cinco consultas, dois cursores válidos,
  dez verificações de bloqueio e duas gravações de visita negadas.
- [x] R1.7.10. [Quality Gate de 439ba8b1](https://github.com/entretenimento-sexual/entretenimento/actions/runs/50960723772)
  confirmou zero incompatíveis nas quatro consultas de descoberta, uma
  referência incompatível na hidratação e os dois cursores válidos.
- [x] R1.7.11. O [inventário de 73bcd254](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51005457469)
  encontrou sete importadores da fronteira de leitura. Quatro usam UIDs
  para consultas de usuários, visibilidade de mídia, amizades e Descoberta.
- [x] R1.7.12. [Quality Gate de b0f438ab](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51018802093)
  aprovado para a separação entre recomendações de amigos e Visitados.
- [x] R1.7.13. [Quality Gate de 281b03a5](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51039277090)
  confirmou a troca de revisão com seletor atrasado e 3.970 testes Angular.
- [x] R1.7.14. O [Quality Gate de 8008403d](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51049568958)
  confirmou a reentrada após bloqueio recebido durante a ausência.
  A cada montagem ou troca de conta, após a confirmação dos bloqueios próprios,
  limpar o feed NgRx e invalidar as páginas do visitante antes da leitura
  pelo servidor. A lista própria vazia não confirma os bloqueios recebidos.
  O reducer ignora páginas de cache, inclusive em paginação. A consulta pode
  demorar mais a aparecer. Preservar a deduplicação e o controle de geração.
  O ensaio usa fachada, efeito e reducer com respostas controladas. Não cobre
  uma aba mantida aberta sem remontagem. Restaurar os dois componentes e
  testes de 281b03a5 reabriria a possibilidade de exibir cartões desatualizados.
- [x] R1.7.15. O [Quality Gate de e8e6ea23](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51061068413)
  confirmou que a primeira página e as seguintes fazem apenas
  a leitura do servidor, sem consultar ou gravar páginas locais. Retirados
  o prazo de validade, a chave por cursor, o tipo de página persistida e
  a opção bypassCache das ações, da fachada, do efeito e do repositório.
  O estado NgRx continua em memória. O reducer recusa mensagens antigas de
  cache. A geração por visitante cancela respostas atrasadas e a limpeza
  pelo prefixo v6 elimina resíduos de versões anteriores na reentrada.
  Manter essa limpeza até confirmar a retirada dos clientes que escreviam
  v6 e a expiração ou limpeza de todas as páginas antigas. A chave de
  consulta, a deduplicação de requisições e o histórico seguem independentes.
  Reverter o conjunto da R1.7.15 para 8008403d restauraria a persistência.
- [x] R1.7.15.1. [Firefox em três abas aprovado em 0c7f0661](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51070574808/job/157689808376).
  [Duas execuções](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51061068315)
  excederam 60 segundos aguardando o título. Na ausência de uma primeira
  decisão de visibilidade, substituir a assinatura uma vez após 15 segundos.
  Após 45 segundos totais sem resultado, apresentar o erro com nova tentativa.
  Uma negativa continua válida e uma confirmação continua sujeita a revogação.
  A espera do navegador e as políticas de acesso permanecem inalteradas.
  Para reverter, restaurar o componente e seu teste de e8e6ea23.
- [x] R1.7.16. [Quality Gate de d60f33a2](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51082465988)
  aprovado para a revalidação de uma aba mantida aberta.
  Ao ocultar o documento, suspender a consulta, cancelar a página em curso e
  esvaziar os cartões. Após 100 ms visíveis, retomar a admissão da primeira
  página com a sessão vigente e bloqueios reconfirmados. A entrada visível
  inicial continua imediata. Uma busca ativa preserva o termo na mesma sessão
  e usa a geração atual para rejeitar respostas antigas. Não há polling.
  O teste integrado Angular simula o evento e exige uma leitura de página
  por retorno estável. Busca e hidratações contextuais são consultas distintas.
  Para reverter, restaurar fachada, repositório e testes de 0c7f0661.
- [x] R1.7.16.1. [Firefox aprovado em 72d891af](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51090406529/job/157758641244) com título em 2,04 s.
  No [Firefox de d60f33a2](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51082465979/job/157730928285)
  a aba B reconciliou o acesso, mas não chegou a consultar o perfil.
  Testar a hipótese de contenção HTTP entre três abas com long polling
  de até 5 s por resposta ociosa apenas no emulador Firestore local.
  Medir da navegação ao título em concurrency-samples.json. Preservar
  a confirmação bilateral, os limites de 15/45 s e o teste de 60 s.
  Para reverter, restaurar configuração, provider, teste e medição de d60f33a2.
- [x] R1.7.17. [Três réplicas Chromium de f0788966](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51115393239)
  confirmaram com navegador e emuladores o retorno à mesma aba
  após bloqueio recebido, incluindo a contagem de chamadas, o perfil de
  controle, a ausência de reaparição e o comportamento sob falha de rede.
  Nas três réplicas Chromium, abrir um navegador com interface no Xvfb,
  alternar abas reais e comprovar que o mesmo componente permanece montado.
  Registrar em discovery-foreground.json as leituras da primeira página,
  a interrupção seletiva da conexão e a recuperação pelo botão de nova
  tentativa. O bloqueio parte da outra conta via callable no emulador.
  Para reverter, restaurar o script e o workflow de 72d891af em conjunto
  com a retirada do driver isolado e do módulo do ensaio.
- [x] R1.7.18. [Auditoria de saída](AUTHORITIES.md#r1718--auditoria-de-saída)
  sobre f0788966. O aceite para desenvolvimento depende do Quality Gate
  desta revisão. Preservar a auditoria de reexportações e dos sete leitores.
- [x] R2.1. [Quality Gate de 4fd77e0f](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51131558981).
  [Ensaio de comentário em foto do mural](README.md#r21--comentário-em-foto-do-mural)
  em OBSERVE_ONLY. Conferir o registro SCORING-R2.1 no Quality Gate.
  Identificar origem, chave de deduplicação, projeções e consumidores.
  Exigir o mesmo resultado após reentrega e verificar moderação, bloqueio
  e restauração antes de propor qualquer alteração de pesos.
- [x] R2.2. [Reentrega concorrente no emulador](README.md#r22--reentrega-concorrente-no-emulador).
  Medir quatro invocações do gatilho sobre a mesma transição
  e comparar com contabilização idempotente em observação. Separar
  atividade histórica de crédito elegível após moderação.
  Certificação em 25/12/2026: Quality Gate do commit 5053ad54, execução
  51833359894, job 160247071046, etapa Community and notification E2E.
  SCORING-R2.2: concurrent=4, triggerExtra=4, historical=1; dez checkpoints
  de elegibilidade aprovados, sem alteração nos replays. O controle expõe
  duplicação potencial do gatilho atual, não sua frequência em produção.
  Recibo experimental isolado; manter OBSERVE_ONLY, sem promoção produtiva.
  Evidência: https://github.com/entretenimento-sexual/entretenimento/actions/runs/51833359894/job/160247071046
  Reversão documental: restaurar este recorte e a prioridade anterior.
- [x] R2.3. No emulador, em OBSERVE_ONLY. Relacionar comentários distintos à projeção, inclusive em
  entregas atrasadas e fora de ordem. Conferir cada origem após moderação,
  sem deduzir identidade do saldo agregado.
  - [x] R2.3.1. [Identidade de comentários distintos](README.md#r231--identidade-de-comentários-distintos):
    três origens reais do mesmo participante, replay da segunda após a
    terceira, sem quarto comentário. Certificado no commit 98e3221c:
    [Quality Gate 51860639899](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51860639899/job/160334563947).
    Registro: origins=3, actors=1, replay=1, operationalCount=3,
    projectedCount=3, historicalReplayCount=2; quatro workflows aprovados.
  - [x] R2.3.2. [Entregas distintas, concorrência e moderação](README.md#r232--entregas-distintas-concorrência-e-moderação).
    Certificado no commit fe1f7d18, [Quality Gate 51890669141](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51890669141/job/160431124610).
    Quatro lotes concorrentes, uma alteração, histórico 3, elegíveis 2,
    indicadores [1,0,1], contador projetado 2; quatro workflows aprovados.
    Não correlaciona automaticamente eventos anônimos.
  - [x] R2.3.3. [Identificação a partir da origem operacional](README.md#r233--identificação-a-partir-da-origem-operacional).
    Resolver identidade pelos caminhos e recibos existentes, observados
    no emulador antes das criações. Não ativar consumidor produtivo.
    Ensaio aprovado em bfaf1a19 (observed=3, resolved=3, modifiedByModeration=1;
    identidade independente da projeção), mas o
    [Quality Gate 51922880242](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51922880242/job/160534084031)
    reprovou em max-len de Functions. R2.3.3.1 certificada no commit 35be7ba5,
    [Quality Gate 51925855576](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51925855576/job/160543549579):
    lint e ensaio recuperados, três workflows aplicáveis aprovados.
  - [x] R2.3.4. [Recuperação pela auditoria após expiração do recibo](README.md#r234--recuperação-pela-auditoria-após-expiração-do-recibo).
    Preservar histórico e revogação após perda simulada do recibo e do
    ledger experimental. [Quality Gate de e88060c6](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51929519903/job/160555121918)
    confirmou três origens recuperadas, duas elegíveis e nenhuma reescrita.
    Quatro workflows aprovados.
  - [x] R2.3.5. Reconstrução paginada por publicação em OBSERVE_ONLY.
    No emulador, um único processo percorre três comentários conhecidos
    por ID em páginas de dois. O cursor só avança após a transação.
    Interromper entre a gravação e o cursor exige repetir a página sem
    recreditar origens. Esperar páginas [2,2,1], alterações [2,0,1],
    histórico 3 e elegíveis 2 no registro SCORING-R2.3.5 do Quality Gate.
    Medir documentos solicitados por página, incluindo cursor e tentativas
    transacionais (até 16 por tentativa mais cursor e até dois resultados).
    O teste exclui leituras de verificação e a consulta final do cursor.
    Não mede cobrança, carga real ou alterações concorrentes na partição.
    Reutiliza o processamento da R2.3.4 e guarda o cursor apenas no emulador.
    Reverter o recorte R2.3.5 do ensaio e deste roteiro para e88060c6,
    preservando o registro de certificação anterior.
    [Quality Gate de 5edda69b](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51932737841/job/160565235295)
    confirmou leituras [19,19,15], alterações [2,0,1] e totais 3/2.
  - [x] R2.3.6. No emulador, entre duas páginas, criar um comentário
    e moderar outro em paralelo, ambos antes ou no cursor. O saldo de
    dois elegíveis encobre duas identidades desatualizadas na primeira
    passagem. Reconciliar por auditoria em nova leitura paginada da mesma
    publicação já estável. Exigir quatro históricos, dois elegíveis,
    duas correções individuais e zero alterações na repetição.
    Cada nova passagem lê duas páginas de dois e uma vazia. O custo
    cresce com a publicação. Ensaio em OBSERVE_ONLY, sem varredura
    produtiva ou garantia sob escrita contínua.
    Reverter só R2.3.6 no ensaio e roteiro para 5edda69b.
    [Quality Gate de 09bb6fbd](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51935857200)
    confirmou duas correções, zero na repetição e totais 4/2. Quatro
    workflows aprovados após [reexecução do Firefox](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51935857185/job/160583923253).
    A causa do timeout de navegação permanece inconclusiva.
  - [x] R2.3.7. Reconstrução limitada durante alternância de bloqueio.
    Em OBSERVE_ONLY no emulador, variar um bloqueio após cada página
    e comparar a versão com a leitura anterior. Mesmo quando o estado
    inicial retorna, qualquer mudança observada invalida a passagem.
    Limitar cada chamada a duas passagens de três páginas, duas tentativas
    por transação e 218 leituras lógicas estimadas no máximo, incluindo
    sondagens e cursor. Excluir verificações externas e custos de cobrança.
    Exigir pendência após seis mudanças, retomada desde o início com
    zero elegíveis sob bloqueio estável, dois após liberação e nenhuma
    alteração na repetição. [Quality Gate de ed153e78](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51941528665/job/160592966509)
    aprovado com os quatro workflows. Houve pendência após seis mudanças
    e 86 leituras estimadas. A retomada estável usou 43 por chamada.
    O ensaio usa quatro origens fixas e uma dependência monitorada.
    Alterações entre sondagens podem escapar. Sem garantia de consistência
    global, carga real, ativação produtiva ou mudança de pesos.
    Reverter o recorte R2.3.7 para 09bb6fbd e manter o aceite anterior.
  - [x] R2.3.8. Bloqueio transitório entre leituras externas no emulador.
    A transação pode ver o bloqueio e retirar crédito mesmo com ausência
    nas duas sondagens. Comparar a versão já lida na tentativa efetivada
    com as sondagens e repetir a passagem se houver divergência.
    Exigir revogação inicial, convergência em seis páginas e zero mudanças
    na repetição de três páginas. Sem leitura adicional no processamento.
    A verificação direta do recibo é exclusiva do teste. Escopo limitado
    a um sentido de bloqueio, quatro origens fixas e OBSERVE_ONLY.
    Não detecta eventos ausentes de todas as leituras.
    Reverter apenas R2.3.8 para ed153e78 e preservar a certificação anterior.
    [Quality Gate de 812ba1d4](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51944968260/job/160603753579)
    confirmou duas alterações em seis páginas e zero na repetição estável.
  - [x] R2.3.9. [Auditoria de encerramento](README.md#r239--auditoria-de-encerramento).
    Aceite experimental restrito às origens e cenários verificados.
- [x] R2.4.13 — Validação isolada da deduplicação por versão em
  OBSERVE_ONLY. Ver [auditoria de prontidão](README.md#r2413).
  O gatilho registrado ainda duplica incrementos no controle.
- [x] R2.5 — Gatilho integrado no emulador em d325c657, sem ativação real.
- [x] R2.6 — Dez etapas da foto do mural em 283a7af5, sem duplicações.
- [x] R2.6.1 — Oito combinações de fontes certificadas em c2af2dda.
- [x] R2.6.2 — 64 transições certificadas em eaef8213.
- [x] R2.6.3 — 16 casos de isolamento certificados em a973c2f0.
- [x] R2.6.4 — Concorrência e isolamento certificados no emulador em 312135e7.
- [x] R2.6.5 — Isolamento sob desbloqueio parcial certificado em 76ac2094.
- [x] R2.6.6 — Bloqueio bilateral automático certificado em 1b77ce7e.
- [x] R2.6.7 — Revalidação após desbloqueio certificada em 5f579f3c.
- [x] R2.6.8 — [Auditoria do crédito de autoria](README.md#r268).
  Aceite experimental em OBSERVE_ONLY. Naquele marco, R2 seguia aberta.
- [x] R2.7 — Política incremental em OBSERVE_ONLY. O [Quality Gate de 4d0f3ada](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52281105751/job/161681343753)
  confirmou oito combinações, 64 transições e controle histórico de seis pontos.
- [x] R2.30 — [Auditoria da manutenção de autoria](README.md#r230).
  Fechar a sequência de recuperação e paginação em ambiente de teste.
  Na R2.30, a fase permaneceu aberta. O crédito continua fora da pontuação publicada.
- [x] R3.10 — [Custo de leitura da reconstrução](README.md#r310).
- [x] R3.11.1 — [Compatibilidade com o SDK do cliente](README.md#r3111).
- [x] R3.11 — [Leitor comum de fotos e vídeos](README.md#r311).
- [x] R3.9.1 — [Evitar que o resumo intercepte o clique no perfil](README.md#r391).
- [x] R3.9 — [Interromper reconstruções obsoletas](README.md#r39).
- [x] R3.8 — [Impedir publicação de histórico alterado](README.md#r38).
- [x] R3.7 — [Leitura paginada da fonte persistida](README.md#r37).
- [x] R3.6 — [Reconstrução paginada após moderação antiga](README.md#r36).
- [x] R3.5 — [Moderação e preservação da idade dos comentários](README.md#r35).
- [x] R3.4.1 — [Certificar navegação entre abas no Firefox](README.md#r341).
- [x] R3.4 — [Reentrega de comentários após esfriamento](README.md#r34).
- [x] R3.3 — [Concorrência entre esfriamento e interação](README.md#r33).
- [x] R3.2 — [Ordenação persistida e atualização seletiva de fotos](README.md#r32).
- [x] R3.1 — [Disputa temporal entre duas fotos](README.md#r31).
- [x] R2.42 — [Aviso privado em duas sessões](README.md#r242).
- [x] R2.41 — [Revalidar a conversa por aviso privado](README.md#r241).
- [x] R2.40.1 — [Recuperar certificação visual e conferir Firefox](README.md#r2401).
- [x] R2.40 — [Revalidar conversa aberta após bloqueio próprio](README.md#r240).
- [x] R2.39 — [Revalidar comentários ao retomar o modo detalhado](README.md#r239).
- [x] R2.38 — [Isolar comentários na troca de comunidade](README.md#r238).
- [x] R2.37 — [Respeitar a permissão de leitura no painel de comentários](README.md#r237).
- [x] R2.36 — [Comparar Mural e Fotos durante bloqueios nos dois sentidos](README.md#r236).
- [x] R2.35 — [Descartar exclusão atrasada de item ativo](README.md#r235).
- [x] R2.34 — [Impedir regressão da contagem após moderação](README.md#r234).
- [x] R2.33 — [Entrega em duas sessões](README.md#r233) com o SDK cliente no emulador.
- [x] R2.32 — [Contador e fechamento do painel após moderação](README.md#r232).
- [x] R2.31 — [Validar as duas vistas do mural](README.md#r231). Rastrear um comentário em foto de comunidade até os
  consumidores do perfil, da mídia, da publicação e da comunidade.
  Registrar por domínio o efeito esperado e observado, inclusive zero,
  com repetição, moderação, bloqueio e restauração.
- [ ] Manter o WebKit oficial como pendência de lançamento conforme a
  [decisão de certificação](../../../docs/operations/webkit-native-integrated-certification.md).

## Regras de integração

O backend é responsável pela pontuação global. O cliente apresenta
projeções sanitizadas e calcula apenas afinidade contextual permitida.
Não confundir ordenação local de uma página com ordenação global.
Privacidade, maioridade, consentimento, bloqueios, moderação, elegibilidade
de conta e compatibilidade obrigatória prevalecem inclusive no patrocínio.
Revalidar acesso na entrega e no consumo. Em dúvida, negar a exposição.
Não permitir enumeração de perfis nem expor preferências íntimas de terceiros.

Preservar os mecanismos existentes em OBSERVE_ONLY até aprovação específica.
Mudanças de organização, fórmula, pesos e ativação devem ser rastreáveis
separadamente. Manter uma autoridade de escrita por decisão. A gestão
administrativa usa os mesmos comandos e validações do produto.

## Decisões de produto aprovadas em 25/12/2026

Diretrizes para desenvolvimento, não autorização de ativação produtiva.
Preservar OBSERVE_ONLY e os critérios de saída das fases existentes.

- R2: separar mérito orgânico global, relevância contextual individual e
  distribuição de exposição. Fotos, vídeos e contribuições comunitárias
  devem influenciar o perfil por composição normalizada, sem crédito
  duplicado, autointeração ou bônus permanente por pagamento.
- R3: preservar contadores históricos, esfriar contribuições estagnadas e
  permitir recuperação por atividade legítima; limitar saturação.
- R4: avaliar a fonte canônica de visitas privadas já existente como sinal
  complementar de interesse por gênero entre candidatos elegíveis.
  Reservar na simulação até 5% do peso total da ordenação personalizada
  para o conjunto de sinais de visitas. Começar pela redescoberta ocasional
  de perfis visitados e avaliar afinidade por características depois.
  Usar peso zero sem autorização ou evidência suficiente. Centralizar
  o teto em política versionada e reversível. Oferecer controle único
  nas configurações, sem perguntas por visita. Manter o score interno.
  Preferências declaradas e compatibilidade bilateral prevalecem. Não
  inferir orientação sexual nem alterar preferências automaticamente.
  Exigir consentimento apropriado, minimização, retenção e descarte,
  isolamento por usuário, desativação e redefinição da personalização.
  Limitar visitas repetidas, exigir evidência suficiente, aplicar decaimento,
  preservar diversidade e medir ciclos de autorreforço da exposição.
  Não criar histórico concorrente nem expor sinais íntimos a terceiros.
  Outros atributos comportamentais dependem de avaliação específica.
- R5: impulsionamento compra exposição identificada, não reputação,
  compatibilidade ou mérito orgânico; preservar elegibilidade.
- R6: consolidar catálogo canônico e versionado de critérios, finalidade,
  autoridade, consumidores, pesos, habilitação, limites, meia-vida,
  evidência mínima, antifraude, vigência, simulação e reversão. Novas
  fórmulas exigem revisão de código; parâmetros exigem validação no backend.
  Percentuais ilustrativos de personalização não são padrões aprovados.
- Governança transversal: documentar decisões e intervenções junto ao código
  no mesmo commit, com justificativa, contratos, privacidade, segurança,
  custo, testes, evidências de CI, riscos residuais e reversão. Atualizar
  documentação existente, sem duplicar autoridades. Registrar resultados
  de CI após execução, sem antecipar aprovação.

[Preparação da R4 — fontes de visitas no backend](README.md#r4-visitas).
[Auditoria Angular de Visitados](README.md#r4-angular-visitas).
- [x] [R4.1 — comparação sintética das três ordens](README.md#r41).

- [x] [R4.2 — calibração sintética com limites por página](README.md#r42).

- [x] [R4.3 — repetição entre sessões simuladas](README.md#r43).

- [x] [R4.4 — auditoria estática da exposição de cartões](README.md#r44).

- [x] [R4.5 — exposição com relógio controlado](README.md#r45).

- [x] [R4.6 — exposição em Chrome com cartões sintéticos](README.md#r46).

- [x] [R4.7 — exposição confirmada e intervalo de 24 horas](README.md#r47).

- [x] [R4.8 — ciclo de redescoberta no Chrome](README.md#r48).

- [x] [R4.9 — conexão opcional dos cartões Angular](README.md#r49).

- [x] [R4.10 — medição nos cartões Angular](README.md#r410).

- [x] [R4.11 — invalidação e navegação no Angular](README.md#r411).

- [x] [R4.12 — auditoria dos sinais operacionais](README.md#r412).

- [x] [R4.13 — decisão reativa de elegibilidade](README.md#r413).

- [x] [R4.14 — revalidação no instante da confirmação](README.md#r414).

- [x] [R4.15 — intervalo após remontagem do cartão](README.md#r415).

- [x] [R4.16 — duração do intervalo entre documentos](README.md#r416).

- [x] [R4.17 — confirmação entre abas em memória](README.md#r417).

- [x] [R4.18 — transações no emulador](README.md#r418).

- [x] [R4.19 — autorização de uso único](README.md#r419).

- [x] [R4.20 — ordenação, observação e confirmação em duas abas](README.md#r420).

- [x] [R4.21 — duas abas reais e emulador](README.md#r421).

O teste de exposição da R4.21 passou. A certificação geral de f4b55216
ficou incompleta pelo cancelamento do Chat Integrated Browser.

- [x] [R4.22 — revogação e retomada no Chrome](README.md#r422).

O ensaio de exposição passou em 56f57480. Chat Integrated Browser foi
cancelado novamente. A certificação geral segue aberta.

- [x] [R4.23 — auditoria do fluxo Angular e do ensaio integrado](README.md#r423).

A execução manual 52756991517 certificou o chat em 616ef884 (8/8).

- [x] [R4.24 — comparação Angular das três ordens](README.md#r424).

A suíte Angular da R4.24 passou. O marcador se refere ao teste comparativo.

- [x] [R4.25 — limites físicos e posições protegidas](README.md#r425).

- [x] [R4.26 — admissão da próxima página no NgRx](README.md#r426).

- [x] [R4.27 — continuação limitada e retomada por cursor](README.md#r427).

- [x] [R4.28 — consumo e repetição por contexto](README.md#r428).

- [x] [R4.29 — atribuição das leituras aos consumidores](README.md#r429).

- [x] [R4.29.1 — filtrar a continuação antes de hidratar fotos](README.md#r4291).

- [x] [R4.30 — presença e demanda da lista global](README.md#r430).

A R4.30 passou nos dez workflows. O cenário de bloqueio registrou 104
consultas nos oito ambientes, com uma revalidação por aba no retorno.

- [x] [R4.31 — presença na troca de conta](README.md#r431).

- [x] [R4.32 — comparação de 2% na fachada](README.md#r432).

- [x] [R4.33 — páginas acumuladas e revalidação](README.md#r433).

- [x] [R4.34 — estabilidade após falha e retomada](README.md#r434).
- [x] [R4.35 — expiração antes da retomada](README.md#r435).
- [x] [R4.36 — visitas com vencimentos diferentes](README.md#r436).
- [x] [R4.37 — expiração em trânsito](README.md#r437).

- [x] [R4.38 — renovação em trânsito](README.md#r438).

[Auditoria de saída da R4 em 77d63aec](README.md#r4-saida).
Série de tempo e paginação encerrada. Aceite da R4 pendente.
### R4 — Controle de visitas na sessão

Em Preferências → Descoberta e privacidade, oferecer uma caixa de seleção
e a ação de redefinir. A autorização é voluntária e começa desligada a
cada sessão ou recarga. Não há sincronização entre abas ou dispositivos.
O serviço de sessão publica o instante da autorização no mesmo snapshot
das visitas. A fachada só admite datas estritamente posteriores e mantém
os filtros de elegibilidade. Desativar remove a influência imediatamente.
Redefinir avança o corte sem apagar Visitados. Datas iguais ao corte são
excluídas por precaução. Não muda a coleta de Visitados nem ativa os 2%.

Verificar a suíte do serviço, da fachada e da página, incluindo resposta
de paginação tardia e substituição da sessão. Reverter a interface isolada
exige manter a proteção na fachada. Restaurar integralmente 8e386886
reintroduziria a promoção sem controle.

Para o aceite, verificar o percurso no navegador, os controles de ocultação
e repetição, as evidências de compatibilidade bilateral e mudança de versão,
a explicação ao usuário e as métricas de diversidade e exposição.
Manter a integração comercial em produção pendente até o aceite da R4.

### Navegação da descoberta

#### Auditoria dos seis destinos em f0371e37

Manter os dois grupos e os seis destinos. A revisão de código identifica
sobreposição de perfis, sem demonstrar que dois destinos sejam equivalentes.

| Grupo | Destino | O que a pessoa encontra |
| --- | --- | --- |
| Descoberta | Para você | Recomendações com contexto de amizade, pedidos enviados e visitas autorizadas. |
| Descoberta | Explorar | A mesma base sem essas prioridades. Pode repetir perfis de Para você. |
| Descoberta | Hoje | Publicação e consulta de disponibilidade temporária por região. |
| Minhas conexões | Amigos | Amigos elegíveis na seleção, incluindo cartões recuperados pelo contexto de amizade. |
| Minhas conexões | Interesses | Perfis carregados com pedido de amizade enviado pelo usuário e ainda pendente. |
| Minhas conexões | Visitados | Histórico recente revalidado, do mais recente para o mais antigo. |

A [barra](../../../src/app/dashboard/discovery/discovery-mode-tabs/discovery-mode-tabs.component.html)
expõe botões agrupados e uma seleção atual. A [página](../../../src/app/dashboard/discovery/profiles-discovery-page/profiles-discovery-page.component.html)
separa Hoje dos cinco modos de perfis. Nestes, a busca por apelido é
independente da seleção e Online restringe a lista quando a busca está
inativa. Mudar de destino limpa a busca. Voltar pode restaurar modo e Online.
A [suíte](../../../src/app/dashboard/discovery/profiles-discovery-page/profiles-discovery-page.component.spec.ts)
verifica agrupamento, foco, seleção e retorno.

Achado prioritário — o [modelo](../../../src/app/dashboard/discovery/models/discovery-mode.model.ts)
combina Interesses e um coração com o nome acessível de pedidos enviados.
O texto visível não consta no nome acessível. A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
restringe a lista aos candidatos carregados, sem incluir pedidos recebidos.
Recomendação para uma intervenção separada — usar “Pedidos enviados”,
alinhar ícone, nome acessível e mensagem vazia, preservar o ID interests
e verificar a largura no celular. Nenhuma alteração funcional nesta revisão.

#### Agrupamento existente

A barra agrupa Para você, Explorar e Hoje em Descoberta. Minhas conexões
reúne Amigos, Interesses (solicitações enviadas pendentes) e Visitados
(histórico cronológico). Os seis botões continuam acessíveis diretamente,
com uma única seleção. Online permanece um filtro dos modos de perfis.
A ordem visual e a de teclado seguem os grupos. Em espaço estreito os
grupos se empilham. Não há alteração de fontes, elegibilidade, promoção,
preferências ou ranking. Para reverter, restaurar os arquivos da barra,
o teste da página e este registro em efc318f7.

**Para você e Explorar — decisão em 91a81e5b.** Manter os dois destinos.
A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
reutiliza a página e as ordens sugeridas. Para você pode acrescentar amigos
elegíveis, priorizar solicitações enviadas pendentes e considerar visitas
autorizadas. Explorar remove esses três tratamentos. Um amigo já presente
na página pode continuar visível. Sem sinais que alterem a composição ou
a ordem, as listas podem coincidir. Explorar não garante perfis inéditos.
A [suíte](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts)
cobre a alternância sem buscar outra página. A revisão de código não mede
o uso real. Antes de mudar a navegação por redundância, verificar se há
sobreposição frequente mesmo com sinais ativos e se a troca traz novos
perfis visíveis. Manter a exposição paga separada conforme R5.

#### Retorno à descoberta pelo histórico

A auditoria em 7f73a04c confirmou os dois grupos, seis destinos e Online como
filtro dos modos de perfis. A página era recriada com Para você após sair.
A [página](../../../src/app/dashboard/discovery/profiles-discovery-page/profiles-discovery-page.component.ts)
substitui o estado da entrada atual com o modo e o filtro Online, preservando
URL e metadados do roteador. Ao remontar, aceita somente destinos visíveis.
Somente Voltar e Avançar restauram a seleção.
Acesso direto e recarga começam em Para você. Hoje mantém sua fonte própria.
Não gravar busca, cartões ou identificadores de usuários no histórico.
Sem alteração de ranking, elegibilidade, monetização ou ordem dos botões.

A suíte Angular simula saída para perfil e retorno por Location, mantendo a
consulta da URL e uma seleção ativa. A restauração inicial não cobria posição de
rolagem ou paginação. Reversão pelo commit da página e testes.

#### Continuidade ao voltar de um perfil

Ao voltar de /perfil/:uid pelo histórico, procurar o cartão pelo identificador
da rota anterior na lista atual. Centralizar e focar o link do cartão depois
da renderização, inclusive se mudou de posição. Sem salvar cartões, buscas,
UIDs ou cursores no histórico. O número de pedidos manuais de mais páginas
limita as releituras automáticas, com teto defensivo de cinco páginas extras.
A paginação manual continua disponível. Visitados não solicita páginas extras.
Hoje e resultados de busca por apelido não fazem parte desta restauração.

A fachada mantém o controle de acesso e paginação. Interação de ponteiro,
roda do mouse ou teclado na página cancela a retomada. Erro de leitura ou
ausência do cartão não autoriza reinserir um perfil. Sem garantia de posição
em pixels nem de reencontro se a classificação ou a visibilidade mudar.
Para reverter, desfazer o commit da página, lista e testes.

#### Auditoria de sobreposição em 27019b4c

A [fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
mantém a página e as sugestões ao alternar. Explorar retira o tratamento
contextual de amigos, solicitações enviadas pendentes e visitas. Em Para você
amigos elegíveis podem mudar a composição, inclusive pela faixa preferencial
e pelo tratamento geográfico. A reciprocidade e a visibilidade continuam
obrigatórias. Um amigo presente na página base pode aparecer em Explorar.

Ensaio isolado em Node 24 com o trecho de ordenação do
[serviço](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts)
e discoveryRecentVisitRankBoost. Entrada após filtros A B C D E F, seis
pontuações iguais, sem sugestão, amigos ou filtro Online. Comparar cada saída
com Explorar na ordem inicial. Variar o perfil com pedido pendente, o perfil
visitado agora e os pares ordenados distintos. Contar a presença dos mesmos
três primeiros independentemente da ordem.

| Sinais em Para você | Cenários | Ordem integral igual | Mesmo trio inicial | Cartões em comum no trio |
| --- | ---: | ---: | ---: | ---: |
| Pedido pendente | 6 | 1 | 3 | 15 de 18 |
| Visita recente autorizada | 6 | 1 | 3 | 15 de 18 |
| Ambos em perfis distintos | 30 | 1 | 6 | 60 de 90 |

Nos 42 casos o conjunto completo ficou igual por construção. Sem sinais
ou com visita de 24 horas, a ordem também ficou igual. Pedido para F gerou
F A B C D E. Visita recente a F gerou A B F C D E. Com pedido para F e
visita a E, a saída foi F A E B C D. A visita avança até três posições
entre candidatos comuns, sem acumular prioridade de amigo ou pedido.

Não extrapolar para tráfego real, vendas ou retenção. Manter as abas por
ora. Antes de mudar o ranking, medir em amostra controlada quantos perfis
elegíveis adicionais aparecem na primeira tela de Explorar em comparação
com Para você. Separar casos com e sem sinais e contabilizar de forma
agregada, sem registrar identificadores ou introduzir prioridade paga.

#### Explorar — simulação de diversidade no trio inicial

A [política experimental](../../../scripts/quality/discovery-explore-diversity.simulation.mjs)
é exclusiva de testes. Usa o mesmo recorte orgânico autorizado por conta,
revisão e filtros. Se o conjunto dos três primeiros for igual em ambas as
abas, trocar somente o terceiro e o quarto de Explorar quando a diferença
absoluta de pontuação for de até dois pontos. Preservar os dois primeiros,
os demais cartões e as notas. Sem quarto candidato ou notas válidas,
manter a ordem. O trio é uma aproximação fixa, sem medição de viewport.

Reprodução local da auditoria de 27019b4c, com seis candidatos empatados.
A [suíte Angular](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.spec.ts)
compara a saída com o serviço de enriquecimento. O cenário sem sinais
é controle separado, fora das 42 combinações.

| Sinais | Coincidências antes | Depois | Cenários alterados |
| --- | ---: | ---: | ---: |
| Pedido | 15/18 | 12/18 | 3/6 |
| Visita | 15/18 | 12/18 | 3/6 |
| Pedido e visita | 60/90 | 54/90 | 6/30 |
| Total | 90/126 | 78/126 | 12/42 |

O deslocamento máximo foi uma posição. A composição total da lista continua
igual. Não há evidência de ganho de conversão ou de alcance em produção.
Antes de ativar, verificar notas desiguais, tamanhos de tela, paginação e
consistência ao retornar de um perfil. Nenhuma consulta, telemetria ou
alteração visual adicionada ao produto. Reversão pelo commit da simulação.

#### Para você e Explorar — auditoria da seleção em d2e36c69

1. O [repositório](../../../src/app/dashboard/discovery/data-access/discovery-public-profiles.repository.ts)
   envia modo all, tamanho e cursor para a mesma leitura nas duas abas.
   A troca de aba reutiliza a página carregada e o cursor.
2. O [backend](../discovery/get-public-profiles-page.handler.ts)
   percorre public_profiles por updatedAt e ID decrescentes. A afinidade
   opcional por interesses íntimos, solicitada em all sem filtros ativos,
   ordena apenas candidatos já selecionados. Não amplia a página.
3. A fachada fornece a mesma sugestão às duas abas. Para você pode
   incorporar amigos elegíveis ausentes da página. Solicitações enviadas
   pendentes e visitas autorizadas alteram a ordem de candidatos existentes.
   Explorar não incorpora esses amigos nem usa essas duas prioridades.
   O [enriquecimento](../../../src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts)
   também retira a exceção de preferência contextual de amigos em Explorar.
   A exceção exige elegibilidade pública e preserva a reciprocidade explícita.

Conclusão — Explorar não tem fonte própria de candidatos inéditos.
A suíte da fachada verifica a alternância sem nova busca de página.
Na simulação de rolagem de d2e36c69, com listas iniciais idênticas,
a troca antecipou um perfil em 360×800, 390×844 e 1024×768. Ao fim,
zero perfis adicionais nas cinco telas nos três ambientes. Encerrar a
troca experimental sem ativação. Manter a consulta compartilhada.
A auditoria não quantifica sobreposição real entre sessões.

#### Explorar — diversidade durante a rolagem

Decisão experimental — manter a troca desativada. Em 33bece23, somente
1024×768 ganhou um perfil na primeira tela entre cinco resoluções.
Para isolar o efeito, projetar Para você e Explorar com os mesmos seis
perfis na mesma ordem inicial e aplicar a troca apenas na segunda projeção.

Em diversity.metrics.log, trail começa no topo e segue com uma tentativa
de centralizar cada cartão em ordem. Considerar pelo menos 50% da área.
windowAdded conta perfis exclusivos de Explorar na janela atual, reached
conta posições distintas alcançadas e cumulativeAdded conta perfis vistos
em Explorar ausentes do histórico acumulado de Para você no mesmo percurso.
Exigir cobertura das seis posições e diferença final zero. Uma troca entre
3 e 4 só antecipa uma exposição enquanto uma das posições não foi vista.
Sem aumento persistente de variedade, encerrar o experimento sem ativação.
A amostra mede geometria, sem inferir atenção, conversão ou uso real.

#### Explorar — sensibilidade a notas, volume e tela

O [ensaio reproduzível](../../../scripts/quality/discovery-explore-diversity.visual.mjs)
cruza 10 tamanhos de lista (0 a 60), oito diferenças de nota (0 a 10,
incluindo 1,99, 2 e 2,01) e dois graus de coincidência. Em 160 casos
sintéticos, 30 trocas e 130 ordens preservadas. Somente o terceiro e o
quarto podem mudar de lugar. Verificar também que reaplicar a regra
com a mesma referência mantém o resultado. A proporção não estima uso real.

O workflow Discovery Visual Validation registra diversity.metrics.log nos
artefatos de cards. Para seis cartões sintéticos na grade Angular, medir
a interseção geométrica sem rolagem em 360×800, 390×844, 768×1024,
1024×768 e 1440×1000. Projetar a permutação nas posições medidas, sem
mudar o DOM dos perfis. any conta área positiva e half exige ao menos 50%.
count indica posições visíveis, moved indica posições com troca e added
indica perfis adicionais no conjunto visível. Só há ganho se exatamente
uma das posições 3 e 4 for visível pelo critério avaliado.
A medição não comprova atenção, tempo de exposição ou conversão. A política
permanece desligada. Sem telemetria em usuários reais ou mudanças no score.
Para remover a medição, reverter o commit do ensaio e workflow.

### Aceite da descoberta após revisão de navegação em b52ba069

Revisão da barra encerrada. Manter Interesses para os pedidos enviados
pendentes. A proposta de renomear fica fora dos critérios de saída.

**Cobertura existente.** A [suíte da fachada](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts)
cobre paginação com sobreposição, retirada do cartão ao bloquear, mudança
de conta e descarte da página anterior ao trocar a revisão. O [redutor](../../../src/app/store/reducers/reducers.discovery/discovery-feed.reducer.spec.ts)
cobre deduplicação. O controle em efc318f7 explica o uso de visitas e
permite redefinir e desativar o sinal na sessão. A simulação de 2% segue
inativa no produto.

**Revogação recebida.** Em 776615f2 a simulação local com RxJS, transporte
e armazenamento simulados reproduziu cartão obsoleto e continuação ainda
ativa. Reabrir consultava o servidor e retirava o cartão. O [bloqueio](../friendship/application/manage-user-block.handler.ts)
já incrementa a revisão privada dos dois titulares na transação. A
[descoberta](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts)
passa a observar o documento direct_chat_discovery do próprio titular,
além dos bloqueios próprios. Uma assinatura adicional por descoberta ativa,
sem leitura por cartão ou permissão nova. Uma revisão diferente invalida
a lista e o cache, interrompe a continuação e revalida no servidor.
O sinal não identifica a origem e outras mudanças de chat também podem
exigir nova leitura. A remoção depende da chegada da revisão.

Após a mudança, os três pontos passaram no ensaio local. A suíte Angular
simula a revisão com a paginação NgRx. O teste de navegador
em Chromium usa duas sessões independentes do destinatário, uma visível e
outra oculta, durante a mesma chamada blockUser nos emuladores. Na visível,
exigir nova resposta do servidor, retirada do perfil, preservação do cartão
de controle e da lista montada. Na oculta, conferir a volta à aba.
Em 3512282d o Firefox excedeu o prazo de contagem das requisições do
perfil bilateral. Manter esse critério. A certificação usa dados sintéticos. Reverter os arquivos
desta intervenção a 776615f2 retiraria a proteção em tela aberta.

**Compatibilidade bilateral e paginação.** Em abb313db a execução local da
política do servidor selecionou 15 de 60 candidatos sintéticos por revisão.
A [suíte Angular](../../../src/app/dashboard/discovery/application/discovery-public-profiles.facade.spec.ts)
usa a política espelhada e um transporte simulado, com três páginas
sobrepostas por revisão. A cada quatro candidatos, dois recusam a pessoa
que consulta e os outros dois se alternam conforme a preferência dela.
Comparar a lista completa com os identificadores esperados em cada lote,
sem depender da ordem do score. Trocar a preferência com uma leitura em
curso e entregar a resposta antiga depois da troca. Exigir o novo conjunto
sem duplicatas, sem cartão antigo e sem leitura após o fim. O ensaio cobre
seletores, efeitos, redutor e fachada. Não mede mutações simultâneas do
índice do Firestore. Reverter apenas teste e roteiro para abb313db.

### Distribuição e decisão de saída da R4 para desenvolvimento

Base 38d205f1. No chat integrado, o Chromium r3 excedeu o prazo da
resposta após bloqueio recebido. A [reexecução](https://github.com/entretenimento-sexual/entretenimento/actions/runs/52990421653)
passou sem alteração. Permanece risco de intermitência.

Executar `node --test scripts/quality/discovery-visit-ranking.simulation.test.mjs`.
13 testes locais aprovados. Por cenário e ordem, 100 amostras de semente
42 combinadas com dez distribuições de seis novos perfis entre 60 elegíveis.
Cada posição inicial é nova uma vez por amostra. Novos não têm visitas.
Aberturas em 0, 1, 4, 8, 12 e 20 horas. Considerar os 24 primeiros após
ordenação do conjunto disponível, sem novas visitas, posições protegidas,
campanhas ou intervalo por impressão confirmada. Um perfil por autor.
A rotação artificial de cinco posições por abertura testa sensibilidade.

| Base | Visitas | Únicos por série | Repetição | Seis mais exibidos | Novos na estreia | Novos alcançados |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Fixa | Sem ajuste | 24 | 100% | 25% | 2400 | 2400 |
| Fixa | Atual autorizado | 24,342 | 99,715% | 25% | 2329 | 2377 |
| Fixa | 2% | 24,358 | 99,702% | 25% | 2352 | 2400 |
| Rotativa | Sem ajuste | 49 | 79,167% | 20,833% | 2400 | 4900 |
| Rotativa | Atual autorizado | 49 | 79,167% | 21,049% | 2329 | 4889 |
| Rotativa | 2% | 49 | 79,167% | 20,938% | 2352 | 4900 |

Repetição mede a interseção com a abertura anterior sobre 120 mil vagas
comparáveis. Concentração soma as posições dos seis autores mais presentes
por série sobre 144 mil vagas. Cada coluna de novos tem 6 mil oportunidades.
São posições calculadas. Não representam impressões, satisfação, receita
ou frequência real. A janela do ensaio pressupõe 60 candidatos disponíveis.

**Decisão técnica.** Concluir a medição sintética. O ajuste de visitas
isolado pouco mudou a repetição. Manter os 2% experimentais e não aplicar
rotação automática. Preservar a separação entre promoção paga e orgânica.
Com a certificação verde, avançar para a auditoria da R5 em desenvolvimento.
O aceite produtivo permanece separado. Antes dele, confirmar controles
de ocultação e repetição, medir distribuição no consumidor real com dados
autorizados e reavaliar a estabilidade do bloqueio. Sem coleta nova.
Para reverter a medição, restaurar a suíte e o roteiro em 38d205f1.

## Fases e critérios de saída

### R1.6 — Integridade e escala • concluída no emulador

Reconciliar evidências de origem, referências individuais e contadores.
Cobrir revogação de ator, exclusão e restauração, eventos atrasados,
duplicados, troca de versão e retomada. Mapear publicações independentes
e suas relações com mídia, autor e comunidade.

**Saída.** Demonstrar equivalência com a referência exaustiva nos pontos
de controle, inclusive após concorrência e falhas. Documentar custo por
página, retentativas, tempo de recuperação e limites da fonte. Encerrar
os ensaios que já responderam à hipótese. Abrir nova rodada apenas com
uma lacuna observável e um critério de decisão.

### R1.7 — Autoridades e saneamento • auditoria de saída na R1.7.18

Completar o inventário por domínio com versão, finalidade, proprietário,
entradas, unidades, pesos, limites, normalização, janela, produtores,
consumidores, índices, fallback, testes e condição de retirada do legado.
Identificar fórmulas duplicadas, reexportações e dependências residuais.

**Saída.** Auditar automaticamente as fronteiras no Quality Gate. Cada
cálculo global tem uma implementação responsável. Remover adaptadores só
após migrar consumidores, certificar equivalência e preservar reversão.

### R2 — Integração dos domínios • concluída para desenvolvimento em a81fe034

[Aceite por camadas e limites de produção](README.md#r2-exit).

Rastrear um evento desde a origem até perfis, fotos, vídeos, comunidades
e publicações. Separar autoria, popularidade do item, atividade coletiva
e afinidade. Definir deduplicação e alcance de cada contribuição.

**Saída.** Um comentário em foto de uma comunidade produz os efeitos
previstos por domínio uma única vez. Repetição, moderação, bloqueio e
restauração convergem nas telas e no backend sem crédito indevido.

### R3 — Relevância temporal • depende de R2

Calibrar esfriamento por sinal, preservar histórico e permitir recuperação
por atividade legítima nova. Programar atualizações seletivas dos itens
que precisam mudar de posição mesmo sem receber eventos.

**Saída.** Com relógio controlado, demonstrar queda gradual de uma foto
com 100 mil comentários estagnados, oportunidade para concorrentes,
recuperação e ausência de renovação artificial por replay. Validar a
ordenação persistida e o custo de atualização sem varredura global rotineira.

### R4 — Descoberta personalizada • depende de R2 e R3

Validar compatibilidade bilateral e paginação estável com desempate.
Medir repetição, concentração por autor, exposição inicial, diversidade e
redescoberta. Oferecer controles acessíveis para ocultar, reduzir repetição,
redefinir recomendações e desativar personalização comportamental. Definir
minimização, retenção e descarte de sinais antes de coletá-los.

**Saída.** Testes com várias páginas e mudanças de versão não perdem nem
duplicam candidatos no mesmo recorte. Validar revogação imediata de acesso,
isolamento entre sessões e explicações que preservem a intimidade.

### R5 — Booster e monetização • transversal desde R1.6, integração após R4

Preservar a [política de Promotion/Boost](../promotion-boost/promotion-boost.policy.ts).
Fotos e comunidades têm implementação comercial. Confirmar configuração
e entrega antes de declarar disponibilidade real. Vídeo permanece desabilitado.
Perfis e publicações são extensões propostas, sujeitas a decisão de produto.
Pagamento compra exposição identificada como Patrocinado. Separar atribuição
paga e orgânica e medir possíveis efeitos indiretos sobre o ranking.

**Saída.** Verificar orçamento, frequência, expiração, antifraude, isolamento
de autoatividade e cobrança idempotente exclusivamente no backend. Testar
ausência de campanha, substituição por conteúdo orgânico, suspensão,
reconciliação financeira e ausência de bônus permanente por pagamento.

#### R5.1 — Auditoria inicial em 60a5d111

O [Quality Gate](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53000505898)
confirmou os contratos de separação orgânica, alvos, abuso e conformidade.
A revisão estática não consultou contas, configuração ativa, pagamentos
reais ou implantação. Não houve mudança de preço, peso ou produto habilitado.

- [Política comercial](../promotion-boost/promotion-boost.policy.ts). Fotos
  e comunidades admitem campanhas pós-pagas em BRL. A entrega pelo servidor
  registra milésimos de centavo segundo o CPM contratado. Exposição qualificada
  e clique são eventos posteriores. Vídeo permanece desabilitado. Perfil e
  publicação não são alvos desta política.
- [Fotos](../promotion-boost/photo-promotion-selection.service.ts) e
  [comunidades](../community-boost/community-boost-selection.service.ts)
  separam Patrocinado da classificação orgânica, excluem anunciante e
  titular da seleção própria e aplicam limite diário por usuário e campanha.
  As consultas requerem ao menos quatro itens orgânicos. Teto de dez entregas
  diárias por pessoa e campanha e prazo máximo de 90 dias. O prazo de 15
  minutos do registro de entrega é distinto da duração da campanha.
- Ensaio local das políticas em memória. Para cada alvo, conferir atividade,
  pausa, início futuro, início exato, fim exclusivo, saldo exato e insuficiente
  por uma unidade para orçamento total e diário, e virada de dia em São Paulo.
  Vinte verificações aprovadas e duas de indisponibilidade de vídeo.
- A criação usa requestId. A entrega cria um identificador novo por tentativa
  de seleção. O lançamento usa alvo e identificador de entrega. Repetir
  um clique não equivale a repetir a solicitação de entrega. Ainda falta
  simular perda de resposta, repetição e concorrência para reconciliar
  campanha, livro diário e eventos. Não se constatou cobrança real duplicada.
  Tampouco se comprovou liquidação financeira, exposição no cliente ou
  ausência de efeitos indiretos no score.

**Correção da reserva de foto.** Uma campanha vencida pode compartilhar a
chave de foto com sua sucessora antes da limpeza horária. Ao executar a
rotina anterior com Firestore simulado, a reserva nova foi apagada.
A [limpeza](../promotion-boost/photo-promotion-slot.ts) agora lê campanhas
e reservas na mesma transação. Conclui e audita as vencidas, excluindo
somente a reserva correspondente. Até dois lotes de cem por execução.
Gestão, seleção e cancelamento por inelegibilidade conferem o mesmo vínculo.
Há leituras adicionais. Reserva ausente ou divergente impede a entrega.
Conferir inconsistências preexistentes antes de implantação. Três testes
com transação simulada cobrem sucessora, titular original e reserva ausente.
Reverter os arquivos da intervenção em conjunto para 60a5d111 reintroduz
o risco. Não restaurar reservas nem reprocessar cobranças automaticamente.

#### R5.2 — Uma cobrança por oportunidade em fotos e comunidades

Base 0097d4ad. Antes da correção, a seleção gerava um documento de entrega
novo a cada tentativa. No Firestore Emulator local, a primeira solicitação,
a repetição após descartar a resposta e quatro chamadas concorrentes
geraram seis lançamentos por modalidade, mesmo com o mesmo identificador
de teste. Nenhuma conta real foi consultada.

Os serviços Angular geram um UUID v4 por chamada de carregamento, antes de
criar o Observable. Reassinar esse Observable preserva a chave. Uma nova
chamada ao método abre outra oportunidade. O servidor deriva o ID da entrega
da modalidade, do UID autenticado e da chave normalizada. A rotação de
campanha e o dia ficam fora da identidade. A transação lê o evento financeiro
e o cria junto com a entrega e os contadores. Um evento existente interrompe
a seleção, inclusive se a candidata mudou. Há uma leitura adicional por
tentativa. A garantia depende da retenção do evento e da reutilização da chave.

Repetições já contabilizadas, clientes antigos sem chave e navegadores sem
UUID recebem apenas a lista orgânica. Não reenviar anúncio possivelmente
revogado. Uma resposta perdida ainda pode deixar uma entrega contabilizada
sem visualização, conforme a base contratual de entrega pelo servidor.
Não alterar CPM, orçamento, exposição qualificada ou ranking. Publicar clientes
compatíveis antes de exigir a chave no servidor. Evitar reversão isolada
das Functions, que voltaria a permitir dupla contabilização.

**Evidência local.** Exercitadas as funções claimPlacement das duas modalidades
com Firestore Emulator, dados sintéticos, elegibilidade e dependências de
autoridade simuladas. Com tarifa de 500 milésimos de centavo por entrega, as
seis tentativas somaram 500 em cada modalidade. Quatro chamadas simultâneas
com uma nova chave levaram o total a 1000. Repetição em outra campanha não
aumentou o total. Conferidos gasto total e diário, livro diário, número de
eventos, entregas e frequência. Os testes de chave cobrem isolamento entre
contas e modalidades, normalização e entrada inválida. O ensaio não certifica
a interface completa, a liquidação externa ou o ambiente de produção.

#### R5.3 — Identificação discreta de patrocínio

Em fotos e comunidades, manter “Patrocinado” visível em texto simples e
identificável no nome acessível do link ou botão. Retirar megafone, fundo
colorido e borda promocional. A indicação descreve a inserção paga, sem
classificar o titular. Usar o mesmo padrão para PF e PJ porque os cartões
não recebem um tipo de conta confiável. Preservar o selo Oficial independente.

Manter a posição existente após quatro fotos ou três comunidades orgânicas.
Os testes de componente cobrem o texto, a ausência de ícone e o nome acessível.
Em comunidades, testar também inserção única e retorno à lista orgânica.
Sem alteração de score, entrega, cobrança ou registro de exposição.
Para reverter, desfazer apenas o commit R5.3.

#### R5.4 — Vínculo obrigatório com comandos de pagamento

Decisão de produto para fotos e comunidades. O backend de pagamentos deve
autorizar o orçamento da campanha. A integração está pendente. A modalidade
de contratação (pré-paga ou faturada) ainda precisa ser definida.

**Diagnóstico em af17ecbf.** Os serviços de seleção registram a entrega
(`served_placement`) e acumulam consumo em `billing_ledger`. Esse lançamento
não comprova recebimento nem deve disparar um checkout por impressão.
O comando `createPlatformCheckoutSession` recebe um plano. Uma assinatura
vigente não autoriza automaticamente o orçamento de uma campanha.

**Contrato proposto para implementação**

1. Vincular a contratação a um pedido do servidor com modalidade, campanha,
   anunciante autorizado, moeda, limite e versão de preço. Repetir o comando
   deve recuperar o mesmo pedido sem duplicar a cobrança.
2. Reutilizar a entrada verificada `paymentWebhook` e o processamento
   assíncrono `processProviderWebhookEventTrigger`. Distinguir pedidos de
   campanha dos planos. Validar referência, valor, moeda e titular. O retorno
   do navegador sozinho nunca libera verba.
3. Em `managePhotoPromotionCampaign` e `manageCommunityBoostCampaign`,
   condicionar ativação e retomada à autorização vigente. Conferir novamente
   autorização e limites na transação de entrega. Sem autorização válida,
   preservar a lista orgânica sem lançar consumo.
4. Pausa interrompe entregas. Cancelar campanha não implica estorno automático.
   A reversão financeira revoga novas entregas e preserva o histórico.
   Reconciliar eventos repetidos, atrasados e fora de ordem por pedido e
   evento do provedor, sem conceder verba duas vezes.
5. Conciliar os totais internos em milésimos de centavo com os valores do
   pedido em centavos. Definir o tratamento de resíduos antes de faturar.
   Manter o ranking orgânico independente, sem carteira ou transferências.

#### R5.4.1 — Auditoria dos comandos e vínculo canônico

Revisão estática da main em 49b87b3b. Não houve consulta a transações,
execução de checkout, alteração de permissões ou ativação de cobrança.

**Limites encontrados no código**

- [BillingScope](../payments/domain/billing.model.ts) não contempla campanha.
  [createPlatformCheckoutSession](../payments/application/create-platform-checkout-session.handler.ts)
  grava `platform_subscription`. O [settlement](../payments/application/payment-settlement.service.ts)
  rejeita outros escopos e usa o papel do plano. Não usar `paid_media`,
  papel ou assinatura como autorização para promover conteúdo.
- [paymentWebhook](../payments/application/payment-webhook.handler.ts)
  persiste o evento verificado. O [processador](../payments/application/provider-webhook-processor.service.ts)
  encaminha PAYMENT_CONFIRMED e PAYMENT_RECEIVED à assinatura recorrente.
  Também trata reversões e reembolsos parciais nesse domínio. O desvio por
  pedido deve anteceder esses efeitos para todos os eventos de campanha.
  Preservar assinaturas existentes. Referência ambígua exige reconciliação.
- Os comandos de [foto](../promotion-boost/manage-photo-promotion-campaign.handler.ts)
  e [comunidade](../community-boost/manage-community-boost-campaign.handler.ts)
  controlam a campanha. O identificador de repetição do comando não prova
  pagamento. A seleção de [foto](../promotion-boost/photo-promotion-selection.service.ts)
  e [comunidade](../community-boost/community-boost-selection.service.ts) debita
  `rateCpmCentsSnapshot` em milésimos de centavo por entrega. O limite de
  gasto da campanha por si só não comprova autorização financeira.

**Decisão de arquitetura para a implementação futura**

Pagamentos mantém o pedido como fonte de autoridade. Proposta de escopo
`promotion_campaign` comum às duas modalidades. Vincular o pedido no servidor
a (modalidade, campaignId, advertiserUid), moeda, valor e versão de preço.
A campanha guarda a referência ao pedido. Nenhum campo enviado pelo cliente
pode declarar quitação. O retorno visual não concede autorização.

Separar as chaves de repetição do comando, do evento do provedor, da operação
financeira e da entrega. Eventos distintos de confirmação e recebimento
para o mesmo pagamento e pedido concedem o limite uma única vez, em transação.
Uma reversão impede que uma confirmação atrasada reabra o limite. Bloquear
novos gastos em caso de reembolso parcial até reconciliar o saldo.
Ao entregar, ler a autorização na mesma transação que registra o consumo,
validar o vínculo completo e respeitar o menor limite disponível. A autorização
não reativa uma campanha pausada ou cancelada.

#### R5.4.2 — Contrato isolado de autorização financeira

A [política](../payments/domain/campaign-authorization.policy.ts) recebe
um pedido do servidor e eventos já verificados e normalizados. O adaptador
deve validar a origem e o valor efetivo antes de chamá-la. Em reembolso
parcial, budgetCents representa o valor original do pedido. operationId
identifica o pagamento no provedor, independentemente da notificação.
Divergências exigem reconciliação. Uma confirmação repetida não soma crédito.
Estorno prevalece e reembolso parcial bloqueia consumo até revisão.

A autorização pressupõe um pedido exclusivo por campanha e orçamento em BRL.
Os limites usam inteiros em milésimos de centavo. O contrato não reserva
verba nem substitui elegibilidade, controles de abuso ou deduplicação.
Nenhum handler, webhook, checkout ou seletor foi ligado à política.
A escolha entre pré-pagamento e faturamento continua aberta.

Compilação TypeScript estrita isolada e oito [testes sintéticos](../payments/domain/campaign-authorization.policy.test.ts)
aprovados localmente. As duas ordens de confirmação e reversão foram simuladas
em memória. Para reverter, remover a política isolada e seus testes.

#### R5.4.3 — Concorrência no Firestore Emulator

Em 4af33c1d o Quality Gate detectou a política isolada sem consumidor em
produção. Fotos e comunidades agora usam a mesma comparação dos limites
total e diário em exceedsCampaignBalance. Preservar o aceite do valor exato.
Nenhum seletor consulta pagamentos nesta etapa. A ligação do provedor
continua pendente. A verificação de arquivos órfãos permanece intacta.

O [teste de transações](../payments/domain/campaign-authorization.emulator.test.ts)
usa dados sintéticos e a política real com documentos exclusivos de teste.
No Quality Gate, executá-lo com o Firestore local do projeto demo da fila.
Duas entregas disputam o último saldo. A segunda disputa usa saldo suficiente
para distinguir estorno de esgotamento. Admitir consumo anterior ao estorno
e exigir retorno orgânico depois dele. Conferir saldo e lançamentos.
O teste cobre o contrato transacional simulado, sem acionar os seletores
completos nem o provedor. Reverter o commit inteiro para desfazer esta etapa.

#### R5.4.4 — Autorização nas transações de seleção no emulador

Os seletores de fotos e comunidades chamam a [verificação compartilhada](../payments/application/campaign-delivery-authorization.ts)
depois de validar os limites e antes de gravar consumo. Com FIRESTORE_EMULATOR_HOST
definido, ler test_campaign_orders/{orderId} pela mesma transação em cada
tentativa. Usar apenas orderId da campanha persistida e conferir a identidade
do documento. Pedido ausente, inválido, pendente, divergente ou revertido
impede a entrega daquela candidata. Sem candidata elegível, resta o orgânico.
Falhas de infraestrutura seguem o tratamento existente.

Sem emulador, manter o comportamento anterior, sem leitura adicional ou
autorização financeira nova. Não há criação automática de pedido, alteração
no checkout ou cobrança externa. No emulador, preparar o pedido sintético
e sua referência na campanha para testar o caminho autorizado.

O teste de concorrência usa a mesma verificação transacional e confere
ausência de lançamento e saldo inalterado nas recusas. O teste ainda usa
uma campanha sintética. Próximo passo: exercitar os seletores completos com
campanhas, elegibilidade e livros de consumo de cada modalidade no emulador.
Para reverter, desfazer o commit R5.4.4.

#### R5.4.5 — Seletores completos no Firestore Emulator

O [teste de integração](../payments/domain/campaign-selectors.emulator.test.ts)
chama selectPhotoPromotionPlacement e selectCommunityBoostSponsoredPlacement
com os construtores de campanha do backend e dados sintéticos. Executar no
Quality Gate com o Firestore local descartável de demo-entretenimento-purge-queue.
A ausência de pedido, a exclusão de um alvo já ofertado organicamente e
o estorno devem retornar null sem criar entrega ou evento financeiro.
Uma oportunidade autorizada deve gerar um único lançamento, mesmo após
repetição. Conferir valor na entrega, no evento, na campanha e no ledger diário.

O retorno null deixa o conteúdo orgânico intacto na fronteira do seletor.
Esta verificação não cobre renderização, criação de pedido ou webhook.
Sem alteração no código de produção. Para reverter, desfazer o commit R5.4.5.

**Aceite de R5.4.** Validar em ambiente de teste o vínculo entre pedido,
autorização, entrega e reconciliação nas duas modalidades. Cobrir pendência,
confirmação repetida, valor divergente, concorrência no limite e estorno
seguido de confirmação antiga. Verificar retorno orgânico e ausência de
exposição duplicada. A homologação financeira permanece aberta.

### R5.5 — Pedido financeiro de campanha no emulador

Os comandos managePhotoPromotionCampaign e manageCommunityBoostCampaign
usam [stageCampaignOrder](../payments/application/campaign-delivery-authorization.ts)
na transação de criação após as validações existentes. Com FIRESTORE_EMULATOR_HOST
definido, a referência é formada pela modalidade e pelo ID alocado pelo
servidor antes da transação. Criar em test_campaign_orders com status pending
e operationId nulo até existir uma operação verificada. A campanha guarda
orderId. O servidor copia titular, moeda, orçamento e versão de preço do
modelo validado. Uma colisão aborta a transação, sem sobrescrever o pedido.

A repetição do requestId pelo mesmo ator segue o retorno já existente do
comando e recupera a mesma campanha. Não criar outro pedido nem expor dados
financeiros na resposta. Sem emulador, preservar a gravação anterior.
Nenhuma chamada externa, alteração de plano ou decisão de faturamento.

O [teste dos seletores](../payments/domain/campaign-selectors.emulator.test.ts)
executa cada comando duas vezes, verifica o pedido único e a recusa enquanto
pendente. Para reverter a criação do pedido, desfazer o commit R5.5.

### R5.5.1 — Eventos de pagamento simulados no Firestore Emulator

O teste dos seletores usa applyVerifiedCampaignEvent dentro de uma transação
que relê o pedido a cada tentativa. A primeira operação simulada é vinculada
na mesma gravação da transição. A política compara a identidade e o valor
antes da gravação. Uma repetição sem mudança preserva o horário de atualização.

Para foto e comunidade, o ensaio rejeita orçamento divergente, disputa duas
confirmações iguais, rejeita estorno de outra operação e verifica um único
lançamento. Reembolso parcial leva a revisão. Estorno prevalece sobre
confirmação tardia. Ambos impedem novas entregas. O estorno aqui bloqueia
consumo futuro e não simula devolução de dinheiro.

Compilação estrita e 13 testes de domínio, concorrência e seletores aprovados
localmente no projeto descartável demo-entretenimento-purge-queue. O ensaio
com Admin SDK não certifica regras de acesso nem autenticação de webhook.
Nenhum comando público, provedor, cobrança real ou alteração de score.
Para reverter, desfazer apenas o commit R5.5.1.

### R5.5.2 — Disputa de operações distintas no emulador

O [teste dos seletores](../payments/domain/campaign-selectors.emulator.test.ts)
mantém o cenário de confirmações idênticas e cria um pedido separado por
modalidade para duas operações distintas simultâneas. Qualquer uma pode
vencer. A outra deve ser rejeitada por divergência de vínculo. A repetição
da perdedora e seu estorno não podem mudar o documento autorizado.
A autorização conserva o orçamento original e não lança despesas.

Duas seleções simultâneas com a mesma chave de entrega devem produzir
uma entrega, um evento de cobrança e um lançamento pelo CPM previsto.
O teste verifica ainda o saldo gasto, a revisão e a precedência do estorno.
A garantia ensaiada é por pedido e chave de entrega. A simulação não
certifica unicidade entre pedidos nem integração com um provedor real.

Compilação estrita e 15 testes aprovados no Firestore Emulator descartável
com Admin SDK. Nenhuma alteração em regras, handlers ou cobrança de produção.
Para desfazer apenas estes cenários, reverta o commit R5.5.2.

### R5.6 — Uma operação simulada por pedido e um pedido por operação

Base 37483f13. Os testes de concorrência e dos seletores usam a mesma
[transação interna](../payments/application/campaign-delivery-authorization.ts).
Exigir Firestore local, documento em test_campaign_orders e operação demo:.
Ler pedido e vínculo test_campaign_operations/{operationId} antes de gravar.
Criar o vínculo e atualizar o pedido na mesma transação. O estorno preserva
o vínculo para impedir reaproveitamento. Uma repetição sem transição não grava.

O ensaio disputa uma única operação entre pedidos de foto e comunidade.
Somente um pedido recebe autorização. O outro permanece pendente, mesmo
após estorno e nova tentativa. O cenário inverso mantém apenas uma operação
no pedido e rejeita estorno da perdedora. Preservados os ensaios de R5.5.2.

Compilação focada e 16 testes locais aprovados no conjunto de domínio e
emulador. Reverter o commit R5.6 para desfazer esta etapa. Sem endpoint,
autenticação de webhook ou movimentação financeira. Antes de integrar,
definir como o servidor associa a referência do provedor ao pedido antes
da confirmação e como validar o valor efetivo recebido.

### R5.6.1 — Unicidade da operação dentro e entre modalidades

Na simulação de R5.5.2, dois pedidos pendentes aceitaram o mesmo identificador
nos três pares ensaiados. O [teste de concorrência](../payments/domain/campaign-authorization.emulator.test.ts)
agora verifica a implementação compartilhada de R5.6 com foto/foto,
comunidade/comunidade e foto/comunidade, mantendo o mesmo anunciante.

Apenas uma confirmação pode vencer. A outra deve falhar pelo vínculo da
operação, mantendo o pedido pendente. Repetir a confirmação, estornar e
tentar reutilizar a operação não pode regravar o vínculo. Uma operação nova
pode autorizar o pedido perdedor sem transferir a operação original.

Ensaio restrito ao Firestore Emulator com Admin SDK e dados sintéticos.
Não cobre autenticação do provedor, cobrança real ou regras de clientes.
Para reverter apenas a ampliação dos cenários, reverta R5.6.1.

### R5.7 — Valor recebido e orçamento contratado no emulador

A [política de autorização](../payments/domain/campaign-authorization.policy.ts)
exige que confirmed e received tragam receivedCents, valor total recebido em
centavos de BRL, separado de budgetCents, o orçamento original do pedido.
Nesta etapa somente o valor exato autoriza. Não somar pagamentos parciais,
arredondar frações, aceitar excedentes ou preencher o campo ausente a partir
do orçamento. Estorno e reembolso parcial continuam bloqueando a entrega
mesmo sem o valor recebido. A regra também vale para notificações repetidas.
Um evento divergente é rejeitado sem alterar o estado anterior.

Os testes simulam os valores. O futuro adaptador deve obtê-los de fonte
autenticada do provedor e conferir a referência do pedido no servidor.
Ainda não há verificação externa, cobrança, devolução ou conciliação real.

Validar com os testes de domínio e seletores no Firestore Emulator.
Para foto e comunidade, verificar diferenças de um centavo nos dois sentidos,
ausência de vínculo e entrega antes da confirmação exata, além de repetição
e estorno. O ensaio com Admin SDK não certifica regras de acesso.
Reverter R5.7 restaura o contrato anterior, sem a checagem de valor recebido.

### R5.8 — Reserva da referência antes da confirmação

No emulador, uma confirmação sem reserva autorizava o pedido nas duas
modalidades. Agora o servidor simulado chama bindCampaignOperation com a
referência do pedido e o identificador demo da operação antes de processar
eventos. A transação lê o pedido pendente e cria o vínculo com os dados do
próprio pedido (campanha, anunciante, modalidade, orçamento, moeda e versão
de preço). Grava a referência no pedido, sem autorizar entrega ou cobrar.
Repetir a mesma reserva íntegra não grava. Uma segunda operação para o
pedido ou um segundo pedido para a operação são recusados.

A confirmação não pode criar, reparar ou substituir a reserva. A política
de R5.7 continua exigindo valor exato. Uma divergência mantém a reserva
prévia e não libera o pedido. A entrega simulada também lê o vínculo na
transação e retorna ao fluxo orgânico se faltar ou divergir. Não reutilizar
dados de ensaios anteriores que só guardavam orderId no vínculo.

Compilação estrita e 22 testes locais aprovados com Admin SDK e Firestore
Emulator descartável. Cobertura de referência ausente, anunciante alterado,
concorrência nos dois sentidos, repetição, reembolso e estorno.
Sem endpoint público, provedor externo ou mudança na cobrança de produção.
Antes de integrar, definir a origem autenticada da referência no checkout
e a reconciliação de notificações recebidas antes da reserva.
Para desfazer, reverta R5.8 e recrie os dados descartáveis do ensaio.

### R5.9 — Notificações antecipadas no emulador

Para pedidos existentes, simulateCampaignNotification usa a mesma transação
e política de eventos do comando estrito simulateCampaignPayment. O comando
continua rejeitando operações sem reserva. A entrada simulada de notificações
pode retornar deferred, applied ou unchanged. Deferred não autoriza entrega.

Antes da reserva, validar os campos comerciais e o valor recebido e manter
apenas o evento determinante em test_campaign_orders/{pedido}/pending_events/{operação}.
O documento é específico do pedido e da operação demo. Duplicatas não geram
escrita. Estorno prevalece sobre revisão, e revisão sobre confirmação.
A operação não é vinculada por uma notificação.

A reserva do servidor lê somente a chave escolhida, revalida o evento com
o pedido atual e grava vínculo e estado na mesma transação que remove a
pendência correspondente. A disputa entre notificação e reserva repete as
leituras transacionais. Uma referência diferente não consome a pendência.
A manutenção de pendências no emulador segue R5.10.

Ensaiar duplicatas, estorno, reembolso parcial, divergência de anunciante,
operação diferente e concorrência nas duas modalidades com o Firestore
Emulator. Sem webhook, autenticação externa, cobrança real ou alteração do
score. O Admin SDK não valida as regras de acesso de clientes. Para reverter,
desfazer R5.9 e recriar somente os dados descartáveis do ensaio.

### R5.10 — Pendências abandonadas no emulador

Parâmetros de ensaio, sem vigência comercial ou legal. O primeiro evento
aceito recebe firstSeenMs a partir da leitura do Firestore. Duplicatas e
mudanças de precedência não reiniciam o prazo. Após 24 horas (inclusive),
a reserva tardia de uma confirmação válida deixa o pedido em revisão.
Estorno prevalece e reembolso parcial continua exigindo revisão.
O campo expiredBeforeReservation identifica a reserva tardia.

A partir de 30 dias da primeira observação, chamar explicitamente
pruneSimulatedCampaignEvents com a referência do pedido no Firestore local.
Cada chamada transacional remove até 25 pendências vencidas, das mais antigas
para as mais recentes. Repetir até retornar zero. Não existe agendamento.
O resumo expiredEvents mantém contagens por tipo de evento determinante e
o instante da última limpeza, sem armazenar uma lista crescente de operações.
Não é um histórico financeiro individual. O pedido e os vínculos permanecem.

Quando ainda não há reserva, a limpeza envia o pedido pendente para revisão
e impede reativação automática por repetição. Uma operação diferente já
vinculada mantém seu estado. A transação relê o pedido se houver disputa.
Pendências de ensaios anteriores sem firstSeenMs não entram na consulta e
não podem ser aplicadas sem data válida. Usar dados descartáveis novos.

Testar foto e comunidade com o Firestore Emulator, incluindo 26 documentos,
repetição da limpeza, estorno e corrida com reserva. Sem rotina em produção
ou mudança de regras. Reverter R5.10 e recriar os dados descartáveis para
restaurar o ensaio anterior.

### R5.11 — Reconciliação administrativa no emulador

Comando interno para foto e comunidade. O chamador fornece a identidade
autenticada do operador separadamente da decisão. A transação consulta
a permissão platform:admin atual, exclui o anunciante e exige justificativa
de 1 a 500 caracteres após remover espaços nas extremidades. Usar apenas
dados sintéticos, sem dados pessoais ou bancários na justificativa.

Somente um pedido em revisão com confirmação integral expirada antes da
reserva pode ser aprovado. Na reserva, conservar o comprovante validado
para conferir novamente a operação, campanha, anunciante, modalidade,
versão, moeda e centavos. Contagens da limpeza e pedidos antigos sem
comprovante permitem apenas rejeição. Reembolso parcial invalida o
comprovante, inclusive durante a revisão. Estorno sempre prevalece.

Registrar em admin_reviews a decisão, operador, instante de leitura do
servidor, justificativa, pedido, operação, transição e comprovante disponível
na mesma transação. Uma aprovação e uma rejeição no máximo por pedido.
Repetir a mesma decisão pelo mesmo operador com a mesma justificativa
retorna false sem alterar o estado. Após aprovação e reembolso parcial,
só cabe rejeição. Rejeitar bloqueia entrega sem movimentar valores.

Testar no Firestore Emulator concorrência, suspensão, conflito de interesse,
divergência de vínculo e valor, limpeza, reembolso, repetição e estorno.
Sem endpoint, gateway, alteração de regras ou ativação em produção.
Para reverter, desfazer R5.11 e recriar os dados descartáveis do emulador.

### R5.12 — Auditoria financeira de campanhas simuladas

Executar auditSimulatedCampaign por referência de campanha e modalidade
no Firestore Emulator local. A transação de leitura compara pedido, vínculo
da operação, autorização, comprovante integral em BRL, decisões administrativas,
bloqueios, eventos de cobrança e agregados diários segundo o dia comercial
de cada modalidade. Conferir quantidade, CPM, gasto em milésimos de centavo
e orçamento. A unidade de cobrança é o evento de entrega. Registros de
exibição temporários podem expirar e não são a fonte contábil.

Na transação que autoriza, preservar em payment_evidence uma única evidência
com os campos comerciais, operação, tipo, valor recebido e origem da decisão.
Registrar também bloqueios efetivos por estorno e reembolso parcial. Isso
permite identificar reativação incompatível sem apagar consumo histórico.
Não reconstruir comprovantes antigos a partir do orçamento. Recriar os
ensaios descartáveis anteriores que não possuam essas evidências.

A saída contém apenas códigos de divergência. Lista vazia significa que
as verificações executadas passaram. Não concede entrega nem movimenta
saldo. Limite de 250 eventos e 250 dias por campanha, com uma leitura
adicional em cada consulta para detectar excesso e retornar incomplete.
O limite restringe o custo do ensaio. Não certificar campanhas incompletas.
O exame é pontual e não reconstitui a ordem temporal de cada cobrança.

Testar fotos e comunidades antes do pagamento, após consumo e após estorno,
reativação indevida, divergências simultâneas, repetição sem reparo e limite
de leitura. Sem endpoint, rotina agendada, gateway ou alteração de regras.
Reverter R5.12 e recriar os dados sintéticos para repetir o ensaio anterior.

### R5.13 — Auditoria da integração com Asaas

Base e8f10b46. Revisão estática sem consultar contas reais. O Quality Gate
de R5.12 encontrou campaign-financial-audit.ts fora do grafo de Functions.
O módulo agora reúne a gravação e a conferência de payment_evidence.
Preservados os campos, as transações e o limite de leitura. Compilação focada
e 28 testes locais de domínio e emulador aprovados.

- [Checkout](../payments/application/create-platform-checkout-session.handler.ts)
  cria platform_subscription com preço do plano. Ainda não há escopo de
  campanha em [BillingScope](../payments/domain/billing.model.ts).
- [paymentWebhook](../payments/application/payment-webhook.handler.ts) verifica
  a notificação e a [inbox](../payments/application/provider-webhook-inbox.service.ts)
  deduplica por provedor e ID do evento. Eventos distintos podem descrever
  o mesmo pagamento. Preservar a exclusividade entre operação e pedido.
- O [adaptador](../payments/infrastructure/providers/asaas.provider.ts)
  extrai paymentId, customerId e externalReference. Calcula amountCents
  arredondando payment.value em centavos e atribui BRL. Não presumir que
  esse valor comprova o receivedCents exigido na campanha. Validar semântica,
  moeda e valor com documentação e sandbox antes da ativação.
- [processAsaasEvent](../payments/application/provider-webhook-processor.service.ts)
  encaminha PAYMENT_CONFIRMED e PAYMENT_RECEIVED à liquidação recorrente.
  Distinguir também reembolsos, reversões e contestações por domínio.
  O [fluxo de campanha](../payments/application/campaign-delivery-authorization.ts)
  continua restrito a pedidos de teste e operações demo:.

**Próxima prioridade.** Ensaiar o roteamento isolado pelo vínculo reservado
no servidor entre provedor, ambiente, operação e pedido. Conferir cliente,
moeda e valor. Não confiar apenas em externalReference. Preservar assinaturas
e encaminhar eventos ambíguos para reconciliação sem conceder verba, mudar
plano ou cancelar contrato. Cobrir confirmação repetida, evento antecipado
e estorno tardio. Sem cobrança real. Para reverter, desfazer R5.13.

### R5.14 — Roteamento simulado de pagamentos

Base 1bc20b37. [routeSimulatedReceipt](../payments/application/campaign-delivery-authorization.ts)
é um ensaio interno com notificações normalizadas, sem conexão com a inbox
real ou o Asaas. Os testes preparam test_payment_routes por operação demo:
com finalidade, ambiente, provedor, cliente, referência, moeda e valor
reservados pelo servidor. Na campanha, conferir também anunciante e pedido.
A referência externa isolada nunca concede autorização.

Ler a reserva, o vínculo e o pedido na mesma transação usada pela política
de eventos. Sem vínculo final, uma notificação válida de campanha pode ficar
pendente até bindCampaignOperation. Estorno e reembolso parcial bloqueiam
consumo mesmo sem valor de recebimento. A decisão subscription apenas
classifica e nunca chama a liquidação. Conflitos, valor divergente ou reserva
ausente retornam reconcile sem gravação. Essa decisão ainda não cria uma
fila persistente. Erros de infraestrutura continuam propagados.

O [ensaio](../payments/domain/campaign-authorization.emulator.test.ts)
cobre fotos e comunidades, separação de assinaturas, divergências, notificação
antecipada, repetição e estorno. Não altera planos, regras ou checkout.
Próximo passo — registrar decisões pendentes com deduplicação e reprocessamento
no emulador antes de integrar uma entrada real. Reverter o commit R5.14
para remover o ensaio e restaurar a função transacional anterior.

### R5.15 — Persistência e reprocessamento no emulador

Base 732bd801. A [entrada simulada](../payments/application/campaign-delivery-authorization.ts)
receiveSimulatedReceipt grava apenas os campos normalizados em test_payment_inbox
antes de rotear. A chave combina provedor demo e ID da notificação. Repetição
idêntica retorna duplicate. Conteúdo divergente com a mesma chave gera
simulated_event_conflict sem sobrescrever o registro. Uma falha após a
primeira gravação deixa a notificação disponível para retrySimulatedReceipt.

Reprocessar por ID, sem aceitar novo conteúdo. A transação relê a reserva
e grava a decisão junto com os efeitos. Apenas reconcile permite nova tentativa.
deferred transfere a responsabilidade para pending_events do pedido, mantendo
a hora original. subscription apenas classifica. Confirmações fora da janela
CAMPAIGN_INBOX_WINDOW_MS permanecem em reconciliação. Estornos e reembolsos
parciais não expiram por esse critério.

[Ensaios](../payments/domain/campaign-authorization.emulator.test.ts) em foto
e comunidade cobrem duplicidade, conflito, prazo vencido, duas tentativas
simultâneas, entrega ao pedido e estorno com ID próprio. Sem agendamento,
webhook externo, cobrança ou alteração do fluxo real de assinaturas.
Reverter o commit R5.15 e descartar a coleção de teste para desfazer o ensaio.

### R5.16 — Prontidão para o sandbox do Asaas

Revisão estática de c859debe. O ensaio externo de campanhas ainda não está
pronto. Não houve consulta a segredos, alteração de configuração, deploy,
cadastro de cliente ou chamada ao gateway.

**Primeiro acesso, somente leitura.** O alias staging de [.firebaserc](../../../.firebaserc)
aponta para um projeto diferente de default e dev. Confirmar o projeto efetivo
e a chave exclusiva de homologação pelo gerenciador de segredos. Exigir
ASAAS_ENVIRONMENT=sandbox e https://api-sandbox.asaas.com/v3 antes de conectar.
Verificar autenticação com uma consulta de leitura sem registrar dados pessoais.
A configuração implantada e a conta externa não foram verificadas.
Preservar o bloqueio de chamadas externas no emulador. A URL de sandbox na
[configuração](../payments/config/asaas.config.ts) não remove esse bloqueio.

**Para o primeiro ensaio de campanha**

1. Criar um caminho restrito a staging para um pedido de teste, cliente
   sintético e cobrança avulsa. O [checkout](../payments/infrastructure/providers/asaas.provider.ts)
   existente usa RECURRENT e o comando atual cria platform_subscription.
   Reservar a operação no servidor por ambiente, provedor e pedido. Conservar
   as regras de exclusividade e impedir reutilização de dados demo.
2. Configurar no sandbox o webhook HTTPS de staging com token próprio.
   Reutilizar verificação e persistência existentes. No [processador](../payments/application/provider-webhook-processor.service.ts),
   identificar a reserva antes de aplicar efeitos recorrentes. A rota atual
   de campanha só aceita demo no emulador. Conferir operação, cliente,
   referência, moeda e valor integral em centavos. Reter divergências para
   reconciliação. Manter assinaturas existentes independentes.
3. Critério proposto para este ensaio de pagamento antecipado. Registrar
   PAYMENT_CONFIRMED sem liberar verba. Aceitar PAYMENT_RECEIVED mesmo se
   chegar primeiro, uma única vez, após conferir os dados. O simulador
   aceita ambos como autorização. Não transportar essa equivalência para
   o sandbox. Validar o significado de payment.value no caso escolhido.
   A modalidade comercial de produção continua aberta.

**Aceite.** Confirmar uma única autorização e uma entrega contabilizada.
Repetir a notificação sem novo crédito. Estornar e comprovar bloqueio de
nova entrega, preservando histórico e assinatura. Registrar apenas IDs de
teste e resultados. Encerrar o ensaio desativando a entrada experimental.
A próxima intervenção limita-se à verificação de conectividade em staging.

Fontes oficiais consultadas em 01/01/2027 —
[Sandbox](https://docs.asaas.com/docs/sandbox),
[Eventos de cobrança](https://docs.asaas.com/docs/webhook-para-cobrancas) e
[Webhooks](https://docs.asaas.com/docs/sobre-os-webhooks).

### R5.17 — Diagnóstico manual de autenticação no sandbox

Em GitHub Actions, escolher [Asaas staging read-only](../../../.github/workflows/asaas-staging-readonly.yml)
e executar em main. Sem entradas livres, agendamento ou execução por push.
O [diagnóstico](../../../scripts/admin/check-asaas-staging.mjs) consulta a
função createPlatformCheckoutSession em us-central1, sem invocá-la. Exigir
projeto entretenimento-staging, função ativa e ASAAS_ENVIRONMENT=sandbox.
Ler a versão de ASAAS_API_KEY referenciada pela função no Secret Manager
do projeto fixo. Se a referência for latest, o teste verifica a versão
atualmente resolvida e não comprova a versão carregada por instâncias antigas.

**Pré-requisitos de infraestrutura, fora deste commit**

No ambiente GitHub staging, restringir a main e configurar duas variáveis
sem credenciais. STAGING_WIF_PROVIDER contém o nome completo do provedor
Workload Identity Federation e STAGING_DIAGNOSTIC_SERVICE_ACCOUNT contém
o e-mail da conta de serviço dedicada no projeto de homologação. Restringir
a confiança OIDC no Google ao repositório, branch main, ambiente staging
e workflow acima. Autorizar a identidade federada a representar apenas essa
conta. Limitar a leitura a cloudfunctions.functions.get para a função e
secretmanager.versions.access para ASAAS_API_KEY de staging. Não copiar
a chave no GitHub. Este commit não concede permissões nem cria credenciais.

**Leitura do resultado**

- OK confirma autenticação do executor do GitHub com a credencial de
  homologação por [consulta cadastral](https://docs.asaas.com/reference/consultar-situacao-cadastral-da-conta).
  Não certifica aprovação cadastral, rede de saída da função, checkout ou webhook.
- STAGING_IDENTITY_NOT_CONFIGURED indica variável ausente ou inválida.
  Falha em auth exige conferir a federação. FUNCTION e SECRET identificam
  a etapa Google. NOT_SANDBOX ou NOT_SANDBOX_KEY interrompem antes do Asaas.
  ASAAS_HTTP_401_FAILED indica recusa de autenticação pelo provedor.
- Sem impressão de corpo, dados cadastrais ou chaves. Somente GET nas
  consultas de diagnóstico. A autenticação Google emite token temporário.
  Sem alteração de cobrança, webhook ou assinatura.

Doze [testes locais](../../../scripts/tests/check-asaas-staging.test.mjs)
com respostas fictícias aprovados, incluindo rejeição de produção e redirecionamento.
A confirmação externa depende de execução manual bem-sucedida.
Para remover o diagnóstico, reverter R5.17.

#### Inventário de identidade antes de repetir o diagnóstico

Na main em 187d4b66, [#2](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53140590099)
e [#3](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53140644369)
pararam em STAGING_IDENTITY_NOT_CONFIGURED. Ambas as variáveis chegaram
vazias ao job. A autenticação Google e a consulta ao Asaas ficaram pendentes.

No Cloud Shell autenticado, executar o bloco abaixo. Ele lista provedores GitHub
ativos e contas locais de staging separadamente, sem acessar segredos.

```bash
(
  set -euo pipefail
  project=entretenimento-staging
  pools=$(gcloud iam workload-identity-pools list --project="$project" --location=global --format=json)
  ids=$(jq -r '.[] | select(.state=="ACTIVE" and .disabled!=true) | .name | split("/")[-1]' <<<"$pools")
  while read -r id; do
    [[ -n "$id" ]] || continue
    gcloud iam workload-identity-pools providers list --project="$project" --location=global --workload-identity-pool="$id" --format=json |
      jq -c '.[] | select(.state=="ACTIVE" and .disabled!=true and .oidc.issuerUri=="https://token.actions.githubusercontent.com") | {name,attributeMapping,attributeCondition}'
  done <<<"$ids"
  gcloud iam service-accounts list --project="$project" --format=json |
    jq -r '.[] | select(.disabled!=true and (.email | endswith("@entretenimento-staging.iam.gserviceaccount.com"))) | .email'
  echo INVENTARIO_CONCLUIDO
)
```

Sem INVENTARIO_CONCLUIDO, descartar resultados parciais e conferir o erro.
Uma lista vazia só cobre os recursos visíveis no projeto consultado.
A listagem não comprova vínculo nem permissões. Antes de configurar, revisar
as condições do provedor para o repositório, main, workflow e ambiente staging,
o vínculo roles/iam.workloadIdentityUser da conta dedicada com o principal
federado e os acessos mínimos de R5.17. Se houver dúvida, interromper.
Não reutilizar a identidade de custos de produção nem ampliar IAM automaticamente.

Após confirmação, em Settings → Environments → staging → Environment variables,
usar o name completo do provedor em STAGING_WIF_PROVIDER e o e-mail da conta
em STAGING_DIAGNOSTIC_SERVICE_ACCOUNT. Só então repetir o workflow na main.

### R5.18.1 — Prazos e orçamento do catálogo de fotos e comunidades

As duas modalidades consultam community_boost_billing_config/current pelo
mesmo adaptador comercial na criação e aplicam promotionBoostTermsAllowed.
O CPM, a moeda e os orçamentos mínimo e máximo continuam na configuração
existente. Não há nova tabela nem preços sugeridos em produção.

- maxCampaignDays é opcional, inteiro de 1 a 90, em períodos de 24 horas.
  Ausência preserva 90 dias. Valor inválido bloqueia novas contratações.
  O limite não obriga a contratação de dias inteiros.
- Ao alterar condições, incrementar version e manter os metadados de auditoria.
  Campanhas existentes conservam datas, CPM e versão contratados.
  Para restaurar o prazo padrão, remover o campo em nova versão.
- Testes locais das duas políticas com Node 24, imports locais adaptados
  para .ts, 18 aprovados. Sem gravação em Firestore ou implantação.

Próxima decisão de catálogo: modelar perfil pessoal e profissional como
destinos distintos da identidade do anunciante, inicialmente indisponíveis.
Pacotes e vigências sazonais seguem pendentes. Manter a integração específica
do Asaas pausada até confirmar compatibilidade comercial. A
[política do provedor](https://central.ajuda.asaas.com/hc/pt-br/articles/54012368446491)
restringe atividades relevantes para a plataforma. Nenhum benefício altera
a reputação orgânica.

#### R5.18.1 — Recuperação do verificador de autoridade

No [Quality Gate de 257b4f49](https://github.com/entretenimento-sexual/entretenimento/actions/runs/53143772994)
o verificador ainda exigia coleções diretamente no handler. O motivo
community_boost_billing_config_required também mascarava a ausência de
uma referência real. A verificação passa a exigir as leituras pelo adaptador,
a conferir os dois caminhos no adaptador e a rejeitar acesso direto no handler.
Sem mudança de preço, permissão, runtime ou ativação de modalidades.
Validação local isolada da regra com os arquivos atuais e quatro mutações
negativas. A certificação completa depende do CI.

### R5.18.2 — Perfis pessoais e profissionais no catálogo

Após aprovação dos três workflows de 78ad33e6, a
[política comercial](../promotion-boost/promotion-boost.policy.ts) distingue
personal_profile e professional_profile. São destinos de publicidade.
A classificação não identifica quem paga, não concede autoridade comercial
e não decorre da natureza PF ou PJ da conta.

- normalizePromotionBoostCatalogTarget reconhece os dois destinos.
  promotionBoostCatalogAvailability informa contrato, criação e entrega
  desativados para ambos. Fotos, comunidades e vídeos consultam a política existente.
- O parser de campanhas continua recusando perfis na criação e na leitura
  de documentos. Sem migração, alteração de score, oferta na interface,
  definição de preços, cobrança ou ativação de provedor.
- Antes de liberar, definir elegibilidade e titularidade no servidor,
  condições comerciais versionadas, autorização financeira e regras de entrega.
  Próxima etapa do catálogo: pacotes e vigências, sem preços presumidos.
- Testes locais de domínio com Node 24 e extensões .ts nos imports locais:
  19 aprovados. Para desfazer, reverter este commit.

### R5.18.3 — Simulação de pacotes sazonais

[previewPromotionBoostPackage](../promotion-boost/promotion-boost.policy.ts)
recebe o catálogo versionado do servidor e o horário em milissegundos UTC.
Cada oferta define id, target, budgetCents, durationDays, validFrom e validUntil.
A janela inclui o início e exclui o fim. Para o mesmo id e destino deve haver
exatamente uma oferta vigente. A duração começa na simulação e pode ultrapassar
o fim da oferta. A contratação futura deverá recalcular as condições no servidor.

O orçamento limita gasto pelo CPM da configuração vigente, sem preço fixo,
garantia de impressões ou desconto automático. A prévia imutável registra
a versão e o CPM. Fotos e comunidades respeitam os limites comuns. Perfis e
vídeos seguem bloqueados. Nenhuma tabela publicada, cobrança, gravação,
integração com checkout ou alteração de score. Os valores de teste são fictícios.
Testes locais das duas políticas com Node 24 e extensões .ts nos imports locais:
21 aprovados. Para remover a simulação, reverter este commit.

### R5.18.4 — Seleção do provedor na abertura de assinaturas

Após os três workflows de e1a00ad4 aprovados, o
[checkout](../payments/application/create-platform-checkout-session.handler.ts)
passa a consumir a criação e o cancelamento de sessão de PaymentProviderPort.
O [módulo de composição](../payments/infrastructure/providers/platform-checkout-runtime.ts)
centraliza os segredos declarados, a escolha de adaptador e a URL de retorno.
A solicitação do cliente não seleciona o provedor. Manter o bloqueio de
recorrência antes da quota e ler a chave apenas após validar plano e mudança.
Falha de credencial interrompe a operação, sem fallback para o emulador.

O catálogo comercial e os pedidos simulados de campanha seguem separados.
Asaas continua sendo o único adaptador externo configurado. Antes de trocar,
revisar autenticação dos webhooks, conciliação, cancelamento e tratamento
dos contratos existentes pelo provedor de origem. Sem ativação, deploy,
alteração de preço ou autorização comercial.

Verificador de recorrência local aprovado. Ensaio isolado com dependências
fictícias cobriu bloqueio, emulador, leitura tardia, seleção externa e falha
do segredo. Para reverter, desfazer este commit incluindo o verificador.

#### R5.18.4 — Recuperação da compilação do checkout

No commit d3eb3fce, os três workflows falharam em TS2551. O contrato
parcial omitiu cancelCheckoutSession, usado para tentar cancelar uma sessão
externa criada antes de uma falha. O tipo passa a expor essa operação já
existente. verifyWebhook segue fora do contrato de checkout. Compilação
isolada em TypeScript 5.9.3 com strict reproduziu TS2551 antes e passou depois.

### R5.18.5 — Troca de provedor em operação (requisito, implantação pendente)

- Separar meio de pagamento (Pix, boleto, cartão) do adaptador (intermediador
  ou integração direta com banco/PSP). Permitir empresas simultâneas e
  distinguir cobrança avulsa de recorrência. Não presumir que todo provedor
  suporte todas as modalidades. O cliente escolhe somente meios elegíveis.
- Selecionar no servidor por configuração versionada e auditável, com ativação
  atômica e reversão para novas operações sem parar a plataforma. Trocas sem
  deploy exigem adaptadores previamente instalados, homologados e credenciados.
- Antes de chamar o provedor, reservar de forma transacional por pedido a rota
  com empresa, conta recebedora, ambiente, meio, versão e chave idempotente.
  Nunca persistir credenciais no pedido. Repetições reutilizam a reserva.
  Se o resultado for incerto, reconciliar antes de qualquer nova emissão.
  Não emitir Pix ou boleto duplicado ao trocar de rota.
- Desativar novas vendas separadamente da manutenção de cobranças antigas.
  Webhooks autenticados, consulta, baixa, cancelamento, estorno, disputa e
  renovação respeitam o vínculo original. Migrar assinaturas por processo
  próprio. Manter segredos históricos necessários sob gestão segura.
- Antes da liberação, simular troca A para B e reversão com pedido aberto,
  provedores simultâneos, falha após envio, eventos atrasados e repetidos,
  colisão de IDs entre contas e confirmação única do benefício. Sem rota
  elegível, bloquear apenas a modalidade afetada. Nenhum comprovante enviado
  pelo usuário autoriza benefício.

#### R5.18.5.1 — Decisão de rota em simulação

A [política](../payments/domain/payment-routing.policy.ts) recebe do servidor
pedido imutável, reserva anterior, tabela versionada e capacidades instaladas.
O menor inteiro positivo tem prioridade por meio, modalidade e ambiente.
Empate na primeira posição ou ausência de suporte na conta selecionada
bloqueia a nova venda sem encaminhamento automático a outra empresa.

- reserve propõe uma reserva para pedido sem vínculo. Persistir atomicamente
  antes de emitir. Usar IDs únicos por ambiente, sem reutilização entre contas.
- lookup mantém conta, versão e chave originais mesmo após troca ou reversão.
  Consultar o estado da operação, sem reemissão após resposta incerta.
- reconcile exige conferência de divergência ou indisponibilidade da conta
  original. unavailable indica falta de rota para venda nova.

[Três testes](../payments/domain/payment-routing.policy.test.ts) aprovados
com TypeScript estrito e Node. Empresas e capacidades são exemplos fictícios.
Sem alteração no checkout, conexão bancária ou emissão. A próxima etapa é
testar a reserva transacional concorrente no emulador. Ainda faltam o registro
real de adaptadores, a publicação auditada da tabela e a conciliação de eventos.
Reversão por remoção da política e testes, sem migração.

#### Recuperação da certificação de 30f22fad

O Quality Gate apontou a política de simulação fora do grafo implantável.
O verificador identifica seu teste específico por importação de valor e
chamada direta. Sem o consumidor, o arquivo volta a ser apontado como
órfão. Remover esse tratamento ao integrar a política ao checkout.
Três testes de domínio e cinco cenários isolados do verificador passaram.
O Pending Read parou na instalação do Edge após HTTP 429 da Microsoft e
falha de leitura da chave do repositório. Preservar a validação do navegador.

#### R5.18.5.2 — Reserva concorrente no emulador

O [ensaio de concorrência](../payments/domain/campaign-authorization.emulator.test.ts)
usa pedidos e contas sintéticos em projeto demo e exige Firestore local.
Duas transações leem o pedido e a reserva. Apenas na ausência de vínculo
a transação consulta a tabela e cria o documento por ID do pedido.
O resultado esperado é uma reserva e uma consulta. Após a troca A → B,
a repetição do primeiro pedido deve consultar A com a versão original,
enquanto um novo pedido deve reservar B. Alteração de valor exige conciliação
sem sobrescrever a reserva. Nenhum envio externo no callback reexecutável.

A transação existe somente no teste. O ensaio não garante emissão única
no provedor nem concessão única do benefício. Compilação isolada estrita
e três testes locais de política aprovados. Execução Firestore pelo Quality Gate.
Próximo risco a testar: notificações repetidas e IDs iguais em contas distintas.
Reversão por remoção deste ensaio, sem alteração no checkout.

#### R5.18.5.3 — Confirmações repetidas e colisões de identificadores

A [política de simulação](../payments/domain/payment-routing.policy.ts)
confere a captura sintética contra a rota reservada. Ambiente, provedor e
conta delimitam os identificadores do evento e da operação. O benefício
é único por ambiente e pedido, independentemente do número de notificações.
Uma renovação exige pedido próprio neste modelo.

O [teste transacional](../payments/domain/campaign-authorization.emulator.test.ts)
simula duas confirmações concorrentes, repetição, operação reapresentada
em outro pedido, segunda operação no mesmo pedido e IDs iguais em contas
e provedores distintos. Conflitos exigem revisão sem nova concessão.
Quatro testes locais da política passaram e os cenários de roteamento
compilaram em TypeScript estrito. Firestore é validado no Quality Gate.
A transação é exclusiva do ensaio. A autenticação externa é pressuposta.
Não modifica webhook, checkout, benefícios reais ou reversões.
Para reverter, desfazer este commit.

#### R5.18.5.4 — Ajustes após a troca do provedor em simulação

A [política](../payments/domain/payment-routing.policy.ts) usa a reserva original
e o identificador qualificado da operação. Um ajuste divergente retorna null
para reconciliação, sem alterar a autorização. O valor informado é o valor
original da cobrança. A simulação pressupõe eventos autenticados e classificados.

- Estorno integral ou cancelamento confirmado do pagamento encerra a autorização.
  Cancelar a renovação de assinatura é outra operação.
- Estorno parcial ou disputa aberta suspende a entrega para revisão. Decisão
  conservadora da simulação, sem resolução automática de disputa.
- Confirmação tardia não reativa a entrega. Repetir o ajuste não concede crédito.
  A versão da tabela de rotas independe da versão do preço contratado.

[Cinco testes locais](../payments/domain/payment-routing.policy.test.ts),
ESLint e compilação estrita do recorte aprovados. Sem mudança de webhook,
persistência de ajustes ou movimentação real. Reversão por remoção deste commit.

#### R5.18.5.5 — Configuração central de rotas em simulação

A [política](../payments/domain/payment-routing.policy.ts) prepara uma versão
imutável por ambiente a partir da versão esperada e das capacidades instaladas.
Aceita somente campos da rota, prioridade positiva e conta conhecida. Recusa
destino repetido, empate entre rotas ativas do mesmo meio e modalidade, versão
desatualizada e tabela vazia. Para suspender vendas, desativar explicitamente
as rotas. O retorno à configuração anterior cria uma versão nova.

No [emulador](../payments/domain/campaign-authorization.emulator.test.ts),
a gravação da tabela e do histórico ocorre na mesma transação com ator fictício.
Duas propostas sobre a mesma versão disputam a publicação. Somente uma deve
vencer. O ensaio restaura A após A → B e confere que o pedido vinculado a B
continua em B. Não há comando administrativo, implantação ou troca real.

Seis testes de domínio, ESLint dos arquivos alterados e compilação estrita
do recorte aprovados localmente. Firestore depende do Quality Gate.
Para desfazer, reverter o commit. Nenhuma migração de produção.

### R5.18.6 — Comandos administrativos de roteamento no emulador

[manageSimulatedRouting](../payments/application/campaign-delivery-authorization.ts)
é interno, restrito a Firestore local, coleção de teste e rotas sandbox.
O chamador confiável fornece UID e capacidades. O comando não é uma callable
e não autentica clientes. Antes de qualquer exposição exigir autenticação,
App Check, limites de uso e obtenção de UID e capacidades no servidor.

A transação consulta users com currentStaffPermissionAllows(platform:admin).
Exige motivo e versão esperada. publish valida a proposta. restore lê do
histórico a versão anterior indicada e a revalida. Histórico e tabela ativa
são gravados juntos, incluindo autor, horário de leitura do servidor, motivo,
ação, versão anterior e origem da restauração. Repetir uma versão vencida
não grava outra revisão. Sem alteração de cobranças ou segredos.

O [ensaio](../payments/domain/campaign-authorization.emulator.test.ts)
cobre ausência e revogação de permissão, motivo vazio, rejeição de produção,
concorrência e auditoria da reversão. Removida a exceção temporária de
R5.18.5.1, pois a política agora é importada pela aplicação. ESLint, compilação
isolada e seis testes de domínio aprovados localmente. O ensaio Firestore
depende do CI. Reversão pelo commit completo, sem migração de produção.

### R5.18.7 — Administração local das rotas de demonstração

A callable [managePaymentRouting](../payments/application/manage-routing.emulator.ts)
é registrada apenas para demo-entretenimento-purge-queue. Exige Functions
Emulator e endereços locais de Auth e Firestore. UID da autenticação,
platform:admin verificado antes da cota e dentro da transação. A política
canônica de App Check dispensa atestado no emulador. Cotas iniciais de teste
de 5 por minuto e 30 por hora por administrador. Sem export em produção.

- publish recebe action, expectedVersion, reason e routes com id, enabled
  e priority para cada opção pixA, pixB, boletoB e cardA, inclusive inativas.
  Destinos fictícios definidos no servidor. Nenhuma credencial aceita.
- restore recebe action, expectedVersion, reason e sourceVersion. A resposta
  retorna version. A tabela e o histórico usam test_routing_races/admin_sandbox.
- Sem painel, integração com o checkout, envio externo ou cobrança. Antes
  de exposição real validar App Check, contas habilitadas e autorização
  no ambiente de destino. Reverter pelo commit completo.

ESLint e sete testes de domínio locais aprovados. Ensaio isolado da callable
com dependências simuladas, sem chamada de rede ou teste ponta a ponta.

### R5.18.8 — Certificação integrada da administração local

Executar npm run test:payments:routing:e2e com dependências instaladas na
raiz e em functions. O [workflow](../../../.github/workflows/payment-routing-admin-e2e.yml)
inicia os emuladores isolados, incluindo Storage exigido pela inicialização.
O [teste](../../../scripts/tests/payment-routing-admin.e2e.mjs) exige projeto
demo e endereços locais antes de criar clientes. O SDK administrativo prepara
o usuário sintético e inspeciona o resultado. Todas as alterações da tabela
passam pela callable via SDK cliente.

Validar acesso anônimo, usuário sem permissão, tentativa de informar autor,
versão vencida, retirada de cargo na mesma sessão, publicação, restauração,
limite de cinco chamadas administrativas e histórico sem escritas indevidas.
O ensaio não certifica App Check de produção nem provedores externos.
Sem deploy ou alteração do checkout. Para remover o ensaio, reverter o commit.

### R6 — Administração e sazonalidade • depende das políticas de R2 a R5

Usar o painel existente com permissões mínimas. Permitir apenas parâmetros
tipados em faixas validadas no servidor. Fórmulas novas seguem revisão de
código. Reaproveitar a experiência de [reversão de comunidades](../community/community-ranking-rollout.policy.ts).
Cada versão registra autor, justificativa, escopo, valores anteriores e
novos, aprovador, vigência, fuso, precedência, limites e versão de retorno.

**Saída.** Ensaiar uma campanha de Carnaval, sobreposição, cancelamento,
reinício do agendador e expiração. Retornar à política então vigente sem
sobrescrever uma mudança posterior. Rejeitar valores inválidos, permissões
insuficientes e conflitos de versão. Reverter sem novo deploy de parâmetros.

### R7 — Simulação e experimentação • depende de R6

Comparar versões sobre a mesma amostra sintética ou autorizada e protegida.
Definir hipótese, segmentos, janela, limites de custo, sucesso e interrupção
antes de iniciar. Priorizar conexões recíprocas desejadas, acompanhadas de
diversidade, satisfação, denúncias, retenção, entrega comercial e custo por
mil recomendações. Evitar identificação de pessoas em grupos pequenos.

**Saída.** Reproduzir resultados por versão, demonstrar detecção de regressão
e praticar interrupção e retorno à versão estável. Qualquer exposição real
exige aprovação própria. Pesos e percentuais ilustrativos não são padrões.

### R8 — Resiliência e homologação • depende de R1.6 a R7

Manter procedimentos de incidente com responsável, sinal de alerta,
ação segura, reconciliação e teste de recuperação.

| Incidente | Ação a certificar | Evidência de recuperação |
| --- | --- | --- |
| Política inválida ou ranking indisponível | Restaurar versão certificada e revalidar acesso | Versão e ordem conferidas nas telas |
| Personalização indisponível | Usar ordenação contextual segura | Preferências obrigatórias preservadas |
| Divergência de contadores | Isolar a partição e reprocessar | Referência e projeção convergem |
| Falha comercial | Suspender entrega afetada e impedir cobrança sem evidência | Livro de registros reconciliado sem duplicidade |
| Falha de autorização | Bloquear a exposição afetada | Testes negativos e de restauração aprovados |
| Pico de carga | Limitar trabalho adiável e preservar revogações | Fila drenada e custo medido |

**Saída.** Definir metas com base nas medições e registrar limites de carga,
latência p95/p99, consumo, recuperação, perda tolerável e orçamento.
Exercitar falhas e reversão por domínio nos consumidores reais.

## SCORING-GOLD — Registro de aceite final

- [x] R1.6 e R1.7 para desenvolvimento, com inventário e auditoria automatizada
  no escopo da R1.7.18. O emulador confirmou 340 históricos, 207 elegíveis
  e 233 vínculos em f0788966.
- [ ] R2 a R4 validadas de ponta a ponta com privacidade, tempo e paginação.
- [ ] R5 validada para cada modalidade autorizada e demais explicitamente inativas.
- [ ] R6 e R7 demonstradas com gestão auditável, simulação, expiração e reversão.
- [ ] R8 validada com evidência de carga, incidentes, custos e navegadores.
- [ ] Registrar SHA, versões, links de CI, métricas, riscos residuais e decisão
  do responsável pelo aceite. Separar aprovação técnica da autorização de deploy.
