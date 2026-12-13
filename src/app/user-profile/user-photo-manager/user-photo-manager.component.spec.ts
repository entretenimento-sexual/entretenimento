import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { UserPhotoManagerComponent } from './user-photo-manager.component';
import { PhotoFirestoreService } from '../../core/services/image-handling/photo-firestore.service';
import { AuthSessionService } from '../../core/services/autentication/auth/auth-session.service';
import { ApplicationErrorService } from '../../core/services/error-handler/application-error.service';
import { ErrorNotificationService } from '../../core/services/error-handler/error-notification.service';
import { OwnerPublishedPhotoGalleryService } from '../../core/services/media/owner-published-photo-gallery.service';

describe('UserPhotoManagerComponent', () => {
  let component: UserPhotoManagerComponent;
  let fixture: ComponentFixture<UserPhotoManagerComponent>;
  let photoService: {
    getPhotosByUser: ReturnType<typeof vi.fn>;
    deletePhoto: ReturnType<typeof vi.fn>;
  };
  let dialog: {
    open: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    photoService = {
      getPhotosByUser: vi.fn(() => of([])),
      deletePhoto: vi.fn(() => Promise.resolve()),
    };
    dialog = {
      open: vi.fn(() => ({
        afterClosed: () => of(true),
      })),
    };

    await TestBed.configureTestingModule({
      imports: [UserPhotoManagerComponent],
      providers: [
        {
          provide: PhotoFirestoreService,
          useValue: photoService,
        },
        {
          provide: AuthSessionService,
          useValue: {
            uid$: of('u1'),
          },
        },
        {
          provide: ApplicationErrorService,
          useValue: {
            report: vi.fn(),
          },
        },
        {
          provide: ErrorNotificationService,
          useValue: {
            showError: vi.fn(),
            showWarning: vi.fn(),
          },
        },
        {
          provide: MatDialog,
          useValue: dialog,
        },
      ],
    });

    // O serviço é fornecido na instância do componente: substituir a
    // dependência real de Functions por um double isolado nos testes unitários.
    TestBed.overrideComponent(UserPhotoManagerComponent, {
      set: {
        providers: [{
          provide: OwnerPublishedPhotoGalleryService,
          useValue: {
            state$: of({
              ownerUid: 'u1',
              items: [],
              loading: false,
              loadingMore: false,
              hasMore: false,
              pageError: false,
              failed: false,
            }),
            connect: vi.fn(),
            loadMorePhotos: vi.fn(),
            retry: vi.fn(),
            refresh: vi.fn(),
          },
        }],
      },
    });
    await TestBed.compileComponents();

    fixture = TestBed.createComponent(UserPhotoManagerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('não duplica o estado vazio com uma contagem de carregamento no resumo', () => {
    fixture.componentRef.setInput('mode', 'summary');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.app-section-meta')).toBeNull();
    expect(host.querySelector('h2.app-section-title')).toBeTruthy();
    expect(host.textContent).toContain('Nenhuma foto publicada.');
    expect(host.textContent).not.toContain('Adicione fotos para deixar seu perfil mais completo.');

    fixture.componentRef.setInput('mode', 'manager');
    fixture.detectChanges();
    expect(host.querySelector('h3.app-section-title')).toBeTruthy();
    expect(host.querySelector('.app-section-meta')?.textContent).toMatch(/0\s+fotos carregadas/);
  });

  it('abre confirmação canônica antes de excluir', async () => {
    component.userId = 'u1';

    component.deleteFile('photo-1');

    expect(dialog.open).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(photoService.deletePhoto).toHaveBeenCalledWith(
      'u1',
      'photo-1'
    );
  });

  it('permite excluir foto sem path legado', async () => {
    component.userId = 'u1';

    component.deleteFile('photo-legacy');

    await Promise.resolve();
    expect(photoService.deletePhoto).toHaveBeenCalledWith(
      'u1',
      'photo-legacy'
    );
  });

  it('não exclui quando a confirmação é cancelada', async () => {
    dialog.open.mockReturnValue({
      afterClosed: () => of(false),
    } as any);
    component.userId = 'u1';

    component.deleteFile('photo-1');

    await Promise.resolve();
    expect(photoService.deletePhoto).not.toHaveBeenCalled();
  });
});
