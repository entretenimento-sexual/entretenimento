//src\app\shared\pipes\register-error-message.pipe.spec.ts
import { TestBed } from '@angular/core/testing';
import { RegisterErrorMessagePipe } from './register-error-message.pipe';
import { vi } from 'vitest';

describe('RegisterErrorMessagePipe', () => {
  let pipe: RegisterErrorMessagePipe;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [RegisterErrorMessagePipe] });
    pipe = TestBed.inject(RegisterErrorMessagePipe);
  });

  it('can load instance', () => {
    expect(pipe).toBeTruthy();
  });

  it('returns default message for unknown error', () => {
    const err = {} as Record<string, any>; // objeto vazio simula erro desconhecido
    expect(pipe.transform(err)).toEqual('Erro de validação.');
  });

  it('não registra o payload de validação', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      expect(pipe.transform({ required: true, value: 'private-value' })).toBe('Campo obrigatório.');
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  // Se quiser testar um código específico:
  // it('maps code X to default (or specific) message', () => {
  //   const err = { code: 'X' } as any;
  //   expect(pipe.transform(err)).toEqual('Erro de validação.');
  // });
});
