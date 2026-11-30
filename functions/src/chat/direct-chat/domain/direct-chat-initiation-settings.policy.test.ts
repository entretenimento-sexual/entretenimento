import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  effectiveDirectChatInitiationMode,
  nextDirectChatInitiationSettings,
  parseDirectChatInitiationChange,
  parseDirectChatInitiationSettings,
} from './direct-chat-initiation-settings.policy';

const enabled = { schemaVersion: 1, revision: 1, mode: 'accepted-friendship' };

describe('direct chat initiation administrative policy', () => {
  it('preserves beta bootstrap and allows strict persistent mode', () => {
    assert.equal(effectiveDirectChatInitiationMode(undefined, 'accepted-friendship', false),
      'accepted-friendship');
    assert.equal(effectiveDirectChatInitiationMode(undefined, 'accepted-friendship', true), 'paused');
  });

  it('keeps the emergency environment pause authoritative', () => {
    assert.equal(effectiveDirectChatInitiationMode(enabled, 'paused', false), 'paused');
    assert.equal(effectiveDirectChatInitiationMode(enabled, 'accepted-friendship', true),
      'accepted-friendship');
    assert.equal(effectiveDirectChatInitiationMode(
      { ...enabled, mode: 'paused' }, 'accepted-friendship', false), 'paused');
  });

  it('never enables creation from malformed persisted data', () => {
    for (const invalid of [null, {}, { ...enabled, revision: 0 }, { ...enabled, schemaVersion: 2 },
      { ...enabled, mode: 'all-users' }, { ...enabled, revision: 1.5 }]) {
      assert.equal(parseDirectChatInitiationSettings(invalid), null);
      assert.equal(effectiveDirectChatInitiationMode(invalid, 'accepted-friendship', false), 'paused');
    }
  });

  it('validates changes and rejects unsupported modes and unexpected fields', () => {
    const input = { expectedRevision: 0, mode: 'paused', reason: 'Pausa operacional' };
    assert.deepEqual(parseDirectChatInitiationChange(input), input);
    for (const invalid of [{ ...input, mode: 'all-users' }, { ...input, expectedRevision: -1 },
      { ...input, reason: 'x' }, { ...input, actorUid: 'spoofed' }]) {
      assert.throws(() => parseDirectChatInitiationChange(invalid));
    }
  });

  it('advances revisions including reversals without overwriting history', () => {
    const pause = parseDirectChatInitiationChange({
      expectedRevision: 0, mode: 'paused', reason: 'Pausa operacional',
    });
    const first = nextDirectChatInitiationSettings(undefined, pause);
    assert.equal(first.revision, 1);
    assert.throws(() => nextDirectChatInitiationSettings(first, pause));
    const resume = parseDirectChatInitiationChange({
      expectedRevision: 1, mode: 'accepted-friendship', reason: 'Retomada operacional',
    });
    assert.deepEqual(nextDirectChatInitiationSettings(first, resume), {
      schemaVersion: 1, revision: 2, mode: 'accepted-friendship',
    });
    assert.throws(() => nextDirectChatInitiationSettings({}, pause));
  });
});
