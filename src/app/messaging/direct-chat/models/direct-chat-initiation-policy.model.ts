export type DirectChatInitiationMode = 'accepted-friendship' | 'paused';

export interface DirectChatInitiationPolicyProjection {
  revision: number;
  mode: DirectChatInitiationMode;
}

export interface AdminDirectChatInitiationSettings {
  status: 'uninitialized' | 'configured' | 'invalid';
  revision: number;
  configuredMode: DirectChatInitiationMode | null;
  effectiveMode: DirectChatInitiationMode;
}

export interface DirectChatInitiationChange {
  expectedRevision: number;
  mode: DirectChatInitiationMode;
  reason: string;
}

function isMode(value: unknown): value is DirectChatInitiationMode {
  return value === 'accepted-friendship' || value === 'paused';
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function parseDirectChatInitiationProjection(
  value: unknown, confirmed: boolean
): DirectChatInitiationPolicyProjection | null {
  const input = record(value);
  const revision = input['revision'];
  const mode = input['mode'];
  return confirmed && input['schemaVersion'] === 1 && typeof revision === 'number'
    && Number.isSafeInteger(revision) && revision > 0 && isMode(mode)
    ? { revision, mode } : null;
}

export function parseAdminDirectChatInitiationSettings(value: unknown): AdminDirectChatInitiationSettings {
  const input = record(value);
  const status = input['status'];
  const revision = input['revision'];
  const configuredMode = input['configuredMode'];
  const effectiveMode = input['effectiveMode'];
  if ((status !== 'uninitialized' && status !== 'configured' && status !== 'invalid')
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
    || !isMode(effectiveMode)
    || (status === 'configured' ? revision < 1 || !isMode(configuredMode)
      : revision !== 0 || configuredMode !== null)
    || (status === 'invalid' && effectiveMode !== 'paused')
    || (configuredMode === 'paused' && effectiveMode !== 'paused')) {
    throw new Error('Resposta administrativa de política inválida.');
  }
  return { status, revision, configuredMode: configuredMode as DirectChatInitiationMode | null, effectiveMode };
}

/** A confirmed pause restricts intent; unknown is never an authorization. */
export function directChatExistingOnly(policy: DirectChatInitiationPolicyProjection | null): boolean {
  return policy?.mode === 'paused';
}

export function directChatOpenLabel(policy: DirectChatInitiationPolicyProjection | null): string {
  return directChatExistingOnly(policy) ? 'Abrir conversa existente' : 'Conversar';
}
