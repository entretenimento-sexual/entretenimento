# Núcleo canônico de scoring

## Diretriz permanente

Este diretório é a autoridade de fórmulas de score do backend. Serviços
contabilizam eventos e consomem políticas; não reproduzem seus cálculos.
O frontend apresenta projeções, sem autoridade sobre a pontuação.
Preservar elegibilidade, privacidade, moderação e limites de segurança.
Compatibilidade individual não equivale à relevância global.

## Inventário e migração

| Política | Autoridade / situação |
| --- | --- |
| Engajamento e ranking de mídia | media/media-engagement-score.ts (R1.1) |
| Audiência de mídia e vídeo | media/application, migração R1.2 |
| Retenção de vídeo | media/application, migração R1.2 |
| Trend score shadow | media/application, inventariar R1.2; OBSERVE_ONLY |
| Comunidades | Inventariar e migrar R1.3 |
| Perfis | Inventariar e migrar R1.4 |
| Contribuição autoral e visitas | Composição R1.5 |
| Publicações | Evolução R1.6 |

Os caminhos de domínio community/, profile/ e publication/ são metas,
não implementações existentes. O inventário ainda não é exaustivo.

## Política de engajamento de mídia (baseline histórico, sem mudança de modelo)

Autoridade: media/media-engagement-score.ts.
Entrada: contadores de reações, comentários e avaliações e média de
avaliações, além do breakdown de qualidade, segurança, audiência e retenção.
Contadores finitos não negativos são truncados para baixo; média limitada
a 0–5; scores arredondados e limitados a 0–100.

- Peso bruto: 2 × reações + 4 × comentários + 3 × avaliações × média / 5.
- Engajamento: clamp(round(18 × ln(1 + peso bruto)), 0, 100).
- Ranking sem sinais de vídeo: 25% qualidade, 45% engajamento, 30% segurança.
- Ranking com audiência ou retenção: 20% qualidade, 30% engajamento,
  10% audiência, 10% retenção, 30% segurança.
- Segurança não avaliada (null ou ausente): ranking zero.
- Sinais opcionais de vídeo ausentes valem zero na composição de vídeo.

Consumidores históricos de fotos e vídeos permanecem compatíveis via
reexportação, sem segunda implementação. A contabilização e autorização
de eventos permanecem sob responsabilidade dos serviços existentes.
Testes de regressão e auditorias de autoridade preservam a fórmula.
Não ativar trendScore em ranking, descoberta, notificações ou comércio
durante OBSERVE_ONLY.

## Governança

Alterações de pesos e fórmulas exigem versão explícita da política,
documentação, testes de regressão e calibração autorizada. A migração
R1.1 não altera pesos nem acrescenta versão a contratos persistidos.
Composição futura deve deduplicar eventos, evitar benefício artificial
de autointerações, normalizar contribuições e limitar saturação.
Não adicionar consultas sem justificativa.

## Encerramento R1.7

Inventariar todas as fórmulas, concentrar autoridades no núcleo por domínio,
documentar finalidade, entradas, pesos, normalização, versão, consumidores,
proteções e composição de cada política; eliminar autoridades concorrentes
e dupla contabilização; certificar auditoria automatizada e Quality Gate.
