import { describe, expect, it } from 'vitest';
import {
  directChatExistingOnly, directChatOpenLabel,
  parseAdminDirectChatInitiationSettings,
  parseDirectChatInitiationProjection,
} from './direct-chat-initiation-policy.model';

describe('direct chat initiation policy projections', () => {
  const enabled = { schemaVersion: 1, revision: 2, mode: 'accepted-friendship' };

  it('limits a confirmed pause to history without treating beta or unknown as permission', () => {
    expect(directChatExistingOnly(null)).toBe(false);
    expect(directChatOpenLabel(null)).toBe('Conversar');
    expect(directChatExistingOnly({ revision: 1, mode: 'accepted-friendship' })).toBe(false);
    expect(directChatExistingOnly({ revision: 2, mode: 'paused' })).toBe(true);
    expect(directChatOpenLabel({ revision: 2, mode: 'paused' })).toBe('Abrir conversa existente');
  });

  it('never trusts cached or locally pending projection data', () => {
    expect(parseDirectChatInitiationProjection(enabled, false)).toBeNull();
    expect(parseDirectChatInitiationProjection(enabled, true)).toEqual({
      revision: 2, mode: 'accepted-friendship',
    });
  });

  it('rejects absent, unsupported or invalid data and accepts a confirmed pause', () => {
    for (const value of [undefined, null, {}, { ...enabled, mode: 'all-users' },
      { ...enabled, revision: 0 }, { ...enabled, schemaVersion: 2 }]) {
      expect(parseDirectChatInitiationProjection(value, true)).toBeNull();
    }
    expect(parseDirectChatInitiationProjection({ ...enabled, mode: 'paused' }, true)?.mode).toBe('paused');
  });

  it('distinguishes configured from effective mode and fails closed for malformed admin responses', () => {
    const value = { status: 'configured', revision: 3, configuredMode: 'accepted-friendship',
      effectiveMode: 'paused' };
    expect(parseAdminDirectChatInitiationSettings(value)).toEqual(value);
    expect(() => parseAdminDirectChatInitiationSettings({ ...value, revision: 0 })).toThrow();
    expect(() => parseAdminDirectChatInitiationSettings({ ...value, status: 'invalid' })).toThrow();
    expect(() => parseAdminDirectChatInitiationSettings({
      ...value, configuredMode: 'paused', effectiveMode: 'accepted-friendship',
    })).toThrow();
  });
});
