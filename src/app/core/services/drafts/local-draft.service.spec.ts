import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LocalDraftService } from './local-draft.service';

describe('LocalDraftService', () => {
  let service: LocalDraftService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(LocalDraftService);
  });

  it('salva e restaura somente dados JSON simples', () => {
    expect(service.save('profile:user-1', {
      nickname: 'Alex',
      estado: 'RJ',
      nested: { enabled: true },
    })).toBe(true);

    expect(service.load('profile:user-1')).toEqual({
      nickname: 'Alex',
      estado: 'RJ',
      nested: { enabled: true },
    });
  });

  it('remove rascunho expirado', () => {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_000_000);
    service.save('room:new', { roomName: 'Sala' }, 60_000);

    nowSpy.mockReturnValue(1_061_000);
    expect(service.load('room:new')).toBeNull();
    nowSpy.mockRestore();
  });

  it('não persiste arquivos dentro do payload', () => {
    const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' });

    expect(service.save('upload:test', {
      title: 'Foto',
      file,
    })).toBe(true);

    expect(service.load('upload:test')).toEqual({
      title: 'Foto',
      file: null,
    });
  });

  it('filtra novos rascunhos de conclusão de cadastro', () => {
    service.save('profile-completion:user-1', {
      nickname: 'Alex', gender: 'homem', estado: 'RJ', orientation: 'bissexual', municipio: 'Rio de Janeiro',
    });

    const raw = localStorage.getItem('entretenimento:draft:v1:profile-completion:user-1')!;
    expect(JSON.parse(raw).value).toEqual({ nickname: 'Alex', gender: 'homem', estado: 'RJ' });
  });

  it('limpa rascunhos antigos de todas as contas e preserva o prazo e as outras chaves', () => {
    const prefix = 'entretenimento:draft:v1:';
    const now = Date.now();
    const legacy = {
      version: 1,
      savedAt: now - 60_000,
      expiresAt: now + 60_000,
      value: {
        nickname: 'Alex', gender: 'homem', estado: 'RJ', orientation: 'bissexual', municipio: 'Rio de Janeiro',
      },
    };
    localStorage.setItem(prefix + 'profile-completion:user-1', JSON.stringify(legacy));
    localStorage.setItem(prefix + 'profile-completion:user-2', JSON.stringify(legacy));
    localStorage.setItem(prefix + 'profile-completion:expired', JSON.stringify({ ...legacy, expiresAt: now - 1 }));
    localStorage.setItem(prefix + 'profile-completion:malformed', '{');
    localStorage.setItem(prefix + 'other:user-1', JSON.stringify(legacy));

    service.migrateProfileCompletionDrafts();

    for (const key of ['profile-completion:user-1', 'profile-completion:user-2']) {
      const raw = localStorage.getItem(prefix + key)!;
      expect(JSON.parse(raw)).toEqual({
        ...legacy,
        value: { nickname: 'Alex', gender: 'homem', estado: 'RJ' },
      });
    }
    expect(localStorage.getItem(prefix + 'profile-completion:expired')).toBeNull();
    expect(localStorage.getItem(prefix + 'profile-completion:malformed')).toBeNull();
    expect(localStorage.getItem(prefix + 'other:user-1')).toBe(JSON.stringify(legacy));
  });

  it('mantém edição de perfil exclusivamente em memória e não lê legado', () => {
    const key = 'profile-edit:user-1';
    const diskKey = 'entretenimento:draft:v1:' + key;
    service.syncProfileEditSession('user-1');
    localStorage.setItem(diskKey, JSON.stringify({
      version: 1, savedAt: Date.now(), expiresAt: Date.now() + 60_000,
      value: { descricao: 'legado' },
    }));
    expect(service.load(key)).toBeNull();
    expect(service.save(key, { orientation: 'private', descricao: 'draft' })).toBe(true);
    expect(service.load(key)).toEqual({ orientation: 'private', descricao: 'draft' });
    expect(JSON.parse(localStorage.getItem(diskKey)!).value).toEqual({ descricao: 'legado' });
    service.syncProfileEditSession('user-2');
    expect(localStorage.getItem(diskKey)).toBeNull();
    expect(service.load(key)).toBeNull();
    expect(service.save(key, { descricao: 'stale' })).toBe(false);
    service.syncProfileEditSession('user-1');
    expect(service.load(key)).toBeNull();
  });

  it('invalida geração mesmo no retorno A→B→A e preserva rascunho no mesmo UID', () => {
    const key = 'profile-edit:user-1';
    service.syncProfileEditSession('user-1');
    const epoch = service.captureProfileEditSession(key);
    expect(epoch).not.toBeNull();
    service.save(key, { descricao: 'private' });
    expect(localStorage.getItem('entretenimento:draft:v1:' + key)).toBeNull();
    service.syncProfileEditSession('user-1');
    expect(service.isProfileEditSessionCurrent(key, epoch)).toBe(true);
    expect(service.load(key)).toEqual({ descricao: 'private' });
    service.syncProfileEditSession('user-2');
    service.syncProfileEditSession('user-1');
    expect(service.isProfileEditSessionCurrent(key, epoch)).toBe(false);
    expect(service.load(key)).toBeNull();
    service.syncProfileEditSession(null);
    expect(service.captureProfileEditSession(key)).toBeNull();
  });

  it('remove explicitamente o rascunho', () => {
    service.save('onboarding:user-1', { gender: 'homem' });
    service.remove('onboarding:user-1');
    expect(service.load('onboarding:user-1')).toBeNull();
  });
});
