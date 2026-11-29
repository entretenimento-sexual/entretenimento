// src/app/core/services/image-handling/photo-editor-session.service.ts
// Sessão efêmera do editor canônico de imagens.
//
// O editor nunca persiste mídia. Esta sessão transporta somente a origem e o
// contexto visual necessários para processar a imagem; o consumidor mantém os
// identificadores de Firestore/Storage e decide o destino após o resultado.

import { Injectable, Optional } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthSessionService } from '../autentication/auth/auth-session.service';
import type { User } from 'firebase/auth';
import { BehaviorSubject, Observable } from 'rxjs';

import {
  PhotoEditorContext,
  PhotoEditorPreset,
} from './photo-editor-result.model';

export type PhotoEditorCreateSource =
  | 'photo-upload'
  | 'global-photo-upload'
  | 'explore-publication'
  | 'community-feed-camera'
  | 'community-feed-gallery'
  | 'profile-avatar'
  | 'community-cover'
  | 'generic';

export type PhotoEditorSource = PhotoEditorCreateSource | 'profile-photos';

export interface PhotoEditorCreateOptions {
  readonly context?: PhotoEditorContext;
  readonly preset?: PhotoEditorPreset;
}

interface PhotoEditorDraftBase {
  readonly source: PhotoEditorSource;
  readonly context: PhotoEditorContext;
  readonly preset: PhotoEditorPreset;
  readonly ownerUid: string;
  readonly createdAt: number;
}

export interface IPhotoEditorCreateDraft extends PhotoEditorDraftBase {
  readonly mode: 'create';
  readonly file: File;
}

export interface IPhotoEditorEditDraft extends PhotoEditorDraftBase {
  readonly mode: 'edit';
  readonly source: 'profile-photos';
  readonly storedImageUrl: string;
  readonly storedImageState?: string | null;
  readonly fileName?: string | null;
}

export type IPhotoEditorDraft =
  | IPhotoEditorCreateDraft
  | IPhotoEditorEditDraft;

@Injectable({ providedIn: 'root' })
export class PhotoEditorSessionService {
  private readonly draftSubject = new BehaviorSubject<IPhotoEditorDraft | null>(null);
  private activeOwnerUid: string | null = null;
  private activeAuthUser: User | null = null;
  private activeTerminationVersion: number | null = null;

  readonly draft$: Observable<IPhotoEditorDraft | null> = this.draftSubject.asObservable();

  constructor(@Optional() private readonly authSession: AuthSessionService | null = null) {
    // O próprio domínio de rascunhos observa a autoridade de Auth. Não depende
    // da abertura do modal/launcher para descartar File e URLs privadas.
    if (this.authSession?.authUser$) {
      // A identidade canônica distingue sessões sucessivas do mesmo UID.
      // Reemissões do mesmo objeto, como refresh de token, preservam a edição.
      this.authSession.authUser$.pipe(takeUntilDestroyed()).subscribe(user => {
        const version = this.authSession!.terminationVersionSnapshot;
        const changed = this.activeAuthUser !== user || this.activeTerminationVersion !== version;
        this.activeAuthUser = user;
        this.activeTerminationVersion = version;
        this.activeOwnerUid = user?.uid ?? null;
        if (changed || !user) this.clearDraft();
      });
    } else {
      // Compatibilidade com consumidores isolados/test doubles de UID.
      this.authSession?.uid$?.pipe(takeUntilDestroyed()).subscribe(uid => {
        this.activeOwnerUid = String(uid ?? '').trim() || null;
        if (this.draftSubject.value?.ownerUid !== this.activeOwnerUid) this.clearDraft();
      });
    }
  }

  private isActiveOwner(ownerUid: string): boolean {
    if (!this.authSession) return true;
    if (this.authSession.isTerminatingSnapshot || this.activeOwnerUid !== ownerUid) return false;
    return !this.authSession.authUser$ || (
      this.activeAuthUser !== null &&
      this.activeAuthUser === this.authSession.currentAuthUser &&
      this.activeTerminationVersion === this.authSession.terminationVersionSnapshot
    );
  }

  private requireCurrentOwner(uid: string): string {
    const ownerUid = String(uid ?? '').trim();
    if (!ownerUid || !this.isActiveOwner(ownerUid)) {
      this.clearDraft();
      throw new Error('Sua sessão mudou. Selecione a foto novamente para editar.');
    }
    return ownerUid;
  }

  setCreateDraft(
    file: File,
    ownerUid: string,
    source: PhotoEditorCreateSource = 'photo-upload',
    options: PhotoEditorCreateOptions = {}
  ): void {
    const defaults = this.resolveSourceDefaults(source);
    const authenticatedOwner = this.requireCurrentOwner(ownerUid);

    this.draftSubject.next({
      mode: 'create',
      source,
      context: options.context ?? defaults.context,
      preset: options.preset ?? defaults.preset,
      file,
      ownerUid: authenticatedOwner,
      createdAt: Date.now(),
    });
  }

  setEditDraft(params: {
    ownerUid: string;
    storedImageUrl: string;
    storedImageState?: string | null;
    fileName?: string | null;
  }): void {
    const authenticatedOwner = this.requireCurrentOwner(params.ownerUid);
    this.draftSubject.next({
      mode: 'edit',
      source: 'profile-photos',
      context: 'profile-photo',
      preset: 'profile-photo',
      ownerUid: authenticatedOwner,
      storedImageUrl: params.storedImageUrl,
      storedImageState: params.storedImageState ?? null,
      fileName: params.fileName ?? null,
      createdAt: Date.now(),
    });
  }

  peekDraft(): IPhotoEditorDraft | null {
    const draft = this.draftSubject.value;
    if (
      draft && !this.isActiveOwner(draft.ownerUid)
    ) {
      this.clearDraft();
      return null;
    }
    return draft;
  }

  clearDraft(): void {
    if (this.draftSubject.value) this.draftSubject.next(null);
  }

  private resolveSourceDefaults(source: PhotoEditorCreateSource): {
    context: PhotoEditorContext;
    preset: PhotoEditorPreset;
  } {
    switch (source) {
      case 'community-feed-camera':
      case 'community-feed-gallery':
        return { context: 'community-feed', preset: 'social-feed' };
      case 'explore-publication':
        return { context: 'social-feed', preset: 'social-feed' };
      case 'profile-avatar':
        return { context: 'profile-avatar', preset: 'avatar-square' };
      case 'community-cover':
        return { context: 'community-cover', preset: 'community-cover' };
      case 'photo-upload':
        return { context: 'profile-photo', preset: 'profile-photo' };
      case 'global-photo-upload':
      default:
        return { context: 'generic', preset: 'free' };
    }
  }
}
