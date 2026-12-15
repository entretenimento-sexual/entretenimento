import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  ParamMap,
  convertToParamMap,
} from '@angular/router';
import { BehaviorSubject, Subject, combineLatest, of, throwError } from 'rxjs';
import { map } from 'rxjs/operators';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { FirestoreUserQueryService } from 'src/app/core/services/data-handling/firestore-user-query.service';
import { PublicProfileVisibilityService } from 'src/app/core/services/discovery/public-profile-visibility.service';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import {
  IPublicProfilePhotoCursor,
  IPublicProfilePhotoPage,
  PublicProfilePhotoPaginationService,
} from 'src/app/core/services/media/public-profile-photo-pagination.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import { PublicPhotoViewerLauncherService } from '../photo-viewer/public-photo-viewer-launcher.service';
import {
  PublicProfilePhotosComponent,
  resolvePublicProfilePhotoPageSize,
} from './public-profile-photos.component';

const PHOTO: IPublicPhotoItem = {
  id: 'photo-1',
  ownerUid: 'owner-1',
  createdAt: 1,
  publishedAt: 100,
  orderIndex: 0,
  visibility: 'PUBLIC',
  moderationStatus: 'APPROVED',
  assetAccess: 'SIGNED_URL',
  url: 'https://example.test/photo-1.jpg',
};

const SECOND: IPublicPhotoItem = {
  ...PHOTO,
  id: 'photo-2',
  orderIndex: 1,
  url: 'https://example.test/photo-2.jpg',
};

const OTHER: IPublicPhotoItem = {
  ...PHOTO,
  id: 'photo-other',
  ownerUid: 'owner-2',
  url: 'https://example.test/photo-other.jpg',
};

const CURSOR: IPublicProfilePhotoCursor = {
  documentId: PHOTO.id,
  orderIndex: PHOTO.orderIndex,
  publishedAt: PHOTO.publishedAt,
};

function page(
  items: readonly IPublicPhotoItem[],
  nextCursor: IPublicProfilePhotoCursor | null
): IPublicProfilePhotoPage {
  return {
    items,
    nextCursor,
    hasMore: nextCursor !== null,
  };
}

describe('PublicProfilePhotosComponent / paginação pública', () => {
  let component: PublicProfilePhotosComponent;
  let routeParams: BehaviorSubject<ParamMap>;
  let profileAvailable: BehaviorSubject<boolean>;
  let mediaRevision: BehaviorSubject<number>;
  let pagination: { loadPage$: ReturnType<typeof vi.fn> };
  let viewer: { openWithResult$: ReturnType<typeof vi.fn> };
  let errors: { report: ReturnType<typeof vi.fn> };
  let publicUsers: { getPublicUserById$: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    profileAvailable = new BehaviorSubject<boolean>(true);
    mediaRevision = new BehaviorSubject<number>(0);
    routeParams = new BehaviorSubject<ParamMap>(
      convertToParamMap({ id: PHOTO.ownerUid })
    );

    pagination = {
      loadPage$: vi.fn((
        ownerUid: string,
        options?: { cursor?: IPublicProfilePhotoCursor | null }
      ) => {
        if (ownerUid === OTHER.ownerUid) {
          return of(page([OTHER], null));
        }

        return options?.cursor
          ? of(page([SECOND, PHOTO], null))
          : of(page([PHOTO], CURSOR));
      }),
    };

    viewer = {
      openWithResult$: vi.fn(() => of(undefined)),
    };

    errors = {
      report: vi.fn(),
    };
    publicUsers = {
      getPublicUserById$: vi.fn((uid: string) => of({
        uid, nickname: uid === PHOTO.ownerUid ? 'Perfil de teste' : 'Outro perfil',
        photoURL: 'https://example.test/avatar.png',
        municipio: 'Rio de Janeiro', estado: 'RJ',
        identityCode: 'casal-ele-ela',
        identityLabel: 'Casal (Ele/Ela)',
        orientation: 'bissexual',
      })),
    };

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { paramMap: routeParams.asObservable() },
        },
        {
          provide: PublicProfilePhotoPaginationService,
          useValue: pagination,
        },
        {
          provide: FirestoreUserQueryService,
          useValue: publicUsers,
        },
        {
          provide: PublicProfileVisibilityService,
          useValue: {
            watchMediaIndex$: (ownerUid: string) => ownerUid === PHOTO.ownerUid
              ? combineLatest([profileAvailable, mediaRevision]).pipe(
                  map(([available, revision]) => ({
                    available, mediaRevision: revision,
                  }))
                )
              : of({ available: true, mediaRevision: 0 }),
          },
        },
        {
          provide: CurrentUserStoreService,
          useValue: { user$: of({ uid: 'viewer-1' }) },
        },
        {
          provide: PublicPhotoViewerLauncherService,
          useValue: viewer,
        },
        {
          provide: MediaApplicationErrorService,
          useValue: errors,
        },
        {
          provide: PrivacyDebugLoggerService,
          useValue: { log: vi.fn() },
        },
      ],
    });

    component = TestBed.runInInjectionContext(
      () => new PublicProfilePhotosComponent()
    );

    // O componente criado diretamente não executa ngAfterViewInit.
    // A dimensão inicial é injetada explicitamente nestes testes.
    component['pageSizeSubject'].next(24);
  });

  it('usa o UID integrado sem parâmetros de rota e conserva a autorização da galeria', () => {
    routeParams.next(convertToParamMap({}));
    profileAvailable.next(false);
    component.embeddedOwnerUid = PHOTO.ownerUid;
    const seen: Array<{ items: readonly IPublicPhotoItem[] }> = [];
    const sub = component.state$.subscribe(state => seen.push(state));
    expect(pagination.loadPage$).not.toHaveBeenCalled();
    profileAvailable.next(true);
    expect(seen.at(-1)?.items).toEqual([PHOTO]);
    expect(pagination.loadPage$).toHaveBeenCalledWith(PHOTO.ownerUid, expect.any(Object));
    routeParams.next(convertToParamMap({ id: OTHER.ownerUid }));
    expect(seen.at(-1)?.items).toEqual([PHOTO]);
    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);
    component.embeddedOwnerUid = OTHER.ownerUid;
    expect(seen.at(-1)?.items).toEqual([OTHER]);
    component.embeddedOwnerUid = '';
    expect(seen.at(-1)?.items).toEqual([]);
    expect(pagination.loadPage$).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });

  it('revoga cartões, identidade e ações enquanto a conta está suspensa', () => {
    const states: Array<{ status: string; items: readonly IPublicPhotoItem[];
      hasMore: boolean }> = [];
    const identities: Array<{ nickname: string } | null> = [];
    const stateSub = component.state$.subscribe((state) => states.push(state));
    const identitySub = component.profileIdentity$.subscribe((value) => identities.push(value));

    expect(states.at(-1)?.items).toEqual([PHOTO]);
    profileAvailable.next(false);

    expect(states.at(-1)).toMatchObject({
      status: 'unavailable', items: [], hasMore: false,
    });
    expect(identities.at(-1)).toBeNull();

    component.openPhoto(0, PHOTO);
    component.loadMorePhotos();
    expect(viewer.openWithResult$).not.toHaveBeenCalled();
    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);

    profileAvailable.next(true);
    expect(states.at(-1)).toMatchObject({ status: 'ready', items: [PHOTO] });
    expect(pagination.loadPage$).toHaveBeenCalledTimes(2);
    identitySub.unsubscribe();
    stateSub.unsubscribe();
  });

  it('recarrega a galeria na exclusão individual e cancela páginas obsoletas', () => {
    let firstPageCount = 0;
    const delayedContinuation = new Subject<IPublicProfilePhotoPage>();
    pagination.loadPage$.mockImplementation((
      _uid: string, options?: { cursor?: IPublicProfilePhotoCursor | null }
    ) => {
      if (options?.cursor) return delayedContinuation;
      firstPageCount += 1;
      return firstPageCount === 1
        ? of(page([PHOTO, SECOND], CURSOR))
        : of(page([SECOND], null));
    });
    const seen: Array<{ status: string; items: readonly IPublicPhotoItem[] }> = [];
    const sub = component.state$.subscribe((state) => seen.push(state));

    expect(seen.at(-1)?.items).toEqual([PHOTO, SECOND]);
    component.loadMorePhotos();
    expect(delayedContinuation.observed).toBe(true);

    // O backend incrementou a revisão na MESMA transação da exclusão.
    mediaRevision.next(1);
    expect(delayedContinuation.observed).toBe(false);
    expect(seen.at(-1)).toMatchObject({
      status: 'ready', items: [SECOND],
    });
    expect(seen.at(-1)?.items).not.toContainEqual(PHOTO);
    expect(pagination.loadPage$).toHaveBeenCalledTimes(3);

    component.openPhoto(0, PHOTO);
    expect(viewer.openWithResult$).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('cancela continuação pendente ao revogar o perfil', () => {
    const pending = new Subject<IPublicProfilePhotoPage>();
    pagination.loadPage$.mockImplementation((
      _uid: string, options?: { cursor?: IPublicProfilePhotoCursor | null }
    ) => options?.cursor ? pending : of(page([PHOTO], CURSOR)));
    const sub = component.state$.subscribe();
    component.loadMorePhotos();
    expect(pending.observed).toBe(true);

    profileAvailable.next(false);
    expect(pending.observed).toBe(false);
    pending.next(page([SECOND], null));
    sub.unsubscribe();
  });

  it('retorna ao perfil visitado ou ao perfil próprio conforme o UID', () => {
    expect(component.profileReturnRoute(PHOTO.ownerUid, 'viewer-1')).toEqual([
      '/outro-perfil', PHOTO.ownerUid,
    ]);
    expect(component.profileReturnRoute(PHOTO.ownerUid, PHOTO.ownerUid)).toEqual([
      '/perfil',
    ]);
  });

  it('não repete getPublicProfilesPage quando o autor já foi enriquecido na foto autorizada', () => {
    pagination.loadPage$.mockReturnValue(of(page([{
      ...PHOTO,
      ownerIdentityFromPublicProfile: true,
      ownerNickname: 'Autor já autorizado',
      ownerPhotoURL: 'https://example.test/avatar.webp',
      ownerGender: 'mulher',
      ownerOrientation: 'heterossexual',
      ownerMunicipio: 'Rio de Janeiro',
      ownerEstado: 'RJ',
    }], CURSOR)));

    const identities: Array<{ nickname: string; identityShortLabel?: string | null } | null> = [];
    const subscription = component.profileIdentity$.subscribe(
      (identity) => identities.push(identity)
    );

    expect(identities.at(-1)).toMatchObject({
      nickname: 'Autor já autorizado',
      identityShortLabel: 'Mulher',
    });
    expect(publicUsers.getPublicUserById$).not.toHaveBeenCalled();

    component.loadMorePhotos();
    expect(publicUsers.getPublicUserById$).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('não consulta o cabeçalho independente em uma galeria de fotos integrada', () => {
    routeParams.next(convertToParamMap({}));
    component.embeddedOwnerUid = PHOTO.ownerUid;
    const identities: unknown[] = [];
    const states: Array<{ items: readonly IPublicPhotoItem[] }> = [];
    const stateSub = component.state$.subscribe(state => states.push(state));
    const identitySub = component.profileIdentity$.subscribe(value => identities.push(value));
    expect(states.at(-1)?.items).toEqual([PHOTO]);
    expect(identities.at(-1)).toBeNull();
    expect(publicUsers.getPublicUserById$).not.toHaveBeenCalled();
    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);
    profileAvailable.next(false);
    expect(states.at(-1)?.items).toEqual([]);
    expect(publicUsers.getPublicUserById$).not.toHaveBeenCalled();
    identitySub.unsubscribe();
    stateSub.unsubscribe();
  });

  it('cancela a leitura auxiliar de identidade ao integrar a galeria de fotos', () => {
    const pending = new Subject<null>();
    publicUsers.getPublicUserById$.mockReturnValue(pending);
    const stateSub = component.state$.subscribe();
    const identities: unknown[] = [];
    const identitySub = component.profileIdentity$.subscribe(value => identities.push(value));
    expect(pending.observed).toBe(true);
    component.embeddedOwnerUid = PHOTO.ownerUid;
    expect(pending.observed).toBe(false);
    expect(identities.at(-1)).toBeNull();
    expect(publicUsers.getPublicUserById$).toHaveBeenCalledTimes(1);
    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);
    identitySub.unsubscribe();
    stateSub.unsubscribe();
  });

  it('revalida a identidade quando a foto não contém autor público autorizado', () => {
    pagination.loadPage$.mockReturnValue(of(page([{
      ...PHOTO,
      ownerNickname: null,
    }], null)));
    const subscription = component.profileIdentity$.subscribe();

    expect(publicUsers.getPublicUserById$).toHaveBeenCalledWith(PHOTO.ownerUid);
    subscription.unsubscribe();
  });

  it('identifica o perfil usando somente a leitura pública autorizada', () => {
    const identities: Array<{ nickname: string; city?: string | null; orientationShortLabel?: string | null } | null> = [];
    const subscription = component.profileIdentity$.subscribe(identity => identities.push(identity));

    expect(publicUsers.getPublicUserById$).toHaveBeenCalledWith(PHOTO.ownerUid);
    expect(identities.at(-1)).toMatchObject({
      nickname: 'Perfil de teste',
      city: 'Rio de Janeiro',
      state: 'RJ',
      identityLabel: 'Casal (Ele/Ela)',
    });
    expect(identities.at(-1)?.orientationShortLabel).toBeUndefined();
    subscription.unsubscribe();
  });

  it('exibe orientação abreviada somente quando perfil individual declarou dado público', () => {
    publicUsers.getPublicUserById$.mockReturnValue(of({
      uid: PHOTO.ownerUid,
      nickname: 'Perfil individual',
      identityCode: 'mulher',
      orientation: 'bissexual',
      municipio: 'Rio de Janeiro',
      estado: 'RJ',
    }));
    const identities: Array<{ identityShortLabel?: string | null; orientationShortLabel?: string | null } | null> = [];
    const subscription = component.profileIdentity$.subscribe(identity => identities.push(identity));
    expect(identities.at(-1)?.identityShortLabel).toBe('Mulher');
    expect(identities.at(-1)?.orientationShortLabel).toBe('Bi');
    subscription.unsubscribe();
  });

  it('prioriza o catálogo diante de rótulos divergentes', () => {
    publicUsers.getPublicUserById$.mockReturnValue(of({
      uid: PHOTO.ownerUid,
      nickname: 'Perfil de teste',
      identityCode: 'casal-ela-ela',
      identityLabel: 'Rótulo divergente',
    }));
    const identities: Array<{ identityLabel?: string | null } | null> = [];
    const subscription = component.profileIdentity$.subscribe(identity => identities.push(identity));
    expect(identities.at(-1)?.identityLabel).toBe('Casal (Ela/Ela)');
    subscription.unsubscribe();
  });

  it('não inventa classificação sem código público reconhecido', () => {
    publicUsers.getPublicUserById$.mockReturnValue(of({
      uid: PHOTO.ownerUid, nickname: 'Perfil de teste', identityCode: 'desconhecido',
    }));
    const identities: Array<{ identityLabel?: string | null } | null> = [];
    const subscription = component.profileIdentity$.subscribe(identity => identities.push(identity));
    expect(identities.at(-1)?.identityLabel).toBeNull();
    subscription.unsubscribe();
  });

  it('não mostra identidade de outro UID e descarta resultados atrasados', () => {
    const pending = new Subject<{ uid: string; nickname: string } | null>();
    publicUsers.getPublicUserById$.mockImplementation((uid: string) => (
      uid === PHOTO.ownerUid ? pending : of({ uid, nickname: 'Outro perfil' })
    ));
    const identities: Array<{ nickname: string } | null> = [];
    const subscription = component.profileIdentity$.subscribe(identity => identities.push(identity));

    routeParams.next(convertToParamMap({ id: OTHER.ownerUid }));
    pending.next({ uid: PHOTO.ownerUid, nickname: 'Identidade antiga' });

    expect(identities.at(-1)?.nickname).toBe('Outro perfil');
    expect(identities.some(identity => identity?.nickname === 'Identidade antiga')).toBe(false);
    subscription.unsubscribe();
  });

  it('não revela identificação quando a leitura pública falha ou não corresponde', () => {
    publicUsers.getPublicUserById$.mockReturnValue(of({
      uid: OTHER.ownerUid, nickname: 'Nome não autorizado',
    }));
    const identities: Array<{ nickname: string } | null> = [];
    const subscription = component.profileIdentity$.subscribe(identity => identities.push(identity));
    expect(identities.at(-1)).toBeNull();
    subscription.unsubscribe();
  });

  it('sincroniza lote e largura das colunas sem cards estreitos', () => {
    for (const width of [320, 360, 399, 419]) {
      expect(resolvePublicProfilePhotoPageSize(width)).toBe(8);
    }
    for (const width of [420, 430, 479, 552, 799]) {
      expect(resolvePublicProfilePhotoPageSize(width)).toBe(12);
    }
    for (const width of [800, 1080, 1159, 1160, 1320]) {
      expect(resolvePublicProfilePhotoPageSize(width)).toBe(24);
    }
  });

  it('espera conhecer a largura antes da primeira consulta', () => {
    component['pageSizeSubject'].next(null);

    const states: string[] = [];
    const subscription = component.state$.subscribe(
      (state) => states.push(state.status)
    );

    expect(pagination.loadPage$).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe('loading');

    component['pageSizeSubject'].next(8);

    expect(pagination.loadPage$).toHaveBeenCalledWith(
      PHOTO.ownerUid,
      { pageSize: 8 }
    );

    expect(states.at(-1)).toBe('ready');
    subscription.unsubscribe();
  });

  it('usa lote de 12 fotos quando o contêiner tem duas colunas', () => {
    component['pageSizeSubject'].next(12);

    const subscription = component.state$.subscribe();

    expect(pagination.loadPage$).toHaveBeenCalledWith(
      PHOTO.ownerUid,
      { pageSize: 12 }
    );

    subscription.unsubscribe();
  });

  it('não reinicia a galeria quando o tamanho muda', () => {
    const states: IPublicPhotoItem[][] = [];
    const subscription = component.state$.subscribe(
      (state) => states.push([...state.items])
    );

    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);

    component['pageSizeSubject'].next(8);

    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toEqual([PHOTO]);

    component.loadMorePhotos();

    expect(pagination.loadPage$).toHaveBeenLastCalledWith(
      PHOTO.ownerUid,
      { cursor: CURSOR, pageSize: 8 }
    );

    expect(states.at(-1)).toEqual([PHOTO, SECOND]);
    subscription.unsubscribe();
  });
  it('inicia a galeria integrada com oito fotos sem esperar a dimensão e mantém a continuação responsiva', () => {
    routeParams.next(convertToParamMap({}));
    component.embeddedOwnerUid = PHOTO.ownerUid;
    component['pageSizeSubject'].next(null);
    profileAvailable.next(false);
    const states: Array<{ items: readonly IPublicPhotoItem[] }> = [];
    const sub = component.state$.subscribe(state => states.push(state));
    expect(pagination.loadPage$).not.toHaveBeenCalled();
    profileAvailable.next(true);
    expect(pagination.loadPage$).toHaveBeenCalledExactlyOnceWith(PHOTO.ownerUid, { pageSize: 8 });
    expect(states.at(-1)?.items).toEqual([PHOTO]);
    component['pageSizeSubject'].next(24);
    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);
    component.loadMorePhotos();
    expect(pagination.loadPage$).toHaveBeenLastCalledWith(PHOTO.ownerUid, { cursor: CURSOR, pageSize: 24 });
    expect(states.at(-1)?.items).toEqual([PHOTO, SECOND]);
    profileAvailable.next(false);
    expect(states.at(-1)?.items).toEqual([]);
    sub.unsubscribe();
  });

  it('carrega a primeira página pelo serviço público paginado', () => {
    const states: Array<{ status: string; items: readonly IPublicPhotoItem[] }> = [];
    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    expect(pagination.loadPage$).toHaveBeenCalledWith(PHOTO.ownerUid, { pageSize: 24 });
    expect(states.at(-1)).toMatchObject({
      status: 'ready',
      items: [PHOTO],
    });

    subscription.unsubscribe();
  });

  it('carrega mais fotos, preserva a ordem e elimina duplicações', () => {
    const states: Array<{
      items: readonly IPublicPhotoItem[];
      hasMore: boolean;
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    component.loadMorePhotos();

    expect(pagination.loadPage$).toHaveBeenLastCalledWith(
      PHOTO.ownerUid,
      { cursor: CURSOR, pageSize: 24 }
    );

    expect(states.at(-1)).toMatchObject({
      items: [PHOTO, SECOND],
      hasMore: false,
    });

    subscription.unsubscribe();
  });

  it('impede requisições simultâneas para a próxima página', () => {
    const pending = new Subject<IPublicProfilePhotoPage>();

    pagination.loadPage$.mockImplementation((
      _ownerUid: string,
      options?: { cursor?: IPublicProfilePhotoCursor | null }
    ) => options?.cursor
      ? pending
      : of(page([PHOTO], CURSOR))
    );

    const states: Array<{
      loadingMore: boolean;
      items: readonly IPublicPhotoItem[];
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    component.loadMorePhotos();
    component.loadMorePhotos();

    expect(pagination.loadPage$).toHaveBeenCalledTimes(2);
    expect(states.at(-1)?.loadingMore).toBe(true);

    pending.next(page([SECOND], null));

    expect(states.at(-1)).toMatchObject({
      loadingMore: false,
      items: [PHOTO, SECOND],
    });

    subscription.unsubscribe();
  });

  it('preserva fotos quando uma página falha e permite tentar novamente', () => {
    let attempts = 0;

    pagination.loadPage$.mockImplementation((
      _ownerUid: string,
      options?: { cursor?: IPublicProfilePhotoCursor | null }
    ) => {
      if (!options?.cursor) {
        return of(page([PHOTO], CURSOR));
      }

      attempts += 1;

      return attempts === 1
        ? throwError(() => new Error('network error'))
        : of(page([SECOND], null));
    });

    const states: Array<{
      items: readonly IPublicPhotoItem[];
      hasMore: boolean;
      pageError: boolean;
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    component.loadMorePhotos();

    expect(states.at(-1)).toMatchObject({
      items: [PHOTO],
      hasMore: true,
      pageError: true,
    });
    expect(errors.report).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'network error' }),
      expect.objectContaining({
        operation: 'loadMorePublicProfilePhotos',
        reasonHint: 'media_discovery_page_failed',
        silent: true,
      })
    );

    component.loadMorePhotos();

    expect(states.at(-1)).toMatchObject({
      items: [PHOTO, SECOND],
      hasMore: false,
      pageError: false,
    });
    expect(errors.report).toHaveBeenCalledTimes(1);

    subscription.unsubscribe();
  });

  it('ignora página atrasada depois da troca de proprietário', () => {
    const pending = new Subject<IPublicProfilePhotoPage>();

    pagination.loadPage$.mockImplementation((
      ownerUid: string,
      options?: { cursor?: IPublicProfilePhotoCursor | null }
    ) => {
      if (ownerUid === OTHER.ownerUid) {
        return of(page([OTHER], null));
      }

      return options?.cursor
        ? pending
        : of(page([PHOTO], CURSOR));
    });

    const states: Array<{
      ownerUid: string;
      items: readonly IPublicPhotoItem[];
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    component.loadMorePhotos();

    routeParams.next(convertToParamMap({ id: OTHER.ownerUid }));

    // Cancelamento real da inscrição, não apenas descarte tardio da emissão.
    expect(pending.observed).toBe(false);
    pending.next(page([SECOND], null));

    expect(states.at(-1)).toMatchObject({
      ownerUid: OTHER.ownerUid,
      items: [OTHER],
    });

    subscription.unsubscribe();
  });

  it('ignora página atrasada após retry do mesmo perfil', () => {
    const pending = new Subject<IPublicProfilePhotoPage>();

    pagination.loadPage$.mockImplementation((
      _ownerUid: string,
      options?: { cursor?: IPublicProfilePhotoCursor | null }
    ) => options?.cursor
      ? pending
      : of(page([PHOTO], CURSOR))
    );

    const states: Array<{
      items: readonly IPublicPhotoItem[];
      hasMore: boolean;
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    component.loadMorePhotos();
    component.retry();

    expect(pending.observed).toBe(false);
    pending.next(page([SECOND], null));

    expect(states.at(-1)).toMatchObject({
      items: [PHOTO],
      hasMore: true,
    });

    subscription.unsubscribe();
  });

  it('abre a foto correta no viewer com os itens já carregados', () => {
    const subscription = component.state$.subscribe();

    component.loadMorePhotos();
    component.openPhoto(1, SECOND);

    expect(viewer.openWithResult$).toHaveBeenCalledWith({
      items: [PHOTO, SECOND],
      selected: SECOND,
      source: 'profile',
    });

    subscription.unsubscribe();
  });

  it('impede abrir outro viewer de foto até fechar o modal anterior', () => {
    const modalClosed$ = new Subject<void>();
    viewer.openWithResult$.mockReturnValueOnce(modalClosed$.asObservable());
    const subscription = component.state$.subscribe();

    component.openPhoto(0, PHOTO);
    component.openPhoto(0, PHOTO);

    expect(viewer.openWithResult$).toHaveBeenCalledTimes(1);

    modalClosed$.next();
    modalClosed$.complete();
    component.openPhoto(0, PHOTO);

    expect(viewer.openWithResult$).toHaveBeenCalledTimes(2);
    subscription.unsubscribe();
  });

  it('não abre índices inválidos nem cartões obsoletos', () => {
    const subscription = component.state$.subscribe();

    component.openPhoto(-1);
    component.openPhoto(99);
    component.openPhoto(0, SECOND);
    component.openPhoto(0, {
      id: PHOTO.id,
      ownerUid: OTHER.ownerUid,
    });

    expect(viewer.openWithResult$).not.toHaveBeenCalled();

    component.openPhoto(0, PHOTO);

    expect(viewer.openWithResult$).toHaveBeenCalledTimes(1);

    subscription.unsubscribe();
  });

  it('descarta itens e não consulta o backend sem proprietário', () => {
    const states: Array<{
      status: string;
      items: readonly IPublicPhotoItem[];
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    routeParams.next(convertToParamMap({}));

    expect(states.at(-1)).toMatchObject({
      status: 'empty',
      items: [],
    });

    expect(pagination.loadPage$).toHaveBeenCalledTimes(1);

    subscription.unsubscribe();
  });

  it('recupera o carregamento inicial após uma falha', () => {
    pagination.loadPage$
      .mockImplementationOnce(() =>
        throwError(() => new Error('initial error'))
      );

    const states: Array<{
      status: string;
      items: readonly IPublicPhotoItem[];
    }> = [];

    const subscription = component.state$.subscribe(
      (state) => states.push(state)
    );

    expect(states.at(-1)?.status).toBe('error');

    component.retry();

    expect(states.at(-1)).toMatchObject({
      status: 'ready',
      items: [PHOTO],
    });

    expect(errors.report).toHaveBeenCalledTimes(1);

    subscription.unsubscribe();
  });
});
describe('PublicProfilePhotosComponent / inicialização da view', () => {
  it('mede o contêiner, usa a nova largura na próxima página e desconecta o observador', () => {
    const loadPage$ = vi.fn(() => of(page([PHOTO], CURSOR)));
    const observe = vi.fn();
    const disconnect = vi.fn();
    let onResize!: ResizeObserverCallback;
    const originalObserver = globalThis.ResizeObserver;
    const widthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(360);

    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) { onResize = callback; }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    };

    try {
      TestBed.configureTestingModule({
        imports: [PublicProfilePhotosComponent],
        providers: [
          { provide: ActivatedRoute, useValue: {
            paramMap: of(convertToParamMap({ id: PHOTO.ownerUid })),
          } },
          { provide: PublicProfilePhotoPaginationService, useValue: { loadPage$ } },
          { provide: FirestoreUserQueryService, useValue: { getPublicUserById$: vi.fn(() => of(null)) } },
          { provide: PublicProfileVisibilityService, useValue: {
            watchMediaIndex$: vi.fn(() => of({
              available: true, mediaRevision: 0,
            })),
          } },
          // A inicialização da view usa o mesmo usuário fake do teste de paginação.
          // Não construir AuthSessionService real sem Firebase Auth neste fixture.
          { provide: CurrentUserStoreService, useValue: { user$: of({ uid: 'viewer-1' }) } },
          { provide: PublicPhotoViewerLauncherService, useValue: { openWithResult$: vi.fn(() => of(undefined)) } },
          { provide: MediaApplicationErrorService, useValue: { report: vi.fn() } },
          { provide: PrivacyDebugLoggerService, useValue: { log: vi.fn() } },
        ],
      });
      TestBed.overrideComponent(PublicProfilePhotosComponent, {
        set: { imports: [], template: '<section #galleryContainer></section>' },
      });
      const fixture = TestBed.createComponent(PublicProfilePhotosComponent);
      const subscription = fixture.componentInstance.state$.subscribe();

      try {
        expect(loadPage$).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(loadPage$).toHaveBeenCalledExactlyOnceWith(PHOTO.ownerUid, { pageSize: 8 });

        const container = fixture.nativeElement.querySelector('section');
        expect(observe).toHaveBeenCalledWith(container);
        onResize([{ target: container, contentRect: { width: 552 } } as ResizeObserverEntry],
          {} as ResizeObserver);
        expect(loadPage$).toHaveBeenCalledTimes(1);
        fixture.componentInstance.loadMorePhotos();
        expect(loadPage$).toHaveBeenLastCalledWith(PHOTO.ownerUid, { cursor: CURSOR, pageSize: 12 });
      } finally {
        subscription.unsubscribe();
        fixture.destroy();
      }
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      widthSpy.mockRestore();
      globalThis.ResizeObserver = originalObserver;
    }
  });
});
