// src/app/core/services/error-handler/application-error-presentation.policy.spec.ts
// -----------------------------------------------------------------------------
// APPLICATION ERROR PRESENTATION POLICY - CONTRACT TESTS
// -----------------------------------------------------------------------------

import { describe, expect, it } from 'vitest';

import {
  normalizeApplicationErrorInternalRoute,
  normalizeApplicationErrorPresentation,
} from './application-error-presentation.policy';

describe('application-error-presentation.policy', () => {
  it('aceita somente rotas internas seguras', () => {
    expect(
      normalizeApplicationErrorInternalRoute(
        '/subscription-plan?minimumRole=basic'
      )
    ).toBe('/subscription-plan?minimumRole=basic');

    expect(
      normalizeApplicationErrorInternalRoute('https://example.com/fora')
    ).toBeNull();
    expect(normalizeApplicationErrorInternalRoute('//example.com/fora')).toBeNull();
    expect(normalizeApplicationErrorInternalRoute('/\\example.com/fora')).toBeNull();
    expect(normalizeApplicationErrorInternalRoute('/rota\nquebrada')).toBeNull();
  });

  it('normaliza payload visual e remove rota inválida', () => {
    expect(
      normalizeApplicationErrorPresentation({
        surface: 'modal',
        severity: 'info',
        title: '  Plano necessário  ',
        primaryAction: {
          label: '  Continuar  ',
          route: 'https://example.com',
        },
      })
    ).toEqual({
      surface: 'modal',
      severity: 'info',
      title: 'Plano necessário',
      primaryAction: {
        label: 'Continuar',
      },
    });
  });

  it('autoriza recarregamento somente em modal sem rota concorrente', () => {
    const action = { label: 'Atualizar', reload: true as const };
    expect(normalizeApplicationErrorPresentation({ surface: 'modal', severity: 'warning', primaryAction: action }).primaryAction).toEqual(action);
    expect(normalizeApplicationErrorPresentation({ surface: 'snackbar', severity: 'warning', primaryAction: action }).primaryAction).toEqual({ label: 'Atualizar' });
    expect(normalizeApplicationErrorPresentation({ surface: 'modal', severity: 'warning', primaryAction: { ...action, route: '/perfil' } }).primaryAction).toEqual({ label: 'Atualizar', route: '/perfil' });
  });

  it('cai no padrão seguro para apresentação ausente', () => {
    expect(normalizeApplicationErrorPresentation(undefined)).toEqual({
      surface: 'snackbar',
      severity: 'error',
    });
  });
});
