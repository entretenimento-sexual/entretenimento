import { TestBed } from '@angular/core/testing';
import { AuthSessionService } from '@core/services/autentication/auth/auth-session.service';
import { Functions } from '@angular/fire/functions';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PublicProfileReadBoundaryService,
  type PublicProfileReadResponse,
} from './public-profile-read-boundary.service';

// AngularFire expõe wrappers que podem ter sido vinculados antes do
// vi.mock. Substituímos apenas a callable privada da instância testada,
// sem simular um objeto Functions inválido nem fazer chamadas de rede.
const callable = vi.fn();

const page = (uid = 'allowed-owner'): PublicProfileReadResponse => ({
  items: [{ uid, nickname: 'Perfil público' }],
  nextCursor: null,
  reachedEnd: true,
  fetchedAt: 1,
  scanned: 1,
});

describe('PublicProfileReadBoundaryService: proteção de quota por sessão', () => {
  let auth: { currentUser: { uid: string } | null };
  let service: PublicProfileReadBoundaryService;
  let uid$: BehaviorSubject<string | null>;
  let terminationVersion: number;

  beforeEach(() => {
    callable.mockReset();
    auth = { currentUser: { uid: 'viewer-a' } };
    uid$ = new BehaviorSubject<string | null>('viewer-a');
    terminationVersion = 0;
    TestBed.configureTestingModule({
      providers: [
        PublicProfileReadBoundaryService,
        { provide: AuthSessionService, useValue: {
          get currentAuthUser() { return auth.currentUser; },
          uid$,
          get terminationVersionSnapshot() { return terminationVersion; },
          isTerminatingSnapshot: false,
        } },
        { provide: Functions, useValue: {} },
      ],
    });
    service = TestBed.inject(PublicProfileReadBoundaryService);
    // O field readonly de TypeScript é propriedade de instância em runtime.
    // Evita dependência da resolução de módulos AngularFire no Vitest.
    if (!Reflect.set(service, 'getPublicProfilesPageCallable', callable)) {
      throw new Error('Não foi possível substituir a Callable no teste');
    }
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('compartilha um único POST simultâneo sem manter resultado após conclusão', async () => {
    let complete!: (value: { data: PublicProfileReadResponse }) => void;
    callable.mockImplementation(() => new Promise((resolve) => {
      complete = resolve;
    }));

    const request = { uids: ['owner-1'] };
    const first = firstValueFrom(service.read$(request));
    const second = firstValueFrom(service.read$(request));
    expect(callable).toHaveBeenCalledTimes(1);

    complete({ data: page('owner-1') });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(page('owner-1'));
    expect(b).toEqual(page('owner-1'));

    callable.mockResolvedValueOnce({ data: page('owner-1') });
    await firstValueFrom(service.read$(request));
    expect(callable).toHaveBeenCalledTimes(2);
  });

  it('revalidação explícita não compartilha autorização pendente', async () => {
    const complete: Array<(value: { data: PublicProfileReadResponse }) => void> = [];
    callable.mockImplementation(() => new Promise(resolve => complete.push(resolve)));
    const old = firstValueFrom(service.readByUids$(['owner-1']));
    const fresh = firstValueFrom(service.readByUids$(['owner-1'], true));
    expect(callable).toHaveBeenCalledTimes(2);
    complete[1]({ data: page('fresh') });
    await expect(fresh).resolves.toEqual(page('fresh'));
    complete[0]({ data: page('old') });
    await expect(old).resolves.toEqual(page('old'));
  });

  it('faz nova consulta quando as preferências mudam com uma leitura em andamento', async () => {
    let completePrevious!: (value: { data: PublicProfileReadResponse }) => void;
    callable.mockImplementationOnce(() => new Promise((resolve) => {
      completePrevious = resolve;
    }));
    callable.mockResolvedValueOnce({ data: page('new-result') });

    const request = { mode: 'all' as const, pageSize: 24 };
    const previous = firstValueFrom(service.read$(request, 100));
    const current = firstValueFrom(service.read$(request, 101));
    expect(callable.mock.calls).toEqual([[request], [request]]);
    await expect(current).resolves.toEqual(page('new-result'));

    completePrevious({ data: page('old-result') });
    await expect(previous).resolves.toEqual(page('old-result'));
  });

  it('separa gerações invalidadas mantendo deduplicação dentro da mesma geração', async () => {
    const complete: Array<(value: { data: PublicProfileReadResponse }) => void> = [];
    callable.mockImplementation(() => new Promise(resolve => complete.push(resolve)));
    const request = { mode: 'all' as const, pageSize: 24 };
    const previous = firstValueFrom(service.read$(request, 100, 1));
    const current = firstValueFrom(service.read$(request, 100, 2));
    const sameGeneration = firstValueFrom(service.read$(request, 100, 2));
    expect(callable.mock.calls).toEqual([[request], [request]]);
    complete[1]({ data: page('allowed') });
    await expect(current).resolves.toEqual(page('allowed'));
    await expect(sameGeneration).resolves.toEqual(page('allowed'));
    complete[0]({ data: page('revoked') });
    await expect(previous).resolves.toEqual(page('revoked'));
  });

  it('mantém deduplicação em voo quando o componente é destruído e remontado', async () => {
    let complete!: (value: { data: PublicProfileReadResponse }) => void;
    callable.mockImplementation(() => new Promise((resolve) => {
      complete = resolve;
    }));

    const request = { uids: ['owner-1'] };
    const obsoleteSubscription = service.read$(request).subscribe();
    expect(callable).toHaveBeenCalledTimes(1);

    // A rota deixa de usar a resposta, mas a Promise HTTP continua em voo.
    obsoleteSubscription.unsubscribe();

    // A mesma identidade volta antes da resolução: não iniciar outro POST.
    const activeResult = firstValueFrom(service.read$(request));
    expect(callable).toHaveBeenCalledTimes(1);

    complete({ data: page('owner-1') });
    await expect(activeResult).resolves.toEqual(page('owner-1'));

    // Concluída a chamada, uma nova visita exige nova autorização backend.
    callable.mockResolvedValueOnce({ data: page('owner-1') });
    await expect(firstValueFrom(service.read$(request)))
      .resolves.toEqual(page('owner-1'));
    expect(callable).toHaveBeenCalledTimes(2);
  });

  it('não compartilha uma solicitação pendente entre UIDs de viewers distintos', async () => {
    const completions: Array<(value: { data: PublicProfileReadResponse }) => void> = [];
    callable.mockImplementation(() => new Promise((resolve) => {
      completions.push(resolve);
    }));

    const request = { uids: ['owner-1'] };
    const abandoned = service.read$(request).subscribe();
    abandoned.unsubscribe();

    auth.currentUser = { uid: 'viewer-b' };
    uid$.next('viewer-b');
    const viewerBResult = firstValueFrom(service.read$(request));
    expect(callable).toHaveBeenCalledTimes(2);

    completions[0]({ data: page('owner-1') });
    completions[1]({ data: page('owner-1') });
    await expect(viewerBResult).resolves.toEqual(page('owner-1'));
  });

  it('descarta resposta anterior à troca de sessão, inclusive retorno ao mesmo UID', async () => {
    let complete!: (value: { data: PublicProfileReadResponse }) => void;
    callable.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const seen: PublicProfileReadResponse[] = [];
    const old = service.read$({ uids: ['owner-1'] }).subscribe(value => seen.push(value));
    terminationVersion++;
    auth.currentUser = null;
    uid$.next(null);
    expect(old.closed).toBe(true);
    auth.currentUser = { uid: 'viewer-a' };
    uid$.next('viewer-a');
    callable.mockResolvedValueOnce({ data: page('fresh') });
    await expect(firstValueFrom(service.read$({ uids: ['owner-1'] }))).resolves.toEqual(page('fresh'));
    complete({ data: page('old') });
    await Promise.resolve();
    expect(seen).toEqual([]);
    expect(callable).toHaveBeenCalledTimes(2);
  });

  it('respeita retryAfter do servidor e impede novas chamadas do mesmo UID', async () => {
    const quotaError = Object.assign(new Error('Muitas consultas'), {
      code: 'functions/resource-exhausted',
      details: { retryAfterMs: 45_000 },
    });
    callable.mockRejectedValueOnce(quotaError);

    await expect(firstValueFrom(service.read$({ uids: ['a'] })))
      .rejects.toBe(quotaError);
    await expect(firstValueFrom(service.read$({ mode: 'all', pageSize: 24 })))
      .rejects.toBe(quotaError);
    expect(callable).toHaveBeenCalledTimes(1);

    // Um novo usuário nunca herda a quota local da sessão anterior.
    auth.currentUser = { uid: 'viewer-b' };
    uid$.next('viewer-b');
    callable.mockResolvedValueOnce({ data: page('b') });
    await expect(firstValueFrom(service.read$({ uids: ['b'] })))
      .resolves.toEqual(page('b'));
    expect(callable).toHaveBeenCalledTimes(2);
  });

  it('revalida no backend após vencimento da quota sem usar resultados antigos', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000_000);
    const quotaError = Object.assign(new Error('Muitas consultas'), {
      code: 'functions/resource-exhausted',
      details: { retryAfterMs: 5_000 },
    });
    callable.mockRejectedValueOnce(quotaError);
    await expect(firstValueFrom(service.read$({ uids: ['a'] })))
      .rejects.toBe(quotaError);

    clock.mockReturnValue(1_005_001);
    callable.mockResolvedValueOnce({ data: page('a') });
    await expect(firstValueFrom(service.read$({ uids: ['a'] })))
      .resolves.toEqual(page('a'));
    expect(callable).toHaveBeenCalledTimes(2);
  });

  it('não converte outros erros de segurança em cooldown', async () => {
    const denied = Object.assign(new Error('Permissão negada'), {
      code: 'functions/permission-denied',
    });
    callable.mockRejectedValueOnce(denied);
    callable.mockResolvedValueOnce({ data: page() });
    await expect(firstValueFrom(service.read$({ uids: ['a'] })))
      .rejects.toBe(denied);
    await expect(firstValueFrom(service.read$({ uids: ['a'] })))
      .resolves.toEqual(page());
    expect(callable).toHaveBeenCalledTimes(2);
  });
});
