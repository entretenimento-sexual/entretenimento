import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(process.cwd());

function source(path: string): string {
  return readFileSync(resolve(ROOT, path), 'utf8');
}

function runtimeSources(directory: string): string[] {
  return readdirSync(resolve(ROOT, directory), { withFileTypes: true }).flatMap(entry => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return runtimeSources(path);
    return entry.isFile() && /\.ts$/.test(path) && !/\.(spec|test|d)\.ts$/.test(path) ? [path] : [];
  });
}

describe('Account 18+ admission and age assurance boundary', () => {
  it('não introduz consultas canônicas de idade no runtime dos módulos sociais', () => {
    const directories = [
      'functions/src/media', 'functions/src/chat', 'functions/src/community',
      'functions/src/discovery', 'functions/src/friendship',
      'src/app/media', 'src/app/chat-module', 'src/app/explore',
      'src/app/user-profile', 'src/app/layout/friend-management',
    ];
    const redundantRead = /\b(?:getCanonicalAgeEligibilityForUid|assertAdultAgeAccessEligibility|assertTrustedAdultAgeEligibility|assertVerifiedAdultAgeEligibility)\s*\(|\b(?:refreshTrustedSources|reconcileTrustedStateOncePerSession)\$\s*\(|['"](?:age_eligibility_records|refreshMyAgeEligibility)['"]/;
    const offenders = directories.flatMap(runtimeSources).filter(path => redundantRead.test(source(path)));
    expect(offenders).toEqual([]);
  });

  it('preserva autodeclaração histórica sem transformá-la em autorização', () => {
    const refresh = source(
      'functions/src/compliance/refresh-my-age-eligibility.handler.ts'
    );
    const access = source(
      'functions/src/account_lifecycle/interaction-access.policy.ts'
    );

    expect(refresh).toContain('adult_self_declarations');
    expect(refresh).toContain("status: 'SELF_DECLARED_ADULT'");
    expect(access).toContain('assertPlatformAccountAccessData');
    expect(access).toContain('interactionBlocked');
    expect(access).not.toContain('isTrustedAdultAgeDecision');
    expect(access).not.toContain("'verification_required'");
  });

  it('reconcilia uma vez por sessão antes de decidir o onboarding', () => {
    const service = source(
      'src/app/core/services/compliance/age-eligibility.service.ts'
    );
    const registerFlow = source(
      'src/app/register-module/data-access/register-flow.facade.ts'
    );

    expect(service).toContain('reconcileTrustedStateOncePerSession$');
    expect(service).toContain('reconciledUid');
    expect(registerFlow).toContain(
      'reconcileTrustedStateOncePerSession$()'
    );
    expect(registerFlow).toContain(
      'isCurrentAdultAccountAdmissionProjection(decision)'
    );
    expect(registerFlow).not.toContain(
      'isCurrentTrustedAdultAgeProjection(ageState)'
    );
  });

  it('não pede autodeclaração novamente na tela de verificação', () => {
    const component = source(
      'src/app/compliance/age-verification-page/age-verification-page.component.ts'
    );
    const template = source(
      'src/app/compliance/age-verification-page/age-verification-page.component.html'
    );

    // A declaração válida já registrada avança automaticamente.
    // A primeira declaração só é oferecida a quem ainda não foi admitido.
    // Revisão forte não pode ser uma exigência implícita do onboarding.
    expect(component).toContain('isCurrentAdultAccountAdmissionProjection(state)');
    expect(component).toContain('this.continued = true');
    expect(component).toContain('acceptSelfDeclaration$()');
    expect(component).not.toContain('requestInitialReview$()');
    expect(template).toContain('@if (vm.accessAllowed)');
    expect(template).toContain('@else if (vm.deniedUnderage)');
    expect(template).toContain('@else if (vm.reviewRequired)');
    expect(template).toContain('(click)="confirmAdult()"');
    expect(template).not.toContain('(click)="requestInitialReview()"');
  });

  it('mantém rotas sem age guard duplicado por feature', () => {
    const routing = source('src/app/app-routing.module.ts');

    expect(routing).not.toContain('ageEligibilityGuard');
    expect(routing).not.toContain('ageReverificationGuard');
    expect(routing).toContain('adultContentConsentGuard');
  });
});
