// src/app/core/services/error-handler/application-error-presentation.catalog.ts
// -----------------------------------------------------------------------------
// APPLICATION ERROR PRESENTATION CATALOG
// -----------------------------------------------------------------------------
// Catálogo global canônico para situações transversais da plataforma.
// Domínios específicos podem sobrescrever estas apresentações por contexto.
// -----------------------------------------------------------------------------

import type {
  ApplicationErrorPresentationMap,
} from './application-error-presentation.model';

export const COMMON_APPLICATION_ERROR_REASON_MESSAGES:
  Readonly<Record<string, string>> = Object.freeze({
    'pending-read-admission-upgrade-required':
      'Atualize a página para continuar consultando solicitações.',
    'pending-read-admission-draining':
      'As consultas de solicitações estão temporariamente indisponíveis durante uma atualização.',
    direct_chat_initiation_paused:
      'Novas conversas estão temporariamente suspensas. Conversas existentes autorizadas continuam disponíveis.',
    direct_chat_existing_only:
      'Não há conversa existente para abrir. Novas conversas não foram iniciadas.',
    plan_quote_changed:
      'O valor do plano foi atualizado. Recarregue os planos antes de continuar.',
    recurring_subscription_update_not_enabled:
      'A alteração automática para o próximo ciclo ainda não está disponível nesta assinatura.',
    recurring_plan_change_unavailable:
      'A assinatura atual não pode receber esta mudança de plano agora.',
    recurring_plan_change_already_scheduled:
      'Já existe uma mudança de plano aguardando o próximo ciclo.',
    recurring_plan_change_not_scheduled:
      'Não existe uma redução de plano agendada para cancelar.',
    recurring_plan_change_cancel_pending:
      'O cancelamento da mudança de plano ainda está sendo processado.',
    recurring_plan_change_cancel_window_closed:
      'A data efetiva desta mudança já foi alcançada e ela não pode mais ser cancelada.',
    downgrade_requires_lower_plan:
      'Selecione um plano inferior ao plano atualmente ativo.',
    terms_required:
      'Os Termos de Uso vigentes precisam ser aceitos para continuar usando os recursos sociais e adultos.',
    underage:
      'Esta plataforma é exclusiva para maiores de 18 anos. O acesso adulto não está disponível para esta conta.',
    review_required:
      'A verificação etária está em análise. Consulte o andamento em sua conta.',
    verification_required:
      'Conclua a verificação de maioridade para continuar usando recursos adultos e sociais.',
    official_claim_verification_required:
      'Conclua a verificação necessária para este vínculo antes de solicitar a Comunidade Oficial.',
    official_claim_verification_inactive:
      'A verificação usada para comprovar este vínculo está inativa ou vencida.',
    official_claim_target_inactive:
      'O Local ou a Organização selecionada não está ativo para receber um vínculo oficial.',
    official_claim_target_authority_mismatch:
      'Sua autoridade sobre o Local ou a Organização selecionada não pôde ser confirmada.',
    official_claim_unsupported_target:
      'Este tipo de vínculo oficial ainda não está disponível.',
    official_claim_evidence_authority_reference_mismatch:
      'A referência de autoridade do vínculo não corresponde mais ao registro canônico.',
    official_claim_evidence_authority_grant_invalid:
      'A verificação comercial necessária para este vínculo não pôde ser confirmada.',
    official_claim_evidence_authority_grant_inactive:
      'A verificação comercial necessária para este vínculo está inativa ou vencida.',
    official_claim_evidence_sponsor_organization_mismatch:
      'A organização vinculada à verificação não corresponde ao vínculo solicitado.',
    official_claim_evidence_venue_not_active:
      'O Local não está ativo para receber ou manter a verificação oficial.',
    official_claim_evidence_venue_authority_mismatch:
      'A autoridade sobre o Local não pôde ser revalidada.',
    official_claim_evidence_organization_kyb_invalid:
      'O KYB da Organização não pôde ser confirmado para esta verificação.',
    official_claim_evidence_organization_kyb_inactive:
      'O KYB da Organização está inativo, vencido ou precisa de revalidação.',
    official_claim_evidence_organization_not_active:
      'A Organização não está ativa para receber ou manter a verificação oficial.',
    official_claim_evidence_organization_authority_mismatch:
      'A representação autorizada da Organização não pôde ser revalidada.',
    official_claim_evidence_unsupported_source:
      'A fonte de verificação deste tipo de vínculo oficial ainda não está disponível.',
  });

export const COMMON_APPLICATION_ERROR_REASON_PRESENTATIONS:
  ApplicationErrorPresentationMap = Object.freeze({
    'pending-read-admission-upgrade-required': {
      surface: 'snackbar',
      severity: 'warning',
    },
    'pending-read-admission-draining': {
      surface: 'none',
      severity: 'info',
    },
    direct_chat_initiation_paused: { surface: 'snackbar', severity: 'warning' },
    direct_chat_existing_only: { surface: 'snackbar', severity: 'info' },
    plan_quote_changed: {
      surface: 'modal',
      severity: 'info',
      title: 'Valor do plano atualizado',
      detail:
        'Recarregue os planos para confirmar o preço vigente antes de continuar.',
      primaryAction: {
        label: 'Ver planos',
        route: '/subscription-plan',
      },
      dismissLabel: 'Agora não',
    },
    recurring_subscription_update_not_enabled: {
      surface: 'modal',
      severity: 'info',
      title: 'Mudança para o próximo ciclo indisponível',
      detail:
        'Sua assinatura atual continua sem alterações. Você poderá revisar as opções novamente mais tarde.',
      dismissLabel: 'Fechar',
    },
    recurring_plan_change_unavailable: {
      surface: 'modal',
      severity: 'warning',
      title: 'Mudança de plano indisponível',
      detail:
        'O estado atual da assinatura não permite agendar esta alteração agora.',
      dismissLabel: 'Fechar',
    },
    recurring_plan_change_already_scheduled: {
      surface: 'modal',
      severity: 'info',
      title: 'Mudança já agendada',
      detail:
        'Revise a alteração já programada na área da sua assinatura antes de solicitar outra.',
      primaryAction: {
        label: 'Ver assinatura',
        route: '/conta/assinatura',
      },
      dismissLabel: 'Fechar',
    },
    recurring_plan_change_not_scheduled: {
      surface: 'modal',
      severity: 'info',
      title: 'Nenhuma redução agendada',
      detail:
        'Não há uma redução de plano pendente para cancelar.',
      dismissLabel: 'Fechar',
    },
    recurring_plan_change_cancel_pending: {
      surface: 'modal',
      severity: 'info',
      title: 'Cancelamento em andamento',
      detail:
        'A restauração do plano atual ainda está sendo confirmada no provedor.',
      dismissLabel: 'Fechar',
    },
    recurring_plan_change_cancel_window_closed: {
      surface: 'modal',
      severity: 'warning',
      title: 'Prazo de cancelamento encerrado',
      detail:
        'A data efetiva da mudança já foi alcançada. Consulte o estado atual da assinatura.',
      primaryAction: {
        label: 'Ver assinatura',
        route: '/conta/assinatura',
      },
      dismissLabel: 'Fechar',
    },
    downgrade_requires_lower_plan: {
      surface: 'modal',
      severity: 'info',
      title: 'Escolha um plano inferior',
      detail:
        'Esta ação é exclusiva para redução de plano no próximo ciclo.',
      dismissLabel: 'Fechar',
    },
    verification_required: {
      surface: 'modal',
      severity: 'info',
      title: 'Verificação de maioridade necessária',
      detail:
        'Conclua a verificação de maioridade antes de continuar usando recursos adultos e sociais.',
      primaryAction: {
        label: 'Verificar agora',
        route: '/adulto/verificar-idade',
      },
      dismissLabel: 'Agora não',
    },
    'recent-authentication-required': {
      surface: 'modal',
      severity: 'warning',
      title: 'Confirme sua identidade novamente',
      detail:
        'Esta alteração é sensível e exige uma autenticação recente antes de continuar.',
    },
    terms_required: {
      surface: 'modal',
      severity: 'warning',
      title: 'Aceite dos Termos necessário',
      detail: 'Para continuar usando os recursos sociais e adultos, reveja os Termos vigentes e confirme sua decisão. Sua conta e seus dados permanecem preservados.',
      primaryAction: { label: 'Ler Termos', route: '/register/aceitar-termos' },
      dismissLabel: 'Agora não',
    },
    underage: {
      surface: 'modal',
      severity: 'warning',
      title: 'Acesso exclusivo para maiores de 18 anos',
      detail: 'O acesso social e adulto não está disponível para esta conta. Consulte o status da conta para verificar informações e opções de revisão.',
      primaryAction: { label: 'Ver status da conta', route: '/conta/status' },
      dismissLabel: 'Fechar',
    },
    review_required: {
      surface: 'modal',
      severity: 'warning',
      title: 'Verificação de maioridade em análise',
      detail: 'Sua solicitação está em análise. Não é necessário repetir a declaração. Consulte o andamento da conta.',
      primaryAction: { label: 'Ver status da conta', route: '/conta/status' },
      dismissLabel: 'Fechar',
    },
    current_terms_required: {
      surface: 'modal',
      severity: 'info',
      title: 'Termos atualizados',
      detail:
        'Revise e aceite a versão vigente antes de continuar usando recursos sociais da plataforma.',
      primaryAction: {
        label: 'Revisar termos',
        route: '/register/aceitar-termos',
      },
      dismissLabel: 'Agora não',
    },
    age_reverification_required: {
      surface: 'modal',
      severity: 'warning',
      title: 'Confirmação de maioridade necessária',
      detail:
        'Conclua a reverificação de maioridade para voltar a acessar os recursos adultos e sociais.',
      primaryAction: {
        label: 'Revalidar agora',
        route: '/adulto/revalidar',
      },
      dismissLabel: 'Agora não',
    },
    adult_access_required: {
      surface: 'modal',
      severity: 'warning',
      title: 'Acesso adulto indisponível',
      detail:
        'Esta conta não atende a uma condição de acesso adulto. Consulte o status para entender o motivo e as opções disponíveis.',
      primaryAction: {
        label: 'Ver situação da conta',
        route: '/conta/status',
      },
      dismissLabel: 'Fechar',
    },
    adult_access_denied: {
      surface: 'modal',
      severity: 'warning',
      title: 'Acesso adulto indisponível',
      detail:
        'Consulte o status da conta para verificar as opções disponíveis e eventuais ações necessárias.',
      primaryAction: {
        label: 'Ver status da conta',
        route: '/conta/status',
      },
      dismissLabel: 'Fechar',
    },
    account_restricted: {
      surface: 'modal',
      severity: 'warning',
      title: 'Acesso social temporariamente indisponível',
      detail:
        'Consulte o status da conta para entender a restrição e as opções disponíveis.',
      primaryAction: {
        label: 'Ver status da conta',
        route: '/conta/status',
      },
      dismissLabel: 'Fechar',
    },
    official_claim_verification_required: {
      surface: 'modal',
      severity: 'warning',
      title: 'Verificação necessária',
      detail:
        'Locais exigem verificação comercial ativa. Organizações exigem KYB válido e representação autorizada ativa.',
      dismissLabel: 'Entendi',
    },
    official_claim_verification_inactive: {
      surface: 'modal',
      severity: 'warning',
      title: 'Verificação inativa',
      detail:
        'Regularize a verificação do vínculo antes de reenviar a solicitação.',
      dismissLabel: 'Entendi',
    },
    official_claim_target_inactive: {
      surface: 'modal',
      severity: 'warning',
      title: 'Vínculo indisponível',
      detail:
        'Ative ou regularize o Local ou a Organização antes de solicitar a Comunidade Oficial.',
      dismissLabel: 'Entendi',
    },
    official_claim_target_authority_mismatch: {
      surface: 'modal',
      severity: 'warning',
      title: 'Autoridade não confirmada',
      detail:
        'O servidor não encontrou uma autoridade canônica ativa que permita representar este vínculo.',
      dismissLabel: 'Entendi',
    },
    official_claim_unsupported_target: {
      surface: 'snackbar',
      severity: 'info',
    },
    official_claim_evidence_authority_reference_mismatch: {
      surface: 'modal',
      severity: 'warning',
      title: 'Autoridade precisa ser revalidada',
      detail:
        'O registro canônico de autoridade mudou desde o envio da solicitação.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_authority_grant_invalid: {
      surface: 'modal',
      severity: 'warning',
      title: 'Verificação comercial não confirmada',
      detail:
        'A aprovação foi bloqueada porque a fonte canônica de verificação não é válida.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_authority_grant_inactive: {
      surface: 'modal',
      severity: 'warning',
      title: 'Verificação comercial inativa',
      detail:
        'A aprovação foi bloqueada porque a verificação comercial expirou ou foi desativada.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_sponsor_organization_mismatch: {
      surface: 'modal',
      severity: 'warning',
      title: 'Organização divergente',
      detail:
        'A organização registrada na fonte canônica não corresponde à solicitação.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_venue_not_active: {
      surface: 'modal',
      severity: 'warning',
      title: 'Local inativo',
      detail:
        'O Local precisa estar ativo no registro canônico para que a aprovação prossiga.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_venue_authority_mismatch: {
      surface: 'modal',
      severity: 'warning',
      title: 'Autoridade do Local divergente',
      detail:
        'O vínculo atual de proprietário ou gestor não confirma mais a autoridade declarada.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_organization_kyb_invalid: {
      surface: 'modal',
      severity: 'warning',
      title: 'KYB não confirmado',
      detail:
        'A aprovação foi bloqueada porque o KYB canônico da Organização não é válido.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_organization_kyb_inactive: {
      surface: 'modal',
      severity: 'warning',
      title: 'KYB inativo',
      detail:
        'A aprovação foi bloqueada porque o KYB venceu, foi revogado ou precisa de revalidação.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_organization_not_active: {
      surface: 'modal',
      severity: 'warning',
      title: 'Organização inativa',
      detail:
        'A Organização precisa estar ativa no registro canônico para que a aprovação prossiga.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_organization_authority_mismatch: {
      surface: 'modal',
      severity: 'warning',
      title: 'Representação não confirmada',
      detail:
        'A representação autorizada mudou, expirou ou não possui mais o escopo necessário.',
      dismissLabel: 'Fechar',
    },
    official_claim_evidence_unsupported_source: {
      surface: 'modal',
      severity: 'info',
      title: 'Fonte de verificação indisponível',
      detail:
        'Este tipo de vínculo permanece bloqueado até existir uma fonte canônica suportada.',
      dismissLabel: 'Fechar',
    },
  });

export const COMMON_APPLICATION_ERROR_RECOMMENDED_ACTION_PRESENTATIONS:
  ApplicationErrorPresentationMap = Object.freeze({
    accept_current_terms: {
      surface: 'modal',
      severity: 'info',
      title: 'Termos atualizados',
      detail:
        'Revise e aceite a versão vigente para continuar.',
      primaryAction: {
        label: 'Revisar termos',
        route: '/register/aceitar-termos',
      },
      dismissLabel: 'Agora não',
    },
    complete_age_verification: {
      surface: 'modal',
      severity: 'info',
      title: 'Verificação de maioridade necessária',
      detail:
        'Conclua a verificação de maioridade antes de continuar.',
      primaryAction: {
        label: 'Verificar agora',
        route: '/adulto/verificar-idade',
      },
      dismissLabel: 'Agora não',
    },
    complete_age_reverification: {
      surface: 'modal',
      severity: 'warning',
      title: 'Confirmação de maioridade necessária',
      detail:
        'Conclua a reverificação de maioridade para continuar.',
      primaryAction: {
        label: 'Revalidar agora',
        route: '/adulto/revalidar',
      },
      dismissLabel: 'Agora não',
    },
    confirm_adult_access: {
      surface: 'modal',
      severity: 'warning',
      title: 'Acesso adulto indisponível',
      detail:
        'Consulte o status da conta para identificar as condições de acesso adulto e eventuais ações necessárias.',
      primaryAction: {
        label: 'Ver status da conta',
        route: '/conta/status',
      },
      dismissLabel: 'Fechar',
    },
    review_account: {
      surface: 'modal',
      severity: 'warning',
      title: 'Verifique o status da sua conta',
      detail:
        'Há uma condição da conta que precisa ser consultada antes de continuar.',
      primaryAction: {
        label: 'Ver status da conta',
        route: '/conta/status',
      },
      dismissLabel: 'Fechar',
    },
    complete_profile: {
      surface: 'modal',
      severity: 'info',
      title: 'Complete seu perfil',
      detail:
        'Finalize os dados obrigatórios do perfil para liberar esta experiência.',
      primaryAction: {
        label: 'Finalizar perfil',
        route: '/register/finalizar-cadastro',
      },
      dismissLabel: 'Agora não',
    },
    upgrade_subscription: {
      surface: 'modal',
      severity: 'info',
      title: 'Seu plano atual precisa ser atualizado',
      detail:
        'A configuração atual permanece preservada. Compare os planos disponíveis para liberar esta opção.',
      primaryAction: {
        label: 'Ver planos',
        route: '/subscription-plan',
      },
      dismissLabel: 'Agora não',
    },
  });

export const COMMON_APPLICATION_ERROR_CODE_PRESENTATIONS:
  ApplicationErrorPresentationMap = Object.freeze({
    'auth/requires-recent-login': {
      surface: 'modal',
      severity: 'warning',
      title: 'Confirme sua identidade novamente',
      detail:
        'Esta alteração é sensível e exige uma autenticação recente antes de continuar.',
    },
  });
