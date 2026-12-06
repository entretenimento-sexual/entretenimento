import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { describe, expect, it, vi } from 'vitest';

import { LocalDraftService } from 'src/app/core/services/drafts/local-draft.service';
import { ProfileEditDraftFacade } from './profile-edit-draft.facade';

describe('ProfileEditDraftFacade', () => {
  function createForm() {
    return new FormGroup({
      nickname: new FormControl('Alex'),
      estado: new FormControl('RJ'),
      municipio: new FormControl('Rio de Janeiro'),
      gender: new FormControl('homem'),
      orientation: new FormControl('heterossexual'),
      idade: new FormControl(30),
      partner1Orientation: new FormControl(''),
      partner2Orientation: new FormControl(''),
      descricao: new FormControl(''),
    });
  }

  function setup(draftService: {
    load: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    captureProfileEditSession?: ReturnType<typeof vi.fn>;
    isProfileEditSessionCurrent?: ReturnType<typeof vi.fn>;
  }) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ProfileEditDraftFacade,
        {
          provide: LocalDraftService,
          useValue: {
            captureProfileEditSession: vi.fn(() => 1),
            isProfileEditSessionCurrent: vi.fn(() => true),
            ...draftService,
          },
        },
      ],
    });

    return TestBed.inject(ProfileEditDraftFacade);
  }

  it('restaura somente campos permitidos e marca o form como dirty', () => {
    const load = vi.fn(() => ({
      nickname: 'Rascunho',
      descricao: 'Texto',
      campoInvalido: 'ignorar',
      gender: 'mulher',
    }));
    const facade = setup({
      load,
      save: vi.fn(),
      remove: vi.fn(),
    });
    const editForm = createForm();

    facade.bind(editForm, 'u1', () => false);
    facade.restore(editForm);

    expect(load).toHaveBeenCalledWith('profile-edit:u1');
    // Nickname canônico não pode ser restaurado por rascunho legado.
    expect(editForm.get('nickname')?.value).toBe('Alex');
    expect(editForm.get('descricao')?.value).toBe('Texto');
    expect(editForm.get('gender')?.value).toBe('homem');
    expect(editForm.dirty).toBe(true);
  });

  it('salva rascunho após debounce quando há alterações', async () => {
    vi.useFakeTimers();

    try {
      const save = vi.fn();
      const facade = setup({
        load: vi.fn(() => null),
        save,
        remove: vi.fn(),
      });
      const editForm = createForm();

      facade.bind(editForm, 'u1', () => false);
      facade.restore(editForm);

      editForm.get('descricao')?.setValue('Nova descrição');
      editForm.markAsDirty();
      await vi.advanceTimersByTimeAsync(500);

      expect(save).toHaveBeenCalledWith(
        'profile-edit:u1',
        expect.objectContaining({
          descricao: 'Nova descrição',
        })
      );
      expect(save.mock.lastCall?.[1]).not.toHaveProperty('nickname');
      expect(save.mock.lastCall?.[1]).not.toHaveProperty('gender');
    } finally {
      vi.useRealTimers();
    }
  });

  it('não salva enquanto o formulário está sendo persistido', async () => {
    vi.useFakeTimers();

    try {
      const save = vi.fn();
      const facade = setup({
        load: vi.fn(() => null),
        save,
        remove: vi.fn(),
      });
      const editForm = createForm();

      facade.bind(editForm, 'u1', () => true);
      facade.restore(editForm);

      editForm.get('descricao')?.setValue('Nova descrição');
      editForm.markAsDirty();
      await vi.advanceTimersByTimeAsync(500);

      expect(save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('não grava nem remove rascunho de nova sessão por callback atrasado', async () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn();
      const remove = vi.fn();
      const isCurrent = vi.fn(() => true);
      const facade = setup({
        load: vi.fn(() => null), save, remove,
        isProfileEditSessionCurrent: isCurrent,
      });
      const form = createForm();
      facade.bind(form, 'u1', () => false);
      facade.restore(form);
      form.get('descricao')?.setValue('Texto de uma sessão anterior');
      form.markAsDirty();
      isCurrent.mockReturnValue(false);
      await vi.advanceTimersByTimeAsync(500);
      facade.persist(form, false);
      facade.clearAfterSave(form);
      expect(save).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('descarta e limpa estado dirty', () => {
    const remove = vi.fn();
    const facade = setup({
      load: vi.fn(() => null),
      save: vi.fn(),
      remove,
    });
    const editForm = createForm();

    facade.bind(editForm, 'u1', () => false);
    facade.restore(editForm);
    editForm.markAsDirty();

    facade.discard(editForm);

    expect(remove).toHaveBeenCalledWith('profile-edit:u1');
    expect(editForm.dirty).toBe(false);
  });
});
