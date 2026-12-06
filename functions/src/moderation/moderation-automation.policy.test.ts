import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  countIndependentOpenCriticalReporters,
  evaluateModerationAutomation,
} from './moderation-automation.policy';

const base = {
  openReports: 0,
  openCriticalReports: 0,
  quarantinedDistinctTargets: 0,
  uniqueReporters: 0,
  confirmedViolations: 0,
  confirmedCriticalViolations: 0,
};

describe('moderation-automation.policy', () => {
  it('não suspende conta por volume bruto de denúncias', () => {
    const decision = evaluateModerationAutomation({
      mode: 'ENFORCE',
      signals: {
        ...base,
        openReports: 200,
        uniqueReporters: 200,
      },
    });

    assert.equal(decision.action, 'PRIORITIZE_REVIEW');
    assert.equal(decision.enforce, false);
  });

  it('prioriza imediatamente denúncia crítica sem suspender', () => {
    const decision = evaluateModerationAutomation({
      mode: 'ENFORCE',
      signals: {
        ...base,
        openCriticalReports: 1,
      },
    });

    assert.equal(decision.action, 'PRIORITIZE_REVIEW');
    assert.equal(decision.reason, 'critical_report');
    assert.equal(decision.enforce, false);
  });

  it('gera hold reversível após denúncias críticas independentes suficientes', () => {
    const decision = evaluateModerationAutomation({
      mode: 'SHADOW',
      openCriticalUniqueReporters: 3,
      signals: {
        ...base,
        openCriticalReports: 3,
        uniqueReporters: 3,
      },
    });

    assert.equal(decision.action, 'TEMPORARY_INTERACTION_HOLD');
    assert.equal(decision.reason, 'critical_report_volume');
    assert.equal(decision.enforce, false);
  });

  it('não usa denunciantes históricos ou não críticos para hold crítico', () => {
    for (const openCriticalUniqueReporters of [undefined, 0, 1, 2]) {
      const decision = evaluateModerationAutomation({
        mode: 'ENFORCE',
        signals: { ...base, openCriticalReports: 30, uniqueReporters: 50 },
        openCriticalUniqueReporters,
      });
      assert.equal(decision.action, 'PRIORITIZE_REVIEW');
      assert.equal(decision.enforce, false);
    }
  });

  it('conta apenas UIDs distintos em denúncias críticas abertas e qualificadas da janela', () => {
    const valid = {
      reporterUid: 'reporter-1',
      targetAuthorUid: 'target',
      status: 'open',
      automationCriticalSignal: true,
      automationWindowId: 'window',
    };
    const reports = [
      valid, { ...valid, status: 'reviewing' },
      { ...valid, reporterUid: 'reporter-2', status: 'reviewing' },
      { ...valid, reporterUid: 'rejected', status: 'rejected' },
      { ...valid, reporterUid: 'resolved', status: 'resolved' },
      { ...valid, reporterUid: 'ordinary', automationCriticalSignal: false },
      { ...valid, reporterUid: 'legacy', automationCriticalSignal: undefined },
      { ...valid, reporterUid: 'old', automationWindowId: 'old' },
      { ...valid, reporterUid: 'other', targetAuthorUid: 'other-target' },
      { ...valid, reporterUid: 'target' },
      { ...valid, reporterUid: null },
    ];
    assert.equal(countIndependentOpenCriticalReporters(reports, 'target', 'window'), 2);
    assert.equal(countIndependentOpenCriticalReporters([
      ...reports, { ...valid, reporterUid: 'reporter-3' },
    ], 'target', 'window'), 3);
  });

  it('pode sugerir hold por múltiplos alvos e denunciantes independentes', () => {
    const decision = evaluateModerationAutomation({
      mode: 'SHADOW',
      signals: {
        ...base,
        quarantinedDistinctTargets: 3,
        uniqueReporters: 6,
      },
    });

    assert.equal(decision.action, 'TEMPORARY_INTERACTION_HOLD');
    assert.equal(decision.enforce, false);
  });

  it('suspensão depende de infração confirmada e respeita shadow mode', () => {
    const shadow = evaluateModerationAutomation({
      mode: 'SHADOW',
      signals: {
        ...base,
        confirmedCriticalViolations: 1,
      },
    });
    const enforce = evaluateModerationAutomation({
      mode: 'ENFORCE',
      signals: {
        ...base,
        confirmedCriticalViolations: 1,
      },
    });

    assert.equal(shadow.action, 'SUSPEND_CONFIRMED');
    assert.equal(shadow.enforce, false);
    assert.equal(enforce.action, 'SUSPEND_CONFIRMED');
    assert.equal(enforce.enforce, true);
  });
});
