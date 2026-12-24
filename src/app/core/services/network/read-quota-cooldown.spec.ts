import { describe, expect, it } from 'vitest';
import { ReadQuotaCooldown } from './read-quota-cooldown';

const quota = (retryAfterMs?: unknown, code = 'functions/resource-exhausted') =>
  ({ code, details: { retryAfterMs } });

describe('ReadQuotaCooldown', () => {
  it('preserva o erro original até o limite temporal exato', () => {
    let now = 100;
    const gate = new ReadQuotaCooldown(() => now);
    const error = quota(5000);
    gate.record('a', error);
    now = 5099;
    expect(gate.active('a')?.error).toBe(error);
    now = 5100;
    expect(gate.active('a')).toBeUndefined();
  });

  it('não reduz o prazo por uma resposta concorrente mais curta', () => {
    let now = 100;
    const gate = new ReadQuotaCooldown(() => now);
    const longer = quota(5000);
    gate.record('a', longer);
    now = 200;
    gate.record('a', quota(1000));
    expect(gate.active('a')).toEqual({ until: 5100, error: longer });
  });

  it('prorroga o prazo quando uma resposta posterior exige espera maior', () => {
    let now = 100;
    const gate = new ReadQuotaCooldown(() => now);
    gate.record('a', quota(1000));
    now = 200;
    const longer = quota(5000);
    gate.record('a', longer);
    expect(gate.active('a')).toEqual({ until: 5200, error: longer });
  });

  it('isola usuários e instâncias de operações distintas', () => {
    const profiles = new ReadQuotaCooldown(() => 100);
    const media = new ReadQuotaCooldown(() => 100);
    const error = quota(5000);
    profiles.record('a', error);
    expect(profiles.active('a')?.error).toBe(error);
    expect(profiles.active('b')).toBeUndefined();
    expect(media.active('a')).toBeUndefined();
    media.record('a', quota(1000));
    expect(profiles.active('a')?.until).toBe(5100);
    expect(media.active('a')?.until).toBe(1100);
  });

  it('ignora erros não relacionados à quota e identidade ausente', () => {
    const gate = new ReadQuotaCooldown(() => 100);
    gate.record('a', quota(5000, 'functions/permission-denied'));
    gate.record('a', null);
    gate.record('', quota(5000));
    expect(gate.active('a')).toBeUndefined();
    expect(gate.active('')).toBeUndefined();
  });

  it('aceita o código de quota sem prefixo Firebase', () => {
    const gate = new ReadQuotaCooldown(() => 100);
    const error = quota(5000, 'resource-exhausted');
    gate.record('a', error);
    expect(gate.active('a')?.error).toBe(error);
  });

  it.each([undefined, null, NaN, Infinity, '5000'])(
    'aplica fallback de 60 segundos para prazo inválido %s',
    value => {
      const gate = new ReadQuotaCooldown(() => 100);
      gate.record('a', quota(value));
      expect(gate.active('a')?.until).toBe(60100);
    }
  );

  it.each([[0, 1000], [-1, 1000], [1000.5, 1001], [900000, 600000]])(
    'preserva a política existente de normalização %s para %s',
    (value, expected) => {
      const gate = new ReadQuotaCooldown(() => 100);
      gate.record('a', quota(value));
      expect(gate.active('a')?.until).toBe(100 + expected);
    }
  );
});
